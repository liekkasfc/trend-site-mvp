import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const target = 'https://api.automiora.com/v1/creem-live/webhook'
const hook = { mode: 'prod', store_id: 'sto_2f8Q03V1xeBPbsLTm4JCGr', id: 'wh_one', url: target,
  delivery_mode: 'http', status: 'enabled', events: ['checkout.completed', 'refund.created'] }
const apply = ['--apply', '--confirm-webhooks-write']

function check(t, items, args = [], post = false, mode = 0o600) {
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
      if (url.pathname === '/v1/products') return Response.json({ ...hook, id: url.searchParams.get('product_id') })
      if (!items) return new Response('Missing scope webhooks:read', { status: 403 })
      return Response.json({ items, pagination: { current_page: 1, total_pages: 1, total_records: items.length, next_page: null, prev_page: null } })
    }`
  const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock),
    'scripts/verify-creem-webhook-registration.mjs', '--creem-key-file', file, ...args],
  { encoding: 'utf8', env: { CREEM_LIVE_WEBHOOK_SECRET: 'fake-secret' } })
  assert.equal(child.stderr.match(/POST/g)?.length ?? 0, post ? 1 : 0)
  assert.doesNotMatch(child.stdout, /fake-key|fake-secret|generated-secret/)
  const report = JSON.parse(child.stdout)
  assert.equal(child.status, report.ok ? 0 : 1)
  return report
}

test('default dry-run never creates even for a verified empty store', t => {
  assert.equal(check(t, []).exists, false)
  assert.equal(check(t, [hook]).ok, true)
  assert.equal(check(t, [{ ...hook, events: ['checkout.completed'] }]).refund, false)
})

test('apply refuses uncertain, unconfirmed, insecure or existing targets', t => {
  assert.equal(check(t, null, apply).exists, null)
  assert.equal(check(t, [], ['--apply']).ok, false)
  assert.equal(check(t, [], apply, false, 0o644).exists, null)
  assert.equal(check(t, [{ ...hook, status: 'disabled' }], apply).exists, true)
  assert.equal(check(t, [hook], apply).ok, false)
  assert.equal(check(t, [{ ...hook, store_id: 'other' }], apply).exists, null)
})

test('authorized mock creation exposes mismatch without printing generated secret', t => {
  const result = check(t, [], apply, true)
  assert.equal(result.created, true)
  assert.equal(result.secretMatches, false)
  assert.equal(result.ok, false)
})
