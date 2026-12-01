import { authenticate, accessConfiguration } from "./auth.mjs";
import {
  emailConfigured,
  flushOutbox,
  verifyEmailConnection,
} from "./email.mjs";
import { retryPreviewEmail, TEST_HOST } from "./preview-email-test.mjs";

const COUPONS = new Set(["MARCH20", "REFER20", "SPRING20"]);
const PRIVATE_PATHS = new Set([
  "/api/analytics/stats",
  "/api/coupons/claims",
  "/api/giveaway/entries",
]);
const ADMIN_PAGE = /^\/admin-stats(?:\/.*)?$/;
const json = (data, status = 200, extra = {}) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
const failure = (error, status) => json({ ok: false, error }, status);

function sameOrigin(request) {
  return (
    request.headers.get("origin") === new URL(request.url).origin &&
    request.headers.get("sec-fetch-site") !== "cross-site"
  );
}

async function readJson(request) {
  if (
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("content-type") || "",
    )
  )
    throw new Error("content-type");
  if (Number(request.headers.get("content-length")) > 4096)
    throw new Error("too-large");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("invalid-json");
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 4096) {
      await reader.cancel();
      throw new Error("too-large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const value = JSON.parse(new TextDecoder().decode(bytes));
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid-json");
  return value;
}

function contactInput(value) {
  if (typeof value.name !== "string" || typeof value.email !== "string")
    return null;
  const name = value.name.trim();
  const email = value.email.trim().toLowerCase();
  if (
    name.length < 2 ||
    name.length > 120 ||
    /[\u0000-\u001f\u007f]/.test(name)
  )
    return null;
  if (
    email.length > 254 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ||
    /[\u0000-\u001f\u007f]/.test(email)
  )
    return null;
  if (value.website) return null;
  return { name, email };
}

function pagination(url) {
  const limit = url.searchParams.get("limit") ?? "100";
  const offset = url.searchParams.get("offset") ?? "0";
  if (!/^\d{1,3}$/.test(limit) || !/^\d{1,8}$/.test(offset)) return null;
  const parsed = { limit: Number(limit), offset: Number(offset) };
  return parsed.limit >= 1 && parsed.limit <= 200 ? parsed : null;
}

export function createWorker({
  verify = authenticate,
  flush = flushOutbox,
  verifyEmail = verifyEmailConnection,
  retryEmail = retryPreviewEmail,
} = {}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const path = url.pathname;
      const api = path === "/api" || path.startsWith("/api/");
      const adminPage = ADMIN_PAGE.test(path);
      if (!api && !adminPage) return env.ASSETS.fetch(request);
      try {
        if (
          adminPage ||
          path.startsWith("/api/admin/") ||
          PRIVATE_PATHS.has(path)
        ) {
          const auth = await verify(request, env);
          if (!auth.configured)
            return failure(
              "Private dashboard sign-in has not been configured.",
              503,
            );
          if (!auth.authenticated)
            return failure(
              "Please sign in through the private dashboard.",
              401,
            );
          if (adminPage) {
            const asset = await env.ASSETS.fetch(request);
            const response = new Response(asset.body, asset);
            response.headers.set("Cache-Control", "private, no-store");
            response.headers.set("X-Robots-Tag", "noindex, nofollow");
            return response;
          }
        }
        if (!env.DB)
          return failure("The website database is not connected yet.", 503);
        if (request.method === "GET") {
          if (path === "/api/healthz") {
            await env.DB.prepare(
              "SELECT id FROM analytics_totals WHERE id = 1",
            ).first();
            return json({ status: "ok" });
          }
          if (path === "/api/admin/session")
            return json({ authenticated: true });
          if (path === "/api/analytics/stats" || path === "/api/admin/stats") {
            const row = await env.DB.prepare(
              "SELECT visits, booking_clicks AS bookingClicks FROM analytics_totals WHERE id = 1",
            ).first();
            const data = row || { visits: 0, bookingClicks: 0 };
            return json({
              ...data,
              conversionRate:
                data.visits > 0
                  ? ((data.bookingClicks / data.visits) * 100).toFixed(1)
                  : "0.0",
            });
          }
          if (path === "/api/coupons/claims" || path === "/api/admin/claims") {
            const page = pagination(url);
            if (!page) return failure("Invalid pagination.", 400);
            const responses = await env.DB.batch([
              env.DB.prepare("SELECT COUNT(*) AS count FROM coupon_claims"),
              env.DB.prepare(
                "SELECT id, name, email, coupon, claimed_at AS claimedAt FROM coupon_claims ORDER BY claimed_at DESC, id DESC LIMIT ? OFFSET ?",
              ).bind(page.limit, page.offset),
              env.DB.prepare(
                "SELECT coupon, COUNT(*) AS count FROM coupon_claims GROUP BY coupon",
              ),
            ]);
            const count = responses[0].results[0].count;
            const claims = responses[1].results;
            return json({
              count,
              claims,
              couponCounts: Object.fromEntries(
                responses[2].results.map((row) => [row.coupon, row.count]),
              ),
              nextOffset:
                page.offset + claims.length < count
                  ? page.offset + claims.length
                  : null,
            });
          }
          if (
            path === "/api/giveaway/entries" ||
            path === "/api/admin/giveaway"
          ) {
            const page = pagination(url);
            if (!page) return failure("Invalid pagination.", 400);
            const rows = await env.DB.batch([
              env.DB.prepare("SELECT COUNT(*) AS count FROM giveaway_entries"),
              env.DB.prepare(
                "SELECT id, name, email, entered_at AS enteredAt FROM giveaway_entries ORDER BY entered_at DESC, id DESC LIMIT ? OFFSET ?",
              ).bind(page.limit, page.offset),
            ]);
            const count = rows[0].results[0].count;
            return json({
              count,
              entries: rows[1].results,
              nextOffset:
                page.offset + rows[1].results.length < count
                  ? page.offset + rows[1].results.length
                  : null,
            });
          }
          if (path === "/api/admin/email-status") {
            const { results } = await env.DB.prepare(
              "SELECT status, COUNT(*) AS count FROM email_outbox GROUP BY status",
            ).all();
            return json({
              enabled: env.EMAIL_ENABLED === "true",
              configured: emailConfigured(env),
              counts: Object.fromEntries(
                results.map((row) => [row.status, row.count]),
              ),
            });
          }
          return failure("Not found.", 404);
        }
        if (request.method !== "POST")
          return failure("Method not allowed.", 405);
        if (!sameOrigin(request))
          return failure("This request must come from the website.", 403);
        if (
          path === "/api/admin/email-verify" ||
          path === "/api/admin/email-test"
        ) {
          if (path === "/api/admin/email-test" && url.hostname !== TEST_HOST)
            return failure("Not found.", 404);
          const ip = request.headers.get("cf-connecting-ip");
          if (!ip || !env.CLAIM_LIMITER)
            return failure("Verification protection is unavailable.", 503);
          if (
            !(await env.CLAIM_LIMITER.limit({ key: `email-verify:${ip}` }))
              .success
          )
            return failure("Please wait a minute before checking again.", 429);
          return json(
            path === "/api/admin/email-test"
              ? await retryEmail(env)
              : await verifyEmail(env),
          );
        }
        if (
          ![
            "/api/coupons/claim",
            "/api/giveaway/enter",
            "/api/analytics/visit",
            "/api/analytics/booking-click",
          ].includes(path)
        )
          return failure("Not found.", 404);
        // Missing configuration fails closed. No customer data is collected
        // until the database, admin protection and public-write switch are ready.
        if (env.PUBLIC_WRITES_ENABLED !== "true")
          return failure(
            "Submissions are disabled during migration testing.",
            503,
          );
        if (!accessConfiguration(env))
          return failure(
            "The private dashboard must be configured before accepting submissions.",
            503,
          );
        const limiter = path.startsWith("/api/analytics/")
          ? env.EVENT_LIMITER
          : env.CLAIM_LIMITER;
        if (!limiter)
          return failure("Submission protection is not configured.", 503);
        const ip = request.headers.get("cf-connecting-ip");
        if (!ip) return failure("A trusted client address is required.", 403);
        const { success } = await limiter.limit({ key: `${path}:${ip}` });
        if (!success)
          return json(
            { ok: false, error: "Please wait a minute before trying again." },
            429,
            { "Retry-After": "60" },
          );
        if (
          path === "/api/analytics/visit" ||
          path === "/api/analytics/booking-click"
        ) {
          const isVisit = path.endsWith("/visit");
          const statement = isVisit
            ? "UPDATE analytics_totals SET visits = visits + 1 WHERE id = 1 RETURNING visits"
            : "UPDATE analytics_totals SET booking_clicks = booking_clicks + 1 WHERE id = 1 RETURNING booking_clicks AS bookingClicks";
          return json({
            ok: true,
            ...(await env.DB.prepare(statement).first()),
          });
        }
        let input;
        try {
          input = await readJson(request);
        } catch (error) {
          return failure(
            "Please submit a valid name and email address.",
            error.message === "too-large" ? 413 : 400,
          );
        }
        const contact = contactInput(input);
        if (!contact)
          return failure(
            "Please enter a valid full name and email address.",
            400,
          );
        if (path === "/api/giveaway/enter") {
          if (env.GIVEAWAY_ENABLED !== "true")
            return failure("This giveaway is not accepting entries.", 410);
          const result = await env.DB.prepare(
            "INSERT OR IGNORE INTO giveaway_entries(id, name, email, entered_at) VALUES (?, ?, ?, ?)",
          )
            .bind(
              crypto.randomUUID(),
              contact.name,
              contact.email,
              new Date().toISOString(),
            )
            .run();
          return result.meta.changes
            ? json({ ok: true, message: "You're entered! Good luck!" })
            : failure(
                "This email is already entered in the giveaway. Good luck!",
                409,
              );
        }
        const enabled = String(env.ENABLED_COUPONS || "")
          .split(",")
          .map((code) => code.trim());
        if (!COUPONS.has(input.coupon) || !enabled.includes(input.coupon))
          return failure("This coupon is not currently available.", 400);
        const mailOn = env.EMAIL_ENABLED === "true";
        if (mailOn && !emailConfigured(env))
          return failure("Coupon email delivery is not configured yet.", 503);
        const id = crypto.randomUUID();
        const stamp = new Date().toISOString();
        const commands = [
          env.DB.prepare(
            "INSERT OR IGNORE INTO coupon_claims(id, name, email, coupon, claimed_at) VALUES (?, ?, ?, ?, ?)",
          ).bind(id, contact.name, contact.email, input.coupon, stamp),
        ];
        if (mailOn) {
          for (const kind of ["welcome", "lead"])
            commands.push(
              env.DB.prepare(
                "INSERT INTO email_outbox(id, claim_id, kind, created_at, next_attempt_at) SELECT ?, id, ?, ?, ? FROM coupon_claims WHERE id = ?",
              ).bind(crypto.randomUUID(), kind, stamp, stamp, id),
            );
        }
        const result = await env.DB.batch(commands);
        const duplicate = result[0].meta.changes === 0;
        if (mailOn && !duplicate)
          ctx.waitUntil(
            flush(env).catch(() => {
              console.error(
                "Email outbox processing failed; pending messages remain queued.",
              );
            }),
          );
        return json({
          ok: true,
          alreadyClaimed: duplicate,
          code: input.coupon,
          ...(duplicate
            ? {
                message:
                  "You already claimed this coupon — your code is still valid!",
              }
            : {}),
        });
      } catch {
        console.error("LSS backend request failed.");
        return failure(
          "The service is temporarily unavailable. Please try again or contact Kim.",
          503,
        );
      }
    },
    async scheduled(_event, env, ctx) {
      ctx.waitUntil(
        flush(env).catch(() => {
          console.error(
            "Scheduled email processing failed; pending messages remain queued.",
          );
        }),
      );
    },
  };
}

export default createWorker();
