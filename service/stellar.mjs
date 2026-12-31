// Node-only classic payments on Stellar (Testnet Sandbox or Mainnet via service/network.mjs).
import {
  Account,
  Asset,
  Operation,
  StrKey,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk'
import { review, units, checkSignerAccount } from '../prototype/signatures.mjs'
import { canUseMainnet } from './deployment.mjs'
import { getNetwork } from './network.mjs'

function activeConfig() {
  const cfg = getNetwork()
  return {
    ...cfg,
    asset: new Asset('USDC', cfg.usdcIssuer),
    eurc: new Asset('EURC', cfg.eurcIssuer),
  }
}
function isValidTokenCode(code) {
  return typeof code === 'string' && /^[A-Za-z0-9]{1,12}$/.test(code)
}
function sendAssetFor(s, cfg) {
  if (s.asset === 'USDC') return cfg.asset
  if (s.asset === 'XLM') return Asset.native()
  if (s.asset === 'EURC' && !s.assetIssuer) return cfg.eurc
  check(
    isValidTokenCode(s.asset) &&
      typeof s.assetIssuer === 'string' &&
      StrKey.isValidEd25519PublicKey(s.assetIssuer),
    'Choose a valid Stellar asset.',
  )
  return new Asset(s.asset, s.assetIssuer)
}
function hopToAsset(hop) {
  if (!hop || hop.asset_type === 'native') return Asset.native()
  return new Asset(hop.asset_code, hop.asset_issuer)
}
function parsePath(hops) {
  if (!Array.isArray(hops) || hops.length === 0) return []
  check(hops.length <= 5, 'Route has too many hops.')
  return hops.map(hopToAsset)
}
const defaultFee = '100' // stroops per operation (base fallback)
const maxDynamicFee = 10000n // 0.001 XLM safety ceiling per operation
const now = () => Math.floor(Date.now() / 1000)
const digest = (tx) => Buffer.from(tx.hash()).toString('hex')
const amount = (n) =>
  n / 10000000n + '.' + String(n % 10000000n).padStart(7, '0')
const balance = (s) => (/^0(\.0{1,7})?$/.test(s) ? 0n : units(s))
function check(
  ok,
  message = 'The transaction does not match this checkout.',
  retryable = false,
) {
  if (!ok)
    throw Object.assign(new Error(message), {
      publicMessage: message,
      retryable,
    })
}

export async function horizon(path, { body, missing, snapshotLedger } = {}) {
  const { horizonUrl, label, isMainnet } = activeConfig()
  if (body)
    check(
      isMainnet
        ? canUseMainnet()
        : new URL(horizonUrl).hostname !== 'horizon.stellar.org',
      'Mainnet submission is disabled.',
    )
  let response
  try {
    response = await fetch(horizonUrl + path, {
      method: body ? 'POST' : 'GET',
      body,
      cache: 'no-store',
      // Reject redirects via response.ok without following them. Workers support manual.
      redirect: 'manual',
      signal: AbortSignal.timeout(body ? 18000 : 11000),
    })
  } catch {}
  if (response?.status === 404 && missing) return null
  check(
    response?.ok,
    body
      ? 'Checking the ledger for your payment. Do not pay again.'
      : label + ' is unavailable. Please try again.',
    true,
  )
  try {
    if (snapshotLedger)
      snapshotLedger.value = Number(response.headers.get('latest-ledger'))
    return await response.json()
  } catch {
    check(false, 'Unable to read ' + label + ' data. Try again.', true)
  }
}

export async function recommendedFee() {
  const { isMainnet } = activeConfig()
  if (!isMainnet) return defaultFee
  try {
    const stats = await horizon('/fee_stats', { missing: true })
    const p95 = BigInt(stats?.fee_charged?.p95 || defaultFee)
    const bounded =
      p95 < 100n ? 100n : p95 > maxDynamicFee ? maxDynamicFee : p95
    return String(bounded)
  } catch {
    return defaultFee
  }
}

function routeIds(path) {
  return parsePath(path)
    .map((asset) => asset.toString())
    .join(',')
}
export async function quoteRoute(
  value,
  sourceCode = 'XLM',
  sourceIssuer,
  approvedPath,
) {
  const cfg = activeConfig()
  const { asset } = cfg
  const dest = units(value)
  const isNative = sourceCode === 'XLM'
  const srcAsset = isNative
    ? Asset.native()
    : sendAssetFor({ asset: sourceCode, assetIssuer: sourceIssuer }, cfg)
  const query = new URLSearchParams({
    source_assets: isNative ? 'native' : srcAsset.code + ':' + srcAsset.issuer,
    destination_asset_type: 'credit_alphanum4',
    destination_asset_code: asset.code,
    destination_asset_issuer: asset.issuer,
    destination_amount: amount(dest),
  })
  const paths = await horizon('/paths/strict-receive?' + query)
  const matching = (paths._embedded?.records || []).filter(
    (p) =>
      (isNative
        ? p.source_asset_type === 'native' && p.path.length === 0
        : p.source_asset_code === srcAsset.code &&
          p.source_asset_issuer === srcAsset.issuer &&
          p.path.length <= 5) &&
      p.destination_asset_code === asset.code &&
      p.destination_asset_issuer === asset.issuer &&
      units(p.destination_amount) === dest &&
      (approvedPath === undefined ||
        routeIds(p.path) === routeIds(approvedPath)),
  )
  matching.sort((a, b) =>
    units(a.source_amount) < units(b.source_amount) ? -1 : 1,
  )
  const best = matching[0]
  check(
    best,
    'No ' +
      (isNative ? 'direct XLM' : sourceCode) +
      ' route for this share. Choose USDC or try again later.',
  )
  return { amount: amount(units(best.source_amount)), path: best.path || [] }
}

export async function quote(value, sourceCode = 'XLM', sourceIssuer) {
  return (await quoteRoute(value, sourceCode, sourceIssuer)).amount
}

export async function account(address) {
  const { asset, eurc, label } = activeConfig()
  check(
    typeof address === 'string' &&
      StrKey.isValidEd25519PublicKey(address) &&
      address !== asset.issuer &&
      address !== eurc.issuer,
    'Use a valid ' + label + ' G address.',
  )
  const a = await horizon('/accounts/' + address, { missing: true })
  check(
    a?.account_id === address,
    'Account not found. Fund your wallet on ' + label + ' first.',
  )
  const credit = a.balances.find(
    (b) => b.asset_code === asset.code && b.asset_issuer === asset.issuer,
  )
  const eurcCredit = a.balances.find(
    (b) => b.asset_code === eurc.code && b.asset_issuer === eurc.issuer,
  )
  const native = a.balances.find((b) => b.asset_type === 'native')
  // Avoid accounts that may supply their own liquidity to another buyer's operation.
  check(
    !credit || balance(credit.selling_liabilities) === 0n,
    'Use a wallet without open USDC sell offers.',
  )
  return { a, credit, eurcCredit, native }
}

function signer(address, a) {
  try {
    checkSignerAccount(address, a)
  } catch {
    check(
      false,
      'Use a testnet wallet with one active master key and no extra signers.',
    )
  }
}
export function merchantCheck(merchant, total) {
  return checkDestination(merchant, total, true)
}
// A personal recipient never signs or administers the order. Only participants
// spending funds must meet the single-signer requirement for these links.
export async function recipientCheck(recipient, total) {
  check(!getNetwork().isMainnet, 'Personal links are Testnet-only.')
  await checkDestination(recipient, total, false)
}
async function checkDestination(address, total, business) {
  try {
    await validateDestination(address, total, business)
  } catch (error) {
    if (!error.retryable) error.merchant = true
    throw error
  }
}
async function validateDestination(address, total, business) {
  const { a, credit } = await account(address)
  if (business) signer(address, a)
  const who = business ? 'merchant' : 'recipient'
  check(
    a.data?.['config.memo_required'] !== 'MQ==',
    'Use a ' + who + ' address that accepts payments without a memo.',
  )
  check(
    credit?.is_authorized === true,
    'The ' + who + ' needs an authorized testnet USDC trustline.',
  )
  check(
    units(credit.limit) -
      balance(credit.balance) -
      balance(credit.buying_liabilities) >=
      units(total),
    'The ' + who + ' USDC trustline cannot receive the full amount.',
  )
}

// A share belongs to one signer. Its legs deliver exact USDC amounts in
// signed order. Keep the address on the parent to prevent source substitution.
export function validateLegs(share) {
  const cfg = activeConfig()
  const multi = share.asset === 'MULTI'
  if (multi) {
    check(
      !cfg.isMainnet &&
        Array.isArray(share.legs) &&
        share.legs.length >= 2 &&
        share.legs.length <= 3 &&
        !share.assetIssuer &&
        !share.path &&
        !share.cap,
      'Choose two or three different payment assets on Testnet.',
    )
  } else {
    check(share.legs === undefined, 'Unexpected payment breakdown.')
  }
  const legs = multi ? share.legs : [share]
  const seen = new Set()
  let total = 0n
  for (const leg of legs) {
    check(
      leg &&
        leg.asset !== 'MULTI' &&
        leg.legs === undefined &&
        (!multi || leg.address === undefined),
      'Invalid payment breakdown.',
    )
    const id = sendAssetFor(leg, cfg).toString()
    check(!seen.has(id), 'Choose each payment asset only once.')
    seen.add(id)
    total += units(leg.amount)
    if (leg.asset !== 'USDC') units(leg.cap)
    if (multi) {
      if (leg.asset === 'USDC')
        check(!leg.cap || units(leg.cap) === units(leg.amount))
      if (leg.asset === 'XLM' || leg.asset === 'USDC')
        check(!leg.assetIssuer && !leg.path?.length)
      if (leg.path !== undefined) {
        check(
          Array.isArray(leg.path) &&
            leg.path.every(
              (h) =>
                h &&
                (h.asset_type === 'native' ||
                  (isValidTokenCode(h.asset_code) &&
                    StrKey.isValidEd25519PublicKey(h.asset_issuer))),
            ),
          'Invalid conversion path.',
        )
        parsePath(leg.path)
      }
    }
  }
  check(
    total === units(share.amount),
    'Combined amounts must match your share.',
  )
}
// Internal only, after validation. Every leg inherits its payer's address.
const legsFor = (s) =>
  s.legs ? s.legs.map((leg) => ({ ...leg, address: s.address })) : [s]
const countOps = (shares) =>
  shares.reduce((n, s) => n + (s.legs?.length ?? 1), 0)

function validate(view) {
  const { shares, total, merchant } = view
  check(Array.isArray(shares) && shares.length >= 1 && shares.length <= 5)
  check(
    new Set([merchant, ...shares.map((s) => s.address)]).size ===
      shares.length + 1,
    'Use different wallets for the merchant and each buyer.',
  )
  check(
    shares.reduce((sum, s) => sum + units(s.amount), 0n) === units(total),
    'Shares must equal the total.',
  )
  shares.forEach(validateLegs)
}

// Check cumulative liquidity in execution order. Quotes never reserve liquidity.
// The signed per-operation sendMax remains authoritative if the market changes.
async function forPayer(index, verify) {
  try {
    return await verify()
  } catch (error) {
    if (!error.retryable) error.payer = index
    throw error
  }
}
async function routes(shares) {
  const cfg = activeConfig()
  const groups = new Map()
  shares.forEach((share, index) =>
    legsFor(share).forEach((s) => {
      if (s.asset === 'USDC') return
      const key = sendAssetFor(s, cfg).toString() + '/' + routeIds(s.path)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ s, index })
    }),
  )
  await Promise.all(
    Array.from(groups.values(), async (routed) => {
      let cumulative = 0n
      const costs = await Promise.all(
        routed.map(({ s, index }) => {
          const total = amount((cumulative += units(s.amount)))
          return forPayer(
            index,
            async () =>
              (await quoteRoute(total, s.asset, s.assetIssuer, s.path ?? []))
                .amount,
          )
        }),
      )
      let previous = 0n
      for (const [i, cost] of costs.entries()) {
        const current = units(cost)
        await forPayer(routed[i].index, () =>
          check(
            current > previous && current - previous <= units(routed[i].s.cap),
            'The group conversion exceeds a ' +
              routed[i].s.asset +
              ' limit. A new quote and approval are needed.',
          ),
        )
        previous = current
      }
    }),
  )
}
export async function latestLedger(opFee = defaultFee) {
  const result = await horizon('/ledgers?limit=1&order=desc')
  const ledger = result?._embedded?.records?.[0]
  check(
    ledger && BigInt(ledger.base_reserve_in_stroops) > 0n,
    'Could not read the network reserve. Try again.',
    true,
  )
  check(
    BigInt(ledger.base_fee_in_stroops) <= BigInt(opFee),
    'Network fee increased. Wait for the fee to fall.',
    true,
  )
  return ledger
}
function funds(
  s,
  index,
  count,
  { a, native, credit, eurcCredit },
  ledger,
  opFee = defaultFee,
) {
  signer(s.address, a)
  const reserve =
    BigInt(ledger.base_reserve_in_stroops) *
    BigInt(2 + a.subentry_count + a.num_sponsoring - a.num_sponsored)
  const needed =
    (s.asset === 'XLM' ? units(s.cap) : 0n) +
    (index === 0 ? BigInt(opFee) * BigInt(count) : 0n)
  check(
    native &&
      balance(native.balance) - balance(native.selling_liabilities) - reserve >=
        needed,
    'This wallet needs more testnet XLM after reserves, fees and open offers.',
  )
  if (s.asset === 'USDC') {
    check(
      credit?.is_authorized === true,
      'Enable the authorized testnet USDC trustline or choose XLM.',
    )
    check(
      balance(credit.balance) >= units(s.amount),
      'This wallet needs more testnet USDC or a different payment asset.',
    )
  }
  if (s.asset !== 'USDC' && s.asset !== 'XLM') {
    const cfg = activeConfig()
    const sendAsset = sendAssetFor(s, cfg)
    const tokenBalance = a.balances.find(
      (b) =>
        b.asset_code === sendAsset.code && b.asset_issuer === sendAsset.issuer,
    )
    check(
      tokenBalance?.is_authorized === true,
      'Enable the authorized ' +
        sendAsset.code +
        ' trustline in your wallet or choose USDC/XLM.',
    )
    check(
      balance(tokenBalance.balance) -
        balance(tokenBalance.selling_liabilities) >=
        units(s.cap),
      'This wallet needs more ' +
        sendAsset.code +
        ' to cover your spending limit.',
    )
  }
}

// A join checks only this wallet. Unknown group allocations never delay it.
// The full snapshot below still verifies shared liquidity and all account
// conditions again at transaction construction and before submission.
export async function payerCheck(view, index) {
  return forPayer(index, async () => {
    const s = view.shares[index]
    check(s && s.asset, 'Choose a payment asset.')
    validateLegs(s)
    check(
      s.address !== view.merchant &&
        !view.shares.some(
          (x, i) =>
            i !== index &&
            (x.address === s.address || x.expected === s.address),
        ),
      'Choose a different wallet for each person.',
    )
    const [ledger, data, , opFee] = await Promise.all([
      latestLedger().catch(() => null),
      account(s.address),
      routes([s]),
      recommendedFee(),
    ])
    const verifiedLedger = ledger ?? (await latestLedger(opFee))
    if (BigInt(verifiedLedger.base_fee_in_stroops) > BigInt(opFee))
      await latestLedger(opFee)
    for (const leg of legsFor(s))
      funds(leg, index, countOps(view.shares), data, verifiedLedger, opFee)
  })
}

function opFeeFor(view) {
  if (
    typeof view?.fee === 'string' &&
    /^\d+$/.test(view.fee) &&
    Array.isArray(view?.shares) &&
    view.shares.length > 0
  ) {
    const perOp = BigInt(view.fee) / BigInt(countOps(view.shares))
    if (perOp >= 100n) return String(perOp)
  }
  return defaultFee
}

async function snapshot(view, opFee = defaultFee) {
  validate(view)
  const [ledger, accounts] = await Promise.all([
    latestLedger(opFee),
    Promise.all(
      view.shares.map((s, i) => forPayer(i, () => account(s.address))),
    ),
    view.creator
      ? recipientCheck(view.merchant, view.total)
      : merchantCheck(view.merchant, view.total),
    routes(view.shares),
  ])
  for (const [i, data] of accounts.entries()) {
    await forPayer(i, () => {
      for (const leg of legsFor(view.shares[i]))
        funds(leg, i, countOps(view.shares), data, ledger, opFee)
    })
  }
  return accounts[0].a.sequence
}

function construct(view, sequence, maxTime, opFee = defaultFee) {
  const cfg = activeConfig()
  const { asset, passphrase: networkPassphrase } = cfg
  const b = new TransactionBuilder(
    new Account(view.shares[0].address, sequence),
    {
      networkPassphrase,
      fee: opFee,
      timebounds: { minTime: 0, maxTime },
    },
  )
  for (const s of view.shares.flatMap(legsFor)) {
    const parties = { source: s.address, destination: view.merchant }
    const sendAsset = sendAssetFor(s, cfg)
    b.addOperation(
      s.asset === 'USDC'
        ? Operation.payment({ ...parties, asset, amount: s.amount })
        : Operation.pathPaymentStrictReceive({
            ...parties,
            sendAsset,
            sendMax: s.cap,
            destAsset: asset,
            destAmount: s.amount,
            path: s.asset === 'XLM' ? [] : parsePath(s.path),
          }),
    )
  }
  return b.build()
}

export async function build(view) {
  const cfg = activeConfig()
  const { asset, passphrase: networkPassphrase } = cfg
  const opFee = await recommendedFee()
  const sequence = await snapshot(view, opFee)
  const maxTime = Math.min(view.expires, now() + 300)
  check(
    Number.isSafeInteger(maxTime) && maxTime > now() + 10,
    'Checkout window has closed.',
  )
  const totalFee = String(BigInt(opFee) * BigInt(countOps(view.shares)))
  const unsigned = construct(view, sequence, maxTime, opFee).toXDR()
  const hash = review(unsigned, {
    network: networkPassphrase,
    merchant: view.merchant,
    total: view.total,
    asset: asset.toString(),
    maxTime: String(maxTime),
    sequence: String(BigInt(sequence) + 1n),
    fee: totalFee,
    payers: view.shares,
    shares: view.shares.flatMap(legsFor).map((s) => ({
      path: parsePath(s.path).map((a) => a.toString()),
      address: s.address,
      amount: s.amount,
      sendAsset:
        s.asset === 'USDC'
          ? asset.toString()
          : s.asset === 'XLM'
            ? 'native'
            : sendAssetFor(s, cfg).toString(),
      sendMax: s.asset === 'USDC' ? s.amount : s.cap,
    })),
  })
  return { unsigned, hash, maxTime, fee: totalFee }
}

export async function preflight(view) {
  const opFee = opFeeFor(view)
  const sequence = await snapshot(view, opFee)
  check(
    view.maxTime <= view.expires && view.maxTime > now() + 5,
    'Signing window has closed.',
  )
  const expected = construct(view, sequence, view.maxTime, opFee)
  check(
    expected.toXDR() === view.unsigned && digest(expected) === view.hash,
    'The frozen transaction or source wallet sequence changed. Do not sign again.',
  )
}

// Private entry point. The caller validates and combines signatures, rechecks the
// frozen intent and commits a unique durable submission claim before this call.
export async function submit(combinedXdr) {
  await horizon('/transactions', {
    body: new URLSearchParams({ tx: combinedXdr }),
  })
}

// A missing receipt alone is inconclusive. After maxTime, require a closed
// ledger and a consistent source snapshot whose sequence is still the one
// BEFORE this specific transaction. A changed sequence requires further review.
async function confirmUnused(view) {
  const { passphrase: networkPassphrase } = activeConfig()
  if (
    !Number.isSafeInteger(view.maxTime) ||
    view.maxTime <= 0 ||
    view.maxTime >= now() ||
    !view.unsigned
  )
    return null
  validate(view)
  const tx = TransactionBuilder.fromXDR(view.unsigned, networkPassphrase)
  const before = String(BigInt(tx.sequence) - 1n)
  if (
    digest(tx) !== view.hash ||
    construct(view, before, view.maxTime, opFeeFor(view)).toXDR() !==
      view.unsigned
  )
    return null
  const ledger = (await horizon('/ledgers?limit=1&order=desc'))._embedded
    ?.records?.[0]
  const closedAt = Date.parse(ledger?.closed_at) / 1000
  if (
    !Number.isSafeInteger(ledger?.sequence) ||
    ledger.sequence <= 0 ||
    !Number.isSafeInteger(closedAt) ||
    closedAt <= view.maxTime
  )
    return null
  const snapshotLedger = {}
  const source = await horizon('/accounts/' + tx.source, {
    snapshotLedger,
    missing: true,
  })
  if (
    !Number.isSafeInteger(snapshotLedger.value) ||
    snapshotLedger.value < ledger.sequence ||
    source?.account_id !== tx.source
  )
    return null
  if (source.sequence !== before) {
    // Sequence advanced externally. Confirm via authoritative account tx history
    // that a different ledger-confirmed transaction consumed tx.sequence.
    try {
      const records = (
        await horizon(
          '/accounts/' + tx.source + '/transactions?limit=20&order=desc',
        )
      )._embedded?.records
      const consumedByOther =
        Array.isArray(records) &&
        records.find(
          (r) =>
            r.source_account === tx.source &&
            r.source_account_sequence === tx.sequence &&
            typeof r.hash === 'string' &&
            r.hash !== view.hash &&
            Number.isSafeInteger(r.ledger) &&
            r.ledger > 0,
        )
      if (!consumedByOther) return null
    } catch {
      return null
    }
  }
  return {
    status: 'unpaid',
    hash: view.hash,
    checkedLedger: ledger.sequence,
    closedAt,
  }
}
// Each market maker buys the payment input and sells the next asset.
// Intermediate fills must net to zero across the entire approved path.
function verifyFills(
  offers,
  participants,
  source,
  destination,
  spent,
  received,
) {
  const net = new Map()
  function record(asset, delta) {
    const issued = asset.credit_alphanum4 ?? asset.credit_alphanum12
    const key =
      asset === 'native'
        ? asset
        : new Asset(issued.asset_code, issued.issuer).toString()
    net.set(key, (net.get(key) ?? 0n) + delta)
  }
  for (const claim of offers) {
    const fill = claim.liquidity_pool ?? claim.order_book
    check(fill && !participants.has(fill.seller_id))
    record(fill.asset_bought, BigInt(fill.amount_bought))
    record(fill.asset_sold, -BigInt(fill.amount_sold))
  }
  check(
    net.get(source.toString()) === spent &&
      net.get(destination.toString()) === -received,
  )
  net.delete(source.toString())
  net.delete(destination.toString())
  check([...net.values()].every((n) => n === 0n))
}
export async function reconcile(view) {
  const { asset, eurc, passphrase: networkPassphrase } = activeConfig()
  check(/^[0-9a-f]{64}$/.test(view.hash))
  const receipt = await horizon('/transactions/' + view.hash, {
    missing: true,
  })
  if (!receipt) return confirmUnused(view)
  validate(view)
  const envelope = TransactionBuilder.fromXDR(
    receipt.envelope_xdr,
    networkPassphrase,
  )
  const tx = envelope.innerTransaction ?? envelope
  check(
    digest(envelope) === receipt.hash &&
      digest(tx) === view.hash &&
      tx.source === receipt.source_account &&
      tx.sequence === receipt.source_account_sequence &&
      Number.isSafeInteger(receipt.ledger) &&
      receipt.ledger > 0 &&
      view.maxTime <= view.expires,
  )
  // Rebuild independently. Receipt processing may occur after the signing window.
  const expected = construct(
    view,
    String(BigInt(tx.sequence) - 1n),
    view.maxTime,
    opFeeFor(view),
  )
  check(digest(expected) === view.hash && expected.toXDR() === view.unsigned)
  const result = xdr.TransactionResult.fromXDR(
    receipt.result_xdr,
    'base64',
  ).toJSON()
  const info = { ledger: receipt.ledger, fee: String(receipt.fee_charged) }
  check(result.fee_charged === info.fee)
  const outcome = result.result
  if (
    receipt.successful === false &&
    (outcome.tx_failed ||
      outcome.tx_fee_bump_inner_failed?.result?.result?.tx_failed)
  ) {
    return {
      ...info,
      status: 'failed',
      message:
        'The ledger rejected a payment. All transfers rolled back. A network fee was charged.',
    }
  }
  const applied =
    outcome.tx_success ??
    outcome.tx_fee_bump_inner_success?.result?.result?.tx_success
  const legs = view.shares.flatMap(legsFor)
  check(receipt.successful === true && applied?.length === legs.length)
  const participants = new Set([
    view.merchant,
    ...view.shares.map((s) => s.address),
  ])
  const page = await horizon(
    '/transactions/' +
      receipt.hash +
      '/operations' +
      (legs.length > 10 ? '?limit=15' : ''),
  )
  const ops = page._embedded.records
  check(ops.length === legs.length)
  for (const [i, op] of ops.entries()) {
    const s = legs[i]
    check(
      op.transaction_successful === true &&
        op.transaction_hash === receipt.hash &&
        op.source_account === s.address &&
        op.from === s.address &&
        op.to === view.merchant &&
        op.asset_code === asset.code &&
        op.asset_issuer === asset.issuer &&
        units(op.amount) === units(s.amount),
    )
    const payment = applied[i].op_inner
    if (s.asset === 'USDC')
      check(op.type === 'payment' && payment.payment === 'success')
    else {
      const cfg = activeConfig()
      const sendAsset = sendAssetFor(s, cfg)
      const isNative = sendAsset.isNative()
      check(
        op.type === 'path_payment_strict_receive' &&
          (isNative
            ? op.source_asset_type === 'native' && op.path.length === 0
            : op.source_asset_code === sendAsset.code &&
              op.source_asset_issuer === sendAsset.issuer &&
              op.path.length <= 5 &&
              routeIds(op.path) === routeIds(s.path)) &&
          units(op.source_max) === units(s.cap) &&
          units(op.source_amount) <= units(s.cap),
      )
      const { last, offers } = payment.path_payment_strict_receive.success
      check(
        last.destination === view.merchant &&
          last.asset.credit_alphanum4?.asset_code === asset.code &&
          last.asset.credit_alphanum4?.issuer === asset.issuer &&
          BigInt(last.amount) === units(s.amount),
      )
      verifyFills(
        offers,
        participants,
        sendAsset,
        asset,
        units(op.source_amount),
        units(s.amount),
      )
    }
  }
  let cursor = 0
  const spent = view.shares.map((share) => {
    const values = legsFor(share).map((leg) => {
      const op = ops[cursor++]
      return leg.asset === 'USDC' ? op.amount : op.source_amount
    })
    return share.legs ? values : values[0]
  })
  return { ...info, status: 'settled', spent }
}
