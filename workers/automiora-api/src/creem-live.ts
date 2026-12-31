// Candidate production integration. It remains disabled until merchant launch.
const CREEM_LIVE_API = 'https://api.creem.io'
export const PLANNING_KIT_PRICE_MINOR = 990
const PLANNING_KIT_PRODUCT_ID = 'prod_1TLXNR4MKC6Xr3lRSoRHsi'
const ID_RE = /^[a-zA-Z0-9_-]{3,100}$/
const DOWNLOAD_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,160}\.(?:md|zip)$/i
// The webhook path and the self-heal path must accept exactly the same customer address.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// TransactionStatus is the official enum. An unknown state cannot clear the refund check.
const TRANSACTION_STATUSES = new Set(['pending', 'paid', 'refunded', 'partialRefund', 'chargedBack', 'uncollectible', 'declined', 'canceled', 'void'])
const REFUNDED_TRANSACTION_STATUSES = new Set(['refunded', 'partialRefund', 'chargedBack'])
const TRANSACTION_PAGE_SIZE = 50
const MAX_TRANSACTION_PAGES = 20

export type CreemLiveEnv = {
  DB: D1Database
  ASSET_BUCKET: R2Bucket
  CREEM_LIVE_API_KEY?: string
  CREEM_LIVE_WEBHOOK_SECRET?: string
  CREEM_LIVE_PRODUCT_ID?: string
  CREEM_LIVE_R2_OBJECT_KEY?: string
  CREEM_LIVE_ASSET_SLUG?: string
  CREEM_LIVE_SUCCESS_URL?: string
  CREEM_LIVE_ENABLED?: string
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

function checkoutRevoked(checkout: RecordValue, checkoutId: string) {
  const order = record(checkout.order)
  return checkout.id === checkoutId && checkout.mode === 'prod' && order.mode === 'prod' &&
    typeof order.status === 'string' && REFUNDED_TRANSACTION_STATUSES.has(order.status)
}

function discounted(checkout: RecordValue, order: RecordValue) {
  return (order.discount_amount !== undefined && order.discount_amount !== 0) || checkout.discount != null ||
    (order.discount != null && order.discount !== '')
}

function orderProblem(checkout: RecordValue) {
  if (checkout.status === 'pending') return 'Payment is not complete yet.'
  const order = record(checkout.order)
  const product = record(checkout.product)
  if (discounted(checkout, order)) return 'Discounted order requires manual review.'
  if ([checkout.id, checkout.mode, checkout.status, checkout.units, order.id, order.mode, order.status,
    order.product, order.currency, order.amount, order.tax_amount, order.amount_due, order.amount_paid,
    product.id, product.price, product.currency, product.tax_mode, product.billing_type].some(v => v == null)) {
    return 'Missing required order details. Please contact support for manual review.'
  }
  if (order.status === 'pending') return 'Payment is not complete yet.'
  return 'Order verification failed. Please contact support for manual review.'
}

function verifiedPayment(checkout: RecordValue, checkoutId: string, env: CreemLiveEnv) {
  const product = record(checkout.product)
  const order = record(checkout.order)
  const orderId = id(order.id)
  const productId = id(product.id)
  if (!checkoutId || checkout.id !== checkoutId || checkout.mode !== 'prod' ||
      checkout.status !== 'completed' || checkout.units !== 1 ||
      !orderId || order.mode !== 'prod' || order.status !== 'paid' || order.currency !== 'USD' ||
      productId !== PLANNING_KIT_PRODUCT_ID || productId !== env.CREEM_LIVE_PRODUCT_ID || order.product !== productId ||
      product.currency !== 'USD' || product.tax_mode !== 'exclusive' ||
      product.price !== PLANNING_KIT_PRICE_MINOR || product.billing_type !== 'onetime') return null

  const tax = order.tax_amount
  const amount = positiveMinor(order.amount)
  const paidMinor = positiveMinor(order.amount_paid)
  // Exclusive pricing keeps amount pre-tax even when the buyer pays in another currency.
  if (amount !== PLANNING_KIT_PRICE_MINOR || (order.sub_total !== undefined && order.sub_total !== amount) ||
      typeof tax !== 'number' || !Number.isSafeInteger(tax) || tax < 0 ||
      discounted(checkout, order) ||
      order.amount_due !== amount + tax ||
      paidMinor !== order.amount_due || paidMinor < PLANNING_KIT_PRICE_MINOR) return null
  if (order.fx_currency != null || order.fx_rate != null || order.fx_amount != null) {
    console.info('creem.fx', {
      order_id: orderId,
      fx_currency: typeof order.fx_currency === 'string' && /^[A-Z]{3}$/.test(order.fx_currency) ? order.fx_currency : null,
      fx_rate: Number.isFinite(order.fx_rate) ? order.fx_rate : null,
      fx_amount: Number.isSafeInteger(order.fx_amount) ? order.fx_amount : null,
    })
  }
  return {
    checkoutId, orderId, requestId: id(checkout.request_id) || null, productId,
    currency: 'USD', paidMinor, paidSource: 'order.amount_paid',
    transaction: order.transaction, amount, tax,
  }
}

function trustedCheckoutUrl(url: URL, productId: string, checkoutId: string): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return false
  if (url.hostname === 'checkout.creem.io') return url.pathname === `/${checkoutId}`
  if (url.hostname === 'creem.io' || url.hostname === 'www.creem.io') return url.pathname === `/checkout/${productId}/${checkoutId}`
  return false
}

function response(body: RecordValue, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function configured(env: CreemLiveEnv): boolean {
  return Boolean(
    env.CREEM_LIVE_ENABLED === 'true' && env.CREEM_LIVE_API_KEY && env.CREEM_LIVE_WEBHOOK_SECRET &&
    id(env.CREEM_LIVE_PRODUCT_ID) && !env.CREEM_LIVE_PRODUCT_ID?.startsWith('REPLACE_') && env.CREEM_LIVE_R2_OBJECT_KEY &&
    id(env.CREEM_LIVE_ASSET_SLUG),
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

export async function createCreemLiveCheckout(env: CreemLiveEnv): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Production checkout is unavailable.' }, 503)
  const successUrl = env.CREEM_LIVE_SUCCESS_URL ?? ''
  if (!/^https:\/\//.test(successUrl)) return response({ ok: false, error: 'Production checkout return URL is unavailable.' }, 503)
  const productResponse = await fetch(`${CREEM_LIVE_API}/v1/products?product_id=${encodeURIComponent(env.CREEM_LIVE_PRODUCT_ID!)}`, {
    headers: { 'x-api-key': env.CREEM_LIVE_API_KEY! },
  })
  if (!productResponse.ok) return response({ ok: false, error: 'Product verification unavailable.' }, 503)
  const product = record(await productResponse.json())
  if (product.id !== PLANNING_KIT_PRODUCT_ID || product.tax_mode !== 'exclusive' ||
      product.id !== env.CREEM_LIVE_PRODUCT_ID || product.mode !== 'prod' || product.status !== 'active' ||
      product.billing_type !== 'onetime' || product.currency !== 'USD' || product.price !== PLANNING_KIT_PRICE_MINOR) {
    return response({ ok: false, error: 'Production product does not match this offer.' }, 503)
  }
  const requestId = `automiora_live_${crypto.randomUUID()}`
  const upstream = await fetch(`${CREEM_LIVE_API}/v1/checkouts`, {
    method: 'POST',
    headers: { 'x-api-key': env.CREEM_LIVE_API_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      product_id: env.CREEM_LIVE_PRODUCT_ID,
      request_id: requestId,
      success_url: successUrl,
      metadata: { source: 'automiora_planning_kit' },
    }),
  })
  if (!upstream.ok) return response({ ok: false, error: 'Production checkout provider unavailable.' }, 502)
  const checkout = record(await upstream.json())
  let checkoutUrl: URL
  try { checkoutUrl = new URL(String(checkout.checkout_url ?? '')) } catch { return response({ ok: false, error: 'Invalid production checkout response.' }, 502) }
  const checkoutId = id(checkout.id)
  const returnedProductId = id(typeof checkout.product === 'string' ? checkout.product : record(checkout.product).id)
  if (checkout.mode !== 'prod' || !checkoutId || checkout.units !== 1 ||
      (returnedProductId && returnedProductId !== env.CREEM_LIVE_PRODUCT_ID) ||
      !trustedCheckoutUrl(checkoutUrl, env.CREEM_LIVE_PRODUCT_ID!, checkoutId)) {
    return response({ ok: false, error: 'Invalid production checkout response.' }, 502)
  }
  return response({ ok: true, mode: 'prod', checkoutId: checkout.id, checkoutUrl: checkoutUrl.href })
}

function successPage(message: string, deliveryUrl?: string, status = 200): Response {
  const link = deliveryUrl ? `<p><a href="${deliveryUrl}">Download planning kit</a></p>` : ''
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Order confirmation</title><main><h1>Order confirmation</h1><p>${message}</p>${link}</main></html>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
  })
}

async function insertPurchase(env: CreemLiveEnv, purchase: {
  eventId: string, checkoutId: string, orderId: string, requestId: string | null, productId: string,
  email: string, currency: string, paidMinor: number, paidSource: string, emailStatus: 'pending' | 'not_configured',
}) {
  const { eventId, checkoutId, orderId, requestId, productId, email, currency, paidMinor, paidSource, emailStatus } = purchase
  const now = new Date().toISOString()
  const token = crypto.randomUUID().replaceAll('-', '')
  await env.DB.batch([
    env.DB.prepare('insert or ignore into creem_live_events (event_id, event_type, object_id, created_at) values (?, ?, ?, ?)')
      .bind(eventId, 'checkout.completed', checkoutId, now),
    env.DB.prepare(`insert or ignore into creem_live_orders
      (checkout_id, order_id, request_id, product_id, customer_email, currency, paid_minor, paid_source,
       delivery_token, r2_object_key, asset_slug, created_at, updated_at, email_status)
      select ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      where exists (select 1 from creem_live_events where event_id = ? and event_type = 'checkout.completed' and object_id = ?)`)
      .bind(checkoutId, orderId, requestId, productId, email, currency, paidMinor, paidSource,
        token, env.CREEM_LIVE_R2_OBJECT_KEY, env.CREEM_LIVE_ASSET_SLUG, now, now, emailStatus, eventId, checkoutId),
  ])
}

class CreemRedirect extends Error {}
class VerificationLimit extends Error {}

function verificationMessage(error: unknown) {
  return error instanceof VerificationLimit
    ? 'Verification limit reached. Please try again later. If this continues, contact support for manual review.'
    : 'Transaction verification unavailable. Please try again later.'
}

function upstreamStatus(error: unknown) {
  if (error instanceof VerificationLimit) return 504
  return error instanceof CreemRedirect ? 502 : 503
}

// Share one deadline and request count across checkout, search, detail and customer reads.
function verificationReader(env: CreemLiveEnv) {
  const signal = AbortSignal.timeout(8000)
  let remaining = 8
  async function request(path: string) {
    const result = await fetch(CREEM_LIVE_API + '/v1/' + path, {
      headers: { 'x-api-key': env.CREEM_LIVE_API_KEY! }, redirect: 'manual', signal,
    })
    if (result.status >= 300 && result.status < 400) throw new CreemRedirect()
    if (!result.ok) throw new Error('Creem verification unavailable')
    return record(await result.json())
  }
  return async (path: string) => {
    if (signal.aborted || remaining-- <= 0) throw new VerificationLimit()
    // Bound body parsing even if the upstream stream ignores cancellation.
    const deadline = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new VerificationLimit()), { once: true })
    })
    return Promise.race([deadline, request(path)])
  }
}

type VerificationReader = ReturnType<typeof verificationReader>
type Payment = NonNullable<ReturnType<typeof verifiedPayment>>

function refundState(tx: RecordValue, payment: Payment): 'blocked' | 'clear' | 'unknown' {
  const { orderId, paidMinor, amount, tax } = payment
  if (!id(tx.id) || tx.mode !== 'prod' || tx.order !== orderId || typeof tx.currency !== 'string' || !/^[A-Z]{3}$/.test(tx.currency) ||
      typeof tx.status !== 'string' || !TRANSACTION_STATUSES.has(tx.status)) return 'unknown'
  if (REFUNDED_TRANSACTION_STATUSES.has(tx.status) || positiveMinor(tx.refunded_amount)) return 'blocked'
  // Buyer-currency amounts cannot be compared with the verified USD order.
  if (tx.currency === payment.currency && (tx.amount !== amount || tx.amount_paid !== paidMinor ||
      (tx.tax_amount !== undefined && tx.tax_amount !== tax))) return 'unknown'
  return tx.status === 'paid' && (tx.refunded_amount === null || tx.refunded_amount === 0) ? 'clear' : 'unknown'
}

async function checkRefund(read: VerificationReader, payment: Payment) {
  const { orderId, transaction } = payment
  const verify = async (transactionId: string) => {
    const tx = await read('transactions?transaction_id=' + transactionId)
    return tx.id === transactionId ? refundState(tx, payment) : 'unknown'
  }
  if (transaction != null) return id(transaction) ? verify(id(transaction)) : 'unknown'

  const seen = new Set<string>()
  let pages = 0
  let total = 0
  for (let page = 1; page <= MAX_TRANSACTION_PAGES; page++) {
    const result = await read('transactions/search?order_id=' + orderId +
      '&page_number=' + page + '&page_size=' + TRANSACTION_PAGE_SIZE)
    const p = record(result.pagination)
    if (page === 1) {
      pages = positiveMinor(p.total_pages)
      total = positiveMinor(p.total_records)
    }
    if (!pages || pages > MAX_TRANSACTION_PAGES || total < pages || total > pages * TRANSACTION_PAGE_SIZE ||
        p.total_pages !== pages || p.total_records !== total || p.current_page !== page ||
        p.next_page !== (page < pages ? page + 1 : null) || p.prev_page !== (page > 1 ? page - 1 : null) ||
        !Array.isArray(result.items) || !result.items.length || result.items.length > TRANSACTION_PAGE_SIZE) return 'unknown'
    for (const item of result.items) {
      const tx = record(item)
      const state = refundState(tx, payment)
      if (state !== 'clear') return state
      if (seen.has(id(tx.id))) return 'unknown'
      seen.add(id(tx.id))
    }
    if (page === pages) {
      if (seen.size !== total) return 'unknown'
      for (const transactionId of seen) {
        const state = await verify(transactionId)
        if (state !== 'clear') return state
      }
      return 'clear'
    }
  }
  return 'unknown'
}

async function checkoutEmail(read: VerificationReader, customer: unknown) {
  let details = record(customer)
  if (typeof customer === 'string') {
    if (!id(customer)) return ''
    details = await read('customers?customer_id=' + customer)
    if (details.id !== customer || details.mode !== 'prod') return ''
  }
  const email = typeof details.email === 'string' ? details.email.trim().toLowerCase() : ''
  return EMAIL_RE.test(email) ? email : ''
}

export async function creemLiveSuccess(request: Request, env: CreemLiveEnv): Promise<Response> {
  if (!configured(env)) return successPage('Order confirmation is unavailable.', undefined, 503)
  const params = new URL(request.url).searchParams
  const official = params.getAll('checkout_id')
  const legacy = params.getAll('session')
  const legacyReference = legacy[0] === '{checkout_id}' && official.length ? official[0] : legacy[0]
  if (official.length > 1 || legacy.length > 1 ||
      (official.length && !id(official[0])) || (legacy.length && !id(legacyReference)) ||
      (official.length && legacy.length && official[0] !== legacyReference)) {
    return successPage('Invalid order reference.', undefined, 400)
  }
  const checkoutId = id(official[0] ?? legacy[0])
  if (!checkoutId) return successPage('Your download will be available when payment is confirmed.')
  const read = verificationReader(env)
  const unavailable = (error?: unknown) => successPage(verificationMessage(error), undefined, upstreamStatus(error))
  let checkout: RecordValue
  try { checkout = await read('checkouts?checkout_id=' + checkoutId) } catch (error) { return unavailable(error) }
  if (checkoutRevoked(checkout, checkoutId)) return successPage('This purchase has been refunded.', undefined, 410)
  const payment = verifiedPayment(checkout, checkoutId, env)
  if (!payment) return successPage(orderProblem(checkout), undefined, 202)
  const lookup = () => env.DB.prepare('select * from creem_live_orders where checkout_id = ?')
    .bind(checkoutId).first<Record<string, string | number>>()
  let saved = await lookup()
  if (saved?.status === 'refunded') return successPage('This purchase has been refunded.', undefined, 410)
  try {
    const state = await checkRefund(read, payment)
    if (state === 'blocked') return successPage('This purchase has been refunded.', undefined, 410)
    if (state !== 'clear') return unavailable()
    if (!saved) {
      const email = await checkoutEmail(read, checkout.customer)
      if (!email) return successPage('Missing required order email. Manual review required.', undefined, 503)
      await insertPurchase(env, {
        ...payment, eventId: 'success_selfheal_' + checkoutId, email, emailStatus: 'not_configured',
      })
      saved = await lookup()
    }
    if (!saved || saved.currency !== 'USD' || saved.paid_minor !== payment.paidMinor) return unavailable()
  } catch (error) { return unavailable(error) }
  if (saved.order_id !== payment.orderId || saved.product_id !== payment.productId) {
    return successPage('Payment is being processed. Refresh this page shortly.', undefined, 202)
  }
  if (saved.status === 'refunded') return successPage('This purchase has been refunded.', undefined, 410)
  return successPage('Your payment is confirmed.', `${new URL(request.url).origin}/v1/creem-live/deliver/${saved.delivery_token}`)
}

export async function handleCreemLiveWebhook(
  request: Request,
  env: CreemLiveEnv,
  sendDelivery: DeliverySender,
  deliveryBaseUrl: string,
): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Production webhook is unavailable.' }, 503)
  const raw = await request.text()
  if (raw.length > 250_000 || !await verifyCreemSignature(raw, request.headers.get('creem-signature'), env.CREEM_LIVE_WEBHOOK_SECRET!)) {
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

async function completeCheckout(event: RecordValue, env: CreemLiveEnv, sendDelivery: DeliverySender, deliveryBaseUrl: string): Promise<Response> {
  const checkout = record(event.object)
  const checkoutId = id(checkout.id)
  const customer = record(checkout.customer)
  const email = typeof customer.email === 'string' ? customer.email.trim().toLowerCase() : ''
  const payment = verifiedPayment(checkout, checkoutId, env)
  if (!payment) return response({ ok: false, error: orderProblem(checkout) }, 422)
  if (!EMAIL_RE.test(email)) {
    return response({ ok: false, error: 'Missing required order email. Manual review required.' }, 422)
  }
  try {
    if (await checkRefund(verificationReader(env), payment) !== 'clear') {
      return response({ ok: false, error: 'Unverified production transaction.' }, 422)
    }
  } catch (error) { return response({ ok: false, error: verificationMessage(error) }, upstreamStatus(error)) }
  try {
    await insertPurchase(env, { ...payment, eventId: id(event.id), email, emailStatus: 'pending' })
  } catch { return response({ ok: false, error: 'Production order storage unavailable.' }, 503) }
  const saved = await env.DB.prepare('select * from creem_live_orders where checkout_id = ?').bind(checkoutId).first<Record<string, string | number>>()
  if (!saved || saved.order_id !== payment.orderId || saved.product_id !== payment.productId ||
      saved.currency !== payment.currency || saved.paid_minor !== payment.paidMinor) {
    return response({ ok: false, error: 'Production order conflict.' }, 409)
  }
  if (saved.status === 'refunded') return response({ ok: false, error: 'Production entitlement refunded.' }, 410)
  // Claim email once; duplicate webhooks retain the original entitlement token.
  const claim = await env.DB.prepare("update creem_live_orders set email_status = 'dispatching' where checkout_id = ? and email_status in ('pending', 'error', 'not_configured')")
    .bind(checkoutId).run()
  if (claim.meta.changes) {
    const deliveryUrl = `${deliveryBaseUrl}/v1/creem-live/deliver/${saved.delivery_token}`
    let status: 'sent' | 'not_configured' | 'error' = 'error'
    try { status = await sendDelivery(email, deliveryUrl, 'No automatic expiry') } catch { /* Retry on next webhook. */ }
    await env.DB.prepare('update creem_live_orders set email_status = ?, updated_at = ? where checkout_id = ?')
      .bind(status === 'sent' ? 'sent' : status === 'not_configured' ? 'not_configured' : 'error', new Date().toISOString(), checkoutId).run()
    if (status === 'error') return response({ ok: false, error: 'Production delivery email pending.' }, 503)
  }
  return response({ ok: true, duplicate: !claim.meta.changes })
}

async function recordRefund(event: RecordValue, env: CreemLiveEnv): Promise<Response> {
  const refund = record(event.object)
  const transaction = record(refund.transaction)
  const refundId = id(refund.id)
  const transactionId = id(transaction.id)
  const amount = positiveMinor(refund.refund_amount)
  const currency = typeof refund.refund_currency === 'string' ? refund.refund_currency.toUpperCase() : ''
  if (!refundId || !transactionId || refund.status !== 'succeeded' || !amount || !/^[A-Z]{3}$/.test(currency)) {
    return response({ ok: false, error: 'Invalid production refund.' }, 422)
  }
  const upstream = await fetch(`${CREEM_LIVE_API}/v1/transactions?transaction_id=${encodeURIComponent(transactionId)}`, {
    headers: { 'x-api-key': env.CREEM_LIVE_API_KEY! },
  })
  if (!upstream.ok) return response({ ok: false, error: 'Test transaction lookup unavailable.' }, 503)
  const verified = record(await upstream.json())
  const orderId = id(verified.order)
  if (verified.mode !== 'prod' || verified.id !== transactionId || verified.currency !== currency || !orderId) {
    return response({ ok: false, error: 'Test transaction mismatch.' }, 422)
  }
  const order = await env.DB.prepare('select checkout_id, paid_minor, currency from creem_live_orders where order_id = ?')
    .bind(orderId).first<{ checkout_id: string, paid_minor: number, currency: string }>()
  if (!order) return response({ ok: false, error: 'Production order not yet recorded.' }, 503)
  if (order.currency !== currency) return response({ ok: false, error: 'Production refund currency mismatch.' }, 422)
  const existing = await env.DB.prepare('select checkout_id, transaction_id, amount_minor, currency from creem_live_refunds where refund_id = ?')
    .bind(refundId).first<{ checkout_id: string, transaction_id: string, amount_minor: number, currency: string }>()
  if (existing && (existing.checkout_id !== order.checkout_id || existing.transaction_id !== transactionId || existing.amount_minor !== amount || existing.currency !== currency)) {
    return response({ ok: false, error: 'Production refund conflict.' }, 409)
  }
  const current = await env.DB.prepare('select coalesce(sum(amount_minor), 0) as total from creem_live_refunds where checkout_id = ?')
    .bind(order.checkout_id).first<{ total: number }>()
  if (!existing && Number(current?.total ?? 0) + amount > order.paid_minor) {
    return response({ ok: false, error: 'Production refund exceeds paid amount.' }, 409)
  }
  const now = new Date().toISOString()
  try {
    await env.DB.batch([
      env.DB.prepare('insert or ignore into creem_live_events (event_id, event_type, object_id, created_at) values (?, ?, ?, ?)')
        .bind(event.id, 'refund.created', refundId, now),
      env.DB.prepare(`insert or ignore into creem_live_refunds
        (refund_id, event_id, checkout_id, transaction_id, amount_minor, currency, created_at)
        select ?, ?, ?, ?, ?, ?, ?
        where exists (select 1 from creem_live_events where event_id = ? and event_type = 'refund.created' and object_id = ?)`)
        .bind(refundId, event.id, order.checkout_id, transactionId, amount, currency, now, event.id, refundId),
      env.DB.prepare(`update creem_live_orders set refunded_minor =
        (select coalesce(sum(amount_minor), 0) from creem_live_refunds where checkout_id = ?), updated_at = ? where checkout_id = ?`)
        .bind(order.checkout_id, now, order.checkout_id),
      env.DB.prepare("update creem_live_orders set status = case when refunded_minor >= paid_minor then 'refunded' when refunded_minor > 0 then 'partially_refunded' else 'paid' end where checkout_id = ?")
        .bind(order.checkout_id),
    ])
  } catch { return response({ ok: false, error: 'Production refund storage unavailable.' }, 503) }
  const recorded = await env.DB.prepare('select checkout_id, transaction_id, amount_minor, currency from creem_live_refunds where refund_id = ?')
    .bind(refundId).first<{ checkout_id: string, transaction_id: string, amount_minor: number, currency: string }>()
  if (!recorded || recorded.checkout_id !== order.checkout_id || recorded.transaction_id !== transactionId || recorded.amount_minor !== amount || recorded.currency !== currency) {
    return response({ ok: false, error: 'Production refund conflict.' }, 409)
  }
  return response({ ok: true })
}

export async function deliverCreemLiveAsset(request: Request, env: CreemLiveEnv, token: string): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Production delivery is unavailable.' }, 503)
  const order = await env.DB.prepare('select checkout_id, order_id, product_id, paid_minor, currency, r2_object_key, status from creem_live_orders where delivery_token = ?')
    .bind(token).first<{ checkout_id: string, order_id: string, product_id: string, paid_minor: number, currency: string, r2_object_key: string, status: string }>()
  if (!order) return response({ ok: false, error: 'Delivery token not found.' }, 404)
  if (order.status === 'refunded') return response({ ok: false, error: 'Production entitlement refunded.' }, 410)
  // The ledger stores no transaction ID. Resolve it from the original checkout before touching R2.
  const read = verificationReader(env)
  const unavailable = (error?: unknown) => response({ ok: false, error: verificationMessage(error) }, upstreamStatus(error))
  try {
    if (!id(order.checkout_id)) return unavailable()
    const checkout = await read('checkouts?checkout_id=' + order.checkout_id)
    if (checkoutRevoked(checkout, order.checkout_id) && record(checkout.order).id === order.order_id) {
      return response({ ok: false, error: 'Production entitlement refunded.' }, 410)
    }
    const payment = verifiedPayment(checkout, order.checkout_id, env)
    if (!payment) return response({ ok: false, error: orderProblem(checkout) }, 503)
    if (payment.orderId !== order.order_id || payment.productId !== order.product_id ||
        payment.paidMinor !== order.paid_minor || payment.currency !== order.currency) {
      return response({ ok: false, error: 'Order verification failed. Manual review required.' }, 503)
    }
    const state = await checkRefund(read, payment)
    if (state === 'blocked') return response({ ok: false, error: 'Production entitlement refunded.' }, 410)
    if (state !== 'clear') return unavailable()
  } catch (error) { return unavailable(error) }
  const fileName = order.r2_object_key.split('/').at(-1) ?? ''
  if (!DOWNLOAD_NAME_RE.test(fileName)) return response({ ok: false, error: 'Production asset metadata is invalid.' }, 503)
  const object = await env.ASSET_BUCKET.get(order.r2_object_key)
  if (!object) return response({ ok: false, error: 'Production asset unavailable.' }, 503)
  const contentType = fileName.toLowerCase().endsWith('.zip') ? 'application/zip' : 'text/markdown; charset=utf-8'
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${fileName}"`, 'Content-Length': String(object.size) })
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
  await env.DB.prepare("update creem_live_orders set delivery_count = delivery_count + 1, delivered_at = coalesce(delivered_at, ?) where checkout_id = ?")
    .bind(new Date().toISOString(), order.checkout_id).run()
  return new Response(object.body, { status: 200, headers })
}

export async function creemLiveSummary(env: CreemLiveEnv): Promise<Response> {
  if (!configured(env)) return response({ ok: false, error: 'Test ledger is unavailable.' }, 503)
  // Tax is collected on behalf of others. Revenue is pre-tax, before refunds and costs.
  const rows = await env.DB.prepare('select currency, count(*) as orders, sum(price_minor) as revenue_minor, sum(paid_minor) as paid_minor, sum(refunded_minor) as refunded_minor, sum(delivery_count) as deliveries from creem_live_orders group by currency').all()
  return response({ ok: true, mode: 'prod', totals: rows.results.map(row => {
    const collected = Number(row.paid_minor) - Number(row.refunded_minor)
    return { ...row, net_collected_minor: collected, net_minor: collected } // Legacy alias for existing clients.
  }) })
}
