import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { creemLiveReconcile } from '../workers/automiora-api/src/creem-reconcile.ts'
import worker from '../workers/automiora-api/src/index.ts'

const url = 'https://API.automiora.com/v1/creem-live/webhook'
const hook = {
  id: 'wh_one', mode: 'prod', object: 'webhook', store_id: 'store_mock', name: 'Production billing events',
  url, delivery_mode: 'http', status: 'enabled', events: ['checkout.completed'],
}
const paid = { order: 'ord_one', checkout_id: 'ch_one', currency: 'USD', amount: 990, status: 'paid', created_at: 1700000000 }
const order = { checkout_id: 'ch_one', order_id: 'ord_one', currency: 'USD', paid_minor: 990, refunded_minor: 0, delivery_count: 1 }
const events = [{ object_id: 'ch_one' }]

async function check(t, { sandbox = false, hooks = [hook], payments = [], orders = [], refunds = [], callbacks = [],
  mismatch = false, failure = false, noSecret = false, pagination = p => p, calls = [] } = {}) {
  const secret = randomUUID()
  const key = randomUUID()
  const token = randomUUID()
  const prefix = sandbox ? 'CREEM_TEST_' : 'CREEM_LIVE_'
  const env = {
    OPS_API_TOKEN: token, [prefix + 'API_KEY']: key,
    [prefix + 'WEBHOOK_SECRET']: noSecret ? undefined : mismatch ? randomUUID() : secret,
    DB: { prepare(sql) {
      calls.push(sql)
      return { all: async () => ({ results: sql.includes('_orders') ? orders : sql.includes('_refunds') ? refunds : callbacks }) }
    } },
  }
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const u = new URL(input)
    calls.push(u.pathname)
    assert.equal(u.origin, sandbox ? 'https://test-api.creem.io' : 'https://api.creem.io')
    assert.equal(options.headers['x-api-key'], key)
    assert.equal(options.method ?? 'GET', 'GET')
    if (u.pathname === '/v1/webhooks/wh_one/secret') return Response.json({ secret })
    if (failure) return new Response(secret, { status: 403 })
    const page = Number(u.searchParams.get('page_number'))
    const items = u.pathname === '/v1/webhooks' ? hooks : payments
    return Response.json({ items: items.slice(page - 1, page), pagination: pagination({ current_page: page, total_pages: items.length, total_records: items.length, next_page: page < items.length ? page + 1 : null, prev_page: page > 1 ? page - 1 : null }) })
  })
  const path = 'https://api.automiora.com/v1/ops/creem-' + (sandbox ? 'test' : 'live') + '/reconcile'
  assert.equal((await worker.fetch(new Request(path), env)).status, 401)
  const headers = { authorization: 'Bearer ' + token }
  assert.equal((await worker.fetch(new Request(path, { headers: { authorization: 'Bearer wrong' } }), env)).status, 401)
  assert.equal((await worker.fetch(new Request(path, { headers }), {})).status, 503)
  for (const method of ['HEAD', 'POST']) assert.equal((await worker.fetch(new Request(path, { method, headers }), env)).status, 404)
  assert.equal((await worker.fetch(new Request(path + '/', { headers }), env)).status, 404)
  assert.deepEqual(calls, [])
  const response = await worker.fetch(new Request(path, { headers: { authorization: 'Bearer ' + token } }), env)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  const text = await response.text()
  for (const value of [key, secret, token, env[prefix + 'WEBHOOK_SECRET'], '@']) if (value) assert.ok(!text.includes(value))
  const sql = calls.filter(s => !s.startsWith('/'))
  assert.equal(sql.length, 3)
  for (const query of sql) assert.ok(query.startsWith('select ') && query.includes(prefix.toLowerCase()) && !query.includes('email'))
  return JSON.parse(text)
}

test('empty store with active webhook is healthy', async t => {
  const r = await check(t)
  assert.equal(r.ok, true)
  assert.equal(r.creem.paidCount, 0)
  assert.match(r.webhook.secretFingerprint, /^[a-f0-9]{8}$/)
})

test('missing registration fails', async t => {
  const r = await check(t, { hooks: [] })
  assert.equal(r.ok, false)
  assert.equal(r.mismatch.webhookMissing, true)
})

test('disabled or refund-only endpoints cannot confirm checkout delivery', async t => {
  const r = await check(t, { hooks: [{ ...hook, status: 'disabled' }, { ...hook, events: ['refund.created'] }] })
  assert.equal(r.ok, false)
  assert.equal(r.webhook.registered, false)
})

test('secret mismatch fails without disclosure', async t => {
  const r = await check(t, { mismatch: true })
  assert.equal(r.ok, false)
  assert.equal(r.mismatch.secretMismatch, true)
})

test('unknown local secret cannot pass', async t => {
  const r = await check(t, { noSecret: true })
  assert.equal(r.ok, false)
  assert.equal(r.webhook.secretMatches, null)
})

test('second page paid order absent locally is reported without customer data', async t => {
  const r = await check(t, { hooks: [{ ...hook, url: 'https://example.invalid' }, hook],
    payments: [{ status: 'pending' }, { ...paid, customer: 'x@example.invalid' }] })
  assert.equal(r.ok, false)
  assert.equal(r.webhook.registered, true)
  assert.equal(r.mismatch.paidMissingLocally[0].paidMinor, 990)
})

test('sandbox resolves order-only transactions and aggregates partial refunds', async t => {
  const r = await check(t, { sandbox: true, hooks: [{ ...hook, mode: 'test', url: 'https://creem-test-api.automiora.com/v1/creem-test/webhook' }],
    payments: [{ ...paid, checkout_id: undefined, status: 'partialRefund', amount_paid: 1089, refunded_amount: 100 }],
    orders: [{ ...order, paid_minor: 1089, refunded_minor: 100 }], callbacks: events,
    refunds: [40, 60].map(amount_minor => ({ checkout_id: 'ch_one', currency: 'USD', amount_minor })) })
  assert.equal(r.ok, true)
  assert.equal(r.creem.refunded[0].checkoutId, 'ch_one')
  assert.equal(r.d1.deliveries, 1)
})

test('missing fields retain evidence and never become zero', async t => {
  const r = await check(t, { payments: [{ payment_status: 'paid', total: 1.5, order_id: 'ord_unknown' }] })
  assert.equal(r.ok, false)
  assert.equal(r.creem.paid[0].paidMinor, null)
  assert.equal(r.creem.paid[0].checkoutId, null)
  assert.ok(r.errors.length)
})

test('local-only order and missing event fail', async t => {
  const r = await check(t, { orders: [order] })
  assert.deepEqual(r.mismatch.localMissingInCreem, ['ch_one'])
  assert.deepEqual(r.mismatch.missingEvents, ['ch_one'])
  assert.equal(r.ok, false)
})

test('API failure does not imply zero payments', async t => {
  const r = await check(t, { failure: true })
  assert.equal(r.ok, false)
  assert.equal(r.creem, null)
  assert.equal(r.webhook.registered, null)
})

for (const [name, fields] of [
  ['other base', { url: 'https://creem-test-api.automiora.com/v1/creem-live/webhook' }],
  ['other path', { url: url.replace('live', 'test') }],
  ['trailing slash', { url: url + '/' }],
  ['wrong scheme', { url: url.replace('https:', 'http:') }],
  ['wrong port', { url: url.replace('.com/', '.com:8443/') }],
  ['host prefix', { url: 'https://evil-automiora.com/v1/creem-live/webhook' }],
  ['host suffix', { url: 'https://automiora.com.evil.test/v1/creem-live/webhook' }],
  ['CLI delivery', { delivery_mode: 'cli' }],
  ['missing delivery mode', { delivery_mode: undefined, method: 'POST' }],
]) {
  test('reject ' + name + ' without secret read', async t => {
    const calls = []
    const r = await check(t, { hooks: [{ ...hook, ...fields }], calls })
    assert.equal(calls.filter(c => c.endsWith('/secret')).length, 0)
    assert.equal(r.webhook.endpoints[0].exact, false)
    assert.equal(r.webhook.registered, false)
    assert.equal(r.mismatch.webhookMissing, true)
    assert.equal(r.ok, false)
  })
}

test('HTTP delivery without method checks only matching secret', async t => {
  const calls = []
  const r = await check(t, { calls, hooks: [{ ...hook, url: url + '/' }, hook] })
  assert.equal(calls.filter(c => c.endsWith('/secret')).length, 1)
  assert.equal(r.webhook.endpoints[1].exact, true)
  assert.equal(r.webhook.secretMatches, true)
  assert.equal(r.ok, true)
})

for (const [name, fields, status] of [
  ['missing status', { status: undefined }, 'unknown'],
  ['nonstandard status', { status: 'active' }, 'unknown'],
  ['disabled', { status: 'disabled' }, 'disabled'],
  ['refund only', { events: ['refund.created'] }, 'enabled'],
  ['no explicit checkout event', { events: [] }, 'enabled'],
]) {
  test(name + ' cannot establish registration or read secrets', async t => {
    const calls = []
    const r = await check(t, { hooks: [{ ...hook, ...fields }], calls })
    assert.equal(r.webhook.endpoints[0].status, status)
    assert.equal(r.webhook.registered, false)
    assert.equal(r.mismatch.webhookMissing, true)
    assert.equal(r.ok, false)
    assert.equal(calls.filter(c => c.endsWith('/secret')).length, 0)
  })
}

test('ignore list secret and use only dedicated secret response', async t => {
  const calls = []
  const decoy = randomUUID()
  const r = await check(t, { hooks: [{ ...hook, secret: decoy }], calls })
  assert.ok(!JSON.stringify(r).includes(decoy))
  assert.equal(calls.filter(c => c.endsWith('/secret')).length, 1)
  assert.equal(r.webhook.secretMatches, true)
  assert.equal(r.ok, true)
})

test('unexpected method warns without overriding HTTP delivery', async t => {
  const r = await check(t, { hooks: [{ ...hook, method: 'GET' }] })
  assert.equal(r.webhook.registered, true)
  assert.equal(r.webhook.secretMatches, true)
  assert.ok(r.webhook.warnings.length)
})

for (const [name, pagination] of [
  ['missing metadata', () => undefined],
  ['missing total_pages', p => ({ ...p, total_pages: undefined })],
  ['conflicting prev_page', p => ({ ...p, prev_page: 3 })],
  ['wrong current page', p => ({ ...p, current_page: 2 })],
  ['conflicting next page', p => ({ ...p, next_page: 2 })],
  ['changing totals', p => p.current_page === 2 ? { ...p, total_records: 3 } : p],
  ['page limit', p => ({ ...p, total_pages: 501 })],
]) {
  test('fail closed on ' + name, async t => {
    const r = await check(t, { pagination, payments: [{ status: 'pending' }, { status: 'pending' }] })
    assert.equal(r.ok, false)
    assert.equal(r.creem, null)
    assert.ok(r.errors.some(e => e.includes('pagination')))
  })
}

test('malformed rows preserve later records', async t => {
  const invalid = { toString: null }
  const r = await check(t, { hooks: [{ url: invalid }, hook], payments: [{ status: invalid }, paid] })
  assert.equal(r.webhook.registered, true)
  assert.equal(r.creem.paidCount, 1)
  assert.ok(r.errors.some(e => e.includes('webhook')))
  assert.ok(r.errors.some(e => e.includes('Transaction')))
})

test('overall deadline aborts outstanding requests', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const signals = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    signals.push(options.signal)
    return new Promise(() => {})
  })
  const response = creemLiveReconcile({
    CREEM_LIVE_API_KEY: randomUUID(),
    DB: { prepare: () => ({ all: async () => ({ results: [] }) }) },
  })
  assert.equal(signals.length, 2)
  t.mock.timers.tick(45000)
  const report = await (await response).json()
  assert.equal(report.ok, false)
  assert.deepEqual(report.errors, ['Reconciliation timed out'])
  assert.ok(signals.every(signal => signal.aborted))
})
