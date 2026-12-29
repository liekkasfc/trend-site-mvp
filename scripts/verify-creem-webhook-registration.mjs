import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync } from 'node:fs'
import { parseArgs, parseEnv } from 'node:util'
import { creemClient, DEFAULT_LIVE_STORE, statusHint } from '../workers/automiora-api/src/creem-reconcile.ts'

const target = 'https://api.automiora.com/v1/creem-live/webhook'
const events = ['checkout.completed', 'refund.created']
const result = { ok: false, target, exists: null, enabled: null, checkout: null, refund: null, secretMatches: null, errors: [] }
const { errors } = result

function readKey(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid()) return ''
    return readFileSync(fd, 'utf8').trim()
  } finally { closeSync(fd) }
}

function describe(matches) {
  result.exists = matches.length > 0
  if (!matches.length) return
  if (matches.length !== 1) return errors.push('Multiple endpoints at target. Review in Creem.')
  const [hook] = matches
  result.enabled = hook.status === 'enabled'
  if (Array.isArray(hook.events)) {
    result.checkout = hook.events.includes(events[0])
    result.refund = hook.events.includes(events[1])
  }
  if (typeof hook.secretMatches === 'boolean') result.secretMatches = hook.secretMatches
}

async function worker(token) {
  result.secretSource = 'Worker'
  if (!token) return errors.push('Provide OPS_API_TOKEN or --token-file')
  const response = await fetch('https://api.automiora.com/v1/ops/creem-live/reconcile', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) return errors.push('Worker HTTP ' + response.status)
  const { mode, webhook, errors: issues } = await response.json()
  if (mode !== 'prod' || webhook?.targetUrl !== target || !Array.isArray(issues)) return errors.push('Invalid Worker report')
  for (const issue of issues) {
    const match = /^(webhooks|webhook secret) HTTP (\d{3})(?:：(.*))?$/.exec(issue)
    if (match) errors.push(match[1] + ' HTTP ' + match[2] + (match[3] ? '：' + statusHint(match[3]) : ''))
  }
  if (typeof webhook.registered !== 'boolean' || !Array.isArray(webhook.endpoints) ||
      issues.some(e => /Invalid webhook URL|店铺|^product |^webhooks /.test(e))) {
    return errors.push('Cannot confirm registration. Check webhooks:read and store identity.')
  }
  const matches = webhook.endpoints.filter(e => e.url === target)
  describe(matches)
  if (matches.some(e => e.exact !== true || e.eligible !== true)) errors.push('Check target configuration in Creem')
  if (!webhook.registered || webhook.secretMatches !== true) errors.push('Worker could not verify active registration and secret')
}

async function direct(key, secret, apply, confirmed) {
  result.secretSource = 'local'
  if (!key) return errors.push('Expected an owned 0600 Creem key file')
  const client = creemClient('prod', key, errors, AbortSignal.timeout(60000))
  const rows = await client.list('webhooks')
  if (!rows) return errors.push('Check webhooks:read and complete pagination')
  const ids = new Set()
  const matches = []
  for (const hook of rows) {
    if (hook.mode !== 'prod' || hook.store_id !== DEFAULT_LIVE_STORE || typeof hook.id !== 'string' ||
        !/^[\w-]{1,128}$/.test(hook.id) || ids.has(hook.id) || typeof hook.url !== 'string') {
      return errors.push('Cannot verify webhook list or production store')
    }
    ids.add(hook.id)
    const url = new URL(hook.url)
    if (url.protocol !== 'https:' && hook.delivery_mode === 'http') return errors.push('Invalid production webhook URL')
    if (url.origin + url.pathname === target) {
      if (url.href !== target || hook.delivery_mode !== 'http') return errors.push('Review ambiguous target in Creem')
      matches.push({ ...hook, secretMatches: null })
    }
  }
  if (!rows.length) {
    // An empty list carries no store identity. Never create on an unrelated store.
    const id = 'prod_1TLXNR4MKC6Xr3lRSoRHsi'
    const product = await client.get('products?product_id=' + id, 'product')
    if (product?.id !== id || product.mode !== 'prod' || product.store_id !== DEFAULT_LIVE_STORE) {
      return errors.push('Need products:read to confirm production store for empty list')
    }
  }
  if (!secret?.trim()) errors.push('Provide CREEM_LIVE_WEBHOOK_SECRET')
  if (matches.length === 1 && secret) {
    const remote = await client.get('webhooks/' + matches[0].id + '/secret', 'webhook secret')
    if (typeof remote?.secret === 'string' && remote.secret) matches[0].secretMatches = remote.secret === secret
    else errors.push('Cannot read signing secret')
  }
  describe(matches)
  if (matches.length && apply) errors.push('Endpoint already exists. Omit --apply.')
  if (matches.length || !apply || errors.length) return
  // No documented scope introspection. Require owner confirmation and server authorization.
  if (!confirmed) return errors.push('Confirm webhooks:write in Creem before --confirm-webhooks-write')
  result.created = null
  const response = await fetch('https://api.creem.io/v1/webhooks', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: target, delivery_mode: 'http', name: 'Automiora live', events }),
  })
  result.exists = null
  if (!response.ok) {
    const hint = statusHint(await response.text().catch(() => ''))
    return errors.push('Create HTTP ' + response.status + (hint ? '：' + hint : '') + '. Check webhooks:write and rerun dry-run.')
  }
  result.created = true
  const hook = await response.json()
  if (hook.url !== target || hook.store_id !== DEFAULT_LIVE_STORE || hook.mode !== 'prod' ||
      hook.delivery_mode !== 'http') return errors.push('Check created endpoint in Creem')
  describe([{ ...hook, secretMatches: hook.secret === secret }])
}

async function run() {
  const string = { type: 'string' }
  const { values } = parseArgs({ options: {
    'creem-key-file': string, 'token-file': string, apply: { type: 'boolean' }, 'confirm-webhooks-write': { type: 'boolean' },
  } })
  const path = new URL('../.env', import.meta.url)
  const env = { ...(existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}), ...process.env }
  const tokenFile = values['token-file']
  if ('creem-key-file' in values) {
    if ('token-file' in values) return errors.push('Choose one credential source')
    return direct(readKey(values['creem-key-file']), env.CREEM_LIVE_WEBHOOK_SECRET, values.apply, values['confirm-webhooks-write'])
  }
  if (values.apply) return errors.push('--apply requires --creem-key-file and webhooks:write')
  await worker(tokenFile ? readFileSync(tokenFile, 'utf8').trim() : env.OPS_API_TOKEN?.trim())
}

await run().catch(() => {
  if ('created' in result) result.exists = null
  errors.push('Check arguments, files and network. Rerun dry-run before any write.')
})
if (result.exists === false) errors.push('Missing endpoint. Owner needs --creem-key-file, webhooks:write, --apply and --confirm-webhooks-write')
if (result.exists && !(result.enabled && result.checkout && result.refund && result.secretMatches)) {
  errors.push('Review enabled status, explicit events and signing secret with owner. Do not recreate.')
}
result.ok = !errors.length && result.exists === true
console.log(JSON.stringify(result, null, 2))
if (!result.ok) process.exitCode = 1
