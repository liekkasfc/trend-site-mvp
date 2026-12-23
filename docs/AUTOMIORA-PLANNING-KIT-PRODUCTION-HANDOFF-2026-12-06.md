# Automiora planning kit production handoff

## Release boundary

Merchant approved a one-time USD 9.90 offer and use of the existing store support channel. Server operations is the sole production publisher. This repository worker prepares the reviewable files and read-only acceptance evidence; it does not create a real order or charge a card.

Public offer URL: `https://automiora.com/planning-kit/`. The existing `/templates/` page links to it. The offer states personal and client-project use, prohibits resale or redistribution of original/editable templates, and offers a full refund request within seven days of purchase. The public page gets the verified store support contact during archive preparation. A completed full refund revokes GET and HEAD download access with 410.

## Files and hashes

| Item | Location / value |
| --- | --- |
| Accepted live Pages baseline | `release-artifacts/automiora-live-20261204.tar.gz`, SHA-256 `fdff59de67a1173715ff39fc86db686e6b41241c4be1bb11d1ab79566ac6d512` |
| Approved ZIP candidate | `workers/automiora-api/product-assets/Automiora-SaaS-Demo-Planning-Kit-v1.zip`, SHA-256 `c0945228ebf9975e398e19d77c0a8cc07539982c6d5c25df5012c37adef91bb3` |
| Public page source | `docs/automiora-storefront/publish.html` |
| Archive builder | `scripts/prepare-planning-kit-release.py` |
| Final Pages archive | `release-artifacts/planning-kit-release-20261206/site.tar.gz`, SHA-256 `f22b74fccbee793ce4d24285176577c229cd8f3724abf164588bfb38e723a54d` |
| Final Pages manifest and extracted site | `release-artifacts/planning-kit-release-20261206/MANIFEST.json` and `site/` |
| Verified support contact | `mailto:support@xentiora.com`, public `SUPPORT` footer at Creem Live Mode registered store `https://geo.xentiora.com/` (read-only check 2026-12-06) |

The builder checks the baseline archive hash, validates the support URL, adds `/planning-kit/index.html`, adds a link to `/templates/index.html`, and updates `sitemap.xml`. It compares all other extracted files byte for byte, fails if internal `ops/` or generated reports appear, and writes `site/`, `site.tar.gz`, and `MANIFEST.json`. The final manifest records 76 site files: the new planning-kit page, two changed existing files, and 73 files preserved byte for byte. The repository's current `public/` tree is older than the live site; deploying ordinary `dist-pages/` would roll back live pages. Server operations must verify the active deployment against the baseline before using the archive.

Read-only preflight on 2026-12-06 matched the public `/templates/` (`e734f864610f7b31e76c699b3833633b6792c9b721aae3f6c00b78b9dbd1adad`), `/sitemap.xml` (`950579bca3921f545f6c6259dd51c33ec467a34b044e283262fdc1471793ecc2`), and homepage (`ec31cee1b2424c5c36fed661a2a1d5a484c4099b5028be824afbaa3d0e2e1b27`) bytes to the accepted baseline. `www.automiora.com/templates/` returned a 301 to the apex URL. `/ops/` and `/generated/pipeline-report.json` returned 403. `/planning-kit/` returned 200 with the same bytes and canonical URL as the homepage, showing a site fallback rather than a published product page. These public checks do not prove that every file in the active Pages deployment matches the baseline; server operations must compare the active deployment before publication.

## Production bindings and deployment order — server operations only

1. Confirm the merchant's production Creem account and existing store support contact. Create/verify one active `mode=prod`, `billing_type=onetime`, `currency=USD`, `price=990` product. Confirm tax and discount settings before opening public checkout. A discount changing the base order amount would fail the Worker fulfillment check.
2. Verify current Worker bindings before any mutation: production D1 `automiora-site-prod` (`d366e0fc-6274-4b69-91a6-4ff4845e08b0`), production R2 `automiora-site-assets-prod`, route `api.automiora.com`. Never use `automiora-site-test`, `automiora-site-assets-test`, or the Test Mode API key. Apply only the necessary `CREEM_LIVE_*` vars to the current production config; do not replace unrelated current settings with the example TOML wholesale.
3. Back up production D1 and apply `workers/automiora-api/schema.sql` only after checking the target binding. The added `creem_live_orders`, `creem_live_events`, and `creem_live_refunds` tables are separate from the Test Mode and legacy commercial tables. `CREATE TABLE IF NOT EXISTS` is locally tested for repeated application with existing rows.
4. Upload the approved ZIP to R2 key `products/Automiora-SaaS-Demo-Planning-Kit-v1.zip`; verify the uploaded object's bytes against the recorded ZIP SHA-256. Set production secrets `CREEM_LIVE_API_KEY` and `CREEM_LIVE_WEBHOOK_SECRET` without putting values in source or reports. Register signed `checkout.completed` and `refund.created` webhook deliveries at `https://api.automiora.com/v1/creem-live/webhook`.
5. Deploy the production Worker with `CREEM_LIVE_ENABLED=false` and verify existing lead/consult routes still work. After the product, R2, D1, webhook, return URL, and rate limit for public checkout creation are ready, set `CREEM_LIVE_ENABLED=true`. Keep the public page unpublished until these checks pass. Publish the verified overlay `site/` to the existing Pages project; do not run `release:prod` from this older checkout.

## Acceptance without a real order

- Read-only public checks: `/planning-kit/` returns 200 HTML with `$9.90`, license, seven-day refund text, verified support link, and canonical URL; `/templates/` contains the new link; `/sitemap.xml` contains the offer once; existing public routes retain their pre-release hashes. Confirm `www` redirects to apex and internal `/ops/` and generated reports remain absent.
- Production checkout check, if the merchant authorizes creating an unpaid checkout session: `POST /v1/creem-live/checkouts` returns only `mode=prod` and a Creem-hosted URL after the Worker verifies the configured product. Open the hosted checkout and confirm the displayed one-time USD 9.90 base price and tax presentation, then stop before payment. Do not enter card details or complete a real order for this acceptance.
- Order accounting: authenticated `GET /v1/ops/creem-live/summary` should show no unexplained production orders before launch. Once legitimate customer orders exist, reconcile `paid_minor`, `refunded_minor`, and `net_minor=paid-refunded` by currency with Creem orders and refunds. This net is before processor fees and settlements. Compare event/order uniqueness and refund status using merchant-side records; do not expose customer email or delivery tokens in reports.
- Refund and delivery: the already accepted Test Mode path demonstrated duplicate callback idempotency, ZIP HEAD/GET, full-refund accounting, and 410 revocation. Production refund behavior remains unproven until a legitimate order is later refunded. Do not manufacture a live order for this check.

Server operations should return the active Pages deployment ID, Worker version/deployment ID, verified product attributes, public URL status, offer page hash, ZIP object hash, webhook configuration status, and a redacted summary. Any failure to match the live baseline, product price, or support contact is a launch blocker.
