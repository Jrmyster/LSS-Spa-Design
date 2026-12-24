import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT, TARGET, validateContext } from "./preview-connection.mjs";
import { COUNTS_SQL } from "./migration-readiness.mjs";
import { validateDisabledPreview, verifyLoginGate } from "./preview-setup.mjs";
import {
  SETTINGS,
  emailCheckClient,
  validateBindings,
  flagPatch,
  database,
  query,
  accessGate,
} from "./preview-email-check.mjs";

export const RESEND_FROM = "hello@updates.lssspawellness.com";
export const RESEND_SECRET = `/workers/scripts/${TARGET}/secrets`;
const EXTRA = ["RESEND_API_KEY", "EMAIL_PROVIDER", "EMAIL_FROM"];

export function validateSenderBindings(
  settings,
  { allowPending = false } = {},
) {
  assert.ok(Array.isArray(settings?.bindings), "Missing preview bindings.");
  const extras = settings.bindings.filter((b) => EXTRA.includes(b.name));
  const base = settings.bindings.filter((b) => !EXTRA.includes(b.name));
  validateBindings({ bindings: base });
  const map = new Map(extras.map((b) => [b.name, b]));
  assert.equal(map.size, extras.length, "Duplicate sender binding.");
  if (!extras.length) return "gmail";
  assert.equal(
    map.get("RESEND_API_KEY")?.type,
    "secret_text",
    "The Resend credential must be encrypted.",
  );
  if (extras.length === 1 && allowPending) return "pending";
  assert.equal(extras.length, 3, "Incomplete sender configuration.");
  assert.equal(map.get("EMAIL_PROVIDER")?.type, "plain_text");
  assert.equal(map.get("EMAIL_PROVIDER")?.text, "resend");
  assert.equal(map.get("EMAIL_FROM")?.type, "plain_text");
  assert.equal(map.get("EMAIL_FROM")?.text, RESEND_FROM);
  return "resend";
}

export function senderPatch() {
  return {
    bindings: [
      ...flagPatch(false).bindings,
      { name: "RESEND_API_KEY", type: "inherit" },
      { name: "EMAIL_PROVIDER", type: "plain_text", text: "resend" },
      { name: "EMAIL_FROM", type: "plain_text", text: RESEND_FROM },
    ],
  };
}

function validKey(key) {
  return typeof key === "string" && /^re_[A-Za-z0-9_-]{10,500}$/.test(key);
}

// This client can only write one encrypted credential and the fixed, disabled
// sender configuration on the existing private preview. It cannot send email,
// change Access or DNS, query private rows, or operate on production.
export function resendSetupClient(token, fetcher = fetch) {
  const read = emailCheckClient(token, fetcher);
  return async (path, { method = "GET", body } = {}) => {
    if (method === "GET") return read(path, { method, body });
    if (method === "POST") {
      assert.deepEqual(body, { sql: COUNTS_SQL });
      return read(path, { method, body });
    }
    if (method === "PUT" && path === RESEND_SECRET) {
      assert.deepEqual(Object.keys(body || {}).sort(), [
        "name",
        "text",
        "type",
      ]);
      assert.ok(
        body.name === "RESEND_API_KEY" &&
          body.type === "secret_text" &&
          validKey(body.text),
        "Unexpected encrypted credential request.",
      );
    } else {
      assert.equal(method, "PATCH");
      assert.equal(path, SETTINGS);
      assert.deepEqual(body, senderPatch());
    }
    const headers = { Authorization: `Bearer ${token.trim()}` };
    let payload;
    if (method === "PATCH") {
      payload = new FormData();
      payload.set(
        "settings",
        new Blob([JSON.stringify(body)], { type: "application/json" }),
      );
    } else {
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
    const result = await response.json().catch(() => null);
    // Do not expose provider response bodies, assertion operands, or secrets.
    assert.ok(
      response.ok && result?.success === true,
      "Encrypted sender configuration failed.",
    );
    return result.result;
  };
}

export async function configureResend(
  api,
  key,
  { verify = verifyLoginGate } = {},
) {
  assert.ok(validKey(key), "Save a Resend sending key as LSS_RESEND_API_KEY.");
  const before = await api(SETTINGS);
  validateSenderBindings(before, { allowPending: true });
  validateDisabledPreview(before);
  assert.equal(
    before.bindings.find((b) => b.name === "EMAIL_DAILY_LIMIT")?.text,
    "2",
    "The bounded preview limit changed.",
  );
  const id = await database(api, before);
  const baseline = await query(api, id, COUNTS_SQL);
  const issuer = await accessGate(api, verify);
  await api(RESEND_SECRET, {
    method: "PUT",
    body: { name: "RESEND_API_KEY", type: "secret_text", text: key },
  });
  const staged = await api(SETTINGS);
  validateSenderBindings(staged, { allowPending: true });
  validateDisabledPreview(staged);
  assert.equal(await database(api, staged), id);
  assert.deepEqual(await query(api, id, COUNTS_SQL), baseline);
  await api(SETTINGS, { method: "PATCH", body: senderPatch() });
  const after = await api(SETTINGS);
  assert.equal(validateSenderBindings(after), "resend");
  validateDisabledPreview(after);
  assert.equal(await database(api, after), id);
  assert.deepEqual(
    await query(api, id, COUNTS_SQL),
    baseline,
    "Preview data changed during setup.",
  );
  assert.equal(await accessGate(api, verify), issuer);
  return {
    provider: "resend",
    configured: true,
    dataUnchanged: true,
    sendingEnabled: false,
    writesEnabled: false,
    inboxDeliveryVerified: false,
    liveDomainSwitchReady: false,
  };
}

async function main() {
  validateContext(process.env);
  const result = await configureResend(
    resendSetupClient(process.env.CLOUDFLARE_API_TOKEN),
    process.env.LSS_RESEND_API_KEY,
  );
  console.log(JSON.stringify(result));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `\nResend preview configuration: \`${JSON.stringify(result)}\`\n`,
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error(
      "Resend preview configuration stopped. No email activation was requested; review the private configuration before retrying.",
    );
    process.exitCode = 1;
  });
