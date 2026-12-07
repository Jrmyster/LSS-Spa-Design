import { submissionLimit } from "../lib/submissionLimit";
import { requireAdmin } from "../lib/adminAuth";
import { Router, type IRouter } from "express";
import { addClaim, getAllClaims, type CouponType } from "../lib/couponClaimsStore";
import { sendWelcomeEmail, sendLeadAlert } from "../lib/emailService";

const VALID_COUPONS: CouponType[] = ["MARCH20", "REFER20", "SPRING20"];

const router: IRouter = Router();

router.post("/coupons/claim", submissionLimit, async (req, res) => {
  const { name, email, coupon } = (req.body ?? {}) as {
    name?: string;
    email?: string;
    coupon?: string;
  };

  if (!name || typeof name !== "string" || (name.trim().length < 2 || name.length > 120)) {
    return res.status(400).json({ ok: false, error: "Please enter your full name." });
  }
  if (!email || typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ ok: false, error: "Please enter a valid email address." });
  }
  if (!coupon || !VALID_COUPONS.includes(coupon as CouponType)) {
    return res.status(400).json({ ok: false, error: "Invalid coupon type." });
  }

  const result = await addClaim(name, email, coupon as CouponType);

  if (result.duplicate) {
    return res.json({
      ok: true,
      alreadyClaimed: true,
      code: coupon,
      message: "You already claimed this coupon — your code is still valid!",
    });
  }

  // Fire-and-forget: send emails async, never block the HTTP response
  Promise.all([
    sendWelcomeEmail({ name: name.trim(), email: email.trim(), couponCode: coupon }),
    sendLeadAlert({ name: name.trim(), email: email.trim(), couponCode: coupon }),
  ]).catch(() => {
    // errors already logged inside each function
  });

  return res.json({ ok: true, alreadyClaimed: false, code: coupon });
});

router.get("/coupons/claims", requireAdmin, async (_req, res) => {
  const claims = await getAllClaims();
  res.json({ count: claims.length, claims });
});

export default router;
