import { requireAdmin } from "../lib/adminAuth";
import { Router, type IRouter } from "express";
import {
  incrementVisits,
  incrementBookingClicks,
  getStats,
} from "../lib/analyticsStore";

const router: IRouter = Router();

router.post("/analytics/visit", async (req, res) => {
  const data = await incrementVisits();
  res.json({ ok: true, visits: data.visits });
});

router.post("/analytics/booking-click", async (req, res) => {
  const data = await incrementBookingClicks();
  res.json({ ok: true, bookingClicks: data.bookingClicks });
});

router.get("/analytics/stats", requireAdmin, async (_req, res) => {
  const stats = await getStats();
  res.json(stats);
});

export default router;
