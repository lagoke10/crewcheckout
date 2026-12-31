import { useEffect, useRef, useState, type FormEvent } from 'react'
import { call, CheckoutError, money, short, units, type View } from './core'
import { authorized } from './identity'
import './tickets.css'

type Ticket = { order: View; token: string }

function blocked(order: View) {
  if (order.delivered) return 'Already checked in. Do not admit again.'
  if (order.uncertain || order.status === 'pending')
    return 'Payment is still being checked. Wait for confirmation.'
  if (order.status !== 'settled' || !order.ledger)
    return 'No confirmed payment. This ticket is not valid for entry.'
  if (order.refund?.status === 'ready' || order.refund?.status === 'pending')
    return 'Refund in progress. Wait for the result before entry.'
  if (units(order.refunded || '0') >= units(order.total))
    return 'Fully refunded. This ticket is no longer valid for entry.'
  return ''
}

export function CheckIn({
  addr,
  openWallet,
  eventId,
}: {
  addr: string
  openWallet: () => void
  eventId?: string
}) {
  const [reference, setReference] = useState('')
  const [code, setCode] = useState('')
  const [ticket, setTicket] = useState<Ticket>()
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [summary, setSummary] = useState<{
    title: string
    totalSold: number
    totalCheckedIn: number
  }>()
  const active = useRef(0)
  const order = ticket?.order
  const reason = order && blocked(order)

  useEffect(() => {
    if (!eventId) {
      setSummary(undefined)
      return
    }
    let live = true
    call('event', { id: eventId })
      .then((data) => {
        if (live && data?.stats)
          setSummary({
            title: data.title,
            totalSold: data.stats.totalSold ?? 0,
            totalCheckedIn: data.stats.totalCheckedIn ?? 0,
          })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [eventId, confirmed])

  function reset() {
    active.current += 1
    setTicket(undefined)
    setConfirmed(false)
    setError('')
    setCode('')
    setReference('')
    setBusy(false)
  }

  useEffect(() => {
    reset()
  }, [addr, eventId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!addr || busy || confirmed || reason) return
    const generation = active.current
    setBusy(true)
    setError('')
    try {
      if (!ticket) {
        const { id, admin } = await authorized(
          'recover',
          { merchant: addr, reference: reference.trim() },
          addr,
        )
        const view: View = await call('get', { id, token: admin })
        if (generation !== active.current) return
        if (
          view.id !== id ||
          view.me !== -1 ||
          view.merchant !== addr ||
          !view.eventId
        )
          throw Error(
            'This reference does not belong to a ticket from this wallet.',
          )
        if (eventId && view.eventId !== eventId)
          throw Error(
            'This ticket belongs to another event. Check the reference.',
          )
        setTicket({ order: view, token: admin })
      } else {
        const { id, reference, attempt } = ticket.order
        const result: View = await authorized(
          'deliver',
          {
            id,
            token: ticket.token,
            reference,
            attempt,
            admission: code.trim(),
          },
          addr,
        )
        if (generation !== active.current) return
        if (result.id !== id)
          throw Error(
            'Check-in was not confirmed. Look up the ticket again before entry.',
          )
        if (result.delivered) {
          setConfirmed(true)
        } else {
          setTicket({ order: result, token: ticket.token })
          setError(
            `Ticket checked in (${result.checkedInCount ?? 0} / ${result.ticketCount ?? 1}). Enter the next guest’s code.`,
          )
        }
      }
    } catch (err) {
      if (generation !== active.current) return
      if (
        ticket &&
        err instanceof CheckoutError &&
        err.message === 'Check the private admission code.'
      ) {
        setError(
          'Incorrect admission code. Check uppercase and lowercase letters and try again.',
        )
      } else {
        // A failed response can follow a committed admission. Re-read before retrying.
        if (ticket) setTicket(undefined)
        setError(
          err instanceof Error
            ? err.message
            : 'Check the ticket reference and try again.',
        )
      }
    } finally {
      if (generation === active.current) {
        setCode('')
        setBusy(false)
      }
    }
  }

  return (
    <section className="orders tickets">
      <div>
        <a className="text violet" href="#tickets">
          Back to tickets
        </a>
        <h1>Ticket check-in</h1>
        <p>
          Verify the event and the buyer’s private code. Only admit one person
          after check-in succeeds.
        </p>
        {summary && (
          <p className="ticketProgress">
            <strong>{summary.title}</strong> · Checked in{' '}
            {summary.totalCheckedIn} / {summary.totalSold} sold
          </p>
        )}
      </div>
      {!addr ? (
        <div
          className="card"
          style={{ display: 'grid', gap: 14, justifyItems: 'start' }}
        >
          <p style={{ margin: 0 }}>
            Connect your event organizer wallet (Passkey or Varial) to verify
            tickets and record check-ins.
          </p>
          <button className="primary" onClick={openWallet}>
            Connect merchant wallet
          </button>
        </div>
      ) : (
        <form className="card ticketLink" onSubmit={submit}>
          <small>Merchant · {short(addr)} · Testnet</small>
          {!order ? (
            <>
              <label>
                Ticket reference
                <input
                  required
                  maxLength={64}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy || !reference.trim()}>
                {busy ? 'Verifying wallet…' : 'Find ticket'}
              </button>
            </>
          ) : (
            <>
              <h2>{order.title}</h2>
              <p>
                {order.eventDate} {order.eventTime} {order.timeZone} ·{' '}
                {order.venue}
              </p>
              <small>
                {order.reference} · {money(order.total)} USDC
              </small>
              {confirmed ? (
                <strong role="status" className="ticketSuccess">
                  Checked in · Admit one
                </strong>
              ) : reason ? (
                <p role="alert" className="ticketError">
                  {reason}
                </p>
              ) : (
                <>
                  <label>
                    Admission code
                    <input
                      required
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      disabled={busy}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                  <small>
                    The code is case-sensitive and can be used once.
                  </small>
                  <button className="primary" disabled={busy || !code.trim()}>
                    {busy ? 'Confirming check-in…' : 'Check in ticket'}
                  </button>
                </>
              )}
              <button
                type="button"
                className="sub"
                disabled={busy}
                onClick={reset}
              >
                Next ticket
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="ticketError">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  )
}
