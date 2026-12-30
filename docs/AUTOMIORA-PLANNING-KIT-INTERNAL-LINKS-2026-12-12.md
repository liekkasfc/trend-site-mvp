# Planning kit internal links Pages overlay — 2026-12-12 JST

## Source, funnel context, and boundary

Live production Pages deployment `7c396ce7-41da-4618-8ee3-56b8ce257ee6` (deployed 2026-12-11 from PR #7's candidate archive) serves the 76-file static Pages archive, not this repository's `public/` tree. Funnel diagnostics on 2026-12-12 showed that 100% of real GA4 traffic (22/22 sessions on 2026-12-06..12-11) landed on `/`, and 100% of GSC impressions (109/109 on 2026-12-06..12-12) landed on `/best-tools/` (96), `/hire/ai-video-editor/` (9), and `/pricing/` (4). None of those four pages linked to `/planning-kit/`; only `/templates/` (unknown to Google) linked to `/planning-kit/`, and `sitemap.xml` had not been refreshed since `2026-07-15`.

This PR carries only [the mechanical overlay patch](../release-patches/planning-kit-internal-links.patch), [the local verification script](../scripts/verify-planning-kit-internal-links.mjs), and this handoff document. It does not import the unmerged `sandtiger` branch or modify `site/planning-kit/index.html`, the other 70 unchanged static files, the Worker, D1, R2, Creem product/webhook, price (`USD 9.90`), sales terms, WAF, or Cloudflare Access. Do not deploy this repository's `dist/` or `public/` in place of the verified Pages archive.

## Verified baseline, candidate archive, and file hashes

- **Verified baseline archive (live deployment `7c396ce7-41da-4618-8ee3-56b8ce257ee6`):**
  - Path (local): `../automiora-planning-kit-analytics/release-artifacts/planning-kit-ga4-20261211/site.tar.gz`
  - SHA-256: `4d752bfd839c575ba0bbd3a22d4226ed507f83b64006df234853ec8f069aae6c`
  - Regular file count: `76`
- **Local candidate archive (not committed to git):**
  - Path (local): `release-artifacts/planning-kit-internal-links-20261212/site.tar.gz`
  - SHA-256: `2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad`
  - Regular file count: `76` (zero macOS metadata files)
- **Unchanged product page (must remain byte-for-byte identical):**
  - `site/planning-kit/index.html` SHA-256: `8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a`

| File inside archive | Baseline SHA-256 (`planning-kit-ga4-20261211`) | Candidate SHA-256 (`planning-kit-internal-links-20261212`) |
| --- | --- | --- |
| `site/index.html` | `ec31cee1b2424c5c36fed661a2a1d5a484c4099b5028be824afbaa3d0e2e1b27` | `6cdb1e844a81a63e774a464a5f82262318fef37f683c1a3f00b1b4260fd6a5e4` |
| `site/best-tools/index.html` | `3512d734e0d4933f7fada760d3c6afeec1acb075016bf299c1a18b121745c7c3` | `8844bb5c914dc679ff43bce7c3e0dcce0a29e65a2a05bf23f0468e917a1f72b6` |
| `site/pricing/index.html` | `7da0b721a52540f5d8adba11a91f7bdba976f9e36e5eb48711f0d920ebd3fd16` | `92b17175d98fccfcada9daaddc7377c1bb889f596cec000fd8fb4d64ff7339c7` |
| `site/hire/ai-video-editor/index.html` | `4b7dad72d93258a7252c749a0efbdcc76809e64371e69fe5c6081205c7116b05` | `3088c1e9d857470263a352383f5ceebd5e143732112b19947699fef69eb6352d` |
| `site/sitemap.xml` | `75fbd3fca7a625bff866c226df177c6c80eee49a576f62f1bd08b9dd12a4c1c1` | `90b47e49e1a1776f1bc7da5d0ebeb8802a1c6652ee2be130f9b635bfd4f722d9` |

All other 71 files in the 76-file archive (including `site/planning-kit/index.html`) compare byte-for-byte identical.

## Change summary and local acceptance results

1. **Four HTML entry pages (`site/index.html`, `site/best-tools/index.html`, `site/pricing/index.html`, `site/hire/ai-video-editor/index.html`):**
   - Added a light-theme-consistent, responsive Automiora SaaS Demo Planning Kit section/card linking to `/planning-kit/` (plus a tracked `/planning-kit/` link in the homepage `.deep-link-row`).
   - Used verified offer copy matching `/templates/` and `/planning-kit/`: `Automiora SaaS Demo Planning Kit`, `$9.90 USD` / `USD 9.90 one-time`, editable storyboard, 12-prompt matrix, 24-check review checklist, cost budget worksheet, filled fictional PulseDesk example, Excel/Google Sheets/Apple Numbers/CSV/Markdown compatibility, private ZIP download for verified orders, and `7-day full refund`.
   - Wired the CTA links to each page's existing GA4 `[data-ga4-event]` click handler (`data-ga4-event="asset_cta_click"`, `data-ga4-label="Automiora SaaS Demo Planning Kit ($9.90 USD)"`, `data-ga4-cta-title="Automiora SaaS Demo Planning Kit"`), extending `cta_title` lookup to `element.dataset.ga4CtaTitle || "<existing default>"` so existing CTAs keep their exact original payloads while Planning Kit clicks report unified `cta_title: "Automiora SaaS Demo Planning Kit"`. No `purchase` event and no order/customer/token/checkout/payment fields are emitted.
   - Preserved existing `<title>`, `<meta name="description">`, `<link rel="canonical">`, JSON-LD, single `<h1>`, and all existing CTAs.
2. **Sitemap refresh (`site/sitemap.xml`):**
   - Preserved all 14 `<url>` entries.
   - Added `<lastmod>2026-12-12T00:00:00.000Z</lastmod>` to `https://automiora.com/planning-kit/` and updated `<lastmod>` to `2026-12-12T00:00:00.000Z` for `/`, `/best-tools/`, `/pricing/`, and `/hire/ai-video-editor/`.
3. **Automated local acceptance (`scripts/verify-planning-kit-internal-links.mjs`):**
   - Passed clean `--dry-run` and real `patch -p1` against a fresh extraction of `planning-kit-ga4-20261211/site.tar.gz`.
   - Verified exactly 5/76 files changed and 71/76 files (including `site/planning-kit/index.html`) byte-for-byte unchanged.
   - Verified all 4 HTML pages' metadata/H1 integrity, balanced tags, offer copy, and Node VM GA4 `asset_cta_click` emission (zero `purchase` events, zero sensitive keys/values, backward-compatible existing CTA payloads).
   - Verified `site/sitemap.xml` parses as strict XML with 14 `<url>` entries and expected `<lastmod>` timestamps.

## Server operations (`服务器运维`): independent acceptance, release, and rollback

### 1. Verify active Pages baseline

Confirm the active Cloudflare Pages production deployment is `7c396ce7-41da-4618-8ee3-56b8ce257ee6` and matches the verified baseline archive (`planning-kit-ga4-20261211/site.tar.gz`). Confirm Worker, D1, R2, Creem Live product (`USD 9.90` one-time), WAF, and Access rules are untouched. Stop if the baseline differs.

```bash
BASELINE_ARCHIVE="/path/to/planning-kit-ga4-20261211/site.tar.gz"
PATCH_FILE="/absolute/path/to/release-patches/planning-kit-internal-links.patch"

shasum -a 256 "$BASELINE_ARCHIVE"
# Expected: 4d752bfd839c575ba0bbd3a22d4226ed507f83b64006df234853ec8f069aae6c
```

### 2. Apply patch cleanly and verify 71/76 byte-for-byte parity

```bash
WORKDIR="$(mktemp -d)"
mkdir -p "$WORKDIR/baseline" "$WORKDIR/candidate"
tar -xzf "$BASELINE_ARCHIVE" -C "$WORKDIR/baseline"
tar -xzf "$BASELINE_ARCHIVE" -C "$WORKDIR/candidate"

# Dry-run, then apply from site/ root
(cd "$WORKDIR/candidate/site" && patch --dry-run -p1 -i "$PATCH_FILE")
(cd "$WORKDIR/candidate/site" && patch -p1 -i "$PATCH_FILE")

# Verify site/planning-kit/index.html is unchanged
shasum -a 256 "$WORKDIR/candidate/site/planning-kit/index.html"
# Expected: 8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a

# Verify exact 5 modified files and their SHA-256 hashes
shasum -a 256 \
  "$WORKDIR/candidate/site/index.html" \
  "$WORKDIR/candidate/site/best-tools/index.html" \
  "$WORKDIR/candidate/site/pricing/index.html" \
  "$WORKDIR/candidate/site/hire/ai-video-editor/index.html" \
  "$WORKDIR/candidate/site/sitemap.xml"

# Package candidate archive without macOS AppleDouble files
COPYFILE_DISABLE=1 tar -czf "$WORKDIR/site.tar.gz" -C "$WORKDIR/candidate" site
shasum -a 256 "$WORKDIR/site.tar.gz"

# Run automated 76-file diff, HTML/XML, and Node VM GA4 verification
node scripts/verify-planning-kit-internal-links.mjs \
  --baseline "$BASELINE_ARCHIVE" \
  --patch "$PATCH_FILE" \
  --candidate "$WORKDIR/site.tar.gz"
```

### 3. Synthetic GA4 click-tracking verification (pre-publish / post-publish)

Using a preview or post-publish browser session with identified synthetic parameters (for example `?utm_source=ops_synthetic&utm_medium=qa&utm_campaign=planning_kit_internal_links_20261212`), visit `/`, `/best-tools/`, `/pricing/`, and `/hire/ai-video-editor/` on desktop and mobile viewports:

- Confirm the `Automiora SaaS Demo Planning Kit` card renders cleanly with high contrast, `$9.90 USD` / `USD 9.90 one-time` copy, and `7-day full refund` notice.
- Click the `/planning-kit/` CTA link and inspect GA4 network/DebugView: confirm one `asset_cta_click` event fires to `G-0YDYHQCDQC` with `page_path` matching the source page, `cta_title: "Automiora SaaS Demo Planning Kit"`, and `event_label` containing `Automiora SaaS Demo Planning Kit ($9.90 USD)`.
- Confirm no `purchase` event and no sensitive query/order/customer/token/checkout values are transmitted.
- Confirm navigation lands on `https://automiora.com/planning-kit/` (HTTP 200) without triggering a live checkout or payment.

### 4. Publish and post-publish checks

Publish `$WORKDIR/candidate/site` to the existing Cloudflare Pages production project only after independent server-ops review:

```bash
# Example Wrangler Pages deploy (run with server-ops credentials only)
wrangler pages deploy "$WORKDIR/candidate/site" --project-name <existing-pages-project> --branch main
```

After deployment:
- Recheck HTTP 200 on apex `/`, `/best-tools/`, `/pricing/`, `/hire/ai-video-editor/`, `/planning-kit/`, `/templates/`, and `/sitemap.xml`, plus `www` redirect to apex.
- Verify `/sitemap.xml` returns all 14 URLs with `2026-12-12T00:00:00.000Z` on the 5 updated URLs, then request re-fetch / re-crawl in Google Search Console if desired.
- Record and return the new Pages deployment ID, verified hashes, and synthetic GA4 acceptance evidence.

### 5. Rollback

Rollback is a direct Cloudflare Pages redeploy of the verified baseline archive `planning-kit-ga4-20261211/site.tar.gz` (SHA-256 `4d752bfd839c575ba0bbd3a22d4226ed507f83b64006df234853ec8f069aae6c`, matching prior production deployment `7c396ce7-41da-4618-8ee3-56b8ce257ee6`) to the same Pages project:

```bash
ROLLBACK_DIR="$(mktemp -d)"
tar -xzf "$BASELINE_ARCHIVE" -C "$ROLLBACK_DIR"
wrangler pages deploy "$ROLLBACK_DIR/site" --project-name <existing-pages-project> --branch main
```

No Worker, D1, R2, Creem product/webhook, WAF, or Access rollback is required.
