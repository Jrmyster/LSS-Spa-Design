# LSS Spa backend migration

Status: implementation on `feat/cloudflare-backend`, stacked on `feat/free-content-editor`. The isolated Cloudflare backend preview was deployed and remotely verified on December 1, 2026. This is not a completed production migration. The preservation baseline was imported and verified on December 1 at 2:36 p.m. Central: seven unique historical coupon claims and one giveaway entry. Live API signup lists were empty before and after transfer; the active Replit filesystem was not exported. Jared successfully signed into the private preview dashboard through Cloudflare Access on December 1 at 10:41 a.m. Central. The Resend preview test delivered both approved messages at 1:11 p.m. Central; Jared's Gmail inbox and SPF/DKIM/DMARC were verified. Jared subsequently confirmed that Kim can see her test notification; both approved delivery checks are complete. The existing Replit custom domain and the working Pages CMS preview remain separate.

The original Gmail SMTP blocker was verified before authentication. Resend Free was approved and configured securely instead. Its corrected HTTPS transport passed real Workers runtime checks and delivered the two existing synthetic jobs. Persistent preview writes and automatic sending remain off. The temporary test-send control was removed after execution. The single synthetic claim and two sent outbox records must never enter production. See [RESEND-SETUP.md](./RESEND-SETUP.md) for verified delivery and DNS details.

## What is replaced

| Existing Replit behavior                                   | Cloudflare replacement                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------- |
| Local JSON coupon claims and giveaway entries              | D1 tables with normalized-email uniqueness                        |
| Local JSON visit and booking-click totals                  | Atomic D1 counters; these are not Google Analytics                |
| Fire-and-forget Gmail email                                | D1 outbox, leased sends, retry limit and daily attempt budget     |
| Browser-only admin password and unprotected data endpoints | Cloudflare Access sign-in plus server verification of signed JWTs |
| Express static/API process                                 | Worker API and existing Vite static assets                        |

The existing customer-facing API paths are retained. Only `REFER20` is enabled for new claims; historical `MARCH20` and `SPRING20` records remain readable privately. The inactive giveaway stays closed. The website's original services, prices, artwork, contact links and booking destination are preserved.

The email acknowledges the requested coupon code without choosing between the existing conflicting $20 and 20% referral terms. Kim needs to settle that content discrepancy separately. No historical claim queues a new email during import.

## Isolation and access

- `wrangler.preview.jsonc` still serves the existing static editor preview. The default `wrangler.jsonc` targets the same static editor Worker for automatic branch Previews. Do not change that Worker's branch or build settings to deploy this backend.
- `wrangler.backend.jsonc` names a separate Worker and D1 database, both `lss-spa-backend-preview`. It has no custom-domain routes, cron trigger, credentials or Access audience configured.
- Submissions and email delivery default to disabled. A missing database, Access configuration or rate-limit binding rejects submissions rather than collecting unprotected customer data.
- Build the backend preview using `pnpm run build:backend-preview`. It enables the existing form and private dashboard UI for testing, excludes the Google tag and adds no-index directives. Put the entire backend preview host behind Access before enabling writes or loading any real records.
- The backend preview's form is subject to the server switches. The unchanged editor preview still disables the form entirely.
- Private data paths include `/admin-stats`, `/api/admin/*`, `/api/coupons/claims`, `/api/giveaway/entries` and `/api/analytics/stats`. Configure one Access application covering those paths for production, or the entire host for private staging. Allow only the specifically authorized owner accounts; do not use an everyone/bypass policy.
- Set `ACCESS_TEAM_DOMAIN` to the exact `https://TEAM.cloudflareaccess.com` issuer and `ACCESS_AUD` to that application's audience. These are configuration, not passwords. A supplied identity header is never sufficient: the Worker verifies the JWT signature, issuer, audience, expiry and human identity.
- Keep preview and production databases and Access applications separate. Do not promote a database containing synthetic test records into production.

## Local verification

Use Node 24 and the pinned pnpm 10.34.9 version.

```sh
pnpm install --frozen-lockfile
pnpm run test:backend
pnpm run check:content
node --test scripts/site-content.test.mjs
env -u PORT -u BASE_PATH -u REPL_ID pnpm run build
pnpm --filter @workspace/cloudflare-api exec wrangler --cwd ../.. deploy --dry-run
pnpm run deploy:backend-preview --dry-run
pnpm run test:backend-runtime
pnpm run check:production
```

The unit/integration tests use synthetic contacts and mock email transport. The runtime test uses Wrangler's actual workerd runtime, isolated local D1 and rate-limit bindings, applies the migration and exercises the real Worker and static assets. It does not deploy or send email. A local `Request.cf` lookup may fall back to a placeholder in a restricted network; the assertions still run against workerd.

GitHub's backend checks repeat the same checks. Passing local/CI tests is not proof of a successful remote deployment, delivered email or Google Analytics receipt.

## Remote preview setup

The repository now has a working GitHub Actions connection to Jared's Cloudflare account. The token stays encrypted in GitHub and is injected only into the deployment/check step. Local Wrangler remains unauthenticated. Do not request passwords in chat or repeatedly ask for the same Chrome extension setup.

Jared authorized the connection and saved the token. The successful [connection job](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46578562248/job/142734944065) created/reused only an empty preview D1 database, deployed with collection/email off, and verified the deployed result. It does not need another Cloudflare dashboard build configuration and does not activate the live site. Follow [CLOUDFLARE-CONNECTION.md](./CLOUDFLARE-CONNECTION.md) for the verified status and the next Access, email and data checks.

### Build command compatibility

Cloudflare builds `de33d18e-24ba-40bb-9959-28bd434985a7` and `85bd2621-1151-453b-89a3-23f614612b28` failed because they ran `pnpm run build`. The former recursive workspace command tried to build `artifacts/mockup-sandbox`, which requires Replit's `PORT` environment variable. Dependency installation and all TypeScript checks passed; the ignored `workerd` install-script warning was not the stopping error.

The default `build` command now typechecks the workspace and builds only the LSS website and Express API. The optional mockup sandbox remains available through `pnpm run build:workspace` with its own environment configured. CI runs the exact default build with `PORT`, `BASE_PATH` and `REPL_ID` unset, then builds the isolated backend preview. This fixes the reported missing-PORT failure in the repository even if the CI command is still `pnpm run build`; it does not change Cloudflare's saved settings or guarantee its later deploy command is correct.

The next supplied log, build `7ecdfcc4-2e79-486d-8f2f-7dbecc38df29`, confirmed that the fixed default build succeeds in Cloudflare. Its separate deployment step ran `npx wrangler preview` without a config argument and failed because no default configuration supplied a `previews` block.

The repository now includes `wrangler.jsonc` for that exact default command. It names the existing `lss-spa-design` Worker, builds editor-preview assets, rejects all API requests through the existing static preview Worker, and includes the required empty `previews` block. Assets and compatibility settings stay at the top level. It has no D1 database, email credentials, custom-domain routes or backend bindings. The old explicit `wrangler.preview.jsonc` deployment continues to work independently. Local/CI dry runs validate default config discovery, asset rebuilding and bundling; the `wrangler preview` CLI has no dry-run option, so remote branch-preview creation must still be verified from Cloudflare's actual result.

Workers Builds stores its CI command in the dashboard/API, separately from Wrangler's `build.command`. For the existing `lss-spa-design` Worker, `pnpm run build:editor-preview` is the more focused build command, while `pnpm run build` is now compatible. The existing editor preview's production branch remains `feat/free-content-editor`, with deploy command `npx wrangler deploy --config wrangler.preview.jsonc`. Its branch Preview command can remain `npx wrangler preview`, which now finds the default `wrangler.jsonc`. Do not target `wrangler.backend.jsonc` from this differently named Worker.

The backend should be connected as a **separate Worker** with these settings:

| Setting                               | Backend preview value                                      |
| ------------------------------------- | ---------------------------------------------------------- |
| Worker name                           | `lss-spa-backend-preview`                                  |
| Repository                            | `Jrmyster/LSS-Spa-Design`                                  |
| Production branch in this test Worker | `feat/cloudflare-backend`                                  |
| Root directory                        | `/`                                                        |
| Build command                         | Leave blank; the deploy command builds the backend preview |
| Deploy command                        | `pnpm run deploy:backend-preview`                          |

The repository's deploy command uses its pinned Wrangler version and explicitly selects `wrangler.backend.jsonc`. That configuration runs `pnpm -w run build:backend-preview` before deployment, so it finds the workspace-root script even when Wrangler starts in the API package and cannot accidentally reuse a production or editor-only website build. Leaving the CI build command blank avoids building twice. A standalone CI build can instead use `pnpm run build:backend-preview`; the default root build is compatible but does extra work and produces production assets that the deploy hook must replace. Local/CI validation uses `pnpm run deploy:backend-preview --dry-run` and never changes a remote Worker.

Official explanations: [Workers Builds sources of truth](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#sources-of-truth) and [Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/). The repository fixes make the default build and Preview configuration usable without another dashboard command change.

1. Create the separate D1 preview database on the existing free plan, record its ID, and add that `database_id` to the `DB` binding in `wrangler.backend.jsonc`. Wrangler also supports provisioning an omitted ID on deploy, but explicit creation makes the target reviewable. Confirm the target account before doing either.
2. Apply the schema, build the private preview and deploy the separate Worker. Keep the default switches off:

   ```sh
   pnpm --filter @workspace/cloudflare-api exec wrangler d1 migrations apply DB --remote --config ../../wrangler.backend.jsonc
   pnpm run deploy:backend-preview
   ```

3. Configure Access for the entire backend preview hostname, with approved owner emails only. Verify an incognito request cannot reach the test site and an authorized sign-in can. Save the issuer and audience in the backend configuration. Test the Worker also rejects missing/forged JWTs, including through alternate Worker URLs.
4. The existing sender account and Gmail app password were transferred directly into encrypted Cloudflare **secrets** `EMAIL_USER` and `EMAIL_PASS`. Do not repeat credential setup to fix the verified network denial. A supported alternative email transport must be configured and tested within Jared's zero-cost requirement. Never use plaintext vars, command-line values, screenshots or repository files for credentials.
5. Enable preview writes, leaving email disabled while synthetic-data checks run. Check a valid claim, repeat claim, validation failure, visit, booking click, and the authorized dashboard. Confirm legacy private endpoints return 401 without a valid assertion. Database counts must match.
6. With permission for a real test to the chosen recipient and Kim's existing business inbox, enable email and submit one new test claim. Confirm the customer confirmation and Kim's notification actually arrive; queued or `sent` status alone is insufficient evidence of inbox delivery. The selected provider is Resend over HTTPS using the verified sending subdomain; the legacy Gmail transport remains available only when explicitly selected. A configured key or successful build alone is not evidence of delivery.
7. Add a five-minute retry schedule, `"triggers": { "crons": ["*/5 * * * *"] }`, when delivery is ready. Test a scheduled run and an intentionally failed/recovered send in staging. Check `/api/admin/email-status` for pending/dead jobs.

The email attempt budget defaults to 100 per UTC day, with at most two sends per invocation and five attempts per job. A successful claim usually queues two messages. Budget-limited messages wait until the following UTC day. SMTP delivery is at least once: a crash after Gmail accepts a message but before the database records success can cause a duplicate retry. A stable Message-ID helps identification but does not guarantee deduplication. Dead jobs require investigation and a deliberate retry; they are not silently deleted.

## Export the authoritative Replit data

The API reads `data` relative to its **running process's working directory**. There are multiple checked-in `data` snapshots. None is evidence of current live data, and they must not be imported as authoritative customer records.

Before final export, arrange a short, approved maintenance window that stops writes on the old backend. Determine the active deployment process's working directory and preserve the actual runtime filesystem. Stopping/redeploying an ephemeral Replit deployment could itself lose JSON data, so obtain and check a private backup before any destructive runtime action. Do not assume the Replit development workspace contains the deployment's files.

Copy the export helper and its import-validator dependency into an accessible runtime workspace without replacing the live app. Run with the confirmed absolute data directory:

```sh
node scripts/export-legacy-backend.mjs \
  --data-dir /CONFIRMED/RUNTIME/data \
  --output-dir private-migration/final-export \
  --source-id lss-final-UNIQUE-DATE
```

The exporter requires `coupon-claims.json`, `giveaway.json` and `analytics.json`. A missing or invalid file stops the export; do not silently invent empty data. It validates records, produces a checksum manifest and prints counts only. It writes private files with restricted permissions and refuses to overwrite an existing backup.

Transfer the export privately to the migration operator. Never commit it, attach it to a public PR, put it under public assets, or paste customer records into logs/chat. `private-migration` is Git-ignored, but already-tracked historical snapshots are unaffected by ignore rules. Review the old repository snapshots and any actual exposure separately; this migration does not erase existing Git history or protect the still-running old Express endpoints.

Prepare SQL with the checked export:

```sh
node scripts/prepare-backend-import.mjs --export-dir private-migration/final-export
```

The importer verifies checksums and validates names, emails, dates, IDs and non-negative counters. It normalizes emails and preserves the earliest duplicate email/coupon claim. It stops for conflicting IDs instead of silently dropping unrelated records. The manifest records duplicate counts for reconciliation. Generated SQL is private and intentionally queues no historical emails.

## Production cutover — requires Jared's approval

The production target is prepared in `wrangler.production.jsonc`, but has not been deployed. It names a separate Worker/database, `lss-spa-production`, with the verified production database ID recorded, but no live-domain routes, Access configuration, email credentials or retry schedule. Collection and email remain off. `pnpm run check:production` only bundles with Wrangler's dry-run mode and exercises the configuration with isolated local D1; it cannot publish, change DNS, send email or import live records.

The explicit `cloudflare-production` build mode uses `/` for asset URLs even in GitHub Actions or when an old GitHub Pages `BASE_PATH` is present. It retains the existing Google tag once and uses the normal public robots/sitemap files. The runtime check verifies that script/CSS paths return actual assets, public pages have no preview no-index header, private routes deny access, and submissions/counters remain disabled before activation. Fetching HTML in that test does not execute Analytics or prove event receipt.

1. Complete staging checks, confirm the intended production email sender and offer terms, and resolve the known website/menu discrepancies separately. Do not merge this branch alone into old `main`: it depends on the editor/source-recovery branches.
2. The separate production D1 database and preservation baseline are now created and verified (see result below). Reuse that exact database; do not create an empty replacement. Keep writes and email off. Use the existing site production build at base `/`. Production retains the original Google tag in `artifacts/lss-spa/index.html`; verify exactly one loaded tag. Do not carry preview robots directives into production. Protect the temporary production hostname with Access while pre-launch checks run.
3. Protect production admin paths with the production Access application before enabling collection. Verify the direct Worker endpoint cannot bypass JWT checks. Keep the live site on Replit while this is tested.
4. After the approved old-backend write freeze and final private export, apply schema and import into the **production** D1 database. Pass the real production config and absolute private SQL path to `wrangler d1 execute DB --remote --file ...`. Do not run the preview command against production by accident.
5. Compare normalized claim counts, coupon totals, giveaway counts and both counters against the manifest; privately compare representative IDs/timestamps. Verify the outbox is empty. The import is resumable and recorded by source ID, but it is not a single transaction across the whole file. On failure, keep writes off, correct the issue and rerun the same checked import.
6. The import uses `MAX` for cumulative counters and a source ledger, not addition. This prevents retry double-counting but requires a frozen old source and an unused new production database. It is not a synchronization system for two active backends.
7. Only after Jared approves the specific cutover, attach/change the live domain, enable the already-tested production backend/email/retry trigger, and check booking/contact links and one authorized test claim from the custom domain. Reconcile any remaining old-endpoint submissions during DNS propagation; keep old writes frozen so they cannot silently diverge.
8. Verify actual email receipt, admin sign-in, private data denial, D1 persistence and counters. Verify a test visit in the Analytics property's Realtime report separately. Finding the Google tag or a local visit count is not proof Google receives events.

## Connect Kim's saves to the live site

After the tested migration is approved, create a dedicated `production` branch from the reviewed combined source, not from the old `main`. Configure the separate `lss-spa-production` Worker's Git integration to build that branch with root `/`; its deploy command should explicitly use `wrangler.production.jsonc`. Its build hook runs `pnpm -w run build:production`, including content validation. Keep the editor and backend previews separate.

Update Kim's Pages CMS link to that production branch only when its deployment is ready for live changes. The intended routine is one Pages CMS save → one Git commit → a successful Cloudflare production build → the changed content on `lssspawellness.com`. Test this from Kim's own accepted collaborator account using one approved small change, then verify the custom domain and mobile view. Free collaborator access is not limited to a single branch, so the correct saved editor link and clear branch instructions matter.

No production branch, automatic live publishing connection or live-domain route has been created by these preparation steps. Kim's current editor link continues to update the existing preview.

## Rollback and cost boundaries

Keep the Replit deployment, private final export and pre-cutover DNS/deployment values until the live migration is accepted. If rollback is needed, freeze new writes, export the new D1 database privately, and reconcile any new claims before re-enabling the old backend. Restoring DNS alone would otherwise strand new records or cause repeat notifications. Keep evidence of which email jobs actually sent.

The design uses Workers, D1 and Access rather than a paid Replit editor subscription. It does not purchase a plan or guarantee unlimited free usage. Cloudflare's published D1 free allowance currently includes 5 million rows read/day, 100,000 rows written/day and 5 GB storage; free-tier limit breaches can reject queries. Workers execution/request limits and Resend Free quotas also apply. Rate limits are approximate per Cloudflare location, not a global abuse-proof quota. Confirm actual account plans and usage before launch, and get approval before any upgrade. Domain renewal remains a separate expense.

Do not cancel Replit until the custom domain, database transfer, real delivery and recovery path have all been verified and Jared approves cancellation.

References: [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 free-tier behavior](https://developers.cloudflare.com/d1/reference/faq/), [Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [Worker rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [Nodemailer](https://github.com/nodemailer/nodemailer).

## December 1 preservation import

Jared asked to finish the data migration. His clarification about a test referred to Kim's email, not the March signup history. Both historical snapshots are therefore preserved as potentially real records. Reconciliation found five identical overlapping claim IDs, seven unique claims in total and one giveaway entry, with no conflicting IDs or identities. Historical counters are preserved using their maximums (182 visits and two booking clicks), not summed or described as verified current traffic.

The explicitly triggered `[data-migration]` workflow prepares a separate `lss-spa-production` D1 database without deploying or binding a Worker. It checks the historical files against `scripts/legacy-snapshot-manifest.json`, requires the live API lists still to be empty, validates every record locally in SQLite, and verifies every imported field against D1 after transfer. The live APIs can mask file-read errors, so this is a preservation baseline of all available records, not a claimed export of the running Replit filesystem. A final old-source/delta check is still required at the approved domain cutover.

An existing production Worker or an unowned/conflicting target database stops the job. The matching import can resume after interruption without overwriting changed records. The one synthetic Cloudflare preview claim is not a source. The production outbox and email-attempt tables must remain empty. The workflow prints only aggregate counts, a whole-source checksum, database identity and verification flags; no contact details or credentials are emitted. The private checkpoint ZIP remains the recovery copy of both original snapshots.

Local and GitHub verification passed all 62 backend tests, including reconciliation, interruption recovery, idempotence, unknown-target refusal and detection of mismatched content despite matching counts. Both backend CI runs and the editor checks passed, including the real Workers runtime and production dry-run checks.

**Remote transfer completed December 1 at 2:36 p.m. Central:** [verified migration job](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46739350069/job/142972886780), commit `8f76629d4ec9fb90042819be96b651d4e7cdcccc`. The database is `lss-spa-production`, ID `005ee16e-141d-462d-b7ff-20180c5c8ba4`. D1 contains exactly seven claims, one giveaway entry, 182 historical visits and two historical booking clicks. Every imported record field matched the reconciled source. The outbox and email-attempt tables are empty. No preview test record was copied.

Whole-source checksum: `fa200d90eed07915394e8c12a95762cd7f74f1ec341605fb77d49bb0ed061f2f`. The recovery package passed its checksums and restored into isolated SQLite with seven claims, one giveaway entry and an empty outbox. The original snapshots remain preserved separately.

The live API lists remained empty before and after this import, with two visits and zero booking clicks at both checks. These current counters were not substituted for the historical maximums. No Worker was deployed or bound to the database, no domain or Replit setting changed, and no email was queued or sent. The baseline transfer is complete; the final old-backend write freeze/delta reconciliation and production activation remain part of the separately approved live-domain cutover.
