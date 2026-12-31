'use client'
import { useEffect, useState, useRef } from 'react'
import {
  LayoutDashboard,
  ShoppingBag,
  FilePlus2,
  Ticket,
  Code2,
  ReceiptText,
  Wallet,
  ArrowRight,
  RefreshCw,
  CircleHelp,
  Plus,
  Search,
  Link2,
  Copy,
  Archive,
  ArchiveRestore,
} from 'lucide-react'
import { Logo, Dialog, Records, CopyButton } from './ui'
import {
  wallet,
  call,
  short,
  money,
  divide,
  decimal,
  units,
  configureNetwork,
  connectPasskeyWallet,
  lockPasskeyWallet,
  type ClientNetwork,
  type View,
} from './core'
import { getStoredPasskey, isPasskeyActive } from './passkey-wallet'
import { PasskeyWalletPanel } from './passkey-panel'
import { LeaderShare } from './invites'
import { authorized } from './identity'
import { WalletCheck } from './wallet-check'
import { DeveloperKeys } from './developer-keys'
import { Tickets } from './tickets'
import { CheckIn } from './checkin'
import { PersonalSplit, PersonalHistory } from './personal'
import { SandboxHome } from './sandbox-home'
import Landing from './landing'
import Room from './room'
import Seller, { type Fields } from './seller'
import { Guide, Setup } from './guide'
import './workspace.css'
import './paper.css'
import './overview.css'

export type Connect = () => Promise<string | undefined>
export function openOrder(data: { id: string; admin: string }) {
  location.hash = '#order/' + data.id + '/' + data.admin
}
type Order = Pick<
  View,
  | 'id'
  | 'reference'
  | 'title'
  | 'total'
  | 'status'
  | 'uncertain'
  | 'eventId'
  | 'delivered'
  | 'expires'
  | 'attempt'
> & {
  refunded?: string
  refundStatus?: string
  archived?: boolean
  paid: string
  count: number
  joined: number
  signed: number
  maxTime?: number
  serverTime: number
}
function status(o: Order) {
  if (o.uncertain) return 'Checking payment'
  if (o.refundStatus === 'pending') return 'Checking refund'
  if (o.refundStatus === 'ready') return 'Review refund'
  if (units(o.refunded || '0') > 0n)
    return units(o.refunded!) === units(o.total)
      ? 'Refunded'
      : 'Partially refunded'
  if (o.eventId && o.status === 'settled')
    return o.delivered ? 'Checked in' : 'Ready for check-in'
  if (o.delivered) return 'Delivered'
  if (o.status === 'settled') return 'Ready to deliver'
  if (['allocating', 'open'].includes(o.status) && o.expires <= o.serverTime)
    return 'Expired'
  return (
    (
      {
        allocating: 'Awaiting split',
        open:
          o.count && o.joined === o.count
            ? 'Leader can start signing'
            : o.joined + ' of ' + o.count + ' joined',
        pending: 'Checking payment',
        signing: o.signed + ' of ' + o.count + ' signed',
        expired: 'Expired',
        cancelled: 'Stopped',
        unpaid: 'Closed · unpaid',
        failed: 'Failed',
      } as Record<string, string>
    )[o.status] || o.status
  )
}
function Welcome({
  addr,
  connect,
  onPasskey,
  isMainnet = false,
}: {
  addr: string
  connect: Connect
  onPasskey: (mode: 'create' | 'unlock') => Promise<void>
  isMainnet?: boolean
}) {
  const [issue, report] = useState('Checking')
  const [method, setMethod] = useState<'passkey' | 'varial'>('passkey')
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [passkeyErr, setPasskeyErr] = useState('')
  const [savedPasskey, setSavedPasskey] =
    useState<ReturnType<typeof getStoredPasskey>>(null)
  useEffect(() => {
    setSavedPasskey(getStoredPasskey())
  }, [addr])
  const retainedAddress = addr || savedPasskey?.publicKey || ''

  async function runPasskey(mode: 'create' | 'unlock') {
    setPasskeyBusy(true)
    setPasskeyErr('')
    try {
      await onPasskey(mode)
    } catch (e) {
      setPasskeyErr((e as Error).message)
    } finally {
      setPasskeyBusy(false)
    }
  }

  const ready = !!addr && !issue

  return (
    <section className="welcomeCard">
      <div className="welcomeHead">
        <span className="welcomeBadge">
          {isMainnet ? 'Stellar Mainnet' : 'Testnet Sandbox'}
        </span>
        <h1>{addr ? 'Wallet connected.' : 'Connect your wallet.'}</h1>
        <p>
          {addr
            ? ready
              ? 'Your receiving wallet is ready for USDC payments.'
              : isMainnet
                ? 'Fund this address with at least 2 XLM to activate it on Stellar Mainnet.'
                : 'Activate your Testnet wallet below to start creating payment links.'
            : 'Sign in with a Passkey (works on any device) or connect Varial.'}
        </p>
      </div>

      {!addr ? (
        <div className="welcomeBox">
          <div className="options" role="tablist" aria-label="Wallet method">
            <button
              type="button"
              role="tab"
              aria-selected={method === 'passkey'}
              aria-pressed={method === 'passkey'}
              onClick={() => setMethod('passkey')}
            >
              Passkey wallet
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'varial'}
              aria-pressed={method === 'varial'}
              onClick={() => setMethod('varial')}
            >
              Varial extension
            </button>
          </div>

          {method === 'passkey' ? (
            <div className="welcomeMethod">
              {savedPasskey ? (
                <>
                  <div className="retainedAddr">
                    <small>Saved Passkey wallet</small>
                    <code>{savedPasskey.publicKey}</code>
                  </div>
                  <button
                    type="button"
                    className="primary"
                    disabled={passkeyBusy}
                    onClick={() => void runPasskey('unlock')}
                  >
                    {passkeyBusy ? 'Unlocking…' : 'Unlock with Passkey'}
                  </button>
                  <button
                    type="button"
                    className="text violet"
                    disabled={passkeyBusy}
                    onClick={() => void runPasskey('create')}
                  >
                    Create a new Passkey instead
                  </button>
                </>
              ) : (
                <>
                  <p>
                    Creates a non-custodial Stellar wallet secured by your
                    device. Same passkey unlocks the same wallet across devices.
                  </p>
                  <button
                    type="button"
                    className="primary"
                    disabled={passkeyBusy}
                    onClick={() => void runPasskey('create')}
                  >
                    {passkeyBusy ? 'Creating…' : 'Create Passkey wallet'}
                  </button>
                  <button
                    type="button"
                    className="text violet"
                    disabled={passkeyBusy}
                    onClick={() => void runPasskey('unlock')}
                  >
                    Already have a Passkey? Sign in
                  </button>
                </>
              )}
              {passkeyErr && <div role="alert">{passkeyErr}</div>}
            </div>
          ) : (
            <div className="welcomeMethod">
              <WalletCheck
                key="varial-disconnected"
                connect={connect}
                asset="receive"
                address=""
                amount=""
                report={report}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="welcomeBox">
          <div className="retainedAddr">
            <div className="spread">
              <small>Receiving address</small>
              <CopyButton value={retainedAddress} label="Copy address" />
            </div>
            <code>{retainedAddress}</code>
          </div>
          <WalletCheck
            key={addr}
            connect={connect}
            asset="receive"
            address={addr}
            amount=""
            report={report}
          />
          <div className="welcomeFoot">
            <a className={ready ? 'primary' : 'sub'} href="#overview">
              {ready ? 'Continue to dashboard' : 'Open dashboard anyway'}{' '}
              <ArrowRight />
            </a>
            {ready && (
              <a className="text violet" href="#create">
                Create payment link <ArrowRight />
              </a>
            )}
          </div>
        </div>
      )}
      <div
        className="welcomeFoot"
        style={{ marginTop: 18, justifyContent: 'space-between' }}
      >
        <a className="text" href="/start">
          ← Back to environment chooser
        </a>
        {!isMainnet && (
          <a className="text violet" href="#demo/2">
            Try wallet-free demo →
          </a>
        )}
      </div>
    </section>
  )
}
type MerchantSummary = {
  confirmedCount: number
  confirmedUsdc: string
  refundedUsdc?: string
  netUsdc?: string
  awaitingConfirmation: number
  needsReview: number
  awaitingDelivery: number
  activeLinks: number
  expiringSoon: number
  completed: number
  updatedAt: number
}
function Overview({
  orders,
  summary,
  more,
  view,
  busy,
}: {
  orders: Order[]
  summary?: MerchantSummary
  more: boolean
  view: (o: Order) => void
  busy: boolean
}) {
  const paid = orders.filter((o) => o.status === 'settled' && !o.uncertain)
  const confirmedCount = summary ? summary.confirmedCount : paid.length
  // An aggregate can exceed the per-transaction Stellar amount limit.
  const gross =
    summary?.confirmedUsdc ??
    decimal(paid.reduce((sum, o) => sum + units(o.total), 0n))
  const [whole, fraction = ''] = gross.split('.')
  const groups = [
    {
      label: 'ready for delivery',
      hint: 'Open an order to record delivery after fulfilment.',
      items: paid.filter(
        (o) =>
          !o.delivered &&
          !o.archived &&
          !['ready', 'pending'].includes(o.refundStatus || '') &&
          units(o.refunded || '0') < units(o.total),
      ),
    },
    {
      label: 'awaiting confirmation',
      hint: 'Hold delivery until payment is confirmed.',
      items: orders.filter(
        (o) =>
          o.uncertain || o.status === 'pending' || o.refundStatus === 'pending',
      ),
    },
    {
      label: 'expiring within 10 minutes',
      hint: 'Check progress before the link expires.',
      items: orders
        .filter(
          (o) =>
            !o.uncertain &&
            !o.archived &&
            ['allocating', 'open'].includes(o.status) &&
            o.expires > o.serverTime &&
            o.expires - o.serverTime <= 600,
        )
        .sort((a, b) => a.expires - b.expires),
    },
  ].filter((group) => group.items.length)
  const recent = orders.filter((o) => !o.archived).slice(0, 5)
  if (!orders.length)
    return (
      <div className="card firstLink">
        <h2>Create your first payment link</h2>
        <p>
          Set a total and send one link to your buyer. They can pay alone or
          invite friends.
        </p>
        <a className="primary" href="#create">
          Create a payment link <ArrowRight />
        </a>
      </div>
    )
  return (
    <div className="merchantOverview">
      <div className="insights">
        <section>
          <h2>Payments received</h2>
          <strong>
            {whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.
            {fraction.padEnd(2, '0')} USDC
          </strong>
          <p>
            {confirmedCount} confirmed ·{' '}
            {summary
              ? 'All orders'
              : more
                ? 'Latest ' + orders.length + ' orders'
                : 'All orders'}{' '}
            including archived · before refunds
            {summary?.netUsdc && summary.refundedUsdc !== '0' && (
              <>
                <br />
                Refunded {summary.refundedUsdc} USDC · Net {summary.netUsdc}{' '}
                USDC
              </>
            )}
            {summary && summary.awaitingDelivery > 0
              ? ' · ' + summary.awaitingDelivery + ' awaiting delivery'
              : ''}
          </p>
        </section>
        <section>
          <h2>Needs attention</h2>
          {groups.map(({ label, hint, items }) => (
            <details key={label}>
              <summary>
                {items.length} {label}
              </summary>
              <p>{hint}</p>
              {items.map((o) => (
                <button key={o.id} disabled={busy} onClick={() => view(o)}>
                  <span>
                    {o.title}
                    <small>
                      {o.reference} · {money(o.total)} USDC
                    </small>
                  </span>
                  <ArrowRight aria-hidden="true" />
                </button>
              ))}
            </details>
          ))}
          {!groups.length && <p>No action needed for these orders.</p>}
          {more && <a href="#history">Check older orders →</a>}
        </section>
      </div>
      <div className="spread">
        <h2>Recent orders</h2>
        <a href="#history">View all →</a>
      </div>
      {!recent.length && (
        <p>All loaded orders are archived. Open My orders to view them.</p>
      )}
      {recent.map((o) => (
        <button
          key={o.id}
          disabled={busy}
          className="summaryOrder"
          onClick={() => view(o)}
        >
          <b>
            {o.title}
            <small>{o.reference}</small>
          </b>
          <span>{money(o.total)} USDC</span>
          <small
            className={
              o.uncertain || o.status === 'pending'
                ? 'checkingOrder'
                : o.status === 'settled'
                  ? 'paidOrder'
                  : ''
            }
          >
            {status(o)}
          </small>
          <ArrowRight aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
function History({
  overview,
  addr,
  openWallet,
  duplicate,
}: {
  addr: string
  openWallet: () => void
  overview: boolean
  duplicate: (d: Fields) => void
}) {
  const [listed, owner] = useState(''),
    [orders, set] = useState<Order[]>([]),
    [query, search] = useState(''),
    [filter, choose] = useState('All'),
    [busy, wait] = useState(false),
    [failure, err] = useState(''),
    [notice, say] = useState(''),
    [more, hasMore] = useState(false),
    [invite, show] = useState<{ url: string; title: string; total: string }>()
  const visible = !!addr && listed === addr
  const [offset, page] = useState(0)
  const [summary, setSummary] = useState<MerchantSummary>()
  const inFlight = useRef(false)
  const current = useRef(addr)
  current.current = addr
  const report = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (failure) report.current?.scrollIntoView({ block: 'nearest' })
  }, [failure])
  useEffect(() => {
    if (!addr || addr !== listed) {
      show(undefined)
      if (listed) {
        owner('')
        set([])
        search('')
        choose('All')
      }
    }
  }, [addr, listed])
  async function perform(work: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    wait(true)
    err('')
    say('')
    try {
      await work()
    } catch (e) {
      err((e as Error).message)
    } finally {
      wait(false)
      inFlight.current = false
    }
  }
  async function load(mode: 'verify' | 'session' | 'more' | 'refresh') {
    if (!addr) {
      openWallet()
      return
    }
    const merchant = addr
    const payload = { merchant, offset: mode === 'more' ? offset : 0 }
    const result =
      mode === 'verify'
        ? await authorized('history', payload, merchant)
        : await call('history', payload)
    if (current.current && current.current !== merchant) return
    owner(merchant)
    hasMore(!!result.hasMore)
    if (result.summary) setSummary(result.summary)
    page(payload.offset + result.orders.length)
    set(
      (prev) =>
        Array.from(
          new Map(
            [...(mode === 'more' ? prev : []), ...result.orders].map((o) => [
              o.id,
              o,
            ]),
          ).values(),
        ) as Order[],
    )
  }
  useEffect(() => {
    if (!addr || listed || busy) return
    let active = true
    call('history', { merchant: addr })
      .then((r) => {
        if (active) {
          owner(addr)
          set(r.orders)
          if (r.summary) setSummary(r.summary)
          page(r.orders.length)
          hasMore(!!r.hasMore)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [addr, listed])
  const term = query.trim().toLowerCase()
  const matches = orders.filter((o) => {
    const expiredByClock =
      ['allocating', 'open'].includes(o.status) && o.expires <= o.serverTime
    const group =
      o.uncertain || o.status === 'pending'
        ? 'Checking'
        : o.status === 'settled'
          ? 'Paid'
          : expiredByClock || o.status === 'expired'
            ? 'Expired'
            : ['allocating', 'open', 'signing'].includes(o.status)
              ? 'Active'
              : 'Closed'
    return (
      (filter === 'Archived'
        ? o.archived
        : !o.archived && (filter === 'All' || filter === group)) &&
      [o.title, o.reference].some((s) => s.toLowerCase().includes(term))
    )
  })
  async function act(o: Order, action: string) {
    const key = await call('recover', {
      merchant: addr,
      reference: o.reference,
    })
    if (key.id !== o.id || current.current !== addr)
      throw Error('Verify this wallet and reopen the order.')
    if (action === 'view') return openOrder(key)
    const token = key.admin,
      id = o.id
    const v = (await call('get', { id, token })) as View & { minutes: number }
    if (
      v.merchant !== addr ||
      current.current !== addr ||
      v.me !== -1 ||
      v.attempt !== o.attempt
    )
      throw Error('Order changed. Refresh your payment links.')
    if (v.uncertain || v.status === 'pending')
      throw Error(
        'Payment is being checked. Open the original order for updates.',
      )
    if (action === 'share') {
      if (!v.leader || !['allocating', 'open', 'signing'].includes(v.status))
        throw Error('This link is closed. Refresh your payment links.')
      show({
        title: v.title,
        total: v.total,
        url:
          location.origin + location.pathname + '#lead/' + id + '/' + v.leader,
      })
    } else if (action === 'copy') {
      // Older history snapshots may lack eventId. Never prefill a generic sale.
      if (v.eventId || o.eventId) {
        location.hash = '#event/' + (v.eventId || o.eventId)
        return
      }
      const {
        title,
        seller,
        total,
        minutes,
        eventDate,
        quantity,
        delivery,
        policy,
        support,
      } = v
      duplicate({
        title,
        seller,
        total,
        reference: '',
        minutes,
        eventDate,
        quantity,
        delivery,
        policy,
        support,
      })
    } else {
      await authorized(
        action,
        { id, token, reference: o.reference, attempt: o.attempt },
        addr,
      )
      set((prev) =>
        prev.map((row) =>
          row.id === id ? { ...row, archived: action === 'archive' } : row,
        ),
      )
      say(
        o.reference +
          (action === 'archive' ? ' moved to Archived.' : ' restored to All.'),
      )
    }
  }
  return (
    <section className="orders">
      <div className="intro spread">
        <div>
          <div className="eyebrow">Seller workspace</div>
          <h1>{overview ? 'Overview' : 'Payment links'}</h1>
        </div>
        <a href="#create" className="dark">
          <Plus /> New order
        </a>
      </div>
      {visible && overview && (
        <Overview
          orders={orders}
          summary={summary}
          more={more}
          busy={busy}
          view={(o) => perform(() => act(o, 'view'))}
        />
      )}
      <div
        className={
          visible && overview ? 'overviewFeedback' : 'card historyCard'
        }
      >
        {!visible ? (
          <>
            <h2>Find your payment links</h2>
            <p>
              Verify your receiving wallet to manage orders and download
              receipts. Signing this message moves no funds.
            </p>
            <button
              disabled={busy}
              className="primary"
              onClick={() => perform(() => load('verify'))}
            >
              {busy ? 'Verifying…' : 'Verify & view orders'}
            </button>
          </>
        ) : (
          <>
            {overview ? (
              <button
                className="text"
                disabled={busy}
                onClick={() => perform(() => load('refresh'))}
              >
                <RefreshCw /> Refresh overview
              </button>
            ) : (
              <>
                <div className="linkToolbar">
                  <label>
                    <Search />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                      placeholder="Search by title or reference"
                      aria-label="Search by title or reference"
                      maxLength={100}
                    />
                  </label>
                  <button
                    className="sub"
                    disabled={busy}
                    onClick={() => perform(() => load('refresh'))}
                  >
                    <RefreshCw />
                    Refresh
                  </button>
                </div>
                <div
                  className="linkFilter"
                  role="group"
                  aria-label="Order status"
                >
                  {[
                    'All',
                    'Active',
                    'Checking',
                    'Paid',
                    'Expired',
                    'Closed',
                    'Archived',
                  ].map((f) => (
                    <button
                      key={f}
                      aria-pressed={filter === f}
                      onClick={() => choose(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <small>
                  {more
                    ? 'Showing ' +
                      orders.length +
                      ' recent orders. Load more to search older links. '
                    : ''}
                  {filter === 'Archived'
                    ? 'Archived orders stay recoverable until the retention deadline.'
                    : 'All excludes archived orders.'}{' '}
                  Unused expired links lose their details after 7 days. Paid
                  receipts are kept.
                </small>
              </>
            )}
          </>
        )}
        <div ref={report} aria-live="polite">
          {failure && (
            <div role="alert">
              {failure}{' '}
              {visible && (
                <button
                  className="text violet"
                  onClick={() => perform(() => load('verify'))}
                >
                  Verify wallet again
                </button>
              )}
            </div>
          )}
          {notice && <p>{notice}</p>}
        </div>
        {visible && !overview && (
          <div aria-busy={busy}>
            {!matches.length && (
              <p>
                {!orders.length
                  ? 'Create your first order to get a private payment link.'
                  : 'No matching links in this view.'}
              </p>
            )}
            {matches.map((o) => {
              const pending = o.uncertain || o.status === 'pending',
                active =
                  !pending &&
                  ['open', 'allocating', 'signing'].includes(o.status),
                paid = o.status === 'settled',
                closed =
                  !active &&
                  !pending &&
                  !['ready', 'pending'].includes(o.refundStatus || '') &&
                  (!paid ||
                    o.delivered ||
                    units(o.refunded || '0') === units(o.total))
              const run = (action: string) => perform(() => act(o, action))
              return (
                <article className="linkRow" key={o.id}>
                  <div className="linkHeading">
                    <div>
                      <b>{o.title}</b>
                      <small>
                        {o.reference} · Attempt {o.attempt}
                      </small>
                    </div>
                    <div>
                      <b>{money(o.total)} USDC</b>
                      <small className={paid ? 'linkPaid' : 'linkState'}>
                        {status(o)}
                      </small>
                    </div>
                  </div>
                  {active && (
                    <small>
                      {o.status === 'signing' ? 'Sign' : 'Join'} by{' '}
                      {new Date(
                        (o.maxTime || o.expires) * 1000,
                      ).toLocaleString()}
                    </small>
                  )}
                  <div className="linkButtons">
                    <button
                      className="text violet"
                      disabled={busy}
                      onClick={() => run('view')}
                    >
                      {paid
                        ? units(o.refunded || '0') === units(o.total)
                          ? 'View receipt'
                          : 'Receipt & refunds'
                        : pending
                          ? 'Check payment'
                          : active
                            ? 'Manage order'
                            : o.archived || o.eventId
                              ? 'View order'
                              : 'Review & renew'}
                      <ArrowRight />
                    </button>
                    {active && (
                      <button
                        disabled={busy}
                        className="text"
                        onClick={() => run('share')}
                      >
                        <Link2 />
                        Share link
                      </button>
                    )}
                    {o.eventId ? (
                      <a className="text violet" href={'#event/' + o.eventId}>
                        <Ticket />
                        View event
                      </a>
                    ) : (
                      !pending && (
                        <button
                          disabled={busy}
                          className="text"
                          onClick={() => run('copy')}
                        >
                          <Copy />
                          Duplicate
                        </button>
                      )
                    )}
                    {closed && (
                      <button
                        disabled={busy}
                        className="text"
                        onClick={() =>
                          run(o.archived ? 'unarchive' : 'archive')
                        }
                      >
                        {o.archived ? (
                          <>
                            <ArchiveRestore />
                            Restore
                          </>
                        ) : (
                          <>
                            <Archive />
                            Archive
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
            {more && (
              <button
                className="sub"
                disabled={busy}
                onClick={() => perform(() => load('more'))}
              >
                Load older orders
              </button>
            )}
            {term && (
              <button
                className="text violet"
                disabled={busy}
                onClick={() =>
                  perform(async () => {
                    const key = await call('recover', {
                      merchant: addr,
                      reference: query.trim(),
                    })
                    if (current.current === addr) openOrder(key)
                  })
                }
              >
                Open exact reference across all orders
              </button>
            )}
          </div>
        )}
      </div>
      {visible && invite && (
        <LeaderShare {...invite} close={() => show(undefined)} />
      )}
    </section>
  )
}
type PayerActivity = {
  kind?: string
  creator?: string
  merchant?: string
  id: string
  reference: string
  title: string
  seller: string
  total: string
  status: string
  delivered?: boolean
  attempt?: number
  expires: number
  maxTime?: number
  confirmedAt?: number
  ledger?: number
  hash?: string
  fee?: string
  serverTime: number
  uncertain?: boolean
  myIndex: number
  myName: string
  myAmount: string
  myRefunded?: string
  refundStatus?: string
  myAsset?: string
  myCap?: string
  myLegs?: import('./core').Leg[]
  mySpent?: string
  mySigned: boolean
  count: number
  joined: number
  signed: number
  invite: string
}
function activityStatus(a: PayerActivity) {
  if (a.uncertain || a.status === 'pending') return 'Checking payment'
  if (
    a.status === 'settled' &&
    (a.kind === 'personal' || a.kind === 'collection')
  )
    return 'Paid · Final'
  if (a.refundStatus === 'pending') return 'Checking refund'
  if (units(a.myRefunded || '0') > 0n)
    return (
      'Refunded · ' +
      money(a.myRefunded!) +
      ' USDC of ' +
      money(a.myAmount) +
      ' USDC'
    )
  if (a.status === 'settled')
    return a.delivered ? 'Paid · Delivered' : 'Paid · Awaiting delivery'
  if (a.status === 'signing')
    return a.mySigned
      ? 'Signed · Waiting on group (' + a.signed + '/' + a.count + ')'
      : 'Action needed · Sign now'
  if (a.status === 'open') {
    if (a.expires <= a.serverTime) return 'Expired'
    return a.joined === a.count
      ? 'Ready · Waiting for leader to start signing'
      : 'Joined · Waiting on group (' + a.joined + '/' + a.count + ')'
  }
  if (a.status === 'expired') return 'Expired'
  if (a.status === 'cancelled') return 'Cancelled'
  if (a.status === 'failed') return 'Failed · No funds transferred'
  if (a.status === 'unpaid') return 'Closed · Unpaid'
  return a.status
}
function BuyerActivity({
  addr,
  openWallet,
  personal,
}: {
  addr: string
  openWallet: () => void
  personal: boolean
}) {
  const [listed, setOwner] = useState('')
  const [cursor, setCursor] = useState<string | null>(null)
  const [items, setItems] = useState<PayerActivity[]>([])
  const [filter, setFilter] = useState('All')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const visible = !!addr && listed === addr
  const inFlight = useRef(false)
  const current = useRef(addr)
  current.current = addr

  useEffect(() => {
    if (!addr || addr !== listed) {
      if (listed) {
        setOwner('')
        setItems([])
        setCursor(null)
      }
    }
  }, [addr, listed])

  async function load(mode: 'verify' | 'session' | 'more') {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setFailure('')
    try {
      if (!addr) {
        openWallet()
        return
      }
      const payer = addr
      const payload =
        mode === 'more' && cursor ? { payer, before: cursor } : { payer }
      const result =
        mode === 'verify'
          ? await authorized('activity', payload, payer)
          : await call('activity', payload)
      if (current.current && current.current !== payer) return
      setOwner(payer)
      setCursor(result.nextCursor ?? null)
      setItems((existing) => {
        const page: PayerActivity[] = result.items || []
        if (mode !== 'more') return page
        return Array.from(
          new Map(
            [...existing, ...page].map((item) => [item.id, item]),
          ).values(),
        )
      })
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  useEffect(() => {
    if (!addr || listed || busy) return
    let active = true
    call('activity', { payer: addr })
      .then((r) => {
        if (active) {
          setOwner(addr)
          setItems(r.items || [])
          setCursor(r.nextCursor ?? null)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [addr, listed, busy])

  function bucket(a: PayerActivity) {
    if (a.status === 'signing' && !a.mySigned) return 'Action needed'
    if (a.status === 'settled') return 'Paid'
    if (
      a.uncertain ||
      a.status === 'pending' ||
      a.status === 'signing' ||
      (a.status === 'open' && a.expires > a.serverTime)
    )
      return 'Active'
    return 'Closed'
  }

  const shown = items.filter((a) => filter === 'All' || bucket(a) === filter)

  return (
    <section className="orders">
      <div className="intro sellerIntro">
        <div className="eyebrow">Buyer activity</div>
        <h1>My payments &amp; receipts</h1>
        <p>
          See every group checkout you joined with this wallet, jump back in to
          sign, or open verified receipts.{' '}
          {personal && (
            <a href="#splits" className="violet">
              View splits I created →
            </a>
          )}
        </p>
      </div>
      <div className="card">
        {!visible ? (
          <div className="box">
            <b>Verify your wallet to view your activity</b>
            <p>
              Sign a free verification message with your wallet to list your
              personal checkouts and receipts. No funds move.
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void load('verify')}
            >
              <Wallet />
              {busy
                ? 'Verifying wallet…'
                : addr
                  ? 'Verify & view my activity'
                  : 'Connect & view my activity'}
            </button>
          </div>
        ) : (
          <>
            <div className="spread" style={{ marginBottom: 14 }}>
              <div
                className="options"
                role="group"
                aria-label="Filter activity"
              >
                {['All', 'Action needed', 'Active', 'Paid', 'Closed'].map(
                  (name) => (
                    <button
                      key={name}
                      aria-pressed={filter === name}
                      onClick={() => setFilter(name)}
                    >
                      {name}
                    </button>
                  ),
                )}
              </div>
              <button
                className="sub"
                disabled={busy}
                onClick={() => void load('session')}
              >
                <RefreshCw />
                Refresh
              </button>
            </div>
            {shown.length === 0 ? (
              <div className="box">
                <b>No matching payments yet</b>
                <p>
                  {items.length === 0
                    ? 'When you join a checkout with this wallet, your pending sign-offs and receipts will appear here.'
                    : 'No payments match this filter.'}
                </p>
              </div>
            ) : (
              <div className="historyList">
                {shown.map((a) => {
                  const needsSign = a.status === 'signing' && !a.mySigned
                  const paid = a.status === 'settled'
                  const label = activityStatus(a)
                  return (
                    <article key={a.id} className="linkRow">
                      <div>
                        <b>{a.title}</b>
                        <small>
                          {a.kind === 'personal' || a.kind === 'collection'
                            ? (a.kind === 'collection'
                                ? 'Collection'
                                : 'Personal split') +
                              ' · ' +
                              (a.merchant
                                ? short(a.merchant)
                                : 'Unverified recipient')
                            : a.seller}{' '}
                          · {a.reference} · Your share: {money(a.myAmount)} USDC
                          {a.myLegs
                            ? ' (' +
                              a.myLegs
                                .map(
                                  (l) =>
                                    (l.spent ?? l.cap ?? l.amount) +
                                    ' ' +
                                    l.asset,
                                )
                                .join(' + ') +
                              ')'
                            : a.myAsset && a.myAsset !== 'USDC'
                              ? a.mySpent
                                ? ' (paid ' + a.mySpent + ' ' + a.myAsset + ')'
                                : ' (paying in ' +
                                  a.myAsset +
                                  ' · max ' +
                                  a.myCap +
                                  ' ' +
                                  a.myAsset +
                                  ')'
                              : ' (USDC)'}
                        </small>
                        <small className={paid ? 'linkPaid' : undefined}>
                          {label}
                        </small>
                      </div>
                      <div className="actions">
                        <a
                          className={needsSign ? 'primary' : 'sub'}
                          href={'#pay/' + a.id + '/' + a.invite}
                        >
                          {needsSign
                            ? 'Sign now'
                            : paid
                              ? 'View receipt'
                              : 'Open checkout'}
                          <ArrowRight />
                        </a>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
            {cursor && (
              <button
                className="sub"
                disabled={busy}
                onClick={() => void load('more')}
              >
                {busy ? 'Loading…' : 'Load older payments'}
              </button>
            )}
          </>
        )}
        {failure && (
          <div role="alert" style={{ marginTop: 12 }}>
            {failure}
          </div>
        )}
      </div>
    </section>
  )
}
function example(count: number): View {
  return {
    id: 'demo',
    quantity: String(count),
    eventDate: '2027-03-20',
    delivery:
      'E-tickets by email within 24 hours of confirmation. No seats held before payment.',
    support: 'tickets@example.com',
    policy: 'Contact the seller for manual refunds if the event is cancelled.',
    seller: 'Courtyard Live',
    title: 'Courtyard Sessions',
    total: '10',
    reference: 'CS-1042',
    merchant: 'Courtyard Live · Demo wallet',
    attempt: 1,
    me: -1,
    status: 'allocating',
    expires: Math.floor(Date.now() / 1000) + 1800,
    shares: (count === 2 ? ['4', '6'] : divide('10', count)).map(
      (amount, i) => ({
        amount,
        name: ['Ada', 'Tobi', 'Amara', 'Jay', 'Zainab'][i],
      }),
    ),
  }
}
function exampleTicket(): View {
  return {
    id: 'demo',
    eventId: 'demo-vip',
    venue: 'Lagos City Hall',
    eventDate: '2027-03-20',
    eventTime: '19:00',
    timeZone: 'Africa/Lagos',
    delivery: 'One VIP admission. Show your order reference and private code.',
    support: 'tickets@example.com',
    policy: 'Full manual refund if the organizer cancels.',
    seller: 'Courtyard Live',
    title: 'VIP Entry · Courtyard Night',
    total: '10',
    reference: 'tk-demo-vip-01',
    merchant: 'Courtyard Live · Demo wallet',
    admission: 'VIP-4829-DEMO',
    attempt: 1,
    me: -1,
    status: 'allocating',
    expires: Math.floor(Date.now() / 1000) + 900,
    shares: ['4', '6'].map((amount, i) => ({
      amount,
      name: ['Ada', 'Tobi'][i],
    })),
  }
}
function examplePersonal(): View {
  return {
    id: 'demo',
    kind: 'personal',
    creator: 'You · Demo wallet',
    seller: 'Ocean View Restaurant',
    title: 'Sunday dinner split',
    total: '60',
    reference: 'SPLIT-60',
    merchant: 'Restaurant · Demo wallet',
    attempt: 1,
    me: -2,
    status: 'allocating',
    expires: Math.floor(Date.now() / 1000) + 1800,
    shares: ['20', '20', '20'].map((amount, i) => ({
      amount,
      name: ['You', 'Ada', 'Tobi'][i],
    })),
  }
}
export default function Checkout({
  offline = false,
  hosted = false,
  sandbox = false,
  network,
}: {
  offline?: boolean
  hosted?: boolean
  sandbox?: boolean
  network?: ClientNetwork
}) {
  configureNetwork(network)
  const mainnetMode = !!network?.isMainnet
  const copy = useRef<Fields | undefined>(undefined)
  const [personal, selectPersonal] = useState('')
  const [route, go] = useState(''),
    [resolved, markResolved] = useState(false),
    [role, setRole] = useState<number>(),
    [addr, setAddr] = useState(''),
    [modal, show] = useState(''),
    [busy, wait] = useState(false),
    [error, err] = useState(''),
    [draft, preview] = useState<View>(),
    [seed, setSeed] = useState<Fields>(),
    [editor, reset] = useState(0)
  useEffect(() => {
    function move() {
      const next = location.hash
      setSeed(next === '#create' ? copy.current : undefined)
      copy.current = undefined
      const preset = next.match(/^#demo\/([2-5])$/)
      setRole(undefined)
      selectPersonal('')
      go(next)
      markResolved(true)
      show('')
      err('')
      preview(
        next === '#buyer'
          ? { ...example(2), status: 'open', me: 1 }
          : next === '#demo/ticket'
            ? exampleTicket()
            : next === '#demo/personal'
              ? examplePersonal()
              : preset
                ? example(+preset[1])
                : undefined,
      )
      const saved =
        ['', '#home', '#steps', '#stellar', '#uses', '#questions'].includes(
          next,
        ) && history.state?.landing
      if (
        !saved &&
        !['#steps', '#stellar', '#uses', '#questions'].includes(next)
      )
        window.scrollTo(0, 0)
      requestAnimationFrame(() => {
        if (location.hash !== next) return
        if (saved && Number.isFinite(saved.y)) {
          const trigger = Array.from(
            document.querySelectorAll<HTMLElement>('.paperHome [data-route]'),
          ).find(
            (el) =>
              el.dataset.route === saved.from && el.getClientRects().length,
          )
          trigger?.focus({ preventScroll: true })
          window.scrollTo(0, saved.y)
          return
        }
        const t = document.querySelector<HTMLElement>(
          ['#steps', '#stellar', '#uses', '#questions'].includes(next)
            ? next
            : 'main h1',
        )
        if (t) {
          t.tabIndex = -1
          t.focus({ preventScroll: true })
          if (
            next === '#steps' ||
            next === '#stellar' ||
            next === '#uses' ||
            next === '#questions'
          )
            t.scrollIntoView()
        }
      })
    }
    move()
    window.addEventListener('hashchange', move)
    return () => window.removeEventListener('hashchange', move)
  }, [])
  function start(count: number) {
    location.hash = 'demo/' + count
  }
  function open(which: string) {
    err('')
    show(which)
  }
  // Clear stale UI on return from an extension or another tab. Signing also
  // rechecks the account and network immediately before and after the prompt.
  const [lost, disconnected] = useState('')
  useEffect(() => {
    if (!addr || draft || busy || offline) return
    let active = true,
      checking = false
    async function recheck() {
      if (document.hidden || checking) return
      checking = true
      try {
        const current = await wallet()
        if (current.address !== addr) throw Error('The active wallet changed.')
      } catch (e) {
        if (active) {
          setAddr('')
          disconnected((e as Error).message)
        }
      } finally {
        checking = false
      }
    }
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      active = false
      window.removeEventListener('focus', recheck)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [addr, draft, busy, offline])
  async function connect() {
    if (offline || draft) return
    wait(true)
    err('')
    try {
      const { address } = await wallet(true)
      disconnected('')
      setAddr(address)
      show('')
      return address
    } catch (e) {
      err((e as Error).message)
      show('wallet')
    } finally {
      wait(false)
    }
  }
  async function connectPasskey(mode: 'create' | 'unlock') {
    if (offline || draft) return
    wait(true)
    err('')
    try {
      const address = await connectPasskeyWallet(mode)
      disconnected('')
      setAddr(address)
      show('')
      return address
    } catch (e) {
      err((e as Error).message)
      throw e
    } finally {
      wait(false)
    }
  }
  async function forget() {
    wait(true)
    try {
      await call('logout', {})
      lockPasskeyWallet()
      setAddr('')
      show('')
      if (effectiveRoute.startsWith('#order/')) location.replace('#history')
    } catch {
      err('Could not close the seller session. Reconnect and try again.')
    } finally {
      wait(false)
    }
  }
  function back() {
    if (draft && route === '#create') {
      preview(undefined)
      window.scrollTo(0, 0)
      return
    }
    if (draft || /^#(pay|lead)\//.test(route)) {
      location.hash = 'home'
      return
    }
    reset((x) => x + 1)
    location.hash = 'create'
  }
  if (!resolved && (sandbox || mainnetMode)) {
    return (
      <div
        className="workspace"
        style={{ minHeight: '100svh', background: 'var(--bg, #faf9f3)' }}
      />
    )
  }
  if (
    !mainnetMode &&
    ['', '#home', '#steps', '#stellar', '#uses', '#questions'].includes(route)
  )
    return sandbox ? (
      <SandboxHome />
    ) : (
      <Landing start={start} offline={offline} hosted={hosted} />
    )
  const effectiveRoute =
    mainnetMode && (route === '' || route === '#home') ? '#setup' : route
  const needsOnboarding =
    !offline &&
    !addr &&
    ['#setup', '#overview', '#history'].includes(effectiveRoute)
  const liveRoom = /^#(pay|lead|order)\//.test(effectiveRoute)
  const payer = role !== undefined && role >= 0
  const demo = !!draft || offline
  const room = !!draft || liveRoom
  const checkInRoute =
    !mainnetMode &&
    !offline &&
    (route === '#checkin' || route.startsWith('#checkin/'))
  const ticketRoute =
    !mainnetMode &&
    !offline &&
    (route === '#tickets' ||
      route === '#events' ||
      route.startsWith('#event/'))
  const personalRoute =
    !mainnetMode && !offline && ['#split', '#splits'].includes(effectiveRoute)
  const merchant =
    !room &&
    !offline &&
    !needsOnboarding &&
    effectiveRoute !== '#setup' &&
    (checkInRoute ||
      personalRoute ||
      [
        '#create',
        '#history',
        '#tickets',
        '#developer',
        '#overview',
        '#activity',
        '#wallet',
      ].includes(effectiveRoute))
  return (
    <>
      <header className={merchant ? 'workspace business' : 'workspace'}>
        <div className="workbar">
          <a href={mainnetMode ? '/' : '#home'} aria-label="CrewCheckout home">
            <Logo />
          </a>
          {merchant && (
            <nav aria-label="Merchant">
              <a
                href="#overview"
                aria-current={
                  effectiveRoute === '#overview' ? 'page' : undefined
                }
              >
                <LayoutDashboard />
                Overview
              </a>
              <a
                href="#history"
                aria-current={
                  effectiveRoute === '#history' ? 'page' : undefined
                }
              >
                <ShoppingBag />
                Payments
              </a>
              {!mainnetMode && (
                <a
                  href="#tickets"
                  aria-current={
                    effectiveRoute === '#tickets' || checkInRoute
                      ? 'page'
                      : undefined
                  }
                >
                  <Ticket /> Tickets
                </a>
              )}
              <a
                href="#create"
                aria-current={effectiveRoute === '#create' ? 'page' : undefined}
              >
                <FilePlus2 />
                New link
              </a>
              <a
                href="#activity"
                aria-current={
                  effectiveRoute === '#activity' ? 'page' : undefined
                }
              >
                <ReceiptText />
                My activity
              </a>
              <a
                href="#wallet"
                aria-current={effectiveRoute === '#wallet' ? 'page' : undefined}
              >
                <Wallet />
                Wallet
              </a>
              {!mainnetMode && (
                <>
                  <a
                    href="#split"
                    aria-current={personalRoute ? 'page' : undefined}
                  >
                    <Link2 />
                    Splits
                  </a>
                  <a
                    href="#developer"
                    aria-current={
                      effectiveRoute === '#developer' ? 'page' : undefined
                    }
                  >
                    <Code2 />
                    Developers
                  </a>
                </>
              )}
            </nav>
          )}
          {!room && !merchant && !needsOnboarding && effectiveRoute !== '#setup' && (
            <nav aria-label="Merchant">
              <a
                aria-current={effectiveRoute === '#create' ? 'page' : undefined}
                href="#create"
              >
                New order
              </a>
              {!offline && (
                <a
                  aria-current={
                    effectiveRoute === '#history' ? 'page' : undefined
                  }
                  href="#history"
                >
                  My orders
                </a>
              )}
              <button onClick={() => open('records')}>Testnet examples</button>
            </nav>
          )}
          <div className="rightBar">
            <span className="mode">
              {demo
                ? 'Practice · No funds'
                : mainnetMode
                  ? 'Stellar Mainnet · Live USDC'
                  : 'Stellar Testnet · No real funds'}
            </span>
            {!demo && (
              <button className="dark" onClick={() => open('wallet')}>
                <Wallet />
                {addr ? short(addr) : 'Wallet'}
              </button>
            )}
            {room && demo && (
              <button
                className="icon"
                onClick={() => open('help')}
                aria-label="Help"
              >
                <CircleHelp />
              </button>
            )}
          </div>
        </div>
        {room && !demo && (
          <div className="roleLine">
            <strong>
              {payer
                ? 'My share'
                : role === -2
                  ? 'Your checkout'
                  : role === -1
                    ? 'Seller · Your order'
                    : 'Private checkout'}
            </strong>
            {demo ? (
              <span>Simulation · No funds</span>
            ) : (
              <button onClick={() => open('help')}>
                {payer ? 'Resume & get help' : 'Get help'}
              </button>
            )}
          </div>
        )}
      </header>
      <main>
        {lost && !demo && (
          <div className="box" role="alert">
            {lost}{' '}
            <button className="text violet" disabled={busy} onClick={connect}>
              Reconnect to continue
            </button>
          </div>
        )}
        {liveRoom && offline ? (
          <div className="card narrow">
            <h1>Open the original link</h1>
            <p>
              This practice file cannot open a testnet order. Return to your
              private link in the full app.
            </p>
            <a href="#home" className="text violet">
              Explore the demo
            </a>
          </div>
        ) : room ? (
          <Room
            key={(personal || route) + editor}
            openShare={selectPersonal}
            leaderRoute={personal ? route : undefined}
            onRole={setRole}
            draft={draft}
            route={personal || route}
            connect={connect}
            addr={addr}
            back={back}
          />
        ) : needsOnboarding || (effectiveRoute === '#setup' && !offline) ? (
          <Welcome
            addr={addr}
            connect={connect}
            onPasskey={async (m) => {
              await connectPasskey(m)
            }}
            isMainnet={mainnetMode}
          />
        ) : !mainnetMode && !offline && route === '#developer' ? (
          <DeveloperKeys
            key={addr}
            addr={addr}
            openWallet={() => open('wallet')}
          />
        ) : checkInRoute ? (
          <CheckIn
            key={route + addr}
            addr={addr}
            openWallet={() => open('wallet')}
            eventId={route.split('/')[1]}
          />
        ) : ticketRoute ? (
          <Tickets
            key={route === '#events' || route.startsWith('#event/') ? route : route + addr}
            addr={addr}
            openWallet={() => open('wallet')}
            id={route.startsWith('#event/') ? route.split('/')[1] : undefined}
            browse={route === '#events'}
          />
        ) : personalRoute ? (
          route === '#split' ? (
            <PersonalSplit addr={addr} openWallet={() => open('wallet')} />
          ) : (
            <PersonalHistory
              key={addr}
              addr={addr}
              openWallet={() => open('wallet')}
            />
          )
        ) : effectiveRoute === '#wallet' && !offline ? (
          <section className="orders">
            <div className="intro sellerIntro">
              <div className="eyebrow">Passkey wallet</div>
              <h1>Wallet &amp; withdrawals</h1>
              <p>
                View balances, send USDC/XLM/tokens, check transactions, or
                export your key.
              </p>
            </div>
            <PasskeyWalletPanel
              address={addr}
              unlock={async () => {
                await connectPasskey('unlock')
              }}
              create={async () => {
                await connectPasskey('create')
              }}
            />
          </section>
        ) : effectiveRoute === '#activity' && !offline ? (
          <BuyerActivity
            addr={addr}
            openWallet={() => open('wallet')}
            personal={!mainnetMode}
          />
        ) : (effectiveRoute === '#history' || effectiveRoute === '#overview') &&
          !offline ? (
          <History
            overview={effectiveRoute === '#overview'}
            addr={addr}
            openWallet={() => open('wallet')}
            duplicate={(fields) => {
              copy.current = fields
              reset((n) => n + 1)
              location.hash = 'create'
            }}
          />
        ) : effectiveRoute === '#create' ? (
          <Seller
            key={editor}
            offline={offline}
            addr={addr}
            connect={connect}
            onIssue={openOrder}
            seed={seed}
            onDemo={(v, fields) => {
              setSeed(fields)
              preview(v)
              window.scrollTo(0, 0)
            }}
          />
        ) : (
          <div className="card narrow">
            <h1>Link incomplete</h1>
            <p>Ask the sender to share your most recent personal link.</p>
            <a className="text violet" href="#home">
              Home
            </a>
          </div>
        )}
      </main>
      {modal && (
        <Dialog
          title={
            modal === 'records'
              ? 'Testnet examples'
              : modal === 'help'
                ? 'About this checkout'
                : 'Your wallet'
          }
          close={() => {
            if (!busy) show('')
          }}
        >
          {modal === 'records' ? (
            <Records />
          ) : modal === 'help' ? (
            <Guide role={role} demo={demo} />
          ) : (
            <>
              {personalRoute ? (
                <p>
                  Use a passkey or connect Varial on Stellar Testnet. Your
                  wallet identifies you as the organizer. Creating a split moves
                  no funds.
                </p>
              ) : (
                <Setup payer={payer} live={!demo} />
              )}
              {addr && (
                <div className="box">
                  <b>Connected wallet</b>
                  <code>{addr}</code>
                </div>
              )}
              {addr && isPasskeyActive() && (
                <a className="sub" href="#wallet" onClick={() => show('')}>
                  Open Wallet page (Balances, Withdraw &amp; Export) →
                </a>
              )}
              {!addr && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {getStoredPasskey() && (
                    <button
                      type="button"
                      className="sub"
                      disabled={busy}
                      onClick={() =>
                        void connectPasskey('unlock').catch(() => {})
                      }
                    >
                      Unlock Passkey wallet
                    </button>
                  )}
                  <button
                    type="button"
                    className="sub"
                    disabled={busy}
                    onClick={() =>
                      void connectPasskey('create').catch(() => {})
                    }
                  >
                    Create Passkey wallet
                  </button>
                </div>
              )}
              <button className="primary" disabled={busy} onClick={connect}>
                {busy
                  ? 'Please wait…'
                  : addr
                    ? 'Reconnect wallet'
                    : 'Connect Varial wallet'}
              </button>
              {(addr || !room || role === -1) && (
                <button
                  className="text violet"
                  disabled={busy}
                  onClick={forget}
                >
                  {payer || personalRoute
                    ? 'Forget wallet'
                    : 'Forget wallet and lock seller orders'}
                </button>
              )}
              {error && <div role="alert">{error}</div>}
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
