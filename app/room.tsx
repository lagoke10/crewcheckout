import { useEffect, useLayoutEffect, useState, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  QrCode,
  UsersRound,
  Wallet,
  Clock3,
} from 'lucide-react'
import {
  call,
  CheckoutError,
  approve,
  short,
  money,
  units,
  decimal,
  issuer,
  isMainnet,
  networkLabel,
  assetLabel,
  explorerTxBase,
  type View,
  type Share,
} from './core'
import { isPasskeyActive } from './passkey-wallet'
import { authorized } from './identity'
import { Dialog, Avatar, OrderPaper } from './ui'

import { Invitation, LeaderShare } from './invites'
import { Payment, fee, type Selection } from './group-payment'
import { Allocation, useOwnShare, OwnShareChoice } from './group-allocation'
import { RefundWallet } from './wallet-check'
import { RefundPanel } from './refund-panel'
import './group.css'
import './journey.css'

const now = () => Math.floor(Date.now() / 1000)
function duration(n: number) {
  return n <= 0
    ? 'Time up'
    : Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0') + ' left'
}
function date(n: number) {
  return new Date(n * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}
function joined(s: Share) {
  return !!(s.address || s.joined)
}
function unresolved(v: View) {
  return (
    v.status === 'pending' ||
    v.uncertain ||
    !!(v.hash && !v.ledger && ['expired', 'cancelled'].includes(v.status))
  )
}
function needsPoll(v: View | undefined) {
  return (
    !v ||
    !!unresolved(v) ||
    ['allocating', 'open', 'signing'].includes(v.status) ||
    (v.status === 'settled' &&
      !isPersonal(v) &&
      ((!v.delivered && units(v.refunded || '0') < units(v.total)) ||
        v.refund?.status === 'ready' ||
        v.refund?.status === 'pending'))
  )
}
function limits(s: Share) {
  if (s.legs)
    return s.legs.map((l) => (l.cap ?? l.amount) + ' ' + l.asset).join(' + ')
  return s.asset === 'USDC' ? money(s.amount) + ' USDC' : s.cap + ' ' + s.asset
}
function intent(view: View, mine: Share) {
  return JSON.stringify([
    view.merchant,
    view.kind,
    view.creator,
    view.total,
    view.reference,
    view.attempt,
    view.me,
    mine.address,
    mine.asset,
    mine.amount,
    mine.cap,
    mine.assetIssuer,
    mine.path,
    mine.legs,
    view.shares.length,
  ])
}
type Problem =
  | 'unlock'
  | 'invalid'
  | 'revoked'
  | 'denied'
  | 'offline'
  | 'service'
  | 'limited'
const problemTitle: Record<Problem, string> = {
  unlock: 'Private seller workspace',
  invalid: 'Link unavailable',
  revoked: 'Link no longer active',
  denied: 'Access restricted',
  offline: 'You’re offline',
  service: 'Connection interrupted',
  limited: 'Updates paused',
}
function isPersonal(view: View) {
  return view.kind === 'personal' || view.kind === 'collection'
}

function GroupSteps({ view }: { view: View }) {
  const paid = view.status === 'settled'
  const ready =
    view.status === 'open' &&
    view.shares.length > 0 &&
    view.shares.every(joined)
  const step =
    view.status === 'allocating'
      ? 0
      : 1 +
        (paid
          ? 3
          : view.status === 'pending'
            ? 2
            : view.status === 'signing' || ready
              ? 1
              : 0)
  return (
    <ol aria-label="Checkout progress" className="checkoutSteps">
      {[isPersonal(view) ? 'Split' : 'Order', 'Join', 'Sign', 'Paid'].map(
        (name, i) => (
          <li
            key={name}
            className={i < step ? 'complete' : ''}
            aria-current={step === i ? 'step' : undefined}
            aria-label={
              name +
              (i < step
                ? ' complete'
                : step === i
                  ? ' in progress'
                  : ' waiting')
            }
          >
            <span aria-hidden="true">{i < step ? <Check /> : i + 1}</span>
            {name}
          </li>
        ),
      )}
    </ol>
  )
}

export default function Room({
  draft,
  openShare,
  leaderRoute,
  onRole,
  route,
  back,
  addr,
  connect,
}: {
  openShare: (path: string) => void
  leaderRoute?: string
  onRole?: (me: number) => void
  draft?: View
  route: string
  back: () => void
  addr: string
  connect: () => Promise<string | undefined>
  offline?: boolean
}) {
  const demoKey =
    draft && /^#(demo\/(?:[2-5]|ticket|personal)|buyer)$/.test(route)
      ? 'crew:practice:v3:' + route
      : ''
  const [v, set] = useState<View | undefined>(() => {
    if (demoKey)
      try {
        const saved = JSON.parse(sessionStorage.getItem(demoKey) || 'null')
        if (
          saved?.id === 'demo' &&
          saved.expires > now() &&
          Array.isArray(saved.shares) &&
          saved.shares.length <= 5
        )
          return saved
      } catch {}
    return draft
  })
  useEffect(() => {
    if (demoKey && v)
      try {
        sessionStorage.setItem(demoKey, JSON.stringify(v))
      } catch {}
    if (!draft || v?.status !== 'pending') return
    const timer = setTimeout(
      () =>
        set({
          ...v,
          status: 'settled',
          me: -1,
          confirmedAt: now(),
          fee: String(v.shares.length * 100),
          ...(v.eventId ? { admission: v.admission || 'VIP-4829-DEMO' } : {}),
          shares: v.shares.map((s) => ({
            ...s,
            spent:
              s.asset === 'USDC'
                ? s.amount
                : decimal((units(s.amount) + 1n) / 2n),
          })),
        }),
      950,
    )
    return () => clearTimeout(timer)
  }, [v, demoKey, draft])
  const [verifiedPayer, identify] = useState('')

  useLayoutEffect(() => {
    if (v) onRole?.(v.me)
  }, [v?.me, onRole])
  const [splitting, split] = useState(false)
  const [editing, edit] = useState<number>()
  const [activity, track] = useState<Record<string, string>>({})
  const [time, tick] = useState(now)
  const [problem, report] = useState<Problem>()
  const [stale, warn] = useState('')
  const retryAt = useRef(0)
  const verified = useRef(false)
  function trouble(kind: Problem, message: string) {
    report(kind)
    warn(message)
    show('')
  }
  function pauseFor(e: CheckoutError) {
    retryAt.current = Date.now() + e.retryAfterMs
    trouble(
      'limited',
      'Updates paused. We’ll check again after ' +
        new Date(retryAt.current).toLocaleTimeString() +
        '. Keep this page open.',
    )
  }
  const [error, err] = useState('')
  const [checkingSignature, checkSignature] = useState(false)
  const [notice, notify] = useState('')
  const [busy, wait] = useState(false)
  const [retry, again] = useState(0)
  const [admission, setAdmission] = useState('')
  const [modal, show] = useState('')
  const [qr, select] = useState(0)
  const [, id, token] = route.split('/')
  // Only the leader who opened a share in this tab retains coordination access.
  const [role, parentId, parentToken] = (leaderRoute || '').split('/')
  const fromSplit = role === '#lead' && parentId === id && !!parentToken
  const diff = useRef(0),
    version = useRef(0)
  const title = useRef<HTMLHeadingElement>(null)
  const alertBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error && !busy) alertBox.current?.scrollIntoView({ block: 'nearest' })
  }, [error, busy])
  const previous = useRef('')
  const demo = !!draft
  const guided =
    demo && ['#demo/2', '#demo/ticket', '#demo/personal'].includes(route)
  const [own, setOwn] = useOwnShare(v, demo)
  const activeTimer =
    !!v &&
    ['allocating', 'open', 'signing'].includes(v.status) &&
    (!problem || ['offline', 'service', 'limited'].includes(problem))
  function accept(data: View) {
    if (data.serverTime) diff.current = data.serverTime - now()
    verified.current = true
    checkSignature(false)
    report(undefined)
    retryAt.current = 0
    warn('')
    if (data.status !== 'signing' || data.shares[data.me]?.signed)
      err((message) =>
        message?.startsWith('No signature accepted.') ? '' : message,
      )
    set(data)
    tick(now() + diff.current)
  }
  useEffect(() => {
    if (!activeTimer) return
    const t = setInterval(() => {
      if (!document.hidden) tick(now() + diff.current)
    }, 1000)
    const sync = () => tick(now() + diff.current)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [activeTimer])
  const polling =
    needsPoll(v) &&
    problem !== 'revoked' &&
    problem !== 'invalid' &&
    problem !== 'denied'
  useEffect(() => {
    if (demo || busy || !polling) return
    if (
      !/^#(?:order|lead|pay)\/[A-Za-z0-9_-]{32}\/[A-Za-z0-9_-]{32}$/.test(route)
    ) {
      trouble(
        'invalid',
        'This address is incomplete. Open the full original link.',
      )
      return
    }
    let live = true,
      locked = false,
      fetching = false,
      task: ReturnType<typeof setTimeout>,
      errors = 0,
      lastCheck = 0,
      lastRevision: number | undefined,
      unchanged = 0
    function offline() {
      if (!live || locked) return
      clearTimeout(task)
      trouble('offline', 'Keep this link. We’ll refresh when you reconnect.')
    }
    async function refresh() {
      if (!live || locked || fetching) return
      clearTimeout(task)
      if (document.hidden) return
      if (!navigator.onLine) return offline()
      const waitMs = retryAt.current - Date.now()
      if (waitMs > 0) {
        task = setTimeout(refresh, waitMs)
        return
      }
      const key = ++version.current
      fetching = true
      let delay = 4000
      try {
        const data: View = await call('get', { id, token })
        if (!live || key !== version.current) return
        if (
          data.id !== id ||
          !Array.isArray(data.shares) ||
          !Number.isInteger(data.me)
        )
          throw new Error()
        if (!navigator.onLine) return offline()
        accept(data)
        errors = 0
        if (!needsPoll(data)) return
        unchanged =
          data.revision !== undefined && data.revision === lastRevision
            ? unchanged + 1
            : 0
        lastRevision = data.revision
        delay =
          data.status === 'signing' || data.refund?.status === 'pending'
            ? 3000
            : data.status === 'settled'
              ? 30000
              : data.escalated
                ? 60000
                : unresolved(data)
                  ? 8000
                  : data.status === 'allocating'
                    ? unchanged >= 6
                      ? 20000
                      : 6000
                    : unchanged >= 15
                      ? 10000
                      : 4000
      } catch (e) {
        if (!live || key !== version.current) return
        if (!navigator.onLine) return offline()
        const http = e instanceof CheckoutError ? e.status : 0
        if (http === 401) {
          locked = true
          return trouble(
            'unlock',
            'Verify the receiving wallet to access this order.',
          )
        }
        if (http === 403 || http === 404 || http === 410 || http === 400) {
          locked = true
          if (
            http === 403 &&
            e instanceof Error &&
            !/invalid|replaced|revoked/i.test(e.message)
          )
            return trouble(
              'denied',
              'Open this link from the original checkout site in a supported browser.',
            )
          if (verified.current || http === 410)
            return trouble(
              'revoked',
              http === 410
                ? 'This private link was replaced. Stop using this copy.'
                : 'This link no longer grants access to the checkout.',
            )
          return trouble(
            'invalid',
            'This private link is invalid. Check that it matches the full invitation.',
          )
        }
        delay = Math.min(60000, 4000 * 2 ** Math.min(++errors, 4))
        if (e instanceof CheckoutError && e.retryAfterMs) {
          pauseFor(e)
          delay = e.retryAfterMs
        } else
          trouble(
            'service',
            'The checkout service is unavailable. Keep your link. We’ll retry automatically.',
          )
      } finally {
        fetching = false
        lastCheck = Date.now()
      }
      if (live && !document.hidden) task = setTimeout(refresh, delay)
    }
    function resume() {
      if (document.hidden) {
        clearTimeout(task)
        return
      }
      if (!live || locked || fetching) return
      clearTimeout(task)
      unchanged = 0
      // Focus and visibility changes often fire as a pair. Coalesce them.
      task = setTimeout(refresh, Math.max(0, lastCheck + 750 - Date.now()))
    }
    refresh()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    window.addEventListener('offline', offline)
    return () => {
      live = false
      clearTimeout(task)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', offline)
    }
  }, [demo, route, id, token, polling, busy, retry])
  const unlock = problem === 'unlock'
  const invalid =
    problem === 'invalid' || problem === 'revoked' || problem === 'denied'
  const canRetry = problem === 'service'
  const mine = v?.shares[v.me]
  const me = v?.me
  const startButton = useRef<HTMLButtonElement>(null)
  const justJoined = !!mine && joined(mine)
  const allHere =
    v?.status === 'open' && !!v.shares.length && v.shares.every(joined)
  useEffect(() => {
    if (!allHere || demo || document.querySelector('dialog[open]')) return
    const button = startButton.current
    if (!button || button.disabled) return
    const rect = button.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > innerHeight)
      button.scrollIntoView({ block: 'center' })
  }, [allHere, demo])
  useEffect(() => {
    if (me !== undefined && !document.querySelector('dialog[open]')) {
      title.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [me, v?.status, editing, justJoined])
  async function unlockOrder() {
    wait(true)
    err('')
    try {
      const account = await connect()
      if (account) await authorized('unlock', { id, token }, account)
      again((x) => x + 1)
    } catch (e) {
      err((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (!v || unlock || invalid) {
    return (
      <section className="card narrow groupStack">
        <h1 aria-live="polite">
          {problem ? problemTitle[problem] : 'Opening checkout…'}
        </h1>
        {stale && <p>{stale}</p>}
        {invalid &&
          problem !== 'denied' &&
          (route.startsWith('#order/') ? (
            <a href="#history" className="primary">
              Recover from My orders
            </a>
          ) : (
            <p>
              {route.startsWith('#lead/')
                ? 'Open your saved split or request the current checkout link.'
                : 'Ask your group leader for the latest private invitation.'}
            </p>
          ))}
        {error && <div role="alert">{error}</div>}
        {unlock ? (
          <button className="primary" disabled={busy} onClick={unlockOrder}>
            Unlock with seller wallet <Wallet />
          </button>
        ) : canRetry ? (
          <button className="sub" onClick={() => again((x) => x + 1)}>
            Retry
          </button>
        ) : null}
        <a href="#home">Back to home</a>
      </section>
    )
  }
  const view = v
  const admin = v.me === -1,
    leader = v.me === -2
  const { status, shares } = view
  const allocating = status === 'allocating'
  const pending = checkingSignature || !!unresolved(view)
  const open = status === 'open'
  const signing = status === 'signing' && !pending
  const done = status === 'settled'
  const refunded = done && units(v.refunded || '0') > 0n
  const returned = refunded && units(v.refunded!) === units(v.total)
  const refundActive =
    v.refund?.status === 'pending' || v.refund?.status === 'ready'
  const running = allocating || open || signing
  const deadline = v.maxTime || v.expires
  const remaining = deadline - time
  const elapsed = running && remaining <= 0
  const stopped = status === 'cancelled' || status === 'expired'
  const unpaid = status === 'unpaid'
  const failed = status === 'failed'
  const disabled = busy || !!stale || elapsed
  const count = shares.filter(joined).length
  const ready = open && shares.length > 0 && count === shares.length
  const modifying = leader && open && editing !== undefined
  const signed = shares.filter((s) => s.signed).length
  const personal = isPersonal(v)
  const organizer = leader && personal && !!v.creator
  const collection = v.kind === 'collection'
  // A single contributor to a collection is still an invited payer. The
  // organizer receives the funds and must never be sent to the payer screen.
  const solo = shares.length === 1 && !personal
  const allocatingSplit = splitting || personal
  const nextBuyer = shares.findIndex((s) => (signing ? !s.signed : !joined(s)))
  function pay(i: number) {
    if (demo) switchView(i)
    else if (view.invites?.[i]) openShare('#pay/' + id + '/' + view.invites[i])
  }
  const restart =
    !v.eventId &&
    admin &&
    !pending &&
    ((failed && !!v.ledger) ||
      (unpaid && !!v.checkedLedger) ||
      (stopped && !v.hash))
  const label =
    v.reference +
    ' · ' +
    (elapsed
      ? 'Time up'
      : running
        ? 'In progress'
        : pending
          ? 'Checking'
          : done
            ? 'Paid'
            : 'Closed')
  const link = (key: string) =>
    location.origin + location.pathname + '#pay/' + id + '/' + key
  const mismatch = !!(
    mine &&
    signing &&
    previous.current &&
    previous.current !== intent(view, mine)
  )
  function practice(next: View) {
    if (!demo) return
    set(next)
    err('')
    show('')
    notify('')
  }
  function switchView(index: number) {
    edit(undefined)
    practice({ ...view, me: index })
  }
  function simulate(
    action: string,
    fields: { shares?: Share[]; selection?: Selection },
  ) {
    if ((action === 'allocate' || action === 'revise') && fields.shares) {
      edit(undefined)
      track({})
      practice({
        ...view,
        me: fields.shares.length === 1 ? 0 : -2,
        status: 'open',
        shares: fields.shares,
        revision: (view.revision || 0) + 1,
      })
    }
    if (action === 'start' && ready && remaining >= 90)
      practice({
        ...view,
        me: solo || guided ? 0 : -2,
        status: 'signing',
        maxTime: Math.min(view.expires, time + 300),
      })
    if ((action === 'requestChange' || action === 'leave') && mine)
      practice({
        ...view,
        me: -2,
        shares: shares.map((s, i) =>
          i === view.me
            ? {
                name: s.name,
                amount: s.amount,
                expected: s.expected,
                needsChange: true,
              }
            : s,
        ),
      })
    if (['join', 'sign'].includes(action) && mine) {
      const list = shares.map((s, i) =>
        i !== view.me
          ? s
          : open
            ? {
                ...s,
                ...fields.selection,
                address: s.expected || 'Practice wallet ' + (i + 1),
                joined: true,
                needsChange: false,
              }
            : { ...s, signed: true },
      )
      const state = list.every((s) => s.signed)
        ? 'pending'
        : signing
          ? 'signing'
          : 'open'
      practice({
        ...view,
        me:
          state === 'pending'
            ? -1
            : guided && signing
              ? list.findIndex((s) => !s.signed)
              : -2,
        shares: list,
        status: state,
        maxTime:
          state === 'signing'
            ? view.maxTime || Math.min(view.expires, time + 300)
            : undefined,
      })
    }
    if (action === 'replace') {
      practice({
        ...view,
        shares: shares.map((s, i) =>
          i !== qr
            ? s
            : { name: s.name, amount: s.amount, expected: s.expected },
        ),
      })
      notify('Demo share reset. Other invites are unchanged.')
    }
    if (action === 'deliver') {
      if (view.eventId && view.admission && admission.trim() !== view.admission) {
        err('Enter the demo admission code: ' + view.admission)
        return
      }
      practice({ ...view, delivered: true })
      show('')
      setAdmission('')
    }
    if (action === 'cancel')
      practice({ ...view, status: 'cancelled', uncertain: signing })
    if (action === 'retry' && draft)
      practice({
        ...draft,
        expires: now() + 1800,
        attempt: (view.attempt ?? 1) + 1,
      })
  }
  async function update(
    action: string,
    fields: { shares?: Share[]; selection?: Selection } = {},
  ) {
    if (busy || stale || elapsed || checkingSignature) return
    if (!demo && !navigator.onLine) {
      if (polling)
        trouble('offline', 'Keep this link. We’ll refresh when you reconnect.')
      else err('You’re offline. Reconnect before trying again.')
      return
    }
    if (demo) {
      simulate(action, fields)
      return
    }
    ++version.current
    wait(true)
    err('')
    notify('')
    let sentSignature = false
    try {
      const key = { id, token }
      const terms = { attempt: view.attempt, reference: view.reference }
      let data: View
      if (action === 'allocate' || action === 'revise') {
        data = await call(action, {
          ...key,
          shares: fields.shares,
          ...(action === 'revise' ? { revision: editing } : {}),
        })
        edit(undefined)
        track({})
        if (action === 'revise')
          notify('Old links revoked. Send a new invitation to each buyer.')
      } else if (action === 'start') {
        if (!ready || remaining < 90 || (!leader && !fromSplit)) return
        const started = await call(action, {
          id,
          token: leader ? token : parentToken,
          revision: view.revision,
        })
        // The leader response has no signing envelope. Keep the payer's view,
        // including their own wallet and private invitation, throughout signing.
        data = leader ? started : await call('get', key)
      } else if (action === 'requestChange') data = await call(action, key)
      else if (action === 'leave' && mine) {
        const account = addr === mine.address ? addr : await connect()
        if (!account) return
        if (account !== mine.address)
          throw Error('Reconnect the wallet you joined with.')
        data = await authorized(
          action,
          { ...key, ...terms, address: account },
          account,
        )
        previous.current = ''
      } else if (action === 'replace') {
        const old = shares[qr]
        data = await call(action, {
          ...key,
          index: qr,
          generation: old.generation ?? 0,
          previous: old.address ?? '',
        })
        notify(
          'Old link disabled. Choose Invite to send ' +
            old.name +
            ' a new one.',
        )
      } else if (action === 'join' && mine && fields.selection) {
        const s = fields.selection
        data = await authorized(
          action,
          {
            ...key,
            ...terms,
            ...s,
            address: addr,
            merchant: view.merchant,
            amount: mine.amount,
            feePayer: view.me === 0,
            feeStroops: view.me === 0 ? shares.length * 300 : 0,
          },
          addr,
        )
        previous.current = intent(view, { ...mine, address: addr, ...s })
      } else if (action === 'sign') {
        if (mismatch)
          throw Error('The payment terms changed. Confirm with the organizer.')
        const signed = await approve(view, addr)
        sentSignature = true
        data = await call('sign', { ...key, signed })
      } else if (action === 'cancel' && organizer && view.creator) {
        const account = addr === view.creator ? addr : await connect()
        if (!account) return
        if (account !== view.creator)
          throw Error('Switch to the organizer wallet and try again.')
        data = await authorized(action, { ...key, ...terms }, account)
      } else if (['cancel', 'deliver', 'retry'].includes(action)) {
        const account = addr === view.merchant ? addr : await connect()
        if (!account) return
        if (account !== view.merchant)
          throw Error('Switch to the seller wallet and try again.')
        data = await authorized(
          action,
          {
            ...key,
            ...terms,
            ...(view.eventId && action === 'deliver'
              ? { admission: admission.trim() }
              : {}),
          },
          account,
        )
      } else return
      accept(data)
      if (
        data.me === -2 &&
        !isPersonal(data) &&
        data.shares.length === 1 &&
        data.invites?.[0] &&
        (action === 'allocate' || action === 'start')
      )
        openShare('#pay/' + id + '/' + data.invites[0])
    } catch (e) {
      // An ambiguous response after approval is not a wallet rejection.
      // Poll the existing order before allowing another signature.
      const unconfirmed =
        sentSignature &&
        (!(e instanceof CheckoutError) ||
          e.status === 0 ||
          e.status === 408 ||
          e.status >= 500)
      if (unconfirmed) checkSignature(true)
      if (e instanceof CheckoutError && e.retryAfterMs && polling) pauseFor(e)
      else if (e instanceof CheckoutError && e.status === 410)
        trouble(
          'revoked',
          'This private link was replaced. Stop using this copy.',
        )
      else if (!unconfirmed)
        err(
          (e as Error).message || 'Check the payment status before continuing.',
        )
    } finally {
      show('')
      wait(false)
    }
  }
  const outstanding = shares.filter((s) => (signing ? !s.signed : !joined(s)))
  const waitingOn =
    outstanding.length === 1 && (admin || leader || signing)
      ? outstanding[0].name
      : outstanding.length + (outstanding.length === 1 ? ' person' : ' people')
  const ticketClosed = !!v.eventId && !pending && (stopped || unpaid || failed)
  const state = ticketClosed
    ? failed
      ? 'Ticket payment failed'
      : status === 'cancelled'
        ? 'Ticket hold cancelled'
        : 'Ticket hold expired'
    : v.eventId && (pending || elapsed)
      ? 'Checking ticket payment'
      : pending
        ? stopped
          ? 'Collection stopped · checking payment'
          : 'Checking payment'
        : done
          ? returned
            ? 'Order refunded'
            : refundActive
              ? 'Refund in progress'
              : refunded
                ? 'Partially refunded'
                : v.delivered
                  ? v.eventId
                    ? 'Checked in'
                    : 'Delivered'
                  : admin
                    ? 'Payment received'
                    : 'Payment confirmed'
          : unpaid
            ? 'Closed without payment'
            : failed
              ? 'Payment failed'
              : stopped
                ? status === 'expired'
                  ? 'Checkout expired'
                  : 'Collection stopped'
                : elapsed
                  ? 'Time up'
                  : allocating
                    ? admin
                      ? 'Send your payment link'
                      : allocatingSplit
                        ? 'Split the total'
                        : 'How would you like to pay?'
                    : open
                      ? solo
                        ? leader
                          ? ready
                            ? 'Ready to sign'
                            : 'Pay in full'
                          : mine
                            ? joined(mine)
                              ? 'Wallet verified'
                              : 'Your payment'
                            : 'Waiting for payment'
                        : leader
                          ? modifying
                            ? 'Correct the split'
                            : ready
                              ? 'Ready for signatures'
                              : 'Invite your group'
                          : ready && fromSplit
                            ? 'Ready to start signing'
                            : ready && !demo
                              ? 'Waiting for the group leader'
                              : !mine || joined(mine)
                                ? 'Waiting for the group'
                                : 'Your share, ' + mine.name
                      : mine && !mine.signed
                        ? 'Review & sign'
                        : 'Collecting signatures'
  const leaderLink =
    admin && !demo && v.leader
      ? link(v.leader).replace('#pay/', '#lead/')
      : undefined
  const qrItem = shares[qr]
  const inviteKey = (i: number) =>
    [v.attempt, i, shares[i].generation].join('/')
  const feeLine = (i: number) =>
    (i === 0 ? 'You cover' : shares[0].name + ' covers') +
    (v.fee ? ' the ' : ' up to ') +
    fee(v) +
    ' XLM network fee.'
  const receiptIndex =
    leader && done && addr && verifiedPayer === addr
      ? shares.findIndex((s) => s.address === addr)
      : v.me
  const contribution = shares[receiptIndex]
  async function recoverReceipt() {
    wait(true)
    err('')
    try {
      const address = await connect()
      if (!address) return
      const result = await authorized(
        'receipt',
        {
          id,
          token,
          address,
          reference: view.reference,
          attempt: view.attempt,
        },
        address,
      )
      if (shares[result.index]?.address !== address)
        throw Error('Refresh this checkout and try again.')
      identify(address)
    } catch (e) {
      err((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const receipt = () => {
    const body = [
      demo
        ? 'Practice receipt · no funds moved'
        : 'CrewCheckout · ' + networkLabel,
      v.title + ' · ' + v.reference + ' · attempt ' + (v.attempt || 1),
      (personal ? 'Recipient label (unverified) · ' : '') +
        v.seller +
        ' · ' +
        v.merchant,
      personal && v.creator ? 'Organizer · ' + v.creator : '',
      (personal ? 'Payment received · ' : 'Order received · ') +
        v.total +
        ' USDC',
      contribution
        ? 'Your contribution · ' + contribution.amount + ' USDC'
        : '',
      contribution?.legs
        ? 'You paid · ' +
          contribution.legs.map((l) => l.spent + ' ' + l.asset).join(' + ')
        : contribution?.spent
          ? 'You paid · ' + contribution.spent + ' ' + contribution.asset
          : '',
      v.fee
        ? (receiptIndex === 0 ? 'Your fee' : 'Group fee') +
          ' · ' +
          decimal(BigInt(v.fee)) +
          ' XLM'
        : '',
      v.confirmedAt
        ? 'Verified · ' + new Date(v.confirmedAt * 1000).toISOString()
        : '',
      v.ledger ? 'Ledger ' + v.ledger + ' · ' + v.hash : '',
      refunded ? 'Order refunded · ' + v.refunded + ' USDC' : '',
      contribution?.refunded
        ? 'Your refund · ' + contribution.refunded + ' USDC'
        : '',
      v.refund?.status === 'settled' ? 'Latest refund · ' + v.refund.hash : '',
      personal
        ? 'Final personal payment'
        : v.delivered
          ? 'Delivered'
          : returned
            ? ''
            : refundActive
              ? 'Refund in progress'
              : 'Awaiting merchant delivery',
      v.delivery,
      v.policy,
      v.support,
    ]
      .filter(Boolean)
      .join('\n')
    const url = URL.createObjectURL(new Blob([body], { type: 'text/plain' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download =
      (demo ? 'Practice' : isMainnet ? 'Mainnet' : 'Testnet') + '-receipt.txt'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  const compact =
    !demo && (done || (leader && open && !modifying) || (admin && running))
  const terms = (v.eventDate ||
    v.quantity ||
    v.delivery ||
    v.policy ||
    v.support) && (
    <>
      {(v.eventDate || v.quantity) && (
        <p>
          {[v.eventDate, v.quantity && 'Quantity ' + v.quantity]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {v.delivery && (
        <p>
          <b>{v.eventId ? 'Entry' : 'Delivery'}</b> · {v.delivery}
        </p>
      )}
      {v.policy && (
        <p>
          <b>Cancellation & refunds</b> · {v.policy}
        </p>
      )}
      {v.support && (
        <p>
          <b>Contact</b> · {v.support}
        </p>
      )}
      <small>
        {v.eventId
          ? 'The organizer handles entry and refunds.'
          : 'The merchant handles delivery and refunds.'}
      </small>
    </>
  )
  return (
    <div className={guided ? 'crewSpace guidedSale' : 'crewSpace'}>
      <div className="spread groupTop">
        <span className="pill">{label}</span>
        {demo ? (
          <button
            className="text violet"
            onClick={() => {
              edit(undefined)
              split(false)
              track({})
              practice({ ...draft!, expires: now() + 1800 })
            }}
          >
            Restart demo
          </button>
        ) : leader && personal ? (
          <a href="#splits" className="text">
            <ArrowLeft /> My splits
          </a>
        ) : admin ? (
          <a href="#history" className="text">
            <ArrowLeft />
            My orders
          </a>
        ) : null}
      </div>
      <div className={open && !demo ? 'grid room openRoom' : 'grid room'}>
        <section className="card">
          <div className="groupHeading">
            <h1 ref={title} tabIndex={-1} aria-live="polite">
              {state}
            </h1>
            {running && (!demo || remaining < 90) && (
              <span className="groupTime">
                <Clock3 />
                {duration(remaining)}
              </span>
            )}
          </div>
          {!elapsed && (running || done || status === 'pending') && (
            <GroupSteps view={view} />
          )}
          {v.eventId && (
            <div className="receiptNext">
              <strong>
                {v.title} ·{' '}
                {(v.ticketCount || 1) > 1
                  ? `${v.ticketCount} admissions`
                  : 'One admission'}
              </strong>
              <p>
                {v.eventDate} {v.eventTime} {v.timeZone} · {v.venue}
              </p>
              {done ? (
                v.delivered ? (
                  (v.ticketCount || 1) > 1
                    ? `All ${v.ticketCount} tickets checked in`
                    : 'Checked in'
                ) : returned ? (
                  'Ticket refunded'
                ) : refundActive ? (
                  'Wait for the refund result.'
                ) : admin ? (
                  (v.ticketCount || 1) > 1
                    ? `Checked in ${v.checkedInCount || 0} of ${v.ticketCount} tickets. Ask each guest for their private entry code.`
                    : 'Ask for the private entry code before admitting the buyer.'
                ) : v.admissions?.length ? (
                  <>
                    <p>
                      Show each guest’s code and the order reference at entry.
                      Keep them private.
                    </p>
                    <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 6 }}>
                      {v.admissions.map((item, idx) => (
                        <li key={item.code}>
                          <small>Ticket {idx + 1}: </small>
                          <strong data-testid="admission">{item.code}</strong>{' '}
                          {item.used && <small>(Used)</small>}
                        </li>
                      ))}
                    </ul>
                    <p>{v.reference}</p>
                  </>
                ) : v.admission ? (
                  <>
                    <p>
                      Show this code and order reference at entry. Keep it
                      private.
                    </p>
                    <strong data-testid="admission">{v.admission}</strong>
                    <p>{v.reference}</p>
                  </>
                ) : (
                  'The buyer holds the entry code.'
                )
              ) : ticketClosed ? (
                <>
                  <p>
                    No ticket was issued. This hold cannot be reopened.
                    {admin
                      ? ' Share the original event page for new bookings.'
                      : ' Return to the event page for a new hold if tickets are available.'}
                  </p>
                  <a href={'#event/' + v.eventId}>Check ticket availability</a>
                </>
              ) : pending || elapsed ? (
                'Keep this link until payment is resolved. Do not reserve another ticket yet.'
              ) : (
                'Keep this private checkout link. Complete payment before the hold expires.'
              )}
            </div>
          )}
          {done && (
            <div className="receiptNext">
              {contribution?.legs && (
                <strong className="personalTotal">
                  Debited from your wallet ·{' '}
                  {contribution.legs
                    .map((l) => l.spent + ' ' + l.asset)
                    .join(' + ')}
                </strong>
              )}
              {contribution?.spent && (
                <strong className="personalTotal">
                  Debited from your wallet: {contribution.spent}{' '}
                  {contribution.asset}
                  {contribution.asset === 'XLM' ? ' (0 USDC debited)' : ''}
                </strong>
              )}
              <b>
                {v.title} · {v.reference}
              </b>
              <div className="box">
                <b>
                  {demo ? 'Demo complete · ' : ''}
                  {money(v.total)} USDC received by{' '}
                  {personal ? short(v.merchant) : v.seller}
                </b>
                <p>
                  {(contribution?.spent ||
                    contribution?.legs?.some((l) => l.spent)) && (
                    <>
                      Sent to recipient · {money(contribution.amount)} USDC
                      {contribution.asset &&
                      contribution.asset !== 'USDC' &&
                      contribution.asset !== 'MULTI' &&
                      contribution.spent
                        ? ' (converted from ' +
                          contribution.spent +
                          ' ' +
                          contribution.asset +
                          ' · limit ' +
                          contribution.cap +
                          ' ' +
                          contribution.asset +
                          ')'
                        : ''}
                      .{' '}
                      {receiptIndex === 0 && v.fee
                        ? 'Network fee · ' + decimal(BigInt(v.fee)) + ' XLM. '
                        : ''}
                    </>
                  )}
                  {demo ? 'No transaction was submitted. ' : ''}
                  {v.eventId
                    ? 'Keep this receipt for your records.'
                    : personal
                      ? 'This payment is final. Keep this receipt for your records.'
                      : returned
                        ? 'The full order amount has been returned.'
                        : refundActive
                          ? 'Check refund status before delivery.'
                          : v.delivered
                            ? admin
                              ? 'Delivery recorded. You can find this receipt in Payments.'
                              : 'The merchant marked this order as delivered.'
                            : admin
                              ? 'Deliver the order once. Mark it delivered below after handoff.'
                              : 'Contact the merchant about delivery and keep this reference.'}
                </p>
                {!demo &&
                  contribution?.asset &&
                  !contribution.legs &&
                  contribution.asset !== 'USDC' && (
                    <small>
                      Note: Varial’s Activity tab may show the delivered{' '}
                      {money(contribution.amount)} USDC instead of your{' '}
                      {contribution.spent} {contribution.asset} spend. Check
                      your {contribution.asset} balance or the Stellar Explorer
                      link to verify.
                    </small>
                  )}
              </div>
              {v.confirmedAt && (
                <small>
                  Verified {date(v.confirmedAt)}
                  {demo ? ' · simulation' : ''}
                </small>
              )}
              {leader && !collection && !demo && !contribution && (
                <small>
                  Paid a share? Verify the wallet you used to recover your
                  personal receipt. Organizers can download the group receipt
                  without signing.
                </small>
              )}
              {leader && !collection && !demo && !contribution && (
                <button
                  className="primary"
                  onClick={recoverReceipt}
                  disabled={busy}
                >
                  Verify wallet for my receipt
                </button>
              )}
              {admin && demo && (
                <div className="box">
                  <p>
                    If a spending limit is exceeded, the seller receives
                    nothing. A network fee can still apply.
                  </p>
                  <a
                    className="text violet"
                    target="_blank"
                    rel="noreferrer"
                    href="https://stellar.expert/explorer/testnet/tx/9e2c98b296012e24cf86934c09faca04019187072292eb13eae1bbedffda0563"
                  >
                    View a separate Testnet example <ExternalLink />
                  </a>
                </div>
              )}
              {!demo &&
                !personal &&
                !isMainnet &&
                done &&
                !returned &&
                !pending &&
                contribution?.address &&
                units(contribution.amount) >
                  units(contribution.refunded || '0') && (
                  <RefundWallet
                    key={contribution.address + ':' + contribution.refunded}
                    address={contribution.address}
                    amount={decimal(
                      units(contribution.amount) -
                        units(contribution.refunded || '0'),
                    )}
                  />
                )}
              {!demo && !personal && !isMainnet && !pending && (
                <RefundPanel
                  view={v}
                  token={token}
                  personal={contribution?.refunded}
                  disabled={disabled}
                  lock={(value) => {
                    if (value) ++version.current
                    wait(value)
                  }}
                  accept={accept}
                  unlock={() =>
                    trouble(
                      'unlock',
                      'Verify the seller wallet again to access this order.',
                    )
                  }
                />
              )}
              {admin &&
                !personal &&
                !v.delivered &&
                !returned &&
                !refundActive && (
                  <button
                    className="primary"
                    disabled={disabled}
                    onClick={() =>
                      demo && !v.eventId ? update('deliver') : show('deliver')
                    }
                  >
                    {v.eventId ? 'Check in ticket' : 'Mark as delivered'}{' '}
                    <Check />
                  </button>
                )}
              <button className="sub" onClick={receipt}>
                {demo
                  ? 'Download practice receipt'
                  : leader && !contribution
                    ? 'Download group receipt'
                    : 'Download receipt'}
              </button>
              {!demo && (
                <a className="text violet" href={admin ? '#history' : '#home'}>
                  {admin ? 'Return to my orders' : 'Return home'} <ArrowRight />
                </a>
              )}
            </div>
          )}
          {!done && !ticketClosed && (
            <div className="handoff">
              <b>
                {admin
                  ? 'You’re the seller'
                  : leader
                    ? collection
                      ? 'You’re collecting contributions'
                      : guided || personal
                        ? 'You’re organizing the split'
                        : 'You’re the customer'
                    : solo
                      ? 'Paying in full'
                      : (fromSplit
                          ? 'Group leader · Paying as '
                          : 'Paying as ') + mine?.name}
              </b>
              <p>
                {done
                  ? admin
                    ? v.delivered
                      ? 'Delivery recorded.'
                      : 'Payment confirmed. You can deliver the order.'
                    : personal
                      ? 'Payment complete.'
                      : 'Your seller handles delivery.'
                  : pending
                    ? checkingSignature
                      ? 'We’re checking whether your signature arrived. Keep this page open.'
                      : 'Waiting for a confirmed result. This page updates automatically.'
                    : !running || elapsed
                      ? 'Check the payment status below.'
                      : admin
                        ? allocating
                          ? guided
                            ? 'Your 10 USDC order is ready. Follow the link to see how two friends pay from separate wallets.'
                            : 'Your order is ready. Send one link to your customer and keep this page for tracking.'
                          : signing
                            ? 'Waiting for ' +
                              waitingOn +
                              ' to sign. Deliver only after payment is confirmed.'
                            : ready
                              ? 'Everyone joined. The customer starts signing. Wait for payment confirmation.'
                              : 'Waiting for ' +
                                waitingOn +
                                ' to join. The group leader manages invitations.'
                        : allocating
                          ? collection
                            ? 'Add one to five other payers. Only include the amount you want them to send you.'
                            : allocatingSplit
                              ? 'Include yourself if you’re paying. Each friend gets a separate link.'
                              : guided
                                ? 'Ada will pay 4 USDC. Tobi will use XLM to cover 6 USDC. Create one private link for each.'
                                : 'Your seller set the price. Pay yourself or invite friends to cover part of it.'
                          : leader
                            ? solo
                              ? 'Use your own wallet to approve the full amount.'
                              : signing
                                ? 'Each buyer signs from their personal checkout.'
                                : ready
                                  ? 'Everyone has joined. Start signing when they’re online.'
                                  : demo
                                    ? count
                                      ? count +
                                        ' of ' +
                                        shares.length +
                                        ' joined. Nobody has paid yet. Open the next private link.'
                                      : 'Each person gets a different private link. Open the first invitation.'
                                    : collection
                                      ? 'Send each person their private invite. Once everyone joins, start signing here. Only the contributors sign.'
                                      : own >= 0
                                        ? 'Invite each friend privately, then choose Pay my share. Start signing once everyone joins.'
                                        : 'Send each payer their own link. If you’re paying too, select your name below.'
                            : signing
                              ? mine?.signed
                                ? 'You’ve signed. Waiting for ' +
                                  waitingOn +
                                  ' to sign. Keep this page open.'
                                : signed
                                  ? signed +
                                    ' of ' +
                                    shares.length +
                                    ' signed. Check your limit and approve the same payment.'
                                  : 'Check the recipient and your share. Payment waits for every signature.'
                              : mine && joined(mine)
                                ? solo
                                  ? 'Review the transaction, then sign with your wallet.'
                                  : fromSplit
                                    ? ready
                                      ? 'Everyone joined. Start signing to lock the split, then sign your share here. Everyone has up to five minutes.'
                                      : 'Send any remaining invitations from checkout. When everyone joins, you can start signing here.'
                                    : ready && !demo
                                      ? 'Everyone joined. Wait for the group leader to start signing. Your wallet approval button will appear here.'
                                      : 'Keep this page open. You’ll sign after everyone joins and the group leader starts signing.'
                                : solo
                                  ? 'Verify your wallet, then review and sign.'
                                  : guided && mine?.name === 'Tobi'
                                    ? 'Tobi has XLM. His 4 XLM limit protects him if the price changes. Joining moves no funds.'
                                    : 'Choose how to pay. Join now and sign once everyone is ready.'}
              </p>
              {running &&
                !pending &&
                !elapsed &&
                !demo &&
                (admin || (leader && !open)) &&
                !allocating &&
                !modifying && (
                  <div className="liveCount" role="status">
                    <span>
                      {count}/{shares.length} joined
                    </span>
                    <span>
                      {signed}/{shares.length} signed
                    </span>
                    <span>Unpaid</span>
                  </div>
                )}
              {admin &&
                !pending &&
                !elapsed &&
                (allocating || open || signing) &&
                (demo || leaderLink) && (
                  <button
                    className={allocating ? 'primary nextInvite' : 'sub'}
                    disabled={disabled}
                    onClick={() => (demo ? switchView(-2) : show('leader'))}
                  >
                    {demo ? 'Next, open as customer' : 'Share checkout link'}{' '}
                    <ArrowRight />
                  </button>
                )}
              {fromSplit && ready && mine && !elapsed && (
                <button
                  className="primary nextInvite"
                  ref={startButton}
                  disabled={disabled || remaining < 90}
                  onClick={() => update('start')}
                >
                  {busy
                    ? 'Preparing payment…'
                    : solo
                      ? 'Review payment'
                      : 'Start signing'}{' '}
                  <ArrowRight />
                </button>
              )}
              {fromSplit && !solo && (
                <button
                  className="text violet"
                  disabled={busy}
                  onClick={() => openShare('')}
                >
                  Back to checkout <ArrowRight />
                </button>
              )}
              {demo &&
                leader &&
                !solo &&
                !modifying &&
                !disabled &&
                (open || signing) &&
                nextBuyer >= 0 && (
                  <button
                    className="primary nextInvite"
                    onClick={() => pay(nextBuyer)}
                  >
                    {signing ? 'Next, sign as ' : 'Next, open the invite for '}
                    {shares[nextBuyer].name} <ArrowRight />
                  </button>
                )}
            </div>
          )}
          {compact ? (
            <details className="orderTerms compactOrder">
              <summary>
                {done
                  ? personal
                    ? 'Payment details'
                    : 'Order details'
                  : v.title + ' · ' + money(v.total) + ' USDC'}{' '}
                · {v.seller}
                {terms && ' · Terms'}
              </summary>
              <p>Reference · {v.reference}</p>
              {terms}
              <code>{v.merchant}</code>
              {!admin && !done && (
                <small>
                  {personal
                    ? 'This name is unverified. Confirm the wallet privately. Payments are final.'
                    : 'Confirm the recipient independently before paying.'}
                </small>
              )}
            </details>
          ) : (
            <div className="groupSummary">
              <small>
                {v.title} · {v.reference}
                {(v.attempt || 1) > 1 ? ' · Attempt ' + v.attempt : ''}
              </small>
              <div className="price">
                {money(mine?.amount || v.total)} <em>USDC</em>
              </div>
              {demo &&
                admin &&
                done &&
                shares.map((s, i) => (
                  <p key={i}>
                    <b>{s.name}</b> · {s.spent} {s.asset}
                    {s.asset === 'XLM'
                      ? ' of ' +
                        s.cap +
                        ' XLM max → ' +
                        money(s.amount) +
                        ' USDC'
                      : ''}
                  </p>
                ))}
              {mine && (
                <p>
                  {mine.name}’s share of {money(v.total)} USDC
                </p>
              )}
              <div>
                <b>Recipient · {v.seller}</b>
                {personal && v.creator && !collection && (
                  <details>
                    <summary>Organizer · {short(v.creator)}</summary>
                    <code>{v.creator}</code>
                  </details>
                )}
                {demo ? (
                  mine && signing ? null : (
                    <small>Simulated wallet</small>
                  )
                ) : (
                  <>
                    {signing || personal ? (
                      <code>{v.merchant}</code>
                    ) : (
                      <details>
                        <summary>Wallet · {short(v.merchant)}</summary>
                        {open && mine && !joined(mine) && !elapsed && (
                          <small>
                            Join before {date(v.expires)} · sign separately
                          </small>
                        )}
                        <code>{v.merchant}</code>
                      </details>
                    )}
                    <small>
                      {personal
                        ? collection
                          ? 'The organizer receives this payment directly. Confirm the wallet privately. Payments are final.'
                          : 'The organizer supplied this unverified name. Confirm the address with the recipient. Payments are final.'
                        : 'Verify the wallet with the seller. Names are unverified.'}
                    </small>
                  </>
                )}
              </div>
            </div>
          )}
          {signing && mine && (
            <div className="box">
              <b>Spend up to {limits(mine)}</b>
              <p>
                {v.me === 0
                  ? 'Plus ' +
                    fee(v) +
                    ' XLM network fee, even if the submitted transaction fails.'
                  : 'No network fee for you.'}{' '}
                All shares settle together.
              </p>
            </div>
          )}
          {!compact && terms && (
            <details className="orderTerms">
              <summary>Order terms & support</summary>
              {terms}
            </details>
          )}
          {stale && (
            <div role="alert">
              {stale}{' '}
              {canRetry && (
                <button onClick={() => again((x) => x + 1)}>Retry</button>
              )}
            </div>
          )}
          {notice && (
            <div role="status" className="box">
              {notice}
            </div>
          )}
          {v.blocker && <div role="alert">{v.blocker}</div>}
          {v.message &&
            !pending &&
            !ticketClosed &&
            v.message !== v.blocker && <p className="box">{v.message}</p>}
          {pending ? (
            <div className="box paymentCheck" role="status">
              <b>
                {v.eventId
                  ? 'Wait for payment confirmation before entry. Do not pay again.'
                  : (admin ? 'Hold delivery. ' : '') +
                    'Do not pay again or create a replacement.'}
              </b>
              <p>
                {demo
                  ? stopped
                    ? 'The signing window closed. The seller waits for evidence before allowing another payment.'
                    : 'All simulated approvals are in. In the live app, only a verified receipt confirms payment.'
                  : 'This payment may still settle. Keep this reference and return here for the result.'}
              </p>
              {!demo && !stale && polling && (
                <button
                  className="sub"
                  type="button"
                  disabled={busy}
                  onClick={() => again((x) => x + 1)}
                >
                  Check status
                </button>
              )}
              {v.lastChecked && (
                <small>Last checked {date(v.lastChecked)}</small>
              )}
              {v.escalated && (
                <p>
                  Ask {personal ? 'the organizer' : 'the seller'} to review
                  payment {v.reference} with support. The outcome is still
                  unknown.
                </p>
              )}
              {demo && !stopped && <p role="status">Simulating settlement…</p>}
            </div>
          ) : elapsed ? (
            <div className="box">
              {demo
                ? 'The practice deadline passed. Restart the demo to try again.'
                : v.eventId
                  ? 'The ticket payment window has ended. Wait for the final status before returning to the event.'
                  : 'Checking whether this order can still settle. Do not pay again.'}
            </div>
          ) : (
            <>
              {allocating && leader && !allocatingSplit && (
                <div className="paymentChoice">
                  {guided && (
                    <button
                      className="primary"
                      style={{ gridColumn: '1 / -1' }}
                      disabled={disabled}
                      onClick={() =>
                        update('allocate', { shares: view.shares })
                      }
                    >
                      Split 4 USDC + 6 USDC <ArrowRight />
                    </button>
                  )}
                  <button
                    className={guided ? 'sub' : 'primary'}
                    disabled={disabled}
                    onClick={() => split(true)}
                  >
                    {guided ? 'Customize split' : 'Split with friends'}{' '}
                    <ArrowRight />
                  </button>
                  <button
                    className="sub"
                    disabled={disabled}
                    onClick={() =>
                      update('allocate', {
                        shares: [{ name: 'Buyer', amount: view.total }],
                      })
                    }
                  >
                    Pay in full
                  </button>
                  <small>
                    Pay in USDC or use XLM with a spending limit. You’ll review
                    before signing.
                  </small>
                </div>
              )}
              {allocating && leader && splitting && !personal && (
                <button className="text violet" onClick={() => split(false)}>
                  <ArrowLeft />
                  Payment options
                </button>
              )}
              {allocating && leader && allocatingSplit && (
                <Allocation
                  own={own}
                  setOwn={setOwn}
                  view={view}
                  demo={demo}
                  disabled={disabled}
                  submit={(shares) => update('allocate', { shares })}
                />
              )}
              {modifying && (
                <>
                  <div className="box">
                    <b>All current links will stop working.</b>
                    <p>
                      Saving clears every wallet and approval. All buyers must
                      receive fresh invites and join again.
                    </p>
                    <button className="sub" onClick={() => edit(undefined)}>
                      Keep existing split
                    </button>
                  </div>
                  {editing !== view.revision ? (
                    <div role="alert">
                      The group changed. Close this edit and review the latest
                      split.
                    </div>
                  ) : (
                    <Allocation
                      own={own}
                      setOwn={setOwn}
                      view={view}
                      demo={demo}
                      disabled={disabled}
                      submit={(shares) => update('revise', { shares })}
                    />
                  )}
                </>
              )}
              {leader &&
                solo &&
                !modifying &&
                ((open && !ready) || signing) && (
                  <button
                    className="primary"
                    disabled={disabled}
                    onClick={() => pay(0)}
                  >
                    {signing ? 'Review and sign' : 'Continue to payment'}
                  </button>
                )}
              {ready && leader && !modifying && (
                <div className="box">
                  <b>
                    {solo
                      ? 'Your wallet is ready.'
                      : 'Everyone joined. Are they all here?'}
                  </b>
                  <p>
                    {solo
                      ? 'Continue to review your payment. Starting locks all '
                      : 'Ask everyone to open their link now. Starting locks all '}
                    shares and gives each person up to five minutes to sign,
                    ending no later than {date(v.expires)}.
                  </p>
                  <button
                    className="primary"
                    ref={startButton}
                    disabled={disabled || remaining < 90}
                    onClick={() => update('start')}
                  >
                    {solo ? 'Review payment' : 'Start signing'} <ArrowRight />
                  </button>
                </div>
              )}
              {open && remaining < 90 && (
                <div role="alert">
                  Less than 90 seconds remain.{' '}
                  {v.eventId
                    ? 'There is no longer enough time to start signing. Once this hold expires, return to the event page to check availability.'
                    : personal
                      ? 'Wait for confirmation that this payment expired before creating another split.'
                      : 'Ask the seller for a fresh attempt after this one closes.'}
                </div>
              )}
              {open && mine && !joined(mine) && (
                <>
                  <p>
                    {!solo && !fromSplit && (
                      <>
                        If you’re not {mine.name}, ask the organizer for your
                        own link.
                      </>
                    )}
                  </p>
                  {mine.needsChange && (
                    <div role="status" className="box">
                      The leader can see your change request. Contact them
                      privately to explain. Join only if these details are
                      correct.
                    </div>
                  )}
                  <Payment
                    key={view.me}
                    view={view}
                    now={time}
                    addr={addr}
                    demo={demo}
                    disabled={disabled || remaining < 90}
                    connect={connect}
                    submit={(selection) => update('join', { selection })}
                  />
                  {!solo && !mine.needsChange && (
                    <button
                      className="text violet"
                      disabled={disabled}
                      onClick={() => show('requestChange')}
                    >
                      Decline or request a change
                    </button>
                  )}
                </>
              )}
              {open && mine && joined(mine) && (
                <>
                  <div className="box" role="status">
                    <b>
                      Joined · {mine.legs ? limits(mine) : mine.asset}
                      {mine.asset === 'XLM'
                        ? ' limit ' + mine.cap + ' XLM'
                        : ''}
                    </b>
                    <code>{mine.address}</code>
                    <p>
                      No funds have moved.{' '}
                      {solo
                        ? 'Continue to review and sign.'
                        : fromSplit
                          ? ready
                            ? 'Start signing above when everyone is online.'
                            : 'Waiting for the remaining wallets.'
                          : 'You’ll have up to five minutes to sign once signing starts.'}
                    </p>
                  </div>
                  <button
                    className="sub"
                    disabled={disabled}
                    onClick={() => show('leave')}
                  >
                    Leave or change payment
                  </button>
                  {demo && (
                    <button className="sub" onClick={() => switchView(-2)}>
                      Back to checkout
                    </button>
                  )}
                </>
              )}
              {signing && (
                <div className="box">
                  <b>Sign by {date(deadline)}</b>
                  <small>Checkout closes {date(v.expires)}</small>
                  {mine ? (
                    <>
                      <p>
                        {mine.signed
                          ? 'You’ve signed. Wait for the group and ledger confirmation.'
                          : 'Maximum spend · ' +
                            limits(mine) +
                            (v.me === 0
                              ? ' plus ' + fee(v) + ' XLM in fees.'
                              : '.')}
                      </p>
                      <small>From your wallet</small>
                      <code>{mine.address}</code>
                      <b>
                        {v.seller} gets {money(mine.amount)} USDC from you
                      </b>
                      {v.me !== 0 && <small>{feeLine(v.me)}</small>}
                    </>
                  ) : (
                    <p>
                      {solo
                        ? 'Review the amount and sign with the wallet you used to join.'
                        : demo
                          ? 'Open each participant’s view to simulate signing.'
                          : leader
                            ? 'Remind each payer to reopen their original link and sign now.'
                            : 'The group is signing. Wait for the final receipt.'}
                    </p>
                  )}
                  {mismatch && (
                    <span role="alert">
                      The payment details changed since you joined. Stop and
                      contact {personal ? 'the organizer' : 'the seller'}.
                    </span>
                  )}
                </div>
              )}
              {unpaid && (
                <p>
                  Expiry verified at ledger {v.checkedLedger}.{' '}
                  {personal || v.eventId
                    ? 'No contributions settled.'
                    : 'Contact the seller if you still need the order.'}
                </p>
              )}
              {failed && (
                <p>
                  No shares settled. The fee payer may still have been charged a
                  network fee.
                </p>
              )}
              {stopped && !v.eventId && (
                <p>
                  This payment closed.{' '}
                  {personal
                    ? leader
                      ? 'Start a new split if you still want to collect payment.'
                      : 'Ask the organizer for a new invitation.'
                    : admin
                      ? 'Review the order before retrying.'
                      : 'Ask the seller if the order can be reopened.'}
                </p>
              )}
              {restart && (
                <button
                  className="sub"
                  disabled={disabled}
                  onClick={() => show('retry')}
                >
                  Retry order
                </button>
              )}
            </>
          )}
          {!allocating &&
            !modifying &&
            !pending &&
            !elapsed &&
            shares.length > 0 &&
            (open || signing || done) && (
              <>
                <div className="progressBlock">
                  {leader && open && !demo && !solo && !ready && (
                    <p className="inviteHintLine">
                      Share privately. Wait for “Joined” beside each name.
                    </p>
                  )}
                  <div className="spread">
                    <h2>{open && leader ? 'Invitations' : 'Group progress'}</h2>
                    <small role="status">
                      {done
                        ? 'All shares settled'
                        : open
                          ? count + ' of ' + shares.length + ' joined'
                          : signed + ' of ' + shares.length + ' signed'}
                    </small>
                  </div>
                </div>
                {(!mine || signing) &&
                  shares.map((s, i) => (
                    <div
                      key={i}
                      className="member"
                      data-own={
                        leader && !demo && i === own && open ? 'yes' : undefined
                      }
                    >
                      <div className="person">
                        <Avatar i={i} name={s.name} />
                        <div>
                          <b>
                            {s.name}
                            {i === v.me || (leader && !demo && i === own)
                              ? ' (you)'
                              : ''}
                          </b>
                          <small>
                            {money(s.amount)} USDC ·{' '}
                            {done
                              ? 'Paid'
                              : s.signed
                                ? 'Signed'
                                : joined(s)
                                  ? 'Joined'
                                  : leader
                                    ? activity[inviteKey(i)]
                                      ? activity[inviteKey(i)] +
                                        ' · awaiting join'
                                      : i === own
                                        ? 'Your share'
                                        : 'Ready to invite'
                                    : 'Waiting'}
                          </small>
                          {s.needsChange && (
                            <small className="warn">
                              Change requested · contact privately
                            </small>
                          )}
                          {i === 0 && (
                            <small>
                              Fee payer · {!v.fee && 'up to '}
                              {fee(v)} XLM
                            </small>
                          )}
                          {open && leader && (s.address || s.expected) && (
                            <small>
                              {s.address
                                ? (demo ? s.address : short(s.address)) +
                                  ' · ' +
                                  (s.legs ? 'Combined assets' : s.asset)
                                : 'Reserved · ' + short(s.expected!)}
                            </small>
                          )}
                        </div>
                      </div>
                      {leader &&
                        !solo &&
                        (open || signing) &&
                        (demo || v.invites) && (
                          <div className="actions">
                            {(demo || i === own) &&
                              !s.signed &&
                              !(demo && signing) && (
                                <button
                                  className="sub"
                                  disabled={disabled}
                                  aria-label={
                                    (demo
                                      ? 'Open ' + s.name
                                      : signing
                                        ? 'Sign my share'
                                        : joined(s)
                                          ? 'View my share'
                                          : 'Pay my share') +
                                    ' · ' +
                                    s.name
                                  }
                                  onClick={() => pay(i)}
                                >
                                  {demo
                                    ? 'Open ' + s.name
                                    : signing
                                      ? 'Sign my share'
                                      : joined(s)
                                        ? 'View my share'
                                        : 'Pay my share'}
                                </button>
                              )}
                            {(demo || i !== own) && (
                              <button
                                className={
                                  open && !joined(s) && !demo
                                    ? 'primary invitation'
                                    : 'sub invitation'
                                }
                                aria-label={
                                  demo && signing
                                    ? (s.signed ? 'View ' : 'Sign as ') + s.name
                                    : (signing
                                        ? 'Resend to '
                                        : joined(s)
                                          ? 'Manage '
                                          : 'Invite ') + s.name
                                }
                                disabled={disabled}
                                onClick={() => {
                                  if (demo && signing) return switchView(i)
                                  select(i)
                                  show('qr')
                                }}
                              >
                                {demo && signing ? (
                                  <>
                                    {s.signed ? 'View' : 'Sign as ' + s.name}
                                    <ArrowRight />
                                  </>
                                ) : (
                                  <>
                                    <QrCode />
                                    {signing
                                      ? 'Resend'
                                      : joined(s)
                                        ? 'Manage'
                                        : 'Invite ' + s.name}
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      {signing && s.address && (
                        <div className="review">
                          <small>
                            Max {limits(s)}
                            {i === 0 ? ' + network fee' : ''}
                          </small>
                          <code>{s.address}</code>
                        </div>
                      )}
                    </div>
                  ))}
                {leader &&
                  !demo &&
                  !solo &&
                  !collection &&
                  !modifying &&
                  (open || signing) && (
                    <OwnShareChoice
                      shares={shares}
                      own={own}
                      setOwn={setOwn}
                      disabled={disabled}
                    />
                  )}
                {leader && open && (
                  <button
                    className="text violet"
                    disabled={disabled}
                    onClick={() => edit(view.revision || 1)}
                  >
                    {solo ? 'Split with friends' : 'Correct details'}
                  </button>
                )}
                {signing && mine && !mine.signed && (
                  <>
                    <p>
                      Check the recipient and all shares above. Signing approves
                      this transaction until the deadline, even if collection
                      stops.
                    </p>
                    {!demo &&
                      (shares.length > 1 ||
                        (mine.asset && mine.asset !== 'USDC')) && (
                        <div className="box" role="note">
                          <b>What you’ll see in Varial</b>
                          <p>
                            {shares.length > 1
                              ? 'Varial lists every group member’s operation in this shared transaction. Scroll to your wallet (' +
                                short(mine.address || addr) +
                                ') — other wallets’ operations cannot debit your account. '
                              : ''}
                            {mine.legs
                              ? mine.legs.map((l) => (
                                  <span key={l.asset + l.assetIssuer}>
                                    <br />
                                    Up to {l.cap ?? l.amount} {l.asset} for{' '}
                                    {l.amount} USDC{' '}
                                    {l.assetIssuer && (
                                      <code>{l.assetIssuer}</code>
                                    )}
                                  </span>
                                ))
                              : mine.asset && mine.asset !== 'USDC'
                                ? 'Only ' +
                                  mine.asset +
                                  ' (up to ' +
                                  mine.cap +
                                  ' ' +
                                  mine.asset +
                                  ') leaves your wallet; Varial may display the ' +
                                  money(mine.amount) +
                                  ' USDC sent to the recipient.'
                                : ''}
                          </p>
                        </div>
                      )}
                    {!demo && addr && addr !== mine.address && (
                      <div role="alert">
                        Switch to your original wallet in Varial and reconnect.
                      </div>
                    )}
                    <div className="payBar">
                      <small className="payTo">
                        {mine.name} → {v.seller} · {money(mine.amount)} USDC
                      </small>
                      <small>
                        Max {limits(mine)} ·{' '}
                        {v.me === 0
                          ? 'Plus ' + fee(v) + ' XLM fee'
                          : 'No fee for you'}
                      </small>
                      <button
                        className="primary"
                        disabled={disabled || mismatch}
                        onClick={() =>
                          demo || addr === mine.address
                            ? update('sign')
                            : connect()
                        }
                      >
                        {demo
                          ? 'Simulate signing as ' + mine.name
                          : addr === mine.address
                            ? isPasskeyActive()
                              ? 'Sign with Passkey'
                              : 'Sign with Varial'
                            : 'Connect your signing wallet'}
                        <Wallet />
                      </button>
                    </div>
                    {demo && (
                      <button
                        className="text"
                        onClick={() =>
                          err(
                            'Signature declined. The group still needs your approval. Retry only if you agree before the deadline.',
                          )
                        }
                      >
                        Simulate declining the signature
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          {busy && (
            <p role="status">
              Checking this request. Complete any prompt in your wallet.
            </p>
          )}
          {error && (
            <div role="alert" ref={alertBox}>
              {signing &&
              mine &&
              !mine.signed &&
              !elapsed &&
              error.startsWith('No signature accepted.') ? (
                <>
                  <b>Signature not accepted</b>
                  <p>
                    Check that Varial is using {short(mine.address || '')}.
                    Review the payment, then select Sign with Varial again
                    before time runs out.
                  </p>
                </>
              ) : (
                error
              )}
            </div>
          )}
          {(admin || organizer) && running && !elapsed && !pending && (
            <button
              className="text"
              disabled={disabled}
              onClick={() => show('cancel')}
            >
              {organizer ? 'Cancel split' : 'Stop collecting'}
            </button>
          )}
          {v.ledger && (
            <div className="box">
              <b>
                Ledger {v.ledger} · {v.fee} stroops in fees
              </b>
              <a
                target="_blank"
                rel="noreferrer"
                className="text"
                href={explorerTxBase + v.hash}
              >
                View transaction <ExternalLink />
              </a>
            </div>
          )}
          {demo && (
            <details className="exploreDemo">
              <summary>Explore another view</summary>{' '}
              <label className="switch">
                <select
                  aria-label="Demo perspective"
                  value={v.me}
                  onChange={(e) => switchView(+e.target.value)}
                >
                  <option value={-1}>Demo · Seller</option>
                  <option value={-2}>Demo · Customer</option>
                  {!allocating &&
                    !modifying &&
                    shares.map((s, i) => (
                      <option key={i} value={i}>
                        Demo · {s.name}
                      </option>
                    ))}
                </select>
              </label>
            </details>
          )}
          {demo && running && !elapsed && (
            <button
              className="text"
              onClick={() =>
                practice({ ...view, status: 'expired', uncertain: signing })
              }
            >
              Simulate expiry
            </button>
          )}
          {demo && (
            <button className="text violet" onClick={back}>
              <ArrowLeft />
              {route === '#create' ? 'Edit demo order' : 'Leave demo'}
            </button>
          )}
        </section>
        <aside>
          <OrderPaper
            personal={personal}
            title={v.title}
            merchant={v.seller}
            reference={v.reference}
            total={v.total}
          />
          <div className="box details">
            <b>{personal ? 'Payment details' : 'Order details'}</b>
            {running && !elapsed && (
              <p>
                {signing ? 'Sign by' : 'Join by'} {date(deadline)}
              </p>
            )}
            <p>
              {v.eventId
                ? 'One ticket admits one person. Only a confirmed ticket with a valid entry code can be checked in.'
                : personal
                  ? collection
                    ? 'The organizer receives the entire amount in one payment. Only contributors pay.'
                    : 'Once everyone signs, the full amount goes directly to the recipient. No one needs to pay up front.'
                  : admin
                    ? 'Track payment here, then deliver the order yourself.'
                    : solo
                      ? 'You pay the whole order. The seller handles delivery.'
                      : 'The seller receives the full amount in one transaction and handles delivery.'}
            </p>
            {!demo && (
              <details>
                <summary>{networkLabel} details</summary>
                <p>{isMainnet ? 'USDC issuer' : 'Test USDC issuer'}</p>
                <code>{issuer}</code>
                {v.hash && (
                  <>
                    <p>Transaction hash</p>
                    <code>{v.hash}</code>
                  </>
                )}
              </details>
            )}
            {demo && (
              <p>
                Practice mode simulates all roles on this device. No live
                invites, funds or tickets.
              </p>
            )}
          </div>
        </aside>
      </div>
      {modal === 'leader' && leaderLink && running && (
        <LeaderShare
          url={leaderLink}
          title={v.title}
          total={v.total}
          close={() => show('')}
        />
      )}
      {modal === 'qr' && leader && qrItem && (open || signing) && !elapsed && (
        <Invitation
          key={
            qr + '-' + qrItem.generation + '-' + qrItem.address + '-' + v.status
          }
          title={v.title}
          collection={collection}
          share={qrItem}
          feeLine={feeLine(qr)}
          deadline={date(deadline)}
          report={(result) => track((a) => ({ ...a, [inviteKey(qr)]: result }))}
          url={demo ? undefined : link(v.invites![qr])}
          busy={busy || !!stale}
          locked={!open}
          close={() => show('')}
          preview={() => switchView(qr)}
          replace={() => update('replace')}
        />
      )}
      {mine && open && ['leave', 'requestChange'].includes(modal) && (
        <Dialog
          title={modal === 'leave' ? 'Leave this split?' : 'Request a change?'}
          close={() => !busy && show('')}
        >
          <p>
            {modal === 'leave'
              ? 'Confirm with your original wallet. This removes your payment choice before signing. You can rejoin with the same wallet while your link is active.'
              : 'The group leader will see that this share needs attention. Contact them privately to decline or explain changes.'}
          </p>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => update(modal)}
          >
            {modal === 'leave' ? 'Confirm leave' : 'Notify leader'}
          </button>
        </Dialog>
      )}
      {((admin && ['cancel', 'deliver', 'retry'].includes(modal)) ||
        (organizer && modal === 'cancel')) && (
        <Dialog
          title={
            modal === 'cancel'
              ? 'Stop collecting?'
              : modal === 'retry'
                ? 'Retry this order?'
                : v.eventId
                  ? 'Check in this ticket?'
                  : 'Confirm delivery?'
          }
          close={() => !busy && show('')}
        >
          <p>
            {modal === 'cancel'
              ? organizer
                ? 'Approve with the organizer wallet. Stopping cannot revoke existing signatures. Wait for a verified outcome before paying again.'
                : v.eventId
                  ? 'A stopped ticket hold cannot be restarted. Existing signatures cannot be revoked. Wait for payment confirmation before entry.'
                  : 'Stopping does not revoke existing signatures. Wait for a verified outcome before delivering the order or starting over.'
              : modal === 'retry'
                ? 'This creates a new attempt on the same order. Old links will stop working. A new split and fresh approvals are required.'
                : v.eventId
                  ? 'Check the order reference, then enter the buyer’s case-sensitive code. Each ticket can be used once.'
                  : 'Only confirm after you have actually delivered this order. This records delivery without fulfilling the order for you.'}
          </p>
          {modal === 'deliver' && v.eventId && (
            <label>
              Admission code
              <input
                autoComplete="off"
                placeholder={demo ? v.admission : undefined}
                value={admission}
                onChange={(e) => setAdmission(e.target.value)}
              />
            </label>
          )}
          {error && <div role="alert">{error}</div>}
          <button
            className="primary"
            disabled={disabled}
            onClick={() => update(modal)}
          >
            {modal === 'cancel'
              ? 'Stop collecting'
              : modal === 'retry'
                ? 'Start new attempt'
                : v.eventId
                  ? 'Confirm check-in'
                  : 'Confirm delivery'}
          </button>
        </Dialog>
      )}
    </div>
  )
}
