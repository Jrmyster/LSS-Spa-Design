# Connect the LSS Spa backend preview

The GitHub connection succeeded on December 1, 2026 at 8:58 a.m. Central: [verified deployment job](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46578562248/job/142734944065). The separate [backend preview](https://lss-spa-backend-preview.jaredrobertw.workers.dev/) passed remote health, private-route, disabled-submission and empty-database checks. The existing live Replit site and Kim's working Pages CMS preview remain separate. Admin sign-in, email delivery, authoritative data migration and the live-domain switch are still pending.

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

After all backend/content/runtime/production dry-run checks pass, a push on `feat/cloudflare-backend` can run the connection job. Pull-request jobs never receive this credential. Dependency installation and the frontend build happen before the deployment step receives the token.

The job checks the fixed account and its existing `jaredrobertw.workers.dev` subdomain, then creates or reuses only the named `lss-spa-backend-preview` D1 database. It stops if that database contains records or an unfamiliar table, or if an unrelated/activated Worker already uses the name. It never deletes a database or imports records. It applies the schema and publishes the separate `lss-spa-backend-preview` Worker, with submissions, email, giveaways, and version-preview URLs disabled. An ephemeral configuration supplies the discovered D1 ID; no credential is written to it or to GitHub.

It verifies database health, blocked private routes, disabled submissions, no production Google tag, no-index output, and empty database/outbox totals. Success appears in the GitHub job summary, including the tested preview URL, database ID and commit. A green unit-test job alone is not connection success. Missing or invalid credentials produce a clear failure and make no successful-connection claim.

This bootstrap does not change `lss-spa-design`, the live custom domain, DNS, Analytics settings, paid plans, account membership, or Replit. It does not grant ChatGPT a Cloudflare administrator account. It enables the repository's narrowly targeted deployment workflow to act with your token.

The empty preview can be viewed publicly at its Workers subdomain. Access must be configured before real records or enabled submissions are introduced. The initial token did not include Access configuration permission. Email credentials, a delivery test, authoritative Replit data reconciliation, and final live-domain approval remain necessary before Kim's saves can change the live site.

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

Read-only public checks on December 1 still returned zero live claims, zero giveaway entries, zero visits and zero booking clicks. These do not reconcile with the nonzero historical JSON snapshots in the repository. The active Replit runtime's working directory and data files must be established before selecting the import source. An unsigned Replit browser session showed an app-access/sign-in page, not the running deployment's files.

Public DNS checks found the apex A record `34.111.179.208`, TTL 300, and authoritative nameservers `ns1cny.name.com`, `ns2ckr.name.com`, `ns3jkl.name.com`, `ns4hny.name.com`. `www.lssspawellness.com` returned NXDOMAIN. Preserve the current configuration and obtain a complete DNS inventory before any nameserver change; public queries for a few names are not a full zone export. A free-plan Workers custom-domain cutover must account for the zone's current external DNS hosting. No domain changes have been made.

## References

- [Cloudflare: create API tokens](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
- [Cloudflare: GitHub Actions deployments](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [Cloudflare: Workers upload permissions](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)
- [Cloudflare: D1 creation permissions](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/create/)
- [GitHub: repository secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)
