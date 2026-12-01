import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";

// Exercise the actual production configuration using isolated local storage.
// Fetching HTML here does not execute its Google tag or send real email.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const server = createTestHarness({
  root,
  workers: [
    {
      configPath: "./wrangler.production.jsonc",
      secrets: { EMAIL_USER: "", EMAIL_PASS: "" },
    },
  ],
});

try {
  await server.listen();
  const worker = server.getWorker();
  await worker.applyD1Migrations("DB");
  const { DB } = await worker.getEnv();
  const get = (path) => server.fetch(`https://spa.example${path}`);
  const post = (path, body) =>
    server.fetch(`https://spa.example${path}`, {
      method: "POST",
      headers: {
        origin: "https://spa.example",
        "content-type": "application/json",
        "cf-connecting-ip": "192.0.2.25",
      },
      body: JSON.stringify(body),
    });

  const home = await get("/");
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.equal(
    (
      html.match(
        /<script\b[^>]*src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-TXTHJNS8ZD"[^>]*>/g,
      ) || []
    ).length,
    1,
  );
  assert.equal(
    (html.match(/gtag\(['"]config['"],\s*['"]G-TXTHJNS8ZD['"]\)/g) || [])
      .length,
    1,
  );
  assert.ok(!/noindex/i.test(html));
  assert.ok(!/noindex/i.test(home.headers.get("x-robots-tag") || ""));
  assert.ok(!html.includes("/LSS-Spa-Design/"));
  assert.ok(
    html.includes('rel="canonical" href="https://lssspawellness.com/"'),
  );

  // Asset requests must resolve to the real bundle, not the SPA's HTML fallback.
  const module = html.match(/<script\b[^>]*type="module"[^>]*src="([^"]+)"/);
  const stylesheet = html.match(
    /<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/,
  );
  for (const [match, mime] of [
    [module, /javascript/],
    [stylesheet, /text\/css/],
  ]) {
    assert.ok(
      match,
      "The compiled page must reference its script and stylesheet.",
    );
    assert.ok(match[1].startsWith("/assets/"), match[1]);
    const asset = await get(match[1]);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type") || "", mime);
  }
  const menu = await get("/menu");
  assert.equal(menu.status, 200);
  assert.ok(!/noindex/i.test(menu.headers.get("x-robots-tag") || ""));
  const robots = await (await get("/robots.txt")).text();
  assert.match(robots, /Allow:\s*\//);
  assert.ok(!/^Disallow:\s*\/\s*$/m.test(robots));
  assert.match(robots, /Sitemap: https:\/\/lssspawellness\.com\/sitemap\.xml/);
  assert.deepEqual(await (await get("/api/healthz")).json(), { status: "ok" });

  for (const path of [
    "/admin-stats",
    "/api/admin/claims",
    "/api/coupons/claims",
    "/api/analytics/stats",
    "/api/giveaway/entries",
  ]) {
    const response = await get(path);
    assert.ok([401, 503].includes(response.status), path);
    assert.match(response.headers.get("x-robots-tag") || "", /noindex/);
  }
  // A prepared production config must not collect records before activation.
  assert.equal(
    (
      await post("/api/coupons/claim", {
        name: "Synthetic Test",
        email: "synthetic@example.invalid",
        coupon: "REFER20",
      })
    ).status,
    503,
  );
  assert.equal((await post("/api/analytics/visit", {})).status, 503);
  for (const table of ["coupon_claims", "giveaway_entries", "email_outbox"]) {
    assert.equal(
      (await DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first())
        .count,
      0,
    );
  }
  assert.equal(
    (await DB.prepare("SELECT visits FROM analytics_totals").first()).visits,
    0,
  );
  console.log(
    "Production runtime checks passed: root-path assets, one Google tag, crawlable public pages, protected private endpoints and disabled collection/email. No remote deployment or real email.",
  );
} finally {
  await server.close();
}
