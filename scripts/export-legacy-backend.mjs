import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { buildLegacyImport } from "../artifacts/cloudflare-api/src/import-legacy.mjs";

// Run inside the existing Replit deployment with the API process's actual
// working-directory/data path. Repository snapshots are not the live database.
try {
  const { values } = parseArgs({
    options: {
      "data-dir": { type: "string" },
      "output-dir": { type: "string" },
      "source-id": { type: "string" },
    },
  });
  if (!values["data-dir"] || !values["output-dir"] || !values["source-id"])
    throw new Error(
      "Required: --data-dir /actual/runtime/data --output-dir private-migration/export --source-id unique-cutover-id",
    );
  const names = ["coupon-claims.json", "giveaway.json", "analytics.json"];
  const buffers = names.map((name) =>
    fs.readFileSync(path.join(values["data-dir"], name)),
  );
  const [claims, giveaway, analytics] = buffers.map((buffer, index) => {
    try {
      return JSON.parse(buffer.toString("utf8"));
    } catch {
      throw new Error(
        `Invalid JSON in ${names[index]}. The export was stopped.`,
      );
    }
  });
  const checked = buildLegacyImport({
    claims,
    giveaway,
    analytics,
    sourceId: values["source-id"],
  });
  const output = path.resolve(values["output-dir"]);
  if (!output.split(path.sep).includes("private-migration"))
    throw new Error(
      "Output must be inside a private-migration directory, which is excluded from Git.",
    );
  if (fs.existsSync(output) && fs.readdirSync(output).length)
    throw new Error(
      "Use a new, empty export directory. Existing backups will not be overwritten.",
    );
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  const files = {};
  names.forEach((name, index) => {
    fs.writeFileSync(path.join(output, name), buffers[index], {
      mode: 0o600,
      flag: "wx",
    });
    files[name] = createHash("sha256").update(buffers[index]).digest("hex");
  });
  fs.writeFileSync(
    path.join(output, "manifest.json"),
    JSON.stringify(
      {
        sourceId: values["source-id"],
        exportedAt: new Date().toISOString(),
        counts: checked.counts,
        sha256: files,
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600, flag: "wx" },
  );
  console.log(JSON.stringify({ exported: true, counts: checked.counts }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
