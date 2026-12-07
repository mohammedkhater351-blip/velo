import type { Express, Request, Response } from "express";
import { loginInternal, logoutInternal } from "./internalAuth";

export function registerInternalAuthRoutes(app: Express) {
  app.post("/api/internal/login", async (req: Request, res: Response) => {
    try {
      const username = typeof req.body?.username === "string" ? req.body.username : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!username || !password) { res.status(400).json({ error: "Username and password are required" }); return; }
      const result = await loginInternal(req, res, username, password);
      res.json(result);
    } catch (error) {
      res.status(401).json({ error: error instanceof Error ? error.message : "Invalid credentials" });
    }
  });

  app.post("/api/internal/logout", async (req: Request, res: Response) => {
    await logoutInternal(req, res);
    res.json({ success: true });
  });
}
