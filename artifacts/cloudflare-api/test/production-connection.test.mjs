import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  productionClient,
  productionConfig,
  validateApplication,
  desiredApplication,
  connectProduction,
  DB,
  HOST,
  ISSUER,
} from "../scripts/connect-production.mjs";
import { stagedWorker } from "../src/production-staged.mjs";
const base = JSON.parse(
  (
    await readFile(
      new URL("../../../wrangler.production.jsonc", import.meta.url),
      "utf8",
    )
  )
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,\s*([}\]])/g, "$1"),
);
const aud = "a".repeat(64),
  id = "11111111-1111-1111-1111-111111111111";
test("production credential client rejects other resources and writes before network", async () => {
  let requests = 0;
  const api = productionClient("token", async () => {
    requests++;
    throw Error("network");
  });
  for (const [path, options] of [
    ["/zones", {}],
    ["/workers/scripts/lss-spa-backend-preview/settings", {}],
    [
      `/d1/database/${DB}/query`,
      { method: "POST", body: { sql: "DELETE FROM coupon_claims" } },
    ],
    [
      "/access/apps",
      {
        method: "POST",
        body: { ...desiredApplication(id), domain: "other.example" },
      },
    ],
    [
      "/workers/scripts/lss-spa-production/secrets",
      {
        method: "PUT",
        body: { name: "OTHER", text: "secret", type: "secret_text" },
      },
    ],
  ])
    await assert.rejects(api(path, options));
  assert.equal(requests, 0);
});
test("staged configuration cannot enable sends, writes, schedules or routes", () => {
  const config = productionConfig(base, aud);
  assert.equal(
    config.main,
    "artifacts/cloudflare-api/src/production-staged.mjs",
  );
  assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.preview_urls, false);
  for (const altered of [
    { ...base, routes: ["example.com/*"] },
    { ...base, triggers: { crons: ["* * * * *"] } },
    { ...base, vars: { ...base.vars, EMAIL_ENABLED: "true" } },
    { ...base, d1_databases: [{ ...base.d1_databases[0], database_id: id }] },
  ])
    assert.throws(() => productionConfig(altered, aud));
});
test("Access application accepts only the two named people", () => {
  const desired = desiredApplication(id);
  const app = { ...desired, id, aud };
  validateApplication(app, desired.policies, id);
  assert.throws(() =>
    validateApplication(
      app,
      [{ ...desired.policies[0], include: [{ everyone: {} }] }],
      id,
    ),
  );
  assert.throws(() =>
    validateApplication(
      { ...app, domain: "lssspawellness.com" },
      desired.policies,
      id,
    ),
  );
  assert.throws(() =>
    validateApplication(app, [...desired.policies, { decision: "bypass" }], id),
  );
});
test("unauthenticated root and asset requests cannot reach site or database", async () => {
  let touched = 0;
  const worker = stagedWorker(async () => ({ authenticated: false }), {
    fetch: () => {
      touched++;
    },
  });
  for (const path of [
    "/",
    "/assets/app.js",
    "/api/coupons/claims",
    "/admin-stats",
  ]) {
    const r = await worker.fetch(new Request(`https://${HOST}${path}`), {}, {});
    assert.equal(r.status, 401);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
  }
  assert.equal(touched, 0);
});
test("authenticated staging preserves content status and adds private cache headers", async () => {
  const worker = stagedWorker(async () => ({ authenticated: true }), {
    fetch: async () =>
      new Response("site", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
  });
  const r = await worker.fetch(new Request(`https://${HOST}/`), {}, {});
  assert.equal(await r.text(), "site");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "text/html");
  assert.equal(r.headers.get("cache-control"), "no-store");
});
test("connection deploys only after Access verification and never writes database rows", async () => {
  const desired = desiredApplication(id),
    app = { ...desired, id, aud };
  let deployed = false,
    secret = false,
    verified = false;
  const events = [];
  const counts = {
    claims: 7,
    giveaway: 1,
    outbox: 0,
    imports: 2,
    visits: 182,
    booking_clicks: 2,
    mail_days: 0,
  };
  const api = async (path, options = {}) => {
    events.push([path, options.method || "GET"]);
    if (path.endsWith("/query")) return [{ success: true, results: [counts] }];
    if (path.endsWith("/settings"))
      return deployed
        ? {
            bindings: [
              { name: "DB", type: "d1", id: DB },
              ...Object.entries(productionConfig(base, aud).vars).map(
                ([name, text]) => ({ name, text, type: "plain_text" }),
              ),
              ...(secret
                ? [{ name: "RESEND_API_KEY", type: "secret_text" }]
                : []),
            ],
          }
        : null;
    if (path === "/access/organizations")
      return { auth_domain: new URL(ISSUER).hostname };
    if (path.startsWith("/access/apps?")) return [];
    if (path === "/access/identity_providers")
      return [{ id, type: "onetimepin" }];
    if (path.endsWith("/policies")) return desired.policies;
    if (path.startsWith("/access/apps")) return app;
    if (path.endsWith("/secrets")) {
      assert.equal(deployed, true);
      secret = true;
      return {};
    }
    throw Error("Unexpected operation");
  };
  const result = await connectProduction(api, {
    base,
    key: "re_testcredential123",
    deploy: async () => {
      assert.ok(events.some(([p]) => p.endsWith("/policies")));
      deployed = true;
    },
    verify: async () => {
      verified = true;
    },
  });
  assert.equal(verified, true);
  assert.equal(secret, true);
  assert.deepEqual(result.counts, counts);
  assert.equal(result.dnsChanged, false);
});
