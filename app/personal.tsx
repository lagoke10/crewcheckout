import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, QrCode, Wallet } from 'lucide-react'
import { WalletAction } from './wallet-check'
import { call, CheckoutError, decimal, money, short, units } from './core'
import { authorized } from './identity'
import { Dialog } from './ui'
import './personal.css'

type WalletProps = { addr: string; openWallet: () => void }
type Link = { id: string; leader: string }
const leaderUrl = (order: Link) => '#lead/' + order.id + '/' + order.leader

// Use a local image or the phone's image capture picker instead of granting
// this site a live camera stream. Never follow URLs embedded in a QR code.
type QRReader = new (options: { formats: string[] }) => {
  detect: (image: ImageBitmap) => Promise<Array<{ rawValue: string }>>
}

function Recipient({
  address,
  change,
  disabled,
}: {
  address: string
  change: (value: string) => void
  disabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, warn] = useState('')
  const [reading, read] = useState(false)
  const Reader = (
    globalThis as typeof globalThis & { BarcodeDetector?: QRReader }
  ).BarcodeDetector
  async function scan(file: File) {
    if (!Reader) return
    read(true)
    warn('')
    change('')
    try {
      if (file.size > 10_000_000) throw Error()
      const image = await createImageBitmap(file)
      try {
        const codes = await new Reader({ formats: ['qr_code'] }).detect(image)
        if (
          codes.length !== 1 ||
          !/^G[A-Z2-7]{55}$/.test(codes[0].rawValue.trim())
        )
          throw Error()
        change(codes[0].rawValue.trim())
      } finally {
        image.close()
      }
    } catch {
      warn(
        'Use an image of a single Stellar address QR or paste the public address instead.',
      )
    } finally {
      read(false)
    }
  }
  return (
    <div>
      <div className="spread">
        <label htmlFor="split-address">Receiving wallet</label>
        {Reader && typeof createImageBitmap === 'function' && (
          <>
            <input
              hidden
              type="file"
              accept="image/*"
              ref={input}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void scan(file)
              }}
            />
            <button
              className="text"
              type="button"
              disabled={reading || disabled}
              onClick={() => input.current?.click()}
            >
              <QrCode />
              {reading ? 'Reading…' : 'Scan QR image'}
            </button>
          </>
        )}
      </div>
      <input
        id="split-address"
        required
        placeholder="Paste a public G address"
        value={address}
        disabled={disabled || reading}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => {
          warn('')
          change(e.target.value.trim())
        }}
      />
      {error && <small role="alert">{error}</small>}
      {address && /^G[A-Z2-7]{55}$/.test(address) && <code>{address}</code>}
      <small>
        Confirm the address directly with the recipient. Use a wallet that
        accepts test USDC without a memo.
      </small>
    </div>
  )
}

export function PersonalSplit({ addr, openWallet }: WalletProps) {
  const [collect, select] = useState(false)
  const [address, change] = useState('')
  const [recipient, label] = useState('')
  const [title, describe] = useState('')
  const [total, amount] = useState('')
  const [minutes, expire] = useState(30)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const attempt = useRef<{ key: string; requestId: string } | null>(null)
  const active = useRef(addr)
  useEffect(() => {
    active.current = addr
    return () => {
      active.current = ''
    }
  }, [addr])

  const missingWallet = error.startsWith('Account not found.')
  const needsSetup =
    error.includes('authorized testnet USDC trustline') || missingWallet
  async function create(e: FormEvent) {
    e.preventDefault()
    if (busy || !addr) return
    warn('')
    const merchant = collect ? addr : address
    if (!title.trim()) return warn('Add a short description for your friends.')
    if (units(total) < (collect ? 1n : 2n))
      return warn(
        'Enter at least ' +
          (collect ? '0.0000001' : '0.0000002') +
          ' USDC with up to seven decimal places.',
      )
    if (!collect && merchant === addr)
      return warn(
        'Choose Collect contributions to receive funds in your own wallet.',
      )
    wait(true)
    try {
      const { StrKey } = await import('@stellar/stellar-sdk/base')
      if (!StrKey.isValidEd25519PublicKey(merchant))
        throw Error('Enter a valid Stellar public address starting with G.')
      const details = {
        creator: addr,
        merchant,
        seller: collect ? 'Organizer' : recipient.trim() || 'Personal payment',
        title: title.trim(),
        total: decimal(units(total)),
        minutes,
      }
      // Preserve the same reference on retry if the server response was lost.
      const key = JSON.stringify(details)
      if (attempt.current?.key !== key) {
        const requestId = Array.from(
          crypto.getRandomValues(new Uint8Array(16)),
          (n) => n.toString(16).padStart(2, '0'),
        ).join('')
        attempt.current = { key, requestId }
      }
      const { requestId } = attempt.current
      if (active.current !== addr) return
      const order = await authorized(
        'personal',
        {
          ...details,
          requestId,
          reference: 'SP-' + requestId.slice(0, 12).toUpperCase(),
        },
        addr,
      )
      if (active.current === addr) location.hash = leaderUrl(order)
    } catch (e) {
      warn((e as Error).message)
    } finally {
      wait(false)
    }
  }

  return (
    <section className="orders personalSplit">
      <div className="intro">
        <div className="eyebrow">Personal · Stellar Testnet</div>
        <h1>Split a payment</h1>
        <p>
          Choose who receives the money. Next, set each share and send private
          invites.{' '}
          <a className="violet" href="#splits">
            My splits →
          </a>
        </p>
      </div>
      <form
        className="card invoiceForm"
        onSubmit={create}
        onChange={() => warn('')}
      >
        <div
          className="options"
          role="group"
          aria-label="Where should the money go?"
        >
          {['Pay someone together', 'Collect contributions'].map((name, i) => (
            <button
              type="button"
              key={name}
              disabled={busy}
              aria-pressed={collect === !!i}
              onClick={() => {
                select(!!i)
                warn('')
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <label>
          What’s it for?
          <input
            required
            maxLength={100}
            disabled={busy}
            placeholder={collect ? 'Birthday gift' : 'Dinner with friends'}
            value={title}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        <div className="pair">
          <label>
            {collect ? 'Amount to collect (USDC)' : 'Total (USDC)'}
            <input
              required
              inputMode="decimal"
              placeholder="0.00"
              maxLength={20}
              disabled={busy}
              value={total}
              onChange={(e) => amount(e.target.value.trim())}
            />
          </label>
          <label>
            Link expires in
            <select
              value={minutes}
              disabled={busy}
              onChange={(e) => expire(Number(e.target.value))}
            >
              {[15, 30, 60, 120, 1440].map((n) => (
                <option key={n} value={n}>
                  {n < 60
                    ? n + ' minutes'
                    : n === 60
                      ? '1 hour'
                      : n / 60 + ' hours'}
                </option>
              ))}
            </select>
          </label>
        </div>
        {collect ? (
          <div className="box">
            <b>
              {addr
                ? 'Receive in ' + short(addr)
                : 'Receive in your connected wallet'}
            </b>
            <small>
              Enter only what friends owe. Leave out your own contribution. Your
              wallet must accept test USDC.
            </small>
          </div>
        ) : (
          <>
            <Recipient address={address} change={change} disabled={busy} />
            <label>
              Recipient name (optional)
              <input
                maxLength={80}
                disabled={busy}
                placeholder="For example, Lagos Café"
                value={recipient}
                onChange={(e) => label(e.target.value)}
              />
              <small>Friends will see this name as an unverified label.</small>
            </label>
          </>
        )}
        <div className="issueFooter">
          <p>Personal payments are final. CrewCheckout cannot refund them.</p>
          {error && <p role="alert">{error}</p>}
          {needsSetup &&
            addr &&
            (collect ? (
              <WalletAction
                key={addr}
                address={addr}
                fund={missingWallet}
                refresh={() => warn('')}
              />
            ) : (
              <small>
                Ask the recipient to activate their wallet and enable test USDC,
                then try again.
              </small>
            ))}
          {addr ? (
            <button className="primary" disabled={busy}>
              {busy ? 'Check your wallet…' : 'Continue to split'}
              <ArrowRight />
            </button>
          ) : (
            <button className="primary" type="button" onClick={openWallet}>
              <Wallet />
              Connect wallet
            </button>
          )}
          <small>
            {addr
              ? 'Approve a free message with ' +
                short(addr) +
                ' to set up your split. No funds move.'
              : 'Use a passkey or Varial on Testnet. No real funds.'}
          </small>
        </div>
      </form>
    </section>
  )
}

type PersonalOrder = Link & {
  attempt: number
  kind: string
  title: string
  merchant: string
  total: string
  status: string
  uncertain?: boolean
  joined: number
  count: number
  reference: string
}
function progress(order: PersonalOrder) {
  if (order.uncertain || order.status === 'pending') return 'Checking payment'
  if (order.status === 'allocating') return 'Set shares'
  if (order.status === 'open')
    return order.joined === order.count
      ? 'Ready to sign'
      : order.joined + ' of ' + order.count + ' joined'
  if (order.status === 'settled') return 'Paid'
  return order.status.charAt(0).toUpperCase() + order.status.slice(1)
}
export function PersonalHistory({ addr, openWallet }: WalletProps) {
  const [orders, list] = useState<PersonalOrder[]>()
  const [more, next] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [stopping, stop] = useState<PersonalOrder>()
  const active = useRef(0)
  useEffect(() => {
    active.current += 1
    list(undefined)
    next(false)
    warn('')
    stop(undefined)
    wait(false)
  }, [addr])
  async function cancel(order: PersonalOrder) {
    if (!addr || busy) return
    const generation = active.current
    wait(true)
    warn('')
    try {
      const { id, leader, reference, attempt } = order
      const result = await authorized(
        'cancel',
        { id, token: leader, reference, attempt },
        addr,
      )
      if (generation !== active.current) return
      list((old) =>
        old?.map((item) =>
          item.id === id
            ? { ...item, status: result.status, uncertain: result.uncertain }
            : item,
        ),
      )
    } catch (e) {
      if (generation !== active.current) return
      warn((e as Error).message)
    } finally {
      if (generation === active.current) {
        stop(undefined)
        wait(false)
      }
    }
  }
  async function load(offset = 0) {
    if (busy || !addr) return
    const generation = active.current
    wait(true)
    warn('')
    try {
      const payload = { creator: addr, offset }
      const result = offset
        ? await call('personalHistory', payload).catch((reason) => {
            if (
              reason instanceof CheckoutError &&
              [401, 403].includes(reason.status)
            )
              return authorized('personalHistory', payload, addr)
            throw reason
          })
        : await authorized('personalHistory', payload, addr)
      if (generation !== active.current) return
      list((old) =>
        offset
          ? [
              ...new Map(
                [...(old || []), ...(result.orders as PersonalOrder[])].map(
                  (row) => [row.id, row],
                ),
              ).values(),
            ]
          : result.orders,
      )
      next(result.hasMore)
    } catch (e) {
      if (generation !== active.current) return
      warn((e as Error).message)
    } finally {
      if (generation === active.current) wait(false)
    }
  }
  return (
    <section className="orders personalSplit">
      <div className="intro">
        <div className="eyebrow">Personal · Stellar Testnet</div>
        <h1>My splits</h1>
        <p>
          Resume a split you created or view a receipt. Find payments you joined
          in{' '}
          <a className="violet" href="#activity">
            My activity
          </a>
          .
        </p>
      </div>
      <div className="card invoiceForm">
        {!addr ? (
          <button className="primary" onClick={openWallet}>
            Connect wallet
          </button>
        ) : !orders ? (
          <>
            <p>
              Sign a free message with {short(addr)} to open your private links.
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void load()}
            >
              {busy ? 'Verifying…' : 'Verify and view splits'}
            </button>
          </>
        ) : (
          <>
            {!orders.length && <p>You haven’t created a split yet.</p>}
            <div className="historyList">
              {orders.map((order) => (
                <article className="linkRow" key={order.id}>
                  <div>
                    <b>
                      {order.title} · {money(order.total)} USDC
                    </b>
                    <small>
                      {order.kind === 'collection'
                        ? 'Collection'
                        : 'To ' + short(order.merchant)}{' '}
                      · {order.reference}
                    </small>
                    <small>{progress(order)}</small>
                  </div>
                  {['allocating', 'open', 'signing'].includes(order.status) && (
                    <button
                      className="text"
                      disabled={busy}
                      onClick={() => stop(order)}
                    >
                      Cancel split
                    </button>
                  )}
                  <a className="sub" href={leaderUrl(order)}>
                    {order.status === 'settled' ? 'Receipt' : 'Open'}
                    <ArrowRight />
                  </a>
                </article>
              ))}
            </div>
            {stopping && (
              <Dialog
                title="Cancel split?"
                close={() => !busy && stop(undefined)}
              >
                <p>
                  {stopping.title} · {money(stopping.total)} USDC ·{' '}
                  {stopping.reference}
                </p>
                <p>
                  Approve with the organizer wallet to stop new payments.
                  Existing signatures cannot be revoked. Wait for a verified
                  outcome before paying again.
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void cancel(stopping)}
                >
                  {busy ? 'Check your wallet…' : 'Stop collecting'}
                </button>
              </Dialog>
            )}
            {more && (
              <button
                className="sub"
                disabled={busy}
                onClick={() => void load(orders.length)}
              >
                {busy ? 'Loading…' : 'Load older splits'}
              </button>
            )}
            <a href="#split" className="primary">
              New split
              <ArrowRight />
            </a>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  )
}
