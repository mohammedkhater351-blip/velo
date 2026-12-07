import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { applySecurityHeaders, rateLimit, requireSameOrigin } from "./security";
import { serveStatic, setupVite } from "./vite";
import { exportOrdersXlsx } from "../orderExport";
import { registerLabelRoutes } from "../label";
import { exportLocationsXlsx, exportStockXlsx } from "../inventoryExport";
import { registerInternalAuthRoutes } from "../internalRoutes";
import { UPLOAD_ROOT, UPLOAD_URL_PREFIX } from "../storage";

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const server = createServer(app);
  applySecurityHeaders(app);
  app.use(express.json({ limit: "12mb" }));
  app.use(express.urlencoded({ limit: "12mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get(
    "/api/admin/reports/orders.xlsx",
    rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: "order-export" }),
    exportOrdersXlsx,
  );
  app.get("/api/internal/reports/stock.xlsx", rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: "stock-export" }), exportStockXlsx);
  app.get("/api/internal/reports/locations.xlsx", rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: "location-export" }), exportLocationsXlsx);
  app.use("/api/internal/login", rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: "internal-login" }));
  registerInternalAuthRoutes(app);
  registerLabelRoutes(app);
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });
  app.use(
    "/api/oauth/callback",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: "oauth" }),
  );
  registerOAuthRoutes(app);
  // tRPC API
  app.use("/api/trpc", requireSameOrigin);
  app.use(
    "/api/trpc",
    rateLimit({ windowMs: 60 * 1000, max: 180, keyPrefix: "trpc" }),
  );
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // uploaded files live on local disk (see server/storage.ts)
  app.use(UPLOAD_URL_PREFIX, express.static(UPLOAD_ROOT, { maxAge: "1h", index: false }));
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => { console.error("Server failed:", error.message); process.exit(1); });
  server.listen(port, "0.0.0.0", () => console.log(`Server listening on port ${port}`));
}

startServer().catch(error => { console.error(error); process.exit(1); });
