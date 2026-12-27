import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import {
  createCreemTestCheckout,
  handleCreemTestWebhook,
  deliverCreemTestAsset,
  creemTestSummary,
} from '../workers/automiora-api/src/creem-test.ts'
import worker from '../workers/automiora-api/src/index.ts'

const schema = readFileSync(new URL('../workers/automiora-api/schema.sql', import.meta.url), 'utf8')

function d1() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(schema)
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            run() {
              const result = sqlite.prepare(sql).run(...values)
              return Promise.resolve({ meta: { changes: Number(result.changes) } })
            },
            first() { return Promise.resolve(sqlite.prepare(sql).get(...values) ?? null) },
            all() { return Promise.resolve({ results: sqlite.prepare(sql).all(...values) }) },
            execute() { return sqlite.prepare(sql).run(...values) },
          }
        },
        all() { return Promise.resolve({ results: sqlite.prepare(sql).all() }) },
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
  return { db, sqlite }
}

async function signed(event, secret = 'test-webhook-secret') {
  const body = JSON.stringify(event)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
  const signature = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return new Request('https://sandbox.example/v1/creem-test/webhook', {
    method: 'POST', headers: { 'creem-signature': signature }, body,
  })
}

function fixture() {
  const { db, sqlite } = d1()
  const env = {
    DB: db,
    ASSET_BUCKET: { async get(key) {
      assert.equal(key, env.CREEM_TEST_R2_OBJECT_KEY)
      return { size: 4, body: 'pack' }
    } },
    CREEM_TEST_API_KEY: 'test-api-key',
    CREEM_TEST_WEBHOOK_SECRET: 'test-webhook-secret',
    CREEM_TEST_PRODUCT_ID: 'prod_testpack',
    CREEM_TEST_R2_OBJECT_KEY: 'test-products/saas-demo-planning-pack.md',
    CREEM_TEST_ASSET_SLUG: 'saas-demo-planning-pack',
    CREEM_TEST_SUCCESS_URL: 'https://automiora.com/templates/',
  }
  return { env, sqlite }
}

const purchase = {
  id: 'evt_purchase_1', eventType: 'checkout.completed', object: {
    id: 'ch_test_1', status: 'completed', mode: 'test', request_id: 'automiora_test_1',
    order: { id: 'ord_test_1', product: 'prod_testpack', amount: 100, currency: 'USD', status: 'paid' },
    product: { id: 'prod_testpack', billing_type: 'onetime' }, customer: { email: 'synthetic@example.test' },
  },
}

test('Test Mode checkout uses only the test API and rejects live-mode responses', async () => {
  const { env } = fixture()
  const originalFetch = globalThis.fetch
  const called = []
  globalThis.fetch = async (url, options) => {
    called.push({ url, body: JSON.parse(options.body) })
    return Response.json({ id: 'ch_test_1', mode: 'test', checkout_url: 'https://checkout.creem.io/ch_test_1' })
  }
  try {
    const result = await createCreemTestCheckout(env)
    assert.equal(result.status, 200)
    assert.equal(called[0].url, 'https://test-api.creem.io/v1/checkouts')
    assert.equal(called[0].body.product_id, 'prod_testpack')
    assert.match(called[0].body.request_id, /^automiora_test_/)
    globalThis.fetch = async () => Response.json({ id: 'ch_test_2', mode: 'test', checkout_url: 'https://creem.io/test/checkout/ch_test_2' })
    assert.equal((await createCreemTestCheckout(env)).status, 200)
    globalThis.fetch = async () => Response.json({ id: 'ch_test_2', mode: 'test', checkout_url: 'https://www.creem.io/test/checkout/ch_test_2' })
    assert.equal((await createCreemTestCheckout(env)).status, 200)
    globalThis.fetch = async () => Response.json({ id: 'ch_test_2', mode: 'test', checkout_url: 'https://creem.io/test/checkout/prod_testpack/ch_test_2' })
    assert.equal((await createCreemTestCheckout(env)).status, 200)
    globalThis.fetch = async () => Response.json({ id: 'ch_test_2', mode: 'test', checkout_url: 'https://www.creem.io/test/checkout/prod_testpack/ch_test_2' })
    assert.equal((await createCreemTestCheckout(env)).status, 200)
    globalThis.fetch = async () => Response.json({ id: 'ch_test_2', mode: 'test', product: 'prod_other', checkout_url: 'https://creem.io/test/checkout/prod_testpack/ch_test_2' })
    assert.equal((await createCreemTestCheckout(env)).status, 502)
    for (const unsafe of [
      'https://creem.io.evil.test/test/checkout/ch_test_2',
      'https://creem.io/other/ch_test_2',
      'https://creem.io/test/checkout/ch_test_2?next=https://evil.test',
      'http://creem.io/test/checkout/ch_test_2',
      'https://creem.io/test/checkout/prod_other/ch_test_2',
      'https://creem.io/test/checkout/prod_testpack/ch_other_2',
      'https://creem.io/test/checkout/prod_testpack/ch_test_2/extra',
    ]) {
      globalThis.fetch = async () => Response.json({ id: 'ch_test_2', mode: 'test', checkout_url: unsafe })
      assert.equal((await createCreemTestCheckout(env)).status, 502)
    }
    globalThis.fetch = async () => Response.json({ id: 'ch_live_1', mode: 'prod', checkout_url: 'https://checkout.creem.io/ch_live_1' })
    assert.equal((await createCreemTestCheckout(env)).status, 502)
  } finally { globalThis.fetch = originalFetch }
})

test('test checkout is ops-protected and unconfigured production binding fails closed', async () => {
  const { env } = fixture()
  env.OPS_API_TOKEN = 'synthetic-ops-token'
  assert.equal((await worker.fetch(new Request('https://sandbox.example/v1/ops/creem-test/checkouts', { method: 'POST' }), env)).status, 401)
  const withoutTestConfig = { ...env, CREEM_TEST_API_KEY: undefined }
  assert.equal((await worker.fetch(new Request('https://sandbox.example/v1/ops/creem-test/checkouts', {
    method: 'POST', headers: { Authorization: 'Bearer synthetic-ops-token' },
  }), withoutTestConfig)).status, 503)
  assert.equal((await worker.fetch(new Request('https://sandbox.example/v1/creem-test/deliver/synthetic'), withoutTestConfig)).status, 503)
  const success = await worker.fetch(new Request('https://sandbox.example/v1/creem-test/success?checkout_id=synthetic!'), env)
  assert.equal(success.status, 400)
  assert.doesNotMatch(await success.text(), /checkout_id|synthetic/)
  const isolated = { ...env, CREEM_TEST_ONLY: 'true' }
  assert.equal((await worker.fetch(new Request('https://sandbox.example/v1/asset-leads', { method: 'POST' }), isolated)).status, 404)
  assert.equal((await worker.fetch(new Request('https://sandbox.example/v1/ops/summary'), isolated)).status, 404)
})

test('signed purchase grants one token, duplicate callback does not resend, refund reconciles and revokes', async () => {
  const { env, sqlite } = fixture()
  let emails = 0
  const send = async () => { emails += 1; return 'sent' }
  const base = 'https://sandbox.example'
  const bad = await handleCreemTestWebhook(new Request(`${base}/v1/creem-test/webhook`, {
    method: 'POST', headers: { 'creem-signature': '0'.repeat(64) }, body: JSON.stringify(purchase),
  }), env, send, base)
  assert.equal(bad.status, 401)
  assert.equal(sqlite.prepare('select count(*) as n from creem_test_orders').get().n, 0)
  const livePurchase = structuredClone(purchase)
  livePurchase.object.mode = 'prod'
  assert.equal((await handleCreemTestWebhook(await signed(livePurchase), env, send, base)).status, 422)
  assert.equal((await handleCreemTestWebhook(await signed(purchase), env, send, base)).status, 200)
  const first = sqlite.prepare('select delivery_token from creem_test_orders').get().delivery_token
  assert.equal((await handleCreemTestWebhook(await signed(purchase), env, send, base)).status, 200)
  assert.equal(sqlite.prepare('select count(*) as n from creem_test_orders').get().n, 1)
  assert.equal(sqlite.prepare('select delivery_token from creem_test_orders').get().delivery_token, first)
  assert.equal(emails, 1)
  const checkoutFetch = globalThis.fetch
  globalThis.fetch = async url => {
    assert.match(url, /^https:\/\/test-api\.creem\.io\/v1\/checkouts\?checkout_id=ch_test_[12]$/)
    const checkoutId = new URL(url).searchParams.get('checkout_id')
    return Response.json({ id: checkoutId, mode: 'test', status: 'completed',
      product: { id: 'prod_testpack' }, order: { id: checkoutId === 'ch_test_1' ? 'ord_test_1' : 'ord_test_2', status: 'paid' } })
  }
  try {
    const success = await worker.fetch(new Request(`${base}/v1/creem-test/success?session=ch_test_1`), env)
    assert.equal(success.status, 200)
    assert.match(await success.text(), new RegExp(`/v1/creem-test/deliver/${first}`))
    const natural = await worker.fetch(new Request(`${base}/v1/creem-test/success?checkout_id=ch_test_1`), env)
    assert.equal(natural.status, 200)
    assert.match(await natural.text(), new RegExp(`/v1/creem-test/deliver/${first}`))
    const oldConfiguredReturn = await worker.fetch(new Request(`${base}/v1/creem-test/success?session=%7Bcheckout_id%7D&checkout_id=ch_test_1`), env)
    assert.match(await oldConfiguredReturn.text(), new RegExp(`/v1/creem-test/deliver/${first}`))
    const conflicting = await worker.fetch(new Request(`${base}/v1/creem-test/success?checkout_id=ch_test_1&session=ch_other_1`), env)
    assert.doesNotMatch(await conflicting.text(), /Download test planning pack/)
    const missingOrder = await worker.fetch(new Request(`${base}/v1/creem-test/success?checkout_id=ch_test_2`), env)
    assert.doesNotMatch(await missingOrder.text(), /Download test planning pack/)
  } finally { globalThis.fetch = checkoutFetch }
  const reusedEvent = structuredClone(purchase)
  reusedEvent.object.id = 'ch_test_2'
  reusedEvent.object.order.id = 'ord_test_2'
  assert.equal((await handleCreemTestWebhook(await signed(reusedEvent), env, send, base)).status, 409)
  assert.equal(sqlite.prepare('select count(*) as n from creem_test_orders').get().n, 1)
  const head = await deliverCreemTestAsset(new Request(`${base}/v1/creem-test/deliver/${first}`, { method: 'HEAD' }), env, first)
  assert.equal(head.status, 200)
  assert.equal(sqlite.prepare('select delivery_count from creem_test_orders').get().delivery_count, 0)
  assert.equal((await deliverCreemTestAsset(new Request(`${base}/v1/creem-test/deliver/${first}`), env, first)).status, 200)
  assert.equal(sqlite.prepare('select delivery_count from creem_test_orders').get().delivery_count, 1)

  const originalFetch = globalThis.fetch
  globalThis.fetch = async url => {
    assert.match(url, /^https:\/\/test-api\.creem\.io\/v1\/transactions\?/)
    return Response.json({ id: 'tran_test_1', mode: 'test', order: 'ord_test_1', currency: 'USD' })
  }
  try {
    const refund = { id: 'evt_refund_1', eventType: 'refund.created', object: {
      id: 'ref_test_1', status: 'succeeded', refund_amount: 100, refund_currency: 'USD', transaction: { id: 'tran_test_1' },
    } }
    assert.equal((await handleCreemTestWebhook(await signed(refund), env, send, base)).status, 200)
    assert.equal((await handleCreemTestWebhook(await signed(refund), env, send, base)).status, 200)
    assert.equal(sqlite.prepare('select count(*) as n from creem_test_refunds').get().n, 1)
    const conflictingRefund = structuredClone(refund)
    conflictingRefund.object.refund_amount = 50
    assert.equal((await handleCreemTestWebhook(await signed(conflictingRefund), env, send, base)).status, 409)
    assert.equal(sqlite.prepare('select status from creem_test_orders').get().status, 'refunded')
    assert.equal(sqlite.prepare('select count(*) as n from commercial_events').get().n, 0)
    assert.equal((await deliverCreemTestAsset(new Request(`${base}/v1/creem-test/deliver/${first}`), env, first)).status, 410)
    const summary = await (await creemTestSummary(env)).json()
    assert.deepEqual(summary.totals.map(({ paid_minor, refunded_minor, net_minor }) => ({ paid_minor, refunded_minor, net_minor })),
      [{ paid_minor: 100, refunded_minor: 100, net_minor: 0 }])
    globalThis.fetch = async () => Response.json({ id: 'ch_test_1', mode: 'test', status: 'completed',
      product: { id: 'prod_testpack' }, order: { id: 'ord_test_1', status: 'paid' } })
    assert.equal((await worker.fetch(new Request(`${base}/v1/creem-test/success?session=ch_test_1`), env)).status, 410)
  } finally { globalThis.fetch = originalFetch }
})

test('ZIP delivery uses the configured test object name and MIME on HEAD and GET', async () => {
  const { env, sqlite } = fixture()
  env.CREEM_TEST_R2_OBJECT_KEY = 'test-products/Automiora-SaaS-Demo-Planning-Kit-v1-Sample.zip'
  assert.equal((await handleCreemTestWebhook(await signed(purchase), env, async () => 'not_configured', 'https://sandbox.example')).status, 200)
  const token = sqlite.prepare('select delivery_token from creem_test_orders').get().delivery_token
  for (const method of ['HEAD', 'GET']) {
    const result = await deliverCreemTestAsset(new Request(`https://sandbox.example/v1/creem-test/deliver/${token}`, { method }), env, token)
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('content-type'), 'application/zip')
    assert.equal(result.headers.get('content-disposition'), 'attachment; filename="Automiora-SaaS-Demo-Planning-Kit-v1-Sample.zip"')
  }
})

test('without email provider, signed webhook records fulfillment for the verified success page', async () => {
  const { env, sqlite } = fixture()
  const result = await handleCreemTestWebhook(await signed(purchase), env, async () => 'not_configured', 'https://sandbox.example')
  assert.equal(result.status, 200)
  assert.equal(sqlite.prepare('select email_status from creem_test_orders').get().email_status, 'not_configured')
})
