import { useEffect, useRef, useState, type FormEvent } from 'react'
import { authorized } from './identity'
import { call, short, money, units, decimal, CheckoutError } from './core'
import { Dialog } from './ui'
import { ticketSchedule } from '../service/ticket-time.mjs'
import './tickets.css'

type Props = {
  addr: string
  openWallet: () => void
  id?: string
  browse?: boolean
}
type Tier = {
  name: string
  capacity: number
  price: string
  available: number
  held?: number
  sold?: number
  checkedIn?: number
  refunded?: number
  grossUsdc?: string
}
type EventStats = {
  totalCapacity: number
  totalAvailable: number
  totalHeld: number
  totalSold: number
  totalCheckedIn?: number
  totalRefunded?: number
  grossUsdc?: string
}
type Listing = {
  id: string
  title: string
  seller: string
  merchant?: string
  venue: string
  eventDate: string
  eventTime?: string
  timeZone?: string
  salesCloseAt?: number
  startsAt?: number
  serverTime?: number
  support: string
  description?: string
  imageUrl?: string
  listed?: boolean
  tiers: Tier[]
  stats?: EventStats
  closed: boolean
}
type DraftTier = { key: string; name: string; price: string; capacity: string }

const request = () => crypto.randomUUID().replaceAll('-', '')
const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Please try again.'
const todayDate = () => {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
const nowLocalInput = () => {
  const d = new Date()
  return (
    todayDate() +
    'T' +
    String(d.getHours()).padStart(2, '0') +
    ':' +
    String(d.getMinutes()).padStart(2, '0')
  )
}
const isValidPrice = (raw: string) => {
  const trimmed = raw.trim()
  if (!/^\d+(\.\d{1,7})?$/.test(trimmed)) return false
  try {
    return units(trimmed) > 0n
  } catch {
    return false
  }
}
const newTier = (name = ''): DraftTier => ({
  key: request(),
  name,
  price: '',
  capacity: '20',
})

function when(event: Listing) {
  return [event.eventDate, event.eventTime, event.timeZone]
    .filter(Boolean)
    .join(' ')
}
function cutoff(event: Listing) {
  if (!event.salesCloseAt || !event.timeZone)
    return 'Sales paused. This listing has no confirmed start time.'
  return (
    'Sales close ' +
    new Date(event.salesCloseAt * 1000).toLocaleString('en-GB', {
      timeZone: event.timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }) +
    ' (' +
    event.timeZone +
    ').'
  )
}
function statusBadge(event: Listing) {
  if (!event.salesCloseAt) return { label: 'Paused', cls: 'closed' }
  if (event.closed) return { label: 'Sales closed', cls: 'closed' }
  const s = event.stats
  if (s && s.totalAvailable === 0) {
    if (s.totalHeld > 0) return { label: 'All held', cls: 'held' }
    return { label: 'Sold out', cls: 'soldout' }
  }
  return { label: 'Live', cls: '' }
}
function downloadCalendar(event: Listing) {
  const start = event.startsAt ? new Date(event.startsAt * 1000) : null
  if (!start) return
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z')
  const end = new Date(start.getTime() + 2 * 3600 * 1000)
  const esc = (s: string) =>
    s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
  const url =
    typeof window !== 'undefined'
      ? window.location.href.split('#')[0] + '#event/' + event.id
      : ''
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CrewCheckout//Tickets//EN',
    'BEGIN:VEVENT',
    'UID:' + event.id + '@crewcheckout',
    'DTSTAMP:' + fmt(new Date()),
    'DTSTART:' + fmt(start),
    'DTEND:' + fmt(end),
    'SUMMARY:' + esc(event.title),
    'LOCATION:' + esc(event.venue),
    'DESCRIPTION:' +
      esc((event.description ? event.description + '\n' : '') + url),
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.ics'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function ScheduleFields({
  eventDate,
  eventTime,
  timeZone,
  salesClose,
  onChange,
}: {
  eventDate: string
  eventTime: string
  timeZone: string
  salesClose: string
  onChange: (patch: {
    eventDate?: string
    eventTime?: string
    timeZone?: string
    salesClose?: string
  }) => void
}) {
  const [options, update] = useState(['UTC'])
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const names = Intl.supportedValuesOf?.('timeZone') || []
    update(Array.from(new Set([zone, 'UTC', 'Africa/Lagos', ...names])))
    if (!timeZone) onChange({ timeZone: zone })
  }, [])
  return (
    <>
      <div className="pair">
        <label>
          Event date
          <input
            required
            type="date"
            name="eventDate"
            min={todayDate()}
            value={eventDate}
            onChange={(e) => onChange({ eventDate: e.target.value })}
          />
        </label>
        <label>
          Start time
          <input
            required
            type="time"
            name="eventTime"
            value={eventTime}
            onChange={(e) => onChange({ eventTime: e.target.value })}
          />
        </label>
      </div>
      <label>
        Venue time zone
        <select
          name="timeZone"
          value={timeZone || 'UTC'}
          onChange={(e) => onChange({ timeZone: e.target.value })}
        >
          {options.map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </select>
      </label>
      <label>
        Close sales earlier (optional)
        <input
          type="datetime-local"
          name="salesClose"
          min={nowLocalInput()}
          value={salesClose}
          onChange={(e) => onChange({ salesClose: e.target.value })}
        />
        <small>
          Sales close 15 minutes before the start unless you choose an earlier
          time. Both times use the venue time zone.
        </small>
      </label>
    </>
  )
}

function LinkCard({ event }: { event: Listing }) {
  const url =
    (typeof window !== 'undefined' ? window.location.href.split('#')[0] : '') +
    '#event/' +
    event.id
  const [copied, set] = useState(false)
  const badge = statusBadge(event)
  const s = event.stats
  const soldPct =
    s && s.totalCapacity ? (s.totalSold / s.totalCapacity) * 100 : 0
  const heldPct =
    s && s.totalCapacity ? (s.totalHeld / s.totalCapacity) * 100 : 0

  return (
    <div className="card ticketLink">
      <div className="eventCardHead">
        {event.imageUrl && (
          <img
            className="ticketThumb"
            src={event.imageUrl}
            alt={event.title}
          />
        )}
        <div>
          <span className={'ticketBadge ' + badge.cls}>{badge.label}</span>{' '}
          {event.listed === false && (
            <span className="ticketBadge closed">Unlisted</span>
          )}
          <h2>{event.title}</h2>
          <p>
            {when(event)} · {event.venue}
          </p>
        </div>
      </div>

      {s && (
        <>
          <div
            className="ticketMeter"
            role="img"
            aria-label={`${s.totalSold} sold, ${s.totalHeld} held of ${s.totalCapacity} tickets`}
          >
            <div className="sold" style={{ width: soldPct + '%' }} />
            <div className="held" style={{ width: heldPct + '%' }} />
          </div>
          <div className="ticketStats">
            <div>
              <strong>{s.totalSold}</strong>
              <small>Sold</small>
            </div>
            <div>
              <strong>{s.totalHeld}</strong>
              <small>Held</small>
            </div>
            <div>
              <strong>{s.totalAvailable}</strong>
              <small>Left</small>
            </div>
            <div>
              <strong>{s.totalCheckedIn ?? 0}</strong>
              <small>Checked in</small>
            </div>
            <div>
              <strong>{s.totalRefunded ?? 0}</strong>
              <small>Refunded</small>
            </div>
            <div>
              <strong>{s.grossUsdc ? money(s.grossUsdc) : '0.00'}</strong>
              <small>USDC sold</small>
            </div>
          </div>
        </>
      )}

      <details>
        <summary>Ticket breakdown ({event.tiers.length} types)</summary>
        <table className="tierTable">
          <thead>
            <tr>
              <th>Type</th>
              <th>Price</th>
              <th>Sold</th>
              <th>Held</th>
              <th>Left</th>
              <th>Checked in</th>
            </tr>
          </thead>
          <tbody>
            {event.tiers.map((t, idx) => (
              <tr key={idx}>
                <td>{t.name}</td>
                <td>{money(t.price)} USDC</td>
                <td>
                  {t.sold ?? 0} / {t.capacity}
                </td>
                <td>{t.held ?? 0}</td>
                <td>{t.available}</td>
                <td>{t.checkedIn ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {!event.salesCloseAt && (
        <p>
          Sales paused. Publish a new event with the exact start time. Allow for
          existing orders when setting capacity.
        </p>
      )}
      <input
        readOnly
        aria-label="Public event link"
        onFocus={(e) => e.target.select()}
        value={url}
      />
      <div className="ticketActions">
        <button
          className="sub"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              set(true)
            } catch {
              set(false)
            }
          }}
        >
          {copied ? 'Copied' : 'Copy event link'}
        </button>
        <a className="primary" href={url}>
          View tickets
        </a>
        <a className="text" href={'#checkin/' + event.id}>
          Check in guests →
        </a>
        <a className="text" href="/developers#events">
          Embed button →
        </a>
      </div>
    </div>
  )
}

function BrowseEvents() {
  const [events, setEvents] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [applied, setApplied] = useState('')
  const [hasMore, setHasMore] = useState(false)

  async function load(offset = 0, search = applied) {
    setLoading(true)
    setError('')
    try {
      const result = await call('publicEvents', { offset, query: search })
      setEvents((old) =>
        offset
          ? [
              ...new Map(
                [...old, ...(result.events as Listing[])].map((r) => [r.id, r]),
              ).values(),
            ]
          : result.events,
      )
      setHasMore(!!result.hasMore)
    } catch (e) {
      setError(message(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(0, applied)
  }, [applied])

  return (
    <section className="orders tickets">
      <div className="intro sellerIntro">
        <div className="eyebrow">Event tickets · Testnet</div>
        <h1>Browse events</h1>
        <p>
          Pick an event to reserve a ticket and pay in full or split with
          friends.
        </p>
      </div>
      <div className="ticketActions">
        <a className="sub" href="#tickets">
          Sell tickets →
        </a>
        <form
          style={{ display: 'flex', gap: 8, flex: '1 1 240px' }}
          onSubmit={(e) => {
            e.preventDefault()
            setApplied(query.trim())
          }}
        >
          <input
            aria-label="Search events"
            placeholder="Search title, venue, or organizer"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1 }}
          />
          <button className="sub" type="submit">
            Search
          </button>
        </form>
      </div>
      {error && (
        <p role="alert" className="ticketError">
          {error}
        </p>
      )}
      {loading && events.length === 0 ? (
        <div className="card" style={{ marginTop: 16 }}>
          Loading upcoming events…
        </div>
      ) : events.length === 0 ? (
        <div className="card" style={{ marginTop: 16, display: 'grid', gap: 10 }}>
          <strong>No public events listed yet</strong>
          <p style={{ margin: 0 }}>
            Publish an event with “List on Browse Events” enabled, or open a
            direct event link shared by an organizer.
          </p>
          <a className="primary" href="#tickets" style={{ justifySelf: 'start' }}>
            Create an event
          </a>
        </div>
      ) : (
        <div className="eventGrid">
          {events.map((ev) => {
            const badge = statusBadge(ev)
            const lowest = ev.tiers.reduce(
              (min, t) => (units(t.price) < units(min) ? t.price : min),
              ev.tiers[0]?.price || '0',
            )
            return (
              <a
                className="eventBrowseCard"
                key={ev.id}
                href={'#event/' + ev.id}
              >
                {ev.imageUrl && <img src={ev.imageUrl} alt={ev.title} />}
                <div>
                  <span className={'ticketBadge ' + badge.cls}>
                    {badge.label}
                  </span>
                </div>
                <h3>{ev.title}</h3>
                <p>
                  {when(ev)} · {ev.venue}
                </p>
                <p>
                  From <strong>{money(lowest)} USDC</strong> ·{' '}
                  {ev.stats
                    ? ev.stats.totalAvailable + ' left'
                    : ev.tiers.length + ' tiers'}
                </p>
              </a>
            )
          })}
        </div>
      )}
      {hasMore && (
        <button
          className="sub"
          style={{ marginTop: 16 }}
          disabled={loading}
          onClick={() => void load(events.length, applied)}
        >
          Load more events
        </button>
      )}
    </section>
  )
}

export function Tickets({ addr, openWallet, id, browse }: Props) {
  const [busy, wait] = useState(false),
    [error, warn] = useState('')
  const [tab, setTab] = useState<'events' | 'create'>('events')
  const [events, save] = useState<Listing[]>([]),
    [loadedAddr, setLoadedAddr] = useState(''),
    [more, show] = useState(false),
    [event, set] = useState<Listing>(),
    [loadingEvent, setLoadingEvent] = useState(!!id)
  const [chosen, pick] = useState(0),
    [qty, setQty] = useState(1),
    [version, refresh] = useState(0),
    [published, finish] = useState(false)

  // Controlled create-event form state
  const [seller, setSeller] = useState('')
  const [title, setTitle] = useState('')
  const [venue, setVenue] = useState('')
  const [support, setSupport] = useState('')
  const [description, setDescription] = useState('')
  const [listed, setListed] = useState(true)
  const [schedule, setSchedule] = useState({
    eventDate: '',
    eventTime: '',
    timeZone: '',
    salesClose: '',
  })
  const [tiers, setTiers] = useState<DraftTier[]>([newTier('Regular')])
  const [imageUrl, setImageUrl] = useState('')
  const [imageUploading, setImageUploading] = useState(false)
  const [imageEnabled, setImageEnabled] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)

  const previous = useRef({ key: '', requestId: '' })
  function requestId(key: string) {
    if (previous.current.key !== key)
      previous.current = { key, requestId: request() }
    return previous.current.requestId
  }

  useEffect(() => {
    fetch('/api/event-image?status=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info?.enabled) setImageEnabled(true)
      })
      .catch(() => {})
  }, [])

  // Reset per-wallet errors and retry keys on #event/<id> wallet switch.
  useEffect(() => {
    previous.current = { key: '', requestId: '' }
    warn('')
    markEnded(false)
  }, [addr, id])

  useEffect(() => {
    if (!id) return
    let active = true
    setLoadingEvent(true)
    call('event', { id })
      .then((data) => {
        if (active) {
          set(data)
          pick(
            Math.max(
              0,
              data.tiers.findIndex((t: Tier) => t.available > 0),
            ),
          )
          warn('')
        }
      })
      .catch((e) => {
        if (active) warn(message(e))
      })
      .finally(() => {
        if (active) setLoadingEvent(false)
      })
    return () => {
      active = false
    }
  }, [id, version])

  useEffect(() => {
    if (!event || event.closed || !event.serverTime || !event.salesCloseAt)
      return
    const ms = (event.salesCloseAt - event.serverTime) * 1000
    if (ms > 2147483647) return
    const timer = setTimeout(
      () => set({ ...event, closed: true }),
      Math.max(0, ms),
    )
    return () => clearTimeout(timer)
  }, [event])

  async function run(fn: () => Promise<void>) {
    if (busy) return
    if (!addr) return openWallet()
    wait(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn(message(e))
    } finally {
      wait(false)
    }
  }

  async function loadMyEvents(offset = 0, useSessionOnly = false) {
    if (!addr) return
    try {
      const result = useSessionOnly
        ? await call('myEvents', { merchant: addr, offset })
        : await authorized('myEvents', { merchant: addr, offset }, addr)
      save((old) =>
        offset
          ? [
              ...new Map(
                [...old, ...(result.events as Listing[])].map((row) => [
                  row.id,
                  row,
                ]),
              ).values(),
            ]
          : result.events,
      )
      setLoadedAddr(addr)
      show(!!result.hasMore)
      if (!offset && result.events.length === 0) setTab('create')
    } catch (e) {
      if (!useSessionOnly) warn(message(e))
    }
  }

  // Silently try session-backed auto-load when wallet is connected.
  useEffect(() => {
    if (id || browse || !addr || loadedAddr === addr) return
    void loadMyEvents(0, true)
  }, [addr, id, browse, loadedAddr])

  async function uploadImage(file: File) {
    warn('')
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      warn('Choose a PNG, JPEG, or WebP image.')
      return
    }
    if (file.size > 1024 * 1024) {
      warn('Cover image must be 1 MB or smaller.')
      return
    }
    setImageUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/event-image', { method: 'POST', body: form })
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body?.url)
        throw Error(body?.error || 'Could not upload cover image.')
      setImageUrl(body.url)
    } catch (e) {
      warn(message(e))
    } finally {
      setImageUploading(false)
    }
  }

  function validateDraft() {
    if (!seller.trim() || !title.trim() || !venue.trim() || !support.trim())
      throw Error('Fill in organizer, event name, venue, and support contact.')
    if (!schedule.eventDate || !schedule.eventTime)
      throw Error('Choose an event date and start time.')
    const { salesCloseAt } = ticketSchedule(schedule)
    if (salesCloseAt <= Date.now() / 1000)
      throw Error('Choose a future sales deadline and event start time.')
    if (tiers.length < 1 || tiers.length > 5)
      throw Error('Add between 1 and 5 ticket types.')
    const seenNames = new Set<string>()
    for (const t of tiers) {
      const name = t.name.trim()
      if (!name) throw Error('Enter a name for every ticket type.')
      if (seenNames.has(name.toLowerCase()))
        throw Error('Give each ticket type a different name.')
      seenNames.add(name.toLowerCase())
      if (!isValidPrice(t.price))
        throw Error(
          `Enter a valid positive USDC price for "${name}" (up to 7 decimals).`,
        )
      const cap = Number(t.capacity)
      if (!Number.isInteger(cap) || cap < 1 || cap > 100)
        throw Error(`Quantity for "${name}" must be a whole number from 1 to 100.`)
    }
    return {
      merchant: addr,
      seller: seller.trim(),
      title: title.trim(),
      venue: venue.trim(),
      support: support.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      listed,
      ...(imageUrl ? { imageUrl } : {}),
      eventDate: schedule.eventDate,
      eventTime: schedule.eventTime,
      timeZone: schedule.timeZone || 'UTC',
      salesClose: schedule.salesClose,
      tiers: tiers.map((t) => ({
        name: t.name.trim(),
        price: t.price.trim(),
        capacity: Number(t.capacity),
      })),
    }
  }

  function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void run(async () => {
      const details = validateDraft()
      const { id: createdId } = await authorized(
        'publishEvent',
        { ...details, requestId: requestId(JSON.stringify(details)) },
        addr,
      )
      const created = await call('event', { id: createdId })
      save((old) => [created, ...old.filter((x) => x.id !== created.id)])
      setLoadedAddr(addr)
      finish(true)
      setTab('events')
    })
  }

  const totalCapacity = tiers.reduce((sum, t) => {
    const n = Number(t.capacity)
    return sum + (Number.isInteger(n) && n > 0 ? n : 0)
  }, 0)
  const maxRevenue = tiers.reduce((sum, t) => {
    const n = Number(t.capacity)
    if (!Number.isInteger(n) || n <= 0 || !isValidPrice(t.price)) return sum
    return sum + units(t.price.trim()) * BigInt(n)
  }, 0n)

  const [links, restore] = useState<
    Array<{
      id: string
      leader: string
      title: string
      reference: string
      status: string
    }>
  >([])
  const [owner, identify] = useState('')
  function recover() {
    void run(async () => {
      const result = await authorized('myTickets', { id, buyer: addr }, addr)
      identify(addr)
      restore(result.links)
      if (!result.links.length)
        warn('No active or paid tickets for this wallet at this event.')
    })
  }
  const [ended, markEnded] = useState(false)
  const selectedTier = event?.tiers[chosen]
  const maxQty = Math.min(10, selectedTier?.available ?? 0)
  useEffect(() => {
    if (maxQty > 0 && qty > maxQty) setQty(maxQty)
    if (qty < 1) setQty(1)
  }, [maxQty, qty])
  function reserve() {
    void run(async () => {
      markEnded(false)
      const count = Math.max(1, Math.min(maxQty || 1, qty))
      const order = await authorized(
        'reserveTicket',
        {
          buyer: addr,
          id,
          tier: chosen,
          quantity: count,
          requestId: requestId(id + '-' + chosen + '-' + count + '-' + addr),
        },
        addr,
      ).catch((error) => {
        if (error instanceof CheckoutError && error.status === 410) {
          previous.current.key = ''
          markEnded(true)
        }
        throw error
      })
      location.hash = 'lead/' + order.id + '/' + order.leader
    })
  }

  const notice = error && (
    <p role="alert" className="ticketError">
      {error}
    </p>
  )

  if (browse) return <BrowseEvents />

  if (id)
    return (
      <section className="orders tickets">
        <a className="text violet" href="#events">
          ← Browse all events
        </a>
        <div className="intro sellerIntro">
          <div className="eyebrow">Event tickets · Testnet</div>
          <h1>{event?.title || (loadingEvent ? 'Loading event…' : 'Event tickets')}</h1>
          {event && (
            <p>
              {when(event)} · {event.venue}
            </p>
          )}
        </div>
        {loadingEvent && !event && (
          <div className="card">Loading event details and ticket counts…</div>
        )}
        {event && (
          <div className="card invoiceForm">
            {event.imageUrl && (
              <img
                className="ticketCover"
                src={event.imageUrl}
                alt={event.title}
              />
            )}
            <div>
              <strong>{event.seller}</strong>
              {event.description && (
                <p style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>
                  {event.description}
                </p>
              )}
              <p>
                Confirm the organizer’s wallet before paying. Anyone can publish
                an event.
              </p>
              <code>{event.merchant}</code>
            </div>
            {event.tiers.map((t, i) => {
              const held = t.held ?? 0
              const unavailableLabel =
                held > 0
                  ? held + ' held (may reopen in 15 min)'
                  : 'Sold out'
              return (
                <button
                  key={i}
                  className="ticketChoice"
                  aria-pressed={chosen === i}
                  disabled={busy || event.closed || !t.available}
                  onClick={() => {
                    pick(i)
                    setQty((old) => Math.max(1, Math.min(10, t.available, old)))
                  }}
                >
                  <span>
                    <strong>{t.name}</strong>
                    <small>
                      {t.available
                        ? t.available + ' available' + (held ? ` · ${held} held` : '')
                        : unavailableLabel}
                    </small>
                  </span>
                  <strong>{money(t.price)} USDC</strong>
                </button>
              )
            })}
            {selectedTier && selectedTier.available > 0 && !event.closed && (
              <div className="qtyRow">
                <div>
                  <strong>Quantity</strong>
                  <small>Up to {maxQty} per checkout</small>
                </div>
                <div className="qtyControls">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={busy || qty <= 1}
                    onClick={() => setQty((n) => Math.max(1, n - 1))}
                  >
                    −
                  </button>
                  <input
                    aria-label="Ticket quantity"
                    type="number"
                    min={1}
                    max={maxQty}
                    step={1}
                    inputMode="numeric"
                    value={qty}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      if (Number.isInteger(v))
                        setQty(Math.max(1, Math.min(maxQty, v)))
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={busy || qty >= maxQty}
                    onClick={() => setQty((n) => Math.min(maxQty, n + 1))}
                  >
                    +
                  </button>
                </div>
                <strong className="qtyTotal">
                  {money(decimal(units(selectedTier.price) * BigInt(qty)))} USDC
                </strong>
              </div>
            )}
            <p>
              Each ticket issues its own private entry code (1 code = 1
              admission). Hold for 15 minutes, then pay in full or split with
              friends.
            </p>
            <div className="ticketActions">
              {event.closed ? (
                <strong>Sales closed</strong>
              ) : (
                <button
                  className="primary"
                  disabled={busy || !event.tiers[chosen]?.available}
                  onClick={reserve}
                >
                  {busy
                    ? 'Check your wallet…'
                    : !addr
                      ? 'Connect wallet'
                      : ended
                        ? 'Start a new hold'
                        : qty > 1
                          ? `Hold ${qty} tickets`
                          : 'Hold ticket'}
                </button>
              )}
              {event.startsAt && (
                <button
                  type="button"
                  className="sub"
                  onClick={() => downloadCalendar(event)}
                >
                  Add to calendar (.ics)
                </button>
              )}
            </div>
            <p>
              {cutoff(event)} Contact the organizer for cancellations or refunds
              · {event.support}
            </p>
          </div>
        )}
        {event && (
          <>
            <button className="sub" disabled={busy} onClick={recover}>
              {addr ? 'Find my tickets' : 'Connect to find my tickets'}
            </button>
            {addr === owner &&
              links.map((link) => (
                <a
                  className="card ticketLink"
                  key={link.id}
                  href={'#lead/' + link.id + '/' + link.leader}
                >
                  {link.title} · {link.status}
                  <small>{link.reference}</small>Open private checkout →
                </a>
              ))}
          </>
        )}
        {notice}
        <button
          className="text"
          disabled={busy}
          onClick={() => refresh(version + 1)}
        >
          Refresh availability
        </button>
      </section>
    )

  return (
    <section className="orders tickets">
      <div className="intro sellerIntro">
        <div className="eyebrow">Ticket sales · Testnet</div>
        <h1>{published ? 'Your event is ready' : 'Event tickets'}</h1>
        <p>
          {published
            ? 'Share this public link. Each buyer gets a separate private checkout.'
            : 'Track remaining tickets, publish new events, or check guests in.'}
        </p>
      </div>

      {!addr ? (
        <div
          className="card"
          style={{ display: 'grid', gap: 14, justifyItems: 'start' }}
        >
          <p style={{ margin: 0 }}>
            Connect a Passkey or Varial wallet on Testnet to publish events or
            view your ticket listings.
          </p>
          <button className="primary" onClick={openWallet}>
            Connect wallet
          </button>
          <div className="ticketActions">
            <a href="#events" className="text">
              Browse events →
            </a>
            <a href="#checkin" className="text">
              Check in by ticket reference →
            </a>
          </div>
        </div>
      ) : (
        <>
          <div className="ticketTabs" role="tablist" aria-label="Ticket tools">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'events'}
              onClick={() => {
                finish(false)
                setTab('events')
              }}
            >
              My events{events.length ? ` (${events.length})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'create'}
              onClick={() => {
                finish(false)
                setTab('create')
              }}
            >
              Create event
            </button>
            <a href="#events">Browse events</a>
            <a href="#checkin">Check in</a>
          </div>

          {tab === 'events' ? (
            <>
              <div className="ticketActions" style={{ marginBottom: 12 }}>
                <button
                  className="sub"
                  disabled={busy}
                  onClick={() => void run(() => loadMyEvents(0, false))}
                >
                  {loadedAddr === addr
                    ? 'Refresh inventory'
                    : 'Verify & load my events'}
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    finish(false)
                    setTab('create')
                  }}
                >
                  + New event
                </button>
              </div>
              {published && (
                <p className="ticketSuccess">
                  Event published! Share the link below or open Check in guests
                  on event day.
                </p>
              )}
              {events.length === 0 ? (
                <div className="card">
                  <p style={{ margin: 0 }}>
                    {loadedAddr === addr
                      ? 'No events published yet for this wallet.'
                      : 'Verify your wallet once to load all your events and live ticket counts.'}
                  </p>
                </div>
              ) : (
                events.map((ev) => <LinkCard event={ev} key={ev.id} />)
              )}
              {more && (
                <button
                  className="text"
                  disabled={busy}
                  onClick={() =>
                    void run(() => loadMyEvents(events.length, false))
                  }
                >
                  Load older events
                </button>
              )}
            </>
          ) : (
            <form className="card invoiceForm" onSubmit={publish}>
              <label>
                Organizer
                <input
                  required
                  name="seller"
                  maxLength={60}
                  value={seller}
                  onChange={(e) => setSeller(e.target.value)}
                />
              </label>
              <label>
                Event name
                <input
                  required
                  name="title"
                  maxLength={60}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label>
                Venue
                <input
                  required
                  name="venue"
                  placeholder="Example · Lagos City Hall"
                  maxLength={80}
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                />
              </label>
              <label>
                Event description (optional)
                <textarea
                  maxLength={600}
                  placeholder="Share schedule, dress code, or entry notes for buyers."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <small>{description.length} / 600</small>
              </label>
              <div className="uploadRow">
                <label>
                  Cover image (optional · PNG, JPEG, or WebP · max 1 MB)
                  {imageEnabled ? (
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={imageUploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void uploadImage(f)
                      }}
                    />
                  ) : (
                    <small>
                      Image upload is unavailable on this deployment (configure
                      BLOB_READ_WRITE_TOKEN on Vercel).
                    </small>
                  )}
                </label>
                {imageUploading && <small>Uploading image…</small>}
                {imageUrl && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <img
                      className="ticketCover"
                      src={imageUrl}
                      alt="Event cover preview"
                    />
                    <button
                      type="button"
                      className="text"
                      onClick={() => setImageUrl('')}
                    >
                      Remove cover image
                    </button>
                  </div>
                )}
              </div>
              <ScheduleFields
                eventDate={schedule.eventDate}
                eventTime={schedule.eventTime}
                timeZone={schedule.timeZone}
                salesClose={schedule.salesClose}
                onChange={(patch) =>
                  setSchedule((prev) => ({ ...prev, ...patch }))
                }
              />
              <label>
                Public support contact
                <input
                  required
                  name="support"
                  maxLength={120}
                  placeholder="Email or phone number"
                  value={support}
                  onChange={(e) => setSupport(e.target.value)}
                />
              </label>

              {tiers.map((tier, i) => (
                <div key={tier.key} className="ticketTier">
                  <div className="spread">
                    <strong>Ticket type {i + 1}</strong>
                    {tiers.length > 1 && (
                      <button
                        type="button"
                        className="text"
                        onClick={() =>
                          setTiers((old) =>
                            old.filter((item) => item.key !== tier.key),
                          )
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <label>
                    Name
                    <input
                      required
                      maxLength={32}
                      placeholder={i ? 'VIP' : 'Regular'}
                      value={tier.name}
                      onChange={(e) =>
                        setTiers((old) =>
                          old.map((item) =>
                            item.key === tier.key
                              ? { ...item, name: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <div className="pair">
                    <label>
                      Price (USDC)
                      <input
                        required
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="10.00"
                        value={tier.price}
                        onChange={(e) =>
                          setTiers((old) =>
                            old.map((item) =>
                              item.key === tier.key
                                ? { ...item, price: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      Quantity
                      <input
                        required
                        type="number"
                        min="1"
                        max="100"
                        step="1"
                        inputMode="numeric"
                        value={tier.capacity}
                        onChange={(e) =>
                          setTiers((old) =>
                            old.map((item) =>
                              item.key === tier.key
                                ? { ...item, capacity: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              ))}

              {tiers.length < 5 && (
                <button
                  type="button"
                  className="text"
                  onClick={() => setTiers((old) => [...old, newTier()])}
                >
                  + Add ticket type
                </button>
              )}

              <div className="tierSummary">
                <span>
                  Total tickets: <strong>{totalCapacity}</strong>
                </span>
                <span>
                  Max revenue: <strong>{money(decimal(maxRevenue))} USDC</strong>
                </span>
              </div>

              <label className="checkRow">
                <input
                  type="checkbox"
                  checked={listed}
                  onChange={(e) => setListed(e.target.checked)}
                />
                List this event on Browse Events (#events)
              </label>

              <p>
                Check details before publishing. Prices and quantities are
                fixed. Payments go to {short(addr)}.
              </p>
              <div className="ticketActions">
                <button
                  type="button"
                  className="sub"
                  onClick={() => {
                    warn('')
                    try {
                      validateDraft()
                      setPreviewOpen(true)
                    } catch (err) {
                      warn(message(err))
                    }
                  }}
                >
                  Preview buyer page
                </button>
                <button className="primary" disabled={busy || imageUploading}>
                  {busy ? 'Check your wallet…' : 'Publish event'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
      {notice}
      {previewOpen && (
        <Dialog title="Buyer page preview" close={() => setPreviewOpen(false)}>
          <div style={{ display: 'grid', gap: 12 }}>
            {imageUrl && (
              <img className="ticketCover" src={imageUrl} alt={title} />
            )}
            <h2 style={{ margin: 0 }}>{title || 'Event title'}</h2>
            <p style={{ margin: 0 }}>
              {schedule.eventDate} {schedule.eventTime}{' '}
              {schedule.timeZone || 'UTC'} · {venue}
            </p>
            {description && (
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{description}</p>
            )}
            {tiers.map((t) => (
              <div key={t.key} className="ticketChoice">
                <span>
                  <strong>{t.name || 'Ticket'}</strong>
                  <small>{t.capacity} available</small>
                </span>
                <strong>{isValidPrice(t.price) ? money(t.price) : '0.00'} USDC</strong>
              </div>
            ))}
            <button className="primary" onClick={() => setPreviewOpen(false)}>
              Back to editor
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
