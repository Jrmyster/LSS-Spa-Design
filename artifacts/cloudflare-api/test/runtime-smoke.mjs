import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createTestHarness, unstable_splitSqlQuery } from "wrangler";
import { buildLegacyImport } from "../src/import-legacy.mjs";

// Wrangler's actual workerd runtime, local D1 and rate-limit bindings. This
// harness creates isolated storage and never deploys or sends real email.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const server = createTestHarness({
  root,
  workers: [
    {
      configPath: "./wrangler.backend.jsonc",
      vars: {
        PUBLIC_WRITES_ENABLED: "true",
        EMAIL_ENABLED: "false",
        ACCESS_TEAM_DOMAIN: "https://lss-test.cloudflareaccess.com",
        ACCESS_AUD: "a".repeat(64),
      },
      secrets: { EMAIL_USER: "", EMAIL_PASS: "" },
    },
    {
      config: {
        name: "resend-runtime-test",
        main: "./artifacts/cloudflare-api/test/resend-runtime-worker.mjs",
        compatibility_date: "2026-11-27",
        compatibility_flags: ["nodejs_compat"],
      },
    },
  ],
});

try {
  await server.listen();
  const worker = server.getWorker();
  const emailRuntime = await server.getWorker("resend-runtime-test").fetch("/");
  assert.deepEqual(await emailRuntime.json(), {
    rejectedOldMode: true,
    requestMode: "manual",
    accepted: true,
    rejectedRedirects: [301, 302, 303, 307, 308],
    requests: 6,
  });
  await worker.applyD1Migrations("DB");
  const { DB } = await worker.getEnv();
  const fetch = (path, body) =>
    server.fetch(
      `https://spa.example${path}`,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: {
              origin: "https://spa.example",
              "content-type": "application/json",
              "cf-connecting-ip": "192.0.2.25",
            },
            body: JSON.stringify(body),
          },
    );

  const home = await fetch("/");
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.ok(!html.includes("googletagmanager.com/gtag"));
  assert.ok(html.includes("noindex, nofollow"));
  assert.equal(home.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.ok(!html.includes('src="/LSS-Spa-Design/'));
  assert.deepEqual(await (await fetch("/api/healthz")).json(), {
    status: "ok",
  });

  for (const path of [
    "/admin-stats",
    "/api/admin/claims",
    "/api/coupons/claims",
    "/api/analytics/stats",
    "/api/giveaway/entries",
  ]) {
    assert.equal((await fetch(path)).status, 401, path);
  }

  const body = {
    name: "Synthetic Test",
    email: "synthetic@example.invalid",
    coupon: "REFER20",
  };
  const claims = await Promise.all(
    Array.from({ length: 3 }, () => fetch("/api/coupons/claim", body)),
  );
  const results = await Promise.all(
    claims.map(async (response) => {
      assert.equal(response.status, 200);
      return response.json();
    }),
  );
  assert.equal(results.filter((row) => !row.alreadyClaimed).length, 1);
  assert.equal(
    (await DB.prepare("SELECT COUNT(*) AS count FROM coupon_claims").first())
      .count,
    1,
  );
  assert.equal(
    (await DB.prepare("SELECT COUNT(*) AS count FROM email_outbox").first())
      .count,
    0,
  );

  const visits = await Promise.all(
    Array.from({ length: 10 }, () => fetch("/api/analytics/visit", {})),
  );
  assert.ok(visits.every((response) => response.status === 200));
  assert.equal(
    (await DB.prepare("SELECT visits FROM analytics_totals").first()).visits,
    10,
  );
  await fetch("/api/coupons/claim", body);
  await fetch("/api/coupons/claim", body);
  assert.equal((await fetch("/api/coupons/claim", body)).status, 429);

  // Exercise the generated import SQL against D1 itself, not just SQLite.
  const imported = buildLegacyImport({
    claims: [
      {
        id: "old-synthetic",
        name: "O'Brien; test",
        email: "old@example.invalid",
        coupon: "SPRING20",
        claimedAt: "2026-04-01T00:00:00Z",
      },
    ],
    giveaway: [],
    analytics: { visits: 40, bookingClicks: 4 },
    sourceId: "runtime-smoke",
  });
  const statements = unstable_splitSqlQuery(imported.sql);
  await DB.batch(statements.map((sql) => DB.prepare(sql)));
  await DB.batch(statements.map((sql) => DB.prepare(sql)));
  assert.equal(
    (await DB.prepare("SELECT COUNT(*) AS count FROM coupon_claims").first())
      .count,
    2,
  );
  assert.equal(
    (await DB.prepare("SELECT visits FROM analytics_totals").first()).visits,
    40,
  );
  assert.equal(
    (await DB.prepare("SELECT COUNT(*) AS count FROM email_outbox").first())
      .count,
    0,
  );
  console.log(
    "Cloudflare runtime checks passed: assets, no-index/no-GA preview, private APIs, D1 migrations, concurrent claims, counters, rate limits and resumable imports. No real emails sent.",
  );
} finally {
  await server.close();
}
