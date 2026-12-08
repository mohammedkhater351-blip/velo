// The customer-facing shop.
//
// Two jobs only:
//   1. show the catalogue with live stock from inventory_items
//   2. turn a cart into an order through operations.createOrder
//
// The second part matters: a shop order is created by exactly the same
// function the admin intake uses, so the order number comes from the same
// counters table, prices and totals are recomputed on the server, and the
// order lands in the same Orders screen with the same "new" status.
//
// The browser only ever sends SKUs and quantities. Prices come from the
// catalogue here, never from the request.

import { inArray } from "drizzle-orm";
import { inventoryItems } from "../drizzle/schema";
import { CATALOG, CURRENCY_AR, SHIPPING_FEE, SHOP_WHOLESALE_PRICING, WHOLESALE_THRESHOLD } from "./catalog";
import { getDb } from "./db";
import { createOrder } from "./operations";

// What the shop needs about a product. Both prices are here because the shop has
// to show the price it actually charges once a line reaches the threshold. It
// never labels that price as wholesale, never shows it beside the retail price
// and never explains the threshold.
export type ShopProduct = {
  sku: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  retailPrice: number;
  wholesalePrice: number;
  badgeAr?: string;
  onHand: number;
  available: boolean;
};

export type ShopOrderInput = {
  customerName: string;
  customerPhone: string;
  city: string;
  address: string;
  note?: string;
  items: { sku: string; quantity: number }[];
};

const MAX_LINES = 20;
const MAX_QUANTITY_PER_LINE = 50;

async function stockBySku(skus: string[]) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  if (!skus.length) return new Map<string, number>();
  const rows = await database
    .select({ sku: inventoryItems.sku, quantity: inventoryItems.quantity })
    .from(inventoryItems)
    .where(inArray(inventoryItems.sku, skus));
  return new Map(rows.map(row => [row.sku, Number(row.quantity ?? 0)]));
}

export async function listShopProducts() {
  const stock = await stockBySku(CATALOG.map(product => product.sku));
  const products: ShopProduct[] = CATALOG.map(product => {
    const onHand = stock.get(product.sku) ?? 0;
    return {
      sku: product.sku,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      descriptionAr: product.descriptionAr,
      retailPrice: product.retailPrice,
      wholesalePrice: product.wholesalePrice,
      badgeAr: product.badgeAr,
      onHand,
      available: onHand > 0,
    };
  });
  return { shippingFee: SHIPPING_FEE, currency: CURRENCY_AR, wholesaleThreshold: WHOLESALE_THRESHOLD, products };
}

export async function placeShopOrder(input: ShopOrderInput) {
  const customerName = input.customerName.trim();
  const customerPhone = input.customerPhone.trim();
  const city = input.city.trim();
  const address = input.address.trim();
  const note = (input.note ?? "").trim();

  if (!customerName) throw new Error("الاسم مطلوب");
  if (customerPhone.replace(/\D/g, "").length < 8) throw new Error("رقم التليفون مش مظبوط");
  if (!city) throw new Error("المحافظة مطلوبة");
  if (!address) throw new Error("العنوان مطلوب");
  if (!input.items.length) throw new Error("السلة فاضية");
  if (input.items.length > MAX_LINES) throw new Error("أقصى عدد أصناف في الطلب 20");

  const bySku = new Map(CATALOG.map(product => [product.sku, product]));
  const wanted = new Map<string, number>();
  for (const line of input.items) {
    const product = bySku.get(line.sku);
    if (!product) throw new Error(`الصنف ${line.sku} مش موجود في المتجر`);
    const quantity = Math.trunc(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error("الكمية لازم تكون 1 أو أكتر");
    if (quantity > MAX_QUANTITY_PER_LINE) throw new Error(`أقصى كمية للصنف الواحد ${MAX_QUANTITY_PER_LINE}`);
    wanted.set(product.sku, (wanted.get(product.sku) ?? 0) + quantity);
  }

  const stock = await stockBySku([...wanted.keys()]);
  for (const [sku, quantity] of wanted) {
    const onHand = stock.get(sku) ?? 0;
    if (quantity > onHand) {
      const name = bySku.get(sku)?.nameAr ?? sku;
      throw new Error(`الكمية المتاحة من ${name} هي ${onHand} بس`);
    }
  }

  const order = await createOrder({
    customerName,
    customerPhone,
    address: note ? `${address} — ملاحظة: ${note}` : address,
    city,
    orderType: "b2c",
    applyWholesale: SHOP_WHOLESALE_PRICING,
    paymentMethod: "cod",
    shippingFee: SHIPPING_FEE,
    items: [...wanted].map(([sku, quantity]) => ({
      sku,
      quantity,
      unitPrice: bySku.get(sku)!.retailPrice,
    })),
  });

  return {
    orderNumber: order.orderNumber,
    subtotal: order.subtotal,
    shippingFee: order.shippingFee,
    total: order.total,
    items: order.items.map(line => ({
      sku: line.sku,
      nameAr: bySku.get(line.sku)?.nameAr ?? line.productName,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      priceTier: line.priceTier,
      lineTotal: line.lineTotal,
    })),
  };
}
