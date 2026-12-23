# Creem Test Mode handoff — 2026-12-04

## Scope and isolation

This is a sandbox checkout for the SaaS demo planning pack. It never calls `api.creem.io`; checkout creation and refund verification use `https://test-api.creem.io`. The test ledger lives in `creem_test_orders`, `creem_test_events`, and `creem_test_refunds`, not in `commercial_events` or the live revenue report. The first order used the Markdown fixture `workers/automiora-api/test-assets/saas-demo-planning-pack.md`; the second used the candidate ZIP listed below. Neither is an approved paid product.

Local synthetic tests cover signed and unsigned callbacks, duplicate purchase and refund events, fulfillment, HEAD semantics, refund reconciliation, and access revocation. Server operations subsequently completed two merchant Test Mode orders and refunds in the isolated Worker; the reported results are recorded below separately from the local tests.

## Isolated deployment contract for server operations

1. Copy `workers/automiora-api/wrangler.creem-test.example.toml` to an untracked `wrangler.creem-test.toml`. The template is set to the planned `automiora-api-creem-test` Worker and `creem-test-api.automiora.com` custom domain, with the independently created `automiora-site-test` D1 (`d60c786b-8f01-4d48-a98a-ddf2ab2a1c21`) and `automiora-site-assets-test` R2. Verify those bindings before every deploy. Never use `automiora-api`, `automiora-site-prod`, or the production R2 bucket.
   The template sets `CREEM_TEST_ONLY=true`; it closes unrelated lead and operations routes on this isolated hostname.
2. Upload `workers/automiora-api/test-assets/saas-demo-planning-pack.md` to the test R2 key `test-products/saas-demo-planning-pack.md`. The key must match `CREEM_TEST_R2_OBJECT_KEY`.
3. Apply `workers/automiora-api/schema.sql` only to the isolated test D1 after verifying its resource name and ID. This schema also creates the existing lead tables in that *test* database. Do not use the repository's `worker:d1:apply` shortcut: it explicitly targets production.
4. Set `CREEM_TEST_API_KEY`, `CREEM_TEST_WEBHOOK_SECRET`, and `OPS_API_TOKEN` as Worker Secrets. An email provider is optional for the sandbox: if an already authorized Resend identity exists, also set `RESEND_API_KEY`, `EMAIL_DELIVERY_PROVIDER=resend`, and `ASSET_FROM_EMAIL`. If it does not, leave `EMAIL_DELIVERY_PROVIDER` blank; the verified success page still provides delivery after the webhook. No key belongs in the TOML, chat, logs, or repository.
5. Set `CREEM_TEST_PRODUCT_ID` to the merchant-approved xentiora one-time **Test Mode** product for the planning-pack sample (USD 1.00 is a test amount, not a live price). The return URL is `https://creem-test-api.automiora.com/v1/creem-test/success` because Creem's observed browser redirect appends `checkout_id` itself; the confirmation page also accepts the earlier `session` parameter. The isolated Worker queries Creem Test Mode and its test order before showing the download link; it does not use production Pages.
6. Deploy only the copied test TOML after checking bindings. In Creem Dashboard Test Mode, register `POST https://creem-test-api.automiora.com/v1/creem-test/webhook` for `checkout.completed` and `refund.created`. The path is public and checks the `creem-signature` HMAC of the raw body. Creem has no fixed webhook source IP.

After verifying the copied TOML has the confirmed test bindings, the exact migration and object upload commands are:

```sh
rtk pnpm exec wrangler d1 execute automiora-site-test --remote --file workers/automiora-api/schema.sql --config workers/automiora-api/wrangler.creem-test.toml
rtk pnpm exec wrangler r2 object put automiora-site-assets-test/test-products/saas-demo-planning-pack.md --remote --file workers/automiora-api/test-assets/saas-demo-planning-pack.md --content-type text/markdown --config workers/automiora-api/wrangler.creem-test.toml
rtk pnpm exec wrangler deploy --config workers/automiora-api/wrangler.creem-test.toml
```

The test Worker API is:

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/v1/ops/creem-test/checkouts` | `Authorization: Bearer <OPS_API_TOKEN>` | Create a Creem hosted Test Mode checkout for the configured product. No client price or product override. |
| POST | `/v1/creem-test/webhook` | Creem signature | Record paid order or verified refund. Other event types are acknowledged and ignored. |
| GET, HEAD | `/v1/creem-test/deliver/:token` | Unpredictable token | Serve the test R2 file; full refund revokes access. HEAD has no delivery side effect. |
| GET | `/v1/ops/creem-test/summary` | Ops token | Currency grouped test paid, refunded, net minor units, order and delivery counts. |
| GET | `/v1/creem-test/success?checkout_id=...` (also `session=...`) | Checkout ID plus server verification | Show a delivery link only after Creem Test Mode confirms paid checkout and local order matches. |

The webhook sends one email with the stable delivery URL if the existing mail provider is configured. Without a provider it returns HTTP 200 and records `email_status=not_configured`; the verified success page is the test delivery path. An actual provider error returns 503 for Creem retry. A crash during dispatch can leave `email_status=dispatching`, which requires manual review before retrying to avoid duplicate mail. The callback does not output customer details or secrets.

## Acceptance in the isolated merchant Test Mode

1. Confirm Worker bindings are the test D1/R2, the configured product is `mode=test` and one-time, and the test R2 object exists.
2. Call the protected checkout route and confirm a `mode=test` hosted `checkout_url` is returned. Complete it using Creem's Test Mode payment instructions only; no real card or real charge.
3. Check Creem Test Mode webhook delivery shows HTTP 200; test D1 has one order and one event; the verified success page or optional email link downloads the test file. Repeat the exact signed callback using Creem's resend and confirm one order, one token, and one event ID (and one email if configured).
4. Refund the Test Mode order in the merchant dashboard, verify `refund.created` HTTP 200, one refund row, and test ledger `net_minor = paid_minor - refunded_minor` for that currency. After a full refund, delivery returns 410.
5. Compare order and refund amounts in minor units with the Creem Test Mode dashboard. The ledger prefers `order.amount_paid` and falls back to `order.amount`, which may exclude tax. `paid_source` records which field was used; any dashboard discrepancy requires reconciliation before commercial use.

No production Worker deployment, production D1 migration, public checkout CTA, live transaction, merchant settlement change, or formal sale is included in this handoff.

## Second-order ZIP acceptance after compatibility fix

The first merchant Test Mode order used the Markdown fixture and was fully refunded: one USD 1.00 paid order, one stable entitlement after a repeated `checkout.completed`, one USD 1.00 refund, and zero net test minor units; production `commercial_events` remained empty. The first browser redirect used `checkout_id`, and the official test API returned `https://creem.io/test/checkout/<product_id>/<checkout_id>`, which exposed the original checkout URL and redirect compatibility bugs. The checkout URL validator now compares both path IDs with the configured product and API response IDs, while allowing the documented legacy checkout host. The second order started at the protected application checkout endpoint, then completed via the browser's unmodified success URL.

The candidate file is `/Users/max/.orca/bots/bot-4/deliverables/automiora-demo-planning-kit/Automiora-SaaS-Demo-Planning-Kit-v1-Sample.zip`, and the test R2 key is `test-products/Automiora-SaaS-Demo-Planning-Kit-v1-Sample.zip`. The candidate local SHA-256 is `1f715cae27648d0107be5d0ec69c4a9101f685a5f10a7761220f58a3a29ed468` (85,399 bytes).

Server operations reported the following merchant Test Mode result on 2026-12-04 for **one new ZIP order**, separate from the first refunded Markdown order:

| Check | Observed sandbox result |
| --- | --- |
| Deployment | `automiora-api-creem-test` at commit `eb04fb1b84e1654fe5000f240c89f167d6b07932`, deployment `6c348c12-7410-4a66-ab0d-a62d6db917c2`, 100% traffic; only test D1/R2 and `CREEM_TEST_ONLY=true`. |
| Application checkout | Authenticated `POST /v1/ops/creem-test/checkouts` returned HTTP 200 and the Creem hosted Test Mode URL with both product and checkout ID path segments. |
| Browser redirect | Official Test Mode payment returned naturally with `checkout_id`; the confirmation page verified Creem and the matching local order, then displayed the download link. Mismatched `checkout_id` and `session` returned 400. |
| ZIP delivery | HEAD returned 200 with `application/zip`, `Automiora-SaaS-Demo-Planning-Kit-v1-Sample.zip`, and 85,399 bytes without increasing delivery count; GET returned the same headers and bytes with SHA-256 `1f715cae27648d0107be5d0ec69c4a9101f685a5f10a7761220f58a3a29ed468`, increasing this order's delivery count to one. |
| Duplicate callback | Resending this order's `checkout.completed` returned 200; the order count and entitlement token stayed unchanged. |
| Refund | A full USD 1.00 Test Mode refund recorded `paid_minor=100`, `refunded_minor=100`, `net_minor=0`, `status=refunded`; GET, HEAD, and confirmation page then returned 410. |
| Isolated ledger | Both refunded test orders together: two orders, six webhook events, two refunds, USD 200 minor units paid and refunded, zero net, two total deliveries; `commercial_events=0`. |

These merchant observations come from server operations' deployment and test D1/Creem records. This worker independently checked only status codes on the isolated domain after deployment: `/health` 200, the unrelated `/v1/ops/summary` 404, and invalid `checkout_id` 400. No buyer data, payment secrets, delivery token, or production data was read for this report.
