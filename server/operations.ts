import { and, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import {
  auditLogs,
  counters,
  glBatches,
  glOrders,
  inventoryItems,
  missingItems,
  orderItems,
  orders,
  pickingScans,
  printEvents,
  stockLocations,
  stockMovements,
  systemSettings,
} from "../drizzle/schema";
import { createAuditLog, getDb } from "./db";
import { priceForLine, type PriceReason, type PriceTier } from "./catalog";

const ORDERS_PER_GL_KEY = "orders_per_gl";
const DEFAULT_ORDERS_PER_GL = 1;
const MAX_ORDERS_PER_GL = 1000;

function normalizeOrdersPerGl(value: string | number | null | undefined) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_ORDERS_PER_GL;
  return Math.min(parsed, MAX_ORDERS_PER_GL);
}

async function readOrdersPerGl(database: any) {
  const rows = await database.select().from(systemSettings).where(eq(systemSettings.settingKey, ORDERS_PER_GL_KEY)).limit(1);
  if (rows[0]) return normalizeOrdersPerGl(rows[0].settingValue);

  await database.insert(systemSettings).values({ settingKey: ORDERS_PER_GL_KEY, settingValue: String(DEFAULT_ORDERS_PER_GL) }).onDuplicateKeyUpdate({ set: { settingKey: ORDERS_PER_GL_KEY } });
  return DEFAULT_ORDERS_PER_GL;
}

export async function getOrdersPerGl() {
  const database = await getDb();
  if (!database) return { ordersPerGl: DEFAULT_ORDERS_PER_GL };
  return { ordersPerGl: await readOrdersPerGl(database) };
}

export async function updateOrdersPerGl(input: { ordersPerGl: number; updatedBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const ordersPerGl = normalizeOrdersPerGl(input.ordersPerGl);
  await database.insert(systemSettings).values({
    settingKey: ORDERS_PER_GL_KEY,
    settingValue: String(ordersPerGl),
    updatedBy: input.updatedBy,
  }).onDuplicateKeyUpdate({
    set: { settingValue: String(ordersPerGl), updatedBy: input.updatedBy },
  });
  await createAuditLog({
    actorUserId: input.updatedBy,
    action: "system.orders_per_gl_update",
    entityType: "system_setting",
    entityId: ORDERS_PER_GL_KEY,
    outcome: "success",
    details: JSON.stringify({ ordersPerGl }),
  });
  return { ordersPerGl } as const;
}

export async function getOperationsOverview() {
  const database = await getDb();
  if (!database) return { readyOrders: 0, activeGl: 0, missingOrders: 0, waitingCustomerData: 0, inventorySkus: 0 };

  const [ready, active, missing, waiting, inventory] = await Promise.all([
    database.select({ count: sql<number>`count(*)` }).from(orders).where(inArray(orders.status, ["new", "confirmed"])),
    database.select({ count: sql<number>`count(*)` }).from(glBatches).where(inArray(glBatches.status, ["created", "picking", "sorting"])),
    database.select({ count: sql<number>`count(*)` }).from(orders).where(eq(orders.status, "missing")),
    database.select({ count: sql<number>`count(*)` }).from(orders).where(eq(orders.status, "waiting_customer")),
    database.select({ count: sql<number>`count(*)` }).from(inventoryItems),
  ]);

  return {
    readyOrders: Number(ready[0]?.count ?? 0),
    activeGl: Number(active[0]?.count ?? 0),
    missingOrders: Number(missing[0]?.count ?? 0),
    waitingCustomerData: Number(waiting[0]?.count ?? 0),
    inventorySkus: Number(inventory[0]?.count ?? 0),
  };
}

export async function listReadyOrders(limit = 100) {
  const database = await getDb();
  if (!database) return [];
  return database
    .select()
    .from(orders)
    .where(inArray(orders.status, ["new", "confirmed"]))
    .orderBy(orders.createdAt)
    .limit(Math.min(Math.max(limit, 1), 200));
}

export async function listWorkOrders(orderType?: "b2c" | "b2b", limit = 200) {
  const database = await getDb();
  if (!database) return [];
  const rows = await database
    .select({ order: orders, totalUnits: sql<number>`coalesce(sum(${orderItems.quantity}), 0)` })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(orderType ? eq(orders.orderType, orderType) : undefined)
    .groupBy(orders.id)
    .orderBy(desc(orders.createdAt))
    .limit(Math.min(Math.max(limit, 1), 500));
  return rows.map(row => ({ ...row.order, totalUnits: Number(row.totalUnits ?? 0) }));
}

export async function listGlBatches(limit = 30) {
  const database = await getDb();
  if (!database) return [];
  return database.select().from(glBatches).orderBy(desc(glBatches.createdAt)).limit(Math.min(Math.max(limit, 1), 100));
}

export async function getGlDetails(glId: number) {
  const database = await getDb();
  if (!database) return null;
  const batch = await database.select().from(glBatches).where(eq(glBatches.id, glId)).limit(1);
  if (!batch[0]) return null;
  const rows = await database
    .select({ glOrder: glOrders, order: orders })
    .from(glOrders)
    .innerJoin(orders, eq(glOrders.orderId, orders.id))
    .where(eq(glOrders.glId, glId))
    .orderBy(glOrders.id);
  const orderIds = rows.map(row => row.order.id);
  const items = orderIds.length ? await database.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)) : [];
  const itemsByOrder = new Map<number, typeof items>();
  for (const item of items) itemsByOrder.set(item.orderId, [...(itemsByOrder.get(item.orderId) ?? []), item]);
  return { batch: batch[0], orders: rows.map(row => ({ ...row, items: itemsByOrder.get(row.order.id) ?? [] })) };
}

function nextGlNumber(lastNumber?: string) {
  const last = lastNumber ? Number(lastNumber.replace(/^GL/, "")) : 0;
  return `GL${String(last + 1).padStart(7, "0")}`;
}

export async function createNextGl(createdBy: number) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");

  return database.transaction(async tx => {
    const ordersPerGl = await readOrdersPerGl(tx);
    const candidates = await tx
      .select()
      .from(orders)
      .where(inArray(orders.status, ["new", "confirmed"]))
      .orderBy(orders.createdAt)
      .limit(ordersPerGl);
    if (candidates.length === 0) throw new Error("No ready orders available for a new GL");

    const latest = await tx.select().from(glBatches).orderBy(desc(glBatches.id)).limit(1);
    const glNumber = nextGlNumber(latest[0]?.glNumber);
    const totalUnits = await Promise.all(candidates.map(async order => {
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      return items.reduce((sum, item) => sum + item.quantity, 0);
    }));
    const [batchResult] = await tx.insert(glBatches).values({
      glNumber,
      maxOrders: ordersPerGl,
      orderCount: candidates.length,
      totalUnits: totalUnits.reduce((sum, value) => sum + value, 0),
      status: "created",
      createdBy,
    });
    const glId = Number(batchResult.insertId);

    await tx.insert(glOrders).values(candidates.map((order, index) => ({
      glId,
      orderId: order.id,
      orderLocationCode: `ON${String(index + 1).padStart(2, "0")}`,
      status: "queued" as const,
    })));
    await tx.update(orders).set({ status: "picking" }).where(inArray(orders.id, candidates.map(order => order.id)));

    return { glId, glNumber, orderCount: candidates.length, totalUnits: totalUnits.reduce((sum, value) => sum + value, 0) };
  });
}

export async function beginGlStage(glId: number, stage: "picking" | "sorting") {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  await database.update(glBatches).set({ status: stage }).where(eq(glBatches.id, glId));
  if (stage === "sorting") {
    await database.update(glOrders).set({ status: "sorting" }).where(and(eq(glOrders.glId, glId), eq(glOrders.status, "picking")));
  }
  return { success: true } as const;
}

async function getGlOrder(glId: number, orderId: number) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const rows = await database
    .select({ glOrder: glOrders, order: orders })
    .from(glOrders)
    .innerJoin(orders, eq(glOrders.orderId, orders.id))
    .where(and(eq(glOrders.glId, glId), eq(glOrders.orderId, orderId)))
    .limit(1);
  if (!rows[0]) throw new Error("Order is not part of this GL");
  return { database, ...rows[0] };
}

export async function scanPicking(input: { glId: number; orderId: number; sku: string; stockLocationCode: string }) {
  const { database, glOrder } = await getGlOrder(input.glId, input.orderId);
  const item = await database.select().from(inventoryItems).where(eq(inventoryItems.sku, input.sku)).limit(1);
  if (!item[0]) throw new Error("SKU not found in inventory");
  const location = item[0].stockLocationId
    ? await database.select().from(stockLocations).where(eq(stockLocations.id, item[0].stockLocationId)).limit(1)
    : [];
  if (location[0]?.code !== input.stockLocationCode) throw new Error("Not picking location");
  if (item[0].quantity <= 0) throw new Error("SKU is out of stock");

  await database.insert(pickingScans).values({
    glId: input.glId,
    orderId: input.orderId,
    sku: input.sku,
    stockLocationCode: input.stockLocationCode,
    scanType: "picking",
    quantity: 1,
  });
  await database.update(glOrders).set({ status: "picking" }).where(eq(glOrders.id, glOrder.id));
  await database.update(glBatches).set({ status: "picking" }).where(eq(glBatches.id, input.glId));
  return { success: true, sku: input.sku, productName: item[0].productName } as const;
}

export async function scanSorting(input: { glId: number; orderId: number; sku: string; orderLocationCode: string }) {
  const { database, glOrder } = await getGlOrder(input.glId, input.orderId);
  if (glOrder.orderLocationCode !== input.orderLocationCode) throw new Error("Wrong order location");
  const item = await database.select().from(orderItems).where(and(eq(orderItems.orderId, input.orderId), eq(orderItems.sku, input.sku))).limit(1);
  if (!item[0]) throw new Error("SKU is not required by this order");

  await database.insert(pickingScans).values({
    glId: input.glId,
    orderId: input.orderId,
    sku: input.sku,
    orderLocationCode: input.orderLocationCode,
    scanType: "sorting",
    quantity: 1,
  });
  await database.update(glOrders).set({ status: "sorting" }).where(eq(glOrders.id, glOrder.id));
  await database.update(glBatches).set({ status: "sorting" }).where(eq(glBatches.id, input.glId));
  return { success: true, sku: input.sku, productName: item[0].productName } as const;
}

export async function closeOrder(input: { glId: number; orderId: number; performedBy?: number | null }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  return database.transaction(async tx => {
    const rows = await tx
      .select({ glOrder: glOrders, order: orders })
      .from(glOrders)
      .innerJoin(orders, eq(glOrders.orderId, orders.id))
      .where(and(eq(glOrders.glId, input.glId), eq(glOrders.orderId, input.orderId)))
      .limit(1)
      .for("update");
    const row = rows[0];
    if (!row) throw new Error("Order is not part of this GL");
    if (row.order.status === "done" || row.order.status === "missing") {
      throw new Error(`Order ${row.order.orderNumber} is already closed (${row.order.status})`);
    }

    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, input.orderId));
    const scans = await tx
      .select()
      .from(pickingScans)
      .where(and(eq(pickingScans.glId, input.glId), eq(pickingScans.orderId, input.orderId), eq(pickingScans.scanType, "sorting")));
    const scanned = new Map<string, number>();
    for (const scan of scans) {
      if (!scan.sku) continue;
      scanned.set(scan.sku, (scanned.get(scan.sku) ?? 0) + scan.quantity);
    }

    const missing = items.flatMap(item => {
      const actual = scanned.get(item.sku ?? "") ?? 0;
      return actual < item.quantity ? [{ sku: item.sku, productName: item.productName, expectedQuantity: item.quantity, scannedQuantity: actual, missingQuantity: item.quantity - actual }] : [];
    });
    const state = missing.length > 0 ? "missing" : "done";

    // Stock leaves the building here: one decrement and one "out" movement per
    // SKU actually scanned, capped at what the order asked for. The update is
    // guarded on quantity >= shipped, so a concurrent close cannot push a
    // quantity below zero.
    for (const item of items) {
      if (!item.sku) continue;
      const shipped = Math.min(scanned.get(item.sku) ?? 0, item.quantity);
      if (shipped <= 0) continue;
      const inventory = await tx.select().from(inventoryItems).where(eq(inventoryItems.sku, item.sku)).limit(1).for("update");
      const stock = inventory[0];
      if (!stock) throw new Error(`SKU ${item.sku} is not in inventory any more`);
      if (stock.quantity < shipped) {
        throw new Error(`Not enough stock for ${item.sku}: ${stock.quantity} on hand, ${shipped} scanned. Adjust the count or close the order as missing first.`);
      }
      const nextQuantity = stock.quantity - shipped;
      const updated = await tx
        .update(inventoryItems)
        .set({ quantity: sql`${inventoryItems.quantity} - ${shipped}`, currentState: nextQuantity === 0 ? "out_of_stock" : stock.currentState })
        .where(and(eq(inventoryItems.id, stock.id), gte(inventoryItems.quantity, shipped)));
      const affected = Number((updated as unknown as { affectedRows?: number }[])?.[0]?.affectedRows ?? 0);
      if (affected !== 1) throw new Error(`Stock for ${item.sku} changed while closing; nothing was written, try again`);
      const location = stock.stockLocationId
        ? await tx.select().from(stockLocations).where(eq(stockLocations.id, stock.stockLocationId)).limit(1)
        : [];
      await tx.insert(stockMovements).values({
        itemCode: item.sku,
        movementType: "out",
        fromLocationCode: location[0]?.code ?? null,
        quantity: shipped,
        referenceType: "order",
        referenceId: String(input.orderId),
        reason: `closed as ${state}`,
        performedBy: input.performedBy ?? null,
      });
    }

    if (missing.length > 0) {
      await tx.insert(missingItems).values(missing.map(item => ({ glId: input.glId, orderId: input.orderId, ...item })));
    }
    await tx.update(glOrders).set({ status: state }).where(eq(glOrders.id, row.glOrder.id));
    await tx.update(orders).set({ status: state }).where(eq(orders.id, input.orderId));

    const remaining = await tx
      .select()
      .from(glOrders)
      .where(and(eq(glOrders.glId, input.glId), inArray(glOrders.status, ["queued", "picking", "sorting", "waiting_customer"])));
    if (remaining.length === 0) await tx.update(glBatches).set({ status: "completed" }).where(eq(glBatches.id, input.glId));

    await tx.insert(auditLogs).values({
      actorUserId: input.performedBy ?? null,
      action: "order.close",
      entityType: "order",
      entityId: row.order.orderNumber,
      outcome: "success",
      details: JSON.stringify({ status: state, missing: missing.length, unitsShipped: items.reduce((sum, item) => sum + Math.min(scanned.get(item.sku ?? "") ?? 0, item.quantity), 0) }),
    });
    return { status: state, missing } as const;
  });
}

const ORDER_NUMBER_COUNTER = "order";

export type OrderStatus = typeof orders.$inferSelect["status"];

// The only moves an order may make. Anything else is refused, so a stray click
// cannot drag an order backwards through the warehouse.
const ORDER_STATUS_TRANSITIONS: Record<string, readonly OrderStatus[]> = {
  new: ["confirmed", "cancelled"],
  confirmed: ["cancelled"],
  done: ["shipped"],
  shipped: ["delivered"],
};

export function allowedNextStatuses(status: OrderStatus): OrderStatus[] {
  return [...(ORDER_STATUS_TRANSITIONS[status] ?? [])];
}

// Gap-free document numbers: the counter row is locked in the same transaction
// that inserts the document, so two simultaneous creates get different numbers.
async function nextOrderNumber(tx: any) {
  await tx
    .insert(counters)
    .values({ name: ORDER_NUMBER_COUNTER, value: 0 })
    .onDuplicateKeyUpdate({ set: { name: ORDER_NUMBER_COUNTER } });
  const rows = await tx.select().from(counters).where(eq(counters.name, ORDER_NUMBER_COUNTER)).limit(1).for("update");
  const next = Number(rows[0]?.value ?? 0) + 1;
  await tx.update(counters).set({ value: next }).where(eq(counters.name, ORDER_NUMBER_COUNTER));
  return `VO-${String(next).padStart(6, "0")}`;
}

export type CreateOrderInput = {
  customerName: string;
  customerPhone: string;
  address: string;
  city: string;
  orderType?: "b2c" | "b2b";
  /** Set to false to charge the price sent for every line and skip the wholesale rule. */
  applyWholesale?: boolean;
  paymentMethod: "cod" | "credit_card" | "vodafone_cash" | "instapay";
  shippingFee?: number;
  items: { sku: string; quantity: number; unitPrice: number }[];
  createdBy?: number | null;
};

// Creates an order and its lines in one transaction. Order number, subtotal and
// total are computed here, never taken from the caller. It takes a plain object
// and returns a plain result so a future storefront can call this same function
// instead of re-implementing the rules.
export async function createOrder(input: CreateOrderInput) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  return database.transaction(tx => writeOrder(tx, input));
}

// Also used by the first-run seed so its demo order and seed marker commit together.
type OrderTransaction = Parameters<Parameters<NonNullable<Awaited<ReturnType<typeof getDb>>>["transaction"]>[0]>[0];
export async function writeOrder(tx: OrderTransaction, input: CreateOrderInput) {
  const customerName = input.customerName.trim();
  const customerPhone = input.customerPhone.trim();
  const address = input.address.trim();
  const city = input.city.trim();
  if (!customerName) throw new Error("Customer name is required");
  if (!customerPhone) throw new Error("Customer phone is required");
  if (!address) throw new Error("Address is required");
  if (!city) throw new Error("City is required");
  if (!input.items.length) throw new Error("An order needs at least one item");
  if (input.items.length > 100) throw new Error("An order can hold at most 100 lines");
  const shippingFee = Math.trunc(input.shippingFee ?? 0);
  if (!Number.isInteger(shippingFee) || shippingFee < 0) throw new Error("Shipping fee must be zero or more");

  const lines: { sku: string; productName: string; quantity: number; unitPrice: number; priceTier: PriceTier; lineTotal: number }[] = [];
  const seen = new Set<string>();
  // Pieces of each SKU across the whole order. Only consulted when
  // WHOLESALE_SCOPE is "cart"; with the "line" rule it is ignored.
  const quantityBySku = new Map<string, number>();
  for (const raw of input.items) {
    const sku = raw.sku.trim();
    quantityBySku.set(sku, (quantityBySku.get(sku) ?? 0) + Math.max(Math.trunc(Number(raw.quantity) || 0), 0));
  }
  for (const raw of input.items) {
    const sku = raw.sku.trim();
    if (!sku) throw new Error("Every line needs a SKU");
    if (seen.has(sku)) throw new Error(`SKU ${sku} is listed twice; put it on one line`);
    seen.add(sku);
    const quantity = Math.trunc(raw.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error(`Quantity for ${sku} must be a whole number of at least 1`);
    const unitPrice = Math.trunc(raw.unitPrice);
    if (!Number.isInteger(unitPrice) || unitPrice < 0) throw new Error(`Unit price for ${sku} must be zero or more`);
    const found = await tx.select().from(inventoryItems).where(eq(inventoryItems.sku, sku)).limit(1);
    if (!found[0]) throw new Error(`SKU ${sku} is not in inventory`);
    // The price list has the last word: a line that reaches the wholesale
    // threshold is charged the wholesale price, whoever sent what.
    const priced =
      input.applyWholesale === false
        ? { unitPrice, priceTier: "retail" as PriceTier, priceReason: "retail" as PriceReason }
        : priceForLine({ sku, quantity, unitPrice, productQuantity: quantityBySku.get(sku), orderType: input.orderType });
    lines.push({ sku, productName: found[0].productName, quantity, unitPrice: priced.unitPrice, priceTier: priced.priceTier, lineTotal: quantity * priced.unitPrice });
  }
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const total = subtotal + shippingFee;
  const orderNumber = await nextOrderNumber(tx);
  const [inserted] = await tx.insert(orders).values({
    orderNumber,
    customerName,
    customerPhone,
    address,
    city,
    orderType: input.orderType ?? "b2c",
    subtotal,
    shippingFee,
    total,
    paymentMethod: input.paymentMethod,
    status: "new",
  });
  const orderId = Number(inserted.insertId);
  await tx.insert(orderItems).values(lines.map(line => ({ orderId, ...line })));
  await tx.insert(auditLogs).values({
    actorUserId: input.createdBy ?? null,
    action: "order.create",
    entityType: "order",
    entityId: orderNumber,
    outcome: "success",
    details: JSON.stringify({ orderId, subtotal, shippingFee, total, lines: lines.length, wholesaleLines: lines.filter(line => line.priceTier === "wholesale").length }),
  });
  return { orderId, orderNumber, subtotal, shippingFee, total, items: lines } as const;
}

export async function setOrderStatus(input: { orderId: number; status: OrderStatus; actorUserId?: number | null }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  return database.transaction(async tx => {
    const rows = await tx.select().from(orders).where(eq(orders.id, input.orderId)).limit(1).for("update");
    const order = rows[0];
    if (!order) throw new Error("Order not found");
    if (order.status === input.status) throw new Error(`Order ${order.orderNumber} is already ${input.status}`);
    const allowed = allowedNextStatuses(order.status);
    if (!allowed.includes(input.status)) {
      throw new Error(`Cannot move ${order.orderNumber} from ${order.status} to ${input.status}. Allowed next: ${allowed.length ? allowed.join(", ") : "none"}`);
    }
    await tx.update(orders).set({ status: input.status }).where(eq(orders.id, order.id));
    await tx.insert(auditLogs).values({
      actorUserId: input.actorUserId ?? null,
      action: "order.status_change",
      entityType: "order",
      entityId: order.orderNumber,
      outcome: "success",
      details: JSON.stringify({ from: order.status, to: input.status }),
    });
    return { orderId: order.id, orderNumber: order.orderNumber, from: order.status, to: input.status } as const;
  });
}

export async function listOrders(input: { status?: OrderStatus; search?: string; orderType?: "b2c" | "b2b"; limit?: number } = {}) {
  const database = await getDb();
  if (!database) return [];
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 100), 1), 500);
  const conditions = [];
  if (input.status) conditions.push(eq(orders.status, input.status));
  if (input.orderType) conditions.push(eq(orders.orderType, input.orderType));
  const search = input.search?.trim();
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(or(like(orders.orderNumber, pattern), like(orders.customerName, pattern), like(orders.customerPhone, pattern)));
  }
  const rows = await database
    .select({
      order: orders,
      totalUnits: sql<number>`coalesce(sum(${orderItems.quantity}), 0)`,
      lineCount: sql<number>`count(${orderItems.id})`,
      wholesaleLines: sql<number>`coalesce(sum(case when ${orderItems.priceTier} = 'wholesale' then 1 else 0 end), 0)`,
    })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .groupBy(orders.id)
    .orderBy(desc(orders.createdAt))
    .limit(limit);
  return rows.map(row => ({ ...row.order, totalUnits: Number(row.totalUnits ?? 0), lineCount: Number(row.lineCount ?? 0), wholesaleLines: Number(row.wholesaleLines ?? 0) }));
}

export async function getOrder(orderId: number) {
  const database = await getDb();
  if (!database) return null;
  const rows = await database.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!rows[0]) return null;
  const items = await database.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  return { order: rows[0], items, allowedNextStatuses: allowedNextStatuses(rows[0].status) };
}

export async function listMissingItems(limit = 100) {
  const database = await getDb();
  if (!database) return [];
  return database
    .select({ missing: missingItems, order: orders, batch: glBatches })
    .from(missingItems)
    .innerJoin(orders, eq(missingItems.orderId, orders.id))
    .innerJoin(glBatches, eq(missingItems.glId, glBatches.id))
    .orderBy(desc(missingItems.createdAt))
    .limit(Math.min(Math.max(limit, 1), 250));
}

export async function listLocations() {
  const database = await getDb();
  if (!database) return [];
  return database.select().from(stockLocations).orderBy(stockLocations.code).limit(500);
}

export async function recordPrintEvent(input: { orderId: number; glId?: number; paperSize: string; printType: "initial" | "reprint"; createdBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  await database.insert(printEvents).values(input);
  await createAuditLog({
    actorUserId: input.createdBy,
    action: input.printType === "reprint" ? "order.label_reprint" : "order.label_print",
    entityType: "order",
    entityId: String(input.orderId),
    outcome: "success",
    details: JSON.stringify({ paperSize: input.paperSize }),
  });
  return { success: true } as const;
}

export async function getOrderLabel(orderId: number) {
  const database = await getDb();
  if (!database) return null;
  const order = await database.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order[0]) return null;
  const items = await database.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  return { order: order[0], items };
}
