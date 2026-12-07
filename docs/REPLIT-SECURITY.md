# Legacy Replit app security

The Replit app now stores coupon claims, giveaway entries, analytics, login sessions and request limits in PostgreSQL. The three reporting endpoints and `/api/admin/session` require a server-validated session. There is no password in the browser bundle.

## Publishing requirements

- Enable **Create production database** in Replit publishing settings and publish while that pending setting remains selected. Do not copy development data into production.
- `DATABASE_URL` must refer to the production database. The application creates its three `lss_*` tables on first database use. Database failures return an error, never a successful form-submission response.
- For the legacy dashboard only, the owner must set a new `ADMIN_PASSWORD` (at least 16 characters) and a `SESSION_SECRET` (at least 32 characters) in production secrets. Without these, reports remain locked with HTTP 503. Do not reuse the previously exposed browser password.
- Cloudflare admin access is a separate identity-based system; this legacy password does not configure Cloudflare or Pages CMS.

Sessions expire after eight hours, use Secure/HttpOnly/SameSite=Strict cookies, are revoked at logout, and become invalid if either authentication secret changes. Login attempts and form submissions have database-backed limits. Cross-site writes are rejected.

## Data preservation

The code deliberately does not import preview JSON files into the production database. Reconcile any live exports and historical migration backups separately. Never commit customer exports or secret values. Existing JSON files are left untouched for recovery.

## Verification

Build the API, then run `node scripts/security/replit-smoke.mjs` from the repository root with a development `DATABASE_URL`. It creates and drops only a random disposable PostgreSQL schema and starts a local test server on port 19874. Test-process SMTP credentials are removed. The script verifies unauthorized access, authenticated sessions, logout, cookie attributes, cross-site rejection, rate limits, atomic duplicate prevention and persistence across server restarts.

After publishing, independently verify the old Replit hostname, the custom domain and the actual production database. A successful build or preview test alone is not proof of production readiness. Keep the live Cloudflare publishing connection staged until its identity controls, D1 data and hostname routing have been checked.
