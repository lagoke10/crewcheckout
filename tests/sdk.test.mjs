import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serverIntent } from '../service/integration-http.mjs'
import { createCrewCheckout } from '../public/sdk/crewcheckout.mjs'
import { harness, proofs, key } from './fixtures/gateway.mjs'
import { database } from '../postgres/database.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Keypair } from '@stellar/stellar-sdk'
import { createStore } from '../service/store.mjs'

import { paymentLedger } from './fixtures/payments.mjs'
import { localD1 } from './fixtures/local-d1.mjs'

async function exercise(t, DB) {
  const run = harness(t, DB)
  const lead = Keypair.random()
  const recipient = Keypair.random()
  const payers = [lead, Keypair.random()]

  const merchant = recipient.publicKey()
  const { sent, parse } = paymentLedger(t, merchant, payers, () =>
    Math.floor(Date.now() / 1000),
  )
  const prove = proofs(run)

  const rotate = { action: 'sdkRotate', merchant }
  await assert.rejects(run(rotate))
  await assert.rejects(prove(rotate, lead))
  const grant = (await prove(rotate, recipient)).body
  const apiKey = grant.key
  const create = {
    action: 'sdkCreate',
    merchant,
    apiKey,
    reference: 'LAG-1042',
    title: 'Booking',
    seller: 'Venue',
    total: '10',
  }
  const status = {
    action: 'sdkStatus',
    merchant,
    apiKey,
    reference: create.reference,
  }
  await assert.rejects(run({ ...create, merchant: lead.publicKey() }))
  await assert.rejects(run({ ...create, apiKey: 'bad' }))
  const { body: first } = await run(create)
  const { id, leader } = first
  assert.equal(first.admin, undefined)
  assert.equal(first.canFulfill, false)
  assert.equal(first.confirmed, false)
  assert.equal((await run(create)).body.id, id)
  await assert.rejects(
    run({ ...create, total: '1' }),
    (e) => e.httpStatus === 409,
  )
  const business = {
    action: 'issue',
    merchant,
    reference: 'OTHER',
    title: 'Other',
    total: '10',
    seller: 'Venue',
    minutes: 30,
    requestId: key(),
  }
  await prove(business, recipient)
  await assert.rejects(run({ ...status, reference: 'OTHER' }))
  await assert.rejects(run({ ...create, reference: 'OTHER', title: 'Other' }))
  const get = async (token = leader) =>
    (await run({ action: 'get', id, token })).body
  const { reference, total, admission } = await get()
  assert.equal(admission, undefined)
  assert.equal(total, '10')
  const allocate = (shares) =>
    run({ action: 'allocate', id, token: leader, shares })
  const shares = [
    { amount: '4', name: 'Ada' },
    { amount: '6', name: 'Tobi' },
  ]
  const {
    body: { invites },
  } = await allocate(shares)
  assert.equal(new Set(invites).size, 2)
  const join = (i, k) =>
    prove(
      {
        action: 'join',
        id,
        token: invites[i],
        address: k.publicKey(),
        merchant,
        reference,
        attempt: 1,
        asset: 'USDC',
        amount: shares[i].amount,
        cap: shares[i].amount,
        feePayer: i === 0,
        feeStroops: i === 0 ? 200 : 0,
      },
      k,
    )
  await assert.rejects(join(0, recipient))
  for (const [i, k] of payers.entries()) {
    const payer = await get(invites[i])
    assert.equal(payer.ticketBuyer, undefined)
    assert.equal(payer.invites, undefined)
    await join(i, k)
    if (!i) await assert.rejects(join(1, k))
  }
  assert.equal(sent.length, 0)
  await run({
    action: 'start',
    id,
    token: leader,
    revision: (await get()).revision,
  })
  for (const [i, k] of payers.entries()) {
    const tx = parse((await get(invites[i])).unsigned)
    assert.ok(tx.operations.every((op) => op.destination === merchant))
    assert.equal(tx.operations[i].source, k.publicKey())
    assert.equal(Number(tx.operations[i].amount), Number(shares[i].amount))
    tx.sign(k)
    await run({ action: 'sign', id, token: invites[i], signed: tx.toXDR() })
  }
  assert.equal((await get()).status, 'settled')
  assert.equal(sent.length, 1)

  const paid = (await run(status)).body
  assert.equal(paid.canFulfill, true)
  assert.equal(paid.confirmed, true)
  assert.equal(paid.hash, (await get()).hash)
  for (const k of ['leader', 'apiKey', 'admin', 'shares', 'token', 'invites'])
    assert.equal(paid[k], undefined)
  assert.equal((await run(create)).body.leader, undefined)
  const { admin } = (
    await prove({ action: 'recover', merchant, reference }, recipient)
  ).body
  await prove(
    { action: 'deliver', id, token: admin, reference, attempt: 1 },
    recipient,
  )
  assert.equal((await run(status)).body.canFulfill, false)
  const replacement = (await prove(rotate, recipient)).body.key
  await assert.rejects(run(status), (e) => e.httpStatus === 401)
  assert.equal(
    (await run({ ...status, apiKey: replacement })).body.confirmed,
    true,
  )
  await prove({ action: 'sdkRevoke', merchant }, recipient)
  await assert.rejects(
    run({ ...status, apiKey: replacement }),
    (e) => e.httpStatus === 401,
  )
}
test('SDK · first file-backed checkout creates its key but never replaces a lost one', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'crew-sdk-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'crew.sqlite')
  const open = () => createStore({ merchantCheck: async () => {} }, file)
  let store = open()
  const merchant = Keypair.random().publicKey()
  try {
    const { key: apiKey } = await store.integration({
      action: 'sdkRotate',
      merchant,
    })
    const order = {
      action: 'sdkCreate',
      merchant,
      apiKey,
      reference: 'FIRST',
      title: 'Booking',
      seller: 'Venue',
      total: '10',
    }
    const first = await store.integration(order)
    store.close()
    store = open()
    assert.equal((await store.integration(order)).id, first.id)
    store.close()
    rmSync(file + '.order-key')
    store = open()
    await assert.rejects(store.integration(order), { code: 'ENOENT' })
    assert.equal(existsSync(file + '.order-key'), false)
  } finally {
    store.close()
  }
})
test('SDK · SQLite signed checkout, scope, status and revocation', (t) =>
  exercise(t))
test('SDK · D1 signed checkout, scope, status and revocation', (t) =>
  exercise(t, localD1(t)))
test('SDK · credentials expire and cannot authorize browser or extra fields', async (t) => {
  let now = 1900000000
  const store = createStore({}, ':memory:', () => now)
  t.after(() => store.close())
  const merchant = Keypair.random().publicKey()
  const { key: apiKey, expires } = await store.integration({
    action: 'sdkRotate',
    merchant,
  })
  const raw = { action: 'status', reference: 'REF' }
  const req = new Request('https://example.test/api/v1/checkout', {
    headers: { 'x-crew-key': apiKey },
  })
  const p = serverIntent(req, raw)
  assert.equal(p.merchant, merchant)
  for (const action of [
    'deliver',
    'issue',
    'submitRefund',
    'sdkRotate',
    'join',
  ])
    assert.equal(serverIntent(req, { action }), undefined)
  for (const field of [
    'total',
    'token',
    'merchant',
    'network',
    'creator',
    'proof',
  ])
    assert.equal(serverIntent(req, { ...raw, [field]: 'x' }), undefined)
  req.headers.set('origin', 'https://example.test')
  assert.equal(serverIntent(req, raw), undefined)
  now = expires
  await assert.rejects(store.integration(p), (e) => e.httpStatus === 401)
  assert.throws(() =>
    createCrewCheckout({ apiKey, origin: 'http://example.test' }),
  )
})
const url = process.env.CREW_PERSONAL_TEST_DATABASE_URL
if (url)
  test('SDK · PostgreSQL signed checkout and revocation', async (t) => {
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname),
    )
    const db = database(url)
    t.after(() => db.close())
    await exercise(t, db)
  })
