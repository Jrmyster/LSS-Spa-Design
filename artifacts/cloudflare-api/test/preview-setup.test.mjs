import test from "node:test";
import assert from "node:assert/strict";
import { ACCOUNT, TARGET } from "../scripts/preview-connection.mjs";
import { accessFailureReason } from "../scripts/migration-readiness.mjs";
import {
  setupClient,
  desiredApplication,
  validateDisabledPreview,
  validateApplication,
  configurePreview,
  verifyLoginGate,
  SENDER,
  HOST,
} from "../scripts/preview-setup.mjs";
const DB = "12345678-1234-4123-8123-123456789abc";
const IDP = "23456789-1234-4123-8123-123456789abc";
const APP = "34567890-1234-4123-8123-123456789abc";
const AUD = "a".repeat(64);
const ISSUER = "https://synthetic-team.cloudflareaccess.com";

function fixture({
  disabledAccess = false,
  claims = 0,
  otherApps = [],
  unsafePolicy = false,
} = {}) {
  const calls = [];
  const bindings = [
    {
      name: "LSS_DEPLOYMENT_TARGET",
      type: "plain_text",
      text: "lss-backend-preview-bootstrap-v1",
    },
    ...["PUBLIC_WRITES_ENABLED", "EMAIL_ENABLED", "GIVEAWAY_ENABLED"].map(
      (name) => ({ name, type: "plain_text", text: "false" }),
    ),
    { name: "DB", type: "d1", id: DB },
  ];
  let app;
  let otp;
  const api = async (path, { method = "GET", body } = {}) => {
    calls.push({ path, method, body });
    if (path.endsWith("/settings"))
      return { bindings: structuredClone(bindings) };
    if (path.startsWith("/d1/database?")) return [{ name: TARGET, uuid: DB }];
    if (path.endsWith("/query"))
      return [
        {
          success: true,
          results: [
            {
              claims,
              giveaway: 0,
              outbox: 0,
              imports: 0,
              visits: 0,
              booking_clicks: 0,
            },
          ],
        },
      ];
    if (path === "/access/organizations") {
      if (disabledAccess) {
        const error = new Error(
          "Cloudflare Access is not enabled on this account.",
        );
        error.safe = true;
        throw error;
      }
      return { auth_domain: new URL(ISSUER).hostname };
    }
    if (path.startsWith("/access/apps?"))
      return [...otherApps, ...(app ? [app] : [])];
    if (path === "/access/identity_providers") {
      if (method === "POST") otp = { id: IDP, type: "onetimepin" };
      return method === "POST" ? otp : otp ? [otp] : [];
    }
    if (path === "/access/apps" && method === "POST") {
      app = {
        ...body,
        id: APP,
        aud: AUD,
        destinations: [{ type: "public", uri: HOST }],
      };
      return app;
    }
    if (path === `/access/apps/${APP}`) return app;
    if (path.endsWith("/policies"))
      return unsafePolicy
        ? [{ decision: "bypass", include: [{ everyone: {} }] }]
        : app.policies;
    if (path.endsWith("/secrets") && method === "PUT") {
      const index = bindings.findIndex((b) => b.name === body.name);
      if (index >= 0) bindings.splice(index, 1);
      bindings.push({ name: body.name, type: "secret_text" });
      return { name: body.name, type: "secret_text" };
    }
    throw new Error("Unexpected test request.");
  };
  return { api, calls, bindings };
}

test("setup client restricts writes to the preview, approved policy and exact secret names", async () => {
  const calls = [];
  const api = setupClient("synthetic-token", async (url, init) => {
    assert.ok(
      url.startsWith(
        `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/`,
      ),
    );
    assert.equal(init.redirect, "error");
    calls.push({ url, init });
    return Response.json({ success: true, result: {} });
  });
  await api("/access/apps", { method: "POST", body: desiredApplication(IDP) });
  await api(`/workers/scripts/${TARGET}/secrets`, {
    method: "PUT",
    body: { name: "EMAIL_USER", type: "secret_text", text: SENDER },
  });
  for (const [path, options] of [
    [
      "/workers/scripts/lss-spa-production/secrets",
      {
        method: "PUT",
        body: { name: "EMAIL_USER", type: "secret_text", text: SENDER },
      },
    ],
    [
      "/access/apps",
      {
        method: "POST",
        body: { ...desiredApplication(IDP), domain: "*.workers.dev" },
      },
    ],
    [
      "/access/apps",
      {
        method: "POST",
        body: {
          ...desiredApplication(IDP),
          policies: [{ decision: "bypass", include: [{ everyone: {} }] }],
        },
      },
    ],
    [
      `/workers/scripts/${TARGET}/secrets`,
      {
        method: "PUT",
        body: { name: "EMAIL_ENABLED", text: "true", type: "secret_text" },
      },
    ],
    ["/access/organizations", { method: "POST", body: {} }],
    [
      `/d1/database/${DB}/query`,
      { method: "POST", body: { sql: "SELECT * FROM coupon_claims" } },
    ],
  ])
    await assert.rejects(api(path, options));
  assert.equal(calls.length, 2);
});

test("disabled Access is diagnosed without publishing provider text or a credential", async () => {
  const data = {
    success: false,
    errors: [
      {
        code: 9999,
        message:
          "access.api.error.not_enabled: Access is not enabled. synthetic-token private-value",
      },
    ],
  };
  assert.equal(accessFailureReason(data), "access_not_enabled");
  const api = setupClient("synthetic-token", async () =>
    Response.json(data, { status: 403 }),
  );
  await assert.rejects(api("/access/organizations"), (error) => {
    assert.equal(error.reason, "access_not_enabled");
    assert.ok(!/synthetic-token|private-value/.test(error.message));
    return true;
  });
});

test("private preview setup creates only the intended app and preserves disabled empty state", async () => {
  const f = fixture();
  let gates = 0;
  const verify = async (issuer) => {
    assert.equal(issuer, ISSUER);
    gates++;
  };
  const result = await configurePreview(f.api, { verify });
  assert.equal(result.admin.configured, true);
  assert.equal(result.admin.humanSignInVerified, false);
  assert.equal(result.liveDomainSwitchReady, false);
  assert.equal(result.email.senderConfigured, true);
  assert.equal(result.email.passwordConfigured, false);
  assert.equal(result.email.inboxDeliveryVerified, false);
  assert.equal(gates, 2);
  validateDisabledPreview({ bindings: f.bindings });
  const created = f.calls.filter(
    (c) => c.method === "POST" && c.path.startsWith("/access"),
  );
  assert.equal(created.length, 2);
  assert.equal(created[1].body.domain, HOST);
  await configurePreview(f.api, { verify });
  assert.equal(
    f.calls.filter((c) => c.method === "POST" && c.path.startsWith("/access"))
      .length,
    2,
    "A retry must reuse the same app and provider.",
  );
});

test("Access disabled still permits the approved sender but never enables sending", async () => {
  const f = fixture({ disabledAccess: true });
  const result = await configurePreview(f.api);
  assert.equal(result.admin.configured, false);
  assert.match(result.admin.detail, /not enabled/);
  assert.equal(result.email.senderConfigured, true);
  assert.equal(result.email.sendingEnabled, false);
  assert.equal(f.calls.filter((c) => c.method === "PUT").length, 1);
});

test("existing data or an activated Worker prevents all setup writes", async () => {
  const f = fixture({ claims: 1 });
  await assert.rejects(configurePreview(f.api), /contains data/);
  assert.ok(
    !f.calls.some(
      (c) =>
        c.method === "PUT" ||
        (c.method === "POST" && c.path.startsWith("/access/")),
    ),
  );
  f.bindings.find((b) => b.name === "EMAIL_ENABLED").text = "true";
  assert.throws(
    () => validateDisabledPreview({ bindings: f.bindings }),
    /activated/,
  );
});

test("PIN creation cannot broaden another app and broad policies never configure JWT bindings", async () => {
  const other = fixture({
    otherApps: [
      { name: "unrelated", domain: "other.example.com", allowed_idps: [] },
    ],
  });
  const result = await configurePreview(other.api);
  assert.equal(result.admin.configured, false);
  assert.ok(
    !other.calls.some(
      (c) => c.method === "POST" && c.path.startsWith("/access"),
    ),
  );
  const unsafe = fixture({ unsafePolicy: true });
  const blocked = await configurePreview(unsafe.api, {
    verify: async () => assert.fail("Must not accept the policy"),
  });
  assert.equal(blocked.admin.configured, false);
  assert.ok(!unsafe.calls.some((c) => c.body?.name === "ACCESS_AUD"));
  const app = { ...desiredApplication(IDP), id: APP, aud: AUD };
  assert.throws(() =>
    validateApplication(
      app,
      [
        {
          decision: "allow",
          include: [{ email_domain: { domain: "gmail.com" } }],
        },
      ],
      IDP,
    ),
  );
});

test("an encrypted app password is transferred without appearing in the report", async () => {
  const f = fixture({ disabledAccess: true });
  const password = "abcdefgh ijklmnop";
  const report = await configurePreview(f.api, { emailPassword: password });
  assert.equal(report.email.passwordConfigured, true);
  assert.ok(!JSON.stringify(report).includes(password.replaceAll(" ", "")));
  assert.equal(
    f.calls.find((c) => c.body?.name === "EMAIL_PASS").body.text,
    "abcdefghijklmnop",
  );
});

test("Cloudflare's public URI response is accepted but public path overrides and other domains are rejected", () => {
  const app = {
    ...desiredApplication(IDP),
    id: APP,
    aud: AUD,
    destinations: [{ type: "public", uri: HOST }],
  };
  validateApplication(app, app.policies, IDP);
  for (const patch of [
    {
      destinations: [
        {
          type: "public",
          uri: HOST,
          overrides: [{ behavior: "public", path_pattern: "/api/*" }],
        },
      ],
    },
    { destinations: [{ type: "public", uri: "*.workers.dev" }] },
    { destinations: [{ type: "public", uri: `${HOST}/admin-stats` }] },
    { self_hosted_domains: [HOST, "other.example.com"] },
  ])
    assert.throws(() =>
      validateApplication({ ...app, ...patch }, app.policies, IDP),
    );
});

test("an invalid email-secret format does not hide the independent admin result", async () => {
  const f = fixture();
  const password = "invalid-synthetic-password";
  const report = await configurePreview(f.api, {
    verify: async () => {},
    emailPassword: password,
  });
  assert.equal(report.admin.configured, true);
  assert.equal(report.email.passwordRejected, true);
  assert.equal(report.email.passwordConfigured, false);
  assert.ok(!JSON.stringify(report).includes(password));
  assert.ok(!f.calls.some((c) => c.body?.name === "EMAIL_PASS"));
});

test("login verification rejects public success and redirects to an unrelated issuer", async () => {
  await assert.rejects(
    verifyLoginGate(
      ISSUER,
      async () => new Response("public"),
      async () => {},
    ),
    /did not redirect/,
  );
  await assert.rejects(
    verifyLoginGate(
      ISSUER,
      async () =>
        new Response(null, {
          status: 302,
          headers: {
            location:
              "https://wrong.cloudflareaccess.com/cdn-cgi/access/login/",
          },
        }),
      async () => {},
    ),
    /did not redirect/,
  );
  let requests = 0;
  await verifyLoginGate(ISSUER, async () => {
    requests++;
    return new Response(null, {
      status: 302,
      headers: { location: `${ISSUER}/cdn-cgi/access/login/example` },
    });
  });
  assert.equal(requests, 4);
});
