import { emailConfigured, flushOutbox, sendEmail } from "./email.mjs";

const DAY = "2026-12-01";
export const TEST_HOST = "lss-spa-backend-preview.jaredrobertw.workers.dev";
const NAME = "Migration Test - no customer action";
const EMAIL = "jaredrobertw@gmail.com";
const FROM = "hello@updates.lssspawellness.com";

// One deliberate retry of the two existing, failed SMTP test jobs.
// The original deployed SMTP code saved failures as delivery_failed. Later
// diagnostics identified the network denial; they did not rewrite old rows. This does
// not activate customer submissions, change persistent switches, create rows,
// reset attempt counters or replay imported/customer records.
export async function retryPreviewEmail(
  env,
  { send = sendEmail, now = () => new Date() } = {},
) {
  const stamp = now();
  if (
    stamp.toISOString().slice(0, 10) !== DAY ||
    env.LSS_DEPLOYMENT_TARGET !== "lss-backend-preview-bootstrap-v1" ||
    env.PUBLIC_WRITES_ENABLED !== "false" ||
    env.EMAIL_ENABLED !== "false" ||
    env.EMAIL_DAILY_LIMIT !== "2" ||
    env.EMAIL_PROVIDER !== "resend" ||
    env.EMAIL_FROM !== FROM ||
    !emailConfigured(env)
  )
    return { ok: false, code: "TEST_UNAVAILABLE" };

  const counts = await env.DB.prepare(
    `SELECT
    (SELECT COUNT(*) FROM coupon_claims) AS claims,
    (SELECT COUNT(*) FROM email_outbox) AS outbox,
    (SELECT COUNT(*) FROM giveaway_entries) AS giveaway,
    (SELECT COUNT(*) FROM legacy_imports) AS imports,
    (SELECT COALESCE(SUM(attempts), 0) FROM mail_daily_limit WHERE day = '${DAY}') AS daily`,
  ).first();
  if (
    counts.claims !== 1 ||
    counts.outbox !== 2 ||
    counts.giveaway !== 0 ||
    counts.imports !== 0 ||
    counts.daily !== 2
  )
    return { ok: false, code: "TEST_ALREADY_RUN_OR_STATE_CHANGED" };
  const { results: jobs } = await env.DB.prepare(
    `SELECT o.*, c.name, c.email, c.coupon, c.claimed_at
    FROM email_outbox o JOIN coupon_claims c ON c.id = o.claim_id ORDER BY o.kind`,
  ).all();
  if (
    jobs.length !== 2 ||
    jobs[0].kind !== "lead" ||
    jobs[1].kind !== "welcome" ||
    jobs.some(
      (j) =>
        j.name !== NAME ||
        j.email !== EMAIL ||
        j.coupon !== "REFER20" ||
        !j.claimed_at.startsWith(DAY) ||
        !j.created_at.startsWith(DAY) ||
        j.status !== "pending" ||
        j.attempts !== 1 ||
        j.last_error !== "delivery_failed" ||
        j.lock_token !== null ||
        j.locked_until !== null ||
        j.sent_at !== null ||
        j.next_attempt_at > stamp.toISOString(),
    )
  )
    return { ok: false, code: "TEST_ALREADY_RUN_OR_STATE_CHANGED" };

  const ids = new Set(jobs.map((j) => j.id));
  let attempts = 0;
  // Preserve the two failed SMTP attempts. Exactly two further attempts fit
  // under the temporary, invocation-only cap of four. The normal cap stays two.
  await flushOutbox(
    { ...env, EMAIL_ENABLED: "true", EMAIL_DAILY_LIMIT: "4" },
    {
      now,
      limit: 2,
      send: async (job, activeEnv) => {
        if (
          ++attempts > 2 ||
          !ids.has(job.id) ||
          job.name !== NAME ||
          job.email !== EMAIL ||
          job.coupon !== "REFER20"
        )
          throw Object.assign(new Error("Unexpected test job"), {
            code: "ECONFIG",
          });
        await send(job, activeEnv);
      },
    },
  );
  const { results: after } = await env.DB.prepare(
    "SELECT status, last_error FROM email_outbox ORDER BY kind",
  ).all();
  const accepted = after.filter((j) => j.status === "sent").length;
  const safeCodes = new Set([
    "EAUTH",
    "EPERMISSION",
    "ERATELIMIT",
    "EAPI_CONFLICT",
    "EAPI_UNAVAILABLE",
    "EAPI_REDIRECT",
    "EAPI_RESPONSE",
    "ENETWORK",
    "ETIMEDOUT",
    "EMESSAGE",
    "ECONFIG",
  ]);
  return {
    ok: accepted === 2,
    attempted: attempts,
    accepted,
    failures: [
      ...new Set(
        after
          .filter((j) => j.status !== "sent")
          .map((j) =>
            safeCodes.has(j.last_error) ? j.last_error : "DELIVERY_FAILED",
          ),
      ),
    ],
    inboxReceiptVerified: false,
    sendingEnabled: false,
    writesEnabled: false,
  };
}
