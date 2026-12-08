// The shop catalogue: the products customers see, and the only prices the
// storefront will ever charge.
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
  price: number;
  badgeAr?: string;
};

/** Flat delivery charge added to every shop order. */
export const SHIPPING_FEE = 50;

/** Shown next to every price. */
export const CURRENCY_AR = "ج.م";

export const CATALOG: CatalogProduct[] = [
  {
    sku: "DEMO-ACC-001",
    nameAr: "جراب موبايل أسود",
    nameEn: "Phone Case - Black",
    descriptionAr: "جراب سيليكون مبطّن، بيحمي الموبايل من الخبطات.",
    price: 150,
    badgeAr: "الأكثر طلبًا",
  },
  {
    sku: "DEMO-ACC-005",
    nameAr: "اسكرينة زجاج مقسّى",
    nameEn: "Tempered Glass Screen Protector",
    descriptionAr: "زجاج مقسّى مضاد للخدش، وبيتركب من غير فقاعات.",
    price: 40,
  },
  {
    sku: "DEMO-ACC-002",
    nameAr: "كابل شحن USB-C متر",
    nameEn: "USB-C Cable 1m",
    descriptionAr: "كابل شحن ونقل بيانات، متر واحد، بيشحن سريع.",
    price: 80,
  },
  {
    sku: "DEMO-ACC-007",
    nameAr: "شاحن سريع 20 واط",
    nameEn: "Fast Charger 20W",
    descriptionAr: "شاحن حيطة بمنفذ USB-C، بيشحن الموبايل في وقت أقل.",
    price: 350,
  },
  {
    sku: "DEMO-ACC-004",
    nameAr: "باور بانك 10000 مللي أمبير",
    nameEn: "Power Bank 10000mAh",
    descriptionAr: "بيشحن الموبايل مرتين كاملين، ومعه كابل.",
    price: 650,
  },
  {
    sku: "DEMO-ACC-008",
    nameAr: "سماعة سلكية",
    nameEn: "Wired Earphones",
    descriptionAr: "سماعة بمنفذ 3.5 مللي، صوت واضح ومايك مدمج.",
    price: 180,
  },
  {
    sku: "DEMO-ACC-003",
    nameAr: "سماعة بلوتوث لاسلكية",
    nameEn: "Wireless Earbuds",
    descriptionAr: "سماعة بلوتوث بعلبة شحن، صوت نقي وبطارية تدوم اليوم كله.",
    price: 900,
    badgeAr: "جديد",
  },
  {
    sku: "DEMO-ACC-009",
    nameAr: "سماعة رأس بلوتوث",
    nameEn: "Bluetooth Headphones",
    descriptionAr: "سماعة رأس مبطّنة حوالين الأذن، بطارية طويلة وصوت عالي.",
    price: 1250,
  },
  {
    sku: "DEMO-ACC-006",
    nameAr: "ستاند موبايل",
    nameEn: "Phone Stand",
    descriptionAr: "ستاند معدني بيتظبط على أكتر من زاوية.",
    price: 120,
  },
];
