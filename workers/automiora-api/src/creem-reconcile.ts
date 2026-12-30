import type { CreemLiveEnv } from './creem-live.ts'
import type { CreemTestEnv } from './creem-test.ts'

export const DEFAULT_LIVE_STORE = 'sto_2f8Q03V1xeBPbsLTm4JCGr'
const CREEM_LIVE_API = 'https://api.creem.io'
const CREEM_TEST_API = 'https://test-api.creem.io'
type Row = Record<string, unknown>
type Mode = 'prod' | 'test'
type Order = { price_minor: number | null, checkout_id: string, order_id: string, currency: string, paid_minor: number, refunded_minor: number, delivery_count: number }
type Refund = Pick<Order, 'checkout_id' | 'currency'> & { amount_minor: number }
// Prefer amount_paid. For exclusive prices amount alone excludes tax.
type AmountSource = 'amount_paid' | 'amount'

function record(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
}

function id(value: unknown) {
  const raw = record(value).id ?? value
  return typeof raw === 'string' && /^[\w-]{1,128}$/.test(raw) ? raw : null
}

function minor(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
}

function timestamp(value: unknown) {
  const epoch = minor(value)
  const date = new Date(epoch !== null ? epoch * (epoch < 1e11 ? 1000 : 1) : typeof value === 'string' ? value : '')
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

// Only fixed diagnostic codes may cross the provider boundary.
export function statusHint(raw: string) {
  let value: unknown = raw
  try { value = JSON.parse(raw) } catch { /* plain text */ }
  const body = record(value)
  const message = typeof value === 'string' ? value :
    body.message ?? record(body.error).message ?? body.detail ?? body.error_description ?? body.error
  const text = (Array.isArray(message) ? message : [message])
    .filter(v => typeof v === 'string').join(' ').toLowerCase().replace(/[_-]+/g, ' ')
  if (/\b(missing|insufficient|required) scopes?\b|\bscopes? (is )?(missing|required)\b/.test(text)) return 'missing_scope'
  if (/\binvalid (api )?(key|token)\b/.test(text)) return 'invalid_key'
  if (/\bnot found\b/.test(text)) return 'not_found'
  if (/\b(rate limit(ed)?|too many requests)\b/.test(text)) return 'rate_limited'
  if (/\bserver error\b/.test(text)) return 'server_error'
  return ''
}

export function creemClient(mode: Mode, key: string | undefined, errors: string[], signal: AbortSignal) {
  async function get(path: string, name: string) {
    if (signal.aborted) return null
    if (!key) {
      errors.push('Missing Creem API key')
      return null
    }
    try {
      // Cloudflare Workers (workerd) only accepts 'follow' or 'manual'; redirect: 'error' throws before the request is sent.
      // 'manual' never follows a redirect, so a 3xx is surfaced here and refused instead of being read as data.
      const response = await fetch((mode === 'prod' ? CREEM_LIVE_API : CREEM_TEST_API) + '/v1/' + path, {
        headers: { 'x-api-key': key }, redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      if (response.ok) return await response.json()
      const hint = statusHint(await response.text().catch(() => ''))
      errors.push(name + ' HTTP ' + response.status + (hint ? '：' + hint : ''))
    } catch {
      errors.push(name + ' unavailable or invalid JSON')
    }
    return null
  }

  async function list(path: string, params: Record<string, string> = {}) {
    const rows: Row[] = []
    const limit = 500
    let expectedPages: number | undefined
    let expectedTotal: number | undefined
    for (let page = 1; page <= limit; page++) {
      // Pagination owns page_number and page_size; filters are appended without a second "?" and never override them.
      const query = new URLSearchParams({ page_number: String(page), page_size: '50' })
      for (const [key, value] of Object.entries(params)) {
        if (key === 'page_number' || key === 'page_size') continue
        query.set(key, value)
      }
      const body = record(await get(path + '?' + query.toString(), path))
      const items = body.items
      const p = record(body.pagination)
      if (p.current_page !== page || typeof p.total_records !== 'number' || typeof p.total_pages !== 'number') break
      const pages = minor(p.total_pages)
      const total = minor(p.total_records)
      const next = p.next_page
      const prev = p.prev_page
      // PaginationEntity requires next_page and prev_page; a missing value means incomplete pagination metadata.
      if (!Array.isArray(items) || pages === null || total === null || next === undefined || prev === undefined ||
          pages > limit || page > Math.max(1, pages) || items.length > 50 ||
          (pages === 0 && total !== 0) || (total === 0 && pages > 1)) break
      expectedPages ??= pages
      expectedTotal ??= total
      const last = page >= pages
      if (pages !== expectedPages || total !== expectedTotal ||
          (last ? next !== null : next !== page + 1) ||
          (page === 1 ? prev !== null : prev !== page - 1) ||
          (!items.length && total > 0)) break
      rows.push(...items.map(record))
      if (last) {
        if (rows.length !== total) break
        return rows
      }
      if (rows.length >= total) break
    }
    errors.push(path + ' missing or inconsistent pagination, incomplete list')
    return null
  }
  return { get, list }
}

async function digest(secret: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))
}

type Identity = { mode: Mode, productId?: string, storeId?: string }

// A missing or placeholder product id must never be treated as "nobody bought".
function configuredProductId(value: string | undefined): string | null {
  if (!value || value.startsWith('REPLACE_')) return null
  return id(value) ? value : null
}

async function verifyProduct(client: ReturnType<typeof creemClient>, identity: Identity, errors: string[], warnings: string[]) {
  const { mode, storeId } = identity
  const productId = configuredProductId(identity.productId)
  if (!productId) return null
  const raw = await client.get('products?product_id=' + encodeURIComponent(productId), 'product')
  if (raw === null && !errors.some(e => e.startsWith('product HTTP 404'))) {
    errors.push('店铺校验失败，无法读取商品')
    return null
  }
  const product = record(raw)
  if (product.id !== productId) {
    errors.push('这个 API key 指向的店铺里没有我们的商品')
    return null
  }
  if (product.mode !== mode) {
    errors.push('店铺校验失败，商品环境不符')
    return null
  }
  // If both lifecycle fields exist, neither can override an inactive signal.
  if (product.status === 'archived' || product.archived === true) {
    errors.push('店铺校验失败，商品已归档')
    return null
  }
  if ((product.status === undefined && product.archived === undefined) ||
      (product.status !== undefined && product.status !== 'active') ||
      (product.archived !== undefined && product.archived !== false)) {
    errors.push('店铺校验失败，无法确认商品处于 active 状态')
    return null
  }
  const stores = [product.store_id, product.storeId, record(product.store).id].filter(v => v != null)
  const first = stores[0]
  if (stores.length && (typeof first !== 'string' || !id(first) || stores.some(v => v !== first) ||
      (storeId !== undefined && first !== storeId))) {
    errors.push('店铺校验失败，商品店铺 ID 与预期不符或字段冲突')
    return null
  }
  if (!stores.length) warnings.push('商品响应未提供 store 字段，已使用商品存在性作为店铺身份依据')
  if (mode === 'test' && !storeId) warnings.push('沙箱预期店铺 ID 未配置，无法独立核对店铺 ID')
  return { storeId: storeId ?? (typeof first === 'string' ? first : undefined) }
}

async function inspectHooks(rows: Row[] | null, client: ReturnType<typeof creemClient>, targetUrl: string,
  mode: Mode, store: string | null, expected: string | undefined, errors: string[]) {
  const endpoints = []
  const ineligible = []
  const warnings: string[] = []
  const target = new URL(targetUrl)
  for (const [index, hook] of (rows ?? []).entries()) {
    const reasons: string[] = []
    const sameMode = hook.mode === mode
    if (!sameMode) reasons.push(hook.mode === undefined ? 'missing mode' : 'mode mismatch')
    const sameStore = store !== null && hook.store_id === store
    if (!sameStore) {
      reasons.push('store mismatch or unverified')
    }
    let addressMatches = false
    try {
      const url = new URL(typeof hook.url === 'string' ? hook.url : '')
      addressMatches = !url.username && !url.password && url.origin === target.origin && url.pathname === target.pathname
    } catch {
      errors.push('Invalid webhook URL')
    }
    if (!addressMatches) reasons.push('URL mismatch')
    // Creem POSTs HTTP deliveries. WebhookEntity does not require a method field.
    if (hook.delivery_mode !== 'http') reasons.push('delivery_mode is not http')
    const exact = sameMode && sameStore && addressMatches && hook.delivery_mode === 'http'
    const events = Array.isArray(hook.events) ? hook.events.filter((e): e is string => typeof e === 'string' && /^[\w.*-]+$/.test(e)) : []
    const status = hook.status === 'enabled' || hook.status === 'disabled' ? hook.status : 'unknown'
    if (status !== 'enabled') reasons.push('status ' + status)
    if (!Array.isArray(hook.events) || events.length !== hook.events.length) reasons.push('invalid events')
    else if (!events.length) reasons.push('empty events')
    else if (!events.includes('checkout.completed')) reasons.push('missing checkout.completed')
    const hookId = typeof hook.id === 'string' ? id(hook.id) : null
    if (!hookId) reasons.push('invalid ID')
    const endpoint = {
      id: hookId, url: addressMatches ? targetUrl : null, events, status,
      exact, eligible: !reasons.length, secretMatches: null as boolean | null, secretFingerprint: null as string | null,
    }
    endpoints.push(endpoint)
    if (!endpoint.eligible) {
      ineligible.push({ index, id: hookId, reasons })
      warnings.push('Webhook ' + index + ': ' + reasons.join(', '))
      continue
    }
    if (hook.method !== undefined && hook.method !== 'POST') warnings.push('Unexpected method for HTTP webhook')
    const secret = record(await client.get('webhooks/' + endpoint.id + '/secret', 'webhook secret')).secret
    if (typeof secret !== 'string' || !secret) { errors.push('Webhook secret unavailable'); continue }
    const hash = await digest(secret)
    endpoint.secretFingerprint = Array.from(hash.slice(0, 4), b => b.toString(16).padStart(2, '0')).join('')
    if (!expected) { errors.push('Missing local webhook secret'); continue }
    const local = await digest(expected)
    let difference = 0
    for (let i = 0; i < hash.length; i++) difference |= hash[i] ^ local[i]
    endpoint.secretMatches = difference === 0
  }
  const eligible = endpoints.filter(e => e.eligible)
  const selected = eligible.find(e => e.secretMatches) ?? eligible[0]
  if (rows && !eligible.length) errors.push('No enabled checkout.completed webhook at target')
  if (eligible.some(e => e.secretMatches === false)) errors.push('Webhook secret mismatch')
  return {
    registered: rows ? !!eligible.length : null, targetUrl, targetEvents: selected?.events ?? [],
    secretMatches: selected?.secretMatches ?? null, secretFingerprint: selected?.secretFingerprint ?? null, endpoints, ineligible, warnings,
  }
}

async function ledger(db: D1Database, prefix: string, signal: AbortSignal) {
  async function read<T>(sql: string) {
    if (signal.aborted) throw new Error('Reconciliation timed out')
    const result = await db.prepare(sql).all<T>()
    if ((result.success !== undefined && !result.success) || !Array.isArray(result.results)) throw new Error('D1 read failed')
    return result.results
  }
  const price = prefix === 'creem_live' ? 'price_minor' : 'null as price_minor'
  const orders = await read<Order>('select checkout_id, order_id, currency, paid_minor, refunded_minor, delivery_count, ' + price + ' from ' + prefix + '_orders')
  const refunds = await read<Refund>('select checkout_id, currency, amount_minor from ' + prefix + '_refunds')
  const events = await read<{ object_id: string }>("select object_id from " + prefix + "_events where event_type = 'checkout.completed'")
  const ordersByCurrency = [...new Set(orders.map(o => o.currency))].map(currency => {
    const group = orders.filter(o => o.currency === currency)
    const paidMinor = group.reduce((n, o) => n + o.paid_minor, 0)
    const refundedMinor = group.reduce((n, o) => n + o.refunded_minor, 0)
    return {
      currency, orders: group.length, paidMinor, refundedMinor,
      // Taxes are collections, not revenue. The sandbox has no pre-tax price column.
      net_collected_minor: paidMinor - refundedMinor,
      revenue_minor: group.every(o => o.price_minor != null) ? group.reduce((n, o) => n + o.price_minor!, 0) : null,
      deliveries: group.reduce((n, o) => n + o.delivery_count, 0),
    }
  })
  const summary = {
    orders: orders.length, refunds: refunds.length, events: events.length,
    deliveries: ordersByCurrency.reduce((n, o) => n + o.deliveries, 0), ordersByCurrency,
  }
  return { orders, refunds, events, summary }
}

function transactions(rows: Row[], orders: Order[], mode: Mode, errors: string[], productId: string | null) {
  const byOrder = new Map(orders.map(o => [o.order_id, o.checkout_id]))
  const paid = []
  const refunded = []
  const chargedBack = []
  for (const [index, row] of rows.entries()) {
    const label = 'Transaction ' + (index + 1)
    // TransactionEntity requires mode; an absent or foreign mode means the row cannot be trusted.
    if (row.mode === undefined || row.mode === null) { errors.push(label + ' missing mode'); continue }
    if (row.mode !== mode) { errors.push(label + ' mode mismatch'); continue }
    const rawStatus = row.status ?? row.payment_status ?? row.state
    if (typeof rawStatus !== 'string' || (row.type !== undefined && typeof row.type !== 'string')) {
      errors.push(label + ' invalid status or type')
      continue
    }
    const status = rawStatus.toLowerCase()
    if (['pending', 'declined', 'canceled', 'cancelled', 'void', 'uncollectible', 'failed'].includes(status)) continue
    const refundOnly = row.type === 'refund'
    const partial = ['partialrefund', 'partial_refund', 'partially_refunded'].includes(status)
    // TransactionStatus spells the state chargedBack; chargeback, charged_back and charge_back are the same state.
    const chargeback = ['chargedback', 'chargeback', 'charged_back', 'charge_back'].includes(status)
    if (!partial && !chargeback && !['paid', 'completed', 'succeeded', 'success', 'refunded'].includes(status)) {
      errors.push(label + ' unknown status')
      continue
    }
    const orderId = id(row.order_id ?? row.orderId ?? row.order)
    const checkoutId = id(row.checkout_id ?? row.checkoutId ?? row.checkout ?? record(row.order).checkout_id) ??
      (orderId && byOrder.get(orderId)) ?? null
    const currency = typeof row.currency === 'string' && /^[a-z]{3}$/i.test(row.currency) ? row.currency.toUpperCase() : null
    const createdAt = timestamp(row.created_at ?? row.createdAt ?? row.paid_at ?? row.paidAt)
    const common = { checkoutId, orderId, currency, createdAt }
    for (const [field, value] of Object.entries(common)) if (value === null) errors.push(label + ' missing ' + field)
    const gross = row.amount_minor ?? row.amount ?? row.total ?? row.price
    const rawPaid = row.amount_paid ?? row.amountPaid ?? row.paid_minor
    const amountSource: AmountSource = rawPaid === undefined || rawPaid === null ? 'amount' : 'amount_paid'
    const paidMinor = minor(rawPaid ?? gross)
    if (chargeback) {
      // A chargeback is a settled payment reversed by the platform: it is neither a payment nor a refund.
      if (paidMinor === null) { errors.push(label + ' invalid amount'); continue }
      chargedBack.push({ ...common, amountMinor: paidMinor, amountSource })
      continue
    }
    if (!refundOnly) {
      if (paidMinor === null) { errors.push(label + ' invalid paidMinor'); continue }
      paid.push({ ...common, paidMinor, amountSource })
    }
    const refund = row.refunded_amount ?? row.refundedAmount ?? row.refunded_minor ?? row.refund_amount
    if (partial || refundOnly || status === 'refunded' || (refund != null && minor(refund) !== 0)) {
      const refundedMinor = minor(refund ?? (refundOnly ? gross : status === 'refunded' ? paidMinor : null))
      if (!refundedMinor) { errors.push(label + ' invalid refundedMinor'); continue }
      refunded.push({ ...common, refundedMinor })
    }
  }
  return {
    paidCount: paid.length, refundedCount: refunded.length, chargedBackCount: chargedBack.length,
    paid, refunded, chargedBack,
    // The official transaction payload has no product field, so the product scope rests on the filtered request.
    productFilter: {
      productId, applied: productId !== null, basis: 'request',
      note: productId
        ? '交易查询已按本商品 ID 过滤；官方响应不含商品 ID 字段，商品归属以请求侧过滤为准'
        : '未配置商品 ID，无法按商品过滤交易',
    },
    storeReportsZeroTransactions: rows.length === 0,
    note: rows.length === 0 ? 'Creem 店铺报告交易总数为 0' : null,
  }
}

function compare(local: Awaited<ReturnType<typeof ledger>>, remote: ReturnType<typeof transactions>) {
  const orders = new Map(local.orders.map(o => [o.checkout_id, o]))
  const events = new Set(local.events.map(e => e.object_id))
  const payments = new Set(remote.paid.flatMap(p => p.checkoutId ? [p.checkoutId] : []))
  // A charged back order still exists on Creem, so it is not a locally missing payment.
  const known = new Set([...payments, ...remote.chargedBack.flatMap(c => c.checkoutId ? [c.checkoutId] : [])])
  const paidMissingLocally = remote.paid.filter(p => !p.checkoutId || !orders.has(p.checkoutId))
  const localMissingInCreem = local.orders.filter(o => !known.has(o.checkout_id)).map(o => o.checkout_id)
  const missingEvents = local.orders.filter(o => !events.has(o.checkout_id)).map(o => o.checkout_id)
  const orphanEvents = [...events].filter(key => !orders.has(key))
  // Structural identity only. Amounts are compared separately because Creem amount may include tax.
  const paymentDifferences = remote.paid.filter(p => {
    const o = p.checkoutId && orders.get(p.checkoutId)
    return o && (o.order_id !== p.orderId || o.currency !== p.currency)
  })
  const amountMismatches = remote.paid.flatMap(p => {
    const o = p.checkoutId ? orders.get(p.checkoutId) : undefined
    // Currency differences already go to paymentDifferences for manual review.
    if (!o || o.currency !== p.currency || o.paid_minor === p.paidMinor) return []
    return [{
      checkoutId: p.checkoutId, orderId: p.orderId, currency: p.currency,
      localPaidMinor: o.paid_minor, creemMinor: p.paidMinor, source: p.amountSource,
    }]
  })
  const chargebacks = remote.chargedBack.map(c => ({
    checkoutId: c.checkoutId, orderId: c.orderId, currency: c.currency,
    amountMinor: c.amountMinor, source: c.amountSource,
    localOrder: !!c.checkoutId && orders.has(c.checkoutId),
  }))
  const sums = new Map<string, number>()
  const recorded = new Map<string, number>()
  const refundDifferences = new Set<string>()
  for (const r of local.refunds) {
    const key = r.checkout_id
    if (orders.get(key)?.currency !== r.currency) refundDifferences.add(key)
    recorded.set(key, (recorded.get(key) ?? 0) + r.amount_minor)
  }
  for (const r of remote.refunded) {
    const key = r.checkoutId
    if (!key) continue
    const order = orders.get(key)
    if (order?.currency !== r.currency || order?.order_id !== r.orderId) refundDifferences.add(key)
    sums.set(key, (sums.get(key) ?? 0) + (r.refundedMinor ?? 0))
  }
  for (const o of local.orders) {
    if ((recorded.get(o.checkout_id) ?? 0) !== o.refunded_minor || (sums.get(o.checkout_id) ?? 0) !== o.refunded_minor)
      refundDifferences.add(o.checkout_id)
  }
  const refundedMissingLocally = remote.refunded.filter(r => !r.checkoutId || !recorded.has(r.checkoutId))
  return {
    paidMissingLocally, refundedMissingLocally, localMissingInCreem, missingEvents, orphanEvents,
    paymentDifferences, refundDifferences: [...refundDifferences], amountMismatches, chargebacks,
    duplicatePayments: payments.size !== remote.paid.filter(p => p.checkoutId).length,
  }
}

async function reconcile(identity: Identity, db: D1Database, key?: string, secret?: string) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<Response>(resolve => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(Response.json({
        ok: false, mode: identity.mode, checkedAt: new Date().toISOString(), errors: ['Reconciliation timed out'],
      }, { headers: { 'Cache-Control': 'no-store' } }))
    }, 45000)
  })
  try {
    return await Promise.race([collect(identity, db, controller.signal, key, secret), timeout])
  } finally {
    clearTimeout(timer)
  }
}

async function collect(identity: Identity, db: D1Database, signal: AbortSignal, key?: string, secret?: string) {
  const errors: string[] = []
  const { mode } = identity
  const live = mode === 'prod'
  const target = live ? 'https://api.automiora.com/v1/creem-live/webhook' : 'https://creem-test-api.automiora.com/v1/creem-test/webhook'
  const client = creemClient(mode, key, errors, signal)
  const warnings: string[] = []
  const productId = configuredProductId(identity.productId)
  // Without a product id the transaction query cannot be scoped, so this branch fails closed.
  if (!productId) errors.push('Missing or invalid configured product ID')
  const [product, hooks, rows, local] = await Promise.all([
    verifyProduct(client, identity, errors, warnings),
    client.list('webhooks'),
    productId ? client.list('transactions/search', { product_id: productId }) : Promise.resolve(null),
    ledger(db, live ? 'creem_live' : 'creem_test', signal).catch(() => { errors.push('D1 unavailable'); return null }),
  ])
  const candidate = product?.storeId ?? hooks?.[0]?.store_id
  const store = product && typeof candidate === 'string' ? id(candidate) : null
  const storeVerified = product !== null && hooks !== null &&
    hooks.every(hook => store !== null && hook.store_id === store)
  if (product && hooks && !storeVerified) errors.push('Webhook 店铺与预期不一致或缺少店铺 ID')
  const webhook = await inspectHooks(hooks, client, target, mode, storeVerified ? store : null, secret, errors)
  const creem = storeVerified && rows ? transactions(rows, local?.orders ?? [], mode, errors, productId) : null
  const differences = local && creem && compare(local, creem)
  if (differences) {
    for (const [name, value] of Object.entries(differences)) if (Array.isArray(value) ? value.length : value) errors.push(name)
  }
  const mismatch = {
    ...differences, webhookMissing: webhook.registered === null ? null : !webhook.registered,
    secretMismatch: webhook.endpoints.some(e => e.eligible && e.secretMatches === false),
  }
  return Response.json({
    ok: !errors.length && webhook.secretMatches === true, mode, checkedAt: new Date().toISOString(),
    webhook, creem, d1: local?.summary ?? null, mismatch, errors, warnings,
  }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function creemLiveReconcile(env: CreemLiveEnv & { CREEM_LIVE_STORE_ID?: string }): Promise<Response> {
  return reconcile({ mode: 'prod', productId: env.CREEM_LIVE_PRODUCT_ID, storeId: env.CREEM_LIVE_STORE_ID ?? DEFAULT_LIVE_STORE },
    env.DB, env.CREEM_LIVE_API_KEY, env.CREEM_LIVE_WEBHOOK_SECRET)
}

export async function creemTestReconcile(env: CreemTestEnv & { CREEM_TEST_STORE_ID?: string }): Promise<Response> {
  return reconcile({ mode: 'test', productId: env.CREEM_TEST_PRODUCT_ID, storeId: env.CREEM_TEST_STORE_ID },
    env.DB, env.CREEM_TEST_API_KEY, env.CREEM_TEST_WEBHOOK_SECRET)
}
