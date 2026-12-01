import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { updateConfig, updatePreview } from "../scripts/preview-update.mjs";
import { ACCOUNT, TARGET } from "../scripts/preview-connection.mjs";
import { COUNTS_SQL } from "../scripts/migration-readiness.mjs";
import { desiredApplication, HOST } from "../scripts/preview-setup.mjs";
import {
  SETTINGS,
  STATUS_SQL,
  flagPatch,
  emailCheckClient,
  runEmailCheck,
  disableEmailCheck,
} from "../scripts/preview-email-check.mjs";
const DB = "12345678-1234-4123-8123-123456789abc";
const IDP = "23456789-1234-4123-8123-123456789abc";
const APP = "34567890-1234-4123-8123-123456789abc";

function fixture({
  existing = false,
  failed = false,
  unsafe = false,
  timeout = false,
  queryFailure = false,
} = {}) {
  const calls = [];
  const bindings = flagPatch(false).bindings.map((b) =>
    b.type !== "inherit"
      ? b
      : b.name === "DB"
        ? { name: b.name, type: "d1", id: DB }
        : b.name === "ASSETS"
          ? { name: b.name, type: "assets" }
          : b.name.endsWith("_LIMITER")
            ? { name: b.name, type: "ratelimit" }
            : b.name === "GIVEAWAY_ENABLED"
              ? { name: b.name, type: "plain_text", text: "false" }
              : b.name === "ENABLED_COUPONS"
                ? { name: b.name, type: "plain_text", text: "REFER20" }
                : b.name === "LSS_DEPLOYMENT_TARGET"
                  ? {
                      name: b.name,
                      type: "plain_text",
                      text: "lss-backend-preview-bootstrap-v1",
                    }
                  : { name: b.name, type: "secret_text" },
  );
  const app = {
    ...desiredApplication(IDP),
    id: APP,
    aud: "a".repeat(64),
    destinations: [{ type: "public", uri: HOST }],
  };
  if (unsafe) app.policies[0].include.push({ everyone: {} });
  let clock = 0;
  const api = async (path, { method = "GET", body } = {}) => {
    calls.push({ path, method, body });
    if (path === SETTINGS) {
      if (method === "PATCH")
        for (const b of body.bindings) {
          if (b.type !== "inherit")
            Object.assign(
              bindings.find((a) => a.name === b.name),
              b,
            );
        }
      return { bindings: structuredClone(bindings) };
    }
    if (path.startsWith("/d1/database?")) return [{ uuid: DB, name: TARGET }];
    if (path.endsWith("/query")) {
      if (body.sql === STATUS_SQL && queryFailure)
        throw new Error("synthetic request failure");
      const counts =
        body.sql === COUNTS_SQL
          ? {
              claims: existing ? 1 : 0,
              giveaway: 0,
              outbox: 0,
              imports: 0,
              visits: 0,
              booking_clicks: 0,
            }
          : {
              claims: timeout ? 0 : 1,
              giveaway: 0,
              imports: 0,
              outbox: timeout ? 0 : 2,
              sent: timeout || failed ? 0 : 2,
              failed: failed ? 2 : 0,
              dead: 0,
            };
      return [{ success: true, results: [counts] }];
    }
    if (path === "/access/organizations")
      return { auth_domain: "test.cloudflareaccess.com" };
    if (path.startsWith("/access/apps?")) return [app];
    if (path === "/access/identity_providers")
      return [{ id: IDP, type: "onetimepin" }];
    if (path === `/access/apps/${APP}`) return app;
    if (path === `/access/apps/${APP}/policies`) return app.policies;
    assert.fail("Unexpected request");
  };
  return {
    api,
    calls,
    bindings,
    options: {
      verify: async () => {},
      report: () => {},
      pause: async (ms) => {
        clock += ms;
      },
      now: () => clock,
    },
  };
}

test("settings changes preserve every secret and binding without reading secret values", async () => {
  const calls = [];
  const api = emailCheckClient("synthetic-token", async (url, init) => {
    assert.equal(
      url,
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${SETTINGS}`,
    );
    assert.equal(init.redirect, "error");
    assert.ok(init.body instanceof FormData);
    const payload = JSON.parse(await init.body.get("settings").text());
    calls.push(payload);
    return Response.json({ success: true, result: {} });
  });
  await api(SETTINGS, { method: "PATCH", body: flagPatch(true) });
  assert.equal(
    calls[0].bindings.filter((b) => b.type === "plain_text").length,
    3,
  );
  assert.deepEqual(
    calls[0].bindings.find((b) => b.name === "EMAIL_PASS"),
    { name: "EMAIL_PASS", type: "inherit" },
  );
  for (const [path, method, body] of [
    [SETTINGS.replace(TARGET, "lss-spa-production"), "PATCH", flagPatch(true)],
    [
      SETTINGS,
      "PATCH",
      { ...flagPatch(true), routes: [{ pattern: "lssspawellness.com" }] },
    ],
    [
      `/d1/database/${DB}/query`,
      "POST",
      { sql: "SELECT * FROM coupon_claims" },
    ],
    [
      `/workers/scripts/${TARGET}/secrets`,
      "PUT",
      { name: "EMAIL_PASS", text: "never-allowed" },
    ],
  ])
    await assert.rejects(api(path, { method, body }));
  const tooMany = flagPatch(true);
  tooMany.bindings.find((b) => b.name === "EMAIL_DAILY_LIMIT").text = "100";
  await assert.rejects(api(SETTINGS, { method: "PATCH", body: tooMany }));
  assert.equal(calls.length, 1);
});

test("completed test restores disabled flags and reports SMTP separately from receipt", async () => {
  const f = fixture();
  const result = await runEmailCheck(f.api, f.options);
  assert.deepEqual(result, {
    smtpAccepted: 2,
    inboxReceiptVerified: false,
    liveDomainSwitchReady: false,
  });
  assert.deepEqual(
    f.calls.filter((c) => c.method === "PATCH").map((c) => c.body),
    [flagPatch(true), flagPatch(false)],
  );
  assert.equal(
    f.bindings.find((b) => b.name === "EMAIL_ENABLED").text,
    "false",
  );
});

test("existing data, broader access or an unprotected host cannot activate sending", async () => {
  for (const config of [{ existing: true }, { unsafe: true }, {}]) {
    const f = fixture(config);
    if (!config.existing && !config.unsafe)
      f.options.verify = async () => {
        throw new Error("public host");
      };
    await assert.rejects(runEmailCheck(f.api, f.options));
    assert.ok(!f.calls.some((c) => c.method === "PATCH"));
  }
});

test("SMTP failure, polling failure and timeout all switch sending back off", async () => {
  for (const config of [
    { failed: true },
    { queryFailure: true },
    { timeout: true },
  ]) {
    const f = fixture(config);
    await assert.rejects(runEmailCheck(f.api, f.options));
    assert.deepEqual(
      f.calls.filter((c) => c.method === "PATCH").at(-1).body,
      flagPatch(false),
    );
  }
});

test("cleanup is idempotent and an unknown binding inventory prevents activation", async () => {
  const f = fixture();
  await disableEmailCheck(f.api);
  await disableEmailCheck(f.api);
  f.bindings.push({ name: "UNEXPECTED", type: "secret_text" });
  const count = f.calls.length;
  await assert.rejects(runEmailCheck(f.api, f.options), /inventory/);
  assert.ok(!f.calls.slice(count).some((c) => c.method === "PATCH"));
});

test("an update preserves data and credentials and refuses active or unrelated targets", async () => {
  const config = JSON.parse(
    await readFile(
      new URL("../../../wrangler.backend.jsonc", import.meta.url),
      "utf8",
    ),
  );
  const generated = updateConfig(config, DB);
  assert.equal(generated.name, TARGET);
  assert.equal(generated.vars.EMAIL_ENABLED, "false");
  assert.equal(generated.vars.PUBLIC_WRITES_ENABLED, "false");
  assert.equal(generated.vars.EMAIL_DAILY_LIMIT, "2");
  assert.equal(generated.preview_urls, false);
  assert.equal(generated.build, undefined);
  assert.equal(generated.routes, undefined);
  assert.equal(generated.secrets.required.length, 4);
  for (const patch of [
    { name: "production" },
    { routes: [{ pattern: "lssspawellness.com" }] },
  ])
    assert.throws(() => updateConfig({ ...config, ...patch }, DB));
  const f = fixture({ existing: true });
  let deployments = 0;
  const result = await updatePreview(
    f.api,
    config,
    async () => {
      deployments++;
    },
    f.options.verify,
  );
  assert.equal(result.dataUnchanged, true);
  assert.equal(deployments, 1);
  f.bindings.find((b) => b.name === "EMAIL_ENABLED").text = "true";
  await assert.rejects(
    updatePreview(
      f.api,
      config,
      async () => {
        deployments++;
      },
      f.options.verify,
    ),
  );
  assert.equal(deployments, 1);
});
