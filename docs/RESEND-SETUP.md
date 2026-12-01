# LSS Spa email delivery with Resend Free

Jared chose Resend Free on December 1, 2026 after the deployed Cloudflare Worker refused the Gmail SMTP connection before authentication. The app password was securely transferred; changing it again is not a fix for that network denial.

## Prepared, not activated

The backend now supports Resend over HTTPS at the fixed `https://api.resend.com/emails` endpoint. It preserves the existing customer coupon message, Kim's lead notification and the reply address `lsswellness73@icloud.com`. Only the sender address changes to a verified LSS-owned address when configured.

The outbox sends at most two messages per invocation, retries a job at most five times, and uses the persistent outbox ID as Resend's idempotency key. Resend retains that key for 24 hours; the local sent flag remains the permanent duplicate guard. A crash after provider acceptance and a retry beyond the 24-hour window can still duplicate a message. Provider acceptance is not inbox receipt.

This implementation caps Resend attempts at 100 per UTC day, even if a larger limit is configured. Resend Free currently includes 100 emails/day and 3,000/month. One coupon claim normally produces two emails. Other apps sharing the same Resend account consume its quota too. Keep the account on Free with paid overages off; exceeding an allowance must not authorize an upgrade.

Jared completed Resend sign-in on December 1, 2026. The signed-in dashboard confirmed Transactional **Free**, 0/3,000 monthly emails, 0/100 daily emails, and paid overages disabled. The sending domain `updates.lssspawellness.com` is in North Virginia (`us-east-1`). Jared approved the exact three DNS additions and confirmed the domain was purchased through Replit. After a successful Replit Google sign-in, those records were saved in its domain editor. By 12:02 p.m. Central on December 1, Resend displayed **Verified** for the domain and all three records. Receiving and tracking remain off. Jared subsequently saved the sending key in GitHub as `LSS_RESEND_API_KEY`. The encrypted transfer to the private Worker succeeded at 12:53 p.m. Central in [setup run 46719582683](https://github.com/Jrmyster/LSS-Spa-Design/actions/runs/46719582683/job/142901996583), preserving data and the exact Access allowlist. No email has yet been sent through Resend.

The deployed preview remains private with writes and sending disabled. The two failed SMTP test messages are preserved; do not delete them, import them into production or replay them automatically.

## Approved and verified sender DNS additions

These exact values came from the signed-in [Resend domain page](https://resend.com/domains/56b39991-cbd8-4d4c-aefc-ab7099c860a5). Record names below are relative to the existing `lssspawellness.com` DNS zone. Replit used its normal TTL default. These are public verification values, not API credentials.

| Type  | Name                        | Value                                                                                                                                                                                                                        |
| ----- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TXT   | `resend._domainkey.updates` | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC/AFuWtH0/gVkxjxishE4gFtksEyMlUMD2eO3csuaDEZnClBiHejl9rhDKFd5Lh/qKpub2FRO3BQ8rOIM31e/foFTIimTqZiJCbnSVi6NGyUAI6u/6601aCxW6ytyoDA78rY8yzyXDBDGXc/ZSSLcPFgbStZW2RBC/i6CWZthaKQIDAQAB` |
| CNAME | `rsend.updates`             | `rsend.forge.rmta.net`                                                                                                                                                                                                       |
| CNAME | `send.updates`              | `send.forge.rmta.net`                                                                                                                                                                                                        |

The actual Resend setup requested these two CNAMEs; do not substitute older MX/SPF examples from a different setup. Use DNS-only CNAMEs if the provider offers proxying. These additions authorize the sending subdomain; they do not move the website or change existing business inbox delivery. Do not change apex/website A records, nameservers, existing MX records, or other TXT records.

The signed-in Replit DNS editor initially listed only the following three records. There were no conflicting entries for the new names. All original records were preserved, each new record was verified in the saved table, and Resend's verification then completed. The zone now has these three originals plus the three sender records above. No nameserver, website destination, renewal setting or receiving configuration was changed.

| Type | Name     | Existing value, preserved                            |
| ---- | -------- | ---------------------------------------------------- |
| A    | `@`      | `34.111.179.208`                                     |
| TXT  | `@`      | `replit-verify=b077fc3e-bdcd-4ff2-992e-d33159d88831` |
| TXT  | `_dmarc` | `v=DMARC1; p=reject; sp=reject; pct=100;`            |

The inherited DMARC policy rejects unauthenticated subdomain email. The sender's DKIM/SPF records are verified, but inbox delivery and message authentication still need the bounded real-email test. Replit displayed renewal on March 31, 2027 at $11.50/year with auto renewal enabled; this separate domain renewal was not changed.

## Finish setup

1. **Completed:** Jared signed in, and the Free plan with paid overages off was verified in the account dashboard.
2. **Verified:** the sending subdomain is ready. The sender will be `Kim Collins — LSS Spa & Wellness <hello@updates.lssspawellness.com>`; replies continue to Kim's current business inbox. This address is a sending identity, not an existing mailbox. Do not enable receiving or create an extra inbox for it.
3. **Completed:** Jared approved the three exact DNS additions. They were saved through Replit after checking for conflicts, and Resend verified all three. Sender verification is separate from switching the website's live domain.
4. **Completed:** Jared created the key using the prepared sending-only/domain-restricted form and confirmed it was saved as `LSS_RESEND_API_KEY`. GitHub displayed the secret name and a successful save; its value was never read or logged.
5. **Completed at 12:53 p.m. Central:** `preview-resend-setup.mjs` and its separate `[preview-resend-setup]` workflow verify the exact two-person Access policy, database identity, unchanged aggregate counts and disabled switches before securely transferring the key. They preserve the test records and every existing binding, configure encrypted `RESEND_API_KEY`, `EMAIL_PROVIDER=resend`, and the fixed verified `EMAIL_FROM`, then repeat the checks. The workflow cannot send email, change Access/DNS or target production. It handles a partially completed key transfer without enabling sending. The original empty-database bootstrap remains unchanged; ordinary preview updates now preserve the complete Resend configuration and require its encrypted key. The successful setup verified provider `resend`, the encrypted key and fixed sender, unchanged counts, and disabled writes/email. All 61 backend tests now pass locally, including five tests of the bounded retry below.
6. The dashboard reports **A delivery test is still required** when Resend is configured. It does not use a full-access API key just to perform a status check. Run a bounded, authorized retry of the two clearly labeled test messages after reviewing their state and the remaining daily budget. Verify the customer message in Jared's Gmail and the lead notification in Kim's business inbox. Provider `accepted` or database `sent` alone does not establish receipt.
7. Restore disabled preview switches after testing. Finish authoritative Replit data reconciliation and production preparation, then obtain final live-domain approval. Kim's CMS changes still affect the editor preview until production publishing is connected and tested.

## References checked December 1, 2026

- [Resend pricing](https://resend.com/pricing)
- [Cloudflare Workers integration](https://resend.com/docs/send-with-cloudflare-workers)
- [Add and verify a domain](https://resend.com/docs/add-a-domain)
- [Send email API](https://resend.com/docs/api-reference/emails/send-email)
- [Idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

Cloudflare's own Email Sending service currently allows only verified destination addresses on its Free plan; arbitrary customer recipients require Workers Paid. It was not activated because this project requires free customer email delivery. See [Cloudflare Email Service](https://developers.cloudflare.com/email-service/).

## One-time retry prepared after key setup

The private dashboard now has an explicit migration-email test control. `/api/admin/email-test` requires the exact private preview hostname, a valid human Access session, same-origin POST and rate limiting. It is unavailable after December 1 UTC, on production, with enabled switches, or with any unexpected data. It only accepts the existing synthetic Jared claim and its two pending jobs, each with one prior `delivery_failed` result from the original SMTP implementation (the later diagnostic separately returned `ESOCKET`). It preserves those SMTP attempt counters and permits at most two further attempts through the normal outbox and Resend transport, with an invocation-only daily cap of four. Persistent email and write switches stay false and the normal daily cap stays two. Changed recipients, imported/customer data, repeated clicks, concurrency and failures are covered by tests. This control does not automatically run on deployment; actual inbox receipt must still be checked.

The first Resend test click at about 1:00 p.m. Central stopped before sending because its guard expected the newer diagnostic label rather than the original stored `delivery_failed` label. Inspection of commit `08c1690` confirmed the original format. The guard was corrected to that exact legacy label, without changing recipients, counters, eligibility or the two-attempt cap.
