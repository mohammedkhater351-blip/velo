import "dotenv/config";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import type { RowDataPacket } from "mysql2/promise";
import { buildPoolOptions, closeDb, errorCode, requirePool } from "./db";
import { runSeed } from "./seed";

const transient = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ECONNREFUSED"]);

async function connect() {
  for (let attempt = 0;; attempt++) {
    try { return await requirePool().getConnection(); }
    catch (error) {
      if (attempt >= 2 || !transient.has(errorCode(error))) throw error;
      await delay(1000 * (attempt + 1));
    }
  }
}

let stage = "configuration";
try {
  const hosted = process.env.RENDER === "true" || process.env.NODE_ENV === "production";
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required.");
  if (hosted && (process.env.APP_SECRET?.trim().length ?? 0) < 32) {
    throw new Error("Set a stable APP_SECRET of at least 32 characters.");
  }
  const options = buildPoolOptions(url);
  stage = "database connection";
  const connection = await connect();
  try {
    stage = "database startup lock";
    const lock = `velo:${createHash("sha256").update(options.database ?? "").digest("hex").slice(0, 32)}`;
    const [rows] = await connection.execute<RowDataPacket[]>("SELECT GET_LOCK(?, 30) AS acquired", [lock]);
    if (Number(rows[0]?.acquired) !== 1) throw new Error("Another Velo startup holds the database lock.");
    stage = "migrations";
    await migrate(drizzle(connection), { migrationsFolder: resolve(import.meta.dirname, "../drizzle") });
    console.log("[boot] Migrations complete.");
    stage = "seed";
    console.log(`[boot] Seed: ${await runSeed({ hosted })}.`);
  } finally {
    // Closing, rather than releasing into the pool, always drops the SQL lock.
    connection.destroy();
  }
  stage = "HTTP server";
  await import("./_core/index");
} catch (error) {
  const code = errorCode(error);
  const safeDetail = stage === "configuration" || stage === "database startup lock" || (stage === "seed" && !code)
    ? (error instanceof Error ? error.message.split("\n")[0] : "unexpected failure") : "Check the database settings and migration state.";
  console.error(`[boot] ${stage} failed${code ? ` (${code})` : ""}. ${safeDetail}`);
  try { await closeDb(); } finally { process.exitCode = 1; }
}
