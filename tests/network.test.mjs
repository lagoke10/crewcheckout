import assert from 'node:assert/strict'
import test from 'node:test'
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk'
import { getNetwork, resolveRequestNetwork } from '../service/network.mjs'
import { combine, verifyReply } from '../prototype/signatures.mjs'
import {
  canUseMainnet,
  canUsePayments,
  canUseTestnet,
} from '../service/deployment.mjs'
import { build, preflight, reconcile } from '../service/stellar.mjs'
import { createStore } from '../service/store.mjs'

test('Network config defaults to Stellar Testnet Sandbox with Friendbot enabled', () => {
  const net = getNetwork({})
  assert.equal(net.id, 'testnet')
  assert.equal(net.isMainnet, false)
  assert.equal(net.allowFriendbot, true)
  assert.equal(net.passphrase, 'Test SDF Network ; September 2015')
  assert.equal(
    net.usdcIssuer,
    'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  )
  assert.equal(net.horizonUrl, 'https://horizon-testnet.stellar.org')
})

test('Mainnet config uses Circle Mainnet USDC, disables Friendbot, and requires CREW_MAINNET_LIVE=1', () => {
  const locked = getNetwork({ CREW_ENVIRONMENT: 'mainnet' })
  assert.equal(locked.id, 'mainnet')
  assert.equal(locked.isMainnet, true)
  assert.equal(locked.live, false)
  assert.equal(locked.allowFriendbot, false)
  assert.equal(locked.passphrase, 'Public Global Stellar Network ; September 2015')
  assert.equal(
    locked.usdcIssuer,
    'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  )
  assert.equal(locked.horizonUrl, 'https://horizon.stellar.org')
  assert.equal(canUseTestnet({ CREW_ENVIRONMENT: 'mainnet' }), false)
  assert.equal(canUseMainnet({ CREW_ENVIRONMENT: 'mainnet' }), false)
  assert.equal(canUsePayments({ CREW_ENVIRONMENT: 'mainnet' }), false)

  assert.equal(
    canUseMainnet({ CREW_ENVIRONMENT: 'sandbox', CREW_MAINNET_LIVE: '1' }),
    false,
  )

  const liveEnv = {
    CREW_ENVIRONMENT: 'mainnet',
    CREW_MAINNET_LIVE: '1',
    STELLAR_HORIZON_URL: 'https://stellar-mainnet.example.com/',
  }
  const live = getNetwork(liveEnv)
  assert.equal(live.live, true)
  assert.equal(live.allowFriendbot, false)
  assert.equal(live.horizonUrl, 'https://stellar-mainnet.example.com')
  assert.equal(canUseMainnet(liveEnv), true)
  assert.equal(canUsePayments(liveEnv), true)

  const dualVercel = {
    VERCEL: '1',
    CREW_ENVIRONMENT: 'dual',
    CREW_MAINNET_LIVE: '1',
  }
  assert.equal(canUseTestnet(dualVercel), true)
  assert.equal(canUseMainnet(dualVercel), true)
  assert.equal(
    resolveRequestNetwork(
      { url: 'https://crew-checkout.vercel.app/api/orders', headers: new Headers({ 'x-crew-network': 'mainnet' }) },
      dualVercel,
    ),
    'mainnet',
  )
  assert.equal(
    resolveRequestNetwork(
      { url: 'https://crew-checkout.vercel.app/api/orders', headers: new Headers() },
      dualVercel,
    ),
    'testnet',
  )
  assert.equal(
    canUseMainnet({ VERCEL: '1', CREW_ENVIRONMENT: 'dual' }),
    false,
  )
  assert.equal(
    resolveRequestNetwork(
      { url: 'https://crew-checkout.vercel.app/api/orders', headers: new Headers({ 'x-crew-network': 'mainnet' }) },
      { VERCEL: '1', CREW_ENVIRONMENT: 'dual', CREW_MAINNET_LIVE: '0' },
    ),
    'testnet',
  )
})

test('Mainnet build and preflight propagate dynamic surge fee_stats end-to-end', async () => {
  const prevEnv = {
    CREW_ENVIRONMENT: process.env.CREW_ENVIRONMENT,
    CREW_MAINNET_LIVE: process.env.CREW_MAINNET_LIVE,
  }
  const prevFetch = globalThis.fetch
  const merchant = Keypair.random().publicKey()
  const payerKey = Keypair.random()
  const payer = payerKey.publicKey()
  const mainnetUsdc =
    'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'

  process.env.CREW_ENVIRONMENT = 'mainnet'
  process.env.CREW_MAINNET_LIVE = '1'
  globalThis.fetch = async (url) => {
    const path = String(url)
    if (path.endsWith('/fee_stats'))
      return Response.json({ fee_charged: { p95: '500' } })
    if (path.includes('/ledgers'))
      return Response.json({
        _embedded: {
          records: [
            { base_reserve_in_stroops: '5000000', base_fee_in_stroops: '200' },
          ],
        },
      })
    if (path.includes('/accounts/' + merchant))
      return Response.json({
        account_id: merchant,
        sequence: '10',
        subentry_count: 1,
        num_sponsoring: 0,
        num_sponsored: 0,
        signers: [{ key: merchant, weight: 1, type: 'ed25519_public_key' }],
        thresholds: { low_threshold: 0, med_threshold: 1, high_threshold: 1 },
        balances: [
          { asset_type: 'native', balance: '100.0000000', selling_liabilities: '0.0000000' },
          {
            asset_code: 'USDC',
            asset_issuer: mainnetUsdc,
            balance: '0.0000000',
            limit: '1000.0000000',
            buying_liabilities: '0.0000000',
            selling_liabilities: '0.0000000',
            is_authorized: true,
          },
        ],
      })
    if (path.includes('/accounts/' + payer))
      return Response.json({
        account_id: payer,
        sequence: '42',
        subentry_count: 1,
        num_sponsoring: 0,
        num_sponsored: 0,
        signers: [{ key: payer, weight: 1, type: 'ed25519_public_key' }],
        thresholds: { low_threshold: 0, med_threshold: 1, high_threshold: 1 },
        balances: [
          { asset_type: 'native', balance: '100.0000000', selling_liabilities: '0.0000000' },
          {
            asset_code: 'USDC',
            asset_issuer: mainnetUsdc,
            balance: '50.0000000',
            limit: '1000.0000000',
            buying_liabilities: '0.0000000',
            selling_liabilities: '0.0000000',
            is_authorized: true,
          },
        ],
      })
    throw new Error('Unexpected fetch: ' + path)
  }

  try {
    const view = {
      merchant,
      total: '10',
      expires: Math.floor(Date.now() / 1000) + 600,
      shares: [{ address: payer, amount: '10', asset: 'USDC' }],
    }
    const built = await build(view)
    assert.equal(built.fee, '500')
    const tx = TransactionBuilder.fromXDR(built.unsigned, Networks.PUBLIC)
    assert.equal(tx.fee, '500')

    // Sign with Mainnet passphrase and verify verifyReply + combine succeed on PUBLIC
    tx.sign(payerKey)
    const signedXdr = tx.toXDR()
    assert.equal(
      verifyReply(built.unsigned, built.hash, payer, signedXdr, Networks.PUBLIC),
      true,
    )
    const combined = combine(
      built.unsigned,
      built.hash,
      { [payer]: signedXdr },
      Networks.PUBLIC,
    )
    const parsedCombined = TransactionBuilder.fromXDR(combined, Networks.PUBLIC)
    assert.equal(parsedCombined.signatures.length, 1)

    await preflight({ ...view, ...built })
  } finally {
    globalThis.fetch = prevFetch
    if (prevEnv.CREW_ENVIRONMENT === undefined) delete process.env.CREW_ENVIRONMENT
    else process.env.CREW_ENVIRONMENT = prevEnv.CREW_ENVIRONMENT
    if (prevEnv.CREW_MAINNET_LIVE === undefined) delete process.env.CREW_MAINNET_LIVE
    else process.env.CREW_MAINNET_LIVE = prevEnv.CREW_MAINNET_LIVE
  }
})

test('Deadline race (Issue 5): join at 91s remaining rejects if readiness delay crosses 90s cutoff', async () => {
  const merchant = Keypair.random().publicKey()
  const payer = Keypair.random().publicKey()
  let clock = 1_800_000_000
  const provider = {
    async merchantCheck() {},
    async payerCheck() {
      // Simulate 2-second Horizon readiness delay crossing the 90s threshold (91 -> 89)
      clock += 2
    },
    async build() {
      throw Error('should not build')
    },
    async preflight() {},
    async submit() {},
    async reconcile() {
      return null
    },
  }
  const store = createStore(provider, ':memory:', () => clock)
  try {
    const issued = await store.handle({
      action: 'issue',
      merchant,
      seller: 'Coastline',
      title: 'Room',
      reference: 'RACE-1',
      total: '10',
      minutes: 10,
      requestId: 'r'.repeat(32),
    })
    const adminView = await store.handle({
      action: 'get',
      id: issued.id,
      token: issued.admin,
    })
    const allocated = await store.handle({
      action: 'allocate',
      id: issued.id,
      token: adminView.leader,
      shares: [{ name: 'Ada', amount: '10' }],
    })
    // Advance clock to exactly 91 seconds before expiry
    clock = allocated.expires - 91
    await assert.rejects(
      () =>
        store.handle({
          action: 'join',
          id: issued.id,
          token: allocated.invites[0],
          address: payer,
          asset: 'USDC',
        }),
      /Less than 90 seconds remain/,
    )
    // Verify summary counts active link accurately (Issue 3)
    const sum = store.summary(merchant)
    assert.equal(sum.activeLinks, 1)
    assert.equal(sum.confirmedCount, 0)
    assert.equal(sum.confirmedUsdc, '0')
  } finally {
    store.close()
  }
})

test('Sequence drift (Issue 6): reconcile resolves unpaid when another confirmed tx consumed tx.sequence, fails closed otherwise', async () => {
  const prevEnv = {
    CREW_ENVIRONMENT: process.env.CREW_ENVIRONMENT,
    CREW_MAINNET_LIVE: process.env.CREW_MAINNET_LIVE,
  }
  const prevFetch = globalThis.fetch
  delete process.env.CREW_ENVIRONMENT
  delete process.env.CREW_MAINNET_LIVE

  const merchant = Keypair.random().publicKey()
  const payer = Keypair.random().publicKey()
  const testnetUsdc = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
  let accountTxs = []
  let ledgerClosedAt = new Date((Math.floor(Date.now() / 1000) + 600) * 1000).toISOString()

  globalThis.fetch = async (url) => {
    const path = String(url)
    if (path.includes('/transactions/') && !path.includes('/accounts/'))
      return new Response('Not Found', { status: 404 })
    if (path.includes('/ledgers'))
      return Response.json(
        {
          _embedded: {
            records: [
              {
                sequence: 500,
                closed_at: ledgerClosedAt,
                base_reserve_in_stroops: '5000000',
                base_fee_in_stroops: '100',
              },
            ],
          },
        },
        { headers: { 'latest-ledger': '500' } },
      )
    if (path.includes('/accounts/' + payer + '/transactions'))
      return Response.json({ _embedded: { records: accountTxs } })
    if (path.includes('/accounts/' + merchant))
      return Response.json({
        account_id: merchant,
        sequence: '10',
        subentry_count: 1,
        num_sponsoring: 0,
        num_sponsored: 0,
        signers: [{ key: merchant, weight: 1, type: 'ed25519_public_key' }],
        thresholds: { low_threshold: 0, med_threshold: 1, high_threshold: 1 },
        balances: [
          { asset_type: 'native', balance: '100.0000000', selling_liabilities: '0.0000000' },
          {
            asset_code: 'USDC',
            asset_issuer: testnetUsdc,
            balance: '0.0000000',
            limit: '1000.0000000',
            buying_liabilities: '0.0000000',
            selling_liabilities: '0.0000000',
            is_authorized: true,
          },
        ],
      })
    if (path.includes('/accounts/' + payer))
      return Response.json(
        {
          account_id: payer,
          sequence: '43', // Advanced externally beyond '41' (tx used '42')
          subentry_count: 1,
          num_sponsoring: 0,
          num_sponsored: 0,
          signers: [{ key: payer, weight: 1, type: 'ed25519_public_key' }],
          thresholds: { low_threshold: 0, med_threshold: 1, high_threshold: 1 },
          balances: [
            { asset_type: 'native', balance: '100.0000000', selling_liabilities: '0.0000000' },
            {
              asset_code: 'USDC',
              asset_issuer: testnetUsdc,
              balance: '50.0000000',
              limit: '1000.0000000',
              buying_liabilities: '0.0000000',
              selling_liabilities: '0.0000000',
              is_authorized: true,
            },
          ],
        },
        { headers: { 'latest-ledger': '500' } },
      )
    throw new Error('Unexpected fetch: ' + path)
  }

  try {
    // Build a valid tx at sequence 44 (from payer seq 43), then simulate expiry
    const built = await build({
      merchant,
      total: '10',
      expires: Math.floor(Date.now() / 1000) + 120,
      shares: [{ address: payer, amount: '10', asset: 'USDC' }],
    })
    const expiredView = {
      merchant,
      total: '10',
      expires: built.maxTime,
      maxTime: Math.floor(Date.now() / 1000) - 10,
      shares: [{ address: payer, amount: '10', asset: 'USDC' }],
      unsigned: built.unsigned,
      hash: built.hash,
      fee: built.fee,
    }
    // Re-build unsigned with maxTime matching expiredView so construct() matches
    const txOrig = TransactionBuilder.fromXDR(built.unsigned, Networks.TESTNET)
    const seqUsed = txOrig.sequence

    // Case A: account sequence advanced to '45' and NO superseding tx in history -> fail closed (null)
    const origFetch = globalThis.fetch
    globalThis.fetch = async (url) => {
      const res = await origFetch(url)
      if (String(url).includes('/accounts/' + payer) && !String(url).includes('/transactions')) {
        const body = await res.json()
        body.sequence = String(BigInt(seqUsed) + 1n)
        return Response.json(body, { headers: { 'latest-ledger': '500' } })
      }
      return res
    }
    // Note: construct() checks maxTime === view.maxTime; use built.maxTime and mock Date.now
    const realDateNow = Date.now
    Date.now = () => (built.maxTime + 30) * 1000
    try {
      const viewForReconcile = {
        merchant,
        total: '10',
        expires: built.maxTime,
        maxTime: built.maxTime,
        shares: [{ address: payer, amount: '10', asset: 'USDC' }],
        unsigned: built.unsigned,
        hash: built.hash,
        fee: built.fee,
      }
      accountTxs = []
      const unresolved = await reconcile(viewForReconcile)
      assert.equal(unresolved, null)

      // Case B: another confirmed tx consumed seqUsed -> resolves safely to unpaid
      accountTxs = [
        {
          source_account: payer,
          source_account_sequence: seqUsed,
          hash: 'b'.repeat(64),
          ledger: 499,
        },
      ]
      const resolved = await reconcile(viewForReconcile)
      assert.equal(resolved?.status, 'unpaid')
      assert.equal(resolved?.hash, built.hash)
    } finally {
      Date.now = realDateNow
    }
  } finally {
    globalThis.fetch = prevFetch
    if (prevEnv.CREW_ENVIRONMENT === undefined) delete process.env.CREW_ENVIRONMENT
    else process.env.CREW_ENVIRONMENT = prevEnv.CREW_ENVIRONMENT
    if (prevEnv.CREW_MAINNET_LIVE === undefined) delete process.env.CREW_MAINNET_LIVE
    else process.env.CREW_MAINNET_LIVE = prevEnv.CREW_MAINNET_LIVE
  }
})

test('Role-by-state privacy matrix (Issue 11): payers cannot see sibling wallets, caps, or invites outside signing', async () => {
  const merchant = Keypair.random().publicKey()
  const ada = Keypair.random().publicKey()
  const tobi = Keypair.random().publicKey()
  const store = createStore(
    {
      async merchantCheck() {},
      async payerCheck() {},
      async build() {
        throw Error('unused')
      },
      async preflight() {},
      async submit() {},
      async reconcile() {
        return null
      },
    },
    ':memory:',
  )
  try {
    const issued = await store.handle({
      action: 'issue',
      merchant,
      seller: 'Coastline',
      title: 'Weekend',
      reference: 'PRIV-1',
      total: '10',
      minutes: 15,
      requestId: 'p'.repeat(32),
    })
    const adminView = await store.handle({
      action: 'get',
      id: issued.id,
      token: issued.admin,
    })
    const alloc = await store.handle({
      action: 'allocate',
      id: issued.id,
      token: adminView.leader,
      shares: [
        { name: 'Ada', amount: '4' },
        { name: 'Tobi', amount: '6' },
      ],
    })
    await store.handle({
      action: 'join',
      id: issued.id,
      token: alloc.invites[0],
      address: ada,
      asset: 'USDC',
    })
    await store.handle({
      action: 'join',
      id: issued.id,
      token: alloc.invites[1],
      address: tobi,
      asset: 'XLM',
      cap: '25',
    })
    // Payer 0 (Ada) view during 'open': must NOT see Tobi's address, cap, asset, amount, or invites
    const adaView = await store.handle({
      action: 'get',
      id: issued.id,
      token: alloc.invites[0],
    })
    assert.equal(adaView.invites, undefined)
    assert.equal(adaView.leader, undefined)
    assert.equal(adaView.shares[0].address, ada)
    assert.equal(adaView.shares[1].address, undefined)
    assert.equal(adaView.shares[1].cap, undefined)
    assert.equal(adaView.shares[1].asset, undefined)
    assert.equal(adaView.shares[1].amount, '0')
    assert.equal(adaView.shares[1].name, 'Payer 2')
  } finally {
    store.close()
  }
})
