import { and, desc, eq, like, or, sql } from "drizzle-orm";
import {
  inventoryItems,
  orders,
  orderItems,
  receivingItems,
  receivingSessions,
  stockLocations,
  stockMovements,
  systemIssues,
} from "../drizzle/schema";
import { createAuditLog, getDb } from "./db";

function nextReceivingNumber(last?: string) {
  const value = last ? Number(last.replace(/^RCV/, "")) : 0;
  return `RCV${String(value + 1).padStart(6, "0")}`;
}

export async function createReceivingSession(input: { invoiceReference: string; supplier: string; receivingDate: Date; reference?: string; createdBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const latest = await database.select().from(receivingSessions).orderBy(desc(receivingSessions.id)).limit(1);
  const receivingNumber = nextReceivingNumber(latest[0]?.receivingNumber);
  const result = await database.insert(receivingSessions).values({ receivingNumber, invoiceReference: input.invoiceReference, supplier: input.supplier, receivingDate: input.receivingDate, reference: input.reference ?? null, createdBy: input.createdBy });
  await createAuditLog({ actorUserId: input.createdBy, action: "receiving.create", entityType: "receiving", entityId: receivingNumber, outcome: "success", details: JSON.stringify({ invoiceReference: input.invoiceReference, supplier: input.supplier }) });
  return { id: Number(result[0].insertId), receivingNumber };
}

export async function listReceivingSessions(limit = 100) {
  const database = await getDb();
  if (!database) return [];
  return database.select().from(receivingSessions).orderBy(desc(receivingSessions.createdAt)).limit(Math.min(Math.max(limit, 1), 250));
}

export async function updateReceivingSession(input: { sessionId: number; invoiceReference: string; supplier: string; receivingDate: Date; reference?: string; updatedBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const existing = await database.select().from(receivingSessions).where(eq(receivingSessions.id, input.sessionId)).limit(1);
  if (!existing[0]) throw new Error("Receiving session not found");
  await database.update(receivingSessions).set({ invoiceReference: input.invoiceReference.trim(), supplier: input.supplier.trim(), receivingDate: input.receivingDate, reference: input.reference?.trim() || null }).where(eq(receivingSessions.id, input.sessionId));
  await createAuditLog({ actorUserId: input.updatedBy, action: "receiving.update", entityType: "receiving", entityId: existing[0].receivingNumber, outcome: "success", details: JSON.stringify({ invoiceReference: input.invoiceReference, supplier: input.supplier }) });
  return { success: true } as const;
}

export async function getReceivingDetails(sessionId: number) {
  const database = await getDb();
  if (!database) return null;
  const session = await database.select().from(receivingSessions).where(eq(receivingSessions.id, sessionId)).limit(1);
  if (!session[0]) return null;
  const items = await database.select().from(receivingItems).where(eq(receivingItems.sessionId, sessionId)).orderBy(receivingItems.id);
  return { session: session[0], items };
}

export async function receiveItem(input: { sessionId: number; itemCode: string; ozil?: string; barcode?: string; productName: string; quantity: number; stockLocationCode?: string; issueType?: "short_received" | "damage_on_receiving" | "wrong_item" | "system_issue" | "missing_from_shipment"; reference?: string; performedBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  if (input.quantity < 1) throw new Error("Quantity must be greater than zero");
  const session = await database.select().from(receivingSessions).where(eq(receivingSessions.id, input.sessionId)).limit(1);
  if (!session[0]) throw new Error("Receiving session not found");
  if (["completed", "putaway"].includes(session[0].status)) throw new Error("Receiving session is not open");
  const existing = await database.select().from(receivingItems).where(and(eq(receivingItems.sessionId, input.sessionId), eq(receivingItems.itemCode, input.itemCode))).limit(1);
  let receivingItemId: number;
  if (existing[0]) {
    receivingItemId = existing[0].id;
    await database.update(receivingItems).set({ receivedQuantity: sql`${receivingItems.receivedQuantity} + ${input.quantity}`, issueType: input.issueType ?? existing[0].issueType, reference: input.reference ?? existing[0].reference }).where(eq(receivingItems.id, existing[0].id));
  } else {
    const [itemResult] = await database.insert(receivingItems).values({ sessionId: input.sessionId, itemCode: input.itemCode, ozil: input.ozil ?? input.itemCode, barcode: input.barcode ?? null, productName: input.productName, receivedQuantity: input.quantity, stockLocationCode: input.stockLocationCode ?? null, issueType: input.issueType, reference: input.reference ?? null });
    receivingItemId = Number(itemResult.insertId);
  }
  await database.update(receivingSessions).set({ status: input.issueType ? "issue" : "open" }).where(eq(receivingSessions.id, input.sessionId));
  if (input.issueType) {
    const mappedIssue = input.issueType === "damage_on_receiving" ? "damage" : input.issueType === "short_received" ? "short_delivery" : "system_issue";
    await database.insert(systemIssues).values({ itemCode: input.itemCode, issueType: mappedIssue, description: `${input.issueType} during receiving ${session[0].receivingNumber}`, createdBy: input.performedBy });
  }
  const existingInventory = await database.select().from(inventoryItems).where(eq(inventoryItems.sku, input.itemCode)).limit(1);
  if (existingInventory[0]) {
    await database.update(inventoryItems).set({ receivedQuantity: sql`${inventoryItems.receivedQuantity} + ${input.quantity}` }).where(eq(inventoryItems.id, existingInventory[0].id));
  } else {
    await database.insert(inventoryItems).values({ sku: input.itemCode, ozil: input.ozil ?? input.itemCode, barcode: input.barcode ?? input.itemCode, productName: input.productName, quantity: 0, receivedQuantity: input.quantity, currentState: "out_of_stock" });
  }
  await database.insert(stockMovements).values({ itemCode: input.itemCode, movementType: input.issueType === "damage_on_receiving" ? "damage" : "receive", quantity: input.quantity, referenceType: "receiving", referenceId: String(input.sessionId), reason: input.issueType ?? null, performedBy: input.performedBy });
  await createAuditLog({ actorUserId: input.performedBy, action: "receiving.scan", entityType: "receiving_item", entityId: input.itemCode, outcome: "success", details: JSON.stringify({ sessionId: input.sessionId, quantity: input.quantity, issueType: input.issueType ?? null }) });
  if (input.stockLocationCode && !input.issueType) await putAwayItem({ receivingItemId, stockLocationCode: input.stockLocationCode, quantity: input.quantity, performedBy: input.performedBy });
  return { success: true, receivingItemId, stockLocationCode: input.stockLocationCode ?? null } as const;
}

export async function putAwayItem(input: { receivingItemId: number; stockLocationCode: string; quantity: number; performedBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  if (input.quantity < 1) throw new Error("Quantity must be greater than zero");
  const rows = await database.select().from(receivingItems).where(eq(receivingItems.id, input.receivingItemId)).limit(1);
  const item = rows[0];
  if (!item) throw new Error("Receiving item not found");
  const session = await database.select().from(receivingSessions).where(eq(receivingSessions.id, item.sessionId)).limit(1);
  if (!session[0] || session[0].status === "completed") throw new Error("Receiving session is closed");
  const availableToPutAway = item.receivedQuantity - item.putAwayQuantity;
  if (input.quantity > availableToPutAway) throw new Error("Put Away quantity exceeds received quantity");
  let location = await database.select().from(stockLocations).where(eq(stockLocations.code, input.stockLocationCode)).limit(1);
  if (!location[0]) {
    await database.insert(stockLocations).values({ code: input.stockLocationCode, locationType: "stock", active: 1 });
    location = await database.select().from(stockLocations).where(eq(stockLocations.code, input.stockLocationCode)).limit(1);
  }
  const locationId = location[0]?.id;
  if (!locationId) throw new Error("Stock location could not be created");
  const inventory = await database.select().from(inventoryItems).where(eq(inventoryItems.sku, item.itemCode)).limit(1);
  if (inventory[0]) {
    await database.update(inventoryItems).set({ stockLocationId: locationId, quantity: sql`${inventoryItems.quantity} + ${input.quantity}`, currentState: "available" }).where(eq(inventoryItems.id, inventory[0].id));
  } else {
    await database.insert(inventoryItems).values({ sku: item.itemCode, ozil: item.ozil, barcode: item.barcode ?? item.itemCode, productName: item.productName, stockLocationId: locationId, quantity: input.quantity, receivedQuantity: item.receivedQuantity, currentState: "available" });
  }
  const newPutAway = item.putAwayQuantity + input.quantity;
  await database.update(receivingItems).set({ putAwayQuantity: newPutAway, stockLocationCode: input.stockLocationCode }).where(eq(receivingItems.id, input.receivingItemId));
  await database.update(receivingSessions).set({ status: newPutAway >= item.receivedQuantity ? "completed" : "putaway" }).where(eq(receivingSessions.id, item.sessionId));
  await database.insert(stockMovements).values({ itemCode: item.itemCode, movementType: "putaway", fromLocationCode: null, toLocationCode: input.stockLocationCode, quantity: input.quantity, referenceType: "receiving_item", referenceId: String(item.id), performedBy: input.performedBy });
  await createAuditLog({ actorUserId: input.performedBy, action: "stock.putaway", entityType: "receiving_item", entityId: String(item.id), outcome: "success", details: JSON.stringify({ itemCode: item.itemCode, location: input.stockLocationCode, quantity: input.quantity }) });
  return { success: true, stockLocationCode: input.stockLocationCode } as const;
}

export async function listStockReport(limit = 10_000) {
  const database = await getDb();
  if (!database) return [];
  return database.select({ item: inventoryItems, location: stockLocations }).from(inventoryItems).leftJoin(stockLocations, eq(inventoryItems.stockLocationId, stockLocations.id)).orderBy(inventoryItems.sku).limit(Math.min(Math.max(limit, 1), 10_000));
}

export async function listLocationReport(limit = 500) {
  const database = await getDb();
  if (!database) return [];
  return database.select({ item: inventoryItems, location: stockLocations }).from(inventoryItems).innerJoin(stockLocations, eq(inventoryItems.stockLocationId, stockLocations.id)).orderBy(stockLocations.code, inventoryItems.sku).limit(Math.min(Math.max(limit, 1), 10_000));
}

export async function enquiry(value: string) {
  const database = await getDb();
  if (!database) return { orders: [], items: [], locations: [] };
  const query = value.trim();
  if (!query) return { orders: [], items: [], locations: [] };
  const [orderRows, itemRows, locationRows] = await Promise.all([
    database.select().from(orders).where(like(orders.orderNumber, `%${query}%`)).orderBy(desc(orders.createdAt)).limit(50),
    database.select({ item: inventoryItems, location: stockLocations }).from(inventoryItems).leftJoin(stockLocations, eq(inventoryItems.stockLocationId, stockLocations.id)).where(or(like(inventoryItems.sku, `%${query}%`), like(inventoryItems.ozil, `%${query}%`), like(inventoryItems.productName, `%${query}%`))).limit(100),
    database.select({ item: inventoryItems, location: stockLocations }).from(inventoryItems).innerJoin(stockLocations, eq(inventoryItems.stockLocationId, stockLocations.id)).where(like(stockLocations.code, `%${query}%`)).limit(100),
  ]);
  const orderIds = orderRows.map(row => row.id);
  const orderItemsRows = orderIds.length ? await database.select().from(orderItems).where(sql`${orderItems.orderId} in (${sql.join(orderIds.map(id => sql`${id}`), sql`, `)})`) : [];
  return { orders: orderRows, items: itemRows, locations: locationRows, orderItems: orderItemsRows };
}

export async function customerCrm(value: string) {
  const database = await getDb();
  if (!database) return [];
  const query = value.trim();
  if (!query) return [];
  const rows = await database.select({
    id: orders.id,
    orderNumber: orders.orderNumber,
    shipmentOrder: orders.shipmentOrder,
    customerName: orders.customerName,
    customerPhone: orders.customerPhone,
    address: orders.address,
    city: orders.city,
    total: orders.total,
    paymentMethod: orders.paymentMethod,
    status: orders.status,
    createdAt: orders.createdAt,
    updatedAt: orders.updatedAt,
  }).from(orders).where(or(eq(orders.orderNumber, query), like(orders.orderNumber, `%${query}%`), eq(orders.shipmentOrder, query), like(orders.shipmentOrder, `%${query}%`))).orderBy(desc(orders.updatedAt)).limit(50);
  return rows.map(row => ({ ...row, accepted: row.status === "confirmed", acceptedLabel: row.status === "confirmed" ? "Order Accepted" : row.status.replaceAll("_", " ") }));
}

export async function listSystemIssues(limit = 250) {
  const database = await getDb();
  if (!database) return [];
  return database.select().from(systemIssues).orderBy(desc(systemIssues.createdAt)).limit(Math.min(Math.max(limit, 1), 500));
}

export async function listClosedOrders(limit = 500) {
  const database = await getDb();
  if (!database) return [];
  return database.select().from(orders).where(or(eq(orders.status, "done"), eq(orders.status, "missing"))).orderBy(desc(orders.updatedAt)).limit(Math.min(Math.max(limit, 1), 1000));
}

export async function createStockAdjustment(input: { itemCode: string; quantity: number; reason: "counting_difference" | "damage" | "lost" | "data_correction"; performedBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const item = await database.select().from(inventoryItems).where(eq(inventoryItems.sku, input.itemCode)).limit(1);
  if (!item[0]) throw new Error("Item Code not found");
  const nextQuantity = Math.max(0, item[0].quantity + input.quantity);
  await database.update(inventoryItems).set({ quantity: nextQuantity, currentState: nextQuantity > 0 ? "available" : "out_of_stock" }).where(eq(inventoryItems.id, item[0].id));
  await database.insert(stockMovements).values({ itemCode: input.itemCode, movementType: input.reason === "damage" ? "damage" : "adjustment", quantity: input.quantity, reason: input.reason, performedBy: input.performedBy });
  await createAuditLog({ actorUserId: input.performedBy, action: "stock.adjustment", entityType: "inventory_item", entityId: input.itemCode, outcome: "success", details: JSON.stringify({ quantity: input.quantity, reason: input.reason }) });
  return { success: true, quantity: nextQuantity } as const;
}
