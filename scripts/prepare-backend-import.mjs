import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { buildLegacyImport } from "../artifacts/cloudflare-api/src/import-legacy.mjs";

try {
  const { values } = parseArgs({
    options: { "export-dir": { type: "string" } },
  });
  if (!values["export-dir"])
    throw new Error("Required: --export-dir private-migration/export");
  const dir = path.resolve(values["export-dir"]);
  if (!dir.split(path.sep).includes("private-migration"))
    throw new Error("Keep exports inside a private-migration directory.");
  let manifest;
  try {
    manifest = JSON.parse(
      fs.readFileSync(path.join(dir, "manifest.json"), "utf8"),
    );
  } catch {
    throw new Error("Missing or invalid export manifest.");
  }
  const names = ["coupon-claims.json", "giveaway.json", "analytics.json"];
  const data = names.map((name) => {
    const bytes = fs.readFileSync(path.join(dir, name));
    if (
      createHash("sha256").update(bytes).digest("hex") !==
      manifest.sha256?.[name]
    )
      throw new Error(`Export checksum failed for ${name}.`);
    try {
      return JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error(`Invalid JSON in ${name}. The import was stopped.`);
    }
  });
  const result = buildLegacyImport({
    claims: data[0],
    giveaway: data[1],
    analytics: data[2],
    sourceId: manifest.sourceId,
  });
  fs.writeFileSync(path.join(dir, "import.sql"), result.sql, {
    mode: 0o600,
    flag: "wx",
  });
  console.log(JSON.stringify({ prepared: true, counts: result.counts }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
