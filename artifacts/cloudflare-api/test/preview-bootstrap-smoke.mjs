import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";
import { verifyPreview } from "../scripts/preview-connection.mjs";

// Run the same post-deployment checks against the actual local Worker/D1.
// No Cloudflare credentials, remote deployment, real records, or email.
const server = createTestHarness({
  root: fileURLToPath(new URL("../../../", import.meta.url)),
  workers: [
    {
      configPath: "./wrangler.backend.jsonc",
      secrets: { EMAIL_USER: "", EMAIL_PASS: "" },
    },
  ],
});
try {
  await server.listen();
  const worker = server.getWorker();
  await worker.applyD1Migrations("DB");
  await verifyPreview((url, options) => server.fetch(url, options));
  const { DB } = await worker.getEnv();
  for (const table of [
    "coupon_claims",
    "giveaway_entries",
    "email_outbox",
    "mail_daily_limit",
    "legacy_imports",
  ])
    assert.equal(
      (await DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first())
        .count,
      0,
    );
  assert.deepEqual(
    await DB.prepare(
      "SELECT visits, booking_clicks FROM analytics_totals WHERE id = 1",
    ).first(),
    { visits: 0, booking_clicks: 0 },
  );
  console.log(
    "Preview bootstrap checks passed against workerd and local D1; no submissions or email were created.",
  );
} finally {
  await server.close();
}
