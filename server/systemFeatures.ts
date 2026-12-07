import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { customerComplaints, inventoryItems, orders, printers, receivingItems, users } from "../drizzle/schema";
import { createAuditLog, getDb } from "./db";
import { storagePut } from "./storage";

function decodeImageDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([a-zA-Z0-9+/=]+)$/);
  if (!match) throw new Error("Only PNG, JPG or WEBP images are supported");
  const [, contentType, encoded] = match;
  if (encoded.length > 1_400_000) throw new Error("Image is too large; maximum size is 1 MB");
  return { contentType, buffer: Buffer.from(encoded, "base64") };
}

async function saveImage(path: string, dataUrl: string) {
  const { contentType, buffer } = decodeImageDataUrl(dataUrl);
  return storagePut(path, buffer, contentType);
}

export async function listPrinters() {
  const database = await getDb();
  if (!database) return [];
  return database.select().from(printers).where(eq(printers.active, 1)).orderBy(desc(printers.isDefault), printers.name);
}

export async function addPrinter(input: { name: string; paperSize: string; printerType: "thermal" | "a4"; createdBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const countRows = await database.select({ id: printers.id }).from(printers).where(eq(printers.active, 1));
  if (countRows.length >= 10) throw new Error("You can connect up to 10 printers");
  const existing = await database.select().from(printers).where(and(eq(printers.name, input.name.trim()), eq(printers.active, 1))).limit(1);
  if (existing[0]) throw new Error("Printer name already exists");
  const [result] = await database.insert(printers).values({ name: input.name.trim(), paperSize: input.paperSize, printerType: input.printerType, createdBy: input.createdBy, isDefault: countRows.length === 0 ? 1 : 0 });
  await createAuditLog({ actorUserId: input.createdBy, action: "printer.connect", entityType: "printer", entityId: String(result.insertId), outcome: "success", details: JSON.stringify({ name: input.name, paperSize: input.paperSize, printerType: input.printerType }) });
  return { id: Number(result.insertId) } as const;
}

export async function setDefaultPrinter(input: { printerId: number; userId: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  await database.update(printers).set({ isDefault: 0 }).where(eq(printers.active, 1));
  await database.update(printers).set({ isDefault: 1 }).where(and(eq(printers.id, input.printerId), eq(printers.active, 1)));
  await createAuditLog({ actorUserId: input.userId, action: "printer.set_default", entityType: "printer", entityId: String(input.printerId), outcome: "success", details: null });
  return { success: true } as const;
}

export async function removePrinter(input: { printerId: number; userId: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  await database.update(printers).set({ active: 0, isDefault: 0 }).where(eq(printers.id, input.printerId));
  await createAuditLog({ actorUserId: input.userId, action: "printer.disconnect", entityType: "printer", entityId: String(input.printerId), outcome: "success", details: null });
  return { success: true } as const;
}

export async function saveReceivingProductImage(input: { receivingItemId: number; dataUrl: string; userId: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const rows = await database.select().from(receivingItems).where(eq(receivingItems.id, input.receivingItemId)).limit(1);
  if (!rows[0]) throw new Error("Receiving item not found");
  const uploaded = await saveImage(`products/${rows[0].itemCode}`, input.dataUrl);
  await database.update(receivingItems).set({ productImageUrl: uploaded.url }).where(eq(receivingItems.id, input.receivingItemId));
  await database.update(inventoryItems).set({ productImageUrl: uploaded.url }).where(eq(inventoryItems.sku, rows[0].itemCode));
  await createAuditLog({ actorUserId: input.userId, action: "product.image_update", entityType: "inventory_item", entityId: rows[0].itemCode, outcome: "success", details: null });
  return { url: uploaded.url } as const;
}

export async function createCustomerComplaint(input: { orderId: number; itemCode?: string; issueDescription: string; photoName?: string; photoDataUrl?: string; createdBy: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const orderRows = await database.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
  const order = orderRows[0];
  if (!order) throw new Error("Order not found");
  const uploaded = input.photoDataUrl ? await saveImage(`crm-complaints/${input.orderId}`, input.photoDataUrl) : null;
  const [result] = await database.insert(customerComplaints).values({ orderId: order.id, itemCode: input.itemCode?.trim() || null, customerName: order.customerName, customerPhone: order.customerPhone, issueDescription: input.issueDescription.trim(), photoUrl: uploaded?.url ?? null, photoName: input.photoName?.slice(0, 255) ?? null, createdBy: input.createdBy });
  await createAuditLog({ actorUserId: input.createdBy, action: "crm.complaint_create", entityType: "order", entityId: String(order.id), outcome: "success", details: JSON.stringify({ itemCode: input.itemCode ?? null, hasPhoto: Boolean(uploaded) }) });
  return { id: Number(result.insertId) } as const;
}

export async function listCustomerComplaints(orderIds?: number[]) {
  const database = await getDb();
  if (!database) return [];
  const rows = await database.select({ complaint: customerComplaints, order: orders }).from(customerComplaints).innerJoin(orders, eq(customerComplaints.orderId, orders.id)).where(orderIds?.length ? inArray(customerComplaints.orderId, orderIds) : undefined).orderBy(desc(customerComplaints.createdAt));
  return rows.map(row => ({ ...row.complaint, orderNumber: row.order.orderNumber }));
}
