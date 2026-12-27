import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { preparePages } from '../scripts/prepare-pages.mjs'

test('Pages artifact contains public routes while internal reports remain local', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'automiora-pages-'))
  const sourceDir = path.join(root, 'public')
  const outputDir = path.join(root, 'dist-pages')
  try {
    await mkdir(path.join(sourceDir, 'generated-sites', 'example'), { recursive: true })
    await mkdir(path.join(sourceDir, 'generated'), { recursive: true })
    await mkdir(path.join(sourceDir, 'ops'), { recursive: true })
    await mkdir(path.join(sourceDir, 'media'), { recursive: true })
    await mkdir(path.join(sourceDir, 'downloads'), { recursive: true })
    await writeFile(path.join(sourceDir, 'index.html'), '<h1>Public homepage</h1>')
    await writeFile(path.join(sourceDir, 'robots.txt'), 'User-agent: *\nAllow: /\n')
    await writeFile(path.join(sourceDir, 'sitemap.xml'), '<urlset><url><loc>https://automiora.com/generated-sites/example/index.html</loc></url></urlset>')
    await writeFile(path.join(sourceDir, 'generated-sites', 'example', 'index.html'), '<h1>Public page</h1><img src="/media/cover.svg"><a href="/downloads/kit.md">Kit</a>')
    await writeFile(path.join(sourceDir, 'media', 'cover.svg'), '<svg/>')
    await writeFile(path.join(sourceDir, 'downloads', 'kit.md'), '# Kit')
    await writeFile(path.join(sourceDir, 'generated', 'pipeline-report.json'), '{"internal":true}')
    await writeFile(path.join(sourceDir, 'generated', 'public-feed.json'), '{"public":true}')
    await writeFile(path.join(sourceDir, 'ops', 'index.html'), '<h1>Internal console</h1>')

    const result = await preparePages({ sourceDir, outputDir })
    assert.equal(result.routeCount, 1)
    assert.match(await readFile(path.join(outputDir, 'generated-sites', 'example', 'index.html'), 'utf8'), /Public page/)
    assert.deepEqual(await readdir(outputDir), ['downloads', 'generated-sites', 'index.html', 'media', 'robots.txt', 'sitemap.xml'])
    assert.equal(result.dependencyCount, 2)
    assert.match(await readFile(path.join(sourceDir, 'generated', 'pipeline-report.json'), 'utf8'), /internal/)

    await writeFile(path.join(sourceDir, 'sitemap.xml'), '<urlset><url><loc>https://automiora.com/missing/</loc></url></urlset>')
    await assert.rejects(preparePages({ sourceDir, outputDir }), /Missing public sitemap route/)
    await assert.rejects(readFile(path.join(outputDir, 'index.html')), { code: 'ENOENT' })

    await writeFile(path.join(sourceDir, 'sitemap.xml'), '<urlset><url><loc>https://automiora.com/generated-sites/example/index.html</loc></url></urlset>')
    await rm(path.join(sourceDir, 'media', 'cover.svg'))
    await assert.rejects(preparePages({ sourceDir, outputDir }), /Missing static dependencies/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('internal control surface cannot become the Pages homepage', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'automiora-pages-control-'))
  const sourceDir = path.join(root, 'public')
  const outputDir = path.join(root, 'dist-pages')
  try {
    await mkdir(sourceDir)
    await writeFile(path.join(sourceDir, 'index.html'), '<div id="root"></div><script src="/src/main.tsx"></script>')
    await writeFile(path.join(sourceDir, 'robots.txt'), 'User-agent: *')
    await writeFile(path.join(sourceDir, 'sitemap.xml'), '<urlset><url><loc>https://automiora.com/</loc></url></urlset>')
    await assert.rejects(preparePages({ sourceDir, outputDir }), /internal Vite control surface/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
