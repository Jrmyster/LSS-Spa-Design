import { createHash } from "node:crypto";
import type { RequestHandler } from "express";
import { consumeLimit } from "./durableStore";

export const submissionLimit: RequestHandler = async (req, res, next) => {
  const email = req.body?.email;
  if (typeof email !== "string" || email.length > 254) { next(); return; }
  const identity = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  if (!await consumeLimit("form:" + identity, 5, 3600) || !await consumeLimit("form:total", 100, 3600)) {
    res.status(429).json({ error: "Too many submissions. Please try again later." }); return;
  }
  next();
};
