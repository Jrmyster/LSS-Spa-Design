# Connect the LSS Spa backend preview

The GitHub workflow is prepared. Authentication is not connected until the job actually succeeds. The existing live Replit site and Kim's working Pages CMS preview have separate deployments.

## One-time owner step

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

The empty preview can be viewed publicly at its Workers subdomain. Access must be configured before real records or enabled submissions are introduced. This token deliberately has no Access configuration permission; that next setup step will be reviewed separately. Email credentials, an approved delivery test, authoritative Replit data reconciliation, and final live-domain approval remain necessary before Kim's saves can change the live site.

## References

- [Cloudflare: create API tokens](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
- [Cloudflare: GitHub Actions deployments](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [Cloudflare: Workers upload permissions](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)
- [Cloudflare: D1 creation permissions](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/create/)
- [GitHub: repository secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)
