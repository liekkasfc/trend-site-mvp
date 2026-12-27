import { cp, mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function requireFile(filePath) {
  const info = await stat(filePath)
  if (!info.isFile()) throw new Error(`Expected a file: ${filePath}`)
}

async function listFiles(directory, relative = '') {
  const entries = await readdir(path.join(directory, relative), { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.join(relative, entry.name)
    if (entry.isDirectory()) files.push(...await listFiles(directory, child))
    else if (entry.isFile()) files.push(child)
  }
  return files
}

async function checkStaticDependencies(directory) {
  let checked = 0
  const missing = []
  for (const relative of await listFiles(directory)) {
    if (!/\.(?:html|css)$/.test(relative)) continue
    const content = await readFile(path.join(directory, relative), 'utf8')
    const values = [
      ...content.matchAll(/(?:href|src)=["']([^"']+)["']/g),
      ...content.matchAll(/url\(["']?([^"')]+)["']?\)/g),
      ...content.matchAll(/"fallbackHref":"([^"]+)"/g),
    ].map((match) => match[1])
    for (const value of values) {
      if (value.startsWith('downloads/') && content.includes(`"fallbackHref":"/${value}"`)) continue
      const url = new URL(value, `https://automiora.com/${relative.split(path.sep).join('/')}`)
      if (url.hostname !== 'automiora.com' || !/\.(?:svg|png|jpe?g|webp|gif|ico|pdf|md|css|js|woff2?)$/i.test(url.pathname)) continue
      const target = path.join(directory, decodeURIComponent(url.pathname).replace(/^\/+/, ''))
      try {
        await requireFile(target)
      } catch {
        missing.push(`${relative} -> ${url.pathname}`)
      }
      checked += 1
    }
  }
  if (missing.length > 0) throw new Error(`Missing static dependencies:\n${[...new Set(missing)].join('\n')}`)
  return checked
}

async function checkPublicRoutes(directory) {
  for (const filename of ['index.html', 'robots.txt', 'sitemap.xml']) {
    await requireFile(path.join(directory, filename))
  }

  const homepage = await readFile(path.join(directory, 'index.html'), 'utf8')
  if (homepage.includes('/src/main.tsx') || /\bid\s*=\s*["']root["']/.test(homepage) || /\/assets\/index-[^"']+\.js/.test(homepage)) {
    throw new Error('Pages homepage is the internal Vite control surface.')
  }

  const sitemap = await readFile(path.join(directory, 'sitemap.xml'), 'utf8')
  const locations = [...sitemap.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map((match) => match[1].trim())
  if (locations.length === 0) throw new Error('Sitemap has no public routes.')

  for (const location of locations) {
    const url = new URL(location)
    if (url.hostname !== 'automiora.com') throw new Error(`Unexpected sitemap host: ${url.hostname}`)
    const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    if (relativePath.split('/').includes('..')) throw new Error(`Invalid sitemap path: ${url.pathname}`)
    const target = path.join(directory, relativePath)
    try {
      const info = await stat(target)
      await requireFile(info.isDirectory() ? path.join(target, 'index.html') : target)
    } catch {
      throw new Error(`Missing public sitemap route: ${url.pathname}`)
    }
  }

  return locations.length
}

export async function preparePages({ sourceDir = path.join(repositoryRoot, 'public'), outputDir = path.join(repositoryRoot, 'dist-pages') } = {}) {
  const temporaryDir = `${outputDir}.tmp`
  const sitemap = await readFile(path.join(sourceDir, 'sitemap.xml'), 'utf8')
  const routeDirectories = [...sitemap.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)]
    .map((match) => new URL(match[1].trim()).pathname.split('/').filter(Boolean)[0])
    .filter(Boolean)
  let manifestDirectories = []
  try {
    const manifest = JSON.parse(await readFile(path.join(path.dirname(sourceDir), 'config', 'route-manifest.json'), 'utf8'))
    manifestDirectories = (manifest.productionRoutes ?? [])
      .map((route) => route.path?.split('/').filter(Boolean)[0])
      .filter(Boolean)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const allowedDirectories = new Set(['generated-sites', 'downloads', 'media', ...routeDirectories, ...manifestDirectories])
  const allowedRootFiles = new Set(['index.html', 'favicon.svg', 'icons.svg', 'robots.txt', 'sitemap.xml', 'llms.txt', '404.html', '_headers', '_redirects'])
  await rm(outputDir, { recursive: true, force: true })
  await rm(temporaryDir, { recursive: true, force: true })
  await mkdir(path.dirname(outputDir), { recursive: true })

  try {
    await cp(sourceDir, temporaryDir, {
      recursive: true,
      filter: (source) => {
        const relative = path.relative(sourceDir, source)
        if (!relative) return true
        const segments = relative.split(path.sep)
        if (segments.some((segment) => segment.startsWith('.'))) return false
        if (['ops', 'generated', 'graphify-out'].includes(segments[0])) return false
        if (segments.length === 1 && (allowedRootFiles.has(relative) || /^[0-9a-f-]{36}\.txt$/i.test(relative))) return true
        if (!allowedDirectories.has(segments[0])) throw new Error(`Unlisted public path: ${relative}`)
        return true
      },
    })
    const routeCount = await checkPublicRoutes(temporaryDir)
    const dependencyCount = await checkStaticDependencies(temporaryDir)
    await rename(temporaryDir, outputDir)
    return { outputDir, routeCount, dependencyCount, fileCount: (await listFiles(outputDir)).length }
  } catch (error) {
    await rm(temporaryDir, { recursive: true, force: true })
    throw error
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  preparePages()
    .then(({ outputDir, routeCount, dependencyCount, fileCount }) => console.log(`Pages artifact ready: ${outputDir} (${fileCount} files, ${routeCount} sitemap routes, ${dependencyCount} static references)`))
    .catch((error) => { console.error(error.message); process.exitCode = 1 })
}
