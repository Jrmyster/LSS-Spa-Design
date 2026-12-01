# LSS Spa: free website editing

The existing website is connected to five content forms in Pages CMS. Open [the LSS Spa editor](https://app.pagescms.org/github/Jrmyster/LSS-Spa-Design/feat%2Ffree-content-editor) while signed into the authorized account. No paid Pages CMS plan is needed for these forms or basic collaborator access.

## Current setup

- Repository: `Jrmyster/LSS-Spa-Design`.
- Editor/test branch: `feat/free-content-editor`.
- Pages CMS is connected to Jared's GitHub account with access to this repository. All five forms and the four promotion image files were verified in the editor on November 30, 2026.
- A promotion visibility edit was saved through Pages CMS and then restored. GitHub commits `df5f884` and `738771a` confirm the two saves; the final content matches the original values. Content validation and the GitHub preview checks passed after the restore.
- This branch starts from the latest version published through Replit, including the four promotions, contact buttons, mobile navigation improvements and removal of the Summer Special.
- The live custom domain is still served by Replit. Saving to the test branch will not update that live site.
- Jared connected Cloudflare to this repository and created a Worker named `lss-spa-design`. The first build shown on November 30, 2026 selected `main`, pnpm 9.10.0, `pnpm run build` and `npx wrangler deploy`; it failed during dependency installation with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`. No deployed preview URL has been verified yet.
- The preview configuration now matches that existing Worker name. Jared confirmed saving the production branch `feat/free-content-editor`, preview build/deploy commands and root `/` in Cloudflare. The settings screenshot matches the configuration below, with builds enabled and all paths watched. This documentation update triggers a fresh build from that branch; its Cloudflare deployment result still needs verification.
- This branch pins pnpm 10.34.9 and has passed frozen-lockfile installation, content checks, TypeScript checks and the preview build. A passing GitHub check alone does not establish that Cloudflare deployed successfully.
- Kim has not been invited yet; first complete the hosted preview test described below.
- A production migration is a separate step: the current coupon API, email notifications and internal statistics require a replacement backend. The preview deliberately disables these features.

## Kim's routine edits

1. Sign in using the email that received the Pages CMS invitation.
2. Open the LSS Spa project and select the editor/test branch while we are reviewing the setup.
3. Choose a form:
   - **Promotions:** add a picture, title and image description; turn **Show on website** off to retire an offer. Only the artwork appears on the website. The description makes the offer accessible to screen readers.
   - **Contact details and hours:** change the public email, phone number or weekly opening times. Contact buttons, the footer and business metadata use these values. Enter times in 24-hour format, such as `14:00` for 2 pm. Check **Closed all day** for closed days.
   - **Homepage services:** edit the existing service descriptions, prices and add-on totals.
   - **Homepage packages:** edit the package prices, per-session text and savings shown in the package cards and linked treatment sections.
   - **Printable menu:** edit the service and package information in the printable menu.
4. Save. Once Cloudflare's Git connection is active, a successful build updates the preview automatically. Open the preview and check the changed section on a phone.
5. If a build fails, the last successful deployment stays available. Correct the field identified in the build log or ask Jared to restore the previous GitHub commit.

Services and package lists currently edit existing entries. Adding a new service or changing the site layout needs a code change. The booking destination and location are displayed read-only: printed QR codes and location details also need updating if those change. Text embedded in an uploaded promotion picture must be changed in the picture itself.

## Existing prices needing Kim's review

These discrepancies existed before this editing setup. Both versions have been preserved; no price was chosen on Kim's behalf.

| Item | Homepage | Printable menu |
| --- | --- | --- |
| NuFACE Micro Current add-on / total | $30 / $110 | $20 / $100 |
| Pro Pen add-on / total | $120 / $200 | $100 / $180 |
| Cold Hammer add-on / total | $50 / $130 | $30 / $110 |
| Chemical Peel add-on / total | $65 / $145 | $50 / $130 |
| Cryo body series of 10 / advertised savings | $2,950 / $900 | $2,750 / $1,100 |

When updating an offer, review both the homepage and printable menu, plus related totals and savings. Uploaded promotional graphics can also contain prices.

## Account connection

Jared's Pages CMS sign-in and GitHub app connection are complete. Open this repository on `feat/free-content-editor`; `.pages.yml` supplies the forms. The editor save and GitHub build checks have passed. Once the hosted preview also passes, invite Kim from **Collaborators** using her confirmed email address. Do not invite her before the editing flow has been checked.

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
