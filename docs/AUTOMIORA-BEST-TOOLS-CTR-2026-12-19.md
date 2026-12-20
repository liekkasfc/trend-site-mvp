# Best tools CTR Pages overlay — 2026-12-19 JST (revision 3)

> **Revision 3 (2026-12-20 JST).** The independent review found unverified prices in two source summaries, an overpromising search snippet and incomplete release checks. Sections 4–6 document the corrections and the remaining editorial decisions.

## Source, funnel context, and boundary

Live production Pages deployment `006b9884-77e3-42cf-802f-ad49880121f4` (published 2026-12-16) serves the 76-file static Pages archive. It is **not** this repository's `public/` or `dist/` tree.

Funnel diagnostics on 2026-12-19 (read-only, GSC `sc-domain:automiora.com` / Web / America/Los_Angeles, GA4 property `535475300`):

- GSC 2026-12-12..12-18: **136 impressions / 0 clicks**. 2026-11-21..12-18: **~380 impressions / 1 click**.
- 61 of those impressions come from queries where `/best-tools/` already ranks in position <= 5 and still gets 0 clicks, e.g. `best ai tool for creating product demo videos for a small saas startup on a budget?` (23 impressions, avg position 4.9), `best ai product demo video generator for software companies` (23, position 8.7), `best ai tool for product demo and feature announcement videos` (9, position 4.4), `best ai tools to create product demos quickly` (7, position 5.4), `best demo video tools for developer-led startups shipping weekly updates` (7, position 4.9), `list the top-rated apps for building ai-driven product demo environments.` (4, position 2.0), `what kinds of ai video tools should i explore for product demos?` (2, position 1.5), `ai demo software` (10, position 10.1), `who offers trials or demos of saas competitive benchmarking platforms?` (10, position 9.1).
- GA4: `/best-tools/` has **never** produced a session in 28 days. The only organic click ever recorded (2026-11-25) landed on `/hire/ai-video-editor/`. `asset_cta_click` fired 4 times in 28 days, 3 of them synthetic (`ops_synthetic` / release verification), 0 purchases.

Four live defects were confirmed on the deployed pages before this change:

1. `site/best-tools/index.html` rendered the internal pipeline placeholder `Evidence gap: missing_limitation_evidence` three times in the top summary block.
2. 25 of the 76 files rendered the internal note `seeded from a common first-party path fallback` seven times each inside the visible "Source references" list (175 occurrences).
3. `site/best-tools/index.html` had **zero** `<table>` elements (no comparison table, no caption), and the "Limitation" and "Cost" lines were byte-identical boilerplate for all four tools (Luma, Kling, Runway, Pika).
4. Its `<title>`/`<meta name="description">` did not match the dominant query cluster (no "product demo video", no price/affordability angle) and there was no visible freshness marker.

A fifth defect was found by the independent review: the page's own tool order, badges and verdicts did not match the repository's canonical ranking artifact (`dist/generated/content-artifacts/ai-video-workflow-short-form-demo/tool-ranking.json`, `ranking_mode: wiki_canonical`, `updated_at 2026-07-20`). Revision 2 fixes that (item B below).

This PR carries only [the mechanical overlay patch](../release-patches/best-tools-ctr-20261219.patch), [the local verification script](../scripts/verify-best-tools-ctr.mjs), and this handoff document. It does **not** import the unmerged `sandtiger` branch or modify `site/planning-kit/index.html`, the other 50 unchanged static files, the Worker, D1, R2, Creem product/webhook, price (`USD 9.90`), sales terms, WAF, or Cloudflare Access. Do not deploy this repository's `dist/` or `public/` in place of the verified Pages archive.

## Verified baseline and candidate archive

- **Verified baseline archive (live deployment `006b9884-77e3-42cf-802f-ad49880121f4`):**
  - Path (local): `../automiora-internal-links/release-artifacts/planning-kit-internal-links-20261212/site.tar.gz`
  - SHA-256: `2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad`
  - Regular file count: `76` (root directory `site/`, zero macOS AppleDouble files)
- **Candidate archive (delivered with this PR, not committed to git, exactly like PR #8):**
  - Path (local): `release-artifacts/best-tools-ctr-20261219/site.tar.gz`
  - Regular file count: `76` (root directory `site/`, zero macOS AppleDouble files)
  - Delivered archive SHA-256 `3b7390920384e49d377cdd2d5c57533f63e86138973b56c56cc468c17ed5e273`. The verifier pins this exact download. For a repack, verify the unpacked file set and section 3 hashes.
- **Unchanged product page (must remain byte-for-byte identical):**
  - `site/planning-kit/index.html` SHA-256: `8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a`

## Change summary

1. **Internal placeholder removal (all 76 files, 0 occurrences left):**
   - `Evidence gap: missing_limitation_evidence` — removed from `site/best-tools/index.html` and `site/generated-sites/ai-video-workflow-short-form-demo/best-tools.html`.
   - `seeded from a common first-party path fallback` — removed from all 25 files that carried it (175 occurrences). Every source-reference entry keeps its **existing link and its existing label**.
   - The same pass removed the internal pipeline taxonomy that was leaking into the visible FAQ hero (`Top intents: decision_stage_comparison, commercial_intent_audit, …` and `Open questions: missing_limitation_evidence; high: Check robots, sitemap, and indexable pages`) on `site/faq/index.html` and `site/generated-sites/ai-video-workflow-short-form-demo/faq.html`.
2. **`site/best-tools/index.html` — SERP snippet + AI-citation quality:**
   - `<title>` rewritten from `Best AI product demo tools for SaaS teams` to `Best AI Product Demo Video Tools for SaaS on a Budget (2026)` (60 characters), carrying "product demo video" plus a budget/affordability angle.
   - The meta, Open Graph and Twitter descriptions now read `Compare AI product demo video tools for SaaS teams by use case, see what to watch for, and check each vendor's official pricing page before you budget.` (151 characters). Social titles and all three GA4 `page_title` values match the title.
   - Visible freshness line `Last reviewed: 2026-12-19` directly under the `<h1>` (the page keeps exactly one `<h1>`, the canonical link and the GA4 tag unchanged).
   - One accessible comparison table (`<caption>`, five `<th scope="col">` headers — Tool / Best for / Output style / Watch-out / Official source — and one `<th scope="row">` per tool).
   - The byte-identical boilerplate "Limitation"/"Cost" lines were replaced with tool-specific statements (section 4).
   - The JSON-LD `ItemList` descriptions mirror the visible card claims (best-for + limitation + verdict) in the same order as the cards.
3. **`site/generated-sites/ai-video-workflow-short-form-demo/best-tools.html` — mirrored copy fixes.** This path **is** the same page content as `site/best-tools/index.html` (same template, same four tools, same claim set; it is the pre-PR-#8 revision, still carrying `noindex, nofollow`), so the same fixes were mirrored there. It is `Disallow`ed in `robots.txt` but still reachable by URL, so leaving the old copy live would have kept the placeholder strings discoverable. The planning-kit offer block was **not** added to that file: it is `noindex` and had no offer block before this change.
4. **`site/sitemap.xml`:** kept exactly 14 `<url>` entries. `<lastmod>` moved to `2026-12-19T00:00:00.000Z` for the 12 pages this patch changes; `https://automiora.com/` and `https://automiora.com/planning-kit/` keep their `2026-12-12T00:00:00.000Z` value because neither file changed.

## 3. Per-file SHA-256 of the 26 changed files

Verification criterion for server-ops: unpack the tree, confirm **76 regular files**, and confirm the hashes below. The archive byte hash is not reproducible and must not be used.

| File inside archive | Baseline SHA-256 | Candidate SHA-256 |
| --- | --- | --- |
| `site/best-tools/index.html` | `8844bb5c914dc679ff43bce7c3e0dcce0a29e65a2a05bf23f0468e917a1f72b6` | `7976e5080207e52986c07b99dec414ff7d84cdfa5f7f57c9cb24c9f91c860836` |
| `site/case-study/index.html` | `b8b7b705301596e25386e5e91d8cb05d948e0bf34e5371c27859b33882914373` | `c192606f837aadaa006ae659e1acae8e8e62a2930d7c3153b3e4848cb6956347` |
| `site/compare/index.html` | `2e78675b02a7a1ae534e7f703af5077073a920787d534d597a5adb797cf7399d` | `842f5d7c255b0e17dd476628bb8c87df6b8c6d2448bf8665d02f6f4ce79dd4c9` |
| `site/cost/ai-video-production-cost/index.html` | `8becbb1e46fe646c782ae123eb00983b5eade0e801a9f6ef4bf7392f3d22222a` | `cff389fad5ea088b83d93d77acf296fa35cdf3ec6ccdc6fe5926096cd89ff014` |
| `site/faq/index.html` | `1997d5c8604cce55cee736bd49f70e9864ee2d961383c0433e0956034de0033d` | `be89046b5117d0e90d34651da76f9c4b11d18af8e481b12e556812126dd84d6b` |
| `site/free-vs-paid/index.html` | `ea1997a6505bbcedd48b45ff336d46e86773c6e65146011462b9b6c7a7debec0` | `a8af47af9b4920e70f91654059de19d22741de34d3d408016e3396f0e8e624f2` |
| `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-diy-vs-freelancer.html` | `4a465412f39bd57c1dbc304e7a9b6c3d7426e569ce0b2fd82f5d00558844d7c3` | `b4183e54f297ed46de34e48cfd0762fd6dec824ac215be914ca2eac6437ce6ba` |
| `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-editor.html` | `aec433a4cefbb8b3ec5dcf611e077a48c37a7c0fc0c32771be81254c10589182` | `80b217141c23c1ae2b26be2bb921fe0517182fa1bd9bc2516ced3faea6091bea` |
| `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-production-cost.html` | `a8d23489cfc1616268a73e25aee278f58fe5a20cdbbf95addc5c1502b7478c8c` | `0640bf31f399679ae158ceb3ce0d0115cc5f85ab3d94fbbe197a9959f0fff783` |
| `site/generated-sites/ai-video-workflow-short-form-demo/alternatives.html` | `12c68905eeea6b8943990c353d7131600735864695512118517ac9d30271c7db` | `06e4921aacb98270473441641ced0594821fdaaefa0e23c1eec36f49628f81d2` |
| `site/generated-sites/ai-video-workflow-short-form-demo/best-tools.html` | `196e2b819a013c6b76e809efc427e0bcfb96966a3ebaad1528ab68906c18928c` | `a82e227377a6f292009c7c715f0e0759c1ea63c5aa1d83d1276b1153fbddea9d` |
| `site/generated-sites/ai-video-workflow-short-form-demo/case-study.html` | `fad70beaa530db7369782d02f0ad320e537b7b3facd0b60be5fd8af4ec973b63` | `d3683854a7149a52cace83ee6b0f421b5650761ffcaa7ea393356e488a5c4bef` |
| `site/generated-sites/ai-video-workflow-short-form-demo/faq.html` | `b28c64ffd5576b6c978a6da4806739f575aa44abf92b2ff00abcb8b35b561c66` | `d5447efde6e37dcd6df5782555a7e02e6971f037cd60b354b9024b6637421415` |
| `site/generated-sites/ai-video-workflow-short-form-demo/free-vs-paid.html` | `1be1d0ee9444a7cbf64a3a776ca015950d899904a14b1d5cf514dd56896cb6d2` | `a4172f82f66c62e34867af3aebf13cde54f916c8d3aa99190a2e8da422bc0c32` |
| `site/generated-sites/ai-video-workflow-short-form-demo/index.html` | `eb37169b42af75e1eec7e433a6e7d0c8d2756035ba3b02dd24d8f43188bf5e77` | `d399ef2fdbb5bee43a7f2526db3f4da8ddc88e880100414a19bf6f9ac6c4730f` |
| `site/generated-sites/ai-video-workflow-short-form-demo/pricing.html` | `735d1dadcc96391f2c87e36285c29b37fa8a3bf1adbf5c50166d45b79a314af5` | `9194e162888fb5ac9684be2910a96f310df6cc9648fa93c433f3c89a0973a8aa` |
| `site/generated-sites/ai-video-workflow-short-form-demo/template-kit.html` | `149a243fcc768a8e915503f73ce1c0ae94c1ab3a8961fa9e4858dd39a817afb7` | `cf1a3f4106896d9b140ef409b16e025c3864dc6eb78ee59640a17d020e58131a` |
| `site/generated-sites/ai-video-workflow-short-form-demo/use-cases.html` | `93ae28e57bde8310cc3c3f48cd7ad9634d68072fcbb3780626e63b821d524619` | `51605e88131e16c0ec1fa46866831338784139ce092d3ca834bd3bacd3c72a7a` |
| `site/generated-sites/ai-video-workflow-short-form-demo/workflow.html` | `e00fcb1e4f375ff6336dadcbb138a7c1d0b9e7a1a57f19278e7955dadcb86529` | `259c482b7a20ffbef0883c74fd7ec90e1a62f32310f4b3936af3a6dfaf4ec351` |
| `site/guides/ai-video-diy-vs-freelancer/index.html` | `a21820bc56e02ba716c87736229c3560d981f91798f9381a38fddcb17877f6d5` | `c4ffd6fbc7da6c5e4313fc865c70d425c194c655c0f32f81305cc7dd31def0a3` |
| `site/hire/ai-video-editor/index.html` | `3088c1e9d857470263a352383f5ceebd5e143732112b19947699fef69eb6352d` | `4320efb7c51f1a6754d4f268eb6139e2d9101207a579c63e5ce0c934b4fe2001` |
| `site/pricing/index.html` | `92b17175d98fccfcada9daaddc7377c1bb889f596cec000fd8fb4d64ff7339c7` | `44e1b4e934f34c2b9d462846e5d07d2461202ac9cafadf0663ab6de25a2e182f` |
| `site/sitemap.xml` | `90b47e49e1a1776f1bc7da5d0ebeb8802a1c6652ee2be130f9b635bfd4f722d9` | `f3ab1138cfb9b69148d559a27125191eb09333689321777c8f3a86b59c93c25b` |
| `site/templates/index.html` | `22cb60387e9ef119218054e200772263086a495c310e1fd4d3a3bc35f157d50b` | `de1433b888c6aa39d64d673d7182278deba53b675d3f82ea440f848e2251d202` |
| `site/use-cases/index.html` | `2f2f4f24287082342558610d59ca95f784b4cc798b05617c946fb3856e027940` | `652bc688dbadc1931318cd7cd587d15e5b59740e5932c2a12afee0be6dda539a` |
| `site/workflow/index.html` | `fb81ab3d40600aa002b449df21176155eabb4d7f0a401f27ff7ef0bc7326efbb` | `5568b423ba0f0d89ddd34ac0ec6e6fac960d8146af539fff7e8492ebb3d45a9f` |

> **Do not hand-edit this table.** The authoritative, complete values are printed by
> `node scripts/verify-best-tools-ctr.mjs` (the `changedFiles` array). Run it against the
> baseline + patch + candidate archive to regenerate the table mechanically, then paste the
> output back in.

All other 50 files in the 76-file archive (including `site/planning-kit/index.html`, `site/robots.txt`, `site/llms.txt` and `site/index.html`) compare byte-for-byte identical.

## 4. Visible copy: what was replaced with what (items A, B, C, D)

### A. Tool claims — no capability-deficit claims, no relative superlatives

The previous round asserted things the repository data does not support. All four "Limitation" lines now state **only** what `config/tool-catalog.json` (`default_use_cases`) records, followed by **our own recommendation**, which is explicitly framed as a recommendation. No line claims that a tool lacks a capability, and no line compares tools against each other.

| Tool | Limitation (round 2) | Cost (round 2) |
| --- | --- | --- |
| Runway | Runway's catalogued use cases are creative video workflows, editing and generation, and team production pipelines. Our recommendation is to fix the storyboard and the review pass before you open the tool, so the run has a pass/fail bar. | Confirm current plan limits and credits on Runway's official pricing page before rollout. |
| Pika | Pika's catalogued use cases are short-form video generation, social-first clips, and image-to-video iteration. Our recommendation is to run one complete clip end to end and judge the whole workflow, not only the output. | Confirm current plan limits and credits on Pika's official pricing page before rollout. |
| Kling | Kling's catalogued use cases are image-to-video, motion control, and native audio-video outputs. Our recommendation is to write the narration script first, then test Kling's native audio output against the same pass/fail bar you use for every other clip. | Confirm current plan limits and credits on Kling's official pricing page before rollout. |
| Luma | Luma's catalogued use cases are cinematic video generation, video-to-video edits, and creative production workflows. We did not find independent limitation evidence for Luma in this evaluation, so validate it in a pilot before you rely on it. | Confirm current plan limits and credits on Luma's official pricing page before rollout. |

Deleted from round 1: "Luma is a generation suite, not an editing workflow" (contradicts `tool-ranking.json`, where Luma's `category` is `editing_suite`), "Kling is a generation model, not a suite", "Pika is a generation model aimed at …", "Runway is the broadest of the four", "Luma publishes its plan limits only on Luma's own pricing page" and "confirm the monthly clip allowance".

The Luma line is grounded in the artifact itself: `tool-ranking.json` records `limitation_evidence_available: false` and `evidence_gap: ["missing_limitation_evidence"]` for Luma, and `reason_for_rejection: "display constraints favored stronger or more core coverage first"`.

### B. Alignment with the repository's canonical ranking artifact

`dist/generated/content-artifacts/ai-video-workflow-short-form-demo/tool-ranking.json` (`ranking_mode: wiki_canonical`, `updated_at 2026-07-20`) records:

- `selected_tools`: **Runway** (`category: editing_suite`, `badge: Best`, `recommendation: "Start here for the first live evaluation"`) → **Pika** (`badge: Trusted`, `recommendation: "Keep this as the strongest fallback"`) → Seedance (`badge: Trusted`, `recommendation: "Use as a benchmark or niche fit"`) → **Kling** (`badge: Trusted`, `recommendation: "Use as a benchmark or niche fit"`).
- `rejected_tools`: **Luma** (`category: editing_suite`).

The page now follows that artifact. Seedance is **not** introduced: replacing Luma with Seedance is an editorial decision that the owner has not made yet.

| Where | Round 1 (wrong) | Round 2 (aligned with the artifact) |
| --- | --- | --- |
| Card order | Luma, Kling, Runway, Pika | **Runway, Pika, Kling, Luma** |
| Badges | Luma = Best; Kling, Runway, Pika = Trusted | **Runway = Best; Pika = Trusted; Kling = Trusted; Luma = no badge** (neither Best nor Trusted) |
| Verdict cards | Luma = "Start here for the first live evaluation"; Kling = "Keep this as the strongest fallback"; Runway and Pika = "Use as a benchmark or niche fit" | **Runway = "Start here for the first live evaluation"; Pika = "Keep this as the strongest fallback"; Kling = "Use as a benchmark or niche fit"; Luma = "Evaluated this round, but not selected for our recommended set."** |
| Hero proof strip | Luma, Kling, Runway | **Runway, Pika, Kling** (the selected set; Luma's status is carried by its verdict card, its card and the table row) |
| Section heading | "Core verdicts" | **"Tools we evaluated"** + copy "Four tools went through this evaluation. Each card below states what we concluded about that tool." |
| Tool section kicker / heading | "Core tools" / "Start with the tools that deserve buyer attention first" | **"Evaluation set" / "The four tools in this evaluation"** |
| Tool section copy | "The core tool set anchors this ranking before narrower options are considered." | **"Each card lists the tool's catalogued use cases, what we recommend, and what to confirm on the vendor's own pages before rollout."** |
| Comparison table heading | "Compare the four shortlisted tools at a glance" | **"Compare the four tools we evaluate at a glance"** |
| Comparison table copy | "The same claims as the cards above, in one scannable table for fast reads and for AI answer engines." | **"The same claims as the cards above, in one scannable table."** |
| Table caption | "Best AI product demo video tools for SaaS teams compared by best fit, output style, watch-out, and official source." | **"Four AI product demo video tools we evaluate for SaaS teams, compared by what each one is best for, output style, watch-out, and official source."** |
| CSS hooks | `tool-ranking-section`, `tool-ranking-card` | **`tool-evaluation-section`, `tool-evaluation-card`** (no CSS rule depended on them) |

The "Best for" and "When not to use" claims of all four cards are **unchanged** — they are the artifact's own `best_for` / `when_not_to_use` fields, and no card was deleted.

### C. Changes to source descriptions

The seven entries that previously carried the internal `seeded from a common first-party path fallback` wording now keep the same link and the same label and describe only where the link points. Example: `Luma official pricing &#8212; first-party link on lumalabs.ai.`

The full list of new descriptions:

| Label | New description |
| --- | --- |
| Luma official docs | Luma official docs — first-party link on docs.lumalabs.ai. |
| Luma official changelog | Luma official changelog — first-party link on lumalabs.ai. |
| Luma official pricing | Luma official pricing — first-party link on lumalabs.ai. |
| Kling official changelog | Kling official changelog — first-party link on kling.ai. |
| Runway official changelog | Runway official changelog — first-party link on runwayml.com. |
| Pika official changelog | Pika official changelog — first-party link on pika.art. |
| Pika official docs | Pika official docs — first-party link on pika.art. |

One shared honesty note is now printed under **every** Source references list (25 pages):

> Source links point to each vendor's own domain where a first-party page exists. We have not re-verified every link's current content.

On both best-tools pages, revision 3 keeps the original URLs and anchor text and changes two descriptions.

| Source | Removed summary | Replacement |
| --- | --- | --- |
| Tom's Guide | Luma, Pika, Runway and Haiper prices and usage allowances | Third-party comparison. We have not re-verified its current content. |
| InVideo Kling 3.0 guide | A plan price, credits and estimated minutes by resolution | Third-party guide. We have not re-verified its current content. |

Revision 3 also replaces the promise to explain “where it breaks, and what a demo really costs” in the meta, Open Graph and Twitter descriptions on both pages. The new text matches the use cases, watch-outs and pricing checks in the cards and table.

> Compare AI product demo video tools for SaaS teams by use case, see what to watch for, and check each vendor's official pricing page before you budget.

### D. Internal optimisation wording removed

"…in one scannable table for fast reads **and for AI answer engines**." was internal optimisation wording written for visitors. It is removed on `/best-tools/` and on the mirrored `/generated-sites/…/best-tools.html`. The JSON-LD descriptions use exactly the same wording as the visible cards (best-for + limitation + verdict, in the card order).

### Deliberately unchanged (flagged for the owner)

- Revision 3 preserves the title, GA4 `page_title`, H1, lede and navigation label on both pages.
- The planning-kit sentence "Before spending credits testing Luma, Kling, Runway, or Pika, …" is PR #8's copy and lists the tools to test, not a ranking. Left untouched.
- Other pages (`/compare/`, `/faq/`, …) still carry their own baseline editorial copy about which tool to try first. Aligning those with the canonical artifact is an editorial decision that was explicitly left to the owner.

## 5. Unverified vendor claims and remaining editorial decisions

We could not verify current vendor prices, allowances or resolution limits. Neither `/best-tools/` nor its generated mirror states those figures. Each Cost line asks readers to check the vendor’s official pricing page. The public page keeps three `$9.90 USD` strings and one `USD 9.90 one-time` for the Planning Kit. The mirror keeps zero of each.

All 23 other changed HTML files retain the baseline third-party summaries, including dollar amounts, credit allowances and resolutions. Revision 3 leaves this editorial content to the owner. The following files still contain amounts.

- `site/case-study/index.html`
- `site/compare/index.html`
- `site/cost/ai-video-production-cost/index.html`
- `site/faq/index.html`
- `site/free-vs-paid/index.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-diy-vs-freelancer.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-editor.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/ai-video-production-cost.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/alternatives.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/case-study.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/faq.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/free-vs-paid.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/index.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/pricing.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/template-kit.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/use-cases.html`
- `site/generated-sites/ai-video-workflow-short-form-demo/workflow.html`
- `site/guides/ai-video-diy-vs-freelancer/index.html`
- `site/hire/ai-video-editor/index.html`
- `site/pricing/index.html`
- `site/templates/index.html`
- `site/use-cases/index.html`
- `site/workflow/index.html`

### Ranking evidence

- **The `category` fields of the two sources disagree** for Runway and Luma (`tool-ranking.json`: `editing_suite`; `config/tool-catalog.json`: `video_generation_suite`). The page therefore states the **use cases** (which agree in both sources) and never the category.
- **`config/tool-catalog.json` is not tracked on this branch.** It exists on `codex/automiora-release-contract-stabilization` (`e0330a0 feat: rank AI video shortlist from tool entities`) and in the working tree at `/Users/max/code/trend-site-mvp/config/tool-catalog.json`. Its `default_use_cases` values were cross-checked against the page's own cards and against `dist/generated/content-artifacts/ai-video-workflow-short-form-demo/tool-ranking.json` before being used.
- **The local `dist/generated/content-artifacts/ai-video-workflow-short-form-demo/` artifacts are from a different generation run** than the live page: their ranking lists Runway, Pika, **Seedance**, Kling, while the live page listed Luma, Kling, Runway, Pika. Revision 2 follows the artifact's ranking (which is what the review asked for) and therefore keeps Luma visible as "evaluated, not selected".

## Local acceptance results (`scripts/verify-best-tools-ctr.mjs`)

```
$ node scripts/verify-best-tools-ctr.mjs \
    --baseline ../automiora-internal-links/release-artifacts/planning-kit-internal-links-20261212/site.tar.gz \
    --patch release-patches/best-tools-ctr-20261219.patch \
    --candidate release-artifacts/best-tools-ctr-20261219/site.tar.gz
{
  "status": "PASS",
  "scopeNotice": "This script verifies structure, integrity, tracking contracts and the canonical ranking alignment only. It does NOT verify whether a sentence is factually correct; the factual wording of the page still needs a line-by-line human or independent review.",
  "baselineArchiveSha256": "2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad",
  "candidateArchiveSha256": "3b7390920384e49d377cdd2d5c57533f63e86138973b56c56cc468c17ed5e273",
  "expectedCandidateArchiveSha256": "3b7390920384e49d377cdd2d5c57533f63e86138973b56c56cc468c17ed5e273",
  "candidateArchiveHashNote": "A tar.gz byte hash is not reproducible. This pin applies to the archive delivered by this PR only; verify any re-packaged copy with the unpacked per-file SHA-256 list and the 76-file list, never with the archive byte hash.",
  "totalFiles": 76,
  "changedCount": 26,
  "unchangedCount": 50,
  "planningKitHtmlSha256": "8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a",
  "forbiddenStringsChecked": ["Evidence gap", "missing_limitation_evidence", "seeded from a common first-party path fallback"],
  "forbiddenRankingPhrasesChecked": [ … 12 phrases … ],
  "canonicalEvaluationSet": ["Runway", "Pika", "Kling", "Luma"],
  "sitemapUrlsVerified": 14,
  "ga4MeasurementId": "G-0YDYHQCDQC",
  "changedFiles": [ … 26 entries … ]
}
```

What the script enforces (it fails loudly, `assert` from `node:assert/strict`, on any violation):

1. `--candidate` is **required**: without it the script exits non-zero. There is no "no candidate archive" PASS path.
2. `--expected-candidate-sha256` (default: the archive shipped with this PR) is checked against the candidate archive; a mismatch fails. This pin identifies *our* archive only — it never applies to a re-packed copy.
3. `patch --dry-run -p1` **and** a real `patch -p1` on a fresh extraction of the baseline archive both succeed.
4. Exactly the 26 expected files differ; the other 50 files are byte-for-byte identical; `site/planning-kit/index.html` keeps SHA-256 `8aa5e746…` in both the baseline and the patched tree.
5. Zero occurrences of `Evidence gap`, `missing_limitation_evidence` and `seeded from a common first-party path fallback` in **any** of the 76 files.
6. `/best-tools/` keeps exactly one `<h1>`, the canonical link `https://automiora.com/best-tools/`, the GA4 tag `G-0YDYHQCDQC`, a `<title>` of at most 60 characters that contains "product demo video" plus a budget/price angle, and a meta description of at most 155 characters with the same two signals. `og:`/`twitter:` mirrors must equal the title/description.
7. The freshness marker `Last reviewed: 2026-12-19` is present.
8. The card order, the badges and the verdict cards must equal the canonical artifact state (`Runway/Best`, `Pika/Trusted`, `Kling/Trusted`, `Luma/no badge`), the "Best for" and "When not to use" claims must be unchanged from the baseline, and the four Limitation and four Cost claims must be mutually different and no longer equal to the baseline boilerplate.
9. Twelve forbidden phrases are rejected on the two `/best-tools/` pages (`for AI answer engines`, `is a generation suite, not an editing workflow`, `is a generation model, not a suite`, `is the broadest of the four`, `publishes its plan limits only`, `monthly clip allowance`, `shortlisted tools`, `Core verdicts`, `deserve buyer attention first`, `anchors this ranking`, `tool-ranking-section`, `tool-ranking-card`).
10. The seven source-reference entries must use the "first-party link on \<domain\>" wording, and the shared honesty note must be present.
11. Exactly one `<table>` exists, with a `<caption>`, the five expected `<th scope="col">` headers, one `<th scope="row">` per tool, and table cells that repeat the card claims verbatim.
12. The public planning-kit CTA and refund text stay intact. Both best-tools pages preserve baseline offer counts and reject other dollar figures, numeric credits and resolution labels. The public page keeps its GA4 event names and emits no purchase event.
13. A Node VM replays the page's own inline GA4 handler: clicking the `/planning-kit/` link fires exactly one `asset_cta_click` with `cta_title: "Automiora SaaS Demo Planning Kit"`, `event_label: "Automiora SaaS Demo Planning Kit ($9.90 USD)"`, `page_path: "/best-tools/"`, **no sensitive keys or values**, and a payload identical to the baseline's (only `page_title` differs, because the page title changed). The pre-existing "Open the Product Demo Comparison Worksheet" CTA keeps its default `cta_title`.
14. The JSON-LD block is still valid JSON, still an `ItemList` of the four tools, in the canonical order, and each description carries that tool's card Best-for, Limitation and canonical verdict.
15. `site/sitemap.xml` parses as strict XML with exactly 14 distinct `<url>` entries; the 12 changed pages carry `2026-12-19T00:00:00.000Z`, `/` and `/planning-kit/` keep `2026-12-12T00:00:00.000Z`.
16. Every file in the candidate archive is byte-for-byte identical to the freshly patched tree.

**Scope limit:** the script does **not** check whether a sentence on the page is factually true. The output says so explicitly. The factual wording was checked line by line by the independent codex review (which produced the round-2 changes) and must be re-checked the same way after this revision.

**Negative fixtures (35 cumulative).** Revision 2 recorded 29 rejected cases. Revision 3 adds six checks in `testBestToolsAmounts()`. We also ran each through the CLI with a matching modified patch and archive, passing the modified archive’s own SHA-256. All six exited 1 on the new content check. The public page cases were `Pay $99`, `3,000 credits` and `1080p`. The mirror cases were `$ 10`, `720p` and `4K`.

Repository gates: `pnpm install && pnpm validate` passes on this branch (lint + `tsc -b` + `vite build` + `node --check` on the release scripts).

## 6. Server operations (服务器运维): independent acceptance, release, and rollback

### 1. Verify the active Pages baseline

Confirm the active Cloudflare Pages production deployment is `006b9884-77e3-42cf-802f-ad49880121f4` and that it matches the verified baseline archive (`planning-kit-internal-links-20261212/site.tar.gz`). Confirm the Worker, D1, R2, Creem Live product (`USD 9.90` one-time), WAF and Access rules are untouched. Stop if the baseline differs.

```bash
BASELINE_ARCHIVE="/path/to/planning-kit-internal-links-20261212/site.tar.gz"
PATCH_FILE="/absolute/path/to/release-patches/best-tools-ctr-20261219.patch"

shasum -a 256 "$BASELINE_ARCHIVE"
# Expected: 2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad
```

### 2. Apply the patch and verify the unpacked tree (no tar hash comparison)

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

# Require the same 76 paths, 26 changed files and 50 unchanged files.
# Run from the repository root. Check both SHA-256 columns of all 26 section 3 rows.
python3 - "$WORKDIR" <<'PYTHON'
from pathlib import Path
from hashlib import sha256
import re, sys

def inventory(name):
    root = Path(sys.argv[1]) / name / "site"
    return {p.relative_to(root).as_posix(): sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}

before, after = inventory("baseline"), inventory("candidate")
table = Path("docs/AUTOMIORA-BEST-TOOLS-CTR-2026-12-19.md").read_text()
rows = re.findall(r"^\| `site/([^`]+)` \| `([0-9a-f]{64})` \| `([0-9a-f]{64})` \|$", table, re.M)
expected = {p: (a, b) for p, a, b in rows}
if len(after) != 76 or before.keys() != after.keys():
    sys.exit("File inventory mismatch")
changed = {p: (before[p], after[p]) for p in after if before[p] != after[p]}
if len(rows) != 26 or len(changed) != 26 or changed != expected:
    sys.exit("Section 3 mismatch")
if after["planning-kit/index.html"] != "8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a":
    sys.exit("Planning Kit mismatch")
print("PASS 76 files, 26 changed, 50 unchanged")
PYTHON
if [ "$?" -ne 0 ]; then exit 1; fi

# No internal placeholder may survive
grep -rn "Evidence gap\|missing_limitation_evidence\|seeded from a common first-party path fallback" "$WORKDIR/candidate/site" \
  && { echo "FAIL: internal placeholder strings still present"; exit 1; }

# Full 76-file diff, HTML/XML, GA4 and canonical-ranking verification.
# --candidate is REQUIRED. Use the archive delivered with this PR when you have
# it; if you repacked the tree yourself, pass the hash of YOUR archive with
# --expected-candidate-sha256, because a tar.gz byte hash is not reproducible.
node scripts/verify-best-tools-ctr.mjs \
  --baseline "$BASELINE_ARCHIVE" \
  --patch "$PATCH_FILE" \
  --candidate release-artifacts/best-tools-ctr-20261219/site.tar.gz
```

**Do not repackage the tree and compare tar hashes.** A `tar.gz` embeds timestamps and mtimes, so the same tree packed twice produces two different byte hashes. The acceptance criterion is the unpacked tree: the 76-file list plus the per-file SHA-256 table in section 3.

If server-ops repacks the tree into its own archive, that archive is only usable with the verification script when its own hash is passed in explicitly:

```bash
COPYFILE_DISABLE=1 tar -czf "$WORKDIR/site.tar.gz" -C "$WORKDIR/candidate" site
node scripts/verify-best-tools-ctr.mjs \
  --baseline "$BASELINE_ARCHIVE" \
  --patch "$PATCH_FILE" \
  --candidate "$WORKDIR/site.tar.gz" \
  --expected-candidate-sha256 "$(shasum -a 256 "$WORKDIR/site.tar.gz" | cut -d' ' -f1)"
```

### 3. Synthetic GA4 click-tracking verification (pre-publish / post-publish)

Using a preview or post-publish browser session with identified synthetic parameters (for example `?utm_source=ops_synthetic&utm_medium=qa&utm_campaign=best_tools_ctr_20261219`), visit `/best-tools/` on desktop and mobile viewports:

- Confirm the page title reads `Best AI Product Demo Video Tools for SaaS on a Budget (2026)`, the freshness line `Last reviewed: 2026-12-19` sits under the headline, and the comparison table renders with its caption and five column headers on desktop. On mobile the table keeps a 560 px minimum width and scrolls horizontally inside its own container (the page itself must not scroll sideways).
- Confirm the card order is **Runway (Best), Pika (Trusted), Kling (Trusted), Luma (no badge)**, the verdict cards read `Start here for the first live evaluation` / `Keep this as the strongest fallback` / `Use as a benchmark or niche fit` / `Evaluated this round, but not selected for our recommended set.`, and the four Limitation and four Cost lines are all different.
- Confirm the source-reference list ends with the note "Source links point to each vendor's own domain where a first-party page exists. We have not re-verified every link's current content."
- Click the `/planning-kit/` CTA link and inspect GA4 network/DebugView: confirm exactly one `asset_cta_click` event fires to `G-0YDYHQCDQC` with `page_path: "/best-tools/"`, `cta_title: "Automiora SaaS Demo Planning Kit"`, and `event_label: "Automiora SaaS Demo Planning Kit ($9.90 USD)"`.
- Confirm no `purchase` event and no sensitive query/order/customer/token/checkout values are transmitted.
- Confirm navigation lands on `https://automiora.com/planning-kit/` (HTTP 200) without triggering a live checkout or payment.
- Optional: request a re-crawl of `https://automiora.com/best-tools/` and `https://automiora.com/sitemap.xml` in Google Search Console so the new title/description are picked up.

### 4. Publish and post-publish checks

Publish the **unpacked** candidate directory to the existing Cloudflare Pages production project only after independent server-ops review:

```bash
# Example Wrangler Pages deploy (run with server-ops credentials only)
wrangler pages deploy "$WORKDIR/candidate/site" --project-name automiora-site --branch main
```

After deployment:

- Recheck HTTP 200 on apex `/`, `/best-tools/`, `/pricing/`, `/templates/`, `/hire/ai-video-editor/`, `/planning-kit/` and `/sitemap.xml`, plus the `www` redirect to apex.
- Verify `/sitemap.xml` returns all 14 URLs, with `2026-12-19T00:00:00.000Z` on the 12 updated URLs and the unchanged `2026-12-12T00:00:00.000Z` on `/` and `/planning-kit/`.
- Verify on the live page that no `Evidence gap`, `missing_limitation_evidence` or `seeded from a common first-party path fallback` string is served anywhere (`curl -s https://automiora.com/best-tools/ | grep -c "Evidence gap"` must be `0`).
- Record and return the new Pages deployment ID, the verified per-file hashes and the synthetic GA4 acceptance evidence.

### 5. Rollback

Rollback is a direct Cloudflare Pages redeploy of the verified baseline archive `planning-kit-internal-links-20261212/site.tar.gz` (SHA-256 `2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad`, matching prior production deployment `006b9884-77e3-42cf-802f-ad49880121f4`) to the same Pages project:

```bash
ROLLBACK_DIR="$(mktemp -d)"
tar -xzf "$BASELINE_ARCHIVE" -C "$ROLLBACK_DIR"
wrangler pages deploy "$ROLLBACK_DIR/site" --project-name automiora-site --branch main
```

No Worker, D1, R2, Creem product/webhook, WAF or Access rollback is required.
