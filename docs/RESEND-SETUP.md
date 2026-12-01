# LSS Spa email delivery with Resend Free

Jared chose Resend Free on December 1, 2026 after the deployed Cloudflare Worker refused the Gmail SMTP connection before authentication. The app password was securely transferred; changing it again is not a fix for that network denial.

## Prepared, not activated

The backend now supports Resend over HTTPS at the fixed `https://api.resend.com/emails` endpoint. It preserves the existing customer coupon message, Kim's lead notification and the reply address `lsswellness73@icloud.com`. Only the sender address changes to a verified LSS-owned address when configured.

The outbox sends at most two messages per invocation, retries a job at most five times, and uses the persistent outbox ID as Resend's idempotency key. Resend retains that key for 24 hours; the local sent flag remains the permanent duplicate guard. A crash after provider acceptance and a retry beyond the 24-hour window can still duplicate a message. Provider acceptance is not inbox receipt.

This implementation caps Resend attempts at 100 per UTC day, even if a larger limit is configured. Resend Free currently includes 100 emails/day and 3,000/month. One coupon claim normally produces two emails. Other apps sharing the same Resend account consume its quota too. Keep the account on Free with paid overages off; exceeding an allowance must not authorize an upgrade.

Jared completed Resend sign-in on December 1, 2026. The signed-in dashboard confirmed Transactional **Free**, 0/3,000 monthly emails, 0/100 daily emails, and paid overages disabled. The unverified sending domain `updates.lssspawellness.com` was added in North Virginia (`us-east-1`). Receiving and tracking remain off. No API key or DNS record has been created, and no email has been sent through Resend.

The deployed preview remains private with writes and sending disabled. The two failed SMTP test messages are preserved; do not delete them, import them into production or replay them automatically.

## Sender DNS additions awaiting approval

These exact values came from the signed-in [Resend domain setup page](https://resend.com/domains/add/56b39991-cbd8-4d4c-aefc-ab7099c860a5). Record names below are relative to the existing `lssspawellness.com` DNS zone. Use TTL Auto or the provider's normal default. These are public verification values, not API credentials.

| Type  | Name                        | Value                                                                                                                                                                                                                        |
| ----- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TXT   | `resend._domainkey.updates` | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC/AFuWtH0/gVkxjxishE4gFtksEyMlUMD2eO3csuaDEZnClBiHejl9rhDKFd5Lh/qKpub2FRO3BQ8rOIM31e/foFTIimTqZiJCbnSVi6NGyUAI6u/6601aCxW6ytyoDA78rY8yzyXDBDGXc/ZSSLcPFgbStZW2RBC/i6CWZthaKQIDAQAB` |
| CNAME | `rsend.updates`             | `rsend.forge.rmta.net`                                                                                                                                                                                                       |
| CNAME | `send.updates`              | `send.forge.rmta.net`                                                                                                                                                                                                        |

The actual Resend setup requested these two CNAMEs; do not substitute older MX/SPF examples from a different setup. Use DNS-only CNAMEs if the provider offers proxying. These additions authorize the sending subdomain; they do not move the website or change existing business inbox delivery. Do not change apex/website A records, nameservers, existing MX records, or other TXT records.

Jared's approval is still required before adding these records. Earlier public checks found Name.com nameservers. A fresh DNS conflict check from the current workspace failed with `ECONNREFUSED`, and the web retrieval tool could not access the public DNS JSON endpoint. Therefore existing records at these three names are **not yet checked**. Inspect the authoritative provider's DNS editor before saving; stop if an existing record conflicts. Resend's **I've added the records** button has not been clicked.

## Finish setup

1. **Completed:** Jared signed in, and the Free plan with paid overages off was verified in the account dashboard.
2. **Prepared:** the unverified sending subdomain is added. The proposed sender is `Kim Collins — LSS Spa & Wellness <hello@updates.lssspawellness.com>`; replies continue to Kim's current business inbox. This address is proposed, not an existing mailbox. Do not enable receiving or create an extra inbox for it.
3. **Awaiting approval/access:** use the exact DNS review table above. Inspect the authoritative DNS editor for conflicts and obtain Jared's approval before saving. Sender verification is separate from switching the website's live domain.
4. Verify the domain is accepted by Resend. Create a sending-only API key restricted to that domain and save it directly as GitHub Actions secret `LSS_RESEND_API_KEY`. Never paste it into chat or expose it in logs. Use a secure credential handoff for the owner to enter the value.
5. Prepare a reviewed preview-only secret/configuration workflow preserving the exact two-person Access policy, database, disabled flags and test records. The old setup workflow intentionally requires an empty database and must not be reused or weakened. Configure encrypted `RESEND_API_KEY`, `EMAIL_PROVIDER=resend`, and the verified `EMAIL_FROM`. The existing preview update script must be extended to preserve and validate this new exact binding inventory before activation.
6. The dashboard reports **A delivery test is still required** when Resend is configured. It does not use a full-access API key just to perform a status check. Run a bounded, authorized retry of the two clearly labeled test messages after reviewing their state and the remaining daily budget. Verify the customer message in Jared's Gmail and the lead notification in Kim's business inbox. Provider `accepted` or database `sent` alone does not establish receipt.
7. Restore disabled preview switches after testing. Finish authoritative Replit data reconciliation and production preparation, then obtain final live-domain approval. Kim's CMS changes still affect the editor preview until production publishing is connected and tested.

## References checked December 1, 2026

- [Resend pricing](https://resend.com/pricing)
- [Cloudflare Workers integration](https://resend.com/docs/send-with-cloudflare-workers)
- [Add and verify a domain](https://resend.com/docs/add-a-domain)
- [Send email API](https://resend.com/docs/api-reference/emails/send-email)
- [Idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

Cloudflare's own Email Sending service currently allows only verified destination addresses on its Free plan; arbitrary customer recipients require Workers Paid. It was not activated because this project requires free customer email delivery. See [Cloudflare Email Service](https://developers.cloudflare.com/email-service/).
