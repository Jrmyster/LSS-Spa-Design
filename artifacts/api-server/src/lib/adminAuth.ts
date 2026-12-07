import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { pool } from "@workspace/db";
import { consumeLimit, initializeStorage } from "./durableStore";

const cookieName = "__Host-lss-admin";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "strict" as const, path: "/" };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function credentialVersion(): string | null {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!password || password.length < 16 || !secret || secret.length < 32) return null;
  return createHmac("sha256", secret).update(password).digest("hex");
}
function tokenHash(cookie: string | undefined): string | null {
  const token = cookie?.split(";").map(s => s.trim()).find(s => s.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : null;
}
export const requireAdmin: RequestHandler = async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const version = credentialVersion();
  if (!version) { res.status(503).json({ error: "Administrator access is not configured." }); return; }
  const token = tokenHash(req.headers.cookie);
  if (!token) { res.status(401).json({ error: "Sign in required." }); return; }
  await initializeStorage();
  const result = await pool.query("SELECT 1 FROM lss_admin_sessions WHERE token_hash=$1 AND credential_version=$2 AND expires_at > now()", [token, version]);
  if (!result.rowCount) { res.status(401).json({ error: "Sign in required." }); return; }
  next();
};

// Reject cross-site writes even when a caller has a valid session cookie.
export const sameOriginWrite: RequestHandler = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) { next(); return; }
  const origin = req.headers.origin;
  let matches = true;
  try { if (origin) matches = new URL(origin).host === req.get("host"); } catch { matches = false; }
  if (!matches || req.headers["sec-fetch-site"] === "cross-site") { res.status(403).json({ error: "Cross-site request rejected." }); return; }
  next();
};

export const adminRouter = Router();
adminRouter.post("/admin/login", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const version = credentialVersion();
  if (!version) { res.status(503).json({ error: "Administrator access is not configured." }); return; }
  // A shared DB limit survives restarts and applies across autoscale instances.
  if (!await consumeLimit("admin-login", 20, 900)) { res.status(429).json({ error: "Too many attempts. Try again later." }); return; }
  const password = req.body?.password;
  if (typeof password !== "string" || password.length > 1024 || !timingSafeEqual(Buffer.from(hash(password)), Buffer.from(hash(process.env.ADMIN_PASSWORD!)))) {
    res.status(401).json({ error: "Unable to sign in." }); return;
  }
  const token = randomBytes(32).toString("hex");
  await pool.query("DELETE FROM lss_admin_sessions WHERE expires_at <= now()");
  await pool.query("INSERT INTO lss_admin_sessions(token_hash, credential_version, expires_at) VALUES ($1,$2,now() + interval '8 hours')", [hash(token), version]);
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
  res.json({ authenticated: true });
});
adminRouter.get("/admin/session", requireAdmin, (_req, res) => res.json({ authenticated: true, storage: "postgresql" }));
adminRouter.post("/admin/logout", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const token = tokenHash(req.headers.cookie);
  if (token) {
    await initializeStorage();
    await pool.query("DELETE FROM lss_admin_sessions WHERE token_hash=$1", [token]);
  }
  res.clearCookie(cookieName, cookieOptions);
  res.json({ ok: true });
});
