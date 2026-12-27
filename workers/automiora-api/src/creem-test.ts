// This integration is deliberately limited to Creem Test Mode and an isolated ledger.
const CREEM_TEST_API = 'https://test-api.creem.io'
const ID_RE = /^[a-zA-Z0-9_-]{3,100}$/
const DOWNLOAD_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,160}\.(?:md|zip)$/i

export type CreemTestEnv = {
  DB: D1Database
  ASSET_BUCKET: R2Bucket
  CREEM_TEST_API_KEY?: string
  CREEM_TEST_WEBHOOK_SECRET?: string
  CREEM_TEST_PRODUCT_ID?: string
  CREEM_TEST_R2_OBJECT_KEY?: string
  CREEM_TEST_ASSET_SLUG?: string
  CREEM_TEST_SUCCESS_URL?: string
}

type RecordValue = Record<string, unknown>
type DeliverySender = (email: string, deliveryUrl: string, expiresAt: string) => Promise<'sent' | 'not_configured' | 'error'>

function record(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
}

function id(value: unknown): string {
  return typeof value === 'string' && ID_RE.test(value) ? value : ''
}

function positiveMinor(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
}

function trustedCheckoutUrl(url: URL, productId: string, checkoutId: string): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return false
  if (url.hostname === 'checkout.creem.io') return url.pathname === `/${checkoutId}`
  if (url.hostname === 'creem.io' || url.hostname === 'www.creem.io') {
    return url.pathname === `/test/checkout/${checkoutId}` ||
      url.pathname === `/test/checkout/${productId}/${checkoutId}`
  }
  return false
}

function response(body: RecordValue, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function configured(env: CreemTestEnv): boolean {
  return Boolean(
    env.CREEM_TEST_API_KEY && env.CREEM_TEST_WEBHOOK_SECRET &&
    id(env.CREEM_TEST_PRODUCT_ID) && !env.CREEM_TEST_PRODUCT_ID?.startsWith('REPLACE_') && env.CREEM_TEST_R2_OBJECT_KEY &&
    id(env.CREEM_TEST_ASSET_SLUG),
  )
}

export async function verifyCreemSignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!secret || !header || !/^[0-9a-f]{64}$/i.test(header)) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)))
  const supplied = Uint8Array.from(header.match(/../g) ?? [], byte => Number.parseInt(byte, 16))
  let mismatch = 0
  for (let index = 0; index < expected.length; index += 1) mismatch |= expected[index] ^ supplied[index]
  return mismatch === 0
}

export async function createCreemTestCheckout(env: CreemTestEnv): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Test checkout is unavailable.' }, 503)
  const successUrl = env.CREEM_TEST_SUCCESS_URL ?? ''
  if (!/^https:\/\//.test(successUrl)) return response({ ok: false, error: 'Test checkout return URL is unavailable.' }, 503)
  const requestId = `automiora_test_${crypto.randomUUID()}`
  const upstream = await fetch(`${CREEM_TEST_API}/v1/checkouts`, {
    method: 'POST',
    headers: { 'x-api-key': env.CREEM_TEST_API_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      product_id: env.CREEM_TEST_PRODUCT_ID,
      request_id: requestId,
      success_url: successUrl,
      metadata: { source: 'automiora_test_mode' },
    }),
  })
  if (!upstream.ok) return response({ ok: false, error: 'Test checkout provider unavailable.' }, 502)
  const checkout = record(await upstream.json())
  let checkoutUrl: URL
  try { checkoutUrl = new URL(String(checkout.checkout_url ?? '')) } catch { return response({ ok: false, error: 'Invalid test checkout response.' }, 502) }
  const checkoutId = id(checkout.id)
  const returnedProductId = id(typeof checkout.product === 'string' ? checkout.product : record(checkout.product).id)
  if (checkout.mode !== 'test' || !checkoutId ||
      (returnedProductId && returnedProductId !== env.CREEM_TEST_PRODUCT_ID) ||
      !trustedCheckoutUrl(checkoutUrl, env.CREEM_TEST_PRODUCT_ID!, checkoutId)) {
    return response({ ok: false, error: 'Invalid test checkout response.' }, 502)
  }
  return response({ ok: true, mode: 'test', checkoutId: checkout.id, checkoutUrl: checkoutUrl.href })
}

function successPage(message: string, deliveryUrl?: string, status = 200): Response {
  const link = deliveryUrl ? `<p><a href="${deliveryUrl}">Download test planning pack</a></p>` : ''
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test checkout</title><main><h1>Test checkout</h1><p>${message}</p>${link}</main></html>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
  })
}

export async function creemTestSuccess(request: Request, env: CreemTestEnv): Promise<Response> {
  if (!configured(env)) return successPage('Test checkout is unavailable.', undefined, 503)
  const params = new URL(request.url).searchParams
  const official = params.getAll('checkout_id')
  const legacy = params.getAll('session')
  const legacyReference = legacy[0] === '{checkout_id}' && official.length ? official[0] : legacy[0]
  if (official.length > 1 || legacy.length > 1 ||
      (official.length && !id(official[0])) || (legacy.length && !id(legacyReference)) ||
      (official.length && legacy.length && official[0] !== legacyReference)) {
    return successPage('Invalid test checkout reference.', undefined, 400)
  }
  const checkoutId = id(official[0] ?? legacy[0])
  if (!checkoutId) return successPage('Your sandbox checkout is complete. Your test download will be available when payment is confirmed.')
  const upstream = await fetch(`${CREEM_TEST_API}/v1/checkouts?checkout_id=${encodeURIComponent(checkoutId)}`, {
    headers: { 'x-api-key': env.CREEM_TEST_API_KEY! },
  })
  if (!upstream.ok) return successPage('Test payment verification is temporarily unavailable.', undefined, 503)
  const checkout = record(await upstream.json())
  const order = record(checkout.order)
  const product = record(checkout.product)
  const productId = id(product.id || checkout.product)
  if (checkout.id !== checkoutId || checkout.mode !== 'test' || checkout.status !== 'completed' ||
      order.status !== 'paid' || productId !== env.CREEM_TEST_PRODUCT_ID) {
    return successPage('Test payment is not complete yet.', undefined, 202)
  }
  const saved = await env.DB.prepare('select order_id, product_id, status, delivery_token from creem_test_orders where checkout_id = ?')
    .bind(checkoutId).first<{ order_id: string, product_id: string, status: string, delivery_token: string }>()
  if (!saved || saved.order_id !== id(order.id) || saved.product_id !== productId) {
    return successPage('Test payment is being processed. Refresh this page shortly.', undefined, 202)
  }
  if (saved.status === 'refunded') return successPage('This test purchase has been refunded.', undefined, 410)
  return successPage('Your sandbox payment is confirmed.', `${new URL(request.url).origin}/v1/creem-test/deliver/${saved.delivery_token}`)
}

export async function handleCreemTestWebhook(
  request: Request,
  env: CreemTestEnv,
  sendDelivery: DeliverySender,
  deliveryBaseUrl: string,
): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Test webhook is unavailable.' }, 503)
  const raw = await request.text()
  if (raw.length > 250_000 || !await verifyCreemSignature(raw, request.headers.get('creem-signature'), env.CREEM_TEST_WEBHOOK_SECRET!)) {
    return response({ ok: false, error: 'Unauthorized.' }, 401)
  }
  let event: RecordValue
  try { event = record(JSON.parse(raw)) } catch { return response({ ok: false, error: 'Invalid event.' }, 400) }
  const eventId = id(event.id)
  if (!eventId) return response({ ok: false, error: 'Invalid event.' }, 400)
  if (event.eventType === 'checkout.completed') return completeCheckout(event, env, sendDelivery, deliveryBaseUrl)
  if (event.eventType === 'refund.created') return recordRefund(event, env)
  return response({ ok: true, ignored: true })
}

async function completeCheckout(event: RecordValue, env: CreemTestEnv, sendDelivery: DeliverySender, deliveryBaseUrl: string): Promise<Response> {
  const checkout = record(event.object)
  const order = record(checkout.order)
  const product = record(checkout.product)
  const customer = record(checkout.customer)
  const checkoutId = id(checkout.id)
  const orderId = id(order.id)
  const productId = id(product.id || order.product)
  const orderProductId = id(order.product)
  const email = typeof customer.email === 'string' ? customer.email.trim().toLowerCase() : ''
  const currency = typeof order.currency === 'string' ? order.currency.toUpperCase() : ''
  const amountPaid = positiveMinor(order.amount_paid)
  const paidMinor = amountPaid || positiveMinor(order.amount)
  const paidSource = amountPaid ? 'order.amount_paid' : 'order.amount'
  if (checkout.mode !== 'test' || checkout.status !== 'completed' || order.status !== 'paid' ||
      product.billing_type !== 'onetime' ||
      !checkoutId || !orderId || productId !== env.CREEM_TEST_PRODUCT_ID ||
      (orderProductId && orderProductId !== productId) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[A-Z]{3}$/.test(currency) || !paidMinor) {
    return response({ ok: false, error: 'Invalid test purchase.' }, 422)
  }
  const now = new Date().toISOString()
  const token = crypto.randomUUID().replaceAll('-', '')
  try {
    await env.DB.batch([
      env.DB.prepare('insert or ignore into creem_test_events (event_id, event_type, object_id, created_at) values (?, ?, ?, ?)')
        .bind(event.id, 'checkout.completed', checkoutId, now),
      env.DB.prepare(`insert or ignore into creem_test_orders
        (checkout_id, order_id, request_id, product_id, customer_email, currency, paid_minor, paid_source,
         delivery_token, r2_object_key, asset_slug, created_at, updated_at)
        select ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        where exists (select 1 from creem_test_events where event_id = ? and event_type = 'checkout.completed' and object_id = ?)`)
        .bind(checkoutId, orderId, id(checkout.request_id) || null, productId, email, currency, paidMinor, paidSource,
          token, env.CREEM_TEST_R2_OBJECT_KEY, env.CREEM_TEST_ASSET_SLUG, now, now, event.id, checkoutId),
    ])
  } catch { return response({ ok: false, error: 'Test order storage unavailable.' }, 503) }
  const saved = await env.DB.prepare('select * from creem_test_orders where checkout_id = ?').bind(checkoutId).first<Record<string, string | number>>()
  if (!saved || saved.order_id !== orderId || saved.product_id !== productId || saved.currency !== currency || saved.paid_minor !== paidMinor) {
    return response({ ok: false, error: 'Test order conflict.' }, 409)
  }
  // Claim email once; duplicate webhooks retain the original entitlement token.
  const claim = await env.DB.prepare("update creem_test_orders set email_status = 'dispatching' where checkout_id = ? and email_status in ('pending', 'error', 'not_configured')")
    .bind(checkoutId).run()
  if (claim.meta.changes) {
    const deliveryUrl = `${deliveryBaseUrl}/v1/creem-test/deliver/${saved.delivery_token}`
    let status: 'sent' | 'not_configured' | 'error' = 'error'
    try { status = await sendDelivery(email, deliveryUrl, 'No automatic expiry') } catch { /* Retry on next webhook. */ }
    await env.DB.prepare('update creem_test_orders set email_status = ?, updated_at = ? where checkout_id = ?')
      .bind(status === 'sent' ? 'sent' : status === 'not_configured' ? 'not_configured' : 'error', new Date().toISOString(), checkoutId).run()
    if (status === 'error') return response({ ok: false, error: 'Test delivery email pending.' }, 503)
  }
  return response({ ok: true, duplicate: !claim.meta.changes })
}

async function recordRefund(event: RecordValue, env: CreemTestEnv): Promise<Response> {
  const refund = record(event.object)
  const transaction = record(refund.transaction)
  const refundId = id(refund.id)
  const transactionId = id(transaction.id)
  const amount = positiveMinor(refund.refund_amount)
  const currency = typeof refund.refund_currency === 'string' ? refund.refund_currency.toUpperCase() : ''
  if (!refundId || !transactionId || refund.status !== 'succeeded' || !amount || !/^[A-Z]{3}$/.test(currency)) {
    return response({ ok: false, error: 'Invalid test refund.' }, 422)
  }
  const upstream = await fetch(`${CREEM_TEST_API}/v1/transactions?transaction_id=${encodeURIComponent(transactionId)}`, {
    headers: { 'x-api-key': env.CREEM_TEST_API_KEY! },
  })
  if (!upstream.ok) return response({ ok: false, error: 'Test transaction lookup unavailable.' }, 503)
  const verified = record(await upstream.json())
  const orderId = id(verified.order)
  if (verified.mode !== 'test' || verified.id !== transactionId || verified.currency !== currency || !orderId) {
    return response({ ok: false, error: 'Test transaction mismatch.' }, 422)
  }
  const order = await env.DB.prepare('select checkout_id, paid_minor, currency from creem_test_orders where order_id = ?')
    .bind(orderId).first<{ checkout_id: string, paid_minor: number, currency: string }>()
  if (!order) return response({ ok: false, error: 'Test order not yet recorded.' }, 503)
  if (order.currency !== currency) return response({ ok: false, error: 'Test refund currency mismatch.' }, 422)
  const existing = await env.DB.prepare('select checkout_id, transaction_id, amount_minor, currency from creem_test_refunds where refund_id = ?')
    .bind(refundId).first<{ checkout_id: string, transaction_id: string, amount_minor: number, currency: string }>()
  if (existing && (existing.checkout_id !== order.checkout_id || existing.transaction_id !== transactionId || existing.amount_minor !== amount || existing.currency !== currency)) {
    return response({ ok: false, error: 'Test refund conflict.' }, 409)
  }
  const now = new Date().toISOString()
  try {
    await env.DB.batch([
      env.DB.prepare('insert or ignore into creem_test_events (event_id, event_type, object_id, created_at) values (?, ?, ?, ?)')
        .bind(event.id, 'refund.created', refundId, now),
      env.DB.prepare(`insert or ignore into creem_test_refunds
        (refund_id, event_id, checkout_id, transaction_id, amount_minor, currency, created_at)
        select ?, ?, ?, ?, ?, ?, ?
        where exists (select 1 from creem_test_events where event_id = ? and event_type = 'refund.created' and object_id = ?)`)
        .bind(refundId, event.id, order.checkout_id, transactionId, amount, currency, now, event.id, refundId),
      env.DB.prepare(`update creem_test_orders set refunded_minor =
        (select coalesce(sum(amount_minor), 0) from creem_test_refunds where checkout_id = ?), updated_at = ? where checkout_id = ?`)
        .bind(order.checkout_id, now, order.checkout_id),
      env.DB.prepare("update creem_test_orders set status = case when refunded_minor >= paid_minor then 'refunded' when refunded_minor > 0 then 'partially_refunded' else 'paid' end where checkout_id = ?")
        .bind(order.checkout_id),
    ])
  } catch { return response({ ok: false, error: 'Test refund storage unavailable.' }, 503) }
  const recorded = await env.DB.prepare('select checkout_id, transaction_id, amount_minor, currency from creem_test_refunds where refund_id = ?')
    .bind(refundId).first<{ checkout_id: string, transaction_id: string, amount_minor: number, currency: string }>()
  if (!recorded || recorded.checkout_id !== order.checkout_id || recorded.transaction_id !== transactionId || recorded.amount_minor !== amount || recorded.currency !== currency) {
    return response({ ok: false, error: 'Test refund conflict.' }, 409)
  }
  return response({ ok: true })
}

export async function deliverCreemTestAsset(request: Request, env: CreemTestEnv, token: string): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Test delivery is unavailable.' }, 503)
  const order = await env.DB.prepare('select checkout_id, r2_object_key, asset_slug, status from creem_test_orders where delivery_token = ?')
    .bind(token).first<{ checkout_id: string, r2_object_key: string, asset_slug: string, status: string }>()
  if (!order) return response({ ok: false, error: 'Delivery token not found.' }, 404)
  if (order.status === 'refunded') return response({ ok: false, error: 'Test entitlement refunded.' }, 410)
  const fileName = order.r2_object_key.split('/').at(-1) ?? ''
  if (!DOWNLOAD_NAME_RE.test(fileName)) return response({ ok: false, error: 'Test asset metadata is invalid.' }, 503)
  const object = await env.ASSET_BUCKET.get(order.r2_object_key)
  if (!object) return response({ ok: false, error: 'Test asset unavailable.' }, 503)
  const contentType = fileName.toLowerCase().endsWith('.zip') ? 'application/zip' : 'text/markdown; charset=utf-8'
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${fileName}"`, 'Content-Length': String(object.size) })
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
  await env.DB.prepare("update creem_test_orders set delivery_count = delivery_count + 1, delivered_at = coalesce(delivered_at, ?) where checkout_id = ?")
    .bind(new Date().toISOString(), order.checkout_id).run()
  return new Response(object.body, { status: 200, headers })
}

export async function creemTestSummary(env: CreemTestEnv): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Test ledger is unavailable.' }, 503)
  const rows = await env.DB.prepare('select currency, count(*) as orders, sum(paid_minor) as paid_minor, sum(refunded_minor) as refunded_minor, sum(delivery_count) as deliveries from creem_test_orders group by currency').all()
  return response({ ok: true, mode: 'test', totals: rows.results.map(row => ({ ...row, net_minor: Number(row.paid_minor) - Number(row.refunded_minor) })) })
}
