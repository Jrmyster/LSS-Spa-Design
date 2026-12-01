import test from "node:test";
import assert from "node:assert/strict";
import { retryPreviewEmail, TEST_HOST } from "../src/preview-email-test.mjs";
import { createWorker } from "../src/worker.mjs";
import { database, environment, context } from "./helpers.mjs";

const now = () => new Date("2026-12-01T19:00:00.000Z");
function fixture() {
  const db = database();
  db.sqlite
    .exec(`INSERT INTO coupon_claims VALUES ('test-claim', 'Migration Test - no customer action', 'jaredrobertw@gmail.com', 'REFER20', '2026-12-01T17:12:00.000Z');
    INSERT INTO email_outbox (id, claim_id, kind, status, attempts, next_attempt_at, created_at, last_error)
    VALUES ('test-welcome', 'test-claim', 'welcome', 'pending', 1, '2026-12-01T17:15:00.000Z', '2026-12-01T17:12:00.000Z', 'delivery_failed'),
    ('test-lead', 'test-claim', 'lead', 'pending', 1, '2026-12-01T17:15:00.000Z', '2026-12-01T17:12:00.000Z', 'delivery_failed');
    INSERT INTO mail_daily_limit VALUES ('2026-12-01', 2);`);
  const env = {
    ...environment(db),
    PUBLIC_WRITES_ENABLED: "false",
    EMAIL_ENABLED: "false",
    EMAIL_DAILY_LIMIT: "2",
    LSS_DEPLOYMENT_TARGET: "lss-backend-preview-bootstrap-v1",
    EMAIL_PROVIDER: "resend",
    EMAIL_FROM: "hello@updates.lssspawellness.com",
    RESEND_API_KEY: "re_synthetic_fixture_only",
  };
  const sent = [];
  return {
    db,
    env,
    sent,
    send: async (job) => {
      sent.push(job);
    },
  };
}

test("bounded retry sends only the two existing test jobs and keeps switches disabled", async () => {
  const f = fixture();
  const before = f.db.sqlite.prepare("SELECT * FROM coupon_claims").all();
  const result = await retryPreviewEmail(f.env, { send: f.send, now });
  assert.equal(result.ok, true);
  assert.equal(result.accepted, 2);
  assert.equal(result.inboxReceiptVerified, false);
  assert.deepEqual(f.sent.map((j) => j.kind).sort(), ["lead", "welcome"]);
  assert.ok(f.sent.every((j) => j.email === "jaredrobertw@gmail.com"));
  assert.deepEqual(
    f.db.sqlite.prepare("SELECT * FROM coupon_claims").all(),
    before,
  );
  assert.equal(
    f.db.sqlite.prepare("SELECT attempts FROM mail_daily_limit").get().attempts,
    4,
  );
  assert.equal(f.env.EMAIL_ENABLED, "false");
  assert.equal(f.env.PUBLIC_WRITES_ENABLED, "false");
  assert.equal(f.env.EMAIL_DAILY_LIMIT, "2");
  assert.equal(
    (await retryPreviewEmail(f.env, { send: f.send, now })).ok,
    false,
  );
  assert.equal(f.sent.length, 2);
});

test("a failed Resend attempt is preserved and cannot be automatically retried", async () => {
  const f = fixture();
  let calls = 0;
  const send = async () => {
    calls++;
    throw Object.assign(new Error("private provider body"), {
      code: "EPERMISSION",
    });
  };
  const result = await retryPreviewEmail(f.env, { send, now });
  assert.equal(calls, 2);
  assert.equal(result.ok, false);
  assert.deepEqual(result.failures, ["EPERMISSION"]);
  assert.ok(!JSON.stringify(result).includes("private provider body"));
  assert.ok(
    f.db.sqlite
      .prepare("SELECT attempts, status FROM email_outbox")
      .all()
      .every((j) => j.attempts === 2 && j.status === "pending"),
  );
  await retryPreviewEmail(f.env, { send, now });
  assert.equal(calls, 2);
});

test("changed recipients, data, budget, state, configuration or date blocks test sends", async () => {
  const changes = [
    (f) =>
      f.db.sqlite.exec(
        "UPDATE coupon_claims SET email = 'other@example.invalid'",
      ),
    (f) => f.db.sqlite.exec("UPDATE coupon_claims SET name = 'Real Customer'"),
    (f) => f.db.sqlite.exec("UPDATE email_outbox SET attempts = 2"),
    (f) => f.db.sqlite.exec("UPDATE email_outbox SET last_error = 'EAUTH'"),
    (f) => f.db.sqlite.exec("UPDATE email_outbox SET status = 'sent'"),
    (f) => f.db.sqlite.exec("UPDATE mail_daily_limit SET attempts = 0"),
    (f) =>
      f.db.sqlite.exec(
        "INSERT INTO legacy_imports VALUES ('old', '2026-12-01')",
      ),
    (f) => {
      f.env.PUBLIC_WRITES_ENABLED = "true";
    },
    (f) => {
      f.env.EMAIL_ENABLED = "true";
    },
    (f) => {
      f.env.LSS_DEPLOYMENT_TARGET = "production";
    },
    (f) => {
      f.env.EMAIL_PROVIDER = "gmail";
    },
    (f) => {
      f.env.EMAIL_FROM = "other@updates.lssspawellness.com";
    },
  ];
  for (const change of changes) {
    const f = fixture();
    change(f);
    assert.equal(
      (await retryPreviewEmail(f.env, { send: f.send, now })).ok,
      false,
    );
    assert.equal(f.sent.length, 0);
  }
  const f = fixture();
  assert.equal(
    (
      await retryPreviewEmail(f.env, {
        send: f.send,
        now: () => new Date("2026-12-02T00:00:00Z"),
      })
    ).ok,
    false,
  );
  assert.equal(f.sent.length, 0);
});

test("simultaneous requests and repeated clicks cannot exceed two additional sends", async () => {
  const f = fixture();
  await Promise.all(
    Array.from({ length: 4 }, () =>
      retryPreviewEmail(f.env, { send: f.send, now }),
    ),
  );
  assert.equal(f.sent.length, 2);
  assert.equal(new Set(f.sent.map((j) => j.id)).size, 2);
  assert.equal(
    f.db.sqlite.prepare("SELECT attempts FROM mail_daily_limit").get().attempts,
    4,
  );
});

test("test route requires private host, authenticated session, same origin and rate limit", async () => {
  const f = fixture();
  let called = 0;
  let authenticated = false;
  const worker = createWorker({
    verify: async () => ({ configured: true, authenticated }),
    retryEmail: async () => {
      called++;
      return { ok: true };
    },
  });
  const req = (host = TEST_HOST, origin = `https://${host}`) =>
    new Request(`https://${host}/api/admin/email-test`, {
      method: "POST",
      headers: { origin, "cf-connecting-ip": "192.0.2.7" },
    });
  assert.equal((await worker.fetch(req(), f.env, context)).status, 401);
  authenticated = true;
  assert.equal(
    (await worker.fetch(req("lssspawellness.com"), f.env, context)).status,
    404,
  );
  assert.equal(
    (
      await worker.fetch(
        req(TEST_HOST, "https://other.example"),
        f.env,
        context,
      )
    ).status,
    403,
  );
  f.env.CLAIM_LIMITER.limit = async () => ({ success: false });
  assert.equal((await worker.fetch(req(), f.env, context)).status, 429);
  assert.equal(called, 0);
  f.env.CLAIM_LIMITER.limit = async () => ({ success: true });
  assert.equal((await worker.fetch(req(), f.env, context)).status, 200);
  assert.equal(called, 1);
});
