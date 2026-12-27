# LSS Spa production publishing

The `production` branch deploys automatically through Cloudflare Workers Builds using `wrangler.live.jsonc`. The build command validates promotion content and runs backend security tests. The deploy command builds the public frontend and deploys the Worker with the persistent production D1 database. Preview URLs remain disabled.

Only `lssspawellness.com` serves public pages. Alternate Worker hosts require Cloudflare Access on every request. Live admin pages and private APIs require verified Access JWTs; the Access application includes the live private paths and the existing Kim/Jared policy. Public submissions are rate limited. The giveaway remains closed. Resend delivery uses the transactional outbox, a 100-attempt daily limit, and five-minute retry schedule.

Pages CMS on `production` exposes five forms: Promotions, Contact details and hours, Homepage services, Homepage packages, and Printable menu, plus the promotion image folder. Editors can update existing public descriptions, prices, package text, and public contact details. Booking destinations, location fields, stable IDs and existing navigation anchors remain read-only. The editor does not expose customer records, code, login settings, or page layout. To keep pricing consistent, check related homepage and printable-menu values, totals, savings, images, and the separate Square booking page when changing prices. Changes publish after the build checks pass. Hosted Free collaborator invitations are repository-wide; other branches do not publish to the live Worker. Do not promise branch-specific access on Free. Each editor must sign in with their own invited account.

## Legacy preservation and rollback

Keep the Replit deployment and its PostgreSQL database. `LEGACY_READ_ONLY=true` blocks the four public write endpoints while leaving public pages and booking links available. The runtime tables are declared in `lib/db/src/schema/index.ts` and must exist in the development schema so Replit's publisher does not propose deleting them. Never approve a migration that drops those production tables.

The Cloudflare route is limited to `lssspawellness.com/*`; the Replit origin A record and email DNS records are retained. Before rollback, freeze Cloudflare writes and delivery, privately export and reconcile any new customer records, then remove the Worker route and re-enable Replit writes deliberately. Do not simply restore an old database snapshot or re-enable two writers. Never commit runtime exports or credentials.
