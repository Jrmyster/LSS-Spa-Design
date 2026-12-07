import test from "node:test";
import assert from "node:assert/strict";
import { productionWorker } from "../src/production-live.mjs";

test("only the exact live hostname bypasses full-site staging protection", async () => {
  const seen = [];
  const live = productionWorker(
    { fetch: async () => { seen.push("public"); return new Response("public"); } },
    { fetch: async () => { seen.push("private"); return new Response("Sign-in required", { status: 401 }); } },
  );
  for (const host of ["lss-spa-production.jaredrobertw.workers.dev", "www.lssspawellness.com", "lssspawellness.com.example.org"]) {
    for (const path of ["/", "/assets/app.js", "/api/coupons/claims"]) {
      assert.equal((await live.fetch(new Request(`https://${host}${path}`), {}, {})).status, 401);
    }
  }
  assert.equal(await (await live.fetch(new Request("https://lssspawellness.com/"), {}, {})).text(), "public");
  assert.equal(seen.filter(x => x === "public").length, 1);
});

test("scheduled delivery passes to the existing bounded outbox processor", () => {
  const event = {}, env = {}, ctx = {};
  let received;
  productionWorker({ scheduled: (...args) => { received = args; } }).scheduled(event, env, ctx);
  assert.deepEqual(received, [event, env, ctx]);
});

test("live configuration targets only the canonical domain and durable production database", async () => {
  const { readFile } = await import("node:fs/promises");
  const raw = await readFile(new URL("../../../wrangler.live.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(raw.replace(/^\/\/.*$/gm, ""));
  assert.equal(config.main, "artifacts/cloudflare-api/src/production-live.mjs");
  assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, [{pattern:"lssspawellness.com/*",zone_name:"lssspawellness.com"}]);
  assert.equal(config.d1_databases[0].database_id, "005ee16e-141d-462d-b7ff-20180c5c8ba4");
  assert.equal(config.vars.PUBLIC_WRITES_ENABLED, "true");
  assert.equal(config.vars.EMAIL_ENABLED, "true");
  assert.equal(config.vars.GIVEAWAY_ENABLED, "false");
  assert.equal(config.vars.EMAIL_DAILY_LIMIT, "100");
  assert.ok(config.vars.ACCESS_AUD && config.vars.ACCESS_TEAM_DOMAIN);
  assert.deepEqual(config.triggers.crons, ["*/5 * * * *"]);
});
