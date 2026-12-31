import {
  Keypair,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk/base'
import {
  canUseMainnet,
  canUsePayments,
  unavailable,
} from '../../../service/deployment.mjs'
import { getNetwork, runWithNetwork } from '../../../service/network.mjs'
import { paymentOutcome } from '../../../service/payment-outcome.mjs'
import { recommendedFee, horizon } from '../../../service/stellar.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const now = () => Math.floor(Date.now() / 1000)
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

let rateMinute = 0
let rateGlobal = 0
const rateByAddress = new Map<string, number>()

function allowRate(address: string) {
  const m = Math.floor(now() / 60)
  if (rateMinute !== m) {
    rateMinute = m
    rateGlobal = 0
    rateByAddress.clear()
  }
  const perAddr = (rateByAddress.get(address) ?? 0) + 1
  if (++rateGlobal > 120 || perAddr > 30) return false
  rateByAddress.set(address, perAddr)
  return true
}

const formatStroops = (n: bigint) =>
  n / 10000000n + '.' + String(n % 10000000n).padStart(7, '0')
const definitiveRejectionCodes = new Set([
  'tx_bad_auth',
  'tx_bad_auth_extra',
  'tx_insufficient_balance',
  'tx_insufficient_fee',
  'tx_malformed',
  'tx_missing_operation',
  'tx_no_source_account',
])
function allowedOrigin(req: Request) {
  const reqOrigin = new URL(req.url).origin
  const origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  if (!origin || (site && site !== 'same-origin' && site !== 'none'))
    return false
  if (origin === reqOrigin) return true
  const extra = (process.env.CREW_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return extra.includes(origin)
}

async function readJsonBody(req: Request, maxBytes = 4096) {
  const reader = req.body?.getReader()
  if (!reader) throw Error('Empty body')
  let raw = ''
  let size = 0
  const decode = new TextDecoder()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if ((size += value.length) > maxBytes) {
      await reader.cancel()
      throw Error('Payload too large')
    }
    raw += decode.decode(value, { stream: true })
  }
  return JSON.parse(raw + decode.decode())
}

// A timeout (or a missing transaction record) cannot prove a transfer failed.
// Only clear a missing transfer once its sequence is still unused after expiry.
async function withdrawalStatus(
  address: string,
  hash: string,
  sequence: string,
  maxTime: number,
) {
  const receipt = await horizon('/transactions/' + hash, { missing: true })
  if (receipt) {
    const envelope = TransactionBuilder.fromXDR(
      receipt.envelope_xdr,
      getNetwork().passphrase,
    )
    const tx =
      envelope instanceof Transaction ? envelope : envelope.innerTransaction
    if (
      Buffer.from(envelope.hash()).toString('hex') !== receipt.hash ||
      Buffer.from(tx.hash()).toString('hex') !== hash ||
      tx.source !== address ||
      receipt.source_account !== address ||
      tx.sequence !== sequence ||
      receipt.source_account_sequence !== sequence ||
      Number(tx.timeBounds?.maxTime) !== maxTime ||
      !Number.isSafeInteger(receipt.ledger) ||
      receipt.ledger <= 0
    )
      return 'pending'
    const { result, fee_charged } = xdr.TransactionResult.fromXDR(
      receipt.result_xdr,
      'base64',
    ).toJSON() as { result: unknown; fee_charged: string }
    if (
      tx.operations.length !== 1 ||
      tx.operations[0].type !== 'payment' ||
      receipt.fee_charged !== fee_charged
    )
      return 'pending'
    const outcome = paymentOutcome(
      result,
      hash,
      !(envelope instanceof Transaction),
      1,
    )
    return outcome && receipt.successful === (outcome === 'settled')
      ? outcome
      : 'pending'
  }
  if (now() <= maxTime) return 'pending'
  const ledger = (await horizon('/ledgers?limit=1&order=desc'))._embedded
    ?.records?.[0]
  if (
    !Number.isSafeInteger(ledger?.sequence) ||
    ledger.sequence <= 0 ||
    !(Date.parse(ledger.closed_at) > maxTime * 1000)
  )
    return 'pending'
  const snapshotLedger: { value?: number } = {}
  const account = await horizon('/accounts/' + address, { snapshotLedger })
  if (
    account?.account_id !== address ||
    !Number.isSafeInteger(snapshotLedger.value) ||
    Number(snapshotLedger.value) < ledger.sequence
  )
    return 'pending'
  if (account.sequence === String(BigInt(sequence) - 1n)) return 'expired'
  // Another wallet operation may already have consumed this sequence.
  let cursor = ''
  for (let page = 0; page < 5; page++) {
    const query =
      '/accounts/' +
      address +
      '/transactions?include_failed=true&order=desc&limit=200' +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')
    const records = (await horizon(query))._embedded?.records ?? []
    for (const row of records) {
      if (
        row.source_account_sequence !== sequence ||
        row.source_account !== address ||
        !Number.isSafeInteger(row.ledger) ||
        row.ledger <= 0
      )
        continue
      const other = TransactionBuilder.fromXDR(
        row.envelope_xdr,
        getNetwork().passphrase,
      )
      const inner =
        other instanceof Transaction ? other : other.innerTransaction
      if (
        Buffer.from(other.hash()).toString('hex') === row.hash &&
        inner.source === address &&
        inner.sequence === sequence &&
        Buffer.from(inner.hash()).toString('hex') !== hash
      )
        return 'expired'
    }
    if (records.length < 200) break
    const next = records[records.length - 1]?.paging_token
    if (typeof next !== 'string' || !next) break
    cursor = next
  }
  return 'pending'
}

export async function POST(req: Request) {
  if (!canUsePayments()) return unavailable()
  return runWithNetwork(req, async () => {
    if (!allowedOrigin(req))
      return reply({ error: 'Open CrewCheckout directly.' }, 403)
    if (
      req.headers.get('content-type')?.split(';')[0].trim() !==
      'application/json'
    )
      return reply({ error: 'Use JSON.' }, 415)

    let data
    try {
      data = await readJsonBody(req, 4096)
    } catch {
      return reply({ error: 'Invalid or oversized request.' }, 400)
    }

    const net = getNetwork()
    const address = data?.address
    if (typeof address !== 'string' || !StrKey.isValidEd25519PublicKey(address))
      return reply({ error: 'Valid Stellar address required.' }, 400)
    if (!allowRate(address))
      return reply(
        { error: 'Too many wallet requests. Try again in a minute.' },
        429,
      )

    if (data.action === 'prepare') {
      try {
        const [accRes, ledRes, payRes, fee] = await Promise.all([
          fetch(net.horizonUrl + '/accounts/' + address, {
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(10000),
          }),
          fetch(net.horizonUrl + '/ledgers?limit=1&order=desc', {
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(10000),
          }),
          fetch(
            net.horizonUrl +
              '/accounts/' +
              address +
              '/payments?limit=8&order=desc',
            {
              cache: 'no-store',
              redirect: 'manual',
              signal: AbortSignal.timeout(10000),
            },
          ).catch(() => null),
          recommendedFee(),
        ])
        if (accRes.status === 404)
          return reply({
            activated: false,
            usdc: '0',
            xlm: '0',
            balances: [],
            recent: [],
            reserveXlm: '1.5',
            fee,
          })
        if (!accRes.ok || !ledRes.ok)
          return reply({ error: 'Unable to reach ' + net.label + '.' }, 503)

        const acc = await accRes.json()
        const ledData = await ledRes.json()
        const ledger = ledData?._embedded?.records?.[0]
        const baseReserve = BigInt(ledger?.base_reserve_in_stroops || 5000000)
        const reserveStroops =
          baseReserve *
          BigInt(
            2 +
              (acc.subentry_count || 0) +
              (acc.num_sponsoring || 0) -
              (acc.num_sponsored || 0),
          )
        const native = acc.balances?.find(
          (b: { asset_type: string }) => b.asset_type === 'native',
        )
        const usdc = acc.balances?.find(
          (b: { asset_code?: string; asset_issuer?: string }) =>
            b.asset_code === 'USDC' && b.asset_issuer === net.usdcIssuer,
        )
        const balances = (acc.balances || [])
          .filter(
            (b: { asset_type: string }) =>
              b.asset_type !== 'liquidity_pool_shares',
          )
          .map(
            (b: {
              asset_type: string
              asset_code?: string
              asset_issuer?: string
              balance: string
            }) => ({
              code: b.asset_type === 'native' ? 'XLM' : b.asset_code || '',
              issuer: b.asset_issuer,
              balance: b.balance,
            }),
          )
        const payJson = payRes?.ok
          ? await payRes.json().catch(() => null)
          : null
        const recent = (payJson?._embedded?.records || []).map(
          (p: {
            id: string
            type: string
            from?: string
            to?: string
            amount?: string
            starting_balance?: string
            asset_type?: string
            asset_code?: string
            created_at: string
            transaction_hash: string
          }) => ({
            id: p.id,
            type: p.type,
            direction: p.to === address ? 'in' : 'out',
            counterparty: p.to === address ? p.from : p.to,
            amount: p.amount || p.starting_balance || '0',
            asset:
              p.asset_type === 'native' || p.type === 'create_account'
                ? 'XLM'
                : p.asset_code || 'XLM',
            createdAt: p.created_at,
            hash: p.transaction_hash,
          }),
        )
        return reply({
          activated: true,
          sequence: acc.sequence,
          usdc: usdc?.balance || '0',
          usdcAuthorized: usdc?.is_authorized === true,
          xlm: native?.balance || '0',
          balances,
          recent,
          reserveXlm: formatStroops(reserveStroops),
          fee,
        })
      } catch {
        return reply({ error: 'Could not load wallet balances.' }, 503)
      }
    }

    if (data.action === 'status') {
      const { hash, sequence, maxTime } = data
      if (
        typeof hash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(hash) ||
        typeof sequence !== 'string' ||
        !/^[1-9][0-9]{0,18}$/.test(sequence) ||
        !Number.isSafeInteger(maxTime) ||
        maxTime <= 0
      )
        return reply({ error: 'Invalid withdrawal reference.' }, 400)
      try {
        return reply({
          hash,
          status: await withdrawalStatus(address, hash, sequence, maxTime),
        })
      } catch {
        return reply({ hash, status: 'pending' }, 202)
      }
    }

    if (data.action === 'submit') {
      const signed = data?.signed
      if (typeof signed !== 'string' || signed.length > 4096)
        return reply({ error: 'Invalid signed transaction.' }, 400)
      try {
        const tx = TransactionBuilder.fromXDR(signed, net.passphrase)
        const op = tx instanceof Transaction ? tx.operations[0] : null
        const maxTime = Number(
          tx instanceof Transaction ? tx.timeBounds?.maxTime : 0,
        )
        if (
          !(tx instanceof Transaction) ||
          tx.source !== address ||
          tx.operations.length !== 1 ||
          !op ||
          op.type !== 'payment' ||
          (op.source && op.source !== address) ||
          tx.signatures.length !== 1 ||
          !Number.isSafeInteger(maxTime) ||
          maxTime <= now() ||
          maxTime > now() + 300 ||
          !Keypair.fromPublicKey(address).verify(
            tx.hash(),
            tx.signatures[0].signature.value,
          )
        )
          return reply(
            {
              error:
                'Withdrawals must be a valid, signed single payment transaction.',
            },
            400,
          )
        const hash = Buffer.from(tx.hash()).toString('hex')
        if (
          net.isMainnet
            ? !canUseMainnet()
            : new URL(net.horizonUrl).hostname === 'horizon.stellar.org'
        )
          return reply({ error: 'Mainnet submission is disabled.' }, 403)
        // Only surface definitive non-ledger rejections; keep ambiguous responses pending.
        try {
          const submitted = await fetch(net.horizonUrl + '/transactions', {
            method: 'POST',
            body: new URLSearchParams({ tx: signed }),
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(18000),
          })
          if (submitted.status === 400) {
            const payload = await submitted.json().catch(() => null)
            const code = payload?.extras?.result_codes?.transaction
            if (typeof code === 'string' && definitiveRejectionCodes.has(code))
              return reply(
                {
                  hash,
                  status: 'rejected',
                  code,
                  error:
                    'Stellar rejected this withdrawal (' +
                    code +
                    '). Check your wallet balance, fee and signature before retrying.',
                },
                400,
              )
          }
        } catch {
          // Lost response stays recoverable through the same receipt lookup.
        }
        return reply({ hash, status: 'pending' }, 202)
      } catch {
        return reply({ error: 'Invalid signed transaction.' }, 400)
      }
    }

    return reply({ error: 'Unsupported action.' }, 400)
  })
}
