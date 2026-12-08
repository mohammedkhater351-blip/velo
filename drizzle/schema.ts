import { index, int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  userLabel: varchar("userLabel", { length: 255 }),
  profilePhotoUrl: varchar("profilePhotoUrl", { length: 1024 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["customer", "staff", "leader", "admin"]).default("customer").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type UserRole = User["role"];

export const authSessions = mysqlTable(
  "auth_sessions",
  {
    id: int("id").autoincrement().primaryKey(),
    sessionId: varchar("sessionId", { length: 128 }).notNull().unique(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expiresAt").notNull(),
    revokedAt: timestamp("revokedAt"),
    lastSeenAt: timestamp("lastSeenAt").defaultNow().notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    ipAddress: varchar("ipAddress", { length: 45 }),
    userAgent: varchar("userAgent", { length: 512 }),
  },
  table => ({
    userIdx: index("auth_sessions_user_idx").on(table.userId),
    expiryIdx: index("auth_sessions_expiry_idx").on(table.expiresAt),
  }),
);
export type AuthSession = typeof authSessions.$inferSelect;
export type InsertAuthSession = typeof authSessions.$inferInsert;

export const auditLogs = mysqlTable(
  "audit_logs",
  {
    id: int("id").autoincrement().primaryKey(),
    actorUserId: int("actorUserId").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 120 }).notNull(),
    entityType: varchar("entityType", { length: 80 }),
    entityId: varchar("entityId", { length: 128 }),
    outcome: mysqlEnum("outcome", ["success", "denied", "failure"]).default("success").notNull(),
    details: text("details"),
    ipAddress: varchar("ipAddress", { length: 45 }),
    userAgent: varchar("userAgent", { length: 512 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    actorIdx: index("audit_logs_actor_idx").on(table.actorUserId),
    actionIdx: index("audit_logs_action_idx").on(table.action),
    createdIdx: index("audit_logs_created_idx").on(table.createdAt),
  }),
);
export type AuditLog = typeof auditLogs.$inferSelect;
export type InsertAuditLog = typeof auditLogs.$inferInsert;

export const systemSettings = mysqlTable("system_settings", {
  settingKey: varchar("settingKey", { length: 80 }).primaryKey(),
  settingValue: varchar("settingValue", { length: 255 }).notNull(),
  updatedBy: int("updatedBy").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type SystemSetting = typeof systemSettings.$inferSelect;
export type InsertSystemSetting = typeof systemSettings.$inferInsert;

export const orders = mysqlTable(
  "orders",
  {
    id: int("id").autoincrement().primaryKey(),
    orderNumber: varchar("orderNumber", { length: 64 }).notNull().unique(),
    shipmentOrder: varchar("shipmentOrder", { length: 64 }),
    customerId: int("customerId").references(() => users.id, { onDelete: "set null" }),
    customerName: varchar("customerName", { length: 255 }).notNull(),
    customerPhone: varchar("customerPhone", { length: 40 }).notNull(),
    address: text("address").notNull(),
    city: varchar("city", { length: 120 }).notNull(),
    orderType: mysqlEnum("orderType", ["b2c", "b2b"]).default("b2c").notNull(),
    // Money columns are whole currency units (int). No decimals anywhere.
    subtotal: int("subtotal").notNull(),
    shippingFee: int("shippingFee").notNull().default(0),
    total: int("total").notNull(),
    paymentMethod: mysqlEnum("paymentMethod", ["cod", "credit_card", "vodafone_cash", "instapay"]).notNull(),
    status: mysqlEnum("status", ["new", "confirmed", "preparing", "picking", "sorting", "waiting_customer", "shipped", "delivered", "done", "missing", "cancelled"]).default("new").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({
    orderNumberIdx: index("orders_order_number_idx").on(table.orderNumber),
    customerIdx: index("orders_customer_idx").on(table.customerId),
    orderTypeIdx: index("orders_order_type_idx").on(table.orderType),
    statusIdx: index("orders_status_idx").on(table.status),
    createdIdx: index("orders_created_idx").on(table.createdAt),
  }),
);
export type Order = typeof orders.$inferSelect;
export type InsertOrder = typeof orders.$inferInsert;

// Gap-free document numbers. A counter row is locked inside the same
// transaction that inserts the document, so two people creating an order at the
// same moment get different numbers instead of colliding on max(id) + 1.
export const counters = mysqlTable("counters", {
  name: varchar("name", { length: 64 }).primaryKey(),
  value: int("value").notNull().default(0),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type Counter = typeof counters.$inferSelect;
export type InsertCounter = typeof counters.$inferInsert;

export const crmMessageLogs = mysqlTable(
  "crm_message_logs",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    channel: mysqlEnum("channel", ["store_service"]).default("store_service").notNull(),
    status: mysqlEnum("status", ["pending", "sent", "failed", "blocked"]).default("pending").notNull(),
    messageText: text("messageText").notNull(),
    attemptNumber: int("attemptNumber").notNull().default(1),
    requestedBy: int("requestedBy").references(() => users.id, { onDelete: "set null" }),
    approvedBy: int("approvedBy").references(() => users.id, { onDelete: "set null" }),
    failureReason: text("failureReason"),
    sentAt: timestamp("sentAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ orderIdx: index("crm_message_logs_order_idx").on(table.orderId), statusIdx: index("crm_message_logs_status_idx").on(table.status) }),
);
export type CrmMessageLog = typeof crmMessageLogs.$inferSelect;
export type InsertCrmMessageLog = typeof crmMessageLogs.$inferInsert;

export const orderItems = mysqlTable(
  "order_items",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    sku: varchar("sku", { length: 100 }),
    ozil: varchar("ozil", { length: 100 }),
    productName: varchar("productName", { length: 255 }).notNull(),
    productSpecifications: text("productSpecifications"),
    quantity: int("quantity").notNull(),
    unitPrice: int("unitPrice").notNull(),
    // Which price list tier this line was charged at. "wholesale" means the line
    // reached the wholesale threshold and the wholesale price was used.
    priceTier: mysqlEnum("priceTier", ["retail", "wholesale"]).default("retail").notNull(),
    lineTotal: int("lineTotal").notNull(),
    productImageUrl: varchar("productImageUrl", { length: 1024 }),
  },
  table => ({ orderIdx: index("order_items_order_idx").on(table.orderId) }),
);
export type OrderItem = typeof orderItems.$inferSelect;
export type InsertOrderItem = typeof orderItems.$inferInsert;

export const glBatches = mysqlTable(
  "gl_batches",
  {
    id: int("id").autoincrement().primaryKey(),
    glNumber: varchar("glNumber", { length: 32 }).notNull().unique(),
    maxOrders: int("maxOrders").notNull().default(50),
    orderCount: int("orderCount").notNull().default(0),
    totalUnits: int("totalUnits").notNull().default(0),
    status: mysqlEnum("status", ["created", "picking", "sorting", "completed"]).default("created").notNull(),
    createdBy: int("createdBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ statusIdx: index("gl_batches_status_idx").on(table.status), createdIdx: index("gl_batches_created_idx").on(table.createdAt) }),
);
export type GlBatch = typeof glBatches.$inferSelect;
export type InsertGlBatch = typeof glBatches.$inferInsert;

export const glOrders = mysqlTable(
  "gl_orders",
  {
    id: int("id").autoincrement().primaryKey(),
    glId: int("glId").notNull().references(() => glBatches.id, { onDelete: "cascade" }),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    orderLocationCode: varchar("orderLocationCode", { length: 64 }),
    status: mysqlEnum("status", ["queued", "picking", "sorting", "done", "missing", "waiting_customer"]).default("queued").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ glIdx: index("gl_orders_gl_idx").on(table.glId), orderIdx: index("gl_orders_order_idx").on(table.orderId) }),
);
export type GlOrder = typeof glOrders.$inferSelect;
export type InsertGlOrder = typeof glOrders.$inferInsert;

export const stockLocations = mysqlTable(
  "stock_locations",
  {
    id: int("id").autoincrement().primaryKey(),
    code: varchar("code", { length: 64 }).notNull().unique(),
    locationType: mysqlEnum("locationType", ["stock", "order"]).notNull(),
    active: int("active").notNull().default(1),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ typeIdx: index("stock_locations_type_idx").on(table.locationType) }),
);
export type StockLocation = typeof stockLocations.$inferSelect;
export type InsertStockLocation = typeof stockLocations.$inferInsert;

export const inventoryItems = mysqlTable(
  "inventory_items",
  {
    id: int("id").autoincrement().primaryKey(),
    sku: varchar("sku", { length: 100 }).notNull().unique(),
    ozil: varchar("ozil", { length: 100 }).notNull().unique(),
    barcode: varchar("barcode", { length: 128 }).notNull().unique(),
    productName: varchar("productName", { length: 255 }).notNull(),
    productSpecifications: text("productSpecifications"),
    productImageUrl: varchar("productImageUrl", { length: 1024 }),
    stockLocationId: int("stockLocationId").references(() => stockLocations.id, { onDelete: "set null" }),
    quantity: int("quantity").notNull().default(0),
    receivedQuantity: int("receivedQuantity").notNull().default(0),
    currentState: mysqlEnum("currentState", ["available", "reserved", "damaged", "out_of_stock"]).default("out_of_stock").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ locationIdx: index("inventory_location_idx").on(table.stockLocationId) }),
);
export type InventoryItem = typeof inventoryItems.$inferSelect;
export type InsertInventoryItem = typeof inventoryItems.$inferInsert;

export const pickingScans = mysqlTable(
  "picking_scans",
  {
    id: int("id").autoincrement().primaryKey(),
    glId: int("glId").notNull().references(() => glBatches.id, { onDelete: "cascade" }),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    sku: varchar("sku", { length: 100 }).notNull(),
    stockLocationCode: varchar("stockLocationCode", { length: 64 }),
    orderLocationCode: varchar("orderLocationCode", { length: 64 }),
    scanType: mysqlEnum("scanType", ["picking", "sorting"]).notNull(),
    quantity: int("quantity").notNull().default(1),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ glIdx: index("picking_scans_gl_idx").on(table.glId), orderIdx: index("picking_scans_order_idx").on(table.orderId) }),
);
export type PickingScan = typeof pickingScans.$inferSelect;
export type InsertPickingScan = typeof pickingScans.$inferInsert;

export const missingItems = mysqlTable(
  "missing_items",
  {
    id: int("id").autoincrement().primaryKey(),
    glId: int("glId").notNull().references(() => glBatches.id, { onDelete: "cascade" }),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    sku: varchar("sku", { length: 100 }),
    productName: varchar("productName", { length: 255 }).notNull(),
    expectedQuantity: int("expectedQuantity").notNull(),
    scannedQuantity: int("scannedQuantity").notNull().default(0),
    missingQuantity: int("missingQuantity").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ glIdx: index("missing_items_gl_idx").on(table.glId), orderIdx: index("missing_items_order_idx").on(table.orderId) }),
);
export type MissingItem = typeof missingItems.$inferSelect;
export type InsertMissingItem = typeof missingItems.$inferInsert;

export const printEvents = mysqlTable(
  "print_events",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    glId: int("glId").references(() => glBatches.id, { onDelete: "set null" }),
    printType: mysqlEnum("printType", ["initial", "reprint"]).notNull(),
    paperSize: varchar("paperSize", { length: 32 }).notNull(),
    createdBy: int("createdBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ orderIdx: index("print_events_order_idx").on(table.orderId) }),
);
export type PrintEvent = typeof printEvents.$inferSelect;
export type InsertPrintEvent = typeof printEvents.$inferInsert;

export const receivingSessions = mysqlTable(
  "receiving_sessions",
  {
    id: int("id").autoincrement().primaryKey(),
    receivingNumber: varchar("receivingNumber", { length: 40 }).notNull().unique(),
    invoiceReference: varchar("invoiceReference", { length: 120 }).notNull(),
    supplier: varchar("supplier", { length: 255 }).notNull(),
    receivingDate: timestamp("receivingDate").notNull(),
    reference: text("reference"),
    status: mysqlEnum("status", ["open", "putaway", "completed", "issue"]).default("open").notNull(),
    createdBy: int("createdBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ statusIdx: index("receiving_sessions_status_idx").on(table.status), createdIdx: index("receiving_sessions_created_idx").on(table.createdAt) }),
);
export type ReceivingSession = typeof receivingSessions.$inferSelect;
export type InsertReceivingSession = typeof receivingSessions.$inferInsert;

export const receivingItems = mysqlTable(
  "receiving_items",
  {
    id: int("id").autoincrement().primaryKey(),
    sessionId: int("sessionId").notNull().references(() => receivingSessions.id, { onDelete: "cascade" }),
    itemCode: varchar("itemCode", { length: 100 }).notNull(),
    ozil: varchar("ozil", { length: 100 }).notNull(),
    barcode: varchar("barcode", { length: 128 }),
    productName: varchar("productName", { length: 255 }).notNull(),
    productImageUrl: varchar("productImageUrl", { length: 1024 }),
    expectedQuantity: int("expectedQuantity"),
    receivedQuantity: int("receivedQuantity").notNull().default(0),
    putAwayQuantity: int("putAwayQuantity").notNull().default(0),
    stockLocationCode: varchar("stockLocationCode", { length: 64 }),
    issueType: mysqlEnum("issueType", ["short_received", "damage_on_receiving", "wrong_item", "system_issue", "missing_from_shipment"]),
    reference: text("reference"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ sessionIdx: index("receiving_items_session_idx").on(table.sessionId), itemCodeIdx: index("receiving_items_item_code_idx").on(table.itemCode) }),
);
export type ReceivingItem = typeof receivingItems.$inferSelect;
export type InsertReceivingItem = typeof receivingItems.$inferInsert;

export const cycleCounts = mysqlTable(
  "cycle_counts",
  {
    id: int("id").autoincrement().primaryKey(),
    itemCode: varchar("itemCode", { length: 100 }).notNull(),
    ozil: varchar("ozil", { length: 100 }).notNull(),
    productName: varchar("productName", { length: 255 }).notNull(),
    systemQuantity: int("systemQuantity").notNull(),
    countQuantity: int("countQuantity"),
    readCheckQuantity: int("readCheckQuantity"),
    secondReadCheckQuantity: int("secondReadCheckQuantity"),
    stage: mysqlEnum("stage", ["count", "read_check", "second_read_check", "completed"]).default("count").notNull(),
    status: mysqlEnum("status", ["open", "completed", "variance"]).default("open").notNull(),
    performedBy: int("performedBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ itemCodeIdx: index("cycle_counts_item_code_idx").on(table.itemCode), stageIdx: index("cycle_counts_stage_idx").on(table.stage), createdIdx: index("cycle_counts_created_idx").on(table.createdAt) }),
);
export type CycleCount = typeof cycleCounts.$inferSelect;
export type InsertCycleCount = typeof cycleCounts.$inferInsert;

export const customerComplaints = mysqlTable(
  "customer_complaints",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
    itemCode: varchar("itemCode", { length: 100 }),
    customerName: varchar("customerName", { length: 255 }).notNull(),
    customerPhone: varchar("customerPhone", { length: 40 }).notNull(),
    issueDescription: text("issueDescription").notNull(),
    photoUrl: varchar("photoUrl", { length: 1024 }),
    photoName: varchar("photoName", { length: 255 }),
    status: mysqlEnum("status", ["open", "reviewed", "resolved"]).default("open").notNull(),
    createdBy: int("createdBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ orderIdx: index("customer_complaints_order_idx").on(table.orderId), statusIdx: index("customer_complaints_status_idx").on(table.status) }),
);
export type CustomerComplaint = typeof customerComplaints.$inferSelect;
export type InsertCustomerComplaint = typeof customerComplaints.$inferInsert;

export const printers = mysqlTable(
  "printers",
  {
    id: int("id").autoincrement().primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    paperSize: varchar("paperSize", { length: 32 }).notNull().default("a6"),
    printerType: mysqlEnum("printerType", ["thermal", "a4"]).default("thermal").notNull(),
    isDefault: int("isDefault").notNull().default(0),
    active: int("active").notNull().default(1),
    createdBy: int("createdBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ defaultIdx: index("printers_default_idx").on(table.isDefault), activeIdx: index("printers_active_idx").on(table.active) }),
);
export type Printer = typeof printers.$inferSelect;
export type InsertPrinter = typeof printers.$inferInsert;

export const stockMovements = mysqlTable(
  "stock_movements",
  {
    id: int("id").autoincrement().primaryKey(),
    itemCode: varchar("itemCode", { length: 100 }).notNull(),
    movementType: mysqlEnum("movementType", ["receive", "putaway", "out", "transfer", "adjustment", "damage"]).notNull(),
    fromLocationCode: varchar("fromLocationCode", { length: 64 }),
    toLocationCode: varchar("toLocationCode", { length: 64 }),
    quantity: int("quantity").notNull(),
    referenceType: varchar("referenceType", { length: 40 }),
    referenceId: varchar("referenceId", { length: 80 }),
    reason: varchar("reason", { length: 120 }),
    performedBy: int("performedBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ itemIdx: index("stock_movements_item_idx").on(table.itemCode), createdIdx: index("stock_movements_created_idx").on(table.createdAt) }),
);
export type StockMovement = typeof stockMovements.$inferSelect;
export type InsertStockMovement = typeof stockMovements.$inferInsert;

export const systemIssues = mysqlTable(
  "system_issues",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("orderId").references(() => orders.id, { onDelete: "set null" }),
    itemCode: varchar("itemCode", { length: 100 }),
    issueType: mysqlEnum("issueType", ["missing", "damage", "short_delivery", "system_issue"]).notNull(),
    description: text("description").notNull(),
    status: mysqlEnum("status", ["open", "resolved"]).default("open").notNull(),
    createdBy: int("createdBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    resolvedAt: timestamp("resolvedAt"),
  },
  table => ({ orderIdx: index("system_issues_order_idx").on(table.orderId), typeIdx: index("system_issues_type_idx").on(table.issueType) }),
);
export type SystemIssue = typeof systemIssues.$inferSelect;
export type InsertSystemIssue = typeof systemIssues.$inferInsert;

export const internalCredentials = mysqlTable(
  "internal_credentials",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
    username: varchar("username", { length: 80 }).notNull().unique(),
    passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
    mustChangePassword: int("mustChangePassword").notNull().default(1),
    active: int("active").notNull().default(1),
    lastPasswordResetAt: timestamp("lastPasswordResetAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ usernameIdx: index("internal_credentials_username_idx").on(table.username) }),
);
export type InternalCredential = typeof internalCredentials.$inferSelect;
export type InsertInternalCredential = typeof internalCredentials.$inferInsert;

export const userIssues = mysqlTable(
  "user_issues",
  {
    id: int("id").autoincrement().primaryKey(),
    createdBy: int("createdBy").notNull().references(() => users.id, { onDelete: "cascade" }),
    assignedTo: int("assignedTo").notNull().references(() => users.id, { onDelete: "cascade" }),
    subject: varchar("subject", { length: 255 }).notNull(),
    description: text("description").notNull(),
    priority: mysqlEnum("priority", ["low", "normal", "high", "urgent"]).default("normal").notNull(),
    status: mysqlEnum("status", ["sent", "failed", "read", "replied", "closed"]).default("sent").notNull(),
    attachmentName: varchar("attachmentName", { length: 255 }),
    attachmentUrl: varchar("attachmentUrl", { length: 1024 }),
    attachmentType: varchar("attachmentType", { length: 120 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({ createdByIdx: index("user_issues_created_by_idx").on(table.createdBy), assignedToIdx: index("user_issues_assigned_to_idx").on(table.assignedTo), statusIdx: index("user_issues_status_idx").on(table.status) }),
);
export type UserIssue = typeof userIssues.$inferSelect;
export type InsertUserIssue = typeof userIssues.$inferInsert;

export const userIssueMentions = mysqlTable(
  "user_issue_mentions",
  {
    id: int("id").autoincrement().primaryKey(),
    issueId: int("issueId").notNull().references(() => userIssues.id, { onDelete: "cascade" }),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ issueIdx: index("user_issue_mentions_issue_idx").on(table.issueId), userIdx: index("user_issue_mentions_user_idx").on(table.userId) }),
);
export type UserIssueMention = typeof userIssueMentions.$inferSelect;
export type InsertUserIssueMention = typeof userIssueMentions.$inferInsert;

export const userIssueReplies = mysqlTable(
  "user_issue_replies",
  {
    id: int("id").autoincrement().primaryKey(),
    issueId: int("issueId").notNull().references(() => userIssues.id, { onDelete: "cascade" }),
    authorId: int("authorId").notNull().references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    attachmentName: varchar("attachmentName", { length: 255 }),
    attachmentUrl: varchar("attachmentUrl", { length: 1024 }),
    attachmentType: varchar("attachmentType", { length: 120 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({ issueIdx: index("user_issue_replies_issue_idx").on(table.issueId), authorIdx: index("user_issue_replies_author_idx").on(table.authorId) }),
);
export type UserIssueReply = typeof userIssueReplies.$inferSelect;
export type InsertUserIssueReply = typeof userIssueReplies.$inferInsert;
