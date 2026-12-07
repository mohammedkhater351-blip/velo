import type { CookieOptions, Request } from "express";

// The cookie has to work in three places: a real HTTPS deployment, a plain HTTP
// test on the same machine, and a plain HTTP test over the LAN from a phone.
// `secure: true` and `sameSite: "none"` are silently dropped by browsers on
// http://, which looks like "login does nothing". So follow the request scheme.
export function getSessionCookieOptions(req: Request): CookieOptions {
  const forwarded = req.headers["x-forwarded-proto"];
  const header = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const proto = header?.split(",")[0]?.trim() || req.protocol;
  const secure = proto === "https";
  return {
    httpOnly: true,
    path: "/",
    sameSite: secure ? "none" : "lax",
    secure,
  };
}
