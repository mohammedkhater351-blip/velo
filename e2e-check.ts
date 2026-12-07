import "dotenv/config";
import { and, desc, eq } from "drizzle-orm";
import { glOrders, inventoryItems, orderItems, orders, stockLocations, stockMovements } from "./drizzle/schema";
import { getDb } from "./server/db";
import { beginGlStage, closeOrder, createNextGl, createOrder, scanPicking, scanSorting, setOrderStatus } from "./server/operations";

function line(title: string) {
  console.log(`\n=== ${title}`);
}

async function stockBySku() {
  const db = (await getDb())!;
  const rows = await db.select().from(inventoryItems).orderBy(inventoryItems.sku);
  return new Map(rows.map(row => [row.sku, row.quantity]));
}

async function main() {
  const db = (await getDb())!;
  const before = await stockBySku();

  line("1. create an order through operations.createOrder");
  const created = await createOrder({
    customerName: "E2E Test Customer",
    customerPhone: "01111111111",
    address: "5 Test Street",
    city: "Giza",
    paymentMethod: "cod",
    shippingFee: 25,
    items: [
      { sku: "DEMO-ACC-002", quantity: 3, unitPrice: 80 },
      { sku: "DEMO-ACC-005", quantity: 2, unitPrice: 40 },
    ],
  });
  console.log(created);

  line("2. server-side totals (client sent none)");
  const stored = await db.select().from(orders).where(eq(orders.id, created.orderId)).limit(1);
  console.log({ subtotal: stored[0].subtotal, shipping: stored[0].shippingFee, total: stored[0].total, status: stored[0].status, orderNumber: stored[0].orderNumber });
  const storedItems = await db.select().from(orderItems).where(eq(orderItems.orderId, created.orderId));
  console.log(storedItems.map(item => ({ sku: item.sku, qty: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal })));

  line("3. a bad SKU is refused");
  try {
    await createOrder({ customerName: "x", customerPhone: "1", address: "a", city: "c", paymentMethod: "cod", items: [{ sku: "NOPE-999", quantity: 1, unitPrice: 1 }] });
    console.log("UNEXPECTED: bad SKU accepted");
  } catch (error) {
    console.log("refused:", (error as Error).message);
  }

  line("4. status allow-list");
  console.log("new -> confirmed:", await setOrderStatus({ orderId: created.orderId, status: "confirmed" }));
  try {
    await setOrderStatus({ orderId: created.orderId, status: "delivered" });
    console.log("UNEXPECTED: confirmed -> delivered accepted");
  } catch (error) {
    console.log("refused:", (error as Error).message);
  }
  await setOrderStatus({ orderId: created.orderId, status: "cancelled" });

  line("5. create a GL (oldest ready order) and walk it");
  const gl = await createNextGl(1);
  console.log(gl);
  const glRows = await db.select().from(glOrders).where(eq(glOrders.glId, gl.glId));
  const orderId = glRows[0].orderId;
  const orderLocationCode = glRows[0].orderLocationCode;
  const target = (await db.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  console.log("working on", target.orderNumber, "at", orderLocationCode);

  await beginGlStage(gl.glId, "picking");
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  for (const item of items) {
    const inv = (await db.select().from(inventoryItems).where(eq(inventoryItems.sku, item.sku!)).limit(1))[0];
    const loc = (await db.select().from(stockLocations).where(eq(stockLocations.id, inv.stockLocationId!)).limit(1))[0];
    for (let i = 0; i < item.quantity; i += 1) {
      await scanPicking({ glId: gl.glId, orderId, sku: item.sku!, stockLocationCode: loc.code });
    }
    console.log(`picked ${item.quantity} x ${item.sku} from ${loc.code}`);
  }
  await beginGlStage(gl.glId, "sorting");
  for (const item of items) {
    for (let i = 0; i < item.quantity; i += 1) {
      await scanSorting({ glId: gl.glId, orderId, sku: item.sku!, orderLocationCode });
    }
    console.log(`sorted ${item.quantity} x ${item.sku}`);
  }

  line("6. close the order (stock should leave)");
  console.log(await closeOrder({ glId: gl.glId, orderId, performedBy: 1 }));

  line("7. close it again (must be refused)");
  try {
    await closeOrder({ glId: gl.glId, orderId, performedBy: 1 });
    console.log("UNEXPECTED: second close accepted");
  } catch (error) {
    console.log("refused:", (error as Error).message);
  }

  line("8. stock before/after for the SKUs in that order");
  const after = await stockBySku();
  for (const item of items) {
    console.log(`${item.sku}: ${before.get(item.sku!)} -> ${after.get(item.sku!)} (ordered ${item.quantity})`);
  }

  line("9. out movements written");
  const movements = await db
    .select()
    .from(stockMovements)
    .where(and(eq(stockMovements.movementType, "out"), eq(stockMovements.referenceType, "order")))
    .orderBy(desc(stockMovements.id))
    .limit(10);
  console.log(movements.map(m => ({ sku: m.itemCode, qty: m.quantity, from: m.fromLocationCode, ref: m.referenceId, reason: m.reason })));

  line("10. final order status");
  const finalOrder = (await db.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  console.log({ orderNumber: finalOrder.orderNumber, status: finalOrder.status });
}

main()
  .then(() => process.exit(0))
  .catch(error => {
    console.error("E2E FAILED:", error);
    process.exit(1);
  });
