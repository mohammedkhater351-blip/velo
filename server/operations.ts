import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  glBatches,
  glOrders,
  inventoryItems,
  missingItems,
  orderItems,
  orders,
  pickingScans,
  printEvents,
  stockLocations,
  systemSettings,
} from "../drizzle/schema";
import { createAuditLog, getDb } from "./db";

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

export async function closeOrder(input: { glId: number; orderId: number }) {
  const { database, glOrder } = await getGlOrder(input.glId, input.orderId);
  const items = await database.select().from(orderItems).where(eq(orderItems.orderId, input.orderId));
  const scans = await database.select().from(pickingScans).where(and(eq(pickingScans.glId, input.glId), eq(pickingScans.orderId, input.orderId), eq(pickingScans.scanType, "sorting")));
  const scanned = new Map<string, number>();
  for (const scan of scans) scanned.set(scan.sku, (scanned.get(scan.sku) ?? 0) + scan.quantity);

  const missing = items.flatMap(item => {
    const actual = scanned.get(item.sku ?? "") ?? 0;
    return actual < item.quantity ? [{ sku: item.sku, productName: item.productName, expectedQuantity: item.quantity, scannedQuantity: actual, missingQuantity: item.quantity - actual }] : [];
  });
  const state = missing.length > 0 ? "missing" : "done";
  if (missing.length > 0) {
    await database.insert(missingItems).values(missing.map(item => ({ glId: input.glId, orderId: input.orderId, ...item })));
  }
  await database.update(glOrders).set({ status: state }).where(eq(glOrders.id, glOrder.id));
  await database.update(orders).set({ status: state }).where(eq(orders.id, input.orderId));

  const remaining = await database.select().from(glOrders).where(and(eq(glOrders.glId, input.glId), inArray(glOrders.status, ["queued", "picking", "sorting", "waiting_customer"])));
  if (remaining.length === 0) await database.update(glBatches).set({ status: "completed" }).where(eq(glBatches.id, input.glId));
  return { status: state, missing } as const;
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
