import assert from "node:assert/strict";
import { readFile, writeFile, rm, appendFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT, validateContext } from "./preview-connection.mjs";
import {
  desiredApplication as previewApplication,
  ADMINS,
} from "./preview-setup.mjs";
import { COUNTS_SQL } from "./migration-readiness.mjs";
export const TARGET = "lss-spa-production";
export const DB = "005ee16e-141d-462d-b7ff-20180c5c8ba4";
export const HOST = `${TARGET}.jaredrobertw.workers.dev`;
export const ISSUER = "https://crimson-recipe-a845.cloudflareaccess.com";
const NAME = "LSS Spa production staging";
const MARKER = "lss-production-staged-v1";
const SETTINGS = `/workers/scripts/${TARGET}/settings`;
const APPS = "/access/apps?per_page=100&page=1";
const SQL =
  COUNTS_SQL + ", (SELECT COUNT(*) FROM mail_daily_limit) AS mail_days";
export function desiredApplication(id) {
  return { ...previewApplication(id), name: NAME, domain: HOST };
}
export function productionClient(token, fetcher = fetch) {
  assert.ok(token?.trim());
  return async (path, { method = "GET", body } = {}) => {
    let allowed =
      method === "GET" &&
      body === undefined &&
      ([
        SETTINGS,
        APPS,
        "/access/identity_providers",
        "/access/organizations",
      ].includes(path) ||
        /^\/access\/apps\/[a-f0-9-]{36}(?:\/policies)?$/.test(path));
    if (method === "POST" && path === "/access/apps") {
      assert.deepEqual(body, desiredApplication(body?.allowed_idps?.[0]));
      allowed = true;
    }
    if (method === "POST" && path === `/d1/database/${DB}/query`) {
      assert.deepEqual(body, { sql: SQL });
      allowed = true;
    }
    if (method === "PUT" && path === `/workers/scripts/${TARGET}/secrets`) {
      assert.deepEqual(Object.keys(body).sort(), ["name", "text", "type"]);
      assert.equal(body.name, "RESEND_API_KEY");
      assert.equal(body.type, "secret_text");
      assert.match(body.text, /^re_[A-Za-z0-9_-]{10,500}$/);
      allowed = true;
    }
    assert.ok(allowed, "Out-of-scope production operation");
    const response = await fetcher(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${path}`,
      {
        method,
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token.trim()}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      },
    );
    const data = await response.json().catch(() => null);
    if (
      path === SETTINGS &&
      response.status === 404 &&
      data?.errors?.some((e) => Number(e.code) === 10007)
    )
      return null;
    assert.ok(
      response.ok && data?.success === true,
      `Cloudflare request failed (${response.status})`,
    );
    return data.result;
  };
}
export function validateApplication(app, policies, provider) {
  assert.equal(app.name, NAME);
  assert.equal(app.type, "self_hosted");
  assert.equal(app.domain, HOST);
  assert.match(app.id, /^[a-f0-9-]{36}$/);
  assert.match(app.aud, /^[a-f0-9]{64}$/);
  assert.deepEqual(app.allowed_idps, [provider]);
  assert.equal(app.session_duration, "12h");
  assert.notEqual(app.allow_authenticate_via_warp, true);
  assert.equal(policies.length, 1);
  const policy = policies[0];
  assert.equal(policy.decision, "allow");
  assert.equal(policy.exclude?.length || 0, 0);
  assert.equal(policy.require?.length || 0, 0);
  assert.deepEqual(
    policy.include
      .map((r) => {
        assert.deepEqual(Object.keys(r), ["email"]);
        assert.deepEqual(Object.keys(r.email), ["email"]);
        return r.email.email;
      })
      .sort(),
    [...ADMINS].sort(),
  );
  assert.ok(
    !app.destinations?.length ||
      app.destinations.every(
        (d) => d.type === "public" && d.uri === HOST && !d.overrides?.length,
      ),
  );
  assert.ok(
    !app.self_hosted_domains?.length ||
      app.self_hosted_domains.every((d) => d === HOST),
  );
}
export function productionConfig(base, aud) {
  assert.equal(base.name, TARGET);
  assert.equal(base.main, "artifacts/cloudflare-api/src/worker.mjs");
  assert.ok(!base.routes && !base.route && !base.triggers && !base.env);
  assert.deepEqual(base.d1_databases, [
    {
      binding: "DB",
      database_name: TARGET,
      database_id: DB,
      migrations_dir: "artifacts/cloudflare-api/migrations",
    },
  ]);
  assert.deepEqual(base.vars, {
    PUBLIC_WRITES_ENABLED: "false",
    EMAIL_ENABLED: "false",
    EMAIL_DAILY_LIMIT: "100",
    GIVEAWAY_ENABLED: "false",
    ENABLED_COUPONS: "REFER20",
  });
  assert.match(aud, /^[a-f0-9]{64}$/);
  return {
    ...base,
    main: "artifacts/cloudflare-api/src/production-staged.mjs",
    build: undefined,
    workers_dev: true,
    preview_urls: false,
    assets: { ...base.assets, run_worker_first: true },
    vars: {
      ...base.vars,
      LSS_DEPLOYMENT_TARGET: MARKER,
      ACCESS_TEAM_DOMAIN: ISSUER,
      ACCESS_AUD: aud,
      EMAIL_PROVIDER: "resend",
      EMAIL_FROM: "hello@updates.lssspawellness.com",
    },
  };
}
function validateSettings(settings, aud) {
  const b = new Map(settings.bindings.map((b) => [b.name, b]));
  assert.equal(b.get("LSS_DEPLOYMENT_TARGET")?.text, MARKER);
  for (const key of [
    "PUBLIC_WRITES_ENABLED",
    "EMAIL_ENABLED",
    "GIVEAWAY_ENABLED",
  ])
    assert.equal(b.get(key)?.text, "false");
  assert.equal(b.get("DB")?.id, DB);
  assert.equal(b.get("DB")?.type, "d1");
  if (aud) {
    assert.equal(b.get("ACCESS_AUD")?.text, aud);
    assert.equal(b.get("ACCESS_TEAM_DOMAIN")?.text, ISSUER);
  }
}
async function counts(api) {
  const result = await api(`/d1/database/${DB}/query`, {
    method: "POST",
    body: { sql: SQL },
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].success, true);
  assert.equal(result[0].results.length, 1);
  const row = result[0].results[0];
  assert.deepEqual(row, {
    claims: 7,
    giveaway: 1,
    outbox: 0,
    imports: 2,
    visits: 182,
    booking_clicks: 2,
    mail_days: 0,
  });
  return row;
}
export async function connectProduction(api, { base, key, deploy, verify }) {
  assert.match(key || "", /^re_[A-Za-z0-9_-]{10,500}$/);
  const before = await counts(api);
  const existing = await api(SETTINGS);
  if (existing) validateSettings(existing);
  const org = await api("/access/organizations");
  assert.equal(`https://${org.auth_domain}`, ISSUER);
  const apps = await api(APPS);
  assert.ok(Array.isArray(apps) && apps.length < 100);
  assert.ok(!apps.some((a) => a.domain?.startsWith(`${HOST}/`)));
  const providers = await api("/access/identity_providers");
  const otp = providers.filter((p) => p.type === "onetimepin");
  assert.equal(otp.length, 1);
  const matches = apps.filter((a) => a.domain === HOST || a.name === NAME);
  assert.ok(matches.length <= 1);
  let app =
    matches[0] ||
    (await api("/access/apps", {
      method: "POST",
      body: desiredApplication(otp[0].id),
    }));
  app = await api(`/access/apps/${app.id}`);
  validateApplication(
    app,
    await api(`/access/apps/${app.id}/policies`),
    otp[0].id,
  );
  // Edge policy exists first. The staging entry point independently fails closed.
  await deploy(productionConfig(base, app.aud));
  validateSettings(await api(SETTINGS), app.aud);
  await api(`/workers/scripts/${TARGET}/secrets`, {
    method: "PUT",
    body: { name: "RESEND_API_KEY", text: key, type: "secret_text" },
  });
  const final = await api(SETTINGS);
  validateSettings(final, app.aud);
  assert.ok(
    final.bindings.some(
      (b) => b.name === "RESEND_API_KEY" && b.type === "secret_text",
    ),
  );
  await verify();
  assert.deepEqual(await counts(api), before);
  return {
    target: TARGET,
    origin: `https://${HOST}`,
    accessApplicationId: app.id,
    counts: before,
    writesEnabled: false,
    emailEnabled: false,
    dnsChanged: false,
    liveSwitchReady: false,
  };
}
async function verifyGate() {
  for (const path of [
    "/",
    "/admin-stats",
    "/api/admin/session",
    "/api/coupons/claims",
  ]) {
    let ok = false;
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`https://${HOST}${path}`, {
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
      });
      const location = r.headers.get("location");
      const dest = location ? new URL(location) : null;
      ok =
        [302, 303, 307].includes(r.status) &&
        dest?.origin === ISSUER &&
        dest.pathname.startsWith("/cdn-cgi/access/login/");
      if (ok) break;
      if (i < 5) await new Promise((r) => setTimeout(r, 5000));
    }
    assert.ok(ok, `Production login gate failed: ${path}`);
  }
}
async function main() {
  validateContext(process.env);
  const file = resolve(".wrangler.production-ci.json");
  const base = JSON.parse(
    (await readFile("wrangler.production.jsonc", "utf8"))
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,\s*([}\]])/g, "$1"),
  );
  try {
    const report = await connectProduction(
      productionClient(process.env.CLOUDFLARE_API_TOKEN),
      {
        base,
        key: process.env.LSS_RESEND_API_KEY,
        verify: verifyGate,
        deploy: async (config) => {
          await writeFile(file, JSON.stringify(config), {
            flag: "wx",
            mode: 0o600,
          });
          const env = { ...process.env };
          delete env.LSS_RESEND_API_KEY;
          const result = spawnSync(
            "pnpm",
            [
              "--filter",
              "@workspace/cloudflare-api",
              "exec",
              "wrangler",
              "deploy",
              "--config",
              file,
            ],
            { env, stdio: "inherit" },
          );
          assert.equal(result.status, 0, "Production deployment failed");
        },
      },
    );
    console.log(JSON.stringify(report, null, 2));
    if (process.env.GITHUB_STEP_SUMMARY)
      await appendFile(
        process.env.GITHUB_STEP_SUMMARY,
        `## Protected production deployment\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n`,
      );
  } finally {
    await rm(file, { force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error(
      "Production connection stopped; review the validated settings and deployment step. No DNS switch was requested.",
    );
    process.exitCode = 1;
  });
