import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { creemLiveReconcile } from '../workers/automiora-api/src/creem-reconcile.ts'
import worker from '../workers/automiora-api/src/index.ts'
import { createCreemLiveCheckout, handleCreemLiveWebhook, deliverCreemLiveAsset, creemLiveSummary } from '../workers/automiora-api/src/creem-live.ts'

const schema = readFileSync(new URL('../workers/automiora-api/schema.sql', import.meta.url), 'utf8')

function database() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(schema)
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
            first: async () => sqlite.prepare(sql).get(...values) ?? null,
            all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
            execute: () => sqlite.prepare(sql).run(...values),
          }
        },
        all: async () => ({ results: sqlite.prepare(sql).all() }),
      }
    },
    async batch(statements) {
      sqlite.exec('begin')
      try {
        const results = statements.map(statement => statement.execute())
        sqlite.exec('commit')
        return results.map(result => ({ meta: { changes: Number(result.changes) } }))
      } catch (error) {
        sqlite.exec('rollback')
        throw error
      }
    },
  }
  return { sqlite, db }
}

function fixture() {
  const { sqlite, db } = database()
  const env = {
    DB: db, ASSET_BUCKET: { get: async () => ({ size: 4, body: 'pack' }) },
    CREEM_LIVE_ENABLED: 'true', CREEM_LIVE_API_KEY: 'synthetic-live-key',
    CREEM_LIVE_WEBHOOK_SECRET: 'synthetic-live-secret', CREEM_LIVE_PRODUCT_ID: 'prod_1TLXNR4MKC6Xr3lRSoRHsi',
    CREEM_LIVE_R2_OBJECT_KEY: 'products/Automiora-SaaS-Demo-Planning-Kit-v1.zip',
    CREEM_LIVE_ASSET_SLUG: 'saas-demo-planning-kit',
    CREEM_LIVE_SUCCESS_URL: 'https://api.automiora.com/v1/creem-live/success',
    OPS_API_TOKEN: 'synthetic-ops-token',
  }
  return { env, sqlite }
}

async function signed(event) {
  const body = JSON.stringify(event)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('synthetic-live-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return new Request('https://api.automiora.com/v1/creem-live/webhook', { method: 'POST', headers: { 'creem-signature': signature }, body })
}

const purchase = { id: 'evt_live_1', eventType: 'checkout.completed', object: {
  id: 'ch_live_1', mode: 'prod', status: 'completed', units: 1, request_id: 'automiora_live_1',
  order: { id: 'ord_live_1', mode: 'prod', transaction: 'tran_example', product: 'prod_1TLXNR4MKC6Xr3lRSoRHsi', sub_total: 990, tax_amount: 100, amount: 990, discount_amount: 0, amount_due: 1090, amount_paid: 1090, currency: 'USD', status: 'paid' },
  product: { id: 'prod_1TLXNR4MKC6Xr3lRSoRHsi', status: 'active', price: 990, currency: 'USD', tax_mode: 'exclusive', billing_type: 'onetime' }, customer: { email: 'synthetic@example.test' },
} }

test('schema remains idempotent and production rows cannot enter the test ledger', () => {
  const { sqlite } = database()
  sqlite.exec("insert into creem_test_events values ('evt_test', 'ignored', 'object', '2026-01-01')")
  sqlite.exec(schema)
  assert.equal(sqlite.prepare('select count(*) as n from creem_test_events').get().n, 1)
  assert.equal(sqlite.prepare('select count(*) as n from creem_live_events').get().n, 0)
})

test('live checkout is disabled by default and verifies the 990-cent one-time product before creating checkout', async () => {
  const { env } = fixture()
  assert.equal((await createCreemLiveCheckout({ ...env, CREEM_LIVE_ENABLED: 'false' })).status, 503)
  assert.equal((await worker.fetch(new Request('https://api.automiora.com/v1/ops/creem-live/summary'), env)).status, 401)
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (url.includes('/products?')) return Response.json({ id: 'prod_1TLXNR4MKC6Xr3lRSoRHsi', mode: 'prod', status: 'active', billing_type: 'onetime', tax_mode: 'exclusive', currency: 'USD', price: 990 })
    return Response.json({ id: 'ch_live_1', mode: 'prod', units: 1, product: 'prod_1TLXNR4MKC6Xr3lRSoRHsi', checkout_url: 'https://checkout.creem.io/ch_live_1' })
  }
  try {
    const result = await createCreemLiveCheckout(env)
    assert.equal(result.status, 200)
    assert.equal(calls[0].url, 'https://api.creem.io/v1/products?product_id=prod_1TLXNR4MKC6Xr3lRSoRHsi')
    assert.equal(calls[1].url, 'https://api.creem.io/v1/checkouts')
    assert.equal(calls[1].options.method, 'POST')
    const body = JSON.parse(calls[1].options.body)
    assert.match(body.request_id, /^automiora_live_[a-f0-9-]{36}$/)
    assert.deepEqual(body, { product_id: env.CREEM_LIVE_PRODUCT_ID, request_id: body.request_id,
      success_url: env.CREEM_LIVE_SUCCESS_URL, metadata: { source: 'automiora_planning_kit' } })
    calls.length = 0
    globalThis.fetch = async () => Response.json({ id: 'prod_1TLXNR4MKC6Xr3lRSoRHsi', mode: 'prod', status: 'active', billing_type: 'onetime', tax_mode: 'exclusive', currency: 'USD', price: 1000 })
    assert.equal((await createCreemLiveCheckout(env)).status, 503)
  } finally { globalThis.fetch = original }
})

test('signed production purchase is unique, isolated, reconciled and fully refunded access is revoked', async t => {
  const { env, sqlite, transaction, checkout } = returningBuyer(t)
  Object.assign(checkout.order, purchase.object.order)
  transaction.amount_paid = 1090
  const base = 'https://api.automiora.com'
  let emails = 0
  const send = async () => { emails++; return 'sent' }
  const unsigned = new Request(`${base}/v1/creem-live/webhook`, { method: 'POST', body: JSON.stringify(purchase) })
  assert.equal((await handleCreemLiveWebhook(unsigned, env, send, base)).status, 401)
  const wrongPrice = structuredClone(purchase)
  wrongPrice.object.product.price = 999
  assert.equal((await handleCreemLiveWebhook(await signed(wrongPrice), env, send, base)).status, 422)
  const wrongOrderAmount = structuredClone(purchase)
  wrongOrderAmount.object.order.amount = 999
  assert.equal((await handleCreemLiveWebhook(await signed(wrongOrderAmount), env, send, base)).status, 422)
  const testMode = structuredClone(purchase)
  testMode.object.mode = 'test'
  assert.equal((await handleCreemLiveWebhook(await signed(testMode), env, send, base)).status, 422)
  assert.equal((await handleCreemLiveWebhook(await signed(purchase), env, send, base)).status, 200)
  assert.equal((await handleCreemLiveWebhook(await signed(purchase), env, send, base)).status, 200)
  const row = sqlite.prepare('select * from creem_live_orders').get()
  assert.equal(row.price_minor, 990)
  assert.equal(row.paid_minor, 1090)
  assert.equal(row.paid_source, 'order.amount_paid')
  assert.equal(emails, 1)
  assert.equal(sqlite.prepare('select count(*) as n from creem_live_orders').get().n, 1)
  assert.equal(sqlite.prepare('select count(*) as n from creem_test_orders').get().n, 0)
  assert.equal(sqlite.prepare('select count(*) as n from commercial_events').get().n, 0)
  const head = await deliverCreemLiveAsset(new Request(`${base}/v1/creem-live/deliver/${row.delivery_token}`, { method: 'HEAD' }), env, row.delivery_token)
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-type'), 'application/zip')
  assert.equal(sqlite.prepare('select delivery_count from creem_live_orders').get().delivery_count, 0)
  assert.equal((await deliverCreemLiveAsset(new Request(`${base}/v1/creem-live/deliver/${row.delivery_token}`), env, row.delivery_token)).status, 200)
  const original = globalThis.fetch
  globalThis.fetch = async () => Response.json({ id: 'tran_live_1', mode: 'prod', order: 'ord_live_1', currency: 'USD' })
  try {
    const refund = { id: 'evt_refund_live_1', eventType: 'refund.created', object: {
      id: 'ref_live_1', status: 'succeeded', refund_amount: 1090, refund_currency: 'USD', transaction: { id: 'tran_live_1' },
    } }
    assert.equal((await handleCreemLiveWebhook(await signed(refund), env, send, base)).status, 200)
    assert.equal((await handleCreemLiveWebhook(await signed(refund), env, send, base)).status, 200)
    assert.equal(sqlite.prepare('select count(*) as n from creem_live_refunds').get().n, 1)
    assert.equal(sqlite.prepare('select status from creem_live_orders').get().status, 'refunded')
    assert.equal((await deliverCreemLiveAsset(new Request(`${base}/v1/creem-live/deliver/${row.delivery_token}`), env, row.delivery_token)).status, 410)
    assert.equal((await deliverCreemLiveAsset(new Request(`${base}/v1/creem-live/deliver/${row.delivery_token}`, { method: 'HEAD' }), env, row.delivery_token)).status, 410)
    const extraRefund = structuredClone(refund)
    extraRefund.id = 'evt_refund_live_2'
    extraRefund.object.id = 'ref_live_2'
    assert.equal((await handleCreemLiveWebhook(await signed(extraRefund), env, send, base)).status, 409)
    assert.equal(sqlite.prepare('select count(*) as n from creem_live_refunds').get().n, 1)
    const totals = (await (await creemLiveSummary(env)).json()).totals[0]
    assert.deepEqual([totals.paid_minor, totals.refunded_minor, totals.net_minor], [1090, 1090, 0])
  } finally { globalThis.fetch = original }
})

function returningBuyer(t) {
  const { env, sqlite } = fixture()
  const checkout = structuredClone(purchase.object)
  Object.assign(checkout.order, { tax_amount: 0, amount: 990, amount_paid: 990, amount_due: 990 })
  const transaction = { amount: 990, amount_paid: 990, id: checkout.order.transaction, order: checkout.order.id, mode: 'prod', currency: 'USD', status: 'paid', refunded_amount: 0 }
  const calls = []
  const upstream = {
    transaction: () => Response.json(transaction),
    customer: () => Response.json({ id: 'cust_example', mode: 'prod', email: ' Buyer@Example.test ' }),
    search: () => Response.error(),
  }
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(new Request(url, options))
    const u = new URL(url)
    calls.push(u.pathname + u.search)
    if (u.pathname === '/v1/products') return Response.json({ ...checkout.product, mode: 'prod', currency: 'USD' })
    if (u.pathname === '/v1/checkouts') return Response.json(checkout)
    if (u.pathname === '/v1/transactions') return upstream.transaction(u.searchParams.get('transaction_id'))
    if (u.pathname === '/v1/customers') return upstream.customer()
    if (u.pathname === '/v1/transactions/search') return upstream.search(u.searchParams)
    throw new Error('Unexpected request')
  })
  const visit = () => worker.fetch(new Request(env.CREEM_LIVE_SUCCESS_URL + '?checkout_id=' + purchase.object.id), env)
  const rows = () => sqlite.prepare('select * from creem_live_orders').all()
  const events = () => sqlite.prepare('select * from creem_live_events').all()
  return { env, checkout, transaction, upstream, calls, requests, visit, rows, events, sqlite }
}

test('paid return without webhook restores one downloadable entitlement', async t => {
  const { visit, rows, events, checkout, calls, env } = returningBuyer(t)
  const result = await visit()
  assert.equal(result.status, 200)
  assert.equal(rows().length, 1)
  const [row] = rows()
  assert.match(row.delivery_token, /^[a-f0-9]{32}$/)
  assert.ok((await result.text()).includes('/v1/creem-live/deliver/' + row.delivery_token))
  assert.deepEqual([row.order_id, row.request_id, row.product_id, row.customer_email, row.currency, row.paid_minor,
    row.paid_source, row.email_status, row.r2_object_key, row.asset_slug],
  [checkout.order.id, checkout.request_id, checkout.product.id, checkout.customer.email, 'USD', 990,
    'order.amount_paid', 'not_configured', env.CREEM_LIVE_R2_OBJECT_KEY, env.CREEM_LIVE_ASSET_SLUG])
  assert.deepEqual(events().map(e => [e.event_id, e.event_type, e.object_id]),
    [['success_selfheal_' + checkout.id, 'checkout.completed', checkout.id]])
  assert.equal(calls[1], '/v1/transactions?transaction_id=tran_example')
})

async function denied(buyer, status) {
  const result = await buyer.visit()
  assert.equal(result.status, status)
  assert.doesNotMatch(await result.text(), /creem-live\/deliver/)
  assert.deepEqual(buyer.rows(), [])
  assert.deepEqual(buyer.events(), [])
}

test('refunds, partial refunds, chargebacks and positive refunded amounts block recovery', async t => {
  const buyer = returningBuyer(t)
  for (const status of ['refunded', 'partialRefund', 'chargedBack', 'paid']) {
    Object.assign(buyer.transaction, { status, refunded_amount: status === 'paid' ? 1 : 0 })
    await rejectBoth(buyer, 410)
  }
})

test('unavailable, unknown and mismatched transactions fail closed', async t => {
  const buyer = returningBuyer(t)
  for (const patch of [{ status: 'future' }, { status: 'pending' },
    { refunded_amount: undefined }, { order: 'other' }, { id: 'other' }, { mode: 'test' }, { currency: undefined }, { currency: 'bad' }]) {
    buyer.upstream.transaction = () => Response.json({ ...buyer.transaction, ...patch })
    await denied(buyer, 503)
  }
  buyer.upstream.transaction = () => Response.error()
  await denied(buyer, 503)
  buyer.upstream.transaction = () => { throw new Error('offline') }
  await denied(buyer, 503)
})

test('search checks every page and rejects incomplete metadata or duplicate transactions', async t => {
  const buyer = returningBuyer(t)
  delete buyer.checkout.order.transaction
  const pagination = { total_pages: 2, total_records: 2, current_page: 1, prev_page: null, next_page: 2 }
  for (const key of Object.keys(pagination)) {
    buyer.upstream.search = () => Response.json({ items: [buyer.transaction], pagination: { ...pagination, [key]: undefined } })
    await denied(buyer, 503)
  }
  const second = { ...buyer.transaction, status: 'chargedBack', id: 'tran_second' }
  buyer.upstream.search = params => {
    if (params.get('order_id') !== buyer.checkout.order.id) return Response.error()
    return params.get('page_number') === '1'
      ? Response.json({ items: [buyer.transaction], pagination })
      : Response.json({ items: [second], pagination: { ...pagination, current_page: 2, prev_page: 1, next_page: null } })
  }
  await denied(buyer, 410)
  second.status = 'paid'
  second.id = buyer.transaction.id
  await denied(buyer, 503)
  second.id = 'tran_second'
  buyer.upstream.transaction = id => Response.json({ ...buyer.transaction, id, status: id === second.id ? 'refunded' : 'paid' })
  await denied(buyer, 410)
  buyer.upstream.transaction = id => Response.json({ ...buyer.transaction, id })
  assert.equal((await buyer.visit()).status, 200)
})

test('existing webhook entitlement keeps its token and local refund wins', async t => {
  const { env, visit, rows, events, calls, sqlite, checkout } = returningBuyer(t)
  assert.equal((await handleCreemLiveWebhook(await signed({ ...purchase, object: checkout }), env, async () => 'sent', '')).status, 200)
  calls.length = 0
  const before = rows()
  const result = await visit()
  assert.equal(result.status, 200)
  assert.ok((await result.text()).includes(before[0].delivery_token))
  assert.deepEqual(rows(), before)
  assert.equal(events().length, 1)
  sqlite.exec("update creem_live_orders set status = 'refunded'")
  assert.equal((await visit()).status, 410)
  assert.equal(calls.length, 3)
  const send = t.mock.fn()
  assert.equal((await handleCreemLiveWebhook(await signed({ ...purchase, object: checkout }), env, send, '')).status, 410)
  assert.equal(send.mock.callCount(), 0)
})

test('pending checkout without an order shows the payment pending message', async t => {
  const buyer = returningBuyer(t)
  buyer.checkout.status = 'pending'
  delete buyer.checkout.order
  const result = await buyer.visit()
  assert.equal(result.status, 202)
  const body = await result.text()
  assert.ok(body.includes('Payment is not complete yet.'))
  assert.doesNotMatch(body, /Missing required order details|creem-live\/deliver/)
  assert.deepEqual(buyer.rows(), [])
  assert.deepEqual(buyer.events(), [])
})

test('unpaid checkout cannot create local orders or events', async t => {
  const buyer = returningBuyer(t)
  buyer.checkout.status = 'pending'
  buyer.checkout.order.status = 'pending'
  await denied(buyer, 202)
  assert.equal(buyer.calls.length, 1)
})

test('checkout, mode, payment, product, price and currency gates still apply', async t => {
  const buyer = returningBuyer(t)
  const { checkout } = buyer
  for (const [obj, key, bad] of [[checkout, 'id', 'other'], [checkout, 'mode', 'test'], [checkout, 'status', 'processing'],
    [checkout.order, 'status', 'pending'], [checkout.product, 'id', 'other'], [checkout.product, 'price', 989],
    [checkout.order, 'amount', 989], [checkout.order, 'currency', 'EUR']]) {
    const original = obj[key]
    obj[key] = bad
    await denied(buyer, 202)
    obj[key] = original
  }
  assert.equal(buyer.calls.length, 8)
})

test('concurrent returns share one token and late webhook can claim email once', async t => {
  const { visit, rows, events, checkout, env } = returningBuyer(t)
  const results = await Promise.all([visit(), visit()])
  assert.equal(rows().length, 1)
  assert.equal(events().length, 1)
  const token = rows()[0].delivery_token
  for (const result of results) {
    assert.equal(result.status, 200)
    assert.ok((await result.text()).includes(token))
  }
  let sent = 0
  for (let i = 0; i < 2; i++) {
    const request = await signed({ ...purchase, object: checkout })
    assert.equal((await handleCreemLiveWebhook(request, env, async () => { sent++; return 'sent' }, '')).status, 200)
  }
  assert.equal(sent, 1)
  assert.equal(events().length, 2)
  assert.equal(rows()[0].delivery_token, token)
})

test('invalid email or customer lookup failure denies recovery, valid customer ID resolves normalized email', async t => {
  const buyer = returningBuyer(t)
  buyer.checkout.customer = { email: 'invalid' }
  await denied(buyer, 503)
  buyer.checkout.customer = 'cust_example'
  const lookup = buyer.upstream.customer
  buyer.upstream.customer = () => Response.error()
  await denied(buyer, 503)
  buyer.upstream.customer = lookup
  assert.equal((await buyer.visit()).status, 200)
  assert.equal(buyer.calls.at(-1), '/v1/customers?customer_id=cust_example')
  assert.equal(buyer.rows()[0].customer_email, 'buyer@example.test')
})

// Creem checkout.completed and transaction examples, scaled to our exclusive USD offer.
const taxed = { sub_total: 990, tax_amount: 99, amount: 990, amount_due: 1089, amount_paid: 1089 }
const taxedTransaction = { amount: 990, amount_paid: 1089, tax_amount: 99, refunded_amount: null }

async function notifyPurchase(buyer) {
  const request = await signed({ ...purchase, object: buyer.checkout })
  return handleCreemLiveWebhook(request, buyer.env, async () => 'sent', '')
}

function assertPayment(buyer, paid, source) {
  assert.equal(buyer.rows().length, 1)
  const [row] = buyer.rows()
  assert.deepEqual([row.price_minor, row.paid_minor, row.paid_source, row.currency], [990, paid, source, 'USD'])
}

test('zero tax uses the reported payment', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, { tax_amount: 0, amount_paid: 990 })
  assert.equal((await buyer.visit()).status, 200)
  assertPayment(buyer, 990, 'order.amount_paid')
})

test('taxed return and late webhook agree on gross payment and keep the same link', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, taxed)
  Object.assign(buyer.transaction, taxedTransaction)
  const result = await buyer.visit()
  assert.equal(result.status, 200)
  assertPayment(buyer, 1089, 'order.amount_paid')
  const token = buyer.rows()[0].delivery_token
  assert.ok((await result.text()).includes(token))
  assert.equal((await notifyPurchase(buyer)).status, 200)
  assertPayment(buyer, 1089, 'order.amount_paid')
  assert.equal(buyer.rows()[0].delivery_token, token)
  assert.equal(buyer.rows()[0].email_status, 'sent')
})

test('taxed webhook can create the same entitlement before the return', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, taxed)
  Object.assign(buyer.transaction, taxedTransaction)
  assert.equal((await notifyPurchase(buyer)).status, 200)
  assertPayment(buyer, 1089, 'order.amount_paid')
  assert.equal((await buyer.visit()).status, 200)
})

test('exclusive FX payment without subtotal or discount records USD gross on either entry path', async t => {
  for (const webhookFirst of [false, true]) {
    await t.test(webhookFirst ? 'webhook first' : 'success first', async sub => {
      const buyer = returningBuyer(sub)
      const order = buyer.checkout.order
      Object.assign(order, taxed, { fx_currency: 'PLN', fx_rate: 3.797, fx_amount: 3759 })
      delete order.sub_total
      delete order.discount_amount
      const logs = sub.mock.method(console, 'info', () => {})
      Object.assign(buyer.transaction, { currency: 'PLN', amount: 3759, amount_paid: 4135, tax_amount: 376, refunded_amount: null })
      const hook = () => notifyPurchase(buyer)
      for (const enter of webhookFirst ? [hook, buyer.visit] : [buyer.visit, hook]) {
        assert.equal((await enter()).status, 200)
        assertPayment(buyer, 1089, 'order.amount_paid')
      }
      assert.deepEqual(logs.mock.calls[0].arguments, ['creem.fx', {
        order_id: order.id, fx_currency: 'PLN', fx_rate: 3.797, fx_amount: 3759,
      }])
      const token = buyer.rows()[0].delivery_token
      const download = () => deliverCreemLiveAsset(new Request('https://local.invalid/'), buyer.env, token)
      assert.equal((await download()).status, 200)
      for (const [status, refunded_amount] of [['refunded', null], ['paid', 1], ['chargedBack', 0]]) {
        Object.assign(buyer.transaction, { status, refunded_amount })
        assert.equal((await buyer.visit()).status, 410)
        assert.equal((await download()).status, 410)
        assert.equal((await hook()).status, 422)
      }
      assert.equal(buyer.rows()[0].delivery_count, 1)
    })
  }
})

test('checkout discounts and a substituted configured product fail both paths', async t => {
  const buyer = returningBuyer(t)
  buyer.checkout.discount = { id: 'dis_example' }
  await rejectBoth(buyer, 202)
  delete buyer.checkout.discount
  buyer.checkout.product.id = 'prod_other'
  buyer.checkout.order.product = 'prod_other'
  buyer.env.CREEM_LIVE_PRODUCT_ID = 'prod_other'
  await rejectBoth(buyer, 202)
})

test('invalid totals, payment, units or product fail both paths before writing', async t => {
  const buyer = returningBuyer(t)
  const valid = structuredClone(buyer.checkout)
  for (const patch of [
    { amount: 1088, amount_paid: 1088 }, { sub_total: 989, amount: 1088, amount_paid: 1088 },
    { amount: undefined }, { amount: 1089.5, tax_amount: undefined }, { amount: Number.MAX_SAFE_INTEGER + 1 },
    { amount_paid: 989 }, { amount_paid: 1090 }, { amount_paid: 0 }, { amount_paid: '1089' },
    { amount_paid: undefined, amount_due: 0 }, { amount_paid: undefined, amount_due: 1090 },
    { tax_amount: -1, sub_total: undefined }, { tax_amount: 99.5, sub_total: undefined },
    { discount_amount: -1 }, { discount_amount: 0.5 }, { discount_amount: 100, amount_paid: 989 },
    { currency: 'EUR' }, { product: 'other' }, { product: undefined }, { id: '' }, { mode: 'test' },
  ]) {
    buyer.checkout.order = { ...valid.order, ...taxed, ...patch }
    await denied(buyer, 202)
    assert.equal((await notifyPurchase(buyer)).status, 422)
  }
  buyer.checkout.order = valid.order
  for (const units of [null, 0, 2, '1']) {
    buyer.checkout.units = units
    await denied(buyer, 202)
    assert.equal((await notifyPurchase(buyer)).status, 422)
  }
  assert.deepEqual(buyer.rows(), [])
  assert.deepEqual(buyer.events(), [])
})

test('taxed refunded return cannot recover a download', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, taxed)
  Object.assign(buyer.transaction, taxedTransaction)
  buyer.transaction.status = 'refunded'
  await denied(buyer, 410)
})

test('missing or inconsistent order breakdown rejects both paths without fallback', async t => {
  const buyer = returningBuyer(t)
  const valid = { ...buyer.checkout.order, ...taxed }
  Object.assign(buyer.transaction, taxedTransaction)
  for (const patch of [
    { sub_total: 989 }, { sub_total: null }, { tax_amount: undefined }, { amount: 1089 },
    { amount_paid: undefined }, { amount_paid: 989 }, { amount_due: undefined }, { amount_due: 1080 },
    { amount_due: 1080, amount_paid: 1080 }, { amount: 1088, amount_due: 1088, amount_paid: 1088 },
    { sub_total: undefined, amount: 990, amount_due: 990, amount_paid: 990 },
  ]) {
    buyer.checkout.order = { ...valid, ...patch }
    await rejectBoth(buyer, 202)
  }
})

test('discount reduces due, not total, and requires manual handling even above 990', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, { ...taxed, discount_amount: 9, amount: 990, amount_due: 1080, amount_paid: 1080 })
  await denied(buyer, 202)
  assert.equal((await notifyPurchase(buyer)).status, 422)
  assert.deepEqual(buyer.rows(), [])
  assert.deepEqual(buyer.events(), [])
})

test('only a matching one-time product qualifies on both paths', async t => {
  const buyer = returningBuyer(t)
  for (const patch of [{ billing_type: 'recurring' }, { id: undefined }, { currency: 'EUR' }, { tax_mode: 'inclusive' },
    { currency: undefined }, { tax_mode: undefined }]) {
    buyer.checkout.product = { ...purchase.object.product, ...patch }
    await denied(buyer, 202)
    assert.equal((await notifyPurchase(buyer)).status, 422)
  }
  assert.deepEqual(buyer.rows(), [])
  assert.deepEqual(buyer.events(), [])
})

async function rejectBoth(buyer, status) {
  await denied(buyer, status)
  assert.equal((await notifyPurchase(buyer)).status, 422)
  assert.deepEqual(buyer.rows(), [])
  assert.deepEqual(buyer.events(), [])
}

test('one-cent or unverifiable transactions never create entitlements', async t => {
  const buyer = returningBuyer(t)
  for (const tx of [{ amount: 1, amount_paid: 1 }, { amount: 990, amount_paid: 1 }, { amount: 989 },
    {}, { amount: 990, amount_paid: 0 }, { amount: 990.5 }, { amount: '990' }]) {
    buyer.upstream.transaction = () => Response.json({ ...buyer.transaction, amount: undefined, ...tx })
    await rejectBoth(buyer, 503)
  }
})

test('transaction amounts must match the order without adding tax twice', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, taxed)
  for (const patch of [{ amount: 1089 }, { tax_amount: 100 }, { amount_paid: 1188 }, { amount_paid: undefined },
    { amount: 1188, amount_paid: 1089 }, { amount_paid: null }]) {
    buyer.upstream.transaction = () => Response.json({ ...buyer.transaction, ...taxedTransaction, ...patch })
    await rejectBoth(buyer, 503)
  }
})

test('search checks the last transaction on the second page before either insert', async t => {
  const buyer = returningBuyer(t)
  delete buyer.checkout.order.transaction
  buyer.upstream.search = params => {
    const page = Number(params.get('page_number'))
    const items = page === 1 ? [buyer.transaction] : [
      { ...buyer.transaction, id: 'tran_second' }, { ...buyer.transaction, id: 'tran_last', amount: 1 },
    ]
    return Response.json({ items, pagination: { total_records: 3, total_pages: 2, current_page: page,
      prev_page: page === 1 ? null : 1, next_page: page === 1 ? 2 : null } })
  }
  await rejectBoth(buyer, 503)
})

test('discount ID alone blocks both paths even with no reported discount amount', async t => {
  const buyer = returningBuyer(t)
  delete buyer.checkout.order.discount_amount
  buyer.checkout.order.discount = 'dis_example'
  await rejectBoth(buyer, 202)
  buyer.checkout.order.discount_amount = 0
  await rejectBoth(buyer, 202)
})

test('missing units rejects both paths', async t => {
  const buyer = returningBuyer(t)
  delete buyer.checkout.units
  await rejectBoth(buyer, 202)
})

test('archived product remains deliverable after payment', async t => {
  const buyer = returningBuyer(t)
  buyer.checkout.product.status = 'archived'
  assert.equal((await notifyPurchase(buyer)).status, 200)
  assert.equal((await buyer.visit()).status, 200)
  assertPayment(buyer, 990, 'order.amount_paid')
  buyer.calls.length = 0
  assert.equal((await createCreemLiveCheckout(buyer.env)).status, 503)
  assert.deepEqual(buyer.calls, ['/v1/products?product_id=' + buyer.checkout.product.id])
})

test('late webhook payment conflict preserves download and skips email', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, taxed)
  Object.assign(buyer.transaction, taxedTransaction)
  assert.equal((await buyer.visit()).status, 200)
  const before = buyer.rows()
  Object.assign(buyer.checkout.order, { tax_amount: 90, amount: 990, amount_due: 1080, amount_paid: 1080 })
  Object.assign(buyer.transaction, { tax_amount: 90, amount_paid: 1080 })
  let emails = 0
  const request = await signed({ ...purchase, object: buyer.checkout })
  const response = await handleCreemLiveWebhook(request, buyer.env, async () => { emails++; return 'sent' }, '')
  assert.equal(response.status, 409)
  assert.equal(emails, 0)
  assert.deepEqual(buyer.rows(), before)
  Object.assign(buyer.checkout.order, taxed)
  Object.assign(buyer.transaction, taxedTransaction)
  const token = before[0].delivery_token
  const head = new Request('https://api.automiora.com/v1/creem-live/deliver/' + token, { method: 'HEAD' })
  assert.equal((await deliverCreemLiveAsset(head, buyer.env, token)).status, 200)
})

test('workerd rejects Creem redirects on success and signed completion without following or returning 503', async t => {
  const require = createRequire(import.meta.url)
  const { Miniflare, Response: RuntimeResponse } = createRequire(require.resolve('wrangler'))('miniflare')
  const source = readFileSync(new URL('../workers/automiora-api/src/creem-live.ts', import.meta.url), 'utf8')
  const calls = []
  const mf = new Miniflare({
    modules: true, compatibilityDate: '2026-04-01',
    bindings: Object.fromEntries(Object.entries(fixture().env).filter(([key]) => key.startsWith('CREEM_LIVE_'))),
    script: stripTypeScriptTypes(source).replaceAll('export ', '') + `
      export default { fetch(request, env) {
        return request.method === 'GET' ? creemLiveSuccess(request, env)
          : handleCreemLiveWebhook(request, env, async () => 'sent', '')
      } }
    `,
    outboundService(request) {
      calls.push(request.url)
      return new RuntimeResponse(null, { status: 302, headers: { Location: 'https://other.invalid/' } })
    },
  })
  t.after(() => mf.dispose())
  const page = await mf.dispatchFetch('https://local.invalid/success?checkout_id=ch_live_1')
  const hook = await signed(purchase)
  const completion = await mf.dispatchFetch(hook.url, { method: 'POST', headers: Object.fromEntries(hook.headers), body: await hook.text() })
  assert.deepEqual([page.status, completion.status], [502, 502])
  assert.doesNotMatch(await page.text(), /creem-live\/deliver/)
  assert.equal((await completion.json()).ok, false)
  assert.deepEqual(calls, ['https://api.creem.io/v1/checkouts?checkout_id=ch_live_1',
    'https://api.creem.io/v1/transactions?transaction_id=tran_example'])
})

test('saved links recheck remote refunds, chargebacks and outages without a webhook', async t => {
  const buyer = returningBuyer(t)
  assert.equal((await buyer.visit()).status, 200)
  const [row] = buyer.rows()
  const get = t.mock.method(buyer.env.ASSET_BUCKET, 'get')
  for (const [lookup, status] of [
    [() => Response.json({ ...buyer.transaction, status: 'refunded', refunded_amount: 990 }), 410],
    [() => Response.json({ ...buyer.transaction, status: 'chargedBack' }), 410],
    [() => new Response(null, { status: 500 }), 503],
    [() => { throw new DOMException('timeout', 'TimeoutError') }, 503],
    [() => Response.json({}), 503],
  ]) {
    buyer.upstream.transaction = lookup
    const page = await buyer.visit()
    assert.equal(page.status, status)
    const html = await page.text()
    assert.doesNotMatch(html, /creem-live\/deliver/)
    if (status === 410) assert.match(html, /refunded/)
    for (const method of ['HEAD', 'GET']) {
      const request = new Request('https://local.invalid/download', { method })
      assert.equal((await deliverCreemLiveAsset(request, buyer.env, row.delivery_token)).status, status)
    }
  }
  buyer.checkout.order.status = 'refunded'
  assert.equal((await buyer.visit()).status, 410)
  assert.equal((await deliverCreemLiveAsset(new Request('https://local.invalid/'), buyer.env, row.delivery_token)).status, 410)
  assert.equal(get.mock.callCount(), 0)
  assert.deepEqual(buyer.rows(), [row])
})

test('verification uses authenticated manual GETs with no body on both paths', async t => {
  const buyer = returningBuyer(t)
  assert.equal((await buyer.visit()).status, 200)
  assert.equal((await notifyPurchase(buyer)).status, 200)
  const tx = 'https://api.creem.io/v1/transactions?transaction_id=tran_example'
  assert.deepEqual(buyer.requests.map(r => r.url), ['https://api.creem.io/v1/checkouts?checkout_id=ch_live_1', tx, tx])
  for (const r of buyer.requests) {
    assert.equal(r.method, 'GET')
    assert.equal(r.body, null)
    assert.equal(r.redirect, 'manual')
    assert.equal(r.headers.get('x-api-key'), buyer.env.CREEM_LIVE_API_KEY)
  }
})

test('download stops after eight Creem reads including checkout and search without reading R2', async t => {
  const buyer = returningBuyer(t)
  assert.equal((await buyer.visit()).status, 200)
  const [row] = buyer.rows()
  const get = t.mock.method(buyer.env.ASSET_BUCKET, 'get')
  delete buyer.checkout.order.transaction
  buyer.calls.length = 0
  const items = Array.from({ length: 7 }, (_, i) => ({ ...buyer.transaction, id: 'tran_' + i }))
  buyer.upstream.search = () => Response.json({ items, pagination: {
    current_page: 1, total_pages: 1, total_records: items.length, prev_page: null, next_page: null,
  } })
  buyer.upstream.transaction = id => Response.json({ ...buyer.transaction, id })
  const result = await deliverCreemLiveAsset(new Request('https://local.invalid/'), buyer.env, row.delivery_token)
  assert.equal(result.status, 504)
  assert.match((await result.json()).error, /limit.*try again later/i)
  assert.equal(buyer.calls.length, 8)
  assert.equal(buyer.calls.at(-1), '/v1/transactions?transaction_id=tran_5')
  assert.equal(get.mock.callCount(), 0)
  assert.deepEqual(buyer.rows(), [row])
})

test('download shares one eight-second deadline across checkout and transaction before R2', async t => {
  const buyer = returningBuyer(t)
  assert.equal((await buyer.visit()).status, 200)
  const [row] = buyer.rows()
  const get = t.mock.method(buyer.env.ASSET_BUCKET, 'get')
  const clock = new AbortController()
  const timer = t.mock.method(AbortSignal, 'timeout', () => clock.signal)
  buyer.requests.length = 0
  buyer.upstream.transaction = () => {
    clock.abort()
    return new Promise(() => {})
  }
  const result = await deliverCreemLiveAsset(new Request('https://local.invalid/'), buyer.env, row.delivery_token)
  assert.equal(result.status, 504)
  assert.match((await result.json()).error, /limit.*try again later/i)
  assert.deepEqual(timer.mock.calls.map(c => c.arguments), [[8000]])
  assert.deepEqual(buyer.requests.map(r => r.signal.aborted), [true, true])
  assert.equal(get.mock.callCount(), 0)
  assert.deepEqual(buyer.rows(), [row])
})


test('summary and reconciliation exclude tax from revenue and retain gross collections', async t => {
  const buyer = returningBuyer(t)
  Object.assign(buyer.checkout.order, taxed)
  Object.assign(buyer.transaction, taxedTransaction)
  assert.equal((await buyer.visit()).status, 200)
  const summary = await (await creemLiveSummary(buyer.env)).json()
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname
    if (path === '/v1/products') return Response.json({ ...buyer.checkout.product, mode: 'prod' })
    const items = path === '/v1/transactions/search'
      ? [{ ...buyer.transaction, currency: 'PLN', amount: 3759, amount_paid: 4135, created_at: 1700000000 }] : []
    return Response.json({ items, pagination: { total_records: items.length, total_pages: items.length,
      current_page: 1, next_page: null, prev_page: null } })
  })
  const report = await (await creemLiveReconcile(buyer.env)).json()
  assert.equal(report.mismatch.paymentDifferences[0].currency, 'PLN')
  assert.deepEqual(report.mismatch.amountMismatches, [])
  for (const row of [summary.totals[0], report.d1.ordersByCurrency[0]]) {
    assert.equal(row.revenue_minor, 990)
    assert.equal(row.net_collected_minor, 1089)
  }
})

test('manual review distinguishes missing fields, discounts, inconsistent orders and unknown transactions', async t => {
  const buyer = returningBuyer(t)
  for (const [patch, pattern] of [
    [{ amount_paid: undefined }, /missing required order/i],
    [{ discount_amount: 1 }, /discount/i],
    [{ amount_due: 991 }, /order verification/i],
    [{}, /transaction/i],
  ]) {
    Object.assign(buyer.checkout.order, { amount_paid: 990, amount_due: 990, discount_amount: 0 }, patch)
    buyer.transaction.status = 'pending'
    assert.match(await (await buyer.visit()).text(), pattern)
    assert.match((await (await notifyPurchase(buyer)).json()).error, pattern)
    assert.deepEqual(buyer.rows(), [])
  }
})
