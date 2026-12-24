import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ACCOUNT, TARGET } from "../scripts/preview-connection.mjs";
import { COUNTS_SQL } from "../scripts/migration-readiness.mjs";
import { desiredApplication, HOST } from "../scripts/preview-setup.mjs";
import { SETTINGS, flagPatch } from "../scripts/preview-email-check.mjs";
import { updateConfig, updatePreview } from "../scripts/preview-update.mjs";
import {
  RESEND_FROM,
  RESEND_SECRET,
  validateSenderBindings,
  senderPatch,
  resendSetupClient,
  configureResend,
} from "../scripts/preview-resend-setup.mjs";

const DB = "12345678-1234-4123-8123-123456789abc";
const APP = "23456789-1234-4123-8123-123456789abc";
const IDP = "34567890-1234-4123-8123-123456789abc";
const KEY = "re_synthetic_fixture_key";

function fixture() {
  const values = {
    GIVEAWAY_ENABLED: "false",
    ENABLED_COUPONS: "REFER20",
    LSS_DEPLOYMENT_TARGET: "lss-backend-preview-bootstrap-v1",
  };
  const bindings = flagPatch(false).bindings.map((b) => {
    if (b.type !== "inherit") return b;
    if (b.name in values)
      return { name: b.name, type: "plain_text", text: values[b.name] };
    if (b.name === "DB") return { name: "DB", type: "d1", id: DB };
    if (b.name === "ASSETS") return { name: "ASSETS", type: "assets" };
    if (b.name.endsWith("_LIMITER")) return { name: b.name, type: "ratelimit" };
    return { name: b.name, type: "secret_text" };
  });
  const counts = {
    claims: 1,
    giveaway: 0,
    outbox: 2,
    imports: 0,
    visits: 1,
    booking_clicks: 0,
  };
  const app = {
    ...desiredApplication(IDP),
    id: APP,
    aud: "a".repeat(64),
    destinations: [{ type: "public", uri: HOST }],
  };
  const calls = [];
  let failPatch = false;
  const upsert = (b) => {
    const existing = bindings.find((x) => x.name === b.name);
    if (existing) Object.assign(existing, b);
    else bindings.push(b);
  };
  const api = async (path, { method = "GET", body } = {}) => {
    calls.push({ path, method, body });
    if (path === SETTINGS) {
      if (method === "PATCH") {
        if (failPatch) throw new Error("synthetic interruption");
        for (const b of body.bindings)
          if (b.type !== "inherit") upsert(structuredClone(b));
      }
      return { bindings: structuredClone(bindings) };
    }
    if (path === RESEND_SECRET && method === "PUT") {
      upsert({ name: body.name, type: "secret_text" });
      return { name: body.name, type: "secret_text" };
    }
    if (path.startsWith("/d1/database?")) return [{ uuid: DB, name: TARGET }];
    if (path.endsWith("/query")) {
      assert.deepEqual(body, { sql: COUNTS_SQL });
      return [{ success: true, results: [structuredClone(counts)] }];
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
    bindings,
    counts,
    app,
    calls,
    api,
    setFailPatch: (value) => {
      failPatch = value;
    },
  };
}

test("Resend setup client refuses sends, production, private SQL and enabling flags", async () => {
  const calls = [];
  const client = resendSetupClient(
    "synthetic-cloudflare-token",
    async (url, init) => {
      assert.ok(
        url.startsWith(
          `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/`,
        ),
      );
      assert.equal(init.redirect, "error");
      calls.push({ url, init });
      return Response.json({ success: true, result: {} });
    },
  );
  await client(RESEND_SECRET, {
    method: "PUT",
    body: { name: "RESEND_API_KEY", type: "secret_text", text: KEY },
  });
  await client(SETTINGS, { method: "PATCH", body: senderPatch() });
  assert.deepEqual(
    JSON.parse(await calls[1].init.body.get("settings").text()),
    senderPatch(),
  );
  const enabled = senderPatch();
  enabled.bindings.find((b) => b.name === "EMAIL_ENABLED").text = "true";
  for (const [path, method, body] of [
    ["/emails", "POST", { to: "someone@example.com" }],
    [
      RESEND_SECRET.replace(TARGET, "lss-spa-production"),
      "PUT",
      { name: "RESEND_API_KEY", type: "secret_text", text: KEY },
    ],
    [
      RESEND_SECRET,
      "PUT",
      { name: "EMAIL_PASS", type: "secret_text", text: KEY },
    ],
    [SETTINGS, "PATCH", enabled],
    [SETTINGS, "PATCH", { ...senderPatch(), routes: ["lssspawellness.com"] }],
    [
      `/d1/database/${DB}/query`,
      "POST",
      { sql: "SELECT * FROM coupon_claims" },
    ],
    [RESEND_SECRET, "DELETE", undefined],
  ])
    await assert.rejects(client(path, { method, body }));
  assert.equal(calls.length, 2);
});

test("sender setup preserves existing test records, secrets and exact private access", async () => {
  const f = fixture();
  const before = structuredClone(f.bindings);
  let gates = 0;
  const result = await configureResend(f.api, KEY, {
    verify: async () => {
      gates++;
    },
  });
  assert.equal(gates, 2);
  assert.equal(result.dataUnchanged, true);
  assert.equal(result.sendingEnabled, false);
  assert.equal(result.writesEnabled, false);
  assert.equal(result.inboxDeliveryVerified, false);
  assert.equal(validateSenderBindings({ bindings: f.bindings }), "resend");
  assert.deepEqual(f.bindings.slice(0, before.length), before);
  assert.equal(f.counts.claims, 1);
  assert.equal(f.counts.outbox, 2);
  assert.deepEqual(
    f.calls
      .filter((c) => ["PUT", "PATCH"].includes(c.method))
      .map((c) => c.path),
    [RESEND_SECRET, SETTINGS],
  );
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test("unexpected inventory, active flags or broader access prevents credential writes", async () => {
  for (const change of [
    (f) => f.bindings.push({ name: "UNKNOWN", type: "secret_text" }),
    (f) => {
      f.bindings.find((b) => b.name === "EMAIL_ENABLED").text = "true";
    },
    (f) => {
      f.bindings.find((b) => b.name === "EMAIL_DAILY_LIMIT").text = "100";
    },
    (f) => f.app.policies[0].include.push({ everyone: {} }),
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(
      configureResend(f.api, KEY, { verify: async () => {} }),
    );
    assert.ok(!f.calls.some((c) => ["PUT", "PATCH"].includes(c.method)));
  }
});

test("an interrupted secret transfer remains disabled and can resume deliberately", async () => {
  const f = fixture();
  f.setFailPatch(true);
  await assert.rejects(configureResend(f.api, KEY, { verify: async () => {} }));
  assert.equal(
    validateSenderBindings({ bindings: f.bindings }, { allowPending: true }),
    "pending",
  );
  assert.throws(() => validateSenderBindings({ bindings: f.bindings }));
  assert.equal(
    f.bindings.find((b) => b.name === "EMAIL_ENABLED").text,
    "false",
  );
  f.setFailPatch(false);
  await configureResend(f.api, KEY, { verify: async () => {} });
  assert.equal(validateSenderBindings({ bindings: f.bindings }), "resend");
  f.bindings.find((b) => b.name === "EMAIL_FROM").text = "someone@example.com";
  assert.throws(() => validateSenderBindings({ bindings: f.bindings }));
});

test("private code updates retain the verified sender and require its encrypted key", async () => {
  const config = JSON.parse(
    await readFile(
      new URL("../../../wrangler.backend.jsonc", import.meta.url),
      "utf8",
    ),
  );
  const f = fixture();
  await configureResend(f.api, KEY, { verify: async () => {} });
  const generated = updateConfig(config, DB, "resend");
  assert.equal(generated.vars.EMAIL_PROVIDER, "resend");
  assert.equal(generated.vars.EMAIL_FROM, RESEND_FROM);
  assert.equal(generated.vars.EMAIL_ENABLED, "false");
  assert.equal(generated.secrets.required.length, 5);
  assert.ok(generated.secrets.required.includes("RESEND_API_KEY"));
  let deployed = false;
  await updatePreview(
    f.api,
    config,
    async (value) => {
      assert.deepEqual(value, generated);
      deployed = true;
    },
    async () => {},
  );
  assert.equal(deployed, true);
  assert.throws(() => updateConfig(config, DB, "pending"));
});

test("provider errors cannot expose the sending key or Cloudflare response body", async () => {
  const client = resendSetupClient("synthetic-token", async () =>
    Response.json(
      { success: false, errors: [{ message: KEY }] },
      { status: 403 },
    ),
  );
  await assert.rejects(
    client(RESEND_SECRET, {
      method: "PUT",
      body: { name: "RESEND_API_KEY", type: "secret_text", text: KEY },
    }),
    (error) => {
      assert.ok(!error.message.includes(KEY));
      return true;
    },
  );
});
