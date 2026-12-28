import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

test("private export/import helpers reject corrupt data, checksum changes and overwritten backups", () => {
  const temp = mkdtempSync(join(tmpdir(), "lss-synthetic-"));
  try {
    const data = join(temp, "runtime-data");
    const output = join(temp, "private-migration", "export");
    mkdirSync(data);
    const secretMarker = "synthetic-private@example.invalid";
    writeFileSync(
      join(data, "coupon-claims.json"),
      JSON.stringify([
        {
          id: "sample",
          name: "Synthetic Customer",
          email: secretMarker,
          coupon: "REFER20",
          claimedAt: "2026-11-01T00:00:00Z",
        },
      ]),
    );
    writeFileSync(join(data, "giveaway.json"), "[]");
    writeFileSync(
      join(data, "analytics.json"),
      JSON.stringify({ visits: 42, bookingClicks: 3 }),
    );
    const run = (name, args) =>
      spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL(`../../../scripts/${name}`, import.meta.url)),
          ...args,
        ],
        { encoding: "utf8" },
      );
    const exportArgs = [
      "--data-dir",
      data,
      "--output-dir",
      output,
      "--source-id",
      "synthetic-export",
    ];
    const exported = run("export-legacy-backend.mjs", exportArgs);
    assert.equal(exported.status, 0, exported.stderr);
    assert.ok(!exported.stdout.includes(secretMarker));
    assert.equal(JSON.parse(exported.stdout).counts.claims, 1);
    assert.equal(statSync(join(output, "manifest.json")).mode & 0o777, 0o600);
    const prepared = run("prepare-backend-import.mjs", [
      "--export-dir",
      output,
    ]);
    assert.equal(prepared.status, 0, prepared.stderr);
    assert.ok(!prepared.stdout.includes(secretMarker));
    assert.equal(statSync(join(output, "import.sql")).mode & 0o777, 0o600);
    const original = readFileSync(join(output, "coupon-claims.json"), "utf8");
    assert.notEqual(run("export-legacy-backend.mjs", exportArgs).status, 0);
    assert.equal(
      readFileSync(join(output, "coupon-claims.json"), "utf8"),
      original,
    );

    rmSync(join(output, "import.sql"));
    writeFileSync(join(output, "analytics.json"), "{}");
    const tampered = run("prepare-backend-import.mjs", [
      "--export-dir",
      output,
    ]);
    assert.notEqual(tampered.status, 0);
    assert.ok(tampered.stderr.includes("checksum"));
    assert.equal(existsSync(join(output, "import.sql")), false);

    writeFileSync(
      join(data, "coupon-claims.json"),
      `invalid JSON ${secretMarker}`,
    );
    const invalid = run("export-legacy-backend.mjs", exportArgs);
    assert.notEqual(invalid.status, 0);
    assert.ok(!invalid.stderr.includes(secretMarker));
    assert.equal(
      readFileSync(join(output, "coupon-claims.json"), "utf8"),
      original,
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
