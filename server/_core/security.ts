import type { Express, NextFunction, Request, Response } from "express";

const buckets = new Map<string, { count: number; resetAt: number }>();

export function getClientIp(req: Request): string {
  const forwarded = typeof req.header === "function"
    ? req.header("x-forwarded-for")
    : (req.headers?.["x-forwarded-for"] as string | undefined);
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return req.ip || "unknown";
}

export function getUserAgent(req: Request): string | null {
  const userAgent = typeof req.get === "function"
    ? req.get("user-agent")
    : (req.headers?.["user-agent"] as string | undefined);
  return userAgent?.slice(0, 512) ?? null;
}

export function applySecurityHeaders(app: Express) {
  app.disable("x-powered-by");
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });
}

export function rateLimit(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = `${options.keyPrefix}:${getClientIp(req)}`;
    const current = buckets.get(key);
    const bucket = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + options.windowMs }
      : current;

    bucket.count += 1;
    buckets.set(key, bucket);
    res.setHeader("RateLimit-Limit", options.max);
    res.setHeader("RateLimit-Remaining", Math.max(options.max - bucket.count, 0));
    res.setHeader("RateLimit-Reset", Math.ceil(bucket.resetAt / 1000));

    if (bucket.count > options.max) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }

    // Keep the in-memory limiter bounded during long-lived development sessions.
    if (buckets.size > 5000) {
      for (const [entryKey, entry] of buckets) {
        if (entry.resetAt <= now) buckets.delete(entryKey);
      }
    }

    next();
  };
}

function expectedHost(req: Request): string {
  return req.header("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host") || "";
}

export function requireSameOrigin(req: Request, res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }

  const origin = req.get("origin");
  const referer = req.get("referer");
  const candidate = origin || referer;
  if (!candidate || candidate === "null") {
    res.status(403).json({ error: "Cross-site request blocked" });
    return;
  }

  try {
    const requestOrigin = new URL(candidate).host;
    if (requestOrigin !== expectedHost(req)) {
      res.status(403).json({ error: "Cross-site request blocked" });
      return;
    }
  } catch {
    res.status(403).json({ error: "Cross-site request blocked" });
    return;
  }

  next();
}
