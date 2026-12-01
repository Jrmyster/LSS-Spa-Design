# Connect the LSS Spa backend preview

The GitHub connection succeeded on December 1, 2026 at 8:58 a.m. Central: [verified deployment job](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46578562248/job/142734944065). The separate [backend preview](https://lss-spa-backend-preview.jaredrobertw.workers.dev/) passed remote health, private-route, disabled-submission and empty-database checks. The existing live Replit site and Kim's working Pages CMS preview remain separate. Jared’s private admin sign-in was verified on December 1 at 10:41 a.m. Central. Both approved Resend test messages were delivered, and Jared has confirmed that Kim can see her notification. The available historical data baseline has since been imported and verified in a separate production D1 database; see BACKEND-MIGRATION.md. Kim’s own editor/sign-in check, the final cutover data check and the live-domain switch remain pending.

## One-time owner step

This initial token setup has been completed. The instructions below are retained for credential replacement; do not create another token merely to repeat the completed connection.

1. Open [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens). Select **Create Token → Create Custom Token**. Name it **LSS Spa GitHub backend preview**.
2. Add only these account permissions:

   | Scope   | Permission      | Access |
   | ------- | --------------- | ------ |
   | Account | Workers Scripts | Edit   |
   | Account | D1              | Edit   |

3. Under **Account Resources**, select **Include → Specific account** and choose the account used for LSS Spa: `47ca22160e0b6b6e04a019a37c5b012b`. Do not select all accounts. No Zone, DNS, billing, membership, or token-management permissions are needed. Use a 30-day expiration for this migration connection; do not restrict it to your home IP because the job runs on GitHub's runners.
4. Continue to the summary, review, and create the token. Copy its value directly into [GitHub's LSS Spa Actions secrets](https://github.com/Jrmyster/LSS-Spa-Design/settings/secrets/actions/new). Set **Name** to `CLOUDFLARE_API_TOKEN`, paste the token into **Secret**, then select **Add secret**. Never paste the token into a chat, source file, issue, or screenshot. GitHub will not show the value again.
5. Tell Jared's setup chat **“The GitHub secret is saved.”** The failed **Connect Cloudflare backend preview** job can then be re-run. Or open [the backend workflow](https://github.com/Jrmyster/LSS-Spa-Design/actions/workflows/backend-checks.yml), select the latest **push** run on `feat/cloudflare-backend`, and choose **Re-run failed jobs**. Do not re-run the pull-request run: it intentionally has no deployment job.

The account ID is already fixed in the workflow; a second secret is not needed. Cloudflare calls these permissions `Workers Scripts Write` and `D1 Write` in its API reference. Their dashboard **Edit** access includes the read/list operations needed to check existing resources. This token has those permissions across the selected account's Workers and D1 resources, not merely one named Worker; the checked-in deployment job additionally restricts its target to the dedicated LSS preview. Revoke the token after migration or if it is exposed. Removing the GitHub secret also stops future jobs from using it.

## What the authorized connection does

The initial bootstrap described below has completed. The workflow has advanced beyond **Configure private preview sign-in and sender**. Setup now requires an explicit `[preview-setup]` owner-branch commit marker; ordinary pushes perform read-only checks. It no longer republishes the bootstrap on each push. The original bootstrap script remains available as a record of that stage and refuses to overwrite a preview once Access or email secrets are present. Later application-code deployment must preserve and verify the configured Access bindings and secrets.

After all backend/content/runtime/production dry-run checks pass, a push on `feat/cloudflare-backend` can run the connection job. Pull-request jobs never receive this credential. Dependency installation and the frontend build happen before the deployment step receives the token.

The job checks the fixed account and its existing `jaredrobertw.workers.dev` subdomain, then creates or reuses only the named `lss-spa-backend-preview` D1 database. It stops if that database contains records or an unfamiliar table, or if an unrelated/activated Worker already uses the name. It never deletes a database or imports records. It applies the schema and publishes the separate `lss-spa-backend-preview` Worker, with submissions, email, giveaways, and version-preview URLs disabled. An ephemeral configuration supplies the discovered D1 ID; no credential is written to it or to GitHub.

It verifies database health, blocked private routes, disabled submissions, no production Google tag, no-index output, and empty database/outbox totals. Success appears in the GitHub job summary, including the tested preview URL, database ID and commit. A green unit-test job alone is not connection success. Missing or invalid credentials produce a clear failure and make no successful-connection claim.

This bootstrap does not change `lss-spa-design`, the live custom domain, DNS, Analytics settings, paid plans, account membership, or Replit. It does not grant ChatGPT a Cloudflare administrator account. It enables the repository's narrowly targeted deployment workflow to act with your token.

The entire backend preview is now protected by Cloudflare Access. The owner completed Zero Trust Free onboarding and supplied the additional scoped Access permissions. The initial public bootstrap is no longer the current access state. The email credentials are now configured. The two approved Resend test messages were delivered at 1:11 p.m. Central; Jared's Gmail inbox and message authentication were verified. Authoritative Replit data reconciliation, Kim's own editor/sign-in check, and final live-domain approval remain necessary before Kim's saves can change the live site.

## Next authorized phase: sign-in, email and migration checks

The workflow now includes a separate **Read-only admin, email and data checks** job. It reads only the dedicated preview Worker's configuration, aggregate D1 counts, and Access organization/application/identity-provider availability. Its D1 query is fixed to counts and counter totals; it cannot retrieve customer rows. It never sends email, changes settings, imports data, or switches the domain. Readiness remains false until actual human sign-in, inbox delivery, authoritative export/import reconciliation and cutover approval have been verified. A green audit job means the audit ran, not that the migration passed.

To configure the approved sign-in, edit the existing token and add these permissions on the same specific Cloudflare account:

| Scope   | Permission                 | Access |
| ------- | -------------------------- | ------ |
| Account | Access: Apps and Policies  | Edit   |
| Account | Access: Organizations      | Read   |
| Account | Access: Identity Providers | Edit   |

Retain Workers Scripts and D1 Edit. Do not add DNS, billing, membership, all-account access or token-management permissions. If Cloudflare supplies a replacement token value, update the existing GitHub secret directly; never send the value through chat. The token cannot grant itself additional permissions. The job's Access read failures establish whether this owner step is still needed.

The intended Access application protects only `lss-spa-backend-preview.jaredrobertw.workers.dev`, using email one-time PIN sign-in and one Allow policy for **jaredrobertw@gmail.com** and **kcfit7@gmail.com**. No email-domain-wide, Everyone, Bypass or service-token access is intended. It must not protect all Workers in the account. If Zero Trust is not enabled, the owner must complete its Free-plan onboarding before application setup. Login PIN delivery comes from Cloudflare and is separate from the website's Gmail coupon sender.

After the application is created, its exact issuer and audience will configure the Worker's JWT verification. Test an authorized person's sign-in and an unauthorized request. The current bootstrap intentionally refuses to redeploy an advanced/activated preview, so its deployment configuration must be reviewed when adding Access or email credentials; do not remove that guard to bypass the review.

For email, identify the existing Replit `EMAIL_USER` address first. Transfer `EMAIL_USER` and `EMAIL_PASS` directly through encrypted secrets. Do not reveal password values in the browser, chat, repository or logs. Test one welcome message to Jared and one lead notification to the existing business inbox, then verify actual inbox receipt. The existing implementation supports Gmail SMTP; an iCloud notification inbox is not proof that the SMTP sender is iCloud.

### Current setup job and secure email handoff

Jared confirmed on December 1 that the existing sender is **jaredrobertw@gmail.com** and that he updated the token's Access permissions. The setup job checks whether Access itself is enabled, rather than assuming every HTTP 403 is a token-scope problem. It recognizes the provider's `access.api.error.not_enabled` machine reason without printing the error body or any credential.

The setup script first verifies the managed preview marker, its exact D1 binding, all six empty aggregate counts and the disabled write/email/giveaway switches. It can create only the intended two-person Access application and an email PIN provider. It stops rather than broadening another application's accepted login methods, overwriting a different policy, enabling an account product or changing production. It verifies unauthenticated redirects to the exact organization login domain before saving the issuer and audience. The deployed application and policy now pass these checks. Jared completed the email-code sign-in, and the browser displayed the private dashboard with successful data loads. Kim’s own sign-in remains untested.

The sender address is saved as the preview's encrypted `EMAIL_USER` binding independently of the Access check. The setup validates Cloudflare’s public destinations by their documented `uri` field and rejects public path overrides or additional domains. To transfer the existing Gmail app password without exposing it to the chat:

1. Open [the repository's new Actions secret form](https://github.com/Jrmyster/LSS-Spa-Design/settings/secrets/actions/new).
2. Set the secret name to **LSS_EMAIL_PASS**.
3. Paste the existing Replit `EMAIL_PASS` value directly into the secret field. Use the Gmail app password, not the Google account's normal password. Do not place it in a screenshot or message.
4. Save. The setup operator can run **Configure private preview sign-in and sender** with an explicit `[preview-setup]` commit while the preview is empty and disabled. If a retry still reports the previous secret format, use a new push-triggered workflow run before asking the owner to replace it again. Repository secrets are read when a workflow run is queued.

The job receives the app password only in the setup step and writes it directly to Cloudflare's encrypted `EMAIL_PASS` binding. It never logs the value, saves it to a file or enables sending. If the secret is absent, the job preserves any existing Cloudflare password and reports whether one is configured. There is no need to add another secret for the confirmed sender address. The setup job does not send the real test emails; receipt must still be verified after configuration and admin sign-in.

Zero Trust Free onboarding is now complete. For future accounts only: if Cloudflare reports that Access is not enabled, complete the account's **Zero Trust Free** onboarding first. The job deliberately cannot create subscriptions, accept plan terms, change account-wide protection or select a paid plan. Then re-run the setup job with the same scoped token.

Read-only public checks on December 1 at 10:46 a.m. Central returned zero live claims, zero giveaway entries, three visits and zero booking clicks. These do not reconcile with the nonzero historical JSON snapshots in the repository. The active Replit runtime's working directory and data files must be established before selecting the import source. An unsigned Replit browser session showed an app-access/sign-in page, not the running deployment's files.

Public DNS checks found the apex A record `34.111.179.208`, TTL 300, and authoritative nameservers `ns1cny.name.com`, `ns2ckr.name.com`, `ns3jkl.name.com`, `ns4hny.name.com`. `www.lssspawellness.com` returned NXDOMAIN. The later signed-in Replit DNS inventory and approved Resend additions are recorded in [RESEND-SETUP.md](./RESEND-SETUP.md). A free-plan Workers custom-domain cutover must account for the zone's current external DNS hosting. The live website destination and nameservers have not changed.

### Verification on December 1, 2026

- [Setup run on commit 512cda1](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46692438920) passed all 38 backend tests, content/type checks, builds and workerd checks. Access configuration and the unauthorized-visitor login gate passed.
- The browser verified a successful human sign-in to `/admin-stats` using Jared’s account at 10:41 a.m. Central. This is separate from the automated report’s `humanSignInVerified: false`, which intentionally does not claim browser evidence.
- After Jared enabled Google 2-Step Verification and saved a newly generated app password, [the setup rerun](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46695734812/job/142827553855) succeeded at 11:06 a.m. Central. Both sender bindings are encrypted in the preview. This confirms configuration, not SMTP authentication or delivery; no password value was read or logged.
- The [bounded email test](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46700089767/job/142831898387) saved one clearly labeled test claim on December 1 at 11:12 a.m. Central. Both SMTP attempts failed, leaving two pending outbox records. The job restored writes and sending to disabled and verified that state at 11:13 a.m. No customer history was imported and no domain switch occurred. The isolated test records must never be copied into production.
- The [private diagnostic update](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46702450941) passed all 45 backend tests, content/type/build/runtime checks and deployed while verifying unchanged database totals and disabled writes/email. A signed-in browser test at 11:25 a.m. Central returned `ESOCKET`, stage `CONN`, classified as `NETWORK_DESTINATION_DENIED`. Cloudflare refused the configured `smtp.gmail.com:465` connection before SMTP authentication. This is not evidence of a bad password, and the password has not been verified against Gmail. Do not keep regenerating passwords or disable TLS validation. The current SMTP transport cannot pass the required deployed email check. A supported HTTPS email delivery option requires configuration and another bounded delivery test before launch.

### Bounded private email test

A `[preview-email-check]` owner-branch commit runs a separate, tested workflow after backend checks pass. It verifies the existing two-person Access policy and actual unauthenticated login redirects, encrypted sender bindings, exact preview database, and an empty starting database. It temporarily enables the existing normal claim flow with a **two-attempt daily email cap**. A signed-in browser submits the single approved test; the job cannot bypass Access or submit claims itself.

The job polls only aggregate outbox counts for up to eight minutes, and disables writes and email in `finally`. An additional always-run workflow step repeats shutdown. Other bindings, including all secrets, are inherited inside Cloudflare without retrieving their values. Failure, unexpected extra records, or timeout ends the test. Existing records prevent automatic reruns and are never deleted. SMTP acceptance and actual inbox receipt are reported separately.

## References

- [Cloudflare: create API tokens](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
- [Cloudflare: GitHub Actions deployments](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [Cloudflare: Workers upload permissions](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)
- [Cloudflare: D1 creation permissions](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/create/)
- [GitHub: repository secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)

### Private operational diagnostics

The signed-in dashboard has an explicit **Verify email connection** action. It authenticates to the configured SMTP server without sending a message, requires a verified human Access JWT, same-origin POST and rate limiting, and returns only fixed diagnostic codes. It never returns SMTP response text, credentials or stack traces. A `[preview-update]` branch commit can update the disabled private Worker only after checking the exact Access policy, binding inventory and D1 identity; it requires all existing encrypted secrets, including the Resend key once configured, and verifies all data counts are unchanged afterward.

### Approved free email alternative

After the network denial was verified, Jared chose Resend Free. The HTTPS transport is prepared with synthetic tests, bounded retries, stable idempotency keys and a hard 100-attempt daily cap. Jared completed Resend sign-in, and the account showed Free with paid overages off. He approved the exact DNS additions and confirmed the domain was purchased through Replit. Replit Google sign-in then succeeded, allowing a conflict check and addition of the three records. Resend verified `updates.lssspawellness.com` and every record by 12:02 p.m. Central on December 1. The live website destination, nameservers, DMARC policy and renewal settings were preserved.

The guarded encrypted transfer from `LSS_RESEND_API_KEY` succeeded at 12:53 p.m. Central on December 1 in [setup run 46719582683](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46719582683/job/142901996583). It preserved data, secrets and the exact Access allowlist, with persistent writes/email disabled. After correcting a Workers redirect-mode incompatibility and passing unit/real-runtime checks, the protected deployment on commit `3933a437316bf22fc2324fdd58ef1bab075ee59e` sent exactly the two approved existing synthetic jobs at 1:11 p.m. Central.

Resend reports both Delivered. Jared's welcome message is independently verified in Gmail's INBOX with SPF, DKIM and DMARC passing. Kim's business lead reached the iCloud mail server, and Jared subsequently confirmed that Kim can see the test email. The synthetic claim and two sent outbox records remain isolated; no production import occurred. The temporary test route/button were removed afterward. Persistent writes/email remain disabled. See [RESEND-SETUP.md](./RESEND-SETUP.md) for the delivery evidence and verified DNS inventory.

Replit's signed-in Publishing Overview, Logs and Adjust Settings were inspected read-only. The live site is on Autoscale (2 vCPU / 4 GiB), and logs identify the API artifact and port 8080. The inspected publishing controls exposed no production filesystem/export console. The editor's Shell is not established as the live runtime, so its files cannot be substituted as an authoritative export. No pause, republish or unpublish action was taken. The two historical source snapshots contain seven versus five coupon records from March 31, 2026, and zero versus one giveaway records; Jared/Kim's classification of these as tests or real signups is pending. Keep them preserved and separate until reconciliation.

## Completed email check and current data boundary — December 1, 2026

The [cleanup deployment](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46724166042/job/142918328659) succeeded on commit `942792d15838b5da11ab8d0ba3ea7fc81a120f84`. All 56 regular backend tests, content/TypeScript/build checks and real Workers runtime checks passed. The authenticated preview's email-status response was `{"enabled":false,"configured":true,"counts":{"sent":2}}`. The private dashboard was reopened and the temporary send button was confirmed absent. No further test emails are needed.

At approximately 1:17 p.m. Central, read-only live API checks returned zero claims, zero giveaway records, zero visits and zero booking clicks. The visit counter had shown three at 10:46 a.m. Central; these are application counters, not Google Analytics. Deployment logs also show runtime restarts. This combination requires data reconciliation, but it does not establish which historical snapshot is authoritative or prove the cause of the counter change. No existing record or snapshot was deleted or imported. Jared confirmed that Kim can see the test notification and said he believes it was a test. That reply does not unambiguously classify every March 31 historical signup or authorize deleting records; their status remains unconfirmed.

The current blocker to final migration is access to an authoritative active-runtime export (or another owner-confirmed source) and reconciliation of the historical records. Kim's email receipt is confirmed; her own editor/sign-in check remains pending. The live custom domain stays on Replit, and the final switch still requires approval of the concrete prepared cutover.

### Follow-up receipt and data checkpoint

Jared confirmed on December 1 that Kim can see the test email. It was the approved synthetic notification, not a customer request, and no additional email was sent for this confirmation.

At 1:28 p.m. Central, all three read-only live API pages again returned zero claims, zero giveaway entries, zero visits and zero booking clicks. Their complete normalized JSON responses and both historical repository snapshots were preserved in the private `LSS-Spa-Migration-Data-Checkpoint-2026-12-01.zip`. Every historical source file was copied byte-for-byte and verified with SHA-256 checksums. No customer rows or archive were added to Git, no data was imported or deleted, and the checkpoint is explicitly not an active-runtime filesystem export or an approved production import source.

Review of the checked-in legacy `couponClaimsStore.ts`, `giveawayStore.ts` and `analyticsStore.ts` found that missing, invalid or unreadable files return empty lists/zero totals. Thus an empty API response cannot distinguish an empty source from a read failure. Preserve the snapshots until an authoritative source or an explicit owner-approved alternative has been reconciled.

The Pages CMS collaborator check reached its sign-in page in this browser session, so Kim's invitation acceptance and her own editing access were not newly verified. Her email receipt does not establish editor access. The existing private backend remains ready for sign-in testing; live publishing and the custom-domain switch remain separate unfinished steps.

### Production data baseline completed

At 2:36 p.m. Central on December 1, [the migration job](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46739350069/job/142972886780) created the separate `lss-spa-production` D1 database (`005ee16e-141d-462d-b7ff-20180c5c8ba4`) and verified seven historical coupon claims, one giveaway entry, 182 historical visits and two historical booking clicks. Both original snapshots are preserved, every imported field matched the reconciled source, and email tables remain empty. The live API signup lists were empty before and after. This is the completed preservation baseline, not an active-runtime filesystem export. Final cutover still includes an old-source/delta check. No production Worker or live-domain change was made. Jared clarified that his earlier test comment referred to the email Kim received; the historical records remain potentially real.

## Separate production connection (December 1, 2026)

The `[production-connect]` owner-branch workflow prepares `lss-spa-production`
with the already verified production database
`005ee16e-141d-462d-b7ff-20180c5c8ba4`. It creates a separate whole-host Access
application for Jared and Kim, deploys an authenticated staging entry point,
and transfers `LSS_RESEND_API_KEY` into the encrypted `RESEND_API_KEY` binding.
The workflow has no DNS changes, historical-row writes, cron triggers, or email
send operation. All collection and sending flags remain disabled. Before and
after it requires seven claims, one giveaway entry, two import-ledger entries,
182 historical visits, two historical booking clicks, and no email jobs.

The generated staging configuration is distinct from `wrangler.production.jsonc`:
all assets run through a JWT gate and responses are private/noindex. A failure
of the edge Access policy therefore cannot expose the site or private records.
The temporary address is `https://lss-spa-production.jaredrobertw.workers.dev`.
The public production configuration remains a preparation template; do not deploy
it directly before the domain-specific admin Access and cutover steps are ready.

Kim's Pages CMS collaborator status was verified Active on December 1, 2026.
Her saves still target `feat/free-content-editor` and its preview. This connection
does not silently change her editor branch. Production publishing requires a
reviewed combined release branch, automatic checks/deployment for that branch,
and an explicit editor transition after the live switch is verified.

Before switching the domain: verify the current authoritative DNS inventory and
nameserver-management route; preserve Resend/DMARC records; arrange a final source
export or reconcile source deltas while preventing concurrent writes; verify
production admin sign-in; configure public-domain admin protection and rollback;
obtain Jared's approval of the exact DNS/domain changes. Cloudflare Worker custom
domains require an active Cloudflare zone. Keep Replit serving until this is ready.


### Production connection verified

The [production connection job](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46760153076/job/143047187511)
passed on December 1, 2026 at 4:31 p.m. Central from commit
`1e653bdffad826285e8c17064d848e801a587d38`.
Worker upload version: `fe159706-b684-4330-a3eb-95a889050478` (the subsequent
secret-binding update may create a later version). Access application:
`4d4ed093-ad83-4215-8ed0-d3eb46309f88`.
The encrypted Resend binding and exact database binding were verified after
deployment. All four tested unauthenticated paths redirected to the intended
Access issuer. Database aggregates remained 7 claims / 1 giveaway / 2 import
markers / 182 historical visits / 2 historical booking clicks; outbox and mail
attempt counts stayed zero. All 68 backend tests and the CI build/runtime checks
passed. Human sign-in to this new production application remains pending.

The Cloudflare dashboard session was found signed out during the domain-readiness
check. No domain/zone/nameserver changes were made. Replit's official domain
purchase documentation describes record management and support-assisted transfers,
but does not document nameserver changes; confirm the account's actual controls
before choosing a transfer or support request. No transfer was initiated.
