import { and, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { auditLogs, authSessions, InsertAuditLog, InsertAuthSession, InsertOrder, InsertOrderItem, InsertUser, orderItems, orders, users } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function createAuthSession(session: InsertAuthSession) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(authSessions).values(session);
}

export async function getAuthSession(sessionId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(authSessions).where(eq(authSessions.sessionId, sessionId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function touchAuthSession(sessionId: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(authSessions)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(authSessions.sessionId, sessionId), isNull(authSessions.revokedAt)));
}

export async function revokeAuthSession(sessionId: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(authSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(authSessions.sessionId, sessionId), isNull(authSessions.revokedAt)));
}

export async function revokeAllUserSessions(userId: number, exceptSessionId?: string) {
  const db = await getDb();
  if (!db) return;
  const conditions = [eq(authSessions.userId, userId), isNull(authSessions.revokedAt)];
  if (exceptSessionId) {
    conditions.push(ne(authSessions.sessionId, exceptSessionId));
  }
  await db.update(authSessions).set({ revokedAt: new Date() }).where(and(...conditions));
}

export async function createAuditLog(log: InsertAuditLog) {
  const db = await getDb();
  if (!db) return;
  await db.insert(auditLogs).values(log);
}

export async function listAuditLogs(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 250);
  return db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(safeLimit);
}

export async function listUserSessions(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      sessionId: authSessions.sessionId,
      createdAt: authSessions.createdAt,
      lastSeenAt: authSessions.lastSeenAt,
      expiresAt: authSessions.expiresAt,
      revokedAt: authSessions.revokedAt,
      ipAddress: authSessions.ipAddress,
      userAgent: authSessions.userAgent,
    })
    .from(authSessions)
    .where(eq(authSessions.userId, userId))
    .orderBy(desc(authSessions.createdAt));
}

export type OrderReportFilters = {
  from?: Date;
  to?: Date;
  status?: "new" | "confirmed" | "preparing" | "picking" | "sorting" | "waiting_customer" | "shipped" | "delivered" | "done" | "missing" | "cancelled";
  city?: string;
  paymentMethod?: "cod" | "credit_card" | "vodafone_cash" | "instapay";
};

export async function createOrder(order: InsertOrder, items: InsertOrderItem[]) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.insert(orders).values(order);
  const orderId = Number(result[0].insertId);
  if (items.length > 0) {
    await db.insert(orderItems).values(items.map(item => ({ ...item, orderId })));
  }
  return orderId;
}

export async function listOrdersForReport(filters: OrderReportFilters, limit = 10_000) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [];
  if (filters.from) conditions.push(gte(orders.createdAt, filters.from));
  if (filters.to) conditions.push(lte(orders.createdAt, filters.to));
  if (filters.status) conditions.push(eq(orders.status, filters.status));
  if (filters.city) conditions.push(eq(orders.city, filters.city));
  if (filters.paymentMethod) conditions.push(eq(orders.paymentMethod, filters.paymentMethod));

  const orderRows = await db
    .select()
    .from(orders)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(orders.createdAt))
    .limit(Math.min(Math.max(limit, 1), 10_000));

  if (orderRows.length === 0) return [];
  const ids = orderRows.map(order => order.id);
  const itemRows = await db.select().from(orderItems).where(inArray(orderItems.orderId, ids));
  const itemsByOrder = new Map<number, typeof itemRows>();
  for (const item of itemRows) {
    const items = itemsByOrder.get(item.orderId) ?? [];
    items.push(item);
    itemsByOrder.set(item.orderId, items);
  }
  return orderRows.map(order => ({ order, items: itemsByOrder.get(order.id) ?? [] }));
}
