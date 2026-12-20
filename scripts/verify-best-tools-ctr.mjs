#!/usr/bin/env node
// Local acceptance for the Automiora /best-tools/ SERP snippet + AI-citation CTR overlay.
//
// Usage:
//   node scripts/verify-best-tools-ctr.mjs \
//     --baseline ../automiora-internal-links/release-artifacts/planning-kit-internal-links-20261212/site.tar.gz \
//     --patch release-patches/best-tools-ctr-20261219.patch \
//     --candidate release-artifacts/best-tools-ctr-20261219/site.tar.gz \
//     [--expected-candidate-sha256 <sha256>]
//
// SCOPE LIMIT: this script checks structure, integrity and tracking contracts only.
// It does NOT check whether a sentence on the page is factually correct.
// Factual wording (tool claims, prices, verdicts, source-link descriptions) has
// to be reviewed line by line by a human or an independent reviewer.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'

const EXPECTED_BASELINE_ARCHIVE_SHA256 =
  '2ca2abc078bddebd2a4da7dcf0209892f42ddf651d09393e150b6ddbc28f7aad'
// The candidate archive this PR delivers. Override with --expected-candidate-sha256.
// NOTE: a tar.gz byte hash is not reproducible (it embeds timestamps and mtimes),
// so this pin only ever applies to the archive we shipped, never to a re-packaged
// copy. Verification of a re-packaged copy must use the unpacked per-file hashes
// and the file list, as documented in the handoff document.
const EXPECTED_CANDIDATE_ARCHIVE_SHA256 =
  '3b7390920384e49d377cdd2d5c57533f63e86138973b56c56cc468c17ed5e273'
const EXPECTED_PLANNING_KIT_HTML_SHA256 =
  '8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a'
const EXPECTED_FILE_COUNT = 76
const EXPECTED_UNCHANGED_FILE_COUNT = 50
const EXPECTED_NEW_LASTMOD = '2026-12-19T00:00:00.000Z'
const GA4_MEASUREMENT_ID = 'G-0YDYHQCDQC'

// Every file this patch is allowed to touch.
const EXPECTED_CHANGED_FILES = [
  'best-tools/index.html',
  'case-study/index.html',
  'compare/index.html',
  'cost/ai-video-production-cost/index.html',
  'faq/index.html',
  'free-vs-paid/index.html',
  'generated-sites/ai-video-workflow-short-form-demo/ai-video-diy-vs-freelancer.html',
  'generated-sites/ai-video-workflow-short-form-demo/ai-video-editor.html',
  'generated-sites/ai-video-workflow-short-form-demo/ai-video-production-cost.html',
  'generated-sites/ai-video-workflow-short-form-demo/alternatives.html',
  'generated-sites/ai-video-workflow-short-form-demo/best-tools.html',
  'generated-sites/ai-video-workflow-short-form-demo/case-study.html',
  'generated-sites/ai-video-workflow-short-form-demo/faq.html',
  'generated-sites/ai-video-workflow-short-form-demo/free-vs-paid.html',
  'generated-sites/ai-video-workflow-short-form-demo/index.html',
  'generated-sites/ai-video-workflow-short-form-demo/pricing.html',
  'generated-sites/ai-video-workflow-short-form-demo/template-kit.html',
  'generated-sites/ai-video-workflow-short-form-demo/use-cases.html',
  'generated-sites/ai-video-workflow-short-form-demo/workflow.html',
  'guides/ai-video-diy-vs-freelancer/index.html',
  'hire/ai-video-editor/index.html',
  'pricing/index.html',
  'sitemap.xml',
  'templates/index.html',
  'use-cases/index.html',
  'workflow/index.html',
]

// Pages whose sitemap <lastmod> must move to EXPECTED_NEW_LASTMOD.
const EXPECTED_UPDATED_SITEMAP_URLS = new Set([
  'https://automiora.com/best-tools/',
  'https://automiora.com/case-study/',
  'https://automiora.com/compare/',
  'https://automiora.com/cost/ai-video-production-cost/',
  'https://automiora.com/faq/',
  'https://automiora.com/free-vs-paid/',
  'https://automiora.com/guides/ai-video-diy-vs-freelancer/',
  'https://automiora.com/hire/ai-video-editor/',
  'https://automiora.com/pricing/',
  'https://automiora.com/templates/',
  'https://automiora.com/use-cases/',
  'https://automiora.com/workflow/',
])

// Pages whose sitemap <lastmod> must stay exactly as shipped.
const EXPECTED_UNCHANGED_SITEMAP_URLS = new Set([
  'https://automiora.com/',
  'https://automiora.com/planning-kit/',
])

// Internal pipeline strings that must never reach a production page.
const FORBIDDEN_STRINGS = [
  'Evidence gap',
  'missing_limitation_evidence',
  'seeded from a common first-party path fallback',
]

// The evaluation set shown on /best-tools/, in the order of the repo's canonical
// ranking artifact:
//   dist/generated/content-artifacts/ai-video-workflow-short-form-demo/tool-ranking.json
//   (ranking_mode: wiki_canonical, updated_at 2026-07-20)
// selected_tools  : Runway (Best), Pika (Trusted), Seedance (Trusted), Kling (Trusted)
// rejected_tools  : Luma  -> shown as evaluated, not selected
const TOOL_NAMES = ['Runway', 'Pika', 'Kling', 'Luma']
const CANONICAL_TOOL_STATE = {
  Runway: { badge: 'Best', verdict: 'Start here for the first live evaluation' },
  Pika: { badge: 'Trusted', verdict: 'Keep this as the strongest fallback' },
  Kling: { badge: 'Trusted', verdict: 'Use as a benchmark or niche fit' },
  Luma: { badge: null, verdict: 'Evaluated this round, but not selected for our recommended set.' },
}

// Section headings and copy must not keep ranking semantics.
const FORBIDDEN_RANKING_PHRASES = [
  'for AI answer engines',
  'is a generation suite, not an editing workflow',
  'is a generation model, not a suite',
  'is the broadest of the four',
  'publishes its plan limits only',
  'monthly clip allowance',
  'shortlisted tools',
  'Core verdicts',
  'deserve buyer attention first',
  'anchors this ranking',
  'tool-ranking-section',
  'tool-ranking-card',
]

// Source-reference entries must not assert what a linked page contains.
const EXPECTED_SOURCE_ENTRY_SUFFIXES = [
  'Luma official docs &#8212; first-party link on docs.lumalabs.ai.',
  'Luma official changelog &#8212; first-party link on lumalabs.ai.',
  'Luma official pricing &#8212; first-party link on lumalabs.ai.',
  'Kling official changelog &#8212; first-party link on kling.ai.',
  'Runway official changelog &#8212; first-party link on runwayml.com.',
  'Pika official changelog &#8212; first-party link on pika.art.',
  'Pika official docs &#8212; first-party link on pika.art.',
]
const SOURCE_NOTE =
  "Source links point to each vendor&#39;s own domain where a first-party page exists. We have not re-verified every link&#39;s current content."
const EXPECTED_TITLE = 'Best AI Product Demo Video Tools for SaaS on a Budget (2026)'
const EXPECTED_DESCRIPTION =
  "Compare AI product demo video tools for SaaS teams by use case, see what to watch for, and check each vendor's official pricing page before you budget."
const MAX_TITLE_LENGTH = 60
const MAX_DESCRIPTION_LENGTH = 155
const FRESHNESS_MARKER = 'Last reviewed: 2026-12-19'

const SENSITIVE_KEY_PATTERN =
  /(order|customer|email|token|checkout|payment|card|session|secret|price_id)/i

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function listFilesRecursive(rootDir) {
  const out = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if (entry.isFile()) {
        out.push(path.relative(rootDir, fullPath).split(path.sep).join('/'))
      }
    }
  }
  walk(rootDir)
  return out.sort()
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--') && i + 1 < argv.length) {
      args[argv[i].slice(2)] = argv[i + 1]
      i += 1
    }
  }
  return args
}

function extractInlineGa4Script(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  const ga4Script = scripts.find((match) =>
    match[1].includes("gtag('config'") && match[1].includes('data-ga4-event')
  )
  assert.ok(ga4Script, 'Expected inline GA4 tracking script in <head>')
  return ga4Script[1]
}

function parseAnchorElements(html) {
  const anchors = []
  const regex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi
  for (const match of html.matchAll(regex)) {
    const attrText = match[1]
    const innerText = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    const attrs = {}
    const dataset = {}
    for (const attrMatch of attrText.matchAll(/([a-zA-Z0-9:-]+)\s*=\s*"([^"]*)"/g)) {
      const key = attrMatch[1].toLowerCase()
      const value = attrMatch[2]
      attrs[key] = value
      if (key.startsWith('data-')) {
        const camelKey = key
          .slice(5)
          .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
        dataset[camelKey] = value
      }
    }
    anchors.push({ attrs, dataset, text: innerText })
  }
  return anchors
}

/**
 * Runs the page's own inline GA4 handler in a Node VM and returns the payloads
 * emitted for each tracked anchor that links to /planning-kit/.
 */
function collectPlanningKitEvents(html) {
  const scriptSource = extractInlineGa4Script(html)
  const anchors = parseAnchorElements(html)
  const trackedAnchors = anchors
    .filter((anchor) => Boolean(anchor.dataset.ga4Event))
    .map((anchor) => {
      const listeners = {}
      return {
        ...anchor,
        addEventListener(type, fn) {
          listeners[type] = listeners[type] || []
          listeners[type].push(fn)
        },
        click() {
          for (const fn of listeners.click || []) fn()
        },
      }
    })

  const planningKitAnchors = trackedAnchors.filter(
    (anchor) => anchor.attrs.href === '/planning-kit/'
  )

  const domReadyListeners = []
  const dataLayer = []
  const gtagCalls = []

  const windowObj = {
    dataLayer,
    addEventListener(type, fn) {
      if (type === 'DOMContentLoaded') domReadyListeners.push(fn)
    },
  }
  const documentObj = {
    querySelectorAll(selector) {
      if (selector === '[data-ga4-event]') return trackedAnchors
      if (selector === 'form[data-ga4-submit-event]') return []
      return []
    },
  }

  windowObj.window = windowObj
  windowObj.document = documentObj
  windowObj.Date = Date
  windowObj.WeakSet = WeakSet

  const context = vm.createContext(windowObj)
  vm.runInContext(scriptSource, context)
  assert.equal(typeof windowObj.gtag, 'function', 'window.gtag not defined')

  const originalGtag = windowObj.gtag
  windowObj.gtag = function wrappedGtag(...callArgs) {
    gtagCalls.push(callArgs)
    return originalGtag.apply(this, callArgs)
  }

  for (const fn of domReadyListeners) fn()

  const planningKitEvents = []
  for (const link of planningKitAnchors) {
    const beforeCount = gtagCalls.length
    link.click()
    assert.equal(
      gtagCalls.length,
      beforeCount + 1,
      'clicking the /planning-kit/ link must fire exactly one gtag event'
    )
    const [cmd, eventName, params] = gtagCalls[gtagCalls.length - 1]
    assert.equal(cmd, 'event')
    planningKitEvents.push({ eventName, params })
  }

  const existingAssetLink = trackedAnchors.find(
    (anchor) =>
      anchor.attrs.href !== '/planning-kit/' &&
      anchor.dataset.ga4Event === 'asset_cta_click'
  )
  assert.ok(existingAssetLink, 'existing asset CTA must remain present')
  existingAssetLink.click()
  const [, existingEventName, existingParams] = gtagCalls[gtagCalls.length - 1]

  return { planningKitAnchors, planningKitEvents, existingEventName, existingParams }
}

function validateNoForbiddenStrings(relPath, text) {
  for (const needle of FORBIDDEN_STRINGS) {
    assert.ok(
      !text.includes(needle),
      `${relPath}: forbidden internal placeholder string "${needle}" is still present`
    )
  }
}

function extractMeta(html, attr, name) {
  const re = new RegExp(`<meta ${attr}="${name}" content="([^"]*)"\\s*/>`, 'i')
  const match = html.match(re)
  return match ? match[1] : null
}

function extractToolCardClaims(html) {
  const cards = []
  const cardRe = /<article class="mini-card tool-(?:ranking|evaluation)-card">([\s\S]*?)<\/article>/g
  for (const match of html.matchAll(cardRe)) {
    const block = match[1]
    const name = (block.match(/<strong>([^<]+)<\/strong>/) || [])[1]
    const badge = (block.match(/<span class="comparison-badge">([^<]*)<\/span>/) || [])[1] || null
    const pick = (label) => {
      const re = new RegExp(
        `<span class="meta-label">${label}</span>([^<]*)</p>`
      )
      const found = block.match(re)
      return found ? found[1].trim() : null
    }
    cards.push({
      name,
      badge,
      bestFor: pick('Best for'),
      limitation: pick('Limitation'),
      cost: pick('Cost'),
      whenNotToUse: pick('When not to use'),
    })
  }
  return cards
}

function extractVerdictCards(html) {
  const verdicts = []
  const re = /<article class="mini-card">\s*<strong>([^<]+)<\/strong>\s*<p>([^<]*)<\/p>\s*<\/article>/g
  for (const match of html.matchAll(re)) {
    verdicts.push({ name: match[1].trim(), verdict: match[2].trim() })
  }
  return verdicts
}

function validateBestToolsAmounts(baselineHtml, candidateHtml, label) {
  for (const phrase of ['$9.90 USD', 'USD 9.90 one-time']) {
    assert.equal(
      candidateHtml.split(phrase).length - 1,
      baselineHtml.split(phrase).length - 1,
      `${label}: the number of "${phrase}" strings changed`
    )
  }
  const remaining = candidateHtml.replaceAll('$9.90 USD', '').replaceAll('USD 9.90 one-time', '')
  const claim = remaining.match(
    /[$€£]\s*\d|\b(?:USD|EUR|GBP)\s*\d|\d\s*(?:USD|EUR|GBP)\b|\d[\d,]*\s*credits?\b|\b(?:\d{3,4}p|[248]K)\b/i
  )
  assert.ok(!claim, `${label}: unexpected price, credits or resolution "${claim?.[0]}"`)
}

function testBestToolsAmounts() {
  for (const fixture of ['Pay $99', '$ 10', '3,000 credits', '720p', '1080p', '4K']) {
    assert.throws(
      () => validateBestToolsAmounts('', fixture, 'fixture'),
      /unexpected price, credits or resolution/,
      `Failed to reject ${fixture}`
    )
  }
}

function validateBestToolsPage(baselineHtml, candidateHtml) {
  // --- exactly one <h1> ---------------------------------------------------
  assert.equal(
    (candidateHtml.match(/<h1\b/gi) || []).length,
    1,
    'best-tools: must have exactly one <h1>'
  )

  // --- canonical ----------------------------------------------------------
  assert.ok(
    candidateHtml.includes('<link rel="canonical" href="https://automiora.com/best-tools/" />'),
    'best-tools: canonical link missing or changed'
  )

  // --- GA4 measurement id -------------------------------------------------
  assert.ok(
    candidateHtml.includes(`googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`),
    `best-tools: GA4 measurement id ${GA4_MEASUREMENT_ID} is missing`
  )
  assert.ok(
    candidateHtml.includes(`gtag('config', "${GA4_MEASUREMENT_ID}"`),
    `best-tools: GA4 config for ${GA4_MEASUREMENT_ID} is missing`
  )

  // --- title / description ------------------------------------------------
  const title = (candidateHtml.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]
  assert.ok(title, 'best-tools: <title> missing')
  assert.ok(
    title.length <= MAX_TITLE_LENGTH,
    `best-tools: <title> is ${title.length} characters (max ${MAX_TITLE_LENGTH})`
  )
  assert.ok(
    title.toLowerCase().includes('product demo video'),
    'best-tools: <title> must contain "product demo video"'
  )
  assert.ok(
    /(budget|price|pricing|cost|afford|cheap|cheap)/i.test(title),
    'best-tools: <title> must carry a price/budget/affordability angle'
  )
  assert.equal(title, EXPECTED_TITLE, 'best-tools: unexpected <title>')

  const description = extractMeta(candidateHtml, 'name', 'description')
  assert.ok(description, 'best-tools: <meta name="description"> missing')
  assert.ok(
    description.length <= MAX_DESCRIPTION_LENGTH,
    `best-tools: meta description is ${description.length} characters (max ${MAX_DESCRIPTION_LENGTH})`
  )
  assert.ok(
    description.toLowerCase().includes('product demo video'),
    'best-tools: meta description must contain "product demo video"'
  )
  assert.ok(
    /(budget|price|pricing|cost|afford)/i.test(description),
    'best-tools: meta description must carry a price/budget/affordability angle'
  )
  assert.equal(description, EXPECTED_DESCRIPTION, 'best-tools: unexpected meta description')

  // --- Open Graph / Twitter mirrors the title and description --------------
  assert.equal(
    extractMeta(candidateHtml, 'property', 'og:title'),
    title,
    'best-tools: og:title must match <title>'
  )
  assert.equal(
    extractMeta(candidateHtml, 'property', 'og:description'),
    description,
    'best-tools: og:description must match the meta description'
  )
  assert.equal(
    extractMeta(candidateHtml, 'name', 'twitter:title'),
    title,
    'best-tools: twitter:title must match <title>'
  )
  assert.equal(
    extractMeta(candidateHtml, 'name', 'twitter:description'),
    description,
    'best-tools: twitter:description must match the meta description'
  )

  // --- freshness marker ---------------------------------------------------
  assert.ok(
    candidateHtml.includes(FRESHNESS_MARKER),
    `best-tools: freshness marker "${FRESHNESS_MARKER}" is missing`
  )

  // --- tool cards: tool-specific, non-identical limitation / cost ---------
  const cards = extractToolCardClaims(candidateHtml)
  assert.equal(cards.length, 4, 'best-tools: expected 4 tool ranking cards')
  assert.deepEqual(
    cards.map((card) => card.name),
    TOOL_NAMES,
    'best-tools: tool card order must follow the canonical evaluation set'
  )
  for (const card of cards) {
    assert.ok(card.bestFor, `best-tools: ${card.name} card is missing a Best for claim`)
    assert.ok(card.limitation, `best-tools: ${card.name} card is missing a Limitation claim`)
    assert.ok(card.cost, `best-tools: ${card.name} card is missing a Cost claim`)
    assert.ok(
      card.whenNotToUse,
      `best-tools: ${card.name} card is missing a When not to use claim`
    )
  }
  for (const field of ['limitation', 'cost']) {
    const values = cards.map((card) => card[field])
    assert.equal(
      new Set(values).size,
      values.length,
      `best-tools: the ${field} claims must differ per tool (found duplicate boilerplate)`
    )
  }
  const baselineCards = extractToolCardClaims(baselineHtml)
  for (const card of cards) {
    const baselineCard = baselineCards.find((entry) => entry.name === card.name)
    assert.ok(baselineCard, `best-tools: baseline has no card for ${card.name}`)
    assert.equal(
      card.bestFor,
      baselineCard.bestFor,
      `best-tools: ${card.name} "Best for" claim must not change`
    )
    assert.equal(
      card.whenNotToUse,
      baselineCard.whenNotToUse,
      `best-tools: ${card.name} "When not to use" claim must not change`
    )
    assert.notEqual(
      card.limitation,
      baselineCard.limitation,
      `best-tools: ${card.name} limitation still matches the baseline boilerplate`
    )
    assert.notEqual(
      card.cost,
      baselineCard.cost,
      `best-tools: ${card.name} cost still matches the baseline boilerplate`
    )
  }

  // --- badges and verdicts must mirror the canonical ranking artifact ------
  for (const card of cards) {
    const canonical = CANONICAL_TOOL_STATE[card.name]
    assert.ok(canonical, `best-tools: ${card.name} is not part of the canonical evaluation set`)
    assert.equal(
      card.badge,
      canonical.badge,
      `best-tools: ${card.name} badge must be ${JSON.stringify(canonical.badge)}`
    )
  }
  const verdicts = extractVerdictCards(candidateHtml)
  assert.equal(verdicts.length, 4, 'best-tools: expected 4 verdict cards')
  assert.deepEqual(
    verdicts.map((entry) => entry.name),
    TOOL_NAMES,
    'best-tools: verdict card order must follow the canonical evaluation set'
  )
  for (const entry of verdicts) {
    assert.equal(
      entry.verdict,
      CANONICAL_TOOL_STATE[entry.name].verdict,
      `best-tools: ${entry.name} verdict must match the canonical artifact recommendation`
    )
  }

  // --- no ranking semantics and no internal wording in the visible copy ---
  for (const phrase of FORBIDDEN_RANKING_PHRASES) {
    assert.ok(
      !candidateHtml.includes(phrase),
      `best-tools: forbidden phrase "${phrase}" is still present`
    )
  }

  // --- source references must not assert linked page content --------------
  for (const suffix of EXPECTED_SOURCE_ENTRY_SUFFIXES) {
    assert.ok(
      candidateHtml.includes(suffix),
      `best-tools: source reference "${suffix}" is missing or was reworded`
    )
  }
  assert.ok(
    candidateHtml.includes(SOURCE_NOTE),
    'best-tools: the source-reference honesty note is missing'
  )

  // --- comparison table ---------------------------------------------------
  const tables = [...candidateHtml.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
  assert.equal(tables.length, 1, 'best-tools: expected exactly one <table>')
  const tableHtml = tables[0][0]
  assert.ok(
    /<caption>[\s\S]*?<\/caption>/i.test(tableHtml),
    'best-tools: comparison table must have a <caption>'
  )
  const columnHeaders = [...tableHtml.matchAll(/<th scope="col">([\s\S]*?)<\/th>/gi)].map(
    (match) => match[1].trim()
  )
  assert.deepEqual(
    columnHeaders,
    ['Tool', 'Best for', 'Output style', 'Watch-out', 'Official source'],
    'best-tools: comparison table column headers are wrong'
  )
  const rowHeaders = [...tableHtml.matchAll(/<th scope="row">([\s\S]*?)<\/th>/gi)].map(
    (match) => match[1].trim()
  )
  assert.deepEqual(
    rowHeaders,
    TOOL_NAMES,
    'best-tools: comparison table must have one row header per shortlisted tool'
  )
  assert.equal(
    (tableHtml.match(/<tr>/gi) || []).length,
    5,
    'best-tools: comparison table must have a header row plus four tool rows'
  )

  // the table must repeat exactly the card claims
  const rowRe = /<tr>\s*<th scope="row">([^<]*)<\/th>([\s\S]*?)<\/tr>/g
  let rowMatch
  let rowsChecked = 0
  while ((rowMatch = rowRe.exec(tableHtml)) !== null) {
    const toolName = rowMatch[1].trim()
    const cells = [...rowMatch[2].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((match) =>
      match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    )
    assert.equal(cells.length, 4, `best-tools: table row for ${toolName} needs four data cells`)
    const card = cards.find((entry) => entry.name === toolName)
    assert.ok(card, `best-tools: table row "${toolName}" has no matching card`)
    assert.equal(
      cells[0],
      card.bestFor,
      `best-tools: table row ${toolName} "Best for" cell must match the card claim`
    )
    assert.equal(
      cells[2],
      card.limitation,
      `best-tools: table row ${toolName} "Watch-out" cell must match the card Limitation claim`
    )
    assert.ok(
      /href="https?:\/\//.test(rowMatch[2]),
      `best-tools: table row ${toolName} must link to an official source`
    )
    rowsChecked += 1
  }
  assert.equal(rowsChecked, 4, 'best-tools: comparison table must list exactly four tools')

  // --- planning kit CTA: link, label and payload are unchanged ------------
  const baselineCta = baselineHtml.match(
    /<a\s+class="cta-button"\s+href="\/planning-kit\/"[\s\S]*?<\/a>/
  )
  const candidateCta = candidateHtml.match(
    /<a\s+class="cta-button"\s+href="\/planning-kit\/"[\s\S]*?<\/a>/
  )
  assert.ok(baselineCta, 'best-tools: baseline planning kit CTA not found')
  assert.ok(candidateCta, 'best-tools: candidate planning kit CTA not found')
  assert.equal(
    candidateCta[0].replace(/\s+/g, ' '),
    baselineCta[0].replace(/\s+/g, ' '),
    'best-tools: the planning kit CTA markup must be byte-identical to the baseline'
  )
  assert.ok(
    candidateHtml.includes('data-ga4-label="Automiora SaaS Demo Planning Kit ($9.90 USD)"'),
    'best-tools: planning kit CTA label must be unchanged'
  )
  assert.ok(
    candidateHtml.includes('data-ga4-cta-title="Automiora SaaS Demo Planning Kit"'),
    'best-tools: planning kit CTA cta_title must be unchanged'
  )

  // --- offer copy ---------------------------------------------------------
  for (const phrase of [
    '$9.90 USD',
    'USD 9.90 one-time',
    '7-day full refund',
    'Automiora SaaS Demo Planning Kit',
  ]) {
    assert.ok(
      candidateHtml.includes(phrase),
      `best-tools: missing required offer phrase "${phrase}"`
    )
  }
  // --- no purchase event --------------------------------------------------
  assert.ok(
    !candidateHtml.includes("'purchase'") && !candidateHtml.includes('"purchase"'),
    'best-tools: must not emit a GA4 purchase event'
  )

  // --- GA4 event names are unchanged --------------------------------------
  const eventNames = (html) =>
    [...html.matchAll(/gtag\(\s*'event'\s*,\s*([^,)]+)/g)]
      .map((match) => match[1].trim())
      .sort()
  assert.deepEqual(
    eventNames(candidateHtml),
    eventNames(baselineHtml),
    'best-tools: GA4 event names must not change'
  )

  // --- Node VM GA4 payload check ------------------------------------------
  const baselineEvents = collectPlanningKitEvents(baselineHtml)
  const candidateEvents = collectPlanningKitEvents(candidateHtml)
  assert.equal(
    candidateEvents.planningKitAnchors.length,
    baselineEvents.planningKitAnchors.length,
    'best-tools: the number of tracked /planning-kit/ links changed'
  )
  assert.ok(
    candidateEvents.planningKitAnchors.length >= 1,
    'best-tools: at least one tracked /planning-kit/ link is required'
  )
  assert.equal(
    candidateEvents.existingEventName,
    baselineEvents.existingEventName,
    'best-tools: the existing asset CTA event name changed'
  )
  assert.equal(
    candidateEvents.existingParams.cta_title,
    baselineEvents.existingParams.cta_title,
    'best-tools: the existing asset CTA cta_title changed'
  )
  for (const event of candidateEvents.planningKitEvents) {
    assert.equal(event.eventName, 'asset_cta_click', 'best-tools: wrong GA4 event for the planning kit CTA')
    assert.equal(
      event.params.cta_title,
      'Automiora SaaS Demo Planning Kit',
      'best-tools: planning kit cta_title payload changed'
    )
    assert.ok(
      event.params.event_label.includes('Automiora SaaS Demo Planning Kit ($9.90 USD)'),
      'best-tools: planning kit event_label payload changed'
    )
    assert.equal(
      event.params.page_path,
      '/best-tools/',
      'best-tools: planning kit page_path payload changed'
    )
    for (const [key, value] of Object.entries(event.params)) {
      assert.ok(
        !SENSITIVE_KEY_PATTERN.test(key),
        `best-tools: unexpected sensitive GA4 key "${key}"`
      )
      assert.ok(
        !String(value).includes('checkout.creem.io') && !String(value).includes('@'),
        `best-tools: unexpected sensitive GA4 value for "${key}"`
      )
    }
  }
  // the emitted planning kit payload must be identical to the baseline one
  const stripTitle = (params) => {
    const copy = { ...params }
    delete copy.page_title
    return copy
  }
  assert.deepEqual(
    stripTitle(candidateEvents.planningKitEvents[0].params),
    stripTitle(baselineEvents.planningKitEvents[0].params),
    'best-tools: the planning kit GA4 payload must be unchanged'
  )

  // --- balanced markup ----------------------------------------------------
  for (const tag of [
    'section',
    'aside',
    'main',
    'header',
    'footer',
    'style',
    'script',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
  ]) {
    const opens = (candidateHtml.match(new RegExp(`<${tag}\\b`, 'gi')) || []).length
    const closes = (candidateHtml.match(new RegExp(`</${tag}>`, 'gi')) || []).length
    assert.equal(opens, closes, `best-tools: unbalanced <${tag}> tags (${opens} vs ${closes})`)
  }

  // --- JSON-LD stays valid and mirrors the cards -------------------------
  const jsonLd = candidateHtml.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/
  )
  assert.ok(jsonLd, 'best-tools: JSON-LD block missing')
  const parsed = JSON.parse(jsonLd[1])
  assert.equal(parsed['@type'], 'ItemList', 'best-tools: JSON-LD must stay an ItemList')
  assert.equal(parsed.itemListElement.length, 4, 'best-tools: JSON-LD must list four tools')
  assert.deepEqual(
    parsed.itemListElement.map((entry) => entry.name),
    TOOL_NAMES,
    'best-tools: JSON-LD order must follow the canonical evaluation set'
  )
  for (const entry of parsed.itemListElement) {
    assert.ok(
      !entry.description.includes('Evidence gap'),
      'best-tools: JSON-LD description still carries the evidence-gap placeholder'
    )
    const card = cards.find((entryCard) => entryCard.name === entry.name)
    assert.ok(card, `best-tools: JSON-LD lists unknown tool "${entry.name}"`)
    assert.ok(
      entry.description.includes(card.bestFor),
      `best-tools: JSON-LD description for ${entry.name} must carry the card Best for claim`
    )
    assert.ok(
      entry.description.includes(card.limitation),
      `best-tools: JSON-LD description for ${entry.name} must carry the card Limitation claim`
    )
    assert.ok(
      entry.description.includes(CANONICAL_TOOL_STATE[entry.name].verdict),
      `best-tools: JSON-LD description for ${entry.name} must carry the canonical verdict`
    )
  }
}

function validateGeneratedBestToolsMirror(candidateHtml) {
  assert.ok(
    candidateHtml.includes('<meta name="robots" content="noindex, nofollow" />'),
    'generated-sites mirror: the noindex directive must not change'
  )
  assert.ok(
    candidateHtml.includes(FRESHNESS_MARKER),
    'generated-sites mirror: freshness marker missing'
  )
  const title = (candidateHtml.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]
  assert.equal(title, EXPECTED_TITLE, 'generated-sites mirror: unexpected <title>')
  const description = extractMeta(candidateHtml, 'name', 'description')
  assert.equal(description, EXPECTED_DESCRIPTION, 'generated-sites mirror: unexpected meta description')
  assert.equal(extractMeta(candidateHtml, 'property', 'og:description'), EXPECTED_DESCRIPTION)
  assert.equal(extractMeta(candidateHtml, 'name', 'twitter:description'), EXPECTED_DESCRIPTION)
  assert.equal(
    (candidateHtml.match(/<h1\b/gi) || []).length,
    1,
    'generated-sites mirror: must have exactly one <h1>'
  )
  assert.equal(
    (candidateHtml.match(/<table\b/gi) || []).length,
    1,
    'generated-sites mirror: must have exactly one <table>'
  )
  const cards = extractToolCardClaims(candidateHtml)
  assert.equal(cards.length, 4, 'generated-sites mirror: expected 4 tool ranking cards')
  assert.deepEqual(
    cards.map((card) => card.name),
    TOOL_NAMES,
    'generated-sites mirror: tool card order must follow the canonical evaluation set'
  )
  for (const card of cards) {
    assert.equal(
      card.badge,
      CANONICAL_TOOL_STATE[card.name].badge,
      `generated-sites mirror: ${card.name} badge must match the canonical artifact`
    )
  }
  const verdicts = extractVerdictCards(candidateHtml)
  assert.deepEqual(
    verdicts.map((entry) => entry.name),
    TOOL_NAMES,
    'generated-sites mirror: verdict card order must follow the canonical evaluation set'
  )
  for (const entry of verdicts) {
    assert.equal(
      entry.verdict,
      CANONICAL_TOOL_STATE[entry.name].verdict,
      `generated-sites mirror: ${entry.name} verdict must match the canonical artifact recommendation`
    )
  }
  for (const field of ['limitation', 'cost']) {
    const values = cards.map((card) => card[field])
    assert.equal(
      new Set(values).size,
      values.length,
      `generated-sites mirror: the ${field} claims must differ per tool`
    )
  }
  for (const phrase of FORBIDDEN_RANKING_PHRASES) {
    assert.ok(
      !candidateHtml.includes(phrase),
      `generated-sites mirror: forbidden phrase "${phrase}" is still present`
    )
  }
  for (const suffix of EXPECTED_SOURCE_ENTRY_SUFFIXES) {
    assert.ok(
      candidateHtml.includes(suffix),
      `generated-sites mirror: source reference "${suffix}" is missing or was reworded`
    )
  }
  assert.ok(
    candidateHtml.includes(SOURCE_NOTE),
    'generated-sites mirror: the source-reference honesty note is missing'
  )
  const mirrorJsonLd = candidateHtml.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/
  )
  assert.ok(mirrorJsonLd, 'generated-sites mirror: JSON-LD block missing')
  const mirrorParsed = JSON.parse(mirrorJsonLd[1])
  assert.deepEqual(
    mirrorParsed.itemListElement.map((entry) => entry.name),
    TOOL_NAMES,
    'generated-sites mirror: JSON-LD order must follow the canonical evaluation set'
  )
  for (const entry of mirrorParsed.itemListElement) {
    assert.ok(
      entry.description.includes(CANONICAL_TOOL_STATE[entry.name].verdict),
      `generated-sites mirror: JSON-LD description for ${entry.name} must carry the canonical verdict`
    )
  }
}

function validateSitemap(xmlText) {
  assert.ok(xmlText.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
  assert.ok(xmlText.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'))
  assert.ok(xmlText.trim().endsWith('</urlset>'))

  const pyCheck = `
import json, sys, xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
urls = []
for u in root.findall("sm:url", ns):
    loc = u.findtext("sm:loc", default="", namespaces=ns)
    lastmod = u.findtext("sm:lastmod", default="", namespaces=ns)
    urls.append({"loc": loc, "lastmod": lastmod})
print(json.dumps(urls))
`
  const parsed = JSON.parse(
    execFileSync('python3', ['-c', pyCheck], { input: xmlText, encoding: 'utf8' })
  )
  assert.equal(parsed.length, 14, `Expected 14 sitemap <url> entries, found ${parsed.length}`)

  const seen = new Set()
  for (const entry of parsed) {
    assert.ok(!seen.has(entry.loc), `Duplicate sitemap entry for ${entry.loc}`)
    seen.add(entry.loc)
    if (EXPECTED_UPDATED_SITEMAP_URLS.has(entry.loc)) {
      assert.equal(
        entry.lastmod,
        EXPECTED_NEW_LASTMOD,
        `Expected <lastmod> ${EXPECTED_NEW_LASTMOD} for ${entry.loc}, got "${entry.lastmod}"`
      )
    } else if (EXPECTED_UNCHANGED_SITEMAP_URLS.has(entry.loc)) {
      assert.equal(
        entry.lastmod,
        '2026-12-12T00:00:00.000Z',
        `Expected unchanged <lastmod> for ${entry.loc}, got "${entry.lastmod}"`
      )
    } else {
      assert.fail(`Unexpected sitemap entry ${entry.loc}`)
    }
  }
  assert.equal(
    seen.size,
    14,
    'Expected exactly 14 distinct sitemap URLs'
  )
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const baselineArchive = path.resolve(
    args.baseline ||
      '../automiora-internal-links/release-artifacts/planning-kit-internal-links-20261212/site.tar.gz'
  )
  const patchPath = path.resolve(args.patch || 'release-patches/best-tools-ctr-20261219.patch')

  assert.ok(
    args.candidate,
    '--candidate <path> is required: the candidate archive must be verified, never skipped'
  )
  const candidateArchive = path.resolve(args.candidate)
  const expectedCandidateSha256 = (
    args['expected-candidate-sha256'] || EXPECTED_CANDIDATE_ARCHIVE_SHA256
  ).toLowerCase()

  assert.ok(fs.existsSync(baselineArchive), `Baseline archive not found: ${baselineArchive}`)
  assert.ok(fs.existsSync(patchPath), `Patch file not found: ${patchPath}`)
  assert.ok(fs.existsSync(candidateArchive), `Candidate archive not found: ${candidateArchive}`)

  const baselineHash = sha256File(baselineArchive)
  assert.equal(
    baselineHash,
    EXPECTED_BASELINE_ARCHIVE_SHA256,
    `Baseline archive SHA-256 mismatch: ${baselineHash}`
  )

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'automiora-best-tools-ctr-verify-'))
  try {
    const baselineDir = path.join(tmpDir, 'baseline')
    const patchedDir = path.join(tmpDir, 'patched')
    fs.mkdirSync(baselineDir)
    fs.mkdirSync(patchedDir)

    execFileSync('tar', ['-xzf', baselineArchive, '-C', baselineDir])
    execFileSync('tar', ['-xzf', baselineArchive, '-C', patchedDir])

    const baselineSite = path.join(baselineDir, 'site')
    const patchedSite = path.join(patchedDir, 'site')

    // 1. dry-run then real apply
    execFileSync('patch', ['--dry-run', '-p1', '-i', patchPath], { cwd: patchedSite })
    execFileSync('patch', ['-p1', '-i', patchPath], { cwd: patchedSite })

    // 2. file-level diff
    const baselineFiles = listFilesRecursive(baselineSite)
    const patchedFiles = listFilesRecursive(patchedSite)
    assert.deepEqual(patchedFiles, baselineFiles, 'Patch changed the set of files in the archive')
    assert.equal(baselineFiles.length, EXPECTED_FILE_COUNT)

    const changed = []
    const unchanged = []
    for (const rel of baselineFiles) {
      const bHash = sha256File(path.join(baselineSite, rel))
      const pHash = sha256File(path.join(patchedSite, rel))
      if (bHash !== pHash) {
        changed.push({ rel, baselineSha256: bHash, candidateSha256: pHash })
      } else {
        unchanged.push(rel)
      }
    }

    assert.deepEqual(
      changed.map((entry) => entry.rel).sort(),
      EXPECTED_CHANGED_FILES,
      'The set of modified files does not match the expected overlay scope'
    )
    assert.equal(
      unchanged.length,
      EXPECTED_UNCHANGED_FILE_COUNT,
      `Expected exactly ${EXPECTED_UNCHANGED_FILE_COUNT} unchanged files, found ${unchanged.length}`
    )

    const planningKitHash = sha256File(path.join(patchedSite, 'planning-kit/index.html'))
    assert.equal(
      planningKitHash,
      EXPECTED_PLANNING_KIT_HTML_SHA256,
      'site/planning-kit/index.html must remain byte-for-byte identical'
    )
    assert.equal(
      sha256File(path.join(baselineSite, 'planning-kit/index.html')),
      EXPECTED_PLANNING_KIT_HTML_SHA256,
      'Baseline site/planning-kit/index.html hash mismatch'
    )

    // 3. no internal pipeline placeholder survives anywhere
    for (const rel of patchedFiles) {
      const text = fs.readFileSync(path.join(patchedSite, rel), 'utf8')
      validateNoForbiddenStrings(rel, text)
    }

    // 4. /best-tools/ content + GA4 contract
    const baselineBestTools = fs.readFileSync(path.join(baselineSite, 'best-tools/index.html'), 'utf8')
    const candidateBestTools = fs.readFileSync(path.join(patchedSite, 'best-tools/index.html'), 'utf8')
    testBestToolsAmounts()
    validateBestToolsAmounts(baselineBestTools, candidateBestTools, 'best-tools')
    validateBestToolsPage(baselineBestTools, candidateBestTools)

    // 5. generated-sites mirror
    const mirror = 'generated-sites/ai-video-workflow-short-form-demo/best-tools.html'
    const candidateMirror = fs.readFileSync(path.join(patchedSite, mirror), 'utf8')
    validateBestToolsAmounts(
      fs.readFileSync(path.join(baselineSite, mirror), 'utf8'),
      candidateMirror,
      mirror
    )
    validateGeneratedBestToolsMirror(candidateMirror)

    // 6. sitemap
    validateSitemap(fs.readFileSync(path.join(patchedSite, 'sitemap.xml'), 'utf8'))

    // 7. candidate archive parity + pinned archive hash
    const candidateArchiveHash = sha256File(candidateArchive)
    assert.equal(
      candidateArchiveHash,
      expectedCandidateSha256,
      `Candidate archive SHA-256 mismatch: ${candidateArchiveHash} (expected ${expectedCandidateSha256})`
    )
    const candDir = path.join(tmpDir, 'candidate')
    fs.mkdirSync(candDir)
    execFileSync('tar', ['-xzf', candidateArchive, '-C', candDir])
    const candSite = path.join(candDir, 'site')
    const candFiles = listFilesRecursive(candSite)
    assert.deepEqual(candFiles, patchedFiles, 'Candidate archive file list differs from the freshly patched site')
    assert.equal(candFiles.length, EXPECTED_FILE_COUNT, 'Candidate archive must contain 76 regular files')
    for (const rel of patchedFiles) {
      assert.equal(
        sha256File(path.join(candSite, rel)),
        sha256File(path.join(patchedSite, rel)),
        `Candidate archive file mismatch for site/${rel}`
      )
    }

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          scopeNotice:
            'This script verifies structure, integrity, tracking contracts and the canonical ranking alignment only. It does NOT verify whether a sentence is factually correct; the factual wording of the page still needs a line-by-line human or independent review.',
          baselineArchiveSha256: baselineHash,
          candidateArchiveSha256: candidateArchiveHash,
          expectedCandidateArchiveSha256: expectedCandidateSha256,
          candidateArchiveHashNote:
            'A tar.gz byte hash is not reproducible. This pin applies to the archive delivered by this PR only; verify any re-packaged copy with the unpacked per-file SHA-256 list and the 76-file list, never with the archive byte hash.',
          totalFiles: EXPECTED_FILE_COUNT,
          changedCount: changed.length,
          unchangedCount: unchanged.length,
          planningKitHtmlSha256: planningKitHash,
          forbiddenStringsChecked: FORBIDDEN_STRINGS,
          forbiddenRankingPhrasesChecked: FORBIDDEN_RANKING_PHRASES,
          canonicalEvaluationSet: TOOL_NAMES,
          sitemapUrlsVerified: 14,
          ga4MeasurementId: GA4_MEASUREMENT_ID,
          changedFiles: changed,
        },
        null,
        2
      )
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

main()
