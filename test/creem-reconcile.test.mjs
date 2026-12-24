import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import worker from '../workers/automiora-api/src/index.ts'

const url = 'https://API.automiora.com/v1/creem-live/webhook/'
const hook = { id: 'wh_one', url, events: ['checkout.completed'], status: 'enabled' }
const paid = { order: 'ord_one', checkout_id: 'ch_one', currency: 'USD', amount: 990, status: 'paid', created_at: 1700000000 }
const order = { checkout_id: 'ch_one', order_id: 'ord_one', currency: 'USD', paid_minor: 990, refunded_minor: 0, delivery_count: 1 }
const events = [{ object_id: 'ch_one' }]

async function check(t, { sandbox = false, hooks = [hook], payments = [], orders = [], refunds = [], callbacks = [],
  mismatch = false, failure = false, noSecret = false } = {}) {
  const secret = randomUUID()
  const key = randomUUID()
  const token = randomUUID()
  const prefix = sandbox ? 'CREEM_TEST_' : 'CREEM_LIVE_'
  const calls = []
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
    return Response.json({ items: items.slice(page - 1, page), pagination: { total_pages: items.length, total_records: items.length } })
  })
  const path = 'https://api.automiora.com/v1/ops/creem-' + (sandbox ? 'test' : 'live') + '/reconcile'
  assert.equal((await worker.fetch(new Request(path), env)).status, 401)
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
  const r = await check(t, { sandbox: true, hooks: [{ ...hook, events: [], url: 'https://creem-test-api.automiora.com/v1/creem-test/webhook' }],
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
