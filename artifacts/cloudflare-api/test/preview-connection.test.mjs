import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  ACCOUNT,
  TARGET,
  ORIGIN,
  validateContext,
  previewConfig,
  cloudflareClient,
  validateExistingWorker,
  preparePreview,
  requireEmptyDatabase,
  verifyPreview,
} from "../scripts/preview-connection.mjs";

const ID = "12345678-1234-4123-8123-123456789abc";
const original = JSON.parse(
  await readFile(
    new URL("../../../wrangler.backend.jsonc", import.meta.url),
    "utf8",
  ),
);
const context = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: "Jrmyster/LSS-Spa-Design",
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/feat/cloudflare-backend",
  GITHUB_SHA: "a".repeat(40),
  CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
  CLOUDFLARE_API_TOKEN: "synthetic-token",
};

test("the connection is limited to the owner's branch and known account", () => {
  validateContext(context);
  for (const patch of [
    { GITHUB_ACTIONS: "false" },
    { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REPOSITORY: "someone/fork" },
    { GITHUB_REF: "refs/heads/main" },
    { CLOUDFLARE_ACCOUNT_ID: "wrong" },
    { CLOUDFLARE_API_TOKEN: "" },
  ])
    assert.throws(() => validateContext({ ...context, ...patch }));
});

test("generated configuration cannot target production, collect data, or execute a credentialed build", () => {
  const config = previewConfig(original, ID);
  assert.equal(config.account_id, ACCOUNT);
  assert.equal(config.d1_databases[0].database_id, ID);
  assert.equal(config.build, undefined);
  assert.equal(config.preview_urls, false);
  for (const patch of [
    { name: "lss-spa-design" },
    { routes: ["lssspawellness.com/*"] },
    { triggers: { crons: ["* * * * *"] } },
    { env: { production: {} } },
    { vars: { ...original.vars, PUBLIC_WRITES_ENABLED: "true" } },
    { vars: { ...original.vars, EMAIL_PASS: "not-allowed" } },
  ])
    assert.throws(() => previewConfig({ ...original, ...patch }, ID));
  assert.throws(() => previewConfig(original, "not-a-database-id"));
  assert.ok(original.build, "The source config was not mutated.");
});

test("API requests use a bearer header, reject redirects and redact provider errors", async () => {
  const api = cloudflareClient("synthetic-token", async (url, options) => {
    assert.ok(
      url.startsWith(
        `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/`,
      ),
    );
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer synthetic-token");
    return Response.json(
      {
        success: false,
        errors: [{ code: 10000, message: "synthetic-token private-value" }],
      },
      { status: 403 },
    );
  });
  await assert.rejects(api("/workers/subdomain"), (error) => {
    assert.match(error.message, /HTTP 403/);
    assert.ok(!/synthetic-token|private-value/.test(error.message));
    return true;
  });
  const absent = cloudflareClient("synthetic-token", async () =>
    Response.json(
      { success: false, errors: [{ code: 10007 }] },
      { status: 404 },
    ),
  );
  assert.equal(
    await absent("/workers/scripts/missing/settings", { missingWorker: true }),
    null,
  );
  await assert.rejects(absent("/d1/database"));
});

test("an existing active or unrelated Worker is never adopted", () => {
  const bindings = Object.entries(previewConfig(original, ID).vars).map(
    ([name, text]) => ({ type: "plain_text", name, text }),
  );
  validateExistingWorker(null);
  validateExistingWorker({ bindings });
  assert.throws(() => validateExistingWorker({ bindings: [] }), /unmanaged/);
  assert.throws(
    () =>
      validateExistingWorker({
        bindings: bindings.map((b) =>
          b.name === "PUBLIC_WRITES_ENABLED" ? { ...b, text: "true" } : b,
        ),
      }),
    /activated/,
  );
  assert.throws(
    () =>
      validateExistingWorker({
        bindings: [...bindings, { name: "EMAIL_PASS", type: "secret_text" }],
      }),
    /advanced/,
  );
});

test("database bootstrap reuses an exact match and creates only the dedicated missing database", async () => {
  for (const existing of [false, true]) {
    const created = [];
    const api = async (path, options = {}) => {
      if (path === "/workers/subdomain") return { subdomain: "jaredrobertw" };
      if (path.endsWith("/settings")) return null;
      if (path.startsWith("/d1/database?"))
        return [
          { name: `${TARGET}-unrelated`, uuid: "bad" },
          ...(existing ? [{ name: TARGET, uuid: ID }] : []),
        ];
      if (path === "/d1/database") {
        assert.equal(options.method, "POST");
        created.push(options.body);
        return { name: TARGET, uuid: ID };
      }
      assert.equal(path, `/d1/database/${ID}/query`);
      return [{ success: true, results: [] }];
    };
    assert.equal(await preparePreview(api), ID);
    assert.equal(created.length, existing ? 0 : 1);
    if (!existing)
      assert.deepEqual(created[0], {
        name: TARGET,
        primary_location_hint: "enam",
      });
  }
});

test("existing data and unknown schemas stop bootstrap without returning private records", async () => {
  for (const table of [
    "coupon_claims",
    "analytics_totals",
    "unknown_customer_table",
  ]) {
    const calls = [];
    const api = async (_path, { body }) => {
      calls.push(body.sql);
      return [
        {
          success: true,
          results: body.sql.includes("sqlite_master")
            ? [{ name: table }]
            : [{ count: 1 }],
        },
      ];
    };
    await assert.rejects(
      requireEmptyDatabase(api, ID),
      /unexpected table|contains data/,
    );
    assert.ok(calls.every((sql) => /^SELECT (name|COUNT\(\*\))/.test(sql)));
    assert.ok(calls.every((sql) => !/SELECT \*/.test(sql)));
  }
});

test("remote checks do not accept a healthy public endpoint that exposes private data", async () => {
  const fetcher = async (url) => {
    assert.ok(url.startsWith(ORIGIN));
    if (url.endsWith("/api/healthz")) return Response.json({ status: "ok" });
    if (url === `${ORIGIN}/`)
      return new Response('<meta name="robots" content="noindex, nofollow">');
    if (url.endsWith("/robots.txt"))
      return new Response("User-agent: *\nDisallow: /\n");
    return Response.json({});
  };
  await assert.rejects(verifyPreview(fetcher), /Private route is not blocked/);
});
