# Automiora planning kit launch candidate — 2026-12-06

## Scope and current state

This is a local candidate, not a live offer. The [review page](automiora-storefront/index.html) is outside `public/` and has a disabled checkout button. No production Worker, D1 migration, R2 upload, Creem product, live checkout, or real charge was performed.

**Offer:** Automiora SaaS Demo Planning Kit, USD 9.90 (990 minor units), one-time. Buyer may use and adapt the files for personal and client projects and deliver finished work. Resale or distribution of the original templates or editable template derivatives is prohibited. A buyer may request a full refund within seven days of purchase. A successful full refund revokes the download entitlement; the refund is processed by the merchant, not automatically by this Worker.

The accepted sample ZIP at `/Users/max/.orca/bots/bot-4/deliverables/automiora-demo-planning-kit/Automiora-SaaS-Demo-Planning-Kit-v1-Sample.zip` was verified at SHA-256 `1f715cae27648d0107be5d0ec69c4a9101f685a5f10a7761220f58a3a29ed468` (85,399 bytes). Its 19 workbook/template/example files are reused byte for byte. `scripts/prepare-planning-kit-candidate.py` replaces only the sample draft notice in `START-HERE.md`, removes “Sample” from the archive folder name, and adds `LICENSE.md`. Tracked candidate: `workers/automiora-api/product-assets/Automiora-SaaS-Demo-Planning-Kit-v1.zip`, SHA-256 `c0945228ebf9975e398e19d77c0a8cc07539982c6d5c25df5012c37adef91bb3`. Its license names the verified merchant support address `support@xentiora.com` for refund requests. The accepted sample ZIP remains unchanged.

## Configuration boundary

| | Test Mode | Production candidate |
| --- | --- | --- |
| API | `https://test-api.creem.io` | `https://api.creem.io` |
| Worker config | `wrangler.creem-test.example.toml`, separate `automiora-api-creem-test` | `wrangler.creem-live.example.toml`, `automiora-api` |
| Gate | `CREEM_TEST_ONLY=true` | `CREEM_LIVE_ENABLED=false` until approved |
| D1 tables | `creem_test_orders/events/refunds` in test D1 | `creem_live_orders/events/refunds` in production D1 |
| R2 | `automiora-site-assets-test`, `test-products/` | `automiora-site-assets-prod`, `products/` |
| Product | Merchant Test Mode product, historical USD 1.00 test | New merchant-approved production product, USD 9.90, one-time |
| Secrets | `CREEM_TEST_API_KEY`, `CREEM_TEST_WEBHOOK_SECRET` | `CREEM_LIVE_API_KEY`, `CREEM_LIVE_WEBHOOK_SECRET` |

The production module requires the explicit enable flag, non-placeholder product ID, API key, webhook secret, object key, and asset slug. Checkout creation retrieves the production product and requires active, one-time, USD 990. The public checkout endpoint accepts no product or price from the buyer. A signed `checkout.completed` must report production mode, matching product, USD, and 990 base amount. `amount_paid` is booked when present because it may include tax; otherwise the fallback is `amount`. The ledger stores `price_minor=990` separately from `paid_minor` and records `paid_source`. A full verified `refund.created` sets status to `refunded` and GET/HEAD delivery to 410. The test ledger and legacy `commercial_events` are untouched.

`/v1/ops/creem-live/summary` requires `OPS_API_TOKEN`. It groups paid, refunded, and net minor units by currency, plus orders and downloads. **Net here means paid less refunds before processor fees and settlement adjustments.** It is not merchant payout or recognized profit. Compare order IDs, amount paid, refund IDs, fees, tax, and settlement in the Creem Dashboard before financial reporting. No order PII should be pasted into handoff reports.

## Merchant launch handoff

1. Review the candidate ZIP and [product page](automiora-storefront/index.html), including license and refund copy. The merchant's existing support channel is `mailto:support@xentiora.com`, verified from the public footer of the Creem Live Mode registered store `https://geo.xentiora.com/` on 2026-12-06. Confirm tax mode, discount policy, and any legal copy with the merchant.
2. Create the **production** one-time Creem product at USD 9.90 only after explicit merchant authorization. Confirm `mode=prod`, `billing_type=onetime`, `currency=USD`, `price=990`, active status, and that discounts cannot cause an unexpected amount. Record the product ID as a Worker variable; keep API key and webhook signing secret as Worker secrets.
3. Copy and review `wrangler.creem-live.example.toml` against the actual production Worker bindings. Apply `schema.sql` to production D1 only after approval and backup. The new tables use `CREATE TABLE IF NOT EXISTS`; local SQLite testing confirmed reapplication preserves existing test rows. Do not use the test D1/R2 bindings in production.
4. Upload the exact candidate ZIP to `products/Automiora-SaaS-Demo-Planning-Kit-v1.zip` in production R2 and verify its SHA-256. Register the production Creem webhook at `POST https://api.automiora.com/v1/creem-live/webhook` for `checkout.completed` and `refund.created`. Verify signed callback retries and the return URL `https://api.automiora.com/v1/creem-live/success` using merchant-controlled production checks before public sale.
5. Set `CREEM_LIVE_ENABLED=true` only after the product, D1, R2, webhook, email sender or success-page download, and production rate limit for `/v1/creem-live/checkouts` are ready. Publish an approved version of the page with a checkout control calling `POST /v1/creem-live/checkouts` and redirecting only to the returned Creem URL. Keep the review page disabled until that last step. Perform a merchant-approved live purchase and refund, then reconcile the ledger and delivery revocation before general release.

## Local verification

`rtk pnpm run validate` covers lint, build, Pages staging, and synthetic D1 tests. `test/creem-live.test.mjs` verifies disabled checkout, product price check, signed callback, order deduplication, schema reapplication, test/live ledger separation, ZIP HEAD/GET, refund accounting, and full-refund revocation. The existing Test Mode suite remains green. These checks do not establish live provider acceptance, payout accuracy, email deliverability, or approval to publish.

Source guidance for API modes, product lookup, checkout and transaction fields: [Creem API reference](https://docs.creem.io/skills/creem-api/REFERENCE); for signed events and refunds: [Creem webhook reference](https://docs.creem.io/skills/creem-api/WEBHOOKS).
