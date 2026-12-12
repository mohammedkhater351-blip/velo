import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { parse as parseCookieHeader } from "cookie";
import type { Request, Response } from "express";
import { INTERNAL_COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { auditLogs, internalCredentials, users } from "../drizzle/schema";
import { createAuthSession, createAuditLog, getDb, revokeAuthSession } from "./db";
import { getSessionCookieOptions } from "./_core/cookies";
import { ENV } from "./_core/env";
import { sdk } from "./_core/sdk";

const SCRYPT_OPTIONS = { N: 16_384, r: 8, p: 1 };

function scrypt(password: string, salt: Buffer, keyLength: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, keyLength, SCRYPT_OPTIONS, (error, derived) => {
      if (error) reject(error);
      else resolve(derived as Buffer);
    });
  });
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

async function verifyPassword(password: string, encoded: string) {
  const [, saltHex, hashHex] = encoded.split("$");
  if (!saltHex || !hashHex) return false;
  const derived = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(hashHex, "hex");
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

function temporaryPassword() {
  return `Velo@${randomBytes(5).toString("base64url")}`;
}

export async function createInternalUser(input: { username: string; name: string; email?: string; userLabel?: string; role: "leader" | "staff"; password: string; actorUserId?: number | null }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,80}$/.test(username)) throw new Error("Username must use letters, numbers, dot, dash or underscore");
  if (input.password.length < 10) throw new Error("Password must be at least 10 characters");
  const openId = `internal:${username}`;
  const passwordHash = await hashPassword(input.password);
  return database.transaction(async tx => {
    const existing = await tx.select({ id: users.id }).from(users).where(eq(users.openId, openId)).limit(1);
    if (existing.length) throw new Error("Username already exists");
    const [userResult] = await tx.insert(users).values({ openId, name: input.name.trim(), email: input.email?.trim() || null, userLabel: input.userLabel?.trim() || null, loginMethod: "internal", role: input.role });
    const userId = Number(userResult.insertId);
    await tx.insert(internalCredentials).values({ userId, username, passwordHash, mustChangePassword: 0, active: 1 });
    await tx.insert(auditLogs).values({ actorUserId: input.actorUserId ?? null, action: "user.create_internal", entityType: "user", entityId: String(userId), outcome: "success", details: JSON.stringify({ username, role: input.role }) });
    return { userId, username, role: input.role };
  });
}

export async function resetInternalPassword(input: { username: string; actorUserId: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const username = input.username.trim().toLowerCase();
  const rows = await database.select({ credential: internalCredentials, user: users }).from(internalCredentials).innerJoin(users, eq(internalCredentials.userId, users.id)).where(eq(internalCredentials.username, username)).limit(1);
  if (!rows[0]) throw new Error("Internal user not found");
  const password = temporaryPassword();
  await database.update(internalCredentials).set({ passwordHash: await hashPassword(password), mustChangePassword: 1, lastPasswordResetAt: new Date() }).where(eq(internalCredentials.id, rows[0].credential.id));
  await createAuditLog({ actorUserId: input.actorUserId, action: "user.reset_password", entityType: "user", entityId: String(rows[0].user.id), outcome: "success", details: JSON.stringify({ username }) });
  return { username, temporaryPassword: password };
}

export async function loginInternal(req: Request, res: Response, usernameInput: string, password: string) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const username = usernameInput.trim().toLowerCase();
  const rows = await database.select({ credential: internalCredentials, user: users }).from(internalCredentials).innerJoin(users, eq(internalCredentials.userId, users.id)).where(eq(internalCredentials.username, username)).limit(1);
  if (!rows[0] || !rows[0].credential.active || !(await verifyPassword(password, rows[0].credential.passwordHash))) throw new Error("Invalid username or password");
  const sessionId = randomBytes(24).toString("hex");
  await createAuthSession({ sessionId, userId: rows[0].user.id, expiresAt: new Date(Date.now() + ONE_YEAR_MS), ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 512) });
  const token = await sdk.signSession({ openId: rows[0].user.openId, appId: ENV.appId, name: rows[0].user.name ?? username, sessionId });
  res.cookie(INTERNAL_COOKIE_NAME, token, { ...getSessionCookieOptions(req), maxAge: ONE_YEAR_MS });
  return { user: rows[0].user, mustChangePassword: Boolean(rows[0].credential.mustChangePassword) };
}

export async function logoutInternal(req: Request, res: Response) {
  const token = parseCookieHeader(req.headers.cookie ?? "")[INTERNAL_COOKIE_NAME];
  if (token) {
    const session = await sdk.verifySession(token);
    if (session?.sessionId) await revokeAuthSession(session.sessionId);
  }
  res.clearCookie(INTERNAL_COOKIE_NAME, { ...getSessionCookieOptions(req), maxAge: -1 });
}
