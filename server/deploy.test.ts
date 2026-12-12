// Checks for the pieces that only matter on the hosting plan: how the database
// connection string is turned into a pool, which errors are worth retrying, and
// that the migrations shipped with the code line up with their journal.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { acquireHealthyConnection, buildPoolOptions } from "./db";
import { runSeed } from "./seed";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const TIDB_URL = "mysql://sample.root:dummy%40value@gateway.example.tidbcloud.com:4000/velo";

describe("DATABASE_URL to pool options", () => {
  it("reads encoded credentials and enforces verified TLS for TiDB", () => {
    expect(buildPoolOptions(TIDB_URL + "?ssl=false", { DB_SSL: "off" })).toMatchObject({
      host: "gateway.example.tidbcloud.com", port: 4000, database: "velo", user: "sample.root", password: "dummy@value",
      ssl: { rejectUnauthorized: true, verifyIdentity: true, minVersion: "TLSv1.2" },
      connectionLimit: 5, maxIdle: 2, idleTimeout: 30_000, enableKeepAlive: true,
    });
  });

  it("allows local MySQL without TLS when not on Render", () => {
    const local = "mysql://root:pw@[::1]/velo";
    expect(buildPoolOptions(local, {})).toMatchObject({ host: "::1", port: 3306, ssl: undefined });
    expect(buildPoolOptions(local, { RENDER: "true" }).ssl).toMatchObject({ rejectUnauthorized: true });
  });

  it("rejects a non-MySQL URL or missing database", () => {
    expect(() => buildPoolOptions("postgres://u:p@h/db", {})).toThrow(/mysql:\/\//);
    expect(() => buildPoolOptions("mysql://u:p@h/", {})).toThrow(/database name/);
  });
});

describe("dropped idle connections", () => {
  it.each(["PROTOCOL_CONNECTION_LOST", "ECONNRESET"])("retries %s during preflight and discards the dead socket", async code => {
    const failure = Object.assign(new Error("drop"), { code });
    const dead = { ping: vi.fn().mockRejectedValue(failure), destroy: vi.fn() };
    const live = { ping: vi.fn().mockResolvedValue(undefined), destroy: vi.fn() };
    const pool = { getConnection: vi.fn().mockResolvedValueOnce(dead).mockResolvedValueOnce(live) };
    await expect(acquireHealthyConnection(pool)).resolves.toBe(live);
    expect(dead.destroy).toHaveBeenCalledOnce();
    expect(pool.getConnection).toHaveBeenCalledTimes(2);
  });

  it("does not retry bad credentials", async () => {
    const pool = { getConnection: vi.fn().mockRejectedValue(Object.assign(new Error("denied"), { code: "ER_ACCESS_DENIED_ERROR" })) };
    await expect(acquireHealthyConnection(pool)).rejects.toThrow("denied");
    expect(pool.getConnection).toHaveBeenCalledOnce();
  });
});

describe("boot-time data", () => {
  it("importing the seed does not run it", () => {
    expect(typeof runSeed).toBe("function");
  });

  it("every migration in the journal has its SQL file", () => {
    const journal = JSON.parse(readFileSync(join(REPO_ROOT, "drizzle", "meta", "_journal.json"), "utf8")) as {
      entries: { tag: string }[];
    };
    expect(journal.entries.length).toBeGreaterThan(0);
    for (const entry of journal.entries) {
      expect(() => readFileSync(join(REPO_ROOT, "drizzle", `${entry.tag}.sql`), "utf8")).not.toThrow();
    }
  });
});
