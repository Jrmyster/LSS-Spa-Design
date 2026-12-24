import { readFile, appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { buildLegacyImport } from "../src/import-legacy.mjs";
import { cloudflareClient, validateContext } from "./preview-connection.mjs";

export const TARGET = "lss-spa-production";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const hash = (value) => createHash("sha256").update(value).digest("hex");
function requireThat(ok, code) {
  if (!ok) {
    const error = new Error(code);
    error.safeCode = code;
    throw error;
  }
}
const tableNames = [
  "coupon_claims",
  "giveaway_entries",
  "analytics_totals",
  "email_outbox",
  "mail_daily_limit",
  "legacy_imports",
];
const canonical = (rows) =>
  JSON.stringify(
    rows
      .map((row) =>
        Object.fromEntries(
          Object.entries(row).sort(([a], [b]) => a.localeCompare(b)),
        ),
      )
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
  );

export function reconcile(sources) {
  const result = {
    claims: [],
    giveaway: [],
    analytics: { visits: 0, bookingClicks: 0 },
  };
  for (const kind of ["claims", "giveaway"]) {
    const ids = new Map();
    const identities = new Map();
    for (const source of sources) {
      // Validate before deduplication; do not hide malformed or conflicting rows.
      buildLegacyImport({ ...source, sourceId: "validation" });
      for (const row of source[kind]) {
        const normalized =
          kind === "claims"
            ? {
                id: row.id,
                name: row.name.trim(),
                email: row.email.trim().toLowerCase(),
                coupon: row.coupon,
                claimedAt: new Date(row.claimedAt).toISOString(),
              }
            : {
                id: row.id,
                name: row.name.trim(),
                email: row.email.trim().toLowerCase(),
                enteredAt: new Date(row.enteredAt).toISOString(),
              };
        const identity =
          normalized.email +
          (kind === "claims" ? "\n" + normalized.coupon : "");
        requireThat(
          !ids.has(row.id) ||
            canonical([ids.get(row.id)]) === canonical([normalized]),
          "CONFLICTING_SOURCE_ID",
        );
        requireThat(
          !identities.has(identity) || identities.get(identity) === row.id,
          "CONFLICTING_SOURCE_IDENTITY",
        );
        ids.set(row.id, normalized);
        identities.set(identity, row.id);
      }
    }
    result[kind] = [...ids.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  for (const source of sources) {
    result.analytics.visits = Math.max(
      result.analytics.visits,
      source.analytics.visits,
    );
    result.analytics.bookingClicks = Math.max(
      result.analytics.bookingClicks,
      source.analytics.bookingClicks,
    );
  }
  return result;
}

export async function readLive(fetcher = fetch) {
  const values = [];
  for (const path of [
    "coupons/claims",
    "giveaway/entries",
    "analytics/stats",
  ]) {
    const response = await fetcher(`https://lssspawellness.com/api/${path}`, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    requireThat(
      response.ok &&
        /application\/json/i.test(response.headers.get("content-type") || ""),
      "LIVE_SOURCE_UNAVAILABLE",
    );
    values.push(await response.json());
  }
  const [claims, giveaway, analytics] = values;
  requireThat(
    claims.count === 0 &&
      Array.isArray(claims.claims) &&
      claims.claims.length === 0 &&
      giveaway.count === 0 &&
      Array.isArray(giveaway.entries) &&
      giveaway.entries.length === 0,
    "NEW_LIVE_RECORDS_REQUIRE_PRIVATE_BACKUP",
  );
  requireThat(
    [analytics.visits, analytics.bookingClicks].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ),
    "INVALID_LIVE_COUNTERS",
  );
  return {
    claims: [],
    giveaway: [],
    analytics: {
      visits: analytics.visits,
      bookingClicks: analytics.bookingClicks,
    },
  };
}

export async function readHistorical(root) {
  const manifest = JSON.parse(
    await readFile(
      resolve(root, "scripts/legacy-snapshot-manifest.json"),
      "utf8",
    ),
  );
  const sources = [];
  for (const directory of [
    "artifacts/api-server/data",
    "artifacts/api-server/artifacts/api-server/data",
  ]) {
    const values = [];
    for (const name of [
      "coupon-claims.json",
      "giveaway.json",
      "analytics.json",
    ]) {
      const path = `${directory}/${name}`;
      const raw = await readFile(resolve(root, path));
      requireThat(
        hash(raw) === manifest.sha256[path],
        "HISTORICAL_CHECKSUM_MISMATCH",
      );
      values.push(JSON.parse(raw));
    }
    sources.push({
      claims: values[0],
      giveaway: values[1],
      analytics: values[2],
    });
  }
  return sources;
}

export function planImport(sources, schema) {
  const data = reconcile(sources);
  const digest = hash(JSON.stringify(data));
  const sourceId = `baseline-v1-${digest}`;
  const result = buildLegacyImport({ ...data, sourceId });
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(schema + "\n" + result.sql);
    const claims = sqlite
      .prepare("SELECT * FROM coupon_claims ORDER BY id")
      .all();
    const giveaway = sqlite
      .prepare("SELECT * FROM giveaway_entries ORDER BY id")
      .all();
    return {
      ...result,
      sourceId,
      digest,
      claims,
      giveaway,
      analytics: data.analytics,
    };
  } finally {
    sqlite.close();
  }
}

export async function importBaseline(api, plan, schema) {
  // No Worker means this database cannot become the live site's backend here.
  requireThat(
    (await api(`/workers/scripts/${TARGET}/settings`, {
      missingWorker: true,
    })) === null,
    "PRODUCTION_WORKER_ALREADY_EXISTS",
  );
  const databases = await api(`/d1/database?name=${TARGET}&per_page=100`);
  requireThat(
    Array.isArray(databases) && databases.length < 100,
    "DATABASE_LOOKUP_INCOMPLETE",
  );
  const matches = databases.filter((db) => db.name === TARGET);
  requireThat(matches.length <= 1, "AMBIGUOUS_DATABASE");
  const isNew = matches.length === 0;
  const db =
    matches[0] ||
    (await api("/d1/database", {
      method: "POST",
      body: { name: TARGET, primary_location_hint: "enam" },
    }));
  requireThat(
    db.name === TARGET && UUID.test(db.uuid),
    "INVALID_TARGET_DATABASE",
  );
  async function query(sql) {
    const results = await api(`/d1/database/${db.uuid}/query`, {
      method: "POST",
      body: { sql },
    });
    requireThat(
      Array.isArray(results) &&
        results.length > 0 &&
        results.every((r) => r.success === true && Array.isArray(r.results)),
      "DATABASE_QUERY_FAILED",
    );
    return results.at(-1).results;
  }
  const startId = `started-${plan.sourceId}`;
  const allowedImports = new Set([startId, plan.sourceId]);
  const tables = await query(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  requireThat(
    tables.every(
      ({ name }) =>
        tableNames.includes(name) ||
        name.startsWith("sqlite_") ||
        name.startsWith("_cf_") ||
        name === "d1_migrations",
    ),
    "UNEXPECTED_TARGET_TABLES",
  );
  if (!isNew) {
    requireThat(
      tables.some((t) => t.name === "legacy_imports"),
      "UNOWNED_EXISTING_DATABASE",
    );
    const imports = await query("SELECT source_id FROM legacy_imports");
    requireThat(
      imports.some((r) => r.source_id === startId) &&
        imports.every((r) => allowedImports.has(r.source_id)),
      "UNOWNED_OR_DIFFERENT_IMPORT",
    );
    for (const [table, expected] of [
      ["coupon_claims", plan.claims],
      ["giveaway_entries", plan.giveaway],
    ]) {
      const rows = await query(`SELECT * FROM ${table} ORDER BY id`);
      const expectedRows = new Map(expected.map((r) => [r.id, canonical([r])]));
      requireThat(
        rows.every((r) => expectedRows.get(r.id) === canonical([r])),
        "TARGET_RECORD_CONFLICT",
      );
    }
    const counters = await query("SELECT * FROM analytics_totals");
    requireThat(
      counters.length === 1 &&
        counters[0].id === 1 &&
        counters[0].visits <= plan.analytics.visits &&
        counters[0].booking_clicks <= plan.analytics.bookingClicks,
      "TARGET_COUNTER_CONFLICT",
    );
    for (const table of ["email_outbox", "mail_daily_limit"])
      requireThat(
        (await query(`SELECT COUNT(*) AS count FROM ${table}`))[0].count === 0,
        "TARGET_CONTAINS_EMAIL_ACTIVITY",
      );
  } else {
    requireThat(
      tables.every(
        (t) => t.name.startsWith("sqlite_") || t.name.startsWith("_cf_"),
      ),
      "NEW_DATABASE_NOT_EMPTY",
    );
    await query(
      schema +
        `\nINSERT INTO legacy_imports(source_id, imported_at) VALUES ('${startId}', '${new Date().toISOString()}');`,
    );
  }
  await query(plan.sql);
  for (const [table, expected] of [
    ["coupon_claims", plan.claims],
    ["giveaway_entries", plan.giveaway],
  ]) {
    const actual = await query(`SELECT * FROM ${table} ORDER BY id`);
    requireThat(
      canonical(actual) === canonical(expected),
      "POST_IMPORT_ROW_MISMATCH",
    );
  }
  const counts = (
    await query(
      `SELECT (SELECT COUNT(*) FROM coupon_claims) AS claims, (SELECT COUNT(*) FROM giveaway_entries) AS giveaway, (SELECT COUNT(*) FROM email_outbox) AS outbox, (SELECT COUNT(*) FROM mail_daily_limit) AS mail_days, (SELECT visits FROM analytics_totals WHERE id = 1) AS visits, (SELECT booking_clicks FROM analytics_totals WHERE id = 1) AS booking_clicks`,
    )
  )[0];
  requireThat(
    counts.claims === plan.claims.length &&
      counts.giveaway === plan.giveaway.length &&
      counts.outbox === 0 &&
      counts.mail_days === 0 &&
      counts.visits === plan.analytics.visits &&
      counts.booking_clicks === plan.analytics.bookingClicks,
    "POST_IMPORT_COUNT_MISMATCH",
  );
  const imports = await query("SELECT source_id FROM legacy_imports");
  requireThat(
    imports.length === 2 &&
      imports.every((r) => allowedImports.has(r.source_id)),
    "IMPORT_LEDGER_MISMATCH",
  );
  return {
    databaseId: db.uuid,
    databaseName: TARGET,
    counts,
    recordComparisonPassed: true,
    sourceDigest: plan.digest,
    liveCutoverCompleted: false,
  };
}

async function main() {
  validateContext(process.env);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const historical = await readHistorical(root);
  const live = await readLive();
  const schema = await readFile(
    resolve(root, "artifacts/cloudflare-api/migrations/0001_initial.sql"),
    "utf8",
  );
  const plan = planImport([...historical, live], schema);
  const report = await importBaseline(
    cloudflareClient(process.env.CLOUDFLARE_API_TOKEN),
    plan,
    schema,
  );
  // These APIs can mask missing files; this is a baseline of all available data,
  // never a claim to have frozen or exported Replit's runtime filesystem.
  const liveAfter = await readLive();
  report.liveBefore = live.analytics;
  report.liveAfter = liveAfter.analytics;
  report.finalDeltaCheckRequired = true;
  report.completedAt = new Date().toISOString();
  console.log(JSON.stringify(report));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `## Verified LSS Spa baseline data import\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n\nAll available historical records retained; live API lists checked before and after. No customer data printed, no email queued, no Worker deployed, and no domain or Replit settings changed. Final write-freeze/delta reconciliation remains required at cutover.\n`,
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(
      `Data migration stopped: ${error.safeCode || "CHECK_FAILED"}. No customer rows or credentials are printed. Existing records are preserved; review the failed step before retrying.`,
    );
    process.exitCode = 1;
  });
}
