# LSS Spa: free website editing

The existing website is connected to five content forms in Pages CMS. Open [the LSS Spa editor](https://app.pagescms.org/github/Jrmyster/LSS-Spa-Design/feat%2Ffree-content-editor) while signed into the authorized account. No paid Pages CMS plan is needed for these forms or basic collaborator access.

## Current setup

- Repository: `Jrmyster/LSS-Spa-Design`.
- Editor/test branch: `feat/free-content-editor`.
- Pages CMS is connected to Jared's GitHub account with access to this repository. All five forms and the four promotion image files were verified in the editor on November 30, 2026.
- The public preview is available at https://lss-spa-design.jaredrobertw.workers.dev/. A complete editor-to-deployment test passed on November 30, 2026: a promotion was hidden through Pages CMS (`d95fabbb`), the Cloudflare preview showed three images, then the promotion was restored (`9262a02`) and the preview again showed all four. Both commits passed Cloudflare and GitHub checks; the final content matches the original values.
- This branch starts from the latest version published through Replit, including the four promotions, contact buttons, mobile navigation improvements and removal of the Summer Special.
- The live custom domain is still served by Replit. Saving to the test branch will not update that live site.
- Cloudflare Worker `lss-spa-design` uses branch `feat/free-content-editor`, the preview commands below and root `/`, with its public `workers.dev` address enabled. The original `main`/pnpm 9 build failed with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`; the corrected branch pins pnpm 10.34.9 and has now deployed successfully.
- The restored-content deployment was Cloudflare build `44111fa7-73d4-46ca-8f3a-1aa04692c9c3`, version `1d4b9750-5888-47c5-a614-c9a7d9c1bd42`. The homepage, printable menu and four promotion images returned HTTP 200. Browser checks confirmed the promotion artwork, real Square booking page and correct phone, text and email destinations. Preview HTML contains no Google tag, and both HTML and response headers specify `noindex, nofollow`; preview coupon/statistics API requests return the intended 503 response, and coupon form fields are disabled.
- This branch pins pnpm 10.34.9 and has passed frozen-lockfile installation, content checks, TypeScript checks and the preview build. A passing GitHub check alone does not establish that Cloudflare deployed successfully.
- Kim's Pages CMS invitation was sent with Jared's approval on November 30, 2026. On December 1, 2026, the Collaborators screen confirmed **Kim Collins — kcfit7@gmail.com — Active**. Acceptance is verified; a save from Kim’s own session remains unverified.
- A production migration is a separate step: the current coupon API, email notifications and internal statistics require a replacement backend. The preview deliberately disables these features. The isolated implementation and transfer plan are in [BACKEND-MIGRATION.md](BACKEND-MIGRATION.md) on `feat/cloudflare-backend`; its private deployment and two approved Resend delivery checks have passed, including Kim's confirmed receipt. The historical data baseline is now imported and verified in the separate production database. Final cutover data checks and production publishing are still pending.
- The backend branch also prepares a separate production configuration and checks its real asset paths, public indexing/Google tag, protected private routes and disabled collection using local storage. This preparation does not make Kim's edits live. A production branch, authenticated account setup, verified transfer and approved domain switch are still required.

## Kim's routine edits

1. Sign in using the email that received the Pages CMS invitation.
2. Open the LSS Spa project and select the editor/test branch while we are reviewing the setup.
3. Choose a form:
   - **Promotions:** add a picture, title and image description; turn **Show on website** off to retire an offer. Only the artwork appears on the website. The description makes the offer accessible to screen readers.
   - **Contact details and hours:** change the public email, phone number or weekly opening times. Contact buttons, the footer and business metadata use these values. Enter times in 24-hour format, such as `14:00` for 2 pm. Check **Closed all day** for closed days.
   - **Homepage services:** edit the existing service descriptions, prices and add-on totals.
   - **Homepage packages:** edit the package prices, per-session text and savings shown in the package cards and linked treatment sections.
   - **Printable menu:** edit the service and package information in the printable menu.
4. Save. A successful Cloudflare build updates [the preview](https://lss-spa-design.jaredrobertw.workers.dev/) automatically. Refresh the preview after the build finishes and check the changed section on a phone. These saves currently affect the preview, not the live custom domain.
5. If a build fails, the last successful deployment stays available. Correct the field identified in the build log or ask Jared to restore the previous GitHub commit.

Services and package lists currently edit existing entries. Adding a new service or changing the site layout needs a code change. The booking destination and location are displayed read-only: printed QR codes and location details also need updating if those change. Text embedded in an uploaded promotion picture must be changed in the picture itself.

## Existing prices needing Kim's review

These discrepancies existed before this editing setup. Both versions have been preserved; no price was chosen on Kim's behalf.

| Item                                        | Homepage      | Printable menu  |
| ------------------------------------------- | ------------- | --------------- |
| NuFACE Micro Current add-on / total         | $30 / $110    | $20 / $100      |
| Pro Pen add-on / total                      | $120 / $200   | $100 / $180     |
| Cold Hammer add-on / total                  | $50 / $130    | $30 / $110      |
| Chemical Peel add-on / total                | $65 / $145    | $50 / $130      |
| Cryo body series of 10 / advertised savings | $2,950 / $900 | $2,750 / $1,100 |

When updating an offer, review both the homepage and printable menu, plus related totals and savings. Uploaded promotional graphics can also contain prices.

The November 30 hosted review also found Hydra Facial listed at $100 on the website and printable menu, but $130 on the Square booking page. The homepage referral offer says $20 off while printable referral cards say 20% off. These values remain unchanged until Kim confirms the intended amounts.

## Remaining layout review

Desktop rendering and the narrow navigation controls were checked in the hosted preview. At a 454-CSS-pixel viewport, promotion images stacked in one column and the mobile menu opened. At approximately 340 CSS pixels, existing content overflow reached about 420 pixels, notably the Multi-Polar RF section label. A Contact navigation check also landed above the section after images loaded. These need follow-up before the production migration. The narrow checks used browser zoom, not a physical phone or a full mobile-device simulation.

## Account connection

Jared's Pages CMS sign-in and GitHub app connection are complete. Open this repository on `feat/free-content-editor`; `.pages.yml` supplies the forms. The editor save, GitHub checks, automatic Cloudflare deployment and public preview checks have passed. Kim’s invitation is accepted and her collaborator status is Active (verified December 1, 2026). She should follow her invitation and sign in with the email address that received it; she does not need Jared's ChatGPT or GitHub account.

Basic collaborator access covers the content and media exposed by `.pages.yml` in this repository. It does not grant configuration or collaborator-management access. Free collaborator access is not restricted to one branch, so use the editor/test branch while reviewing the setup. Branch-specific roles require the hosted Pro plan; no paid plan was enabled. See the [Pages CMS collaborator guide](https://pagescms.org/docs/guides/collaborators/).

## Cloudflare preview

Use the existing free Worker named `lss-spa-design`, connected to this repository. It remains a preview despite the dashboard calling its selected branch "Production":

- Branch: `feat/free-content-editor`.
- Root directory: repository root.
- Install: `pnpm install --frozen-lockfile` using pnpm 10 and Node 24.
- Build: `pnpm run build:editor-preview`.
- Deploy: `npx wrangler deploy --config wrangler.preview.jsonc`.
- Build-time `BASE_PATH`: `/` (also the default).
- Do not attach `lssspawellness.com` or change DNS during preview setup.

In **Settings > Build**, change the Git production branch and build/deploy commands together. Leave the root at `/`. Start a new build from `feat/free-content-editor` after saving; retrying the old `main` commit does not select the editor branch. A new commit pushed to the selected branch also triggers the Git-connected build.

The dependency error above is addressed by using the prepared branch's pinned pnpm version. Keep `pnpm install --frozen-lockfile`; do not regenerate the lockfile under pnpm 9 or remove the frozen-lockfile check to get past the error. Cloudflare reads `packageManager` from the root `package.json` to select pnpm 10.34.9.

`wrangler.preview.jsonc` serves the existing Vite build with SPA navigation. It has no database, email credentials, paid bindings or live-domain routes. Preview builds add `noindex`, exclude the existing Google tag from preview HTML, skip the internal visit counter and block coupon submissions without collecting customer details. Production builds retain the Google tag at its existing source entry point.

To run checks locally:

```sh
pnpm run check:content
pnpm --filter @workspace/lss-spa run typecheck
pnpm run build:editor-preview
```

Do not cancel Replit until a separately approved production migration has been tested on the custom domain. The domain's renewal fee remains separate from hosting.
