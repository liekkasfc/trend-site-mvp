# Best tools CTR Pages overlay — 2026-12-19 JST

## Source, funnel context, and boundary

Live production Pages deployment `006b9884-77e3-42cf-802f-ad49880121f4` (published 2026-12-16) serves the 76-file static Pages archive. It is **not** this repository's `public/` or `dist/` tree.

Funnel diagnostics on 2026-12-19 (read-only, GSC `sc-domain:automiora.com` / Web / America/Los_Angeles, GA4 property `535475300`):

- GSC 2026-12-12..12-18: **136 impressions / 0 clicks**. 2026-11-21..12-18: **~380 impressions / 1 click**.
- 61 of those impressions come from queries where `/best-tools/` already ranks in position <= 5 and still gets 0 clicks, e.g. `best ai tool for creating product demo videos for a small saas startup on a budget?` (23 impressions, avg position 4.9), `best ai product demo video generator for software companies` (23, position 8.7), `best ai tool for product demo and feature announcement videos` (9, position 4.4), `best ai tools to create product demos quickly` (7, position 5.4), `best demo video tools for developer-led startups shipping weekly updates` (7, position 4.9), `list the top-rated apps for building ai-driven product demo environments.` (4, position 2.0), `what kinds of ai video tools should i explore for product demos?` (2, position 1.5), `ai demo software` (10, position 10.1), `who offers trials or demos of saas competitive benchmarking platforms?` (10, position 9.1).
- GA4: `/best-tools/` has **never** produced a session in 28 days. The only organic click ever recorded (2026-11-25) landed on `/hire/ai-video-editor/`. `asset_cta_click` fired 4 times in 28 days, 3 of them synthetic (`ops_synthetic` / release verification), 0 purchases.

Four live defects were confirmed on the deployed pages before this change:

1. `site/best-tools/index.html` rendered the internal pipeline placeholder `Evidence gap: missing_limitation_evidence` three times in the top summary block.
2. 25 of the 76 files rendered the internal note `seeded from a common first-party path fallback` seven times each inside the visible "Source references" list (including `site/best-tools/index.html`, `site/pricing/index.html`, `site/templates/index.html` and `site/hire/ai-video-editor/index.html`).
3. `site/best-tools/index.html` had **zero** `<table>` elements (no comparison table, no caption), and the "Limitation" and "Cost" lines were byte-identical boilerplate for all four tools (Luma, Kling, Runway, Pika) — weak both for click-through and for AI Overview extraction.
4. Its `<title>`/`<meta name="description">` did not match the dominant query cluster (no "product demo video", no price/affordability angle) and there was no visible freshness marker.

This PR carries only [the mechanical overlay patch](../release-patches/best-tools-ctr-20261219.patch), [the local verification script](../scripts/verify-best-tools-ctr.mjs), and this handoff document. It does **not** import the unmerged `sandtiger` branch or modify `site/planning-kit/index.html`, the other 50 unchanged static files, the Worker, D1, R2, Creem product/webhook, price (`USD 9.90`), sales terms, WAF, or Cloudflare Access. Do not deploy this repository's `dist/` or `public/` in place of the verified Pages archive.

## Verified baseline, candidate archive, and file hashes

- **Verified baseline archive (live deployment `006b9884-77e3-42cf-802f-ad49880121f4`):**
  - Path (local): `../automiora-internal-links/release-artifacts/planning-kit-internal-links-20261212/site.tar.gz`
  - SHA-256: `2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad`
  - Regular file count: `76` (root directory `site/`, zero macOS AppleDouble files)
- **Local candidate archive (not committed to git, exactly like PR #8):**
  - Path (local): `release-artifacts/best-tools-ctr-20261219/site.tar.gz`
  - SHA-256: `6b6f7045222f95762989875e3782d48fb70858fa31cf3054ebc4bf9509fca637`
  - Regular file count: `76` (zero macOS AppleDouble files)
- **Unchanged product page (must remain byte-for-byte identical):**
  - `site/planning-kit/index.html` SHA-256: `8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a`

| File inside archive | Baseline SHA-256 | Candidate SHA-256 |
| --- | --- | --- |
| `site/best-tools/index.html` | `8844bb5c914dc679ff43bce7c3e0dcce0a29e65a2a05bf23f0468e917a1f72b6` | `7621a5698209994b5fbf2794b4789c3b03408bb93964e9880d5e49b91491c6e9` |
| `site/case-study/index.html` | `b8b7b705301596e25386e5e91d8cb05d948e0bf34e5371c27859b33882914373` | `dee49a819f260f0ab22932fcd17bcab7c40a201582c18a66a9f9fdba6fcf3b92` |
| `site/compare/index.html` | `2e78675b02a7a1ae534e7f703af5077073a920787d534d597a5adb797cf7399d` | `9ef45f637a93dc9d0c2b9693acf69a94d173dd5de03300b6226cf5ef03d084cb` |
| `site/cost/ai-video-production-cost/index.html` | `8becbb1e46fe646c782ae123eb00983b5eade0e801a9f6ef4bf7392f3d22222a` | `bf85d0bdeefa9ec76925a61e6f1deacb1d9b92405df117b090a310d38fbcc0e7` |
| `site/faq/index.html` | `1997d5c8604cce55cee736bd49f70e9864ee2d961383c0433e0956034de0033d` | `4e6fdb0e264783eaf05d93659e0bf8bd3d3b04a64115c6a650690a715a25af04` |
| `site/free-vs-paid/index.html` | `ea1997a6505bbcedd48b45ff336d46e86773c6e65146011462b9b6c7a7debec0` | `faf430778ebf70ace69d0a4782776fdf8fff12797bfaf516fb8b2476849aa5c8` |
| `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-diy-vs-freelancer.html` | `4a465412f39bd57c1dbc304e7a9b6c3d7426e569ce0b2fd82f5d00558844d7c3` | `b14768f19b24734c2e0e84fa82c0fec138ce105b751a24f83c811cbbc22091c3` |
| `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-editor.html` | `aec433a4cefbb8b3ec5dcf611e077a48c37a7c0fc0c32771be81254c10589182` | `6a43ec5d3e0cbf1741a22b72f05c8cd8609e943a18028362025d9198954c1fea` |
| `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-production-cost.html` | `a8d23489cfc1616268a73e25aee278f58fe5a20cdbbf95addc5c1502b7478c8c` | `75addf187a0c21a80ff033211d2b903f352f911a1755e82905f270ec690f9cb6` |
| `site/generated-sites/ai-video-workflow-short-form-demo/alternatives.html` | `12c68905eeea6b8943990c353d7131600735864695512118517ac9d30271c7db` | `1272b4cc615e833ed4e5ac6a673814ff41453d5f1e563fb1662cd22b35065d13` |
| `site/generated-sites/ai-video-workflow-short-form-demo/best-tools.html` | `196e2b819a013c6b76e809efc427e0bcfb96966a3ebaad1528ab68906c18928c` | `c8cffc965cf62db32b6d63049ac2e786d668d675707587eefccb41088197ce65` |
| `site/generated-sites/ai-video-workflow-short-form-demo/case-study.html` | `fad70beaa530db7369782d02f0ad320e537b7b3facd0b60be5fd8af4ec973b63` | `065b382cc14b4ec2de1719fb24fb79e22ca18a80083ad68d7124d55916e2f86e` |
| `site/generated-sites/ai-video-workflow-short-form-demo/faq.html` | `b28c64ffd5576b6c978a6da4806739f575aa44abf92b2ff00abcb8b35b561c66` | `0ad7f7c89beea6c8b99c0bef9ab59cc9126c8caf7d55f5c50df3da2c179fa917` |
| `site/generated-sites/ai-video-workflow-short-form-demo/free-vs-paid.html` | `1be1d0ee9444a7cbf64a3a776ca015950d899904a14b1d5cf514dd56896cb6d2` | `9bd647f8d59ff69246b10225ce19c5e3a6d297c8e4b2439c72108b295bd3aeb6` |
| `site/generated-sites/ai-video-workflow-short-form-demo/index.html` | `eb37169b42af75e1eec7e433a6e7d0c8d2756035ba3b02dd24d8f43188bf5e77` | `cc099d1a735a70e810da22abf36427613966789e58cad2c07df10eca1df514c0` |
| `site/generated-sites/ai-video-workflow-short-form-demo/pricing.html` | `735d1dadcc96391f2c87e36285c29b37fa8a3bf1adbf5c50166d45b79a314af5` | `203df910441ba5124464845f1ab8dc65c566abe24bcc70af116cd6211007b3f4` |
| `site/generated-sites/ai-video-workflow-short-form-demo/template-kit.html` | `149a243fcc768a8e915503f73ce1c0ae94c1ab3a8961fa9e4858dd39a817afb7` | `363f9c42e0551a4d16445415fd705eb84b5f92499b645ca352a1ba745839863b` |
| `site/generated-sites/ai-video-workflow-short-form-demo/use-cases.html` | `93ae28e57bde8310cc3c3f48cd7ad9634d68072fcbb3780626e63b821d524619` | `6c472c329e42734fc8cf89f0c46d03cbdb63a6386537868ad94bc9a1aa5317ca` |
| `site/generated-sites/ai-video-workflow-short-form-demo/workflow.html` | `e00fcb1e4f375ff6336dadcbb138a7c1d0b9e7a1a57f19278e7955dadcb86529` | `61e1f9fd54314ca79e19015b907ef92bb19be403b5413d9c465c6bc8b53053a3` |
| `site/guides/ai-video-diy-vs-freelancer/index.html` | `a21820bc56e02ba716c87736229c3560d981f91798f9381a38fddcb17877f6d5` | `9b056f378be044b7ef5ea4ef8a73e0b997de455fe3d8bc256a1b16a13a6fe1c6` |
| `site/hire/ai-video-editor/index.html` | `3088c1e9d857470263a352383f5ceebd5e143732112b19947699fef69eb6352d` | `989634026206f235292808d9295b7e544f40aaddf8a7175efde6a36241bf4cd0` |
| `site/pricing/index.html` | `92b17175d98fccfcada9daaddc7377c1bb889f596cec000fd8fb4d64ff7339c7` | `e81f1f66895c6991b4fc5ebea55494c9af0b7f43d17c24d6cfdc3ebeccac6056` |
| `site/sitemap.xml` | `90b47e49e1a1776f1bc7da5d0ebeb8802a1c6652ee2be130f9b635bfd4f722d9` | `f3ab1138cfb9b69148d559a27125191eb09333689321777c8f3a86b59c93c25b` |
| `site/templates/index.html` | `22cb60387e9ef119218054e200772263086a495c310e1fd4d3a3bc35f157d50b` | `583735d16313708a4c21086e9ef18f387b2123e1556f674b50246eade89700a6` |
| `site/use-cases/index.html` | `2f2f4f24287082342558610d59ca95f784b4cc798b05617c946fb3856e027940` | `6484df8bbf0b04def551cb4ea70f3fd4c45c6aa7d9a8ad2644718f060918ee93` |
| `site/workflow/index.html` | `fb81ab3d40600aa002b449df21176155eabb4d7f0a401f27ff7ef0bc7326efbb` | `38bc35ec487e68b4d3c72e2b1b74403a4ae1371764804c9266a33bc3d58bb788` |

All other 50 files in the 76-file archive (including `site/planning-kit/index.html`, `site/robots.txt`, `site/llms.txt` and `site/index.html`) compare byte-for-byte identical.

> The single authoritative source for every hash in this table is the `changedFiles` array printed by
> `node scripts/verify-best-tools-ctr.mjs` (see "local acceptance results" below). Run it against the
> baseline + patch + candidate archive to regenerate the table mechanically.

## Change summary

1. **Internal placeholder removal (all 76 files, 0 occurrences left):**
   - `Evidence gap: missing_limitation_evidence` — removed from `site/best-tools/index.html` and `site/generated-sites/ai-video-workflow-short-form-demo/best-tools.html`. The three hero proof items now carry the tool's own first-party characterisation instead of a pipeline marker.
   - `seeded from a common first-party path fallback` — removed from all 25 files that carried it (175 occurrences). Each source-reference entry keeps its **existing link and its existing label**; only the internal description sentence was rewritten into an honest pointer at the first-party page the link already resolves to (for example "Luma's own pricing page, the first-party source for its current plan limits and subscription details.").
   - The same pass also removed the internal pipeline taxonomy that was leaking into the visible FAQ hero (`Top intents: decision_stage_comparison, commercial_intent_audit, …` and `Open questions: missing_limitation_evidence; high: Check robots, sitemap, and indexable pages`) on `site/faq/index.html` and `site/generated-sites/ai-video-workflow-short-form-demo/faq.html`. Those two items now describe what the page actually answers, in the page's own words.
2. **`site/best-tools/index.html` — SERP snippet + AI-citation quality:**
   - `<title>` rewritten from `Best AI product demo tools for SaaS teams` to `Best AI Product Demo Video Tools for SaaS on a Budget (2026)` (60 characters). It now carries the "product demo video" phrase from the dominant query cluster **and** a budget/affordability angle.
   - `<meta name="description">` rewritten to `Compare the best AI product demo video tools for SaaS teams in 2026: what each one is best for, where it breaks, and what a demo really costs.` (142 characters). `og:title`, `og:description`, `twitter:title`, `twitter:description` and the three GA4 `page_title` payloads were updated to match.
   - Added a visible freshness line `Last reviewed: 2026-12-19` directly under the `<h1>` (the page keeps exactly one `<h1>`, the canonical link and the GA4 tag unchanged).
   - Added **one accessible comparison table** (`<caption>`, five `<th scope="col">` headers — Tool / Best for / Output style / Watch-out / Official source, and one `<th scope="row">` per tool) with a `<tbody>` row for each of Luma, Kling, Runway and Pika. The "Best for" and "Watch-out" cells repeat exactly the claims used in the tool cards above; the "Official source" cells link to the vendor's own first-party docs already present in the page's Source references list.
   - Replaced the byte-identical boilerplate "Limitation"/"Cost" lines with tool-specific statements (see the table below). The cards' "Best for" and "When not to use" claims are unchanged, and no card was deleted.
   - The JSON-LD `ItemList` descriptions now mirror the visible card claims (best-for + limitation + recommendation) instead of the garbled `Not for Do not start here …..` duplication.
3. **`site/generated-sites/ai-video-workflow-short-form-demo/best-tools.html` — mirrored copy fixes.** This path **is** the same page content as `site/best-tools/index.html` (same template, same four tools, same claim set; it is the pre-PR-#8 revision, still carrying `noindex, nofollow`), so the same title/description/freshness/comparison-table/Limitation-Cost/placeholder fixes were mirrored there. It is `Disallow`ed in `robots.txt` but still reachable by URL, so leaving the old copy live would have kept the placeholder strings discoverable. The planning-kit offer block was **not** added to that file: it is `noindex` and had no offer block before this change.
4. **`site/sitemap.xml`:** kept exactly 14 `<url>` entries. `<lastmod>` moved to `2026-12-19T00:00:00.000Z` for the 12 pages this patch changes; `https://automiora.com/` and `https://automiora.com/planning-kit/` keep their `2026-12-12T00:00:00.000Z` value because neither file changed.

### Tool-specific Limitation / Cost statements and their evidence

Only facts that exist in this repository's own data were used. The four "Best for" claims are unchanged from the existing cards and match `default_use_cases[0]` in `config/tool-catalog.json`; the "Output style" column is built from the remaining `default_use_cases`; the category distinction (suite vs model) comes from `category` in `config/tool-catalog.json` and from `dist/generated/content-artifacts/ai-video-workflow-short-form-demo/tool-ranking.json`; the pricing wording comes from the vendor's own pricing-page snippets already listed in the page's Source references.

| Tool | Best for (unchanged) | Output style | Limitation (new) | Cost (new) |
| --- | --- | --- | --- | --- |
| Luma | cinematic video generation | Cinematic clips plus video-to-video edits | Luma is a generation suite, not an editing workflow: it covers cinematic generation and video-to-video edits, so sequencing, captions, and review still land on your team. | Luma publishes its plan limits only on Luma's own pricing page, so budget from that page instead of assuming a monthly allowance. |
| Kling | native audio-video outputs | Image-to-video and motion control with native audio | Kling is a generation model, not a suite: it covers image-to-video, motion control, and native audio-video output, so it suits demos where the narration and the clip ship together. | Kling's pricing page lists plans, credits, and subscription details, so price one demo clip before you price the month. |
| Runway | creative video workflows | Creative workflows plus editing and generation for team pipelines | Runway is the broadest of the four: it covers creative workflows, editing and generation, and team production pipelines, so it fits teams that want one tool across the whole pipeline instead of a single generation step. | Runway's pricing page covers plans, credits, and subscription options, so check which plan covers the clip count one demo cycle needs. |
| Pika | short-form video generation | Short-form clips and image-to-video iteration | Pika is a generation model aimed at short-form clips, social-first output, and image-to-video iteration, so it covers the clip step rather than the assembly pass around it. | Pika's pricing page covers plans, credits, and subscription details, so confirm the monthly clip allowance before you commit to a recurring demo calendar. |

### Facts that could NOT be verified from this repository's own data (and are therefore NOT asserted)

- **No exact price for any of the four tools.** The only price strings in this repository's own source data are a third-party article snippet on the page's Source references (`Luma Labs. limited. $9.99; Pika Labs. 150/month. $10; Runway. 125 total. $15; Haiper. 10/day. $10`), a plan-level Kling figure from a deep-research blog (`~$32.56 per month for 3,000 credits`), a `$20` VidWorkflow figure and a `$200` professional-tier figure. None of them is a first-party price for Luma, Kling, Runway or Pika, so **no per-tool price is stated anywhere on the page**. The cost lines deliberately point the reader at each vendor's own pricing page instead.
- **No per-tool credit allowance, clip length, resolution or watermark behaviour.** Not present in `config/tool-catalog.json`, `tool-ranking.json`, the page brief, the claims, or the Source references.
- **No model version numbers or release dates** for Luma / Kling / Runway / Pika. The "official changelog" / "official docs" links are kept, but no changelog entry is quoted.
- **`config/tool-catalog.json` is not tracked on this branch.** It exists on `codex/automiora-release-contract-stabilization` (`e0330a0 feat: rank AI video shortlist from tool entities`) and in the working tree at `/Users/max/code/trend-site-mvp/config/tool-catalog.json`. The `default_use_cases` / `category` values it provides were cross-checked against the page's own cards and against `dist/generated/content-artifacts/ai-video-workflow-short-form-demo/tool-ranking.json` before being used.
- **The `dist/generated/content-artifacts/ai-video-workflow-short-form-demo/` artifacts in the local build tree are from a different generation run** (their ranking lists Runway, Pika, Seedance, Kling — not Luma). Only the fields that agree with the live page's own cards and Source references were used.

## Local acceptance results (`scripts/verify-best-tools-ctr.mjs`)

```
$ node scripts/verify-best-tools-ctr.mjs \
    --baseline ../automiora-internal-links/release-artifacts/planning-kit-internal-links-20261212/site.tar.gz \
    --patch release-patches/best-tools-ctr-20261219.patch \
    --candidate release-artifacts/best-tools-ctr-20261219/site.tar.gz
{
  "status": "PASS",
  "baselineArchiveSha256": "2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad",
  "candidateArchiveSha256": "6b6f7045222f95762989875e3782d48fb70858fa31cf3054ebc4bf9509fca637",
  "totalFiles": 76,
  "changedCount": 26,
  "unchangedCount": 50,
  "planningKitHtmlSha256": "8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a",
  "forbiddenStringsChecked": [
    "Evidence gap",
    "missing_limitation_evidence",
    "seeded from a common first-party path fallback"
  ],
  "sitemapUrlsVerified": 14,
  "ga4MeasurementId": "G-0YDYHQCDQC",
  "changedFiles": [ ... 26 entries ... ]
}
```

What the script enforces (it fails loudly, `assert` from `node:assert/strict`, on any violation):

1. `patch --dry-run -p1` **and** a real `patch -p1` on a fresh extraction of the baseline archive both succeed.
2. Exactly the 26 expected files differ; the other 50 files are byte-for-byte identical; `site/planning-kit/index.html` keeps SHA-256 `8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a` in both the baseline and the patched tree.
3. Zero occurrences of `Evidence gap`, `missing_limitation_evidence` and `seeded from a common first-party path fallback` in **any** of the 76 files.
4. `/best-tools/` keeps exactly one `<h1>`, the canonical link `https://automiora.com/best-tools/`, the GA4 tag `G-0YDYHQCDQC`, a `<title>` of at most 60 characters that contains "product demo video" plus a budget/price angle, and a meta description of at most 155 characters with the same two signals. `og:`/`twitter:` mirrors must equal the title/description.
5. The freshness marker `Last reviewed: 2026-12-19` is present.
6. The four card "Best for" claims are unchanged; the four "Limitation" claims and the four "Cost" claims are mutually different and no longer equal the baseline boilerplate.
7. Exactly one `<table>` exists, with a `<caption>`, the five expected `<th scope="col">` headers, one `<th scope="row">` per tool, and table cells that repeat the card claims verbatim.
8. The planning-kit CTA markup is byte-identical to the baseline; `$9.90 USD`, `USD 9.90 one-time` and `7-day full refund` are present; the number of price strings is unchanged and **no other currency amount** appears on the page; the page emits no `purchase` event and the GA4 event names are unchanged.
9. A Node VM replays the page's own inline GA4 handler: clicking the `/planning-kit/` link fires exactly one `asset_cta_click` with `cta_title: "Automiora SaaS Demo Planning Kit"`, `event_label: "Automiora SaaS Demo Planning Kit ($9.90 USD)"`, `page_path: "/best-tools/"`, **no sensitive keys or values**, and a payload identical to the baseline's (only `page_title` differs, because the page title changed). The pre-existing "Open the Product Demo Comparison Worksheet" CTA keeps its default `cta_title`.
10. The JSON-LD block is still valid JSON and is still an `ItemList` of the four tools, and each description carries that tool's card "Best for" and Limitation claims.
11. `site/sitemap.xml` parses as strict XML with exactly 14 distinct `<url>` entries; the 12 changed pages carry `2026-12-19T00:00:00.000Z`, and `/` and `/planning-kit/` keep `2026-12-12T00:00:00.000Z`.
12. When `--candidate` is supplied, every file in the candidate archive is byte-for-byte identical to the freshly patched tree.

The script was additionally validated with 14 negative fixtures (tampered caption, tampered price, re-introduced placeholder, tampered sitemap `lastmod`, duplicated `<h1>`, over-length title, altered CTA label, modified `site/planning-kit/index.html`, reverted boilerplate limitation, mismatched table cell, removed `<table>`, removed freshness marker, injected `purchase`, extra archive file). Every fixture fails the script with a non-zero exit code.

Repository gates: `pnpm install && pnpm validate` passes on this branch (lint + `tsc -b` + `vite build` + `node --check` on the release scripts).

## Server operations (服务器运维): independent acceptance, release, and rollback

### 1. Verify the active Pages baseline

Confirm the active Cloudflare Pages production deployment is `006b9884-77e3-42cf-802f-ad49880121f4` and that it matches the verified baseline archive (`planning-kit-internal-links-20261212/site.tar.gz`). Confirm the Worker, D1, R2, Creem Live product (`USD 9.90` one-time), WAF and Access rules are untouched. Stop if the baseline differs.

```bash
BASELINE_ARCHIVE="/path/to/planning-kit-internal-links-20261212/site.tar.gz"
PATCH_FILE="/absolute/path/to/release-patches/best-tools-ctr-20261219.patch"

shasum -a 256 "$BASELINE_ARCHIVE"
# Expected: 2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad
```

### 2. Apply the patch cleanly and verify 50/76 byte-for-byte parity

```bash
WORKDIR="$(mktemp -d)"
mkdir -p "$WORKDIR/baseline" "$WORKDIR/candidate"
tar -xzf "$BASELINE_ARCHIVE" -C "$WORKDIR/baseline"
tar -xzf "$BASELINE_ARCHIVE" -C "$WORKDIR/candidate"

# Dry-run, then apply from the site/ root
(cd "$WORKDIR/candidate/site" && patch --dry-run -p1 -i "$PATCH_FILE")
(cd "$WORKDIR/candidate/site" && patch -p1 -i "$PATCH_FILE")

# The unchanged product page must still hash to the published value
shasum -a 256 "$WORKDIR/candidate/site/planning-kit/index.html"
# Expected: 8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a

# Verify the 26 modified files and their SHA-256 hashes
shasum -a 256 \
  "$WORKDIR/candidate/site/best-tools/index.html" \
  "$WORKDIR/candidate/site/sitemap.xml"
# Expected best-tools/index.html: 7621a5698209994b5fbf2794b4789c3b03408bb93964e9880d5e49b91491c6e9
# Expected sitemap.xml:          f3ab1138cfb9b69148d559a27125191eb09333689321777c8f3a86b59c93c25b

# No internal placeholder may survive
grep -rn "Evidence gap\|missing_limitation_evidence\|seeded from a common first-party path fallback" "$WORKDIR/candidate/site" \
  && { echo "FAIL: internal placeholder strings still present"; exit 1; }

# Package the candidate archive without macOS AppleDouble files
COPYFILE_DISABLE=1 tar -czf "$WORKDIR/site.tar.gz" -C "$WORKDIR/candidate" site
shasum -a 256 "$WORKDIR/site.tar.gz"
# Expected: 6b6f7045222f95762989875e3782d48fb70858fa31cf3054ebc4bf9509fca637

# Full 76-file diff, HTML/XML and Node VM GA4 verification
node scripts/verify-best-tools-ctr.mjs \
  --baseline "$BASELINE_ARCHIVE" \
  --patch "$PATCH_FILE" \
  --candidate "$WORKDIR/site.tar.gz"
```

### 3. Synthetic GA4 click-tracking verification (pre-publish / post-publish)

Using a preview or post-publish browser session with identified synthetic parameters (for example `?utm_source=ops_synthetic&utm_medium=qa&utm_campaign=best_tools_ctr_20261219`), visit `/best-tools/` on desktop and mobile viewports:

- Confirm the page title reads `Best AI Product Demo Video Tools for SaaS on a Budget (2026)`, the freshness line `Last reviewed: 2026-12-19` sits under the headline, and the comparison table renders with its caption and five column headers on desktop. On mobile the table keeps a 560 px minimum width and scrolls horizontally inside its own container (the page itself must not scroll sideways).
- Confirm the four tool cards show four **different** Limitation and Cost lines, and that the comparison table's "Watch-out" column repeats those same sentences.
- Click the `/planning-kit/` CTA link and inspect GA4 network/DebugView: confirm exactly one `asset_cta_click` event fires to `G-0YDYHQCDQC` with `page_path: "/best-tools/"`, `cta_title: "Automiora SaaS Demo Planning Kit"`, and `event_label: "Automiora SaaS Demo Planning Kit ($9.90 USD)"`.
- Confirm no `purchase` event and no sensitive query/order/customer/token/checkout values are transmitted.
- Confirm navigation lands on `https://automiora.com/planning-kit/` (HTTP 200) without triggering a live checkout or payment.
- Optional: request a re-crawl of `https://automiora.com/best-tools/` and `https://automiora.com/sitemap.xml` in Google Search Console so the new title/description are picked up.

### 4. Publish and post-publish checks

Publish `$WORKDIR/candidate/site` to the existing Cloudflare Pages production project only after independent server-ops review:

```bash
# Example Wrangler Pages deploy (run with server-ops credentials only)
wrangler pages deploy "$WORKDIR/candidate/site" --project-name <existing-pages-project> --branch main
```

After deployment:

- Recheck HTTP 200 on apex `/`, `/best-tools/`, `/pricing/`, `/templates/`, `/hire/ai-video-editor/`, `/planning-kit/` and `/sitemap.xml`, plus the `www` redirect to apex.
- Verify `/sitemap.xml` returns all 14 URLs, with `2026-12-19T00:00:00.000Z` on the 12 updated URLs and the unchanged `2026-12-12T00:00:00.000Z` on `/` and `/planning-kit/`.
- Verify on the live page that no `Evidence gap`, `missing_limitation_evidence` or `seeded from a common first-party path fallback` string is served anywhere (`curl -s https://automiora.com/best-tools/ | grep -c "Evidence gap"` must be `0`).
- Record and return the new Pages deployment ID, the verified hashes and the synthetic GA4 acceptance evidence.

### 5. Rollback

Rollback is a direct Cloudflare Pages redeploy of the verified baseline archive `planning-kit-internal-links-20261212/site.tar.gz` (SHA-256 `2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad`, matching prior production deployment `006b9884-77e3-42cf-802f-ad49880121f4`) to the same Pages project:

```bash
ROLLBACK_DIR="$(mktemp -d)"
tar -xzf "$BASELINE_ARCHIVE" -C "$ROLLBACK_DIR"
wrangler pages deploy "$ROLLBACK_DIR/site" --project-name <existing-pages-project> --branch main
```

No Worker, D1, R2, Creem product/webhook, WAF or Access rollback is required.
