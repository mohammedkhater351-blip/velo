// Demo data for a first run.
//
// Everything here is obviously fake: SKUs start with DEMO-, the customer is
// "Demo Customer", and the prices are round numbers. It exists so the screens
// have something in them on the first day, and so one order can be walked
// through the warehouse end to end.
//
//   pnpm seed
//
// It is safe to run twice: the demo products and the test order are only added
// when inventory is empty (pass --force to add them again), and the first login
// is only created when no login exists at all.

import "dotenv/config";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { internalCredentials, inventoryItems, stockLocations, stockMovements } from "../drizzle/schema";
import { getDb } from "./db";
import { createInternalUser } from "./internalAuth";
import { createOrder } from "./operations";

const LOCATIONS = ["A-01-01", "A-01-02", "B-02-01"];

const PRODUCTS = [
  { sku: "DEMO-ACC-001", productName: "Demo Phone Case - Black", quantity: 40, location: "A-01-01", price: 150 },
  { sku: "DEMO-ACC-002", productName: "Demo USB-C Cable 1m", quantity: 60, location: "A-01-01", price: 80 },
  { sku: "DEMO-ACC-003", productName: "Demo Wireless Earbuds", quantity: 25, location: "A-01-02", price: 900 },
  { sku: "DEMO-ACC-004", productName: "Demo Power Bank 10000mAh", quantity: 18, location: "A-01-02", price: 650 },
  { sku: "DEMO-ACC-005", productName: "Demo Screen Protector", quantity: 120, location: "B-02-01", price: 40 },
  { sku: "DEMO-ACC-006", productName: "Demo Phone Stand", quantity: 35, location: "B-02-01", price: 120 },
  { sku: "DEMO-ACC-007", productName: "Demo Fast Charger 20W", quantity: 45, location: "A-01-01", price: 350 },
  { sku: "DEMO-ACC-008", productName: "Demo Wired Earphones", quantity: 70, location: "B-02-01", price: 180 },
  { sku: "DEMO-ACC-009", productName: "Demo Bluetooth Headphones", quantity: 22, location: "A-01-02", price: 1250 },
];

async function ensureFirstLogin(database: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  // A brand new database has no login at all: the only way to create a user is
  // the Create User screen, which needs a signed-in leader. So the first run
  // creates one and writes the password next to the app.
  const rows = await database.select({ count: sql<number>`count(*)` }).from(internalCredentials);
  if (Number(rows[0]?.count ?? 0) > 0) return;
  // On a hosted instance nobody can read demo-login.txt, so allow a fixed
  // password to come from the environment instead.
  const password = process.env.DEMO_LEADER_PASSWORD?.trim() || `Velo-${randomBytes(6).toString("base64url")}`;
  await createInternalUser({ username: "leader", name: "Demo Leader", role: "leader", password });
  writeFileSync("demo-login.txt", `username: leader\npassword: ${password}\n\nDemo login created by "pnpm seed". There is no password-change screen yet.\n`);
  console.log(`First login created: username "leader", password "${password}" (also written to demo-login.txt).`);
}

async function main() {
  const force = process.argv.includes("--force");
  const database = await getDb();
  if (!database) throw new Error("DATABASE_URL is not set or the database is not reachable");

  await ensureFirstLogin(database);

  const existing = await database.select({ count: sql<number>`count(*)` }).from(inventoryItems);
  if (Number(existing[0]?.count ?? 0) > 0 && !force) {
    console.log(`Inventory already holds ${existing[0]?.count} items. Skipping demo products and the test order. Use --force to add them again.`);
    return;
  }

  const locationIds = new Map<string, number>();
  for (const code of LOCATIONS) {
    await database.insert(stockLocations).values({ code, locationType: "stock", active: 1 }).onDuplicateKeyUpdate({ set: { active: 1 } });
    const rows = await database.select().from(stockLocations).where(eq(stockLocations.code, code)).limit(1);
    if (rows[0]) locationIds.set(code, rows[0].id);
  }
  console.log(`Stock locations ready: ${LOCATIONS.join(", ")}`);

  for (const product of PRODUCTS) {
    const locationId = locationIds.get(product.location) ?? null;
    await database
      .insert(inventoryItems)
      .values({
        sku: product.sku,
        ozil: `${product.sku}-OZ`,
        barcode: `${product.sku}-BAR`,
        productName: product.productName,
        stockLocationId: locationId,
        quantity: product.quantity,
        receivedQuantity: product.quantity,
        currentState: "available",
      })
      .onDuplicateKeyUpdate({ set: { productName: product.productName, stockLocationId: locationId } });
    await database.insert(stockMovements).values({
      itemCode: product.sku,
      movementType: "receive",
      toLocationCode: product.location,
      quantity: product.quantity,
      referenceType: "seed",
      referenceId: "demo-data",
      reason: "demo seed",
    });
  }
  console.log(`${PRODUCTS.length} demo products in stock.`);

  const order = await createOrder({
    customerName: "Demo Customer (test order)",
    customerPhone: "01000000000",
    address: "12 Demo Street, Demo Building, floor 3",
    city: "Cairo",
    orderType: "b2c",
    paymentMethod: "cod",
    shippingFee: 50,
    items: [
      { sku: "DEMO-ACC-001", quantity: 2, unitPrice: 150 },
      { sku: "DEMO-ACC-003", quantity: 1, unitPrice: 900 },
    ],
  });

  console.log(`Test order ${order.orderNumber} created: subtotal ${order.subtotal}, shipping ${order.shippingFee}, total ${order.total}. Status: new.`);
  console.log("Next: open the app, go to Work Order, press Create GL, then pick, sort and close the order to see stock leave.");
}

main()
  .then(() => process.exit(0))
  .catch(error => {
    console.error("Seed failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
