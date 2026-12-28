import test from "node:test";
import assert from "node:assert/strict";
import {
  readinessClient,
  inspectReadiness,
  COUNTS_SQL,
} from "../scripts/migration-readiness.mjs";
import { ACCOUNT, TARGET } from "../scripts/preview-connection.mjs";
const ID = "12345678-1234-4123-8123-123456789abc";

test("readiness permits only exact reads and the fixed aggregate query", async () => {
  const calls = [];
  const api = readinessClient("synthetic-token", async (url, init) => {
    calls.push({ url, init });
    assert.ok(
      url.startsWith(
        `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/`,
      ),
    );
    assert.equal(init.redirect, "error");
    return Response.json({ success: true, result: [] });
  });
  await api("/access/organizations");
  await api(`/d1/database/${ID}/query`, COUNTS_SQL);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[1].init.method, "POST");
  for (const path of [
    "/access/apps",
    "/workers/scripts/lss-spa-design/settings",
    "/access/../tokens",
    "/zones",
    "/workers/scripts/x/secrets",
  ])
    await assert.rejects(api(path));
  await assert.rejects(
    api(`/d1/database/${ID}/query`, "SELECT * FROM coupon_claims"),
  );
  await assert.rejects(
    api(`/d1/database/${ID}/query`, "DELETE FROM coupon_claims"),
  );
  assert.equal(calls.length, 2);
});

test("missing Access permission is reported while other independent checks finish", async () => {
  const report = await inspectReadiness(async (path, sql) => {
    if (path.startsWith("/access/"))
      throw new Error("HTTP 403; API codes 10000");
    if (path.endsWith("/settings"))
      return { bindings: [{ name: "EMAIL_PASS", type: "secret_text" }] };
    if (path.includes("?name=")) return [{ name: TARGET, uuid: ID }];
    assert.equal(sql, COUNTS_SQL);
    return [
      {
        success: true,
        results: [
          {
            claims: 0,
            giveaway: 0,
            outbox: 0,
            imports: 0,
            visits: 0,
            booking_clicks: 0,
          },
        ],
      },
    ];
  });
  assert.equal(report.database.checked, true);
  assert.equal(report.workerSettings.emailPasswordSecretPresent, true);
  assert.equal(report.workerSettings.emailUserSecretPresent, false);
  assert.equal(report.accessOrganization.checked, false);
  assert.match(report.accessOrganization.detail, /403/);
  assert.equal(report.liveDomainSwitchReady, false);
});

test("provider text and unexpected response contents never appear in the report", async () => {
  const api = readinessClient("synthetic-token", async () =>
    Response.json(
      {
        success: false,
        errors: [{ code: 10000, message: "synthetic-token private-customer" }],
      },
      { status: 403 },
    ),
  );
  const report = await inspectReadiness(api);
  assert.ok(!/synthetic-token|private-customer/.test(JSON.stringify(report)));
  const malformed = await inspectReadiness(async () => {
    throw new Error("private-customer");
  });
  assert.ok(!JSON.stringify(malformed).includes("private-customer"));
});
