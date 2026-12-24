import nodemailer from "nodemailer";
import {
  resendConfigured,
  sendResend,
  verifyResendConfiguration,
} from "./resend.mjs";

const BOOKING_URL = "https://lss-spa-wellness-llc.square.site/";
const KIM_EMAIL = "lsswellness73@icloud.com";
const MAX_ATTEMPTS = 5;

export const emailConfigured = (env) =>
  env.EMAIL_PROVIDER === "resend"
    ? resendConfigured(env)
    : (!env.EMAIL_PROVIDER || env.EMAIL_PROVIDER === "gmail") &&
      Boolean(env.EMAIL_USER && env.EMAIL_PASS);
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function composeEmail(job, env) {
  const firstName = job.name.trim().split(/\s+/)[0];
  const common = {
    from: {
      name: "Kim Collins — LSS Spa & Wellness",
      address:
        env.EMAIL_PROVIDER === "resend" ? env.EMAIL_FROM : env.EMAIL_USER,
    },
    replyTo: KIM_EMAIL,
    messageId: `<lss-${job.id}@lssspawellness.com>`,
  };
  if (job.kind === "lead") {
    return {
      ...common,
      to: KIM_EMAIL,
      subject: `New LSS Spa coupon claim: ${job.coupon}`,
      text: [
        "New coupon claim received.",
        "",
        `Name: ${job.name}`,
        `Email: ${job.email}`,
        `Code: ${job.coupon}`,
        `Claimed: ${job.claimed_at}`,
        "",
        "View claims in the private LSS Spa dashboard.",
      ].join("\n"),
    };
  }
  // Preserve the existing coupon code without extending old promotions or
  // choosing between the existing conflicting $20 / 20% terms.
  const text = `Hi ${firstName},\n\nThank you for visiting LSS Spa & Wellness. Your requested coupon code is ${job.coupon}. Show this code to Kim when booking or at your appointment. The terms shown with the original offer apply.\n\nBook an appointment: ${BOOKING_URL}\nQuestions: ${KIM_EMAIL} or (833) 924-5620\n\nKim Collins\nLSS Spa & Wellness`;
  return {
    ...common,
    to: { address: job.email },
    subject: "Your LSS Spa coupon code",
    text,
    html: `<div style="max-width:600px;margin:auto;font-family:Arial,sans-serif;color:#292524"><h1 style="color:#a87900">LSS Spa &amp; Wellness</h1><p>Hi ${escapeHtml(firstName)},</p><p>Thank you for visiting LSS Spa &amp; Wellness. Your requested coupon code is:</p><p style="padding:20px;background:#fef3c7;font-size:28px;font-weight:bold">${escapeHtml(job.coupon)}</p><p>Show this code to Kim when booking or at your appointment. The terms shown with the original offer apply.</p><p><a href="${BOOKING_URL}">Book an appointment</a></p><p>Questions: ${KIM_EMAIL} · (833) 924-5620</p><p>Kim Collins<br>LSS Spa &amp; Wellness</p></div>`,
  };
}

function emailTransport(env) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS },
    connectionTimeout: 7000,
    greetingTimeout: 7000,
    socketTimeout: 10000,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
  });
}

// Never publish SMTP response text or stacks: they can contain addresses,
// account details or authentication material. Only fixed diagnostic codes leave.
export function emailFailure(error) {
  const codes = new Set([
    "EAUTH",
    "ENOAUTH",
    "ETIMEDOUT",
    "ESOCKET",
    "EDNS",
    "ETLS",
    "ECONNECTION",
    "EENVELOPE",
    "EMESSAGE",
    "ESTREAM",
    "ECONFIG",
    "EPERMISSION",
    "ERATELIMIT",
    "EAPI_CONFLICT",
    "EAPI_UNAVAILABLE",
    "EAPI_REDIRECT",
    "EAPI_RESPONSE",
    "ENETWORK",
  ]);
  const code = codes.has(error?.code)
    ? error.code
    : /not implemented|not supported|unsupported/i.test(error?.message || "")
      ? "RUNTIME_UNSUPPORTED"
      : "DELIVERY_FAILED";
  const responseCode = Number(error?.responseCode);
  const originalCode = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "ENOTFOUND",
    "EAI_AGAIN",
    "ETIMEDOUT",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "CERT_HAS_EXPIRED",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "ERR_OPTION_NOT_IMPLEMENTED",
    "ERR_INVALID_ARG_VALUE",
  ]).has(error?.originalCode)
    ? error.originalCode
    : undefined;
  // Classify known runtime messages locally. Never return the original text.
  const message = String(error?.message || "");
  const reason =
    /proxy request failed, cannot connect to the specified address/i.test(
      message,
    )
      ? "NETWORK_DESTINATION_DENIED"
      : /TLS Handshake Failed/i.test(message)
        ? "TLS_HANDSHAKE_FAILED"
        : /not implemented|not supported|unsupported/i.test(message)
          ? "RUNTIME_UNSUPPORTED"
          : /certificate|cert_altname/i.test(message)
            ? "CERTIFICATE_ERROR"
            : undefined;
  const stage = [
    "CONN",
    "EHLO",
    "HELO",
    "STARTTLS",
    "AUTH PLAIN",
    "AUTH LOGIN",
    "MAIL FROM",
    "RCPT TO",
    "DATA",
  ].includes(error?.command)
    ? error.command
    : undefined;
  return {
    code,
    ...(Number.isInteger(error?.httpStatus) &&
    error.httpStatus >= 300 &&
    error.httpStatus <= 599
      ? { httpStatus: error.httpStatus }
      : {}),
    ...(originalCode ? { originalCode } : {}),
    ...(reason ? { reason } : {}),
    ...(Number.isInteger(responseCode) &&
    responseCode >= 400 &&
    responseCode <= 599
      ? { responseCode }
      : {}),
    ...(stage ? { stage } : {}),
  };
}

export async function verifyEmailConnection(env) {
  if (env.EMAIL_PROVIDER === "resend") return verifyResendConfiguration(env);
  if (!emailConfigured(env)) return { ok: false, code: "NOT_CONFIGURED" };
  let transport;
  try {
    transport = emailTransport(env);
    await transport.verify();
    return { ok: true, emailSent: false };
  } catch (error) {
    return { ok: false, ...emailFailure(error), emailSent: false };
  } finally {
    transport?.close();
  }
}

export async function sendEmail(job, env, { fetcher = fetch } = {}) {
  if (!emailConfigured(env))
    throw Object.assign(new Error("Email is not configured."), {
      code: "ECONFIG",
    });
  if (env.EMAIL_PROVIDER === "resend")
    return sendResend(job, composeEmail(job, env), env, fetcher);
  const transport = emailTransport(env);
  try {
    await transport.sendMail(composeEmail(job, env));
  } finally {
    transport.close();
  }
}

export async function flushOutbox(
  env,
  { send = sendEmail, now = () => new Date(), limit = 2 } = {},
) {
  if (env.EMAIL_ENABLED !== "true" || !emailConfigured(env) || !env.DB) return;
  const initial = now();
  const stamp = initial.toISOString();
  // An abandoned send becomes retryable after its lease expires. Never log
  // raw SMTP errors: providers can include customer addresses in those errors.
  await env.DB.prepare(
    "UPDATE email_outbox SET status = CASE WHEN attempts >= ? THEN 'dead' ELSE 'pending' END, lock_token = NULL, locked_until = NULL WHERE status = 'sending' AND locked_until <= ?",
  )
    .bind(MAX_ATTEMPTS, stamp)
    .run();
  const { results } = await env.DB.prepare(
    "SELECT id FROM email_outbox WHERE status = 'pending' AND next_attempt_at <= ? AND attempts < ? ORDER BY next_attempt_at, id LIMIT ?",
  )
    .bind(stamp, MAX_ATTEMPTS, Math.min(limit, 2))
    .all();
  for (const candidate of results) {
    const lock = crypto.randomUUID();
    const current = now();
    const row = await env.DB.prepare(
      "UPDATE email_outbox SET status = 'sending', lock_token = ?, locked_until = ?, attempts = attempts + 1 WHERE id = ? AND status = 'pending' AND next_attempt_at <= ? RETURNING *",
    )
      .bind(
        lock,
        new Date(current.getTime() + 120000).toISOString(),
        candidate.id,
        current.toISOString(),
      )
      .first();
    if (!row) continue;
    const dailyLimit = Math.min(
      env.EMAIL_PROVIDER === "resend" ? 100 : 400,
      Math.max(1, Number(env.EMAIL_DAILY_LIMIT) || 100),
    );
    const budget = await env.DB.prepare(
      "INSERT INTO mail_daily_limit(day, attempts) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ? RETURNING attempts",
    )
      .bind(current.toISOString().slice(0, 10), dailyLimit)
      .first();
    if (!budget) {
      const tomorrow = new Date(
        Date.UTC(
          current.getUTCFullYear(),
          current.getUTCMonth(),
          current.getUTCDate() + 1,
        ),
      );
      await env.DB.prepare(
        "UPDATE email_outbox SET status = 'pending', attempts = attempts - 1, next_attempt_at = ?, locked_until = NULL, lock_token = NULL WHERE id = ? AND lock_token = ?",
      )
        .bind(tomorrow.toISOString(), row.id, lock)
        .run();
      break;
    }
    const claim = await env.DB.prepare(
      "SELECT name, email, coupon, claimed_at FROM coupon_claims WHERE id = ?",
    )
      .bind(row.claim_id)
      .first();
    try {
      if (!claim) throw new Error("missing-claim");
      await send({ ...claim, id: row.id, kind: row.kind }, env);
      await env.DB.prepare(
        "UPDATE email_outbox SET status = 'sent', sent_at = ?, locked_until = NULL, lock_token = NULL, last_error = NULL WHERE id = ? AND lock_token = ?",
      )
        .bind(now().toISOString(), row.id, lock)
        .run();
    } catch (error) {
      const retryAt = new Date(
        now().getTime() + Math.min(60, 2 ** row.attempts) * 60000,
      ).toISOString();
      await env.DB.prepare(
        "UPDATE email_outbox SET status = ?, next_attempt_at = ?, last_error = ?, locked_until = NULL, lock_token = NULL WHERE id = ? AND lock_token = ?",
      )
        .bind(
          row.attempts >= MAX_ATTEMPTS ? "dead" : "pending",
          retryAt,
          emailFailure(error).code === "DELIVERY_FAILED"
            ? "delivery_failed"
            : emailFailure(error).code,
          row.id,
          lock,
        )
        .run();
    }
  }
  await env.DB.prepare("DELETE FROM mail_daily_limit WHERE day < ?")
    .bind(new Date(initial.getTime() - 7 * 86400000).toISOString().slice(0, 10))
    .run();
}
