import assert from "node:assert/strict";
import { readFile, writeFile, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { validateContext, previewConfig } from "./preview-connection.mjs";
import { COUNTS_SQL } from "./migration-readiness.mjs";
import { validateDisabledPreview, verifyLoginGate } from "./preview-setup.mjs";
import {
  emailCheckClient,
  validateBindings,
  database,
  query,
  accessGate,
  SETTINGS,
} from "./preview-email-check.mjs";

export function updateConfig(config, id) {
  const result = previewConfig(config, id);
  result.vars.EMAIL_DAILY_LIMIT = "2";
  result.secrets = {
    required: ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD", "EMAIL_USER", "EMAIL_PASS"],
  };
  return result;
}

export async function updatePreview(
  api,
  config,
  deploy,
  verify = verifyLoginGate,
) {
  const before = await api(SETTINGS);
  validateBindings(before);
  validateDisabledPreview(before);
  const id = await database(api, before);
  const baseline = await query(api, id, COUNTS_SQL);
  const issuer = await accessGate(api, verify);
  const generated = updateConfig(config, id);
  // No schema migration, data mutation, Access write or credential rotation.
  // Wrangler preserves existing secret bindings and requires all four names.
  await deploy(generated);
  const after = await api(SETTINGS);
  validateBindings(after);
  validateDisabledPreview(after);
  assert.equal(await database(api, after), id);
  assert.deepEqual(
    await query(api, id, COUNTS_SQL),
    baseline,
    "Preview data changed during deployment.",
  );
  await verify(issuer);
  return {
    deployed: true,
    dataUnchanged: true,
    sendingEnabled: false,
    writesEnabled: false,
    liveDomainSwitchReady: false,
  };
}

async function main() {
  validateContext(process.env);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const config = JSON.parse(
    await readFile(resolve(root, "wrangler.backend.jsonc"), "utf8"),
  );
  const generatedPath = resolve(root, ".wrangler.backend-ci.json");
  const result = await updatePreview(
    emailCheckClient(process.env.CLOUDFLARE_API_TOKEN),
    config,
    async (generated) => {
      await writeFile(generatedPath, JSON.stringify(generated), {
        mode: 0o600,
        flag: "wx",
      });
      try {
        const child = spawnSync(
          "pnpm",
          [
            "--filter",
            "@workspace/cloudflare-api",
            "exec",
            "wrangler",
            "deploy",
            "--config",
            generatedPath,
          ],
          {
            cwd: root,
            env: {
              ...process.env,
              WRANGLER_LOG: "info",
              WRANGLER_SEND_METRICS: "false",
            },
            stdio: "inherit",
            timeout: 300000,
          },
        );
        assert.ok(
          !child.error && child.status === 0,
          "The private preview update did not finish successfully.",
        );
      } finally {
        await rm(generatedPath, { force: true });
      }
    },
  );
  console.log(JSON.stringify(result));
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error(
      "The private preview update stopped; inspect the verified checks and deployment status.",
    );
    process.exitCode = 1;
  });
