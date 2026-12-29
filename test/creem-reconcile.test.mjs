import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { creemLiveReconcile, statusHint } from '../workers/automiora-api/src/creem-reconcile.ts'
import worker from '../workers/automiora-api/src/index.ts'

const url = 'https://API.automiora.com/v1/creem-live/webhook'
const hook = {
  id: 'wh_one', mode: 'prod', object: 'webhook', store_id: 'store_mock', name: 'Production billing events',
  url, delivery_mode: 'http', status: 'enabled', events: ['checkout.completed'],
}
const paid = { mode: 'prod', order: 'ord_one', checkout_id: 'ch_one', currency: 'USD', amount: 990, status: 'paid', created_at: 1700000000 }
const order = { checkout_id: 'ch_one', order_id: 'ord_one', currency: 'USD', paid_minor: 990, refunded_minor: 0, delivery_count: 1 }
const events = [{ object_id: 'ch_one' }]

async function check(t, { sandbox = false, hooks = [hook], payments = [], orders = [], refunds = [], callbacks = [],
  mismatch = false, failure = false, noSecret = false, noProductId = false, pagination = p => p, calls = [], urls = [],
  redirects = [], redirectStatus = 0, product = {}, defaultStore = false, transform = body => body } = {}) {
  const secret = randomUUID()
  const key = randomUUID()
  const token = randomUUID()
  const prefix = sandbox ? 'CREEM_TEST_' : 'CREEM_LIVE_'
  const env = {
    [prefix + 'PRODUCT_ID']: noProductId ? undefined : 'prod_mock', [prefix + 'STORE_ID']: defaultStore ? undefined : 'store_mock',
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
    urls.push(u.pathname + u.search)
    assert.equal(u.origin, sandbox ? 'https://test-api.creem.io' : 'https://api.creem.io')
    assert.equal(options.headers['x-api-key'], key)
    assert.equal(options.method ?? 'GET', 'GET')
    redirects.push(options?.redirect)
    if (redirectStatus) return new Response(null, { status: redirectStatus })
    if (u.pathname === '/v1/webhooks/wh_one/secret') return Response.json({ secret })
    if (failure === 'scope') return Response.json({
      message: 'Missing scope webhooks:read invalid token: your key ' + [key, secret, token, 'Bearer xyz', 'sk_live_abcd'].join(' ') + ' required'.repeat(80),
      debug: 'private',
    }, { status: 403 })
    if (failure) return new Response(secret, { status: 403 })
    if (u.pathname === '/v1/products') {
      assert.equal(u.searchParams.get('product_id'), 'prod_mock')
      if (product === null) return new Response(null, { status: 404 })
      return Response.json({ id: 'prod_mock', mode: sandbox ? 'test' : 'prod', store_id: 'store_mock', archived: false, ...product })
    }
    const page = Number(u.searchParams.get('page_number'))
    const items = u.pathname === '/v1/webhooks' ? hooks : payments
    const body = { items: items.slice(page - 1, page), pagination: pagination({ current_page: page, total_pages: items.length, total_records: items.length, next_page: page < items.length ? page + 1 : null, prev_page: page > 1 ? page - 1 : null }) }
    return Response.json(u.pathname === '/v1/webhooks' ? body : transform(body))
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
  assert.equal(r.creem.storeReportsZeroTransactions, true)
  assert.match(r.creem.note, /Creem 店铺报告交易总数为 0/)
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
    payments: [{ ...paid, mode: 'test', checkout_id: undefined, status: 'partialRefund', amount_paid: 1089, refunded_amount: 100 }],
    orders: [{ ...order, paid_minor: 1089, refunded_minor: 100 }], callbacks: events,
    refunds: [40, 60].map(amount_minor => ({ checkout_id: 'ch_one', currency: 'USD', amount_minor })) })
  assert.equal(r.ok, true)
  assert.equal(r.creem.refunded[0].checkoutId, 'ch_one')
  assert.equal(r.d1.deliveries, 1)
})

test('missing fields retain evidence and never become zero', async t => {
  const r = await check(t, { payments: [{ mode: 'prod', payment_status: 'paid', total: 1.5, order_id: 'ord_unknown' }] })
  assert.equal(r.ok, false)
  assert.equal(r.creem.paidCount, 0)
  assert.equal(r.creem.paid.length, 0)
  assert.ok(r.errors.some(e => e.includes('invalid paidMinor')))
  assert.ok(r.errors.some(e => e.includes('missing checkoutId')))
  assert.ok(r.errors.some(e => e.includes('missing currency')))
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
  const r = await check(t, { hooks: [{ ...hook, url: invalid }, hook], payments: [{ status: invalid }, paid] })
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
    CREEM_LIVE_API_KEY: randomUUID(), CREEM_LIVE_PRODUCT_ID: 'prod_mock',
    DB: { prepare: () => ({ all: async () => ({ results: [] }) }) },
  })
  assert.equal(signals.length, 3)
  t.mock.timers.tick(45000)
  const report = await (await response).json()
  assert.equal(report.ok, false)
  assert.deepEqual(report.errors, ['Reconciliation timed out'])
  assert.ok(signals.every(signal => signal.aborted))
})

for (const [sandbox, mode, valid] of [
  [false, 'test', false], [true, 'prod', false], [false, undefined, false],
  [false, 'prod', true], [false, 'sandbox', false], [true, 'test', true],
]) {
  test('webhook environment ' + (sandbox ? 'test' : 'prod') + ' receiving ' + mode, async t => {
    const calls = []
    const url = sandbox ? 'https://creem-test-api.automiora.com/v1/creem-test/webhook' : hook.url
    const r = await check(t, { sandbox, calls, hooks: [{ ...hook, mode, url }] })
    assert.equal(r.webhook.registered, valid)
    assert.equal(r.ok, valid)
    assert.equal(calls.filter(c => c.endsWith('/secret')).length, Number(valid))
    if (!valid) assert.match(r.webhook.ineligible[0].reasons.join(), /mode/)
  })
}

for (const [name, transform] of [
  ['missing total', b => { delete b.pagination.total_records; return b }],
  ['string zero', b => ({ ...b, pagination: { ...b.pagination, total_records: '0' } })],
  ['invalid total', b => ({ ...b, pagination: { ...b.pagination, total_records: NaN } })],
  ['non-array items', b => ({ ...b, items: {}, data: [] })],
  ['missing items', b => ({ ...b, items: undefined, data: [] })],
  ['inconsistent count', b => ({ ...b, items: [paid] })],
  ['contradictory pages', b => ({ ...b, pagination: { ...b.pagination, total_pages: 2 } })],
]) {
  test('never infer zero from ' + name, async t => {
    const r = await check(t, { transform })
    assert.equal(r.ok, false)
    assert.equal(r.creem, null)
    assert.ok(r.errors.length)
  })
}

for (const product of [{ id: 'prod_other' }, { mode: 'test' }, { store_id: 'store_other' }, { archived: true }, { archived: undefined }]) {
  test('reject product mismatch ' + Object.keys(product)[0] + '=' + Object.values(product)[0], async t => {
    const calls = []
    const r = await check(t, { product, calls })
    assert.equal(r.ok, false)
    assert.equal(r.creem, null)
    assert.ok(r.errors.some(e => e.includes('店铺')))
    assert.ok(!calls.some(c => c.endsWith('/secret')))
  })
}

test('report each rejected endpoint alongside a valid subscription', async t => {
  const calls = []
  const r = await check(t, { calls, hooks: [{ ...hook, events: [] }, { ...hook, id: '../invalid' }, hook] })
  assert.equal(r.ok, true)
  assert.equal(r.webhook.ineligible.length, 2)
  assert.match(r.webhook.ineligible[0].reasons.join(), /empty events/)
  assert.match(r.webhook.ineligible[1].reasons.join(), /invalid ID/)
  assert.equal(calls.filter(c => c.endsWith('/secret')).length, 1)
})

test('invalid ID alone never registers', async t => {
  const r = await check(t, { hooks: [{ ...hook, id: '' }] })
  assert.equal(r.webhook.registered, false)
  assert.equal(r.ok, false)
})

test('reject webhook from different store than product', async t => {
  const calls = []
  const r = await check(t, { calls, hooks: [{ ...hook, store_id: 'store_other' }] })
  assert.equal(r.ok, false)
  assert.equal(r.creem, null)
  assert.ok(!calls.some(c => c.endsWith('/secret')))
  assert.ok(r.errors.some(e => e.includes('店铺')))
})

test('CLI checks errors, registration, secret and mismatch independently of ok', () => {
  const healthy = { mode: 'prod', ok: true, errors: [], webhook: { registered: true, secretMatches: true },
    creem: { paidCount: 0, paid: [], refundedCount: 0, refunded: [], chargedBackCount: 0, chargedBack: [] },
    mismatch: { webhookMissing: false, secretMismatch: false, paidMissingLocally: [], refundedMissingLocally: [],
      localMissingInCreem: [], missingEvents: [], orphanEvents: [], paymentDifferences: [], refundDifferences: [],
      amountMismatches: [], chargebacks: [], duplicatePayments: false } }
  for (const patch of [null, { ok: false }, { errors: ['failed'] }, { webhook: { registered: false, secretMatches: true } },
    { webhook: { registered: true, secretMatches: false } }, { mismatch: { ...healthy.mismatch, duplicatePayments: true } },
    { mismatch: { ...healthy.mismatch, paidMissingLocally: [{}] } },
    { mismatch: { ...healthy.mismatch, amountMismatches: [{ checkoutId: 'ch_one' }] } },
    { mismatch: { ...healthy.mismatch, chargebacks: [{ checkoutId: 'ch_one' }] } },
    { creem: { paidCount: 1, paid: [], refundedCount: 0, refunded: [], chargedBackCount: 0, chargedBack: [] } }]) {
    const mock = 'globalThis.fetch = async () => Response.json(' + JSON.stringify({ ...healthy, ...patch }) + ')'
    const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock),
      'scripts/verify-creem-reconciliation.mjs'], { env: { OPS_API_TOKEN: randomUUID() } })
    assert.equal(child.status, patch ? 1 : 0)
  }
})

const liveStore = 'sto_2f8Q03V1xeBPbsLTm4JCGr'
const liveHook = { ...hook, store_id: liveStore }
const apiProduct = { store_id: undefined, archived: undefined, status: 'active', billing_type: 'onetime' }

test('active API product without store uses product identity and warns', async t => {
  const r = await check(t, { defaultStore: true, hooks: [liveHook], product: apiProduct })
  assert.equal(r.ok, true)
  assert.equal(r.creem.storeReportsZeroTransactions, true)
  assert.deepEqual(r.errors, [])
  assert.ok(r.warnings.some(w => w.includes('未提供 store')))
})

for (const fields of [{ storeId: liveStore }, { store: { id: liveStore } }, { store_id: liveStore }]) {
  test('default production store matches ' + Object.keys(fields)[0], async t => {
    const product = { store_id: undefined, archived: false, ...fields }
    const r = await check(t, { defaultStore: true, hooks: [liveHook], product })
    assert.equal(r.ok, true)
    assert.deepEqual(r.warnings, [])
  })
}

for (const [name, product, reason] of [
  ['404', null, '店铺里没有我们的商品'],
  ['unrelated ID', { ...apiProduct, id: 'prod_other' }, '店铺里没有我们的商品'],
  ['wrong environment', { ...apiProduct, mode: 'test' }, '环境'],
  ['archived status', { ...apiProduct, status: 'archived' }, '商品已归档'],
  ['archived flag', { store_id: undefined, storeId: liveStore, archived: true }, '商品已归档'],
  ['conflicting lifecycle', { status: 'active', archived: true }, '商品已归档'],
  ['conflicting stores', { store_id: liveStore, storeId: 'sto_other' }, '店铺'],
  ['wrong default store', { store_id: undefined, storeId: 'sto_other' }, '店铺'],
]) {
  test('product validation rejects ' + name, async t => {
    const calls = []
    const r = await check(t, { defaultStore: true, hooks: [liveHook], product, calls })
    assert.equal(r.ok, false)
    assert.equal(r.creem, null)
    assert.ok(r.errors.some(e => e.includes(reason)))
    assert.ok(!calls.some(c => c.endsWith('/secret')))
  })
}

test('default production store still applies when product omits store', async t => {
  const r = await check(t, { defaultStore: true, product: apiProduct })
  assert.equal(r.ok, false)
  assert.equal(r.creem, null)
  assert.ok(r.errors.some(e => e.includes('Webhook 店铺')))
})

test('sandbox without pinned store relies on active product and warns', async t => {
  const sandboxHook = { ...hook, mode: 'test', url: 'https://creem-test-api.automiora.com/v1/creem-test/webhook' }
  const r = await check(t, { sandbox: true, defaultStore: true, product: apiProduct, hooks: [sandboxHook] })
  assert.equal(r.ok, true)
  assert.ok(r.warnings.some(w => w.includes('沙箱')))
  assert.equal(r.webhook.secretMatches, true)
})

test('transaction query is filtered by our product id', async t => {
  const urls = []
  const r = await check(t, { urls })
  const queries = urls.filter(u => u.startsWith('/v1/transactions/search'))
  assert.equal(queries.length, 1)
  assert.equal(queries[0].split('?').length, 2)
  assert.ok(queries[0].includes('product_id=prod_mock'))
  assert.ok(queries[0].includes('page_number=1'))
  assert.ok(queries[0].includes('page_size=50'))
  assert.equal(r.creem.productFilter.applied, true)
  assert.equal(r.creem.productFilter.productId, 'prod_mock')
  assert.equal(r.creem.productFilter.basis, 'request')
  assert.match(r.creem.productFilter.note, /过滤/)
})

test('missing product id fails closed instead of reporting zero transactions', async t => {
  const urls = []
  const r = await check(t, { urls, noProductId: true })
  assert.equal(r.ok, false)
  assert.equal(r.creem, null)
  assert.ok(r.errors.some(e => e.includes('Missing or invalid configured product ID')))
  assert.equal(urls.filter(u => u.startsWith('/v1/transactions/search')).length, 0)
})

test('transaction without mode is skipped and never counted', async t => {
  const r = await check(t, { payments: [{ ...paid, mode: undefined }, { ...paid, checkout_id: 'ch_two' }] })
  assert.equal(r.creem.paidCount, 1)
  assert.equal(r.creem.paid.length, 1)
  assert.equal(r.creem.paid[0].checkoutId, 'ch_two')
  assert.equal(r.creem.refundedCount, 0)
  assert.ok(r.errors.some(e => e.includes('missing mode')))
  assert.equal(r.ok, false)
})

test('transaction from another environment is skipped and never counted', async t => {
  const r = await check(t, { payments: [{ ...paid, mode: 'test' }] })
  assert.equal(r.creem.paidCount, 0)
  assert.equal(r.creem.paid.length, 0)
  assert.equal(r.creem.refundedCount, 0)
  assert.equal(r.creem.chargedBackCount, 0)
  assert.ok(r.errors.some(e => e.includes('mode mismatch')))
  assert.equal(r.ok, false)
})

test('chargeback is counted separately and never as paid or refunded', async t => {
  const r = await check(t, { payments: [{ ...paid, status: 'chargedBack', amount_paid: 990, refunded_amount: 0 }],
    orders: [order], callbacks: events })
  assert.equal(r.creem.chargedBackCount, 1)
  assert.equal(r.creem.paidCount, 0)
  assert.equal(r.creem.refundedCount, 0)
  assert.equal(r.creem.chargedBack[0].checkoutId, 'ch_one')
  assert.equal(r.creem.chargedBack[0].amountMinor, 990)
  assert.equal(r.creem.chargedBack[0].amountSource, 'amount_paid')
  assert.deepEqual(r.mismatch.paymentDifferences, [])
  assert.deepEqual(r.mismatch.refundDifferences, [])
  assert.deepEqual(r.mismatch.paidMissingLocally, [])
  assert.deepEqual(r.mismatch.localMissingInCreem, [])
  assert.equal(r.mismatch.chargebacks.length, 1)
  assert.equal(r.mismatch.chargebacks[0].localOrder, true)
  assert.ok(r.errors.includes('chargebacks'))
  assert.equal(r.ok, false)
})

for (const status of ['chargedBack', 'chargeback', 'charged_back']) {
  test('chargeback spelling ' + status + ' is recognised', async t => {
    const r = await check(t, { payments: [{ ...paid, status }] })
    assert.equal(r.creem.chargedBackCount, 1)
    assert.equal(r.creem.paidCount, 0)
    assert.equal(r.creem.refundedCount, 0)
    assert.ok(!r.errors.some(e => e.includes('unknown status')))
  })
}

test('chargeback without a local order is still surfaced', async t => {
  const r = await check(t, { payments: [{ ...paid, status: 'chargedBack', checkout_id: 'ch_unknown' }] })
  assert.equal(r.creem.chargedBackCount, 1)
  assert.equal(r.mismatch.chargebacks.length, 1)
  assert.equal(r.mismatch.chargebacks[0].localOrder, false)
  assert.equal(r.ok, false)
})

test('transaction without a usable amount never enters the paid list', async t => {
  const r = await check(t, { payments: [{ mode: 'prod', status: 'paid', order: 'ord_one', checkout_id: 'ch_one',
    currency: 'USD', created_at: 1700000000 }] })
  assert.equal(r.creem.paidCount, 0)
  assert.equal(r.creem.paid.length, 0)
  assert.equal(r.creem.refundedCount, 0)
  assert.ok(r.errors.some(e => e.includes('invalid paidMinor')))
  assert.deepEqual(r.mismatch.paidMissingLocally, [])
  assert.equal(r.ok, false)
})

test('transaction with an unusable refund amount never enters the refunded list', async t => {
  const r = await check(t, { payments: [{ ...paid, status: 'partialRefund', refunded_amount: 0 }] })
  assert.equal(r.creem.paidCount, 1)
  assert.equal(r.creem.refundedCount, 0)
  assert.equal(r.creem.refunded.length, 0)
  assert.ok(r.errors.some(e => e.includes('invalid refundedMinor')))
})

test('amount difference is reported separately from structural differences', async t => {
  const r = await check(t, { payments: [{ ...paid, amount_paid: 1089 }], orders: [order], callbacks: events })
  assert.equal(r.mismatch.amountMismatches.length, 1)
  assert.equal(r.mismatch.amountMismatches[0].checkoutId, 'ch_one')
  assert.equal(r.mismatch.amountMismatches[0].localPaidMinor, 990)
  assert.equal(r.mismatch.amountMismatches[0].creemMinor, 1089)
  assert.equal(r.mismatch.amountMismatches[0].source, 'amount_paid')
  assert.deepEqual(r.mismatch.paymentDifferences, [])
  assert.deepEqual(r.mismatch.paidMissingLocally, [])
  assert.equal(r.ok, false)
})

test('gross amount difference keeps its Creem source field', async t => {
  const r = await check(t, { payments: [{ ...paid, amount: 1089 }], orders: [order], callbacks: events })
  assert.equal(r.mismatch.amountMismatches.length, 1)
  assert.equal(r.mismatch.amountMismatches[0].source, 'amount')
  assert.equal(r.mismatch.amountMismatches[0].creemMinor, 1089)
  assert.deepEqual(r.mismatch.paymentDifferences, [])
})

for (const [name, pagination] of [
  ['missing next_page', p => ({ ...p, next_page: undefined })],
  ['missing prev_page', p => ({ ...p, prev_page: undefined })],
]) {
  test('fail closed on ' + name, async t => {
    const r = await check(t, { pagination, payments: [{ ...paid }] })
    assert.equal(r.ok, false)
    assert.equal(r.creem, null)
    assert.ok(r.errors.some(e => e.includes('pagination')))
  })
}

test('Creem requests never use the Workers-unsupported redirect error mode', async t => {
  const redirects = []
  const r = await check(t, { redirects })
  assert.ok(redirects.length > 0)
  assert.ok(!redirects.includes('error'))
  assert.deepEqual([...new Set(redirects)], ['manual'])
  assert.equal(r.ok, true)
})

for (const status of [301, 302, 307, 308]) {
  test('redirect response ' + status + ' fails closed instead of being read as data', async t => {
    const urls = []
    const r = await check(t, { urls, redirectStatus: status })
    assert.equal(r.ok, false)
    assert.equal(r.creem, null)
    assert.equal(r.webhook.registered, null)
    assert.equal(r.webhook.secretMatches, null)
    assert.ok(r.errors.includes('product HTTP ' + status))
    assert.ok(r.errors.includes('webhooks HTTP ' + status))
    assert.ok(r.errors.includes('transactions/search HTTP ' + status))
    assert.ok(r.errors.some(e => e.includes('incomplete list')))
    assert.ok(!JSON.stringify(r).includes('Creem 店铺报告交易总数为 0'))
    // A redirect must never be followed, so no upstream URL is requested twice.
    assert.equal(new Set(urls).size, urls.length)
  })
}

test('403 emits only a fixed diagnostic and cannot establish absence', async t => {
  const r = await check(t, { failure: 'scope' })
  assert.equal(r.ok, false)
  assert.equal(r.webhook.registered, null)
  const error = r.errors.find(e => e.startsWith('webhooks HTTP 403'))
  assert.equal(error, 'webhooks HTTP 403：missing_scope')
  assert.ok(error.split('：')[1].length <= 200)
  assert.doesNotMatch(error, /xyz|sk_live|private|your key|webhooks:read|required|token/)
})

test('status hints never echo credentials made of ordinary words', () => {
  assert.equal(statusHint('invalid token: your key'), 'invalid_key')
  assert.equal(statusHint('your key'), '')
  assert.equal(statusHint('missing_scope'), 'missing_scope')
  assert.equal(statusHint('not found'), 'not_found')
  assert.equal(statusHint('too many requests'), 'rate_limited')
  assert.equal(statusHint('internal server error'), 'server_error')
})
