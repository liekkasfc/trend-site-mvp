# Automiora Pages public artifact handoff — 2026-12-04

## Change

The existing `release:prod` command uploaded Vite's `dist/`, which contains the internal React control surface under `/ops/`, its `/assets/index-*.js` and CSS bundle, and copied runtime reports. It now runs `pages:build` and uploads `dist-pages/` only after that build succeeds. Vite's internal `dist/` and `public/generated/` remain available locally for pipeline operations.

`pages:build` copies approved static paths from `public/` and fails on an unlisted top-level path, a missing sitemap route, a missing referenced static asset, or an internal Vite homepage. It excludes `ops/`, `generated/` (including `pipeline-report.json`), and local `graphify-out/`; it retains `generated-sites/`, downloads, media, sitemap, robots, llms, and the IndexNow verification text file. A search of the release checkout's HTML/JS/CSS found no references to `/generated/`, so the excluded reports are not public-page dependencies.

## Production baseline and artifact

Cloudflare's production deployment was reported as `95619641-697e-49d1-964f-622ddd449cc9`, commit `3f107899429b6b59220640634e3f9e9a8430e0db`, with `commit_dirty=true`. A byte comparison of its public URLs with that commit showed substantial drift, so redeploying the commit's files would roll back live pages. The handoff artifact was assembled from read-only GETs of 70 current public files, plus five SVGs that live currently serves as `text/html` fallback; those SVGs came from the existing `codex/automiora-release-contract-stabilization` checkout. No backend, buyer, or payment data was fetched.

- Directory: `/Users/max/orca/workspaces/trend-site-mvp/sandtiger/release-artifacts/automiora-live-20261204`
- Archive: `/Users/max/orca/workspaces/trend-site-mvp/sandtiger/release-artifacts/automiora-live-20261204.tar.gz`
- Archive SHA-256: `fdff59de67a1173715ff39fc86db686e6b41241c4be1bb11d1ab79566ac6d512`
- Inventory: 75 files; 13 live sitemap routes; 54 local static references checked; 14 top-level route directories; 33 legacy `generated-sites/` files; three root downloads; 12 root media files; `robots.txt`, `sitemap.xml`, `llms.txt`, and one IndexNow verification file.
- Excluded from the artifact: `/ops/`, Vite `/assets/index-*.js` and CSS, `/generated/` including `/generated/pipeline-report.json`, and `graphify-out/`.
- Compared with the 68 tracked public files in commit `3f107899`: 11 byte-identical, 57 changed, seven added, zero missing. The seven added are six media files and the IndexNow verification file. The changed files reflect the actual dirty live deployment, not a transformation by `pages:build`.

The five repaired SVG paths are `/media/case-study-hero.svg`, `/media/comparison-worksheet-cover.svg`, `/media/template-kit-hero.svg`, `/media/use-cases-hero.svg`, and `/media/workflow-checklist-cover.svg`. Their current live responses are HTTP 200 with `text/html`, which is not a valid SVG response. The two large PNG files were downloaded from live with matching `image/png` responses.

## Verification and operational limit

`rtk pnpm run validate` passed, including the new staging tests. Running `preparePages` against the release checkout produced 75 files with 17 sitemap routes and 54 checked static references; running it against the live snapshot produced the 75-file handoff artifact with 13 live sitemap routes and 54 checked references. The artifact contains no `ops/`, `generated/`, or Vite bundle files, and its root index is the public homepage. Synthetic tests prove internal reports remain in the source tree but are absent from the staged upload.

The current worker branch's own `public/` is older than the live site. **Do not run `release:prod` from this branch or deploy its ordinary `dist-pages/`**: it contains only 28 older files. Server operations should deploy the named handoff artifact after reviewing the archive hash and inventory, then verify public routes and that `/ops/` and `/generated/pipeline-report.json` no longer serve internal content. No Pages deployment was performed by this worker.
