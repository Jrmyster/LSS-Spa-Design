import test from "node:test";
import assert from "node:assert/strict";
import {
  emailConfigured,
  composeEmail,
  sendEmail,
  flushOutbox,
  emailFailure,
  verifyEmailConnection,
} from "../src/email.mjs";
import { createWorker } from "../src/worker.mjs";
import { database, environment, request, context } from "./helpers.mjs";

const settings = {
  EMAIL_PROVIDER: "resend",
  EMAIL_FROM: "hello@updates.lssspawellness.com",
  RESEND_API_KEY: "re_test_only_fake_key",
};
const job = {
  id: "b6e28bb8-e4e1-4ad0-9e70-a6aaec848db7",
  kind: "welcome",
  name: "Test Customer",
  email: "customer@example.invalid",
  coupon: "REFER20",
  claimed_at: "2026-12-01T12:00:00.000Z",
};
const accepted = () =>
  Response.json({ id: "dc90768d-de0b-4f3d-a560-cd660d2ce746" });

test("Resend requires explicit provider, scoped sender configuration and a delivery test", async () => {
  assert.equal(emailConfigured(settings), true);
  for (const change of [
    { RESEND_API_KEY: "" },
    { EMAIL_FROM: "someone@gmail.com" },
    { EMAIL_FROM: "hello@lssspawellness.com.attacker.invalid" },
    {
      EMAIL_FROM:
        "hello@updates.lssspawellness.com\r\nBcc: bad@example.invalid",
    },
    { EMAIL_PROVIDER: "unknown" },
  ])
    assert.equal(emailConfigured({ ...settings, ...change }), false);
  assert.equal(
    emailConfigured({
      EMAIL_USER: "legacy@example.invalid",
      EMAIL_PASS: "test",
    }),
    true,
  );
  assert.deepEqual(await verifyEmailConnection(settings), {
    ok: false,
    code: "SEND_TEST_REQUIRED",
    provider: "resend",
    emailSent: false,
  });
  assert.deepEqual(
    await verifyEmailConnection({ ...settings, RESEND_API_KEY: "" }),
    {
      ok: false,
      code: "NOT_CONFIGURED",
      provider: "resend",
      emailSent: false,
    },
  );
  let requests = 0;
  await assert.rejects(
    sendEmail(
      job,
      { ...settings, EMAIL_FROM: "bad@example.invalid" },
      {
        fetcher: async () => {
          requests++;
          return accepted();
        },
      },
    ),
    { code: "ECONFIG" },
  );
  assert.equal(requests, 0);
});

test("HTTPS delivery preserves content and recipients, restricts destination, and uses stable retry keys", async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    return accepted();
  };
  await sendEmail(job, settings, { fetcher });
  await sendEmail(job, settings, { fetcher });
  await sendEmail({ ...job, id: "lead-id", kind: "lead" }, settings, {
    fetcher,
  });
  const first = calls[0];
  assert.equal(first.url, "https://api.resend.com/emails");
  assert.equal(first.options.method, "POST");
  assert.equal(first.options.redirect, "manual");
  assert.ok(first.options.signal instanceof AbortSignal);
  assert.equal(
    first.options.headers.Authorization,
    `Bearer ${settings.RESEND_API_KEY}`,
  );
  assert.equal(
    first.options.headers["Idempotency-Key"],
    calls[1].options.headers["Idempotency-Key"],
  );
  assert.equal(first.options.body, calls[1].options.body);
  assert.notEqual(
    first.options.headers["Idempotency-Key"],
    calls[2].options.headers["Idempotency-Key"],
  );
  const payload = JSON.parse(first.options.body);
  assert.deepEqual(payload.to, [job.email]);
  assert.equal(
    payload.from,
    "Kim Collins — LSS Spa & Wellness <hello@updates.lssspawellness.com>",
  );
  assert.equal(payload.reply_to, "lsswellness73@icloud.com");
  assert.equal(payload.text, composeEmail(job, settings).text);
  assert.equal(payload.html, composeEmail(job, settings).html);
  assert.deepEqual(JSON.parse(calls[2].options.body).to, [
    "lsswellness73@icloud.com",
  ]);
  assert.ok(!first.options.body.includes(settings.RESEND_API_KEY));
});

test("API failures never expose provider content and require an acceptance ID", async () => {
  for (const [status, code] of [
    [401, "EAUTH"],
    [403, "EPERMISSION"],
    [429, "ERATELIMIT"],
    [409, "EAPI_CONFLICT"],
    [503, "EAPI_UNAVAILABLE"],
    [302, "EAPI_REDIRECT"],
    [422, "EMESSAGE"],
  ]) {
    await assert.rejects(
      sendEmail(job, settings, {
        fetcher: async () =>
          new Response("private-provider-body customer@example.invalid", {
            status,
          }),
      }),
      (error) => {
        assert.deepEqual(emailFailure(error), { code, httpStatus: status });
        assert.ok(!String(error).includes("private-provider-body"));
        assert.ok(!String(error).includes(job.email));
        return true;
      },
    );
  }
  for (const response of [
    () => Response.json({}),
    () => new Response("invalid JSON"),
    () => Response.json({ id: "private-value" }),
  ]) {
    await assert.rejects(
      sendEmail(job, settings, { fetcher: async () => response() }),
      { code: "EAPI_RESPONSE" },
    );
  }
  await assert.rejects(
    sendEmail(job, settings, {
      fetcher: async () => {
        throw new Error("private-transport-body");
      },
    }),
    { code: "ENETWORK" },
  );
  await assert.rejects(
    sendEmail(job, settings, {
      fetcher: async () => {
        throw Object.assign(new Error("private-timeout"), {
          name: "TimeoutError",
        });
      },
    }),
    { code: "ETIMEDOUT" },
  );
});

test("Resend retries queued failures without duplicating successful sends or accepting duplicate claims", async () => {
  const db = database();
  const env = { ...environment(db), ...settings, EMAIL_ENABLED: "true" };
  const worker = createWorker({ flush: async () => {} });
  const contact = { name: job.name, email: job.email, coupon: job.coupon };
  assert.equal(
    (await worker.fetch(request("/api/coupons/claim", contact), env, context))
      .status,
    200,
  );
  const calls = [];
  let fail = true;
  const fetcher = async (url, options) => {
    calls.push(options);
    return fail ? new Response("private-failure", { status: 503 }) : accepted();
  };
  const now = new Date();
  await flushOutbox(env, {
    send: (row) => sendEmail(row, env, { fetcher }),
    now: () => now,
  });
  assert.equal(
    db.sqlite
      .prepare(
        "SELECT COUNT(*) AS n FROM email_outbox WHERE status='pending' AND last_error='EAPI_UNAVAILABLE'",
      )
      .get().n,
    2,
  );
  fail = false;
  const later = new Date(now.getTime() + 180000);
  await flushOutbox(env, {
    send: (row) => sendEmail(row, env, { fetcher }),
    now: () => later,
  });
  assert.equal(
    db.sqlite
      .prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE status='sent'")
      .get().n,
    2,
  );
  assert.equal(
    calls[0].headers["Idempotency-Key"],
    calls[2].headers["Idempotency-Key"],
  );
  assert.equal(calls[0].body, calls[2].body);
  await flushOutbox(env, {
    send: (row) => sendEmail(row, env, { fetcher }),
    now: () => later,
  });
  assert.equal(calls.length, 4);
  await worker.fetch(request("/api/coupons/claim", contact), env, context);
  assert.equal(
    db.sqlite.prepare("SELECT COUNT(*) AS n FROM email_outbox").get().n,
    2,
  );
});

test("Resend cannot exceed 100 local attempts per day even with a higher configured limit", async () => {
  const db = database();
  const env = {
    ...environment(db),
    ...settings,
    EMAIL_ENABLED: "true",
    EMAIL_DAILY_LIMIT: "400",
  };
  const worker = createWorker({ flush: async () => {} });
  await worker.fetch(
    request("/api/coupons/claim", {
      name: job.name,
      email: job.email,
      coupon: job.coupon,
    }),
    env,
    context,
  );
  const now = new Date();
  db.sqlite
    .prepare("INSERT INTO mail_daily_limit(day,attempts) VALUES (?,99)")
    .run(now.toISOString().slice(0, 10));
  let sends = 0;
  await flushOutbox(env, {
    send: async () => {
      sends++;
    },
    now: () => now,
  });
  assert.equal(sends, 1);
  assert.equal(
    db.sqlite.prepare("SELECT attempts FROM mail_daily_limit").get().attempts,
    100,
  );
  assert.equal(
    db.sqlite
      .prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE status='pending'")
      .get().n,
    1,
  );
});
