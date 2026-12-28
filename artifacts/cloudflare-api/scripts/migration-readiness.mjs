import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT, TARGET, validateContext } from "./preview-connection.mjs";

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const READS = new Set([
  `/workers/scripts/${TARGET}/settings`,
  `/d1/database?name=${TARGET}&per_page=100`,
  "/access/organizations",
  "/access/apps?per_page=100&page=1",
  "/access/identity_providers",
]);
export const COUNTS_SQL = `SELECT
  (SELECT COUNT(*) FROM coupon_claims) AS claims,
  (SELECT COUNT(*) FROM giveaway_entries) AS giveaway,
  (SELECT COUNT(*) FROM email_outbox) AS outbox,
  (SELECT COUNT(*) FROM legacy_imports) AS imports,
  (SELECT visits FROM analytics_totals WHERE id = 1) AS visits,
  (SELECT booking_clicks FROM analytics_totals WHERE id = 1) AS booking_clicks`;

// Recognize a provider's documented machine reason without printing its body.
// A disabled product is not the same problem as an insufficient token scope.
export function accessFailureReason(data) {
  return (data?.errors || []).some(
    (error) =>
      typeof error.message === "string" &&
      /\baccess\.api\.error\.not_enabled\b/.test(error.message),
  )
    ? "access_not_enabled"
    : "unclassified";
}

// A separate read-only client: even a programming error cannot send an arbitrary
// mutation, query customer rows, or forward credentials to a different account.
export function readinessClient(token, fetcher = fetch) {
  assert.ok(token?.trim(), "Cloudflare token is missing.");
  return async (path, sql) => {
    const query = /^\/d1\/database\/([a-f0-9-]+)\/query$/i.exec(path);
    if (query) {
      assert.match(query[1], UUID);
      assert.equal(sql, COUNTS_SQL);
    } else {
      assert.ok(
        READS.has(path),
        "This readiness check cannot change Cloudflare settings.",
      );
      assert.equal(sql, undefined);
    }
    const response = await fetcher(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${path}`,
      {
        method: query ? "POST" : "GET",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token.trim()}`,
          "Content-Type": "application/json",
        },
        body: query ? JSON.stringify({ sql }) : undefined,
        signal: AbortSignal.timeout(30000),
      },
    );
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true) {
      const codes = (data?.errors || [])
        .map((error) => Number(error.code))
        .filter(Number.isFinite);
      // Provider text can contain private values. Only status and numeric codes leave this function.
      const error = new Error(
        `HTTP ${response.status}; API codes ${codes.join(",") || "unavailable"}`,
      );
      error.reason = accessFailureReason(data);
      throw error;
    }
    return data.result;
  };
}

function safeCounts(value) {
  const result = {};
  for (const key of [
    "claims",
    "giveaway",
    "outbox",
    "imports",
    "visits",
    "booking_clicks",
  ]) {
    assert.ok(
      Number.isSafeInteger(value?.[key]) && value[key] >= 0,
      "Invalid database count.",
    );
    result[key] = value[key];
  }
  return result;
}

export async function inspectReadiness(api) {
  const report = {
    checkedAt: new Date().toISOString(),
    worker: TARGET,
    liveDomainSwitchReady: false,
  };
  const inspect = async (name, read) => {
    try {
      report[name] = { checked: true, ...(await read()) };
    } catch (error) {
      // Only the tightly formatted API errors above are safe to print.
      const detail = /^HTTP \d{3}; API codes [\d,]+$/.test(error.message)
        ? error.message
        : "Check unavailable or returned an unexpected response.";
      report[name] = { checked: false, detail };
      if (error.reason === "access_not_enabled")
        report[name].reason =
          "Access is not enabled on this Cloudflare account.";
    }
  };
  await Promise.all([
    inspect("workerSettings", async () => {
      const settings = await api(`/workers/scripts/${TARGET}/settings`);
      assert.ok(Array.isArray(settings.bindings));
      const bindings = new Map(settings.bindings.map((b) => [b.name, b]));
      return {
        publicWritesEnabled:
          bindings.get("PUBLIC_WRITES_ENABLED")?.text === "true",
        emailEnabled: bindings.get("EMAIL_ENABLED")?.text === "true",
        emailUserSecretPresent:
          bindings.get("EMAIL_USER")?.type === "secret_text",
        emailPasswordSecretPresent:
          bindings.get("EMAIL_PASS")?.type === "secret_text",
        emailProvider:
          bindings.get("EMAIL_PROVIDER")?.text === "resend"
            ? "resend"
            : "gmail",
        resendKeySecretPresent:
          bindings.get("RESEND_API_KEY")?.type === "secret_text",
        resendSenderConfigured:
          bindings.get("EMAIL_FROM")?.text ===
          "hello@updates.lssspawellness.com",
        accessIssuerPresent: bindings.has("ACCESS_TEAM_DOMAIN"),
        accessAudiencePresent: bindings.has("ACCESS_AUD"),
      };
    }),
    inspect("database", async () => {
      const databases = await api(`/d1/database?name=${TARGET}&per_page=100`);
      assert.ok(Array.isArray(databases) && databases.length < 100);
      const matches = databases.filter((db) => db.name === TARGET);
      assert.equal(matches.length, 1);
      assert.match(matches[0].uuid, UUID);
      const rows = await api(
        `/d1/database/${matches[0].uuid}/query`,
        COUNTS_SQL,
      );
      assert.ok(
        rows.length === 1 &&
          rows[0].success === true &&
          rows[0].results.length === 1,
      );
      return { counts: safeCounts(rows[0].results[0]) };
    }),
    inspect("accessOrganization", async () => {
      const organization = await api("/access/organizations");
      return {
        configured: /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(
          organization?.auth_domain || "",
        ),
      };
    }),
    inspect("accessApplications", async () => {
      const apps = await api("/access/apps?per_page=100&page=1");
      assert.ok(Array.isArray(apps) && apps.length < 100);
      const host = `${TARGET}.jaredrobertw.workers.dev`;
      return {
        matchingHostApplications: apps.filter((app) => app.domain === host)
          .length,
      };
    }),
    inspect("accessIdentityProviders", async () => {
      const providers = await api("/access/identity_providers");
      assert.ok(Array.isArray(providers));
      return {
        oneTimePinAvailable: providers.some(
          (provider) => provider.type === "onetimepin",
        ),
      };
    }),
  ]);
  // Configuration presence is not proof of sign-in, inbox delivery or an import.
  report.remainingChecks = [
    "Configure and verify the exact Jared/Kim Access allowlist, then test a human sign-in and an unauthorized visitor.",
    "Transfer sender credentials securely and confirm actual receipt of both approved test emails.",
    "Reconcile the active Replit runtime data with historical snapshots; export after an approved write freeze.",
    "Import into the separate production database and compare counts/checksums without replaying historical email.",
    "Review the exact domain/nameserver changes and obtain final cutover approval.",
  ];
  return report;
}

async function main() {
  validateContext(process.env);
  const report = await inspectReadiness(
    readinessClient(process.env.CLOUDFLARE_API_TOKEN),
  );
  console.log(JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `## Read-only migration checks\n\nAudit completed; **live-domain switch is not ready**. A successful audit job is not a successful migration. No settings, messages or customer records were changed.\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n`,
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch(() => {
    console.error(
      "Read-only migration checks could not run. Check the job context and configured credential.",
    );
    process.exitCode = 1;
  });
}
