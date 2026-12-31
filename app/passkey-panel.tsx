'use client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Copy,
  Check,
  ExternalLink,
  KeyRound,
  QrCode,
  RefreshCw,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import {
  explorerTxBase,
  isMainnet,
  issuer,
  net,
  networkHeaders,
  networkLabel,
  short,
  units,
  wallet,
  walletPrompt,
} from './core'
import { exportPasskeySecret, getStoredPasskey } from './passkey-wallet'
import {
  readWithdrawal,
  reserveWithdrawal,
  type Withdrawal,
} from './withdrawal-state'
import { CopyButton } from './ui'
import { WalletCheck } from './wallet-check'

type BalanceItem = { code: string; issuer?: string; balance: string }
type RecentTx = {
  id: string
  type: string
  direction: 'in' | 'out'
  counterparty?: string
  amount: string
  asset: string
  createdAt: string
  hash: string
}
type WalletData = {
  activated: boolean
  sequence?: string
  usdc: string
  usdcAuthorized?: boolean
  xlm: string
  balances: BalanceItem[]
  recent: RecentTx[]
  reserveXlm: string
  fee: string
}

type PanelProps = {
  address: string
  unlock?: () => Promise<void>
  create?: () => Promise<void>
  compact?: boolean
}
export function PasskeyWalletPanel(props: PanelProps) {
  const activeAddr = props.address || getStoredPasskey()?.publicKey || ''
  return (
    <WalletPanel key={net + activeAddr} {...props} activeAddr={activeAddr} />
  )
}

function WalletPanel({
  address,
  activeAddr,
  unlock,
  create,
  compact = false,
}: PanelProps & { activeAddr: string }) {
  const [data, setData] = useState<WalletData | null>(null)
  const [loading, setLoading] = useState(false)
  const [selectedAsset, setSelectedAsset] = useState('USDC')
  const [destination, setDestination] = useState('')
  const [amount, setAmount] = useState('')
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [successHash, setSuccessHash] = useState('')
  const [secret, setSecret] = useState('')
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [showQr, setShowQr] = useState(false)

  const storageKey = 'crew:withdrawal:' + net + ':' + activeAddr
  const [pending, setPending] = useState<Withdrawal | null>(null)
  const [storageReady, setStorageReady] = useState(false)
  const [notice, setNotice] = useState('')
  const generation = useRef(0)
  const mounted = useRef(false)
  const sending = useRef(false)

  function hideSecret() {
    generation.current++
    setSecret('')
    setCopiedSecret(false)
  }
  useEffect(() => {
    mounted.current = true
    const hideIfHidden = () => {
      if (document.hidden) hideSecret()
    }
    const restore = () => {
      try {
        const saved = readWithdrawal(storageKey)
        setPending(saved)
        if (saved) setSuccessHash('')
        setStorageReady(true)
      } catch {
        setStorageReady(false)
        setNotice(
          'Cannot verify previous payments. Enable site storage and check wallet activity before sending.',
        )
      }
    }
    restore()
    const changed = (event: StorageEvent) => {
      if (!event.key || event.key === storageKey) restore()
      hideSecret()
    }
    document.addEventListener('visibilitychange', hideIfHidden)
    window.addEventListener('pagehide', hideSecret)
    window.addEventListener('storage', changed)
    return () => {
      mounted.current = false
      generation.current++
      document.removeEventListener('visibilitychange', hideIfHidden)
      window.removeEventListener('pagehide', hideSecret)
      window.removeEventListener('storage', changed)
    }
  }, [storageKey])
  useEffect(() => {
    hideSecret()
  }, [address])
  useEffect(() => {
    if (!secret) return
    const timer = setTimeout(hideSecret, 30000)
    window.addEventListener('blur', hideSecret)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', hideSecret)
    }
  }, [secret])

  useEffect(() => {
    if (!pending) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function check(record: Withdrawal) {
      try {
        const res = await fetch('/api/withdraw', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...networkHeaders() },
          body: JSON.stringify({
            action: 'status',
            address: activeAddr,
            ...record,
          }),
          signal: AbortSignal.timeout(35000),
        })
        const result = await res.json()
        if (stopped) return
        if (
          res.ok &&
          result.hash === record.hash &&
          ['settled', 'failed', 'expired'].includes(result.status)
        ) {
          if (readWithdrawal(storageKey)?.hash !== record.hash) return
          localStorage.removeItem(storageKey)
          setPending(null)
          if (result.status === 'settled') {
            setSuccessHash(record.hash)
            setAmount('')
            setMemo('')
          } else {
            setNotice(
              result.status === 'expired'
                ? 'This payment expired without settling. Review your details before trying again.'
                : 'Payment failed on Stellar. Check your balance and destination.',
            )
          }
          void refresh()
          return
        }
      } catch {
        /* Keep the reservation when the network or storage is unavailable. */
      }
      if (!stopped)
        timer = setTimeout(
          () => void check(record),
          Date.now() > record.maxTime * 1000 ? 20000 : 5000,
        )
    }
    void check(pending)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [pending, storageKey])

  async function refresh() {
    if (!activeAddr) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...networkHeaders() },
        body: JSON.stringify({ action: 'prepare', address: activeAddr }),
        signal: AbortSignal.timeout(12000),
      })
      const json = await res.json()
      if (!res.ok) throw Error(json.error || 'Could not load balances.')
      setData(json)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [activeAddr])

  async function withdraw() {
    if (
      busy ||
      sending.current ||
      pending ||
      !storageReady ||
      !data?.activated ||
      !data.sequence
    )
      return
    sending.current = true
    setNotice('')
    setBusy(true)
    setError('')
    setSuccessHash('')
    try {
      if (readWithdrawal(storageKey))
        throw Error('Check your pending payment first.')
      if (!address && unlock) await unlock()
      const sdk = await import('@stellar/stellar-sdk/base')
      const dest = destination.trim()
      if (!sdk.StrKey.isValidEd25519PublicKey(dest) || dest === activeAddr)
        throw Error('Enter a valid external Stellar G address.')
      if (units(amount) <= 0n)
        throw Error('Enter a positive amount (up to 7 decimal places).')
      if (memo.trim().length > 28)
        throw Error('Memo must be 28 characters or fewer.')

      const current = await wallet()
      if (current.address !== activeAddr)
        throw Error('Unlock your Passkey wallet first.')

      const chosen = data.balances.find((b) => b.code === selectedAsset)
      const sendAsset =
        selectedAsset === 'XLM'
          ? sdk.Asset.native()
          : selectedAsset === 'USDC'
            ? new sdk.Asset('USDC', issuer)
            : chosen?.issuer
              ? new sdk.Asset(chosen.code, chosen.issuer)
              : new sdk.Asset('USDC', issuer)

      const builder = new sdk.TransactionBuilder(
        new sdk.Account(activeAddr, data.sequence),
        {
          networkPassphrase: net,
          fee: data.fee || '100',
          timebounds: {
            minTime: 0,
            maxTime: Math.floor(Date.now() / 1000) + 180,
          },
        },
      ).addOperation(
        sdk.Operation.payment({
          destination: dest,
          asset: sendAsset,
          amount: amount.trim(),
        }),
      )
      if (memo.trim()) builder.addMemo(sdk.Memo.text(memo.trim()))
      const tx = builder.build()

      const signed = await walletPrompt(
        current.api.signTransaction(tx.toXDR(), {
          address: activeAddr,
          networkPassphrase: net,
        }),
      )
      if (signed.error || !signed.signedTxXdr)
        throw Error('Transaction cancelled.')

      if (!mounted.current) return
      const signedTx = sdk.TransactionBuilder.fromXDR(signed.signedTxXdr, net)
      const reviewed = tx.hash()
      const hash = Array.from(reviewed, (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')
      if (signedTx.hash().some((b, i) => b !== reviewed[i]))
        throw Error('Wallet returned a different payment.')
      const record = {
        hash,
        sequence: tx.sequence,
        maxTime: Number(tx.timeBounds?.maxTime),
      }
      if (record.maxTime <= Date.now() / 1000)
        throw Error('The signing window expired. Review your payment again.')
      // Reserve before attempting I/O, including when the browser closes mid-request.
      reserveWithdrawal(storageKey, record)
      setPending(record)
      const submitRes = await fetch('/api/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...networkHeaders() },
        body: JSON.stringify({
          action: 'submit',
          address: activeAddr,
          signed: signed.signedTxXdr,
        }),
        signal: AbortSignal.timeout(25000),
      }).catch(() => null)
      if (submitRes?.status === 400) {
        const body = await submitRes.json().catch(() => null)
        if (body?.status === 'rejected' && typeof body.error === 'string')
          setError(body.error)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  async function revealSecret() {
    setError('')
    try {
      if (getStoredPasskey()?.publicKey !== activeAddr)
        throw Error('Connect the saved passkey wallet to export its key.')
      const attempt = ++generation.current
      const s = await exportPasskeySecret()
      if (
        attempt === generation.current &&
        !document.hidden &&
        getStoredPasskey()?.publicKey === activeAddr
      )
        setSecret(s)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!activeAddr) {
    return (
      <div className="box" style={{ display: 'grid', gap: 12 }}>
        <div>
          <b>No Passkey wallet found</b>
          <p>Create or unlock a Passkey wallet to view balances and withdraw.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {create && (
            <button
              type="button"
              className="primary"
              onClick={() => void create()}
            >
              Create Passkey wallet
            </button>
          )}
          {unlock && (
            <button
              type="button"
              className="sub"
              onClick={() => void unlock()}
            >
              Unlock existing Passkey
            </button>
          )}
        </div>
      </div>
    )
  }

  const assetChoices =
    data?.balances?.length && data.balances.length > 0
      ? data.balances.map((b) => b.code)
      : ['USDC', 'XLM']

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div className="card" style={{ display: 'grid', gap: 14 }}>
        <div className="spread">
          <div>
            <small>{networkLabel} · Passkey Wallet</small>
            <h2 style={{ margin: '4px 0 0' }}>Your receiving address</h2>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="sub"
              onClick={() => setShowQr((x) => !x)}
            >
              <QrCode /> {showQr ? 'Hide QR' : 'QR'}
            </button>
            <button
              type="button"
              className="sub"
              disabled={loading}
              onClick={() => void refresh()}
            >
              <RefreshCw /> {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        <div className="retainedAddr">
          <div className="spread">
            <small>Public Stellar address</small>
            <CopyButton value={activeAddr} label="Copy address" />
          </div>
          <code>{activeAddr}</code>
        </div>

        {showQr && (
          <div
            style={{ display: 'flex', justifyContent: 'center', padding: 8 }}
          >
            <QRCodeSVG value={activeAddr} size={180} level="M" marginSize={3} />
          </div>
        )}

        {!address && unlock && (
          <button
            type="button"
            className="primary"
            onClick={() => void unlock()}
          >
            Unlock Passkey to sign transactions
          </button>
        )}

        {data && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: 10,
            }}
          >
            {data.balances.length > 0 ? (
              data.balances.map((b) => (
                <div key={b.code + (b.issuer || '')} className="box">
                  <small>{b.code}</small>
                  <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {Number(b.balance).toLocaleString(undefined, {
                      maximumFractionDigits: 4,
                    })}
                  </div>
                </div>
              ))
            ) : (
              <div className="box">
                <small>Status</small>
                <div style={{ marginTop: 4 }}>
                  <b>Unactivated</b> —{' '}
                  {isMainnet
                    ? 'Send at least 2 XLM to this address to activate it on Stellar Mainnet.'
                    : 'Click Get free test XLM below to activate.'}
                </div>
              </div>
            )}
          </div>
        )}

        {address && <WalletCheck address={address} asset="receive" amount="" />}
      </div>

      <div className="card" style={{ display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0 }}>Withdraw / Send</h2>
        <div className="options" role="group" aria-label="Send asset">
          {assetChoices.map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={selectedAsset === code}
              disabled={busy}
              onClick={() => setSelectedAsset(code)}
            >
              {code}
            </button>
          ))}
        </div>
        <label>
          Destination Stellar address
          <input
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="G…"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div className="pair">
          <label>
            Amount ({selectedAsset})
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </label>
          <label>
            Memo (optional)
            <input
              maxLength={28}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="Exchange memo / note"
            />
          </label>
        </div>
        <button
          type="button"
          className="primary"
          disabled={busy || !storageReady || !!pending || !data?.activated}
          onClick={() => void withdraw()}
        >
          {pending
            ? 'Checking payment…'
            : busy
              ? 'Sending…'
              : 'Send ' + selectedAsset}{' '}
          <ArrowUpRight />
        </button>
        {pending && (
          <div role="status" className="box">
            Your payment is being verified. Please don’t send it again.{' '}
            <a
              href={explorerTxBase + pending.hash}
              target="_blank"
              rel="noreferrer"
            >
              Check on Stellar Explorer
            </a>
          </div>
        )}
        {notice && <div role="alert">{notice}</div>}
        {successHash && (
          <div className="box" role="status">
            <b>Sent!</b>{' '}
            <a
              className="text violet"
              href={explorerTxBase + successHash}
              target="_blank"
              rel="noreferrer"
            >
              View on Stellar Explorer <ExternalLink />
            </a>
          </div>
        )}
      </div>

      {!compact && data && data.recent.length > 0 && (
        <div className="card" style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ margin: 0 }}>Recent wallet activity</h2>
          {data.recent.map((tx) => (
            <div key={tx.id} className="linkRow">
              <div>
                <b>
                  {tx.direction === 'in' ? '+' : '-'}
                  {tx.amount} {tx.asset}
                </b>
                <small>
                  {tx.direction === 'in' ? 'From ' : 'To '}
                  {tx.counterparty ? short(tx.counterparty) : 'Stellar'} ·{' '}
                  {new Date(tx.createdAt).toLocaleString()}
                </small>
              </div>
              <a
                className="sub"
                href={explorerTxBase + tx.hash}
                target="_blank"
                rel="noreferrer"
              >
                Explorer <ExternalLink />
              </a>
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <h2 style={{ margin: 0 }}>Export to external wallet</h2>
        <small>
          Import your secret key into Varial, Lobstr, or any Stellar wallet.
          Never share this key. It hides after 30 seconds. A copy can remain on
          your clipboard.
        </small>
        {!secret ? (
          <button
            type="button"
            className="sub"
            onClick={() => void revealSecret()}
          >
            <KeyRound /> Export secret key (requires passkey)
          </button>
        ) : (
          <>
            <code style={{ wordBreak: 'break-all' }}>{secret}</code>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="sub"
                onClick={async () => {
                  await navigator.clipboard.writeText(secret)
                  setCopiedSecret(true)
                  setTimeout(() => setCopiedSecret(false), 2000)
                }}
              >
                {copiedSecret ? <Check /> : <Copy />}{' '}
                {copiedSecret ? 'Copied' : 'Copy secret key'}
              </button>
              <button type="button" className="text" onClick={hideSecret}>
                Hide
              </button>
            </div>
          </>
        )}
      </div>

      {error && <div role="alert">{error}</div>}
    </div>
  )
}
