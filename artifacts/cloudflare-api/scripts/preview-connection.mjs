import assert from "node:assert/strict";
import { readFile, writeFile, rm, appendFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

export const ACCOUNT = "47ca22160e0b6b6e04a019a37c5b012b";
export const TARGET = "lss-spa-backend-preview";
export const ORIGIN = `https://${TARGET}.jaredrobertw.workers.dev`;
const MARKER = "lss-backend-preview-bootstrap-v1";
const TABLES = [
  "coupon_claims",
  "giveaway_entries",
  "analytics_totals",
  "email_outbox",
  "mail_daily_limit",
  "legacy_imports",
];
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// This bootstrap is intentionally limited to the empty, disabled preview.
// Activating collection, email, Access, or production needs a separate change.
export function validateContext(env) {
  assert.equal(
    env.GITHUB_ACTIONS,
    "true",
    "Run this connection through GitHub Actions.",
  );
  assert.equal(
    env.GITHUB_REPOSITORY,
    "Jrmyster/LSS-Spa-Design",
    "Unexpected repository.",
  );
  assert.equal(
    env.GITHUB_EVENT_NAME,
    "push",
    "Only an owner-branch push can deploy.",
  );
  assert.equal(
    env.GITHUB_REF,
    "refs/heads/feat/cloudflare-backend",
    "Unexpected deployment branch.",
  );
  assert.equal(
    env.CLOUDFLARE_ACCOUNT_ID,
    ACCOUNT,
    "Unexpected Cloudflare account.",
  );
  assert.match(
    env.GITHUB_SHA || "",
    /^[a-f0-9]{40}$/,
    "Missing commit identifier.",
  );
  assert.ok(
    env.CLOUDFLARE_API_TOKEN?.trim(),
    "Save CLOUDFLARE_API_TOKEN as a GitHub Actions secret, then re-run this job.",
  );
}

export function previewConfig(config, databaseId) {
  const allowed = new Set([
    "$schema",
    "name",
    "main",
    "compatibility_date",
    "compatibility_flags",
    "workers_dev",
    "build",
    "assets",
    "d1_databases",
    "ratelimits",
    "vars",
  ]);
  for (const key of Object.keys(config))
    assert.ok(allowed.has(key), `Unexpected preview setting: ${key}`);
  assert.equal(
    config.name,
    TARGET,
    "Only the dedicated backend preview may deploy.",
  );
  assert.equal(config.main, "artifacts/cloudflare-api/src/worker.mjs");
  assert.equal(config.workers_dev, true);
  assert.deepEqual(config.build, {
    command: "pnpm -w run build:backend-preview",
  });
  assert.equal(config.assets.directory, "./artifacts/lss-spa/dist/public");
  assert.deepEqual(
    config.vars,
    {
      PUBLIC_WRITES_ENABLED: "false",
      EMAIL_ENABLED: "false",
      EMAIL_DAILY_LIMIT: "100",
      GIVEAWAY_ENABLED: "false",
      ENABLED_COUPONS: "REFER20",
    },
    "The bootstrap requires submissions and email to stay disabled.",
  );
  assert.equal(config.d1_databases.length, 1);
  const db = config.d1_databases[0];
  assert.equal(db.binding, "DB");
  assert.equal(db.database_name, TARGET);
  assert.equal(db.migrations_dir, "artifacts/cloudflare-api/migrations");
  assert.ok(
    !db.database_id || db.database_id === databaseId,
    "Database ID conflicts with the preview lookup.",
  );
  assert.match(databaseId, UUID, "Cloudflare returned an invalid database ID.");
  const result = structuredClone(config);
  // Dependencies and frontend build run before the credential is supplied.
  delete result.build;
  result.account_id = ACCOUNT;
  result.d1_databases[0].database_id = databaseId;
  result.vars.LSS_DEPLOYMENT_TARGET = MARKER;
  result.preview_urls = false;
  result.send_metrics = false;
  return result;
}

export function cloudflareClient(token, fetcher = fetch) {
  assert.ok(token?.trim(), "Cloudflare token is missing.");
  return async (path, { method = "GET", body, missingWorker = false } = {}) => {
    assert.ok(path.startsWith("/workers/") || path.startsWith("/d1/"));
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
      missingWorker &&
      response.status === 404 &&
      data?.errors?.some((error) => error.code === 10007)
    )
      return null;
    if (!response.ok || data?.success !== true) {
      // Do not echo provider bodies, token contents, or potentially private data.
      const codes = (data?.errors || [])
        .map((error) => Number(error.code))
        .filter(Number.isFinite);
      throw new Error(
        `Cloudflare ${method} request failed (HTTP ${response.status}; codes ${codes.join(",") || "unavailable"}). Check the token's account scope and Workers Scripts/D1 Edit permissions.`,
      );
    }
    return data.result;
  };
}

export function validateExistingWorker(settings) {
  if (settings === null) return;
  const vars = Object.fromEntries(
    (settings.bindings || [])
      .filter((binding) => binding.type === "plain_text")
      .map((binding) => [binding.name, binding.text]),
  );
  assert.equal(
    vars.LSS_DEPLOYMENT_TARGET,
    MARKER,
    "An unmanaged Worker already uses the preview name; stop before changing it.",
  );
  for (const key of [
    "PUBLIC_WRITES_ENABLED",
    "EMAIL_ENABLED",
    "GIVEAWAY_ENABLED",
  ])
    assert.equal(
      vars[key],
      "false",
      "The preview was activated; this bootstrap must not overwrite it.",
    );
  assert.ok(
    !(settings.bindings || []).some((binding) =>
      ["EMAIL_USER", "EMAIL_PASS", "ACCESS_AUD", "ACCESS_TEAM_DOMAIN"].includes(
        binding.name,
      ),
    ),
    "The preview has advanced past bootstrap; review it before redeploying.",
  );
}

async function query(api, databaseId, sql) {
  assert.match(databaseId, UUID);
  const result = await api(`/d1/database/${databaseId}/query`, {
    method: "POST",
    body: { sql },
  });
  assert.ok(
    Array.isArray(result) && result.length === 1 && result[0].success === true,
    "Database verification failed.",
  );
  assert.ok(
    Array.isArray(result[0].results),
    "Database verification returned no rows.",
  );
  return result[0].results;
}

export async function requireEmptyDatabase(api, databaseId) {
  const tables = await query(
    api,
    databaseId,
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  for (const { name } of tables) {
    if (
      name.startsWith("sqlite_") ||
      name.startsWith("_cf_") ||
      name === "d1_migrations"
    )
      continue;
    assert.ok(
      TABLES.includes(name),
      "The preview database contains an unexpected table; review it before changing it.",
    );
    // Names are restricted to the fixed allowlist above; no customer rows leave D1.
    const sql =
      name === "analytics_totals"
        ? "SELECT COUNT(*) AS count FROM analytics_totals WHERE id != 1 OR visits != 0 OR booking_clicks != 0"
        : `SELECT COUNT(*) AS count FROM ${name}`;
    const rows = await query(api, databaseId, sql);
    assert.equal(
      rows[0]?.count,
      0,
      "The preview database contains data; bootstrap stopped without deleting or importing anything.",
    );
  }
}

export async function preparePreview(api) {
  const subdomain = await api("/workers/subdomain");
  assert.equal(
    subdomain?.subdomain,
    "jaredrobertw",
    "Unexpected account subdomain; no resources changed.",
  );
  validateExistingWorker(
    await api(`/workers/scripts/${TARGET}/settings`, { missingWorker: true }),
  );
  const databases = await api(`/d1/database?name=${TARGET}&per_page=100`);
  assert.ok(
    Array.isArray(databases) && databases.length < 100,
    "Database lookup needs review.",
  );
  const matches = databases.filter((database) => database.name === TARGET);
  assert.ok(
    matches.length <= 1,
    "Multiple preview databases match; no resources changed.",
  );
  const database =
    matches[0] ||
    (await api("/d1/database", {
      method: "POST",
      body: { name: TARGET, primary_location_hint: "enam" },
    }));
  assert.equal(database?.name, TARGET);
  assert.match(
    database.uuid,
    UUID,
    "Cloudflare returned an invalid database ID.",
  );
  await requireEmptyDatabase(api, database.uuid);
  return database.uuid;
}

export async function verifyPreview(
  fetcher = fetch,
  retry = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const request = (path, init = {}) =>
    fetcher(`${ORIGIN}${path}`, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  let healthy = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await request("/api/healthz");
      healthy = response.ok && (await response.json()).status === "ok";
      if (healthy) break;
    } catch {
      /* Allow limited time for the first deployment to propagate. */
    }
    if (attempt < 5) await retry(5000);
  }
  assert.ok(
    healthy,
    "The deployed preview did not pass its database health check.",
  );
  const home = await request("/");
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.ok(
    !/googletagmanager\.com\/gtag\/js|G-TXTHJNS8ZD/.test(html),
    "Preview contains the production Google tag.",
  );
  assert.match(`${home.headers.get("x-robots-tag") || ""} ${html}`, /noindex/i);
  const robots = await (await request("/robots.txt")).text();
  assert.match(robots, /Disallow:\s*\/\s*(?:\n|$)/);
  for (const path of [
    "/admin-stats",
    "/api/admin/claims",
    "/api/coupons/claims",
    "/api/giveaway/entries",
    "/api/analytics/stats",
  ]) {
    const response = await request(path);
    assert.ok(
      [401, 503].includes(response.status),
      `Private route is not blocked: ${path}`,
    );
  }
  for (const [path, body] of [
    [
      "/api/coupons/claim",
      {
        name: "Connection Test",
        email: "connection@example.invalid",
        coupon: "REFER20",
      },
    ],
    ["/api/analytics/visit", {}],
  ]) {
    const response = await request(path, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(
      response.status,
      503,
      "Preview submissions must remain disabled.",
    );
  }
}

async function main() {
  validateContext(process.env);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const config = JSON.parse(
    await readFile(resolve(root, "wrangler.backend.jsonc"), "utf8"),
  );
  // Validate the target before any authenticated or mutating request.
  previewConfig(
    config,
    config.d1_databases?.[0]?.database_id ||
      "00000000-0000-4000-8000-000000000000",
  );
  const api = cloudflareClient(process.env.CLOUDFLARE_API_TOKEN);
  const databaseId = await preparePreview(api);
  const generatedPath = resolve(root, ".wrangler.backend-ci.json");
  const generatedConfig = previewConfig(config, databaseId);
  const runWrangler = (args) => {
    const child = spawnSync(
      "pnpm",
      [
        "--filter",
        "@workspace/cloudflare-api",
        "exec",
        "wrangler",
        ...args,
        "--config",
        generatedPath,
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          WRANGLER_LOG: "info",
          WRANGLER_SEND_METRICS: "false",
        },
        stdio: "inherit",
        timeout: 300000,
      },
    );
    assert.ok(
      !child.error && child.status === 0,
      "Wrangler did not complete successfully; check the preceding step output.",
    );
  };
  await writeFile(generatedPath, JSON.stringify(generatedConfig, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  try {
    runWrangler(["d1", "migrations", "apply", "DB", "--remote"]);
    runWrangler(["deploy"]);
    await verifyPreview();
    await requireEmptyDatabase(api, databaseId);
    const summary = `## Cloudflare backend preview connected\n\n- Preview: ${ORIGIN}\n- Worker and D1: \`${TARGET}\`\n- Database ID: \`${databaseId}\`\n- Commit: \`${process.env.GITHUB_SHA}\`\n- Database health and private-route checks passed.\n- Customer records, email outbox, and counters remain empty.\n- Submissions and email are disabled; no custom domains are configured by this job.\n- This does not activate live-site editing or migrate Replit data.\n`;
    if (process.env.GITHUB_STEP_SUMMARY)
      await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log(`Verified backend preview: ${ORIGIN}`);
  } finally {
    await rm(generatedPath, { force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
