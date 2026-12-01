import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  ACCOUNT,
  TARGET,
  ORIGIN,
  validateContext,
} from "./preview-connection.mjs";
import { COUNTS_SQL } from "./migration-readiness.mjs";
import {
  HOST,
  validateApplication,
  validateDisabledPreview,
  verifyLoginGate,
} from "./preview-setup.mjs";

export const SETTINGS = `/workers/scripts/${TARGET}/settings`;
const DATABASES = `/d1/database?name=${TARGET}&per_page=100`;
const APPS = "/access/apps?per_page=100&page=1";
const PROVIDERS = "/access/identity_providers";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const TYPES = {
  PUBLIC_WRITES_ENABLED: "plain_text",
  EMAIL_ENABLED: "plain_text",
  EMAIL_DAILY_LIMIT: "plain_text",
  GIVEAWAY_ENABLED: "plain_text",
  ENABLED_COUPONS: "plain_text",
  LSS_DEPLOYMENT_TARGET: "plain_text",
  ACCESS_TEAM_DOMAIN: "secret_text",
  ACCESS_AUD: "secret_text",
  EMAIL_USER: "secret_text",
  EMAIL_PASS: "secret_text",
  ASSETS: "assets",
  DB: "d1",
  CLAIM_LIMITER: "ratelimit",
  EVENT_LIMITER: "ratelimit",
};
export const STATUS_SQL = `SELECT
  (SELECT COUNT(*) FROM coupon_claims) AS claims,
  (SELECT COUNT(*) FROM giveaway_entries) AS giveaway,
  (SELECT COUNT(*) FROM legacy_imports) AS imports,
  (SELECT COUNT(*) FROM email_outbox) AS outbox,
  (SELECT COUNT(*) FROM email_outbox WHERE status = 'sent') AS sent,
  (SELECT COUNT(*) FROM email_outbox WHERE status = 'pending' AND attempts > 0) AS failed,
  (SELECT COUNT(*) FROM email_outbox WHERE status = 'dead') AS dead`;

function check(ok, message) {
  if (!ok) {
    const error = new Error(message);
    error.safe = true;
    throw error;
  }
}

export function validateBindings(settings) {
  const list = settings?.bindings;
  check(
    Array.isArray(list) && list.length === Object.keys(TYPES).length,
    "The preview binding inventory changed; no automatic activation is allowed.",
  );
  const map = new Map(list.map((b) => [b.name, b]));
  check(
    map.size === list.length &&
      Object.entries(TYPES).every(
        ([name, type]) => map.get(name)?.type === type,
      ),
    "The preview binding names or types changed.",
  );
  check(
    map.get("LSS_DEPLOYMENT_TARGET").text ===
      "lss-backend-preview-bootstrap-v1" &&
      map.get("GIVEAWAY_ENABLED").text === "false" &&
      map.get("ENABLED_COUPONS").text === "REFER20",
    "This is not the expected isolated referral preview.",
  );
  return map;
}

export function flagPatch(enabled) {
  check(typeof enabled === "boolean", "An explicit test state is required.");
  return {
    bindings: Object.keys(TYPES).map((name) => {
      if (name === "PUBLIC_WRITES_ENABLED" || name === "EMAIL_ENABLED")
        return { name, type: "plain_text", text: String(enabled) };
      if (name === "EMAIL_DAILY_LIMIT")
        return { name, type: "plain_text", text: "2" };
      // Inherit bindings in Cloudflare; never retrieve, echo or recopy secrets.
      return { name, type: "inherit" };
    }),
  };
}

export function emailCheckClient(token, fetcher = fetch) {
  check(Boolean(token?.trim()), "The Cloudflare token is missing.");
  return async (path, { method = "GET", body } = {}) => {
    let allowed =
      method === "GET" &&
      body === undefined &&
      ([SETTINGS, DATABASES, APPS, PROVIDERS, "/access/organizations"].includes(
        path,
      ) ||
        /^\/access\/apps\/[a-f0-9-]{36}(?:\/policies)?$/i.test(path));
    if (
      method === "POST" &&
      /^\/d1\/database\/[a-f0-9-]{36}\/query$/i.test(path)
    ) {
      check(
        body &&
          Object.keys(body).length === 1 &&
          [COUNTS_SQL, STATUS_SQL].includes(body.sql),
        "Only the fixed aggregate queries are allowed.",
      );
      allowed = true;
    }
    if (method === "PATCH" && path === SETTINGS) {
      const enabled = body?.bindings?.find(
        (b) => b.name === "EMAIL_ENABLED",
      )?.text;
      check(
        ["true", "false"].includes(enabled),
        "Unexpected email test state.",
      );
      assert.deepEqual(body, flagPatch(enabled === "true"));
      allowed = true;
    }
    check(allowed, "Email verification refused an out-of-scope operation.");
    const headers = { Authorization: `Bearer ${token.trim()}` };
    let payload;
    if (method === "PATCH") {
      payload = new FormData();
      payload.set(
        "settings",
        new Blob([JSON.stringify(body)], { type: "application/json" }),
      );
    } else if (body) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const response = await fetcher(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${path}`,
      {
        method,
        headers,
        body: payload,
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      },
    );
    const data = await response.json().catch(() => null);
    check(
      response.ok && data?.success === true,
      `Cloudflare email-check request failed (HTTP ${response.status}; codes ${
        (data?.errors || [])
          .map((e) => Number(e.code))
          .filter(Number.isFinite)
          .join(",") || "unavailable"
      }).`,
    );
    return data.result;
  };
}

export async function database(api, settings) {
  const databases = await api(DATABASES);
  check(
    Array.isArray(databases) && databases.length < 100,
    "Database inventory needs review.",
  );
  const matches = databases.filter((db) => db.name === TARGET);
  const binding = settings.bindings.find((b) => b.name === "DB");
  check(
    matches.length === 1 &&
      UUID.test(matches[0].uuid) &&
      (binding.id ?? binding.database_id) === matches[0].uuid,
    "Only the existing isolated preview database may be checked.",
  );
  return matches[0].uuid;
}

export async function query(api, id, sql) {
  const result = await api(`/d1/database/${id}/query`, {
    method: "POST",
    body: { sql },
  });
  check(
    result?.length === 1 &&
      result[0].success &&
      result[0].results?.length === 1,
    "The aggregate email check failed.",
  );
  const counts = result[0].results[0];
  check(
    Object.values(counts).every((v) => Number.isSafeInteger(v) && v >= 0),
    "Invalid aggregate counts.",
  );
  return counts;
}

export async function accessGate(api, verify) {
  const org = await api("/access/organizations");
  const apps = await api(APPS);
  const providers = await api(PROVIDERS);
  check(
    Array.isArray(apps) && apps.length < 100 && Array.isArray(providers),
    "Access inventory needs review.",
  );
  check(
    !apps.some((a) => a.domain?.startsWith(`${HOST}/`)),
    "A path-specific Access policy must be reviewed.",
  );
  const matching = apps.filter(
    (a) => a.domain === HOST || a.name === "LSS Spa backend preview",
  );
  check(
    matching.length === 1 && UUID.test(matching[0].id),
    "Expected the existing whole-host Access application.",
  );
  const app = await api(`/access/apps/${matching[0].id}`);
  const policies = await api(`/access/apps/${app.id}/policies`);
  const otp = providers.find(
    (p) => p.id === app.allowed_idps?.[0] && p.type === "onetimepin",
  );
  check(
    otp && UUID.test(otp.id),
    "The approved email-code sign-in provider is missing.",
  );
  validateApplication(app, policies, otp.id);
  const issuer = `https://${org?.auth_domain}`;
  await verify(issuer);
  return issuer;
}

export async function disableEmailCheck(api) {
  const before = await api(SETTINGS);
  validateBindings(before);
  await api(SETTINGS, { method: "PATCH", body: flagPatch(false) });
  const after = await api(SETTINGS);
  validateBindings(after);
  validateDisabledPreview(after);
  return { sendingEnabled: false, writesEnabled: false };
}

export async function runEmailCheck(
  api,
  {
    verify = verifyLoginGate,
    pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => Date.now(),
    report = (value) => console.log(JSON.stringify(value)),
  } = {},
) {
  const settings = await api(SETTINGS);
  validateBindings(settings);
  validateDisabledPreview(settings);
  const id = await database(api, settings);
  const initial = await query(api, id, COUNTS_SQL);
  check(
    Object.values(initial).every((v) => v === 0),
    "This one-time email test requires an empty preview; existing records will not be changed or mailed.",
  );
  const issuer = await accessGate(api, verify);
  let status;
  try {
    await api(SETTINGS, { method: "PATCH", body: flagPatch(true) });
    const active = validateBindings(await api(SETTINGS));
    check(
      active.get("EMAIL_ENABLED").text === "true" &&
        active.get("PUBLIC_WRITES_ENABLED").text === "true" &&
        active.get("EMAIL_DAILY_LIMIT").text === "2",
      "The bounded test configuration was not saved.",
    );
    await verify(issuer);
    report({
      phase: "ready-for-private-browser-test",
      target: ORIGIN,
      maximumSendAttempts: 2,
      maximumMinutes: 8,
    });
    const deadline = now() + 8 * 60000;
    // The normal signed-in website form initiates the test. This job does not
    // bypass Access, submit a claim, query customer rows, or send email itself.
    for (let attempt = 0; attempt < 48 && now() < deadline; attempt++) {
      status = await query(api, id, STATUS_SQL);
      check(
        status.claims <= 1 &&
          status.outbox <= 2 &&
          status.giveaway === 0 &&
          status.imports === 0,
        "The preview changed beyond the single approved test; disabling sending.",
      );
      report({ phase: "email-status", ...status });
      if (
        status.outbox === 2 &&
        status.sent + status.failed + status.dead === 2
      )
        break;
      await pause(10000);
    }
  } finally {
    report({ phase: "disabled", ...(await disableEmailCheck(api)) });
  }
  check(
    status?.sent === 2,
    "The two test emails were not both accepted by SMTP. Sending is disabled; inspect the private result before retrying.",
  );
  return {
    smtpAccepted: 2,
    inboxReceiptVerified: false,
    liveDomainSwitchReady: false,
  };
}

async function main() {
  validateContext(process.env);
  check(
    [undefined, "--disable"].includes(process.argv[2]),
    "Unsupported email-check command.",
  );
  const api = emailCheckClient(process.env.CLOUDFLARE_API_TOKEN);
  const result =
    process.argv[2] === "--disable"
      ? await disableEmailCheck(api)
      : await runEmailCheck(api);
  console.log(JSON.stringify(result));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `\nPrivate preview email check: \`${JSON.stringify(result)}\`\n`,
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(
      error.safe
        ? error.message
        : "Email verification stopped safely; review the configuration.",
    );
    process.exitCode = 1;
  });
