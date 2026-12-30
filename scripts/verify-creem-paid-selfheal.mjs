import assert from 'node:assert/strict'
import { run } from 'node:test'
import { fileURLToPath } from 'node:url'

// Run only the local Worker GET with mocked Creem and an empty in-memory ledger.
const name = 'unpaid checkout cannot create local orders or events'
let passed = false
for await (const { type, data } of run({
  files: [fileURLToPath(new URL('../test/creem-live.test.mjs', import.meta.url))],
  testNamePatterns: [new RegExp('^' + name + '$')],
})) {
  if (type === 'test:fail') throw new Error('Unpaid return check failed')
  if (type === 'test:pass' && data.name === name && !data.skip) passed = true
}
assert.ok(passed, 'Unpaid return test did not run')
console.log('Local unpaid success GET returned 202 without a download link. Orders and events remain empty.')
console.log(`Owner acceptance after deployment, using an existing paid, unrefunded order missing locally:
1. Confirm the checkout and amount in Creem and verify no matching D1 order. Keep identifiers private.
2. Open the original success URL twice. Expect HTTP 200 and the same download link both times.
3. Verify one matching D1 order and one synthetic event, then download once and check delivery_count.
4. Confirm webhook registration and secret alignment. Check reconciliation and any later refund revocation.`)
