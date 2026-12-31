import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Account,
  Keypair,
  TransactionBuilder,
  Networks,
  Asset,
  Operation,
} from '@stellar/stellar-sdk/base'
import { POST } from '../app/api/withdraw/route.ts'
import { reserveWithdrawal, readWithdrawal } from '../app/withdrawal-state.ts'

const key = Keypair.random(),
  address = key.publicKey()
const tx = new TransactionBuilder(new Account(address, '9'), {
  networkPassphrase: Networks.TESTNET,
  fee: '200',
})
  .addOperation(
    Operation.payment({
      asset: Asset.native(),
      amount: '1',
      destination: Keypair.random().publicKey(),
    }),
  )
  .setTimeout(150)
  .build()
tx.sign(key)
const signed = tx.toXDR(),
  hash = Buffer.from(tx.hash()).toString('hex')
const record = {
  hash,
  sequence: tx.sequence,
  maxTime: Number(tx.timeBounds.maxTime),
}
async function post(data, network = 'testnet') {
  const response = await POST(
    new Request('http://localhost/api/withdraw', {
      method: 'POST',
      headers: {
        host: 'localhost',
        origin: 'http://localhost',
        'content-type': 'application/json',
        'x-crew-network': network,
      },
      body: JSON.stringify({ address, ...data }),
    }),
  )
  return { code: response.status, ...(await response.json()) }
}
const status = (extra = {}) => post({ action: 'status', ...record, ...extra })

test('withdrawals reserve before sending, survive reload and block a second send for that wallet', (t) => {
  const values = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => values.get(k) ?? null,
      setItem: (k, v) => values.set(k, v),
    },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  reserveWithdrawal('wallet', record)
  assert.deepEqual(readWithdrawal('wallet'), record)
  assert.throws(() => reserveWithdrawal('wallet', record))
  assert.equal(readWithdrawal('other'), null)
  values.set('wallet', '{}')
  assert.throws(() => reserveWithdrawal('wallet', record))
})

test('withdrawals keep their original hash until ledger evidence agrees', async (t) => {
  let upstream = () => new Response('', { status: 504 })
  t.mock.method(globalThis, 'fetch', (...args) => upstream(...args))
  const submit = { action: 'submit', signed }
  assert.equal((await post(submit, 'mainnet')).code, 403)
  assert.equal((await post({ ...submit, signed: 'invalid' })).code, 400)
  assert.deepEqual(await post(submit), { code: 202, hash, status: 'pending' })
  upstream = () => {
    throw Error('timeout')
  }
  assert.deepEqual(await post(submit), { code: 202, hash, status: 'pending' })
  assert.equal((await status()).status, 'pending')
  const receipt = {
    hash,
    ledger: 100,
    envelope_xdr: signed,
    source_account: address,
    source_account_sequence: tx.sequence,
    successful: true,
    fee_charged: '200',
    result_xdr: 'AAAAAAAAAMgAAAAAAAAAAQAAAAAAAAABAAAAAAAAAAA=',
  }
  upstream = () => Response.json(receipt)
  assert.equal((await status({ sequence: '11' })).status, 'pending')
  assert.equal((await status()).status, 'settled')
  receipt.successful = false
  assert.equal((await status()).status, 'pending')
  receipt.result_xdr = 'AAAAAAAAAMj/////AAAAAQAAAAAAAAAB/////gAAAAA='
  assert.equal((await status()).status, 'failed')
})
test('withdrawal expiry requires a closed ledger and fresh proof of an unused sequence', async (t) => {
  let snapshot = '99'
  t.mock.method(globalThis, 'fetch', (url) => {
    if (url.includes('/transactions/')) return new Response('', { status: 404 })
    if (url.includes('/ledgers?'))
      return Response.json({
        _embedded: {
          records: [{ sequence: 100, closed_at: new Date().toISOString() }],
        },
      })
    return Response.json(
      { account_id: address, sequence: '9' },
      { headers: { 'latest-ledger': snapshot } },
    )
  })
  const expired = { maxTime: Math.floor(Date.now() / 1000) - 50 }
  assert.equal((await status()).status, 'pending')
  assert.equal((await status(expired)).status, 'pending')
  snapshot = '100'
  assert.equal((await status(expired)).status, 'expired')
})

test('withdrawals reject spoofed Host origins, surface definitive 400 rejections, and paginate past 200 txs', async (t) => {
  const spoofed = await POST(
    new Request('http://localhost/api/withdraw', {
      method: 'POST',
      headers: {
        host: 'evil.example',
        origin: 'http://evil.example',
        'content-type': 'application/json',
        'x-crew-network': 'testnet',
      },
      body: JSON.stringify({ address, action: 'submit', signed }),
    }),
  )
  assert.equal(spoofed.status, 403)

  let responseFactory = () =>
    Response.json(
      { extras: { result_codes: { transaction: 'tx_bad_auth' } } },
      { status: 400 },
    )
  t.mock.method(globalThis, 'fetch', (...args) => responseFactory(...args))
  const rejected = await POST(
    new Request('http://localhost/api/withdraw', {
      method: 'POST',
      headers: {
        host: 'localhost',
        origin: 'http://localhost',
        'content-type': 'application/json',
        'x-crew-network': 'testnet',
      },
      body: JSON.stringify({ address, action: 'submit', signed }),
    }),
  )
  const rejectedBody = await rejected.json()
  assert.equal(rejected.status, 400)
  assert.equal(rejectedBody.status, 'rejected')
  assert.equal(rejectedBody.code, 'tx_bad_auth')
  assert.equal(rejectedBody.error.includes('tx_bad_auth'), true)

  responseFactory = () =>
    Response.json(
      { extras: { result_codes: { transaction: 'tx_bad_seq' } } },
      { status: 400 },
    )
  const ambiguous = await post({ action: 'submit', signed })
  assert.equal(ambiguous.code, 202)
  assert.equal(ambiguous.status, 'pending')

  const otherTx = new TransactionBuilder(new Account(address, '9'), {
    networkPassphrase: Networks.TESTNET,
    fee: '100',
  })
    .addOperation(
      Operation.payment({
        asset: Asset.native(),
        amount: '2',
        destination: Keypair.random().publicKey(),
      }),
    )
    .setTimeout(150)
    .build()
  otherTx.sign(key)
  const filler = Array.from({ length: 200 }, (_, i) => ({
    hash: String(i).padStart(64, '0'),
    ledger: 120,
    source_account: address,
    source_account_sequence: String(100 + i),
    paging_token: 'tok-' + i,
  }))
  const requestedCursors = []
  responseFactory = (url) => {
    if (url.includes('/transactions/')) return new Response('', { status: 404 })
    if (url.includes('/ledgers?'))
      return Response.json({
        _embedded: {
          records: [{ sequence: 150, closed_at: new Date().toISOString() }],
        },
      })
    if (url.includes('/transactions?')) {
      const u = new URL(url)
      const cursor = u.searchParams.get('cursor')
      requestedCursors.push(cursor)
      if (!cursor) return Response.json({ _embedded: { records: filler } })
      return Response.json({
        _embedded: {
          records: [
            {
              hash: Buffer.from(otherTx.hash()).toString('hex'),
              ledger: 120,
              source_account: address,
              source_account_sequence: otherTx.sequence,
              envelope_xdr: otherTx.toXDR(),
              paging_token: 'tok-end',
            },
          ],
        },
      })
    }
    return Response.json(
      { account_id: address, sequence: '10' },
      { headers: { 'latest-ledger': '150' } },
    )
  }
  const expired = { maxTime: Math.floor(Date.now() / 1000) - 50 }
  assert.equal((await status(expired)).status, 'expired')
  assert.deepEqual(requestedCursors, [null, 'tok-199'])
})
