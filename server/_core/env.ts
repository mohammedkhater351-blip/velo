// Application values, read at use time so tests can change process.env between calls.
//
// APP_SECRET and APP_ID are the app's own names. The MANUS_* names are still
// accepted as a fallback so an existing Manus deployment keeps working after the
// rename. Nothing here needs a Manus service: APP_SECRET only signs the session
// cookie, and APP_ID only ties a token to this app.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const LOCAL_SECRET_FILE = join(process.cwd(), ".app-secret");

let cachedLocalSecret: string | null = null;

// A single-process app still needs a stable secret, or every restart logs
// everyone out. When APP_SECRET is not set we create one file next to the app
// and reuse it. Set APP_SECRET in any real deployment.
function loadOrCreateLocalSecret(): string {
  if (cachedLocalSecret) return cachedLocalSecret;
  if (existsSync(LOCAL_SECRET_FILE)) {
    const existing = readFileSync(LOCAL_SECRET_FILE, "utf8").trim();
    if (existing) {
      cachedLocalSecret = existing;
      return existing;
    }
  }
  const generated = randomBytes(32).toString("hex");
  writeFileSync(LOCAL_SECRET_FILE, generated, { mode: 0o600 });
  console.warn(
    `[env] APP_SECRET is not set. Generated a local secret at ${LOCAL_SECRET_FILE} and will reuse it. Set APP_SECRET in production.`,
  );
  cachedLocalSecret = generated;
  return generated;
}

export const ENV = {
  get appId() {
    return process.env.APP_ID ?? process.env.MANUS_PROJECT_ID ?? "velo-local";
  },
  get cookieSecret() {
    return process.env.APP_SECRET ?? process.env.MANUS_JWT_SECRET ?? loadOrCreateLocalSecret();
  },
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get oAuthServerUrl() {
    return process.env.APP_OAUTH_SERVER_URL ?? process.env.MANUS_OAUTH_API_URL ?? "";
  },
  // Preserve the legacy hint when supplied; otherwise roles remain application data.
  get ownerOpenId() {
    return process.env.OWNER_OPEN_ID ?? "";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  // Only the unused template modules read these; kept so they still compile.
  get forgeApiUrl() {
    return process.env.MANUS_API_URL ?? "";
  },
  get forgeApiKey() {
    return process.env.MANUS_API_KEY ?? "";
  },
};
