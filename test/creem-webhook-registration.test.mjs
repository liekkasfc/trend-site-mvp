import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const target = 'https://api.automiora.com/v1/creem-live/webhook'
const hook = { mode: 'prod', store_id: 'sto_2f8Q03V1xeBPbsLTm4JCGr', id: 'wh_one', url: target,
  delivery_mode: 'http', status: 'enabled', events: ['checkout.completed', 'refund.created'] }
const write = ['--apply', '--confirm-webhooks-write']
const apply = [...write, '--confirm-store-has-no-webhooks']

function check(t, items, args = [], post = false, mode = 0o600, store = hook.store_id) {
  const dir = mkdtempSync(join(tmpdir(), 'registration-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'key')
  writeFileSync(file, 'fake-key', { mode })
  const mock = `
    const items = ${JSON.stringify(items)}
    const hook = ${JSON.stringify(hook)}
    globalThis.fetch = async (input, options) => {
      console.error(options.method ?? 'GET')
      const url = new URL(input)
      if (options.method === 'POST') {
        const body = JSON.parse(options.body)
        if (body.url !== hook.url || String(body.events) !== String(hook.events) || 'secret' in body) process.exit(2)
        return Response.json({ ...hook, secret: 'generated-secret' })
      }
      if (url.pathname.endsWith('/secret')) return Response.json({ secret: 'fake-secret' })
      if (url.pathname !== '/v1/webhooks') process.exit(3)
      if (!items) return new Response('Missing scope webhooks:read', { status: 403 })
      return Response.json({ items, pagination: { current_page: 1, total_pages: 1, total_records: items.length, next_page: null, prev_page: null } })
    }`
  const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock),
    'scripts/verify-creem-webhook-registration.mjs', '--creem-key-file', file, ...args],
  { encoding: 'utf8', env: { CREEM_LIVE_STORE_ID: store, CREEM_LIVE_WEBHOOK_SECRET: 'fake-secret' } })
  assert.equal(child.stderr.match(/POST/g)?.length ?? 0, post ? 1 : 0)
  assert.doesNotMatch(child.stdout, /fake-key|fake-secret|generated-secret/)
  const report = JSON.parse(child.stdout)
  assert.equal(child.status, report.ok ? 0 : 1)
  return report
}

test('default dry-run marks empty store unverified and never creates', t => {
  const empty = check(t, [])
  assert.equal(empty.exists, false)
  assert.equal(empty.storeVerified, false)
  assert.equal(empty.ok, false)
  assert.equal(check(t, [hook]).ok, true)
  assert.equal(check(t, [{ ...hook, events: ['checkout.completed'] }]).refund, false)
})

test('apply refuses uncertain, unconfirmed, insecure or existing targets', t => {
  assert.equal(check(t, null, apply).exists, null)
  assert.equal(check(t, [], ['--apply']).ok, false)
  assert.equal(check(t, [], apply, false, 0o644).exists, null)
  assert.equal(check(t, [{ ...hook, status: 'disabled' }], apply).exists, true)
  assert.equal(check(t, [hook], apply).ok, false)
})

test('unrelated endpoint blocks creation even with all confirmations', t => {
  for (const args of [write, apply]) {
    const result = check(t, [{ ...hook, url: 'https://example.org/other' }], args)
    assert.equal(result.ok, false)
    assert.equal(result.exists, false)
    assert.match(result.errors.join(' '), /已有其它 webhook/)
  }
})

test('empty list requires independent store and write confirmations', t => {
  for (const args of [write, ['--apply', '--confirm-store-has-no-webhooks']]) {
    const result = check(t, [], args)
    assert.equal(result.storeVerified, false)
    assert.equal(result.ok, false)
  }
})

test('wrong or missing store on any row fails closed', t => {
  for (const store_id of ['other', undefined]) {
    const result = check(t, [hook, { ...hook, id: 'wh_two', store_id }], apply)
    assert.equal(result.exists, null)
    assert.equal(result.ok, false)
    assert.match(result.errors.join(' '), store_id ? /store mismatch/ : /missing store_id/)
  }
})

test('configured store overrides default for webhook identity', t => {
  const result = check(t, [{ ...hook, store_id: 'sto_custom' }], [], false, 0o600, 'sto_custom')
  assert.equal(result.storeVerified, true)
  assert.equal(result.ok, true)
})

test('authorized mock creation exposes mismatch without printing generated secret', t => {
  const result = check(t, [], apply, true)
  assert.equal(result.created, true)
  assert.equal(result.secretMatches, false)
  assert.equal(result.ok, false)
})
