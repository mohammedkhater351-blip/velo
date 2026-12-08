import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import * as db from "./db";
import * as operations from "./operations";
import * as shop from "./shop";
import * as inbound from "./inbound";
import * as collaboration from "./collaboration";
import * as systemFeatures from "./systemFeatures";
import * as cycleCount from "./cycleCount";
import { createInternalUser, resetInternalPassword } from "./internalAuth";
import { PRICE_LIST, WHOLESALE_SCOPE, WHOLESALE_THRESHOLD } from "./catalog";
import { getSessionCookieOptions } from "./_core/cookies";
import { getClientIp, getUserAgent } from "./_core/security";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, leaderProcedure, protectedProcedure, publicProcedure, router, staffProcedure } from "./_core/trpc";

const orderStatusValues = ["new", "confirmed", "preparing", "picking", "sorting", "waiting_customer", "shipped", "delivered", "done", "missing", "cancelled"] as const;
const orderStatusEnum = z.enum(orderStatusValues);

// What an order needs from whoever creates it. The client sends the lines it
// wants; prices, the order number, subtotal and total are computed on the
// server in operations.createOrder.
const createOrderInput = z.object({
  customerName: z.string().trim().min(1).max(255),
  customerPhone: z.string().trim().min(3).max(40),
  address: z.string().trim().min(1).max(2000),
  city: z.string().trim().min(1).max(120),
  orderType: z.enum(["b2c", "b2b"]).optional(),
  paymentMethod: z.enum(["cod", "credit_card", "vodafone_cash", "instapay"]),
  shippingFee: z.number().int().min(0).max(1_000_000).optional(),
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1).max(100),
        quantity: z.number().int().min(1).max(100_000),
        unitPrice: z.number().int().min(0).max(100_000_000),
      }),
    )
    .min(1)
    .max(100),
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      if (ctx.sessionId) {
        await db.revokeAuthSession(ctx.sessionId);
      }
      if (ctx.user) {
        void db.createAuditLog({
          actorUserId: ctx.user.id,
          action: "auth.logout",
          entityType: "session",
          entityId: ctx.sessionId ?? null,
          outcome: "success",
          details: null,
          ipAddress: getClientIp(ctx.req),
          userAgent: getUserAgent(ctx.req),
        }).catch(error => console.error("[Audit] Logout event failed", error));
      }
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
    revokeOtherSessions: protectedProcedure.mutation(async ({ ctx }) => {
      await db.revokeAllUserSessions(ctx.user.id, ctx.sessionId);
      await db.createAuditLog({
        actorUserId: ctx.user.id,
        action: "auth.revoke_other_sessions",
        entityType: "user",
        entityId: String(ctx.user.id),
        outcome: "success",
        details: null,
        ipAddress: getClientIp(ctx.req),
        userAgent: getUserAgent(ctx.req),
      });
      return { success: true } as const;
    }),
  }),

  admin: router({
    auditLogs: adminProcedure
      .input(z.object({ limit: z.number().int().min(1).max(250).optional() }).optional())
      .query(({ input }) => db.listAuditLogs(input?.limit ?? 100)),
    userSessions: adminProcedure
      .input(z.object({ userId: z.number().int().positive() }))
      .query(({ input }) => db.listUserSessions(input.userId)),
    revokeUserSessions: adminProcedure
      .input(z.object({ userId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        await db.revokeAllUserSessions(input.userId);
        await db.createAuditLog({
          actorUserId: ctx.user.id,
          action: "admin.revoke_user_sessions",
          entityType: "user",
          entityId: String(input.userId),
          outcome: "success",
          details: null,
          ipAddress: getClientIp(ctx.req),
          userAgent: getUserAgent(ctx.req),
        });
        return { success: true } as const;
      }),
  }),

  operations: router({
    overview: staffProcedure.query(() => operations.getOperationsOverview()),
    glCapacity: staffProcedure.query(() => operations.getOrdersPerGl()),
    readyOrders: staffProcedure
      .input(z.object({ limit: z.number().int().min(1).max(200).optional() }).optional())
      .query(({ input }) => operations.listReadyOrders(input?.limit ?? 100)),
    workOrders: staffProcedure
      .input(z.object({ orderType: z.enum(["b2c", "b2b"]).optional(), limit: z.number().int().min(1).max(500).optional() }).optional())
      .query(({ input }) => operations.listWorkOrders(input?.orderType, input?.limit ?? 200)),
    glBatches: staffProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).optional() }).optional())
      .query(({ input }) => operations.listGlBatches(input?.limit ?? 30)),
    glDetails: staffProcedure
      .input(z.object({ glId: z.number().int().positive() }))
      .query(({ input }) => operations.getGlDetails(input.glId)),
    missingItems: staffProcedure
      .input(z.object({ limit: z.number().int().min(1).max(250).optional() }).optional())
      .query(({ input }) => operations.listMissingItems(input?.limit ?? 100)),
    locations: staffProcedure.query(() => operations.listLocations()),
    updateGlCapacity: leaderProcedure
      .input(z.object({ ordersPerGl: z.number().int().min(1).max(1000) }))
      .mutation(({ ctx, input }) => operations.updateOrdersPerGl({ ...input, updatedBy: ctx.user.id })),
    createGL: leaderProcedure.mutation(({ ctx }) => operations.createNextGl(ctx.user.id)),
    beginPicking: staffProcedure
      .input(z.object({ glId: z.number().int().positive() }))
      .mutation(({ input }) => operations.beginGlStage(input.glId, "picking")),
    beginSorting: staffProcedure
      .input(z.object({ glId: z.number().int().positive() }))
      .mutation(({ input }) => operations.beginGlStage(input.glId, "sorting")),
    scanPicking: staffProcedure
      .input(z.object({ glId: z.number().int().positive(), orderId: z.number().int().positive(), sku: z.string().trim().min(1).max(100), stockLocationCode: z.string().trim().min(1).max(64) }))
      .mutation(({ input }) => operations.scanPicking(input)),
    scanSorting: staffProcedure
      .input(z.object({ glId: z.number().int().positive(), orderId: z.number().int().positive(), sku: z.string().trim().min(1).max(100), orderLocationCode: z.string().trim().min(1).max(64) }))
      .mutation(({ input }) => operations.scanSorting(input)),
    closeOrder: staffProcedure
      .input(z.object({ glId: z.number().int().positive(), orderId: z.number().int().positive() }))
      .mutation(({ ctx, input }) => operations.closeOrder({ ...input, performedBy: ctx.user.id })),
    // The price list the intake needs to show the wholesale price before the
    // order is created. Prices themselves are applied on the server.
    priceList: staffProcedure.query(() => ({ threshold: WHOLESALE_THRESHOLD, scope: WHOLESALE_SCOPE, prices: PRICE_LIST })),
    orders: staffProcedure
      .input(
        z
          .object({
            status: orderStatusEnum.optional(),
            orderType: z.enum(["b2c", "b2b"]).optional(),
            search: z.string().trim().max(120).optional(),
            limit: z.number().int().min(1).max(500).optional(),
          })
          .optional(),
      )
      .query(({ input }) => operations.listOrders(input ?? {})),
    order: staffProcedure
      .input(z.object({ orderId: z.number().int().positive() }))
      .query(({ input }) => operations.getOrder(input.orderId)),
    // Same shape a future storefront can call: post a customer and lines, get
    // the created order back.
    createOrder: staffProcedure
      .input(createOrderInput)
      .mutation(({ ctx, input }) => operations.createOrder({ ...input, createdBy: ctx.user.id })),
    setOrderStatus: staffProcedure
      .input(z.object({ orderId: z.number().int().positive(), status: orderStatusEnum }))
      .mutation(({ ctx, input }) => operations.setOrderStatus({ ...input, actorUserId: ctx.user.id })),
    enquiry: staffProcedure
      .input(z.object({ query: z.string().trim().min(1).max(120) }))
      .query(({ input }) => inbound.enquiry(input.query)),
    cycleCounts: staffProcedure.query(() => cycleCount.listCycleCounts()),
    saveCycleCountStage: staffProcedure
      .input(z.object({ itemCode: z.string().trim().min(1).max(100), quantity: z.number().int().min(0), stage: z.enum(["count", "read_check", "second_read_check"]) }))
      .mutation(({ ctx, input }) => cycleCount.saveCycleCountStage({ ...input, performedBy: ctx.user.id })),
    customerCrm: leaderProcedure
      .input(z.object({ query: z.string().trim().min(1).max(120) }))
      .query(({ input }) => inbound.customerCrm(input.query)),
    customerComplaints: leaderProcedure
      .input(z.object({ orderId: z.number().int().positive() }))
      .query(({ input }) => systemFeatures.listCustomerComplaints([input.orderId])),
    createCustomerComplaint: leaderProcedure
      .input(z.object({ orderId: z.number().int().positive(), itemCode: z.string().trim().max(100).optional(), issueDescription: z.string().trim().min(1).max(20_000), photoName: z.string().max(255).optional(), photoDataUrl: z.string().max(1_500_000).optional() }))
      .mutation(({ ctx, input }) => systemFeatures.createCustomerComplaint({ ...input, createdBy: ctx.user.id })),
    userDirectory: staffProcedure.query(() => collaboration.listUserDirectory()),
    myProfile: staffProcedure.query(({ ctx }) => collaboration.getUserProfile(ctx.user.id)),
    updateMyProfile: staffProcedure
      .input(z.object({ displayName: z.string().trim().min(1).max(255), email: z.string().email().max(320).nullable() }))
      .mutation(({ ctx, input }) => collaboration.updateUserProfile({ actorUserId: ctx.user.id, targetUserId: ctx.user.id, ...input })),
    uploadProfilePhoto: staffProcedure
      .input(z.object({ dataUrl: z.string().max(12_000_000) }))
      .mutation(({ ctx, input }) => collaboration.updateProfilePhoto({ actorUserId: ctx.user.id, targetUserId: ctx.user.id, dataUrl: input.dataUrl })),
    userIssues: staffProcedure.query(({ ctx }) => collaboration.listUserIssues({ userId: ctx.user.id, role: ctx.user.role })),
    createUserIssue: staffProcedure
      .input(z.object({ assignedTo: z.number().int().positive(), subject: z.string().trim().min(1).max(255), description: z.string().trim().min(1).max(20_000), priority: z.enum(["low", "normal", "high", "urgent"]), mentionUserIds: z.array(z.number().int().positive()).max(20), attachment: z.object({ name: z.string().min(1).max(255), contentType: z.string().max(120), dataUrl: z.string().max(700_000) }).optional() }))
      .mutation(({ ctx, input }) => collaboration.createUserIssue({ ...input, createdBy: ctx.user.id })),
    replyUserIssue: staffProcedure
      .input(z.object({ issueId: z.number().int().positive(), body: z.string().trim().min(1).max(20_000), attachment: z.object({ name: z.string().min(1).max(255), contentType: z.string().max(120), dataUrl: z.string().max(700_000) }).optional() }))
      .mutation(({ ctx, input }) => collaboration.replyToUserIssue({ ...input, authorId: ctx.user.id })),
    markUserIssueRead: staffProcedure
      .input(z.object({ issueId: z.number().int().positive() }))
      .mutation(({ ctx, input }) => collaboration.markUserIssueRead({ issueId: input.issueId, userId: ctx.user.id })),
    printers: staffProcedure.query(() => systemFeatures.listPrinters()),
    connectPrinter: staffProcedure
      .input(z.object({ name: z.string().trim().min(1).max(120), paperSize: z.string().trim().min(1).max(32), printerType: z.enum(["thermal", "a4"]) }))
      .mutation(({ ctx, input }) => systemFeatures.addPrinter({ ...input, createdBy: ctx.user.id })),
    setDefaultPrinter: staffProcedure
      .input(z.object({ printerId: z.number().int().positive() }))
      .mutation(({ ctx, input }) => systemFeatures.setDefaultPrinter({ printerId: input.printerId, userId: ctx.user.id })),
    disconnectPrinter: staffProcedure
      .input(z.object({ printerId: z.number().int().positive() }))
      .mutation(({ ctx, input }) => systemFeatures.removePrinter({ printerId: input.printerId, userId: ctx.user.id })),
    uploadReceivingProductImage: staffProcedure
      .input(z.object({ receivingItemId: z.number().int().positive(), dataUrl: z.string().max(1_500_000) }))
      .mutation(({ ctx, input }) => systemFeatures.saveReceivingProductImage({ ...input, userId: ctx.user.id })),
    stockReport: staffProcedure.query(() => inbound.listStockReport()),
    locationReport: staffProcedure.query(() => inbound.listLocationReport()),
    systemIssues: staffProcedure.query(() => inbound.listSystemIssues()),
    closedOrders: staffProcedure.query(() => inbound.listClosedOrders()),
    receivingSessions: staffProcedure
      .input(z.object({ limit: z.number().int().min(1).max(250).optional() }).optional())
      .query(({ input }) => inbound.listReceivingSessions(input?.limit ?? 100)),
    receivingDetails: staffProcedure
      .input(z.object({ sessionId: z.number().int().positive() }))
      .query(({ input }) => inbound.getReceivingDetails(input.sessionId)),
    createReceiving: staffProcedure
      .input(z.object({ invoiceReference: z.string().trim().min(1).max(120), supplier: z.string().trim().min(1).max(255), receivingDate: z.coerce.date(), reference: z.string().trim().max(500).optional() }))
      .mutation(({ ctx, input }) => inbound.createReceivingSession({ ...input, createdBy: ctx.user.id })),
    updateReceiving: staffProcedure
      .input(z.object({ sessionId: z.number().int().positive(), invoiceReference: z.string().trim().min(1).max(120), supplier: z.string().trim().min(1).max(255), receivingDate: z.coerce.date(), reference: z.string().trim().max(500).optional() }))
      .mutation(({ ctx, input }) => inbound.updateReceivingSession({ ...input, updatedBy: ctx.user.id })),
    receiveItem: staffProcedure
      .input(z.object({ sessionId: z.number().int().positive(), itemCode: z.string().trim().min(1).max(100), ozil: z.string().trim().max(100).optional(), barcode: z.string().trim().max(128).optional(), productName: z.string().trim().min(1).max(255), quantity: z.number().int().positive(), stockLocationCode: z.string().trim().max(64).optional(), issueType: z.enum(["short_received", "damage_on_receiving", "wrong_item", "system_issue", "missing_from_shipment"]).optional(), reference: z.string().trim().max(500).optional() }))
      .mutation(({ ctx, input }) => inbound.receiveItem({ ...input, performedBy: ctx.user.id })),
    putAway: staffProcedure
      .input(z.object({ receivingItemId: z.number().int().positive(), stockLocationCode: z.string().trim().min(1).max(64), quantity: z.number().int().positive() }))
      .mutation(({ ctx, input }) => inbound.putAwayItem({ ...input, performedBy: ctx.user.id })),
    stockAdjustment: leaderProcedure
      .input(z.object({ itemCode: z.string().trim().min(1).max(100), quantity: z.number().int(), reason: z.enum(["counting_difference", "damage", "lost", "data_correction"]) }))
      .mutation(({ ctx, input }) => inbound.createStockAdjustment({ ...input, performedBy: ctx.user.id })),
    createUser: leaderProcedure
      .input(z.object({ username: z.string().trim().min(3).max(80), name: z.string().trim().min(1).max(255), email: z.string().email().max(320).optional(), role: z.enum(["leader", "staff"]), password: z.string().min(10).max(200), photoDataUrl: z.string().max(1_500_000).optional() }))
      .mutation(({ ctx, input }) => createInternalUser({ ...input, actorUserId: ctx.user.id })),
    uploadUserPhoto: leaderProcedure
      .input(z.object({ targetUserId: z.number().int().positive(), dataUrl: z.string().max(1_500_000) }))
      .mutation(({ ctx, input }) => collaboration.updateProfilePhoto({ actorUserId: ctx.user.id, targetUserId: input.targetUserId, dataUrl: input.dataUrl })),
    resetPassword: leaderProcedure
      .input(z.object({ username: z.string().trim().min(3).max(80) }))
      .mutation(({ ctx, input }) => resetInternalPassword({ ...input, actorUserId: ctx.user.id })),
  }),

  // The customer-facing shop. Public on purpose: a shopper is not a staff
  // user and never signs in. It only reads the catalogue and hands a cart to
  // operations.createOrder, so a shop order is the same order the intake makes.
  shop: router({
    products: publicProcedure.query(() => shop.listShopProducts()),
    checkout: publicProcedure
      .input(
        z.object({
          customerName: z.string().trim().min(1).max(255),
          customerPhone: z.string().trim().min(3).max(40),
          city: z.string().trim().min(1).max(120),
          address: z.string().trim().min(1).max(2000),
          note: z.string().trim().max(500).optional(),
          items: z
            .array(z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(50) }))
            .min(1)
            .max(20),
        }),
      )
      .mutation(({ input }) => shop.placeShopOrder(input)),
  }),

  // Orders and report procedures can be added here and protected with
  // staffProcedure/adminProcedure without bypassing the role boundary.
});

export type AppRouter = typeof appRouter;
