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
