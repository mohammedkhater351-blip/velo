// The shop catalogue and the price list.
//
// Every product carries both prices the system knows: what one piece costs
// (retail) and what a piece costs once a line reaches the wholesale threshold.
// The storefront and the admin intake both read the rule from this one file, so
// a line is priced the same way whichever screen created it.
//
// It is deliberately separate from the warehouse tables so it can be swapped
// for the real product list without touching inventory, orders or the admin
// screens. A product only needs a `sku` that already exists in inventory_items;
// everything else is shop copy.
//
// Prices are whole Egyptian pounds, same as everywhere else in the system.
// They are placeholders: edit the numbers here when the real price list is
// known. Nothing else in the app needs to change.

export type CatalogProduct = {
  sku: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  /** Price for one piece. */
  retailPrice: number;
  /** Price per piece once a line reaches WHOLESALE_THRESHOLD. */
  wholesalePrice: number;
  badgeAr?: string;
};

/** Flat delivery charge added to every shop order. */
export const SHIPPING_FEE = 50;

/** Shown next to every price. */
export const CURRENCY_AR = "ج.م";

/**
 * Pieces of one product that switch that line to the wholesale price.
 * The rule is per product: five of the same SKU on a line.
 */
export const WHOLESALE_THRESHOLD = 5;

/**
 * What the threshold counts.
 *
 * "line": the pieces on that one line of the order. This is the rule in use.
 * "cart": the pieces of the same product across the whole order.
 *
 * The two readings differ only here, so switching is this one word.
 */
export const WHOLESALE_SCOPE: "line" | "cart" = "line";

export type PriceTier = "retail" | "wholesale";

/** Why a line was priced the way it was. */
export type PriceReason = "retail" | "quantity" | "type";

/**
 * Whether the public shop charges the wholesale price when a cart line reaches
 * the threshold.
 *
 * On: the shop charges the lower price at the threshold and shows that price as
 * the price, so the line total and the order total always match what the shopper
 * is told. The shop never names the wholesale price, never shows a second price
 * and never explains the threshold.
 *
 * Off: the shop always charges retail. This is the safe setting if a total that
 * moves at five pieces is not wanted.
 */
export const SHOP_WHOLESALE_PRICING = true;

export const CATALOG: CatalogProduct[] = [
  {
    sku: "DEMO-ACC-001",
    nameAr: "جراب موبايل أسود",
    nameEn: "Phone Case - Black",
    descriptionAr: "جراب سيليكون مبطّن، بيحمي الموبايل من الخبطات.",
    retailPrice: 150,
    wholesalePrice: 125,
    badgeAr: "الأكثر طلبًا",
  },
  {
    sku: "DEMO-ACC-005",
    nameAr: "اسكرينة زجاج مقسّى",
    nameEn: "Tempered Glass Screen Protector",
    descriptionAr: "زجاج مقسّى مضاد للخدش، وبيتركب من غير فقاعات.",
    retailPrice: 40,
    wholesalePrice: 33,
  },
  {
    sku: "DEMO-ACC-002",
    nameAr: "كابل شحن USB-C متر",
    nameEn: "USB-C Cable 1m",
    descriptionAr: "كابل شحن ونقل بيانات، متر واحد، بيشحن سريع.",
    retailPrice: 80,
    wholesalePrice: 65,
  },
  {
    sku: "DEMO-ACC-007",
    nameAr: "شاحن سريع 20 واط",
    nameEn: "Fast Charger 20W",
    descriptionAr: "شاحن حيطة بمنفذ USB-C، بيشحن الموبايل في وقت أقل.",
    retailPrice: 350,
    wholesalePrice: 300,
  },
  {
    sku: "DEMO-ACC-004",
    nameAr: "باور بانك 10000 مللي أمبير",
    nameEn: "Power Bank 10000mAh",
    descriptionAr: "بيشحن الموبايل مرتين كاملين، ومعه كابل.",
    retailPrice: 650,
    wholesalePrice: 550,
  },
  {
    sku: "DEMO-ACC-008",
    nameAr: "سماعة سلكية",
    nameEn: "Wired Earphones",
    descriptionAr: "سماعة بمنفذ 3.5 مللي، صوت واضح ومايك مدمج.",
    retailPrice: 180,
    wholesalePrice: 150,
  },
  {
    sku: "DEMO-ACC-003",
    nameAr: "سماعة بلوتوث لاسلكية",
    nameEn: "Wireless Earbuds",
    descriptionAr: "سماعة بلوتوث بعلبة شحن، صوت نقي وبطارية تدوم اليوم كله.",
    retailPrice: 900,
    wholesalePrice: 780,
    badgeAr: "جديد",
  },
  {
    sku: "DEMO-ACC-009",
    nameAr: "سماعة رأس بلوتوث",
    nameEn: "Bluetooth Headphones",
    descriptionAr: "سماعة رأس مبطّنة حوالين الأذن، بطارية طويلة وصوت عالي.",
    retailPrice: 1250,
    wholesalePrice: 1050,
  },
  {
    sku: "DEMO-ACC-006",
    nameAr: "ستاند موبايل",
    nameEn: "Phone Stand",
    descriptionAr: "ستاند معدني بيتظبط على أكتر من زاوية.",
    retailPrice: 120,
    wholesalePrice: 100,
  },
];

/** Retail and wholesale price per SKU, for lookups outside the shop. */
export const PRICE_LIST: Record<string, { retailPrice: number; wholesalePrice: number }> = Object.fromEntries(
  CATALOG.map(product => [product.sku, { retailPrice: product.retailPrice, wholesalePrice: product.wholesalePrice }]),
);

/**
 * The one place the wholesale rules live.
 *
 * Two rules, in this order:
 * 1. A B2B order is wholesale from the first piece, on every line, whatever the
 *    quantity. The order type is the reason, not the count.
 * 2. A B2C order is retail unless one line reaches the threshold for that one
 *    product (WHOLESALE_THRESHOLD, counted per WHOLESALE_SCOPE).
 *
 * A SKU that is not on the price list has no wholesale price to charge, so it
 * keeps the price it was given, as retail, under either type. That is what lets
 * the admin intake still price a one-off SKU by hand.
 */
export function priceForLine(input: {
  sku: string;
  quantity: number;
  unitPrice: number;
  productQuantity?: number;
  orderType?: "b2c" | "b2b";
}): { unitPrice: number; priceTier: PriceTier; priceReason: PriceReason } {
  const prices = PRICE_LIST[input.sku];
  if (!prices) return { unitPrice: input.unitPrice, priceTier: "retail", priceReason: "retail" };
  if (input.orderType === "b2b") return { unitPrice: prices.wholesalePrice, priceTier: "wholesale", priceReason: "type" };
  const counted = WHOLESALE_SCOPE === "cart" ? input.productQuantity ?? input.quantity : input.quantity;
  if (counted >= WHOLESALE_THRESHOLD) return { unitPrice: prices.wholesalePrice, priceTier: "wholesale", priceReason: "quantity" };
  return { unitPrice: input.unitPrice, priceTier: "retail", priceReason: "retail" };
}
