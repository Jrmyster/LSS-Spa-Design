# LSS Spa production publishing

The `production` branch is configured for Cloudflare Workers Builds. Before the public cutover, `lss-spa-production` uses `wrangler.production-staging.jsonc`: all requests require a verified Access identity; coupon writes, giveaways, and email are off. Replit remains the public host. The build checks content and referenced images before deploying. Leave preview builds disabled for this Worker.

Pages CMS on `production` exposes only promotions and their image folder. It does not expose booking destinations, customer records, rates, code, or login settings. Hosted Free collaborator invitations are repository-wide; existing preview branches have their own configurations and do not publish to the public site. Do not promise branch-specific access on Free.

Before switching the public hostname, reconcile the actual Replit runtime data against the D1 baseline, establish safe write freeze and rollback, verify the production admin Access policy and transport, and validate booking and contact flows. Keep DNS email records and the Replit deployment intact. See BACKEND-MIGRATION.md. Never put runtime exports or credentials in Git.
