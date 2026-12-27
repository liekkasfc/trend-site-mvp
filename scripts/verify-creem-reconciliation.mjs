import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs, parseEnv } from 'node:util'
import { creemLiveReconcile, creemTestReconcile } from '../workers/automiora-api/src/creem-reconcile.ts'

const sensitive = []
let mode = 'prod'
let output
const fail = reason => ({ ok: false, mode, checkedAt: new Date().toISOString(), errors: [reason] })
// Every difference the Worker reports is part of the contract; a missing one cannot be treated as clean.
const REQUIRED_MISMATCH = ['webhookMissing', 'secretMismatch', 'paidMissingLocally', 'refundedMissingLocally',
  'localMissingInCreem', 'missingEvents', 'orphanEvents', 'paymentDifferences', 'refundDifferences',
  'amountMismatches', 'chargebacks', 'duplicatePayments']

function readKey(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid()) return ''
    return readFileSync(fd, 'utf8').trim()
  } finally { closeSync(fd) }
}

function database(env) {
  const account = encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)
  const db = mode === 'prod' ? 'd366e0fc-6274-4b69-91a6-4ff4845e08b0' : 'd60c786b-8f01-4d48-a98a-ddf2ab2a1c21'
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/d1/database/' + db + '/query'
  return {
    prepare(sql) {
      if (!/^select /i.test(sql) || sql.includes(';')) throw new Error('Only SELECT allowed')
      return {
        async all() {
          const response = await fetch(url, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
            headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ sql }),
          })
          const body = await response.json()
          if (!response.ok || !body.success || !body.result[0].success) throw new Error('D1 unavailable')
          return body.result[0]
        },
      }
    },
  }
}

async function run() {
  const string = { type: 'string' }
  const { values } = parseArgs({ options: { mode: string, json: string, 'token-file': string, 'creem-key-file': string } })
  if (!['prod', 'test'].includes(values.mode ?? mode)) return fail('Expected --mode prod or test')
  mode = values.mode ?? mode
  output = values.json
  const path = new URL('../.env', import.meta.url)
  const env = { ...(existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}), ...process.env }
  const live = mode === 'prod'
  if ('creem-key-file' in values) {
    let key
    try { key = readKey(values['creem-key-file']) } catch { key = '' }
    if (!key) return fail('Expected an owned 0600 Creem key file')
    if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) return fail('Missing Cloudflare credentials')
    const prefix = live ? 'CREEM_LIVE_' : 'CREEM_TEST_'
    const secret = env[prefix + 'WEBHOOK_SECRET']
    sensitive.push(key, secret, env.CLOUDFLARE_API_TOKEN)
    const reconcile = live ? creemLiveReconcile : creemTestReconcile
    const response = await reconcile({
      DB: database(env), [prefix + 'API_KEY']: key, [prefix + 'WEBHOOK_SECRET']: secret,
      [prefix + 'PRODUCT_ID']: env[prefix + 'PRODUCT_ID'] ?? (live ? 'prod_1TLXNR4MKC6Xr3lRSoRHsi' : undefined),
      [prefix + 'STORE_ID']: env[prefix + 'STORE_ID'],
    })
    return response.json()
  }
  const token = values['token-file'] ? readFileSync(values['token-file'], 'utf8').trim() : env.OPS_API_TOKEN?.trim()
  if (!token) return fail('Missing OPS_API_TOKEN')
  sensitive.push(token)
  const base = live ? 'https://api.automiora.com/v1/ops/creem-live' : 'https://creem-test-api.automiora.com/v1/ops/creem-test'
  const response = await fetch(base + '/reconcile', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) return fail('Worker HTTP ' + response.status)
  const report = await response.json()
  if (report.mode !== mode || !Array.isArray(report.errors) || typeof report.ok !== 'boolean') return fail('Invalid Worker report')
  return report
}

const result = await run().catch(() => fail('Check arguments, local files and network access'))
let report = JSON.stringify(result, null, 2) + '\n'
for (const secret of sensitive) if (secret) report = report.replaceAll(secret, '[REDACTED]')
process.stdout.write(report)
const mismatch = result.mismatch
const differs = !mismatch || typeof mismatch !== 'object' || Array.isArray(mismatch) ||
  Object.values(mismatch).some(value => Array.isArray(value) ? value.length > 0 : value !== false)
// The report shape is part of the contract: a missing difference field means the Worker could not be judged.
const complete = !!mismatch && typeof mismatch === 'object' && !Array.isArray(mismatch) &&
  REQUIRED_MISMATCH.every(key => key in mismatch)
const creem = result.creem
const creemComplete = creem === null || creem === undefined ||
  (typeof creem === 'object' && Array.isArray(creem.paid) && Array.isArray(creem.refunded) &&
    Array.isArray(creem.chargedBack) && creem.paidCount === creem.paid.length &&
    creem.refundedCount === creem.refunded.length && creem.chargedBackCount === creem.chargedBack.length)
if (!complete) console.error('Worker report is missing required difference fields.')
if (!creemComplete) console.error('Worker report has inconsistent Creem counters.')
if (result.ok !== true || !Array.isArray(result.errors) || result.errors.length ||
    result.webhook?.registered !== true || result.webhook?.secretMatches !== true ||
    differs || !complete || !creemComplete) process.exitCode = 1
if (output) {
  try { writeFileSync(output, report, { flag: 'wx', mode: 0o600 }) }
  catch { console.error('Cannot create report. Use a new writable file path.'); process.exitCode = 1 }
}
