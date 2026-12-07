import express, { type Express } from "express";
import { sameOriginWrite } from "./lib/adminAuth";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.disable("x-powered-by");
app.use("/api", sameOriginWrite);
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));

// Temporary cutover guard: preserve the legacy database while Cloudflare takes over.
app.use("/api", (req, res, next) => {
  if (process.env.LEGACY_READ_ONLY === "true" && req.method === "POST" &&
      ["/coupons/claim", "/giveaway/enter", "/analytics/visit", "/analytics/booking-click"].includes(req.path)) {
    res.setHeader("Retry-After", "300");
    res.status(503).json({ error: "Please use lssspawellness.com or try again shortly." });
    return;
  }
  next();
});
app.use("/api", router);

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // No database URLs, query values, passwords or customer bodies in logs/responses.
  logger.error("API request failed");
  const status = typeof error === "object" && error !== null && "status" in error && error.status === 413 ? 413 : 503;
  res.status(status).json({ error: status === 413 ? "Request too large." : "Service temporarily unavailable. Please try again." });
});
export default app;
