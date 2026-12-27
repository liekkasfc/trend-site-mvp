import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs, parseEnv } from 'node:util'

const { values } = parseArgs({ options: { json: { type: 'string' }, 'token-file': { type: 'string' } } })
const path = new URL('../.env', import.meta.url)
const env = existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}
let ops = process.env.OPS_API_TOKEN?.trim() || env.OPS_API_TOKEN?.trim()
if (!ops && values['token-file']) {
  try { ops = readFileSync(values['token-file'], 'utf8').trim() } catch { ops = '' }
}
const account = env.CLOUDFLARE_ACCOUNT_ID
const cf = env.CLOUDFLARE_API_TOKEN
const api = 'https://api.automiora.com/v1'
const live = api + '/creem-live'
const cloud = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(account || 'missing')
const product = 'prod_1TLXNR4MKC6Xr3lRSoRHsi'
const checks = {}
const bearer = token => ({ Authorization: 'Bearer ' + token })

async function check(name, url, options, inspect, missing) {
  const evidence = checks[name] = { result: 'fail', method: options.method || 'GET', url }
  if (missing) {
    evidence.reason = missing
    return
  }
  try {
    const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(20000) })
    evidence.status = response.status
    const body = await response.text()
    if (inspect(name === 'success' ? body : JSON.parse(body), evidence)) evidence.result = 'pass'
  } catch (error) {
    evidence.reason = error.name
  }
}

await check('checkout', live + '/checkouts', { method: 'POST' }, ({ ok, mode, checkoutId, checkoutUrl }, e) => {
  Object.assign(e, { ok, mode, checkoutId, checkoutUrl })
  const url = new URL(checkoutUrl)
  const parts = url.pathname.split('/')
  return e.status === 200 && ok === true && mode === 'prod' && /^ch_[\w-]+$/.test(checkoutId) &&
    url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    (url.hostname === 'creem.io' || url.hostname.endsWith('.creem.io')) &&
    parts.includes(product) && parts.includes(checkoutId)
})
const id = checks.checkout.result === 'pass' ? checks.checkout.checkoutId : ''
await check('success', live + '/success?checkout_id=' + encodeURIComponent(id), {}, (body, e) => {
  const message = 'Payment is not complete yet.'
  e.message = body.includes(message) ? message : null
  return e.status === 202 && e.message
}, !id && 'No validated checkout')
const webhook = live + '/webhook'
await check('unsignedWebhook', webhook, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
}, ({ ok, error }, e) => {
  Object.assign(e, { ok, error })
  return e.status === 401 && ok === false && error === 'Unauthorized.'
})
checks.registration = { result: 'UNKNOWN', url: webhook, reason: 'Owner must confirm callback registration in the Creem dashboard.' }

const summary = api + '/ops/creem-live/summary'
await check('anonymous', summary, {}, ({ ok, error }, e) => {
  Object.assign(e, { ok, error })
  return e.status === 401
})
await check('ops', summary, { headers: bearer(ops) }, ({ ok, mode, totals }, e) => {
  Object.assign(e, { ok, mode, totals })
  return e.status === 200 && ok === true && mode === 'prod' && Array.isArray(totals)
}, !ops && 'Missing OPS_API_TOKEN')

const missingCloud = (!cf || !account) && 'Missing Cloudflare credentials'
function ledger(name, database, prefix, detail, validate) {
  const sql = `select
    (select count(*) from ${prefix}_orders) as orders,
    (select count(*) from ${prefix}_refunds) as refunds,
    (select count(*) from ${prefix}_events) as events,
    (${detail}) as details`
  return check(name, cloud + '/d1/database/' + database + '/query', {
    method: 'POST', headers: { ...bearer(cf), 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql }),
  }, (data, e) => {
    e.tables = prefix + '_{orders,refunds,events}'
    if (e.status !== 200 || !data.success || !data.result[0].success) return false
    const { details, ...counts } = data.result[0].results[0]
    e.counts = counts
    e.rows = JSON.parse(details)
    return validate(e)
  }, missingCloud)
}

await ledger('production', 'd366e0fc-6274-4b69-91a6-4ff4845e08b0', 'creem_live', `
  select json_group_array(json_object('currency',currency,'orders',orders,'paid_minor',paid_minor,
    'refunded_minor',refunded_minor,'deliveries',deliveries,'net_minor',paid_minor-refunded_minor))
  from (select currency,count(*) orders,sum(paid_minor) paid_minor,sum(refunded_minor) refunded_minor,
    sum(delivery_count) deliveries from creem_live_orders group by currency)`,
  e => e.rows.reduce((n, row) => n + row.orders, 0) === e.counts.orders)

await ledger('sandbox', 'd60c786b-8f01-4d48-a98a-ddf2ab2a1c21', 'creem_test', `
  select json_group_array(json_object('currency',currency,'paid_minor',paid_minor,
    'refunded_minor',refunded_minor,'status',status,'delivery_count',delivery_count,'email_status',email_status,
    'callbacks',(select count(*) from creem_test_events where object_id=o.checkout_id and event_type='checkout.completed'),
    'refund_sum',(select sum(amount_minor) from creem_test_refunds where checkout_id=o.checkout_id and currency=o.currency)))
  from creem_test_orders o`, e => {
  const both = test => e.rows.length === 2 && e.rows.every(test)
  e.idempotencyConsistent = both(row => row.callbacks === 2)
  e.fullRefunds = both(row => row.currency === 'USD' && row.status === 'refunded' &&
    row.paid_minor === 100 && row.refunded_minor === 100 && row.refund_sum === 100)
  e.deliveryConsistent = both(row => row.delivery_count === 1 && row.email_status === 'not_configured')
  return e.counts.orders === 2 && e.counts.events === 6 && e.counts.refunds === 2 &&
    e.idempotencyConsistent && e.fullRefunds && e.deliveryConsistent
})

const key = 'products/Automiora-SaaS-Demo-Planning-Kit-v1.zip'
await check('asset', cloud + '/r2/buckets/automiora-site-assets-prod/objects?prefix=' + encodeURIComponent(key),
  { headers: bearer(cf) }, (data, e) => {
    if (e.status !== 200 || !data.success) return false
    const object = data.result.find(row => row.key === key)
    if (!object) return false
    e.object = { key, size: object.size, last_modified: object.last_modified }
    return object.size > 0
  }, missingCloud)

const automatedPassed = !Object.values(checks).some(check => check.result === 'fail')
let report = JSON.stringify({ timestamp: new Date(), automatedPassed, checks }, null, 2) + '\n'
for (const secret of [ops, cf]) if (secret) report = report.replaceAll(secret, '[REDACTED]')
process.stdout.write(report)
if (!automatedPassed) process.exitCode = 1
if (values.json) {
  try { writeFileSync(values.json, report, { flag: 'wx', mode: 0o600 }) }
  catch { console.error('Cannot create report. Use a new writable file path.'); process.exitCode = 1 }
}
