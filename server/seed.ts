import "dotenv/config";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { internalCredentials, inventoryItems, stockLocations, stockMovements, systemSettings } from "../drizzle/schema";
import { getDb } from "./db";
import { createInternalUser } from "./internalAuth";
import { writeOrder } from "./operations";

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

const SEED_KEY = "velo.demo_seed.v1";

export async function runSeed({ force = false, hosted = false } = {}) {
  const database = await getDb();
  if (!database) throw new Error("DATABASE_URL is required.");

  const accounts = await database.select({ id: internalCredentials.id }).from(internalCredentials).limit(1);
  if (!accounts.length) {
    const configured = process.env.DEMO_LEADER_PASSWORD?.trim();
    if (hosted && (!configured || configured.length < 12)) {
      throw new Error("Set DEMO_LEADER_PASSWORD to at least 12 characters before first startup.");
    }
    const password = configured || `Velo-${randomBytes(12).toString("base64url")}`;
    if (!configured) writeFileSync("demo-login.txt", `username: leader\npassword: ${password}\n`, { mode: 0o600 });
    await createInternalUser({ username: "leader", name: "Demo Leader", role: "leader", password });
    console.log(configured ? 'Created first login: "leader".' : 'Created first login: "leader". See local demo-login.txt.');
  }

  return database.transaction(async tx => {
    // The marker, stock and sample order commit together. Existing stock is
    // never overwritten on an unattended boot, even if later emptied.
    const [marker] = await tx.select().from(systemSettings).where(eq(systemSettings.settingKey, SEED_KEY)).limit(1);
    if (marker && !force) return "already seeded";
    const [existing] = await tx.select({ count: sql<number>`count(*)` }).from(inventoryItems);
    const skip = Number(existing?.count ?? 0) > 0 && !force;
    if (!marker) await tx.insert(systemSettings).values({ settingKey: SEED_KEY, settingValue: skip ? "existing stock" : "seeded" });
    if (skip) return "kept existing stock";

    const locationIds = new Map<string, number>();
    for (const code of LOCATIONS) {
      await tx.insert(stockLocations).values({ code, locationType: "stock", active: 1 }).onDuplicateKeyUpdate({ set: { active: 1 } });
      const [row] = await tx.select().from(stockLocations).where(eq(stockLocations.code, code)).limit(1);
      if (!row) throw new Error("Demo stock location was not created.");
      locationIds.set(code, row.id);
    }
    for (const product of PRODUCTS) {
      const [existingItem] = await tx.select({ id: inventoryItems.id }).from(inventoryItems).where(eq(inventoryItems.sku, product.sku)).limit(1);
      if (existingItem) continue;
      await tx.insert(inventoryItems).values({
        sku: product.sku, ozil: `${product.sku}-OZ`, barcode: `${product.sku}-BAR`, productName: product.productName,
        stockLocationId: locationIds.get(product.location), quantity: product.quantity, receivedQuantity: product.quantity, currentState: "available",
      });
      await tx.insert(stockMovements).values({
        itemCode: product.sku, movementType: "receive", toLocationCode: product.location, quantity: product.quantity,
        referenceType: "seed", referenceId: "demo-data", reason: "demo seed",
      });
    }
    await writeOrder(tx, {
      customerName: "Demo Customer (test order)", customerPhone: "01000000000",
      address: "12 Demo Street, Demo Building, floor 3", city: "Cairo", orderType: "b2c", paymentMethod: "cod", shippingFee: 50,
      items: [{ sku: "DEMO-ACC-001", quantity: 2, unitPrice: 150 }, { sku: "DEMO-ACC-003", quantity: 1, unitPrice: 900 }],
    });
    return "added demo inventory and an order";
  });
}
