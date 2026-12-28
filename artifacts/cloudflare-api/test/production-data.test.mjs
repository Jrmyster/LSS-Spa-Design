import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { schema } from "./helpers.mjs";
import {
  reconcile,
  planImport,
  importBaseline,
  readLive,
  TARGET,
} from "../scripts/migrate-production-data.mjs";

const claim = {
  id: "old-claim",
  name: "Synthetic Customer",
  email: "synthetic@example.invalid",
  coupon: "MARCH20",
  claimedAt: "2026-03-31T08:00:00Z",
};
const entry = {
  id: "old-entry",
  name: "Synthetic Entry",
  email: "entry@example.invalid",
  enteredAt: "2026-03-31T09:00:00Z",
};
const first = {
  claims: [claim],
  giveaway: [],
  analytics: { visits: 182, bookingClicks: 0 },
};
const second = {
  claims: [claim],
  giveaway: [entry],
  analytics: { visits: 126, bookingClicks: 2 },
};
const plan = () => planImport([first, second], schema);
function cloud() {
  const db = new DatabaseSync(":memory:");
  let exists = false;
  const calls = [];
  const database = {
    name: TARGET,
    uuid: "00000000-0000-4000-8000-000000000012",
  };
  const api = async (path, options = {}) => {
    calls.push({ path, method: options.method || "GET" });
    if (path === `/workers/scripts/${TARGET}/settings`) return null;
    if (path === `/d1/database?name=${TARGET}&per_page=100`)
      return exists ? [database] : [];
    if (path === "/d1/database") {
      assert.equal(options.method, "POST");
      assert.equal(options.body.name, TARGET);
      exists = true;
      return database;
    }
    assert.equal(path, `/d1/database/${database.uuid}/query`);
    const sql = options.body.sql;
    let results = [];
    if (/^SELECT /i.test(sql.trim())) results = db.prepare(sql).all();
    else db.exec(sql);
    return JSON.parse(JSON.stringify([{ success: true, results }]));
  };
  return {
    db,
    api,
    calls,
    makeExisting: () => {
      exists = true;
    },
  };
}

test("reconciliation preserves union and highest counters, never sums overlapping snapshots", () => {
  const result = reconcile([first, second]);
  assert.equal(result.claims.length, 1);
  assert.equal(result.giveaway.length, 1);
  assert.deepEqual(result.analytics, { visits: 182, bookingClicks: 2 });
  assert.throws(
    () =>
      reconcile([
        first,
        { ...second, claims: [{ ...claim, name: "Conflicting name" }] },
      ]),
    /CONFLICTING_SOURCE_ID/,
  );
  assert.throws(
    () =>
      reconcile([
        first,
        { ...second, claims: [{ ...claim, id: "different-id" }] },
      ]),
    /CONFLICTING_SOURCE_IDENTITY/,
  );
});

test("complete row verification, no email, and idempotent remote baseline import", async () => {
  const c = cloud();
  try {
    const p = plan();
    const before = await importBaseline(c.api, p, schema);
    const after = await importBaseline(c.api, p, schema);
    assert.deepEqual(after, before);
    assert.deepEqual(before.counts, {
      claims: 1,
      giveaway: 1,
      outbox: 0,
      mail_days: 0,
      visits: 182,
      booking_clicks: 2,
    });
    assert.equal(before.recordComparisonPassed, true);
    assert.ok(!JSON.stringify(before).includes(claim.email));
    assert.equal(
      c.calls.filter((x) => x.path === "/d1/database" && x.method === "POST")
        .length,
      1,
    );
    assert.ok(
      c.calls.every((x) => x.method === "GET" || x.path.startsWith("/d1/")),
    );
  } finally {
    c.db.close();
  }
});

test("interrupted import resumes only its matching ownership ledger and records", async () => {
  const c = cloud();
  try {
    const p = plan();
    let interrupted = false;
    const failOnce = async (path, options) => {
      if (!interrupted && options?.body?.sql === p.sql) {
        interrupted = true;
        throw new Error("synthetic interruption");
      }
      return c.api(path, options);
    };
    await assert.rejects(
      importBaseline(failOnce, p, schema),
      /synthetic interruption/,
    );
    assert.equal((await importBaseline(c.api, p, schema)).counts.claims, 1);
    c.db.exec("UPDATE coupon_claims SET name = 'Unexpected change'");
    await assert.rejects(
      importBaseline(c.api, p, schema),
      /TARGET_RECORD_CONFLICT/,
    );
    assert.equal(
      c.db.prepare("SELECT name FROM coupon_claims").get().name,
      "Unexpected change",
    );
  } finally {
    c.db.close();
  }
});

test("existing unowned databases and deployed production Workers are not modified", async () => {
  const c = cloud();
  try {
    c.makeExisting();
    await assert.rejects(
      importBaseline(c.api, plan(), schema),
      /UNOWNED_EXISTING_DATABASE/,
    );
    assert.equal(
      c.db
        .prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'")
        .get().n,
      0,
    );
    const count = c.calls.length;
    await assert.rejects(
      importBaseline(async () => ({ bindings: [] }), plan(), schema),
      /PRODUCTION_WORKER_ALREADY_EXISTS/,
    );
    assert.equal(c.calls.length, count);
  } finally {
    c.db.close();
  }
});

test("verification detects wrong content even with correct counts", async () => {
  const c = cloud();
  try {
    const p = plan();
    const corrupt = async (path, options) => {
      const result = await c.api(path, options);
      if (options?.body?.sql === p.sql)
        c.db.exec("UPDATE coupon_claims SET name='Wrong name'");
      return result;
    };
    await assert.rejects(
      importBaseline(corrupt, p, schema),
      /POST_IMPORT_ROW_MISMATCH/,
    );
  } finally {
    c.db.close();
  }
});

test("live source uses read-only HTTPS and stops for new records, HTML or invalid counters", async () => {
  const responses = [
    { count: 0, claims: [] },
    { count: 0, entries: [] },
    { visits: 0, bookingClicks: 0 },
  ];
  const fake = (values) => {
    let i = 0;
    return async (url, init) => {
      assert.ok(url.startsWith("https://lssspawellness.com/api/"));
      assert.equal(init.redirect, "error");
      assert.equal(init.method, undefined);
      return Response.json(values[i++]);
    };
  };
  assert.deepEqual((await readLive(fake(responses))).analytics, {
    visits: 0,
    bookingClicks: 0,
  });
  await assert.rejects(
    readLive(fake([{ count: 1, claims: [claim] }, ...responses.slice(1)])),
    /NEW_LIVE_RECORDS_REQUIRE_PRIVATE_BACKUP/,
  );
  await assert.rejects(
    readLive(
      fake([...responses.slice(0, 2), { visits: -1, bookingClicks: 0 }]),
    ),
    /INVALID_LIVE_COUNTERS/,
  );
  await assert.rejects(
    readLive(
      async () =>
        new Response("login", { headers: { "content-type": "text/html" } }),
    ),
    /LIVE_SOURCE_UNAVAILABLE/,
  );
});
