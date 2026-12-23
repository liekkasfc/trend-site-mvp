import assert from 'node:assert/strict'
import test from 'node:test'

import worker from '../workers/automiora-api/src/index.ts'

const base = 'https://api.automiora.com'

function syntheticEnv(token) {
  let queries = 0
  return {
    OPS_API_TOKEN: token,
    DB: {
      prepare() {
        queries += 1
        return { all: async () => ({ results: [] }) }
      },
    },
    get queries() { return queries },
  }
}

test('operations routes fail closed before database access', async () => {
  for (const token of [undefined, 'synthetic-ops-secret']) {
    const env = syntheticEnv(token)
    for (const [method, path] of [
      ['GET', '/v1/ops/summary'],
      ['GET', '/v1/ops/queue'],
      ['POST', '/v1/ops/events'],
      ['POST', '/v1/ops/followups'],
      ['POST', '/v1/ops/entities/asset_lead/synthetic'],
      ['OPTIONS', '/v1/ops/summary'],
    ]) {
      const response = await worker.fetch(new Request(`${base}${path}`, { method }), env)
      assert.equal(response.status, token ? 401 : 503, `${method} ${path}`)
    }
    assert.equal(env.queries, 0)
  }
})

test('wrong bearer token is rejected and valid token reaches the handler', async () => {
  const env = syntheticEnv('synthetic-ops-secret')
  const wrong = await worker.fetch(new Request(`${base}/v1/ops/summary`, {
    headers: { Authorization: 'Bearer wrong-secret' },
  }), env)
  assert.equal(wrong.status, 401)
  assert.equal(env.queries, 0)

  const valid = await worker.fetch(new Request(`${base}/v1/ops/summary`, {
    headers: { Authorization: 'Bearer synthetic-ops-secret' },
  }), env)
  assert.equal(valid.status, 200)
  assert.equal(env.queries, 5)
  assert.equal((await valid.json()).ok, true)
})

test('public routes remain outside the operations guard', async () => {
  const env = syntheticEnv(undefined)
  const health = await worker.fetch(new Request(`${base}/health`), env)
  assert.equal(health.status, 200)
  const preflight = await worker.fetch(new Request(`${base}/v1/asset-leads`, { method: 'OPTIONS' }), env)
  assert.equal(preflight.status, 204)
  assert.equal(env.queries, 0)
})
