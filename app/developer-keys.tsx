import { useEffect, useRef, useState } from 'react'
import { authorized } from './identity'
import { short } from './core'
import { CopyButton } from './ui'
export function DeveloperKeys({
  addr,
  openWallet,
}: {
  addr: string
  openWallet: () => void
}) {
  const [busy, wait] = useState(false),
    [notice, report] = useState(''),
    [key, set] = useState(''),
    [confirm, ask] = useState('')
  const active = useRef(0)
  useEffect(() => {
    active.current += 1
    wait(false)
    report('')
    set('')
    ask('')
  }, [addr])
  async function apply() {
    if (!addr || busy) return
    const generation = active.current
    wait(true)
    report('')
    set('')
    try {
      const { key, expires } = await authorized(
        confirm,
        { merchant: addr },
        addr,
      )
      if (generation !== active.current) return
      set(key || '')
      report(
        key
          ? 'Copy this key now. It expires ' +
              new Date(expires * 1000).toLocaleString() +
              '.'
          : 'Access revoked. Existing checkout links still work.',
      )
    } catch (e) {
      if (generation !== active.current) return
      report(e instanceof Error ? e.message : 'Wallet verification failed.')
    } finally {
      if (generation === active.current) {
        wait(false)
        ask('')
      }
    }
  }
  return (
    <section className="orders personalSplit">
      <div className="intro sellerIntro">
        <div className="eyebrow">Developers · Testnet</div>
        <h1>Server API key</h1>
        <p>
          Allow your store to create checkouts and check their payment status.
          Your wallet still controls refunds and transfers.
        </p>
      </div>
      <div className="card invoiceForm">
        {!addr ? (
          <button className="primary" onClick={openWallet}>
            Connect wallet
          </button>
        ) : (
          <>
            <strong>Receiving wallet · {short(addr)}</strong>
            <p>
              Keep the key in a server environment variable. Never place it in
              browser code, screenshots or a public repository.
            </p>
            {notice && <p role="status">{notice}</p>}
            {key && (
              <>
                <input
                  aria-label="Testnet API key"
                  readOnly
                  type="password"
                  value={key}
                  onFocus={(e) => e.target.select()}
                />
                <CopyButton value={key} label="Copy API key" />
                <button
                  className="text"
                  onClick={() => {
                    set('')
                    report('Key hidden. Generate a replacement if you lose it.')
                  }}
                >
                  Hide key
                </button>
              </>
            )}
            {confirm ? (
              <>
                <strong>
                  {confirm === 'sdkRotate'
                    ? 'Replace any existing key for this wallet?'
                    : 'Revoke this wallet’s key?'}
                </strong>
                <p>
                  Stores using the old key will lose access immediately. Your
                  wallet will ask you to sign a message. No funds move.
                </p>
                <button className="primary" disabled={busy} onClick={apply}>
                  {busy ? 'Check your wallet…' : 'Verify with wallet'}
                </button>
                <button
                  className="text"
                  disabled={busy}
                  onClick={() => ask('')}
                >
                  Cancel
                </button>
              </>
            ) : (
              !key && (
                <>
                  <button className="primary" onClick={() => ask('sdkRotate')}>
                    Generate 7-day key
                  </button>
                  <button className="text" onClick={() => ask('sdkRevoke')}>
                    Revoke current key
                  </button>
                </>
              )
            )}
          </>
        )}
        <a href="/developers">Developer guide →</a>
      </div>
    </section>
  )
}
