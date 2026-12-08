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

/**
 * Whether the public shop charges the wholesale price when a cart line reaches
 * the threshold.
 *
 * Off: the shop always charges the retail price a shopper is shown, and the
 * wholesale rule applies to the admin intake only. This is the safe setting,
 * because a shopper never sees a total that does not match the prices on the
 * products.
 *
 * On: the shop charges the wholesale price at the threshold, silently, since it
 * never displays that price. Nothing else changes.
 */
export const SHOP_WHOLESALE_PRICING = false;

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
 * The one place the wholesale rule lives.
 *
 * - A SKU that is not on the price list keeps the price it was given, as
 *   retail, so the admin intake can still price a one-off SKU by hand.
 * - A line that reaches the threshold is charged the wholesale price from the
 *   list, whatever price the caller sent, and is marked "wholesale" so the
 *   screen and the saved order can say so.
 * - Everything else is charged the price the caller sent, which for the shop is
 *   the retail price from this file.
 */
export function priceForLine(input: { sku: string; quantity: number; unitPrice: number; productQuantity?: number }): { unitPrice: number; priceTier: PriceTier } {
  const prices = PRICE_LIST[input.sku];
  if (!prices) return { unitPrice: input.unitPrice, priceTier: "retail" };
  const counted = WHOLESALE_SCOPE === "cart" ? input.productQuantity ?? input.quantity : input.quantity;
  if (counted >= WHOLESALE_THRESHOLD) return { unitPrice: prices.wholesalePrice, priceTier: "wholesale" };
  return { unitPrice: input.unitPrice, priceTier: "retail" };
}
