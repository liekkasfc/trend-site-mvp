import type { CreemLiveEnv } from './creem-live.ts'
import type { CreemTestEnv } from './creem-test.ts'

const CREEM_LIVE_API = 'https://api.creem.io'
const CREEM_TEST_API = 'https://test-api.creem.io'
type Row = Record<string, unknown>
type Mode = 'prod' | 'test'
type Order = { checkout_id: string, order_id: string, currency: string, paid_minor: number, refunded_minor: number, delivery_count: number }
type Refund = Pick<Order, 'checkout_id' | 'currency'> & { amount_minor: number }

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

function creemClient(mode: Mode, key: string | undefined, errors: string[], signal: AbortSignal) {
  async function get(path: string, name: string) {
    if (signal.aborted) return null
    if (!key) {
      errors.push('Missing Creem API key')
      return null
    }
    try {
      const response = await fetch((mode === 'prod' ? CREEM_LIVE_API : CREEM_TEST_API) + '/v1/' + path, {
        headers: { 'x-api-key': key }, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      if (response.ok) return await response.json()
      errors.push(name + ' HTTP ' + response.status)
    } catch {
      errors.push(name + ' unavailable or invalid JSON')
    }
    return null
  }

  async function list(path: string) {
    const rows: Row[] = []
    const limit = 500
    let expectedPages: number | undefined
    let expectedTotal: number | undefined
    for (let page = 1; page <= limit; page++) {
      const body = record(await get(path + '?page_number=' + page + '&page_size=50', path))
      const items = body.items ?? body.data ?? body[path.split('/')[0]]
      const p = record(body.pagination ?? body)
      const current = [p.current_page, p.currentPage, p.page_number, p.pageNumber].filter(v => v !== undefined)
      if (!current.length || current.some(v => minor(v) !== page)) break
      const pages = minor(p.total_pages ?? p.totalPages)
      const total = minor(p.total_records ?? p.totalRecords)
      const next = p.next_page === undefined ? p.nextPage : p.next_page
      const prev = p.prev_page === undefined ? p.prevPage : p.prev_page
      if (!Array.isArray(items) || pages === null || total === null ||
          pages > limit || page > Math.max(1, pages) || items.length > 50 ||
          (pages === 0 && total !== 0) || (total === 0 && pages > 1)) break
      expectedPages ??= pages
      expectedTotal ??= total
      const last = page >= pages
      if (pages !== expectedPages || total !== expectedTotal ||
          (next !== undefined && (last ? next !== null : minor(next) !== page + 1)) ||
          (prev !== undefined && (page === 1 ? prev !== null : minor(prev) !== page - 1)) ||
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

async function inspectHooks(client: ReturnType<typeof creemClient>, targetUrl: string, expected: string | undefined, errors: string[]) {
  const rows = await client.list('webhooks')
  const endpoints = []
  const target = new URL(targetUrl)
  for (const hook of rows ?? []) {
    let url: URL
    try {
      if (typeof hook.url !== 'string') throw new Error()
      url = new URL(hook.url)
    } catch {
      errors.push('Invalid webhook URL')
      continue
    }
    const methods = [hook.method, hook.http_method, hook.httpMethod].filter(m => m !== undefined)
    const method = methods.length && methods.every(m => m === methods[0]) ? methods[0] : undefined
    const addressMatches = !url.username && !url.password && url.origin === target.origin && url.pathname === target.pathname
    const exact = addressMatches && method === 'POST'
    const events = Array.isArray(hook.events) ? hook.events.filter((e): e is string => typeof e === 'string' && /^[\w.*-]+$/.test(e)) : []
    const validEvents = Array.isArray(hook.events) && events.length === hook.events.length
    const status = typeof hook.status === 'string' && ['enabled', 'active', 'disabled', 'inactive'].includes(hook.status)
      ? hook.status : 'unknown'
    const delivery = hook.delivery_mode ?? hook.deliveryMode ?? 'http'
    const active = (status === 'active' || status === 'enabled') && delivery === 'http' &&
      (hook.enabled === undefined || hook.enabled === true)
    const subscribed = validEvents && (!events.length || events.includes('checkout.completed') || events.includes('*'))
    const endpoint = {
      id: typeof hook.id === 'string' ? id(hook.id) : null, url: addressMatches ? targetUrl : null, events, status,
      exact, eligible: exact && active && subscribed, secretMatches: null as boolean | null, secretFingerprint: null as string | null,
    }
    endpoints.push(endpoint)
    if (addressMatches && typeof method !== 'string') errors.push('Missing or invalid webhook method')
    if (!exact) continue
    if (status === 'unknown') errors.push('Unknown webhook status')
    if (!validEvents || typeof delivery !== 'string' || (hook.enabled !== undefined && typeof hook.enabled !== 'boolean'))
      errors.push('Invalid webhook configuration')
    if (!endpoint.id) { errors.push('Invalid webhook ID'); continue }
    if (!endpoint.eligible) continue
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
    secretMatches: selected?.secretMatches ?? null, secretFingerprint: selected?.secretFingerprint ?? null, endpoints,
  }
}

async function ledger(db: D1Database, prefix: string, signal: AbortSignal) {
  async function read<T>(sql: string) {
    if (signal.aborted) throw new Error('Reconciliation timed out')
    const result = await db.prepare(sql).all<T>()
    if ((result.success !== undefined && !result.success) || !Array.isArray(result.results)) throw new Error('D1 read failed')
    return result.results
  }
  const orders = await read<Order>('select checkout_id, order_id, currency, paid_minor, refunded_minor, delivery_count from ' + prefix + '_orders')
  const refunds = await read<Refund>('select checkout_id, currency, amount_minor from ' + prefix + '_refunds')
  const events = await read<{ object_id: string }>("select object_id from " + prefix + "_events where event_type = 'checkout.completed'")
  const ordersByCurrency = [...new Set(orders.map(o => o.currency))].map(currency => {
    const group = orders.filter(o => o.currency === currency)
    return {
      currency, orders: group.length, paidMinor: group.reduce((n, o) => n + o.paid_minor, 0),
      refundedMinor: group.reduce((n, o) => n + o.refunded_minor, 0),
      deliveries: group.reduce((n, o) => n + o.delivery_count, 0),
    }
  })
  const summary = {
    orders: orders.length, refunds: refunds.length, events: events.length,
    deliveries: ordersByCurrency.reduce((n, o) => n + o.deliveries, 0), ordersByCurrency,
  }
  return { orders, refunds, events, summary }
}

function transactions(rows: Row[], orders: Order[], mode: Mode, errors: string[]) {
  const byOrder = new Map(orders.map(o => [o.order_id, o.checkout_id]))
  const paid = []
  const refunded = []
  for (const [index, row] of rows.entries()) {
    const label = 'Transaction ' + (index + 1)
    if (row.mode && row.mode !== mode) { errors.push(label + ' mode mismatch'); continue }
    const rawStatus = row.status ?? row.payment_status ?? row.state
    if (typeof rawStatus !== 'string' || (row.type !== undefined && typeof row.type !== 'string')) {
      errors.push(label + ' invalid status or type')
      continue
    }
    const status = rawStatus.toLowerCase()
    if (['pending', 'declined', 'canceled', 'cancelled', 'void', 'uncollectible', 'failed'].includes(status)) continue
    const refundOnly = row.type === 'refund'
    const partial = ['partialrefund', 'partial_refund', 'partially_refunded'].includes(status)
    if (!partial && !['paid', 'completed', 'succeeded', 'success', 'refunded'].includes(status)) {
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
    const amount = row.amount_minor ?? row.amount ?? row.total ?? row.price
    const paidMinor = minor(row.amount_paid ?? row.amountPaid ?? row.paid_minor ?? amount)
    if (!refundOnly) {
      if (paidMinor === null) errors.push(label + ' invalid paidMinor')
      paid.push({ ...common, paidMinor })
    }
    const refund = row.refunded_amount ?? row.refundedAmount ?? row.refunded_minor ?? row.refund_amount
    if (partial || refundOnly || status === 'refunded' || (refund != null && minor(refund) !== 0)) {
      const refundedMinor = minor(refund ?? (refundOnly ? amount : status === 'refunded' ? paidMinor : null))
      if (!refundedMinor) errors.push(label + ' invalid refundedMinor')
      refunded.push({ ...common, refundedMinor })
    }
  }
  return { paidCount: paid.length, refundedCount: refunded.length, paid, refunded }
}

function compare(local: Awaited<ReturnType<typeof ledger>>, remote: ReturnType<typeof transactions>) {
  const orders = new Map(local.orders.map(o => [o.checkout_id, o]))
  const events = new Set(local.events.map(e => e.object_id))
  const payments = new Set(remote.paid.flatMap(p => p.checkoutId ? [p.checkoutId] : []))
  const paidMissingLocally = remote.paid.filter(p => !p.checkoutId || !orders.has(p.checkoutId))
  const localMissingInCreem = local.orders.filter(o => !payments.has(o.checkout_id)).map(o => o.checkout_id)
  const missingEvents = local.orders.filter(o => !events.has(o.checkout_id)).map(o => o.checkout_id)
  const orphanEvents = [...events].filter(key => !orders.has(key))
  const paymentDifferences = remote.paid.filter(p => {
    const o = p.checkoutId && orders.get(p.checkoutId)
    return o && (o.order_id !== p.orderId || o.currency !== p.currency || o.paid_minor !== p.paidMinor)
  })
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
    paymentDifferences, refundDifferences: [...refundDifferences], duplicatePayments: payments.size !== remote.paid.filter(p => p.checkoutId).length,
  }
}

async function reconcile(mode: Mode, db: D1Database, key?: string, secret?: string) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<Response>(resolve => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(Response.json({
        ok: false, mode, checkedAt: new Date().toISOString(), errors: ['Reconciliation timed out'],
      }, { headers: { 'Cache-Control': 'no-store' } }))
    }, 45000)
  })
  try {
    return await Promise.race([collect(mode, db, controller.signal, key, secret), timeout])
  } finally {
    clearTimeout(timer)
  }
}

async function collect(mode: Mode, db: D1Database, signal: AbortSignal, key?: string, secret?: string) {
  const errors: string[] = []
  const live = mode === 'prod'
  const target = live ? 'https://api.automiora.com/v1/creem-live/webhook' : 'https://creem-test-api.automiora.com/v1/creem-test/webhook'
  const client = creemClient(mode, key, errors, signal)
  const [webhook, rows, local] = await Promise.all([
    inspectHooks(client, target, secret, errors),
    client.list('transactions/search'),
    ledger(db, live ? 'creem_live' : 'creem_test', signal).catch(() => { errors.push('D1 unavailable'); return null }),
  ])
  const creem = rows && transactions(rows, local?.orders ?? [], mode, errors)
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
    webhook, creem, d1: local?.summary ?? null, mismatch, errors,
  }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function creemLiveReconcile(env: CreemLiveEnv): Promise<Response> {
  return reconcile('prod', env.DB, env.CREEM_LIVE_API_KEY, env.CREEM_LIVE_WEBHOOK_SECRET)
}

export async function creemTestReconcile(env: CreemTestEnv): Promise<Response> {
  return reconcile('test', env.DB, env.CREEM_TEST_API_KEY, env.CREEM_TEST_WEBHOOK_SECRET)
}
