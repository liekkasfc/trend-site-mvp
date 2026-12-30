#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'

const EXPECTED_BASELINE_ARCHIVE_SHA256 =
  '4d752bfd839c575ba0bbd3a22d4226ed507f83b64006df234853ec8f069aae6c'
const EXPECTED_PLANNING_KIT_HTML_SHA256 =
  '8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a'
const EXPECTED_FILE_COUNT = 76
const EXPECTED_CHANGED_FILES = [
  'best-tools/index.html',
  'hire/ai-video-editor/index.html',
  'index.html',
  'pricing/index.html',
  'sitemap.xml',
]

const TARGET_PAGES = [
  {
    relPath: 'index.html',
    pagePath: '/',
    canonical: 'https://automiora.com/',
    expectedPlanningKitLinks: 2,
    defaultCtaTitle: 'Product Demo Workflow Pack',
  },
  {
    relPath: 'best-tools/index.html',
    pagePath: '/best-tools/',
    canonical: 'https://automiora.com/best-tools/',
    expectedPlanningKitLinks: 1,
    defaultCtaTitle: 'Open the Product Demo Comparison Worksheet',
  },
  {
    relPath: 'pricing/index.html',
    pagePath: '/pricing/',
    canonical: 'https://automiora.com/pricing/',
    expectedPlanningKitLinks: 1,
    defaultCtaTitle: 'Compare Product Demo Costs',
  },
  {
    relPath: 'hire/ai-video-editor/index.html',
    pagePath: '/hire/ai-video-editor/',
    canonical: 'https://automiora.com/hire/ai-video-editor/',
    expectedPlanningKitLinks: 1,
    defaultCtaTitle: 'Browse Product Demo Editors',
  },
]

const EXPECTED_UPDATED_SITEMAP_URLS = new Set([
  'https://automiora.com/',
  'https://automiora.com/best-tools/',
  'https://automiora.com/pricing/',
  'https://automiora.com/hire/ai-video-editor/',
  'https://automiora.com/planning-kit/',
])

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

function runGa4VmCheck(html, pageMeta) {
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
  assert.equal(
    planningKitAnchors.length,
    pageMeta.expectedPlanningKitLinks,
    `${pageMeta.relPath}: expected ${pageMeta.expectedPlanningKitLinks} tracked /planning-kit/ links, found ${planningKitAnchors.length}`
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
  assert.equal(typeof windowObj.gtag, 'function', `${pageMeta.relPath}: window.gtag not defined`)

  const originalGtag = windowObj.gtag
  windowObj.gtag = function wrappedGtag(...callArgs) {
    gtagCalls.push(callArgs)
    return originalGtag.apply(this, callArgs)
  }

  for (const fn of domReadyListeners) fn()

  // Click each /planning-kit/ CTA link and verify event payload
  for (const link of planningKitAnchors) {
    const beforeCount = gtagCalls.length
    link.click()
    assert.equal(
      gtagCalls.length,
      beforeCount + 1,
      `${pageMeta.relPath}: clicking /planning-kit/ link must fire exactly one gtag event`
    )
    const [cmd, eventName, params] = gtagCalls[gtagCalls.length - 1]
    assert.equal(cmd, 'event')
    assert.equal(eventName, 'asset_cta_click')
    assert.notEqual(eventName, 'purchase')
    assert.equal(params.page_path, pageMeta.pagePath)
    assert.equal(params.cta_title, 'Automiora SaaS Demo Planning Kit')
    assert.ok(
      params.event_label.includes('Planning Kit'),
      `${pageMeta.relPath}: event_label should identify Planning Kit`
    )
    for (const [key, value] of Object.entries(params)) {
      assert.ok(
        !SENSITIVE_KEY_PATTERN.test(key),
        `${pageMeta.relPath}: unexpected sensitive GA4 key "${key}"`
      )
      assert.ok(
        !String(value).includes('checkout.creem.io') && !String(value).includes('@'),
        `${pageMeta.relPath}: unexpected sensitive GA4 value for "${key}"`
      )
    }
  }

  // Click an existing non-planning-kit CTA to ensure backward compatibility
  const existingAssetLink = trackedAnchors.find(
    (anchor) =>
      anchor.attrs.href !== '/planning-kit/' &&
      anchor.dataset.ga4Event === 'asset_cta_click'
  )
  assert.ok(existingAssetLink, `${pageMeta.relPath}: existing asset CTA must remain present`)
  existingAssetLink.click()
  const [, existingEventName, existingParams] = gtagCalls[gtagCalls.length - 1]
  assert.equal(existingEventName, 'asset_cta_click')
  assert.equal(
    existingParams.cta_title,
    pageMeta.defaultCtaTitle,
    `${pageMeta.relPath}: existing CTA must retain default cta_title`
  )
}

function validateHtmlPage(baselineHtml, candidateHtml, pageMeta) {
  assert.ok(
    !baselineHtml.includes('href="/planning-kit/"'),
    `${pageMeta.relPath}: expected baseline to lack /planning-kit/ link`
  )
  assert.ok(
    candidateHtml.includes('href="/planning-kit/"'),
    `${pageMeta.relPath}: candidate must link to /planning-kit/`
  )

  // Verify core document metadata & H1 unchanged
  for (const pattern of [
    /<title>[\s\S]*?<\/title>/i,
    /<link rel="canonical" href="[^"]+" \/>/i,
    /<meta name="description" content="[^"]+" \/>/i,
    /<h1\b[^>]*>[\s\S]*?<\/h1>/i,
  ]) {
    const bMatch = baselineHtml.match(pattern)
    const cMatch = candidateHtml.match(pattern)
    assert.ok(bMatch && cMatch, `${pageMeta.relPath}: missing structure for ${pattern}`)
    assert.equal(cMatch[0], bMatch[0], `${pageMeta.relPath}: ${pattern} must not change`)
  }

  // Verify only one <h1> exists
  assert.equal(
    (candidateHtml.match(/<h1\b/gi) || []).length,
    1,
    `${pageMeta.relPath}: must have exactly one <h1>`
  )

  // Verify canonical URL matches
  assert.ok(
    candidateHtml.includes(`<link rel="canonical" href="${pageMeta.canonical}" />`),
    `${pageMeta.relPath}: canonical mismatch`
  )

  // Verify balanced major tags
  for (const tag of ['section', 'aside', 'main', 'header', 'footer', 'style', 'script']) {
    const opens = (candidateHtml.match(new RegExp(`<${tag}\\b`, 'gi')) || []).length
    const closes = (candidateHtml.match(new RegExp(`</${tag}>`, 'gi')) || []).length
    assert.equal(opens, closes, `${pageMeta.relPath}: unbalanced <${tag}> tags (${opens} vs ${closes})`)
  }

  // Verify required verified offer copy
  for (const requiredPhrase of [
    'Automiora SaaS Demo Planning Kit',
    '$9.90 USD',
    'USD 9.90 one-time',
    'storyboard',
    'prompt matrix',
    'review checklist',
    'budget worksheet',
    'filled',
    '7-day full refund',
  ]) {
    assert.ok(
      candidateHtml.toLowerCase().includes(requiredPhrase.toLowerCase()),
      `${pageMeta.relPath}: missing required offer phrase "${requiredPhrase}"`
    )
  }

  // Verify no purchase event emitted anywhere
  assert.ok(
    !candidateHtml.includes("'purchase'") && !candidateHtml.includes('"purchase"'),
    `${pageMeta.relPath}: must not emit GA4 purchase event`
  )

  // Run Node VM GA4 click check
  runGa4VmCheck(candidateHtml, pageMeta)
}

function validateSitemap(xmlText) {
  assert.ok(xmlText.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
  assert.ok(xmlText.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'))
  assert.ok(xmlText.trim().endsWith('</urlset>'))

  // Use python3 xml.etree.ElementTree for strict XML validation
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

  for (const entry of parsed) {
    if (EXPECTED_UPDATED_SITEMAP_URLS.has(entry.loc)) {
      assert.equal(
        entry.lastmod,
        '2026-12-12T00:00:00.000Z',
        `Expected updated <lastmod> for ${entry.loc}, got "${entry.lastmod}"`
      )
    } else {
      assert.equal(
        entry.lastmod,
        '2026-07-15T14:24:48.503Z',
        `Expected unchanged <lastmod> for ${entry.loc}, got "${entry.lastmod}"`
      )
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const baselineArchive = path.resolve(
    args.baseline ||
      '../automiora-planning-kit-analytics/release-artifacts/planning-kit-ga4-20261211/site.tar.gz'
  )
  const patchPath = path.resolve(
    args.patch || 'release-patches/planning-kit-internal-links.patch'
  )
  const candidateArchive = args.candidate ? path.resolve(args.candidate) : null

  assert.ok(fs.existsSync(baselineArchive), `Baseline archive not found: ${baselineArchive}`)
  assert.ok(fs.existsSync(patchPath), `Patch file not found: ${patchPath}`)

  const baselineHash = sha256File(baselineArchive)
  assert.equal(
    baselineHash,
    EXPECTED_BASELINE_ARCHIVE_SHA256,
    `Baseline archive SHA-256 mismatch: ${baselineHash}`
  )

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'automiora-links-verify-'))
  try {
    const baselineDir = path.join(tmpDir, 'baseline')
    const patchedDir = path.join(tmpDir, 'patched')
    fs.mkdirSync(baselineDir)
    fs.mkdirSync(patchedDir)

    execFileSync('tar', ['-xzf', baselineArchive, '-C', baselineDir])
    execFileSync('tar', ['-xzf', baselineArchive, '-C', patchedDir])

    const baselineSite = path.join(baselineDir, 'site')
    const patchedSite = path.join(patchedDir, 'site')

    // 1. Dry-run and real apply patch
    execFileSync('patch', ['--dry-run', '-p1', '-i', patchPath], { cwd: patchedSite })
    execFileSync('patch', ['-p1', '-i', patchPath], { cwd: patchedSite })

    // 2. Compare baseline vs patched site
    const baselineFiles = listFilesRecursive(baselineSite)
    const patchedFiles = listFilesRecursive(patchedSite)
    assert.deepEqual(patchedFiles, baselineFiles)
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
      changed.map((c) => c.rel).sort(),
      EXPECTED_CHANGED_FILES,
      'Exact 5 modified files check failed'
    )
    assert.equal(unchanged.length, 71, 'Expected exactly 71 unchanged files')

    const planningKitHash = sha256File(path.join(patchedSite, 'planning-kit/index.html'))
    assert.equal(
      planningKitHash,
      EXPECTED_PLANNING_KIT_HTML_SHA256,
      'site/planning-kit/index.html must remain byte-for-byte identical'
    )

    // 3. Validate all 4 HTML pages + GA4 click tracking
    for (const pageMeta of TARGET_PAGES) {
      const bHtml = fs.readFileSync(path.join(baselineSite, pageMeta.relPath), 'utf8')
      const cHtml = fs.readFileSync(path.join(patchedSite, pageMeta.relPath), 'utf8')
      validateHtmlPage(bHtml, cHtml, pageMeta)
    }

    // 4. Validate sitemap.xml
    validateSitemap(fs.readFileSync(path.join(patchedSite, 'sitemap.xml'), 'utf8'))

    // 5. If candidate archive provided, verify every file in candidate archive matches patchedSite byte for byte
    let candidateArchiveHash = null
    if (candidateArchive) {
      assert.ok(fs.existsSync(candidateArchive), `Candidate archive not found: ${candidateArchive}`)
      candidateArchiveHash = sha256File(candidateArchive)
      const candDir = path.join(tmpDir, 'candidate')
      fs.mkdirSync(candDir)
      execFileSync('tar', ['-xzf', candidateArchive, '-C', candDir])
      const candSite = path.join(candDir, 'site')
      const candFiles = listFilesRecursive(candSite)
      assert.deepEqual(candFiles, patchedFiles, 'Candidate archive file list differs from freshly patched site')
      for (const rel of patchedFiles) {
        assert.equal(
          sha256File(path.join(candSite, rel)),
          sha256File(path.join(patchedSite, rel)),
          `Candidate archive file mismatch for site/${rel}`
        )
      }
    }

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          baselineArchiveSha256: baselineHash,
          candidateArchiveSha256: candidateArchiveHash,
          totalFiles: EXPECTED_FILE_COUNT,
          changedCount: changed.length,
          unchangedCount: unchanged.length,
          planningKitHtmlSha256: planningKitHash,
          changedFiles: changed,
          sitemapUrlsVerified: 14,
          ga4ChecksPassed: TARGET_PAGES.map((p) => p.pagePath),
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
