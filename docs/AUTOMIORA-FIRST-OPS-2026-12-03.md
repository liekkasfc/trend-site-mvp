# Automiora first operations audit — 2026-12-03

## Scope and ownership

Owned paths for this worker: `workers/automiora-api/src/index.ts`, `test/ops-auth.test.mjs`, and this report. Forbidden paths: `openwiki/**`, `AGENTS.md`, `CLAUDE.md`, `.github/workflows/**`, `pnpm-lock.yaml`, all configuration and schema files, release scripts, and branch integration. No real payment or production order was created.

## Production observations and local evidence

| Claim | Evidence | Limit |
| --- | --- | --- |
| Main is `363e8a3`; existing release branch is `codex/automiora-release-contract-stabilization` at `dbe52f4`. | `rtk git branch -avv`; `rtk git log -1 --oneline codex/automiora-release-contract-stabilization` | The release branch has extensive page changes; its Worker source has no payment, refund, or ops auth route. |
| Public site, pricing, and template pages were HTTP 200. | Status-only requests to `/`, `/pricing/`, `/templates/` on 2026-12-03. | The `$200` number on pricing is a third-party pilot cost anchor, not Automiora's sale price. |
| Production Worker had D1/R2 and Turnstile, but no configured email provider. | `GET https://api.automiora.com/health` before containment. | Health is not evidence that a buyer received an email. |
| Before containment, anonymous `GET /v1/ops/queue` returned HTTP 200 with 21,403 response bytes; summary also returned 200. | Status and byte-count probes only; response bodies were not read or retained. | The queue selects owner email, notes, and entity IDs, and write routes had no auth in source. This is a production security incident. |
| A Worker auth guard was deployed as version `cde7ebce-eb25-4bae-94bb-95ce3c582fe2`. | Wrangler deployment receipt on 2026-12-03. | The production restriction and public route status after deployment are for server operations to verify. No further production probe was made after handoff. |

## Current commercial chain

- Public resources are a prompt pack, workflow checklist, and comparison worksheet, reached through lead forms and token delivery. The current Worker issues tokens and records download events; repeated GET requests increment `delivery_count`. These are free-resource interactions, not paid fulfillment or idempotent order delivery.
- No payment provider SDK or callback, order table, refund handler, processor fee import, or merchant settlement reconciliation exists in main or the inspected release branch. `commercial_events.value_usd` is manually writable by the ops API, and `commercial:ops` sums all event amounts as `revenueUsd`; that number is **not verified revenue**. Costs and refund liabilities are not represented.
- The latest local `commercial-ops.json` snapshot found in the release checkout is dated 2026-05-04: 11 leads, 11 delivered assets, zero won events, and `$0` recorded event value. It is historical, not today's production order ledger.
- Sandbox payment callback, duplicate callback, paid delivery, and refund accounting cannot be tested against a real provider until a merchant-owned sandbox account, test credentials, webhook signing secret, product/price, and refund policy are supplied. No live charge, purchase, or settlement change was made.

## Read-only search and analytics baseline

Existing Google service-account credentials from the authorized release checkout were reused without printing them. Direct API reads for 2026-11-03 through 2026-12-02 returned GSC 520 impressions and 1 click; GA4 returned 89 sessions and 303 events. A selected GA4 event report returned one `asset_cta_click`, with no `purchase`, `refund`, `asset_form_submit`, `asset_delivery`, or `generate_lead` rows. These are analytics counts, not verified sales or payment ledger entries. The current worktree alone does not carry the credentials; the release checkout `.env` does.

## Security action and next verification

Local guard requires `Authorization: Bearer <OPS_API_TOKEN>` for every method on `/v1/ops/*` and returns 503 when the Worker secret is absent. Synthetic tests prove anonymous and wrong-token requests stop before D1; a valid token reaches the summary handler. No repository caller uses the ops HTTP API; `commercial:ops` queries D1 directly.

Server operations should inspect the deployed Worker version, verify status only for anonymous GET/POST/OPTIONS under `/v1/ops/*`, and verify public health, lead-form routing, and a synthetic HEAD delivery check without reading buyer data. Then configure `OPS_API_TOKEN` as a Worker secret through [Cloudflare Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/) and keep it out of source and logs. A temporary [Cloudflare WAF custom rule](https://developers.cloudflare.com/waf/custom-rules/create-dashboard/) can block `http.host eq "api.automiora.com" and starts_with(http.request.uri.path, "/v1/ops/")` while access is reviewed; do not protect the entire Worker because public lead and delivery routes share it. Check [Worker logs](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/) and Security Events for earlier access; this worker's credential could read zone metadata but received HTTP 403 on WAF rulesets, and no log access was established.

## First sellable product and priority

The best first SKU is an **editable SaaS product-demo planning kit**: a shot planner, prompt matrix, review checklist, and cost worksheet with one filled example and a clear reuse license. The live template page already establishes this buyer task. Paid contents must add concrete editable files and worked examples beyond the existing free downloads. Price, tax treatment, merchant account, refund terms, and delivery entitlement must be approved by the merchant before checkout goes live.

The first priority is to complete production ops access containment and review access logs. Next, obtain merchant sandbox access and implement a signed payment webhook, unique processor event/order constraints, entitlement issuance, refund reversals, and gross/fee/refund/net reporting. Only after sandbox callback replay and refund tests pass should the SKU be published. GSC and GA4 access already works for read-only baselines; payment-provider authorization and current D1 financial read permission remain missing here.
