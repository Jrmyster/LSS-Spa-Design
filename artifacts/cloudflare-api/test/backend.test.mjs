import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from "jose";
import { createWorker } from "../src/worker.mjs";
import { authenticate } from "../src/auth.mjs";
import { flushOutbox, composeEmail, emailFailure } from "../src/email.mjs";
import { buildLegacyImport } from "../src/import-legacy.mjs";
import {
  database,
  environment,
  request,
  context,
  issuer,
  audience,
} from "./helpers.mjs";

const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = {
  ...(await exportJWK(publicKey)),
  kid: "test-key",
  alg: "RS256",
  use: "sig",
};
const keySet = createLocalJWKSet({ keys: [jwk] });
const worker = createWorker({
  verify: (req, env) => authenticate(req, env, keySet),
  flush: async () => {},
});
const contact = {
  name: "Test Customer",
  email: "test@example.invalid",
  coupon: "REFER20",
};
const count = (db, table) =>
  db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const token = (overrides = {}) =>
  new SignJWT({ email: "owner@example.invalid", ...overrides })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setSubject("owner")
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);

test("email diagnostics reveal only fixed codes and require authenticated same-origin rate-limited POST", async () => {
  assert.deepEqual(
    emailFailure({
      code: "EAUTH",
      responseCode: 535,
      command: "AUTH PLAIN",
      message: "private-password private-address",
      response: "private-provider-body",
      stack: "private-stack",
    }),
    { code: "EAUTH", responseCode: 535, stage: "AUTH PLAIN" },
  );
  assert.deepEqual(
    emailFailure({
      code: "private-value",
      originalCode: "private-value",
      message: "private-value",
      command: "private-value",
      responseCode: "private-value",
    }),
    { code: "DELIVERY_FAILED" },
  );
  assert.deepEqual(
    emailFailure({
      code: "ESOCKET",
      command: "CONN",
      originalCode: "ECONNRESET",
      message:
        "proxy request failed, cannot connect to the specified address private-address",
    }),
    {
      code: "ESOCKET",
      originalCode: "ECONNRESET",
      reason: "NETWORK_DESTINATION_DENIED",
      stage: "CONN",
    },
  );
  assert.deepEqual(
    emailFailure({
      code: "ESOCKET",
      message: "TLS Handshake Failed. private-data",
    }),
    { code: "ESOCKET", reason: "TLS_HANDSHAKE_FAILED" },
  );
  assert.deepEqual(
    emailFailure({
      code: "ESOCKET",
      message: "options.foo is not implemented private-data",
    }),
    { code: "ESOCKET", reason: "RUNTIME_UNSUPPORTED" },
  );
  const env = environment(database());
  env.PUBLIC_WRITES_ENABLED = "false";
  let checks = 0;
  const diagnostic = createWorker({
    verify: (req, env) => authenticate(req, env, keySet),
    verifyEmail: async () => {
      checks++;
      return { ok: true, emailSent: false };
    },
  });
  const path = "/api/admin/email-verify";
  assert.equal(
    (await diagnostic.fetch(request(path, {}), env, context)).status,
    401,
  );
  const headers = { "cf-access-jwt-assertion": await token() };
  assert.equal(
    (
      await diagnostic.fetch(
        request(path, {}, { ...headers, origin: "https://other.example" }),
        env,
        context,
      )
    ).status,
    403,
  );
  assert.equal(checks, 0);
  assert.deepEqual(
    await (
      await diagnostic.fetch(request(path, {}, headers), env, context)
    ).json(),
    { ok: true, emailSent: false },
  );
  assert.equal(checks, 1);
  // The one-time migration send control is removed after the verified test.
  const previewOrigin =
    "https://lss-spa-backend-preview.jaredrobertw.workers.dev";
  assert.equal(
    (
      await diagnostic.fetch(
        new Request(`${previewOrigin}/api/admin/email-test`, {
          method: "POST",
          headers: {
            ...headers,
            origin: previewOrigin,
            "cf-connecting-ip": "192.0.2.7",
          },
        }),
        env,
        context,
      )
    ).status,
    404,
  );
  assert.equal(checks, 1);
  env.CLAIM_LIMITER.limit = async () => ({ success: false });
  assert.equal(
    (await diagnostic.fetch(request(path, {}, headers), env, context)).status,
    429,
  );
  assert.equal(checks, 1);
  assert.equal(count(env.DB, "email_outbox"), 0);
});

test("admin endpoints and admin page reject unauthenticated and forged identity headers", async () => {
  const db = database();
  const env = environment(db);
  await worker.fetch(request("/api/coupons/claim", contact), env, context);
  for (const path of [
    "/api/admin/claims",
    "/api/admin/stats",
    "/api/admin/email-status",
    "/api/coupons/claims",
    "/api/giveaway/entries",
    "/api/analytics/stats",
    "/admin-stats",
  ]) {
    const response = await worker.fetch(
      request(path, undefined, {
        "cf-access-authenticated-user-email": "owner@example.invalid",
      }),
      env,
      context,
    );
    assert.equal(response.status, 401, path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok(!(await response.text()).includes(contact.email));
  }
});

test("JWT requires correct signature, issuer, audience, expiry and a human identity", async () => {
  const env = environment(database());
  const valid = await token();
  assert.equal(
    (
      await authenticate(
        request("/api/admin/session", undefined, {
          "cf-access-jwt-assertion": valid,
        }),
        env,
        keySet,
      )
    ).authenticated,
    true,
  );
  const variants = [
    valid.slice(0, -8) + "XXXXXXXX",
    await new SignJWT({ email: "owner@example.invalid" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setSubject("owner")
      .setIssuer(issuer)
      .setAudience("wrong")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey),
    await new SignJWT({ email: "owner@example.invalid" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setSubject("owner")
      .setIssuer("https://other.cloudflareaccess.com")
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey),
    await new SignJWT({ email: "owner@example.invalid" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setSubject("owner")
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(1)
      .sign(privateKey),
    await token({ email: null }),
  ];
  for (const value of variants)
    assert.equal(
      (
        await authenticate(
          request("/api/admin/session", undefined, {
            "cf-access-jwt-assertion": value,
          }),
          env,
          keySet,
        )
      ).authenticated,
      false,
    );
});

test("missing admin configuration and disabled submissions fail closed", async () => {
  const db = database();
  const env = environment(db);
  env.PUBLIC_WRITES_ENABLED = "false";
  assert.equal(
    (await worker.fetch(request("/api/coupons/claim", contact), env, context))
      .status,
    503,
  );
  env.PUBLIC_WRITES_ENABLED = "true";
  delete env.ACCESS_AUD;
  assert.equal(
    (await worker.fetch(request("/api/coupons/claim", contact), env, context))
      .status,
    503,
  );
  assert.equal(
    (await worker.fetch(request("/api/admin/claims"), env, context)).status,
    503,
  );
  assert.equal(count(db, "coupon_claims"), 0);
});

test("same-origin validation and rate limits block unwanted writes", async () => {
  const db = database();
  const env = environment(db);
  assert.equal(
    (
      await worker.fetch(
        request("/api/coupons/claim", contact, {
          origin: "https://other.example",
        }),
        env,
        context,
      )
    ).status,
    403,
  );
  env.CLAIM_LIMITER = {
    async limit() {
      return { success: false };
    },
  };
  const limited = await worker.fetch(
    request("/api/coupons/claim", contact),
    env,
    context,
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  delete env.CLAIM_LIMITER;
  assert.equal(
    (await worker.fetch(request("/api/coupons/claim", contact), env, context))
      .status,
    503,
  );
  assert.equal(count(db, "coupon_claims"), 0);
});

test("invalid, oversized and inactive coupon submissions are rejected", async () => {
  const db = database();
  const env = environment(db);
  for (const body of [
    { ...contact, name: "a" },
    { ...contact, email: "bad" },
    { ...contact, coupon: "SPRING20" },
    { ...contact, name: "test\r\nbcc:bad" },
    { ...contact, website: "bot" },
  ]) {
    assert.equal(
      (await worker.fetch(request("/api/coupons/claim", body), env, context))
        .status,
      400,
    );
  }
  assert.equal(
    (
      await worker.fetch(
        request("/api/coupons/claim", { ...contact, name: "x".repeat(5000) }),
        env,
        context,
      )
    ).status,
    413,
  );
  assert.equal(count(db, "coupon_claims"), 0);
});

test("concurrent duplicate claims create one record and exactly two queued messages", async () => {
  const db = database();
  const env = {
    ...environment(db),
    EMAIL_ENABLED: "true",
    EMAIL_USER: "sender@example.invalid",
    EMAIL_PASS: "test-only",
  };
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      worker
        .fetch(
          request("/api/coupons/claim", {
            ...contact,
            email: i % 2 ? " TEST@example.invalid " : contact.email,
          }),
          env,
          context,
        )
        .then((r) => r.json()),
    ),
  );
  assert.equal(results.filter((r) => !r.alreadyClaimed).length, 1);
  assert.equal(count(db, "coupon_claims"), 1);
  assert.equal(count(db, "email_outbox"), 2);
  assert.equal(
    db.sqlite.prepare("SELECT email FROM coupon_claims").get().email,
    contact.email,
  );
});

test("claim and email jobs roll back together on database failure", async () => {
  const db = database();
  const env = {
    ...environment(db),
    EMAIL_ENABLED: "true",
    EMAIL_USER: "sender@example.invalid",
    EMAIL_PASS: "test-only",
  };
  db.sqlite.exec("DROP TABLE email_outbox");
  assert.equal(
    (await worker.fetch(request("/api/coupons/claim", contact), env, context))
      .status,
    503,
  );
  assert.equal(count(db, "coupon_claims"), 0);
});

test("email credentials must be present before enabled delivery accepts a new claim", async () => {
  const db = database();
  const env = { ...environment(db), EMAIL_ENABLED: "true" };
  assert.equal(
    (await worker.fetch(request("/api/coupons/claim", contact), env, context))
      .status,
    503,
  );
  assert.equal(count(db, "coupon_claims"), 0);
});

test("visit and booking counters increment atomically", async () => {
  const db = database();
  const env = environment(db);
  await Promise.all(
    Array.from({ length: 30 }, () =>
      worker.fetch(request("/api/analytics/visit", {}), env, context),
    ),
  );
  await Promise.all(
    Array.from({ length: 3 }, () =>
      worker.fetch(request("/api/analytics/booking-click", {}), env, context),
    ),
  );
  const response = await worker.fetch(
    request("/api/admin/stats", undefined, {
      "cf-access-jwt-assertion": await token(),
    }),
    env,
    context,
  );
  assert.deepEqual(await response.json(), {
    visits: 30,
    bookingClicks: 3,
    conversionRate: "10.0",
  });
});

test("authenticated pagination has complete counts and stable newest-first order", async () => {
  const db = database();
  const env = environment(db);
  for (let i = 0; i < 3; i++)
    await worker.fetch(
      request("/api/coupons/claim", {
        ...contact,
        email: `person${i}@example.invalid`,
      }),
      env,
      context,
    );
  const header = { "cf-access-jwt-assertion": await token() };
  const page = await (
    await worker.fetch(
      request("/api/admin/claims?limit=2", undefined, header),
      env,
      context,
    )
  ).json();
  assert.equal(page.count, 3);
  assert.equal(page.claims.length, 2);
  assert.equal(page.nextOffset, 2);
  assert.equal(page.couponCounts.REFER20, 3);
  const next = await (
    await worker.fetch(
      request("/api/admin/claims?limit=2&offset=2", undefined, header),
      env,
      context,
    )
  ).json();
  assert.equal(next.claims.length, 1);
  assert.equal(next.nextOffset, null);
  assert.equal(
    (
      await worker.fetch(
        request("/api/admin/claims?limit=10000", undefined, header),
        env,
        context,
      )
    ).status,
    400,
  );
});

test("inactive giveaways are not reopened; enabled giveaway duplicates are prevented", async () => {
  const db = database();
  const env = environment(db);
  assert.equal(
    (await worker.fetch(request("/api/giveaway/enter", contact), env, context))
      .status,
    410,
  );
  env.GIVEAWAY_ENABLED = "true";
  assert.equal(
    (await worker.fetch(request("/api/giveaway/enter", contact), env, context))
      .status,
    200,
  );
  assert.equal(
    (await worker.fetch(request("/api/giveaway/enter", contact), env, context))
      .status,
    409,
  );
});

test("email outbox retries failures, respects daily cap, and does not resend successes", async () => {
  const db = database();
  const env = {
    ...environment(db),
    EMAIL_ENABLED: "true",
    EMAIL_USER: "sender@example.invalid",
    EMAIL_PASS: "test-only",
    EMAIL_DAILY_LIMIT: "1",
  };
  await worker.fetch(request("/api/coupons/claim", contact), env, context);
  const sent = [];
  const date = new Date();
  const send = async (job) => sent.push(job.id);
  await flushOutbox(env, { send, now: () => date });
  await flushOutbox(env, { send, now: () => date });
  assert.equal(sent.length, 1);
  const tomorrow = new Date(date.getTime() + 86400000);
  await flushOutbox(env, { send, now: () => tomorrow });
  assert.equal(sent.length, 2);
  assert.equal(new Set(sent).size, 2);
  await flushOutbox(env, { send, now: () => tomorrow });
  assert.equal(sent.length, 2);
  await worker.fetch(
    request("/api/coupons/claim", {
      ...contact,
      email: "second@example.invalid",
    }),
    env,
    context,
  );
  env.EMAIL_DAILY_LIMIT = "100";
  await flushOutbox(env, {
    send: async () => {
      throw new Error("SMTP fake failure");
    },
    now: () => tomorrow,
  });
  const retry = db.sqlite
    .prepare(
      "SELECT status,last_error FROM email_outbox WHERE status='pending'",
    )
    .get();
  assert.equal(retry.last_error, "delivery_failed");
  await flushOutbox(env, {
    send,
    now: () => new Date(tomorrow.getTime() + 3 * 60000),
  });
  assert.equal(sent.length, 4);
});

test("email text never promises a new discount and escapes customer markup", () => {
  const mail = composeEmail(
    {
      id: "id",
      kind: "welcome",
      name: "<img src=x>",
      email: "test@example.invalid",
      coupon: "REFER20",
    },
    { EMAIL_USER: "sender@example.invalid" },
  );
  assert.ok(mail.html.includes("&lt;img"));
  assert.ok(!mail.html.includes("<img"));
  assert.ok(!mail.text.includes("20%"));
  assert.ok(!mail.text.includes("April"));
  assert.deepEqual(mail.to, { address: "test@example.invalid" });
});

test("simultaneous outbox processors do not send the same job twice", async () => {
  const db = database();
  const env = {
    ...environment(db),
    EMAIL_ENABLED: "true",
    EMAIL_USER: "sender@example.invalid",
    EMAIL_PASS: "test-only",
  };
  await worker.fetch(request("/api/coupons/claim", contact), env, context);
  const sent = [];
  const send = async (job) => {
    sent.push(job.id);
    await Promise.resolve();
  };
  await Promise.all([flushOutbox(env, { send }), flushOutbox(env, { send })]);
  assert.equal(sent.length, 2);
  assert.equal(new Set(sent).size, 2);
});

test("expired leases recover and repeated failures stop after five attempts", async () => {
  const db = database();
  const env = {
    ...environment(db),
    EMAIL_ENABLED: "true",
    EMAIL_USER: "sender@example.invalid",
    EMAIL_PASS: "test-only",
  };
  await worker.fetch(request("/api/coupons/claim", contact), env, context);
  const current = new Date();
  db.sqlite
    .prepare(
      "UPDATE email_outbox SET status='sending', attempts=4, locked_until=?, lock_token='abandoned'",
    )
    .run(new Date(current.getTime() - 1000).toISOString());
  let calls = 0;
  await flushOutbox(env, {
    now: () => current,
    send: async () => {
      calls++;
      throw new Error("synthetic failure");
    },
  });
  assert.equal(calls, 2);
  assert.equal(
    db.sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM email_outbox WHERE status='dead' AND attempts=5",
      )
      .get().count,
    2,
  );
  await flushOutbox(env, {
    now: () => new Date(current.getTime() + 86400000),
    send: async () => {
      calls++;
    },
  });
  assert.equal(calls, 2);
});

test("the authenticated admin page serves HTML with private caching", async () => {
  const response = await worker.fetch(
    request("/admin-stats", undefined, {
      "cf-access-jwt-assertion": await token(),
    }),
    environment(database()),
    context,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.ok((await response.text()).includes("html"));
});

test("legacy imports preserve records and totals, are resumable, and never send historical email", () => {
  const db = database();
  const legacy = {
    claims: [
      {
        id: "old1",
        name: "O'Brien'); DROP TABLE coupon_claims;--",
        email: "OLD@example.invalid",
        coupon: "SPRING20",
        claimedAt: "2026-04-01T00:00:00Z",
      },
      {
        id: "old2",
        name: "Duplicate",
        email: "old@example.invalid",
        coupon: "SPRING20",
        claimedAt: "2026-04-02T00:00:00Z",
      },
    ],
    giveaway: [
      {
        id: "entry",
        name: "Old Customer",
        email: "old@example.invalid",
        enteredAt: "2026-03-01T00:00:00Z",
      },
    ],
    analytics: { visits: 101, bookingClicks: 12 },
    sourceId: "cutover-1",
  };
  const result = buildLegacyImport(legacy);
  db.sqlite.exec(result.sql);
  db.sqlite.exec(result.sql);
  assert.equal(count(db, "coupon_claims"), 1);
  assert.equal(count(db, "giveaway_entries"), 1);
  assert.equal(count(db, "email_outbox"), 0);
  assert.equal(
    db.sqlite.prepare("SELECT name FROM coupon_claims").get().name,
    legacy.claims[0].name,
  );
  assert.equal(
    db.sqlite.prepare("SELECT visits FROM analytics_totals").get().visits,
    101,
  );
  assert.equal(result.counts.duplicateClaims, 1);
  assert.throws(() =>
    buildLegacyImport({
      ...legacy,
      analytics: { visits: -1, bookingClicks: 0 },
    }),
  );
});
