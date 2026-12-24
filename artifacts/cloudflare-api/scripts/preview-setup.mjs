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
import { COUNTS_SQL, accessFailureReason } from "./migration-readiness.mjs";

export const SENDER = "jaredrobertw@gmail.com";
export const ADMINS = ["jaredrobertw@gmail.com", "kcfit7@gmail.com"];
export const HOST = new URL(ORIGIN).hostname;
const APP_NAME = "LSS Spa backend preview";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ISSUER = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;
const AUDIENCE = /^[a-f0-9]{64}$/;
const OTP = { name: "LSS Spa email sign-in", type: "onetimepin", config: {} };
const SETTINGS = `/workers/scripts/${TARGET}/settings`;
const SECRETS = `/workers/scripts/${TARGET}/secrets`;
const APPS = "/access/apps?per_page=100&page=1";
const PROVIDERS = "/access/identity_providers";
const DATABASES = `/d1/database?name=${TARGET}&per_page=100`;

function requireThat(condition, message) {
  if (!condition) {
    const error = new Error(message);
    error.safe = true;
    throw error;
  }
}

export function desiredApplication(providerId) {
  requireThat(
    UUID.test(providerId),
    "Access returned an invalid identity-provider ID.",
  );
  return {
    name: APP_NAME,
    type: "self_hosted",
    domain: HOST,
    session_duration: "12h",
    allowed_idps: [providerId],
    auto_redirect_to_identity: true,
    app_launcher_visible: false,
    allow_authenticate_via_warp: false,
    policies: [
      {
        name: "Kim and Jared",
        decision: "allow",
        precedence: 1,
        include: ADMINS.map((email) => ({ email: { email } })),
        exclude: [],
        require: [],
      },
    ],
  };
}

// No generic Cloudflare write capability: the target, fields, recipients,
// credential names and read-only SQL are all fixed and checked here.
export function setupClient(token, fetcher = fetch) {
  requireThat(
    Boolean(token?.trim()),
    "The GitHub Cloudflare credential is missing.",
  );
  return async (path, { method = "GET", body } = {}) => {
    let allowed = false;
    if (method === "GET")
      allowed =
        body === undefined &&
        ([
          SETTINGS,
          APPS,
          PROVIDERS,
          DATABASES,
          "/access/organizations",
        ].includes(path) ||
          /^\/access\/apps\/[a-f0-9-]{36}(?:\/policies)?$/i.test(path));
    if (method === "POST" && path === PROVIDERS) {
      assert.deepEqual(body, OTP);
      allowed = true;
    }
    if (method === "POST" && path === "/access/apps") {
      assert.deepEqual(body, desiredApplication(body?.allowed_idps?.[0]));
      allowed = true;
    }
    if (
      method === "POST" &&
      /^\/d1\/database\/[a-f0-9-]{36}\/query$/i.test(path)
    ) {
      assert.deepEqual(body, { sql: COUNTS_SQL });
      allowed = true;
    }
    if (method === "PUT" && path === SECRETS) {
      assert.deepEqual(Object.keys(body).sort(), ["name", "text", "type"]);
      requireThat(
        body.type === "secret_text",
        "Only encrypted secret bindings may be written.",
      );
      allowed =
        (body.name === "ACCESS_TEAM_DOMAIN" && ISSUER.test(body.text)) ||
        (body.name === "ACCESS_AUD" && AUDIENCE.test(body.text)) ||
        (body.name === "EMAIL_USER" && body.text === SENDER) ||
        (body.name === "EMAIL_PASS" && /^[a-zA-Z0-9]{16}$/.test(body.text));
    }
    requireThat(allowed, "Preview setup refused an out-of-scope operation.");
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
    if (!response.ok || data?.success !== true) {
      const reason = accessFailureReason(data);
      const codes = (data?.errors || [])
        .map((e) => Number(e.code))
        .filter(Number.isFinite);
      const error = new Error(
        reason === "access_not_enabled"
          ? "Cloudflare Access is not enabled on this account. Complete Zero Trust Free onboarding before retrying."
          : `Cloudflare ${method} request failed (HTTP ${response.status}; codes ${codes.join(",") || "unavailable"}).`,
      );
      error.safe = true;
      error.reason = reason;
      throw error;
    }
    return data.result;
  };
}

export function validateDisabledPreview(settings) {
  requireThat(
    Array.isArray(settings?.bindings),
    "Preview bindings are unavailable.",
  );
  const bindings = new Map(
    settings.bindings.map((binding) => [binding.name, binding]),
  );
  requireThat(
    bindings.get("LSS_DEPLOYMENT_TARGET")?.text ===
      "lss-backend-preview-bootstrap-v1",
    "The Worker is not the managed LSS backend preview.",
  );
  for (const key of [
    "PUBLIC_WRITES_ENABLED",
    "EMAIL_ENABLED",
    "GIVEAWAY_ENABLED",
  ])
    requireThat(
      bindings.get(key)?.text === "false",
      "The preview has been activated; stop before changing its configuration.",
    );
  return bindings;
}

async function emptyDatabase(api, settings) {
  const databases = await api(DATABASES);
  requireThat(
    Array.isArray(databases) && databases.length < 100,
    "Database lookup needs review.",
  );
  const matches = databases.filter((db) => db.name === TARGET);
  requireThat(
    matches.length === 1 && UUID.test(matches[0]?.uuid),
    "Expected one existing preview database.",
  );
  const db = settings.bindings.filter((b) => b.type === "d1");
  requireThat(
    db.length === 1 && db[0].name === "DB" && db[0].id === matches[0].uuid,
    "The Worker's database does not match the isolated preview.",
  );
  const rows = await api(`/d1/database/${matches[0].uuid}/query`, {
    method: "POST",
    body: { sql: COUNTS_SQL },
  });
  requireThat(
    rows?.length === 1 && rows[0].success && rows[0].results?.length === 1,
    "Database aggregate check failed.",
  );
  const counts = rows[0].results[0];
  requireThat(
    [
      "claims",
      "giveaway",
      "outbox",
      "imports",
      "visits",
      "booking_clicks",
    ].every((key) => counts[key] === 0),
    "The preview contains data. Review it before completing setup.",
  );
}

export function validateApplication(app, policies, providerId) {
  requireThat(
    app?.name === APP_NAME &&
      app?.type === "self_hosted" &&
      app.domain === HOST &&
      UUID.test(app.id) &&
      AUDIENCE.test(app.aud),
    "An existing Access application needs review; it will not be overwritten.",
  );
  requireThat(
    app.session_duration === "12h" &&
      app.allow_authenticate_via_warp !== true &&
      app.auto_redirect_to_identity === true,
    "Access session or login settings need review.",
  );
  requireThat(
    app.allowed_idps?.length === 1 && app.allowed_idps[0] === providerId,
    "Access must use only the approved email PIN provider.",
  );
  requireThat(
    Array.isArray(policies) &&
      policies.length === 1 &&
      policies[0].decision === "allow",
    "Access must have exactly one explicit Allow policy.",
  );
  const policy = policies[0];
  requireThat(
    !policy.exclude?.length &&
      !policy.require?.length &&
      policy.include?.length === 2,
    "The Access policy differs from the approved two-person policy.",
  );
  const emails = policy.include
    .map((rule) =>
      Object.keys(rule).length === 1 &&
      Object.keys(rule.email || {}).length === 1
        ? rule.email?.email
        : null,
    )
    .sort();
  requireThat(
    JSON.stringify(emails) === JSON.stringify([...ADMINS].sort()),
    "The Access policy must allow only Kim and Jared.",
  );
  requireThat(
    !app.destinations?.length ||
      app.destinations.every(
        (d) => d.type === "public" && d.uri === HOST && !d.overrides?.length,
      ),
    "Access has unexpected additional destinations.",
  );
  requireThat(
    !app.self_hosted_domains?.length ||
      app.self_hosted_domains.every((domain) => domain === HOST),
    "Access has unexpected additional legacy domains.",
  );
}

export async function verifyLoginGate(
  issuer,
  fetcher = fetch,
  retry = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  requireThat(ISSUER.test(issuer), "Unexpected Access issuer.");
  for (const path of [
    "/",
    "/admin-stats",
    "/api/admin/session",
    "/api/coupons/claims",
  ]) {
    let protectedRoute = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const response = await fetcher(`${ORIGIN}${path}`, {
          redirect: "manual",
          headers: { Accept: "text/html" },
          signal: AbortSignal.timeout(15000),
        });
        const location = response.headers.get("location");
        const destination = location ? new URL(location) : null;
        protectedRoute =
          [302, 303, 307].includes(response.status) &&
          destination?.origin === issuer &&
          destination.pathname.startsWith("/cdn-cgi/access/login/");
        if (protectedRoute) break;
      } catch {
        /* Retry a bounded deployment propagation delay. */
      }
      if (attempt < 5) await retry(5000);
    }
    requireThat(
      protectedRoute,
      "The preview did not redirect an unauthenticated request to its configured Access sign-in.",
    );
  }
}

async function configureAccess(api, verify) {
  const organization = await api("/access/organizations");
  const issuer = `https://${organization?.auth_domain}`;
  requireThat(
    ISSUER.test(issuer),
    "Zero Trust organization setup must be completed first.",
  );
  const apps = await api(APPS);
  const providers = await api(PROVIDERS);
  requireThat(
    Array.isArray(apps) && apps.length < 100 && Array.isArray(providers),
    "Access resource inventory needs review.",
  );
  requireThat(
    !apps.some((app) => app.domain?.startsWith(`${HOST}/`)),
    "Another Access policy overrides a path on the preview; review it first.",
  );
  const matching = apps.filter(
    (app) => app.name === APP_NAME || app.domain === HOST,
  );
  requireThat(
    matching.length <= 1,
    "Multiple Access applications match the preview.",
  );
  let otp = providers.find((provider) => provider.type === "onetimepin");
  if (!otp) {
    // A new account-wide login method would also affect apps accepting all IdPs.
    requireThat(
      apps.every(
        (app) => Array.isArray(app.allowed_idps) && app.allowed_idps.length > 0,
      ),
      "Adding email PIN login could affect another application's login methods; owner review is required.",
    );
    otp = await api(PROVIDERS, { method: "POST", body: OTP });
  }
  requireThat(
    otp?.type === "onetimepin" && UUID.test(otp.id),
    "The email PIN provider could not be verified.",
  );
  let app = matching[0];
  if (!app)
    app = await api("/access/apps", {
      method: "POST",
      body: desiredApplication(otp.id),
    });
  requireThat(
    UUID.test(app?.id),
    "The Access application could not be verified.",
  );
  app = await api(`/access/apps/${app.id}`);
  const policies = await api(`/access/apps/${app.id}/policies`);
  validateApplication(app, policies, otp.id);
  // Block the host at the edge before installing its JWT configuration.
  await verify(issuer);
  for (const [name, text] of [
    ["ACCESS_TEAM_DOMAIN", issuer],
    ["ACCESS_AUD", app.aud],
  ])
    await api(SECRETS, {
      method: "PUT",
      body: { name, text, type: "secret_text" },
    });
  await verify(issuer);
  return {
    configured: true,
    applicationId: app.id,
    login: `${ORIGIN}/admin-stats`,
    humanSignInVerified: false,
  };
}

export async function configurePreview(
  api,
  { emailPassword, verify = verifyLoginGate } = {},
) {
  const settings = await api(SETTINGS);
  validateDisabledPreview(settings);
  await emptyDatabase(api, settings);
  const report = {
    target: TARGET,
    liveDomainSwitchReady: false,
    sender: SENDER,
  };
  try {
    report.admin = await configureAccess(api, verify);
  } catch (error) {
    report.admin = {
      configured: false,
      detail: error.safe
        ? error.message
        : "Access returned unexpected configuration; no automatic overwrite was attempted.",
    };
  }
  // Sender-address setup is independent of Access and never enables sending.
  await api(SECRETS, {
    method: "PUT",
    body: { name: "EMAIL_USER", text: SENDER, type: "secret_text" },
  });
  let passwordRejected = false;
  if (emailPassword) {
    const password = emailPassword.replace(/\s/g, "");
    if (/^[a-zA-Z0-9]{16}$/.test(password)) {
      await api(SECRETS, {
        method: "PUT",
        body: { name: "EMAIL_PASS", text: password, type: "secret_text" },
      });
    } else passwordRejected = true;
  }
  const finalSettings = await api(SETTINGS);
  const bindings = validateDisabledPreview(finalSettings);
  await emptyDatabase(api, finalSettings);
  requireThat(
    bindings.get("EMAIL_USER")?.type === "secret_text",
    "Sender binding was not saved.",
  );
  if (report.admin.configured)
    requireThat(
      ["ACCESS_AUD", "ACCESS_TEAM_DOMAIN"].every(
        (key) => bindings.get(key)?.type === "secret_text",
      ),
      "Admin bindings were not saved.",
    );
  report.email = {
    senderConfigured: true,
    passwordConfigured: bindings.get("EMAIL_PASS")?.type === "secret_text",
    sendingEnabled: false,
    inboxDeliveryVerified: false,
    ...(passwordRejected
      ? {
          passwordRejected: true,
          detail:
            "The saved GitHub secret does not match the 16-character Gmail app-password format. No password value was logged or copied.",
        }
      : {}),
  };
  report.database = { empty: true, imported: false };
  return report;
}

async function main() {
  validateContext(process.env);
  const report = await configurePreview(
    setupClient(process.env.CLOUDFLARE_API_TOKEN),
    { emailPassword: process.env.LSS_EMAIL_PASS },
  );
  console.log(JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `## Private preview setup\n\nThis does not switch the live domain, enable sending or import data.\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n`,
    );
  if (!report.admin.configured || report.email.passwordRejected)
    process.exitCode = 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(
      error.safe
        ? error.message
        : "Private preview setup stopped because a response or configuration needs review.",
    );
    process.exitCode = 1;
  });
}
