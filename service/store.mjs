// A single, private SQLite store for the local testnet pilot. No client-provided
// receipt, transaction body, signer field, or status can advance an invoice.
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DatabaseSync as SnapshotDatabase } from '../edge/database.mjs'
import { StrKey } from '@stellar/stellar-sdk'
import { refundUnits } from '../prototype/refund-plan.mjs'
import { units, combine, verifyReply } from '../prototype/signatures.mjs'
import { ticketSchedule, holdSeconds } from './ticket-time.mjs'
import { personalContext, personalOwner } from './checkout-context.mjs'
import { getNetwork } from './network.mjs'

const secret = () => randomBytes(24).toString('base64url')
const digest = (s) => createHash('sha256').update(s).digest('hex')
const matches = (hex, hash) =>
  timingSafeEqual(Buffer.from(hex, 'hex'), Buffer.from(hash, 'hex'))
const validKey = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{32}$/.test(s)
const invite = (admin, i, generation = 0) =>
  createHmac('sha256', admin)
    .update('crew-slot-' + i + (generation ? '-' + generation : ''))
    .digest('base64url')
    .slice(0, 32)
const check = (ok, message, status = 400) => {
  if (!ok)
    throw Object.assign(new Error(message), {
      publicMessage: message,
      httpStatus: status,
    })
}
function label(value, max, field) {
  check(
    typeof value === 'string' &&
      value.trim() &&
      value.trim().length <= max &&
      !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value),
    'Check the ' + field + '.',
  )
  return value.trim()
}
function amount(value) {
  try {
    return units(value)
  } catch {
    check(false, 'Use a positive amount with at most seven decimal places.')
  }
}
function wallet(value) {
  check(
    typeof value === 'string' &&
      value.length === 56 &&
      StrKey.isValidEd25519PublicKey(value),
    'Enter a valid Stellar public address starting with G.',
  )
  return value
}
// Only authenticated orders reach the shared issue path. The owner
// credential is derived from an installation key, never from a public address.
const canonical = (s) =>
  label(s, 64, 'order reference').normalize('NFKC').trim().toLowerCase()
const leaderKey = (admin, attempt) => invite(admin, 'leader-' + attempt)
function installationKey(file, hasOrders) {
  if (file?.data) return Buffer.from(file.key, 'hex')
  if (file === ':memory:') return randomBytes(32)
  const path = file + '.order-key'
  if (!hasOrders) {
    try {
      writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
  // Do not silently mint a new key on restart or after a partial restore.
  const bytes = readFileSync(path)
  if (bytes.length !== 32) throw Error('Restore the original order key.')
  return bytes
}
function saleDetails(payload) {
  const values = {}
  for (const [field, limit] of Object.entries({
    eventDate: 32,
    quantity: 3,
    delivery: 120,
    support: 120,
    policy: 120,
  })) {
    if (payload[field] === '' || payload[field] === undefined) continue
    values[field] = label(payload[field], limit, field)
  }
  if (values.quantity)
    check(
      /^[1-9]\d{0,2}$/.test(values.quantity),
      'Enter a quantity from 1 to 999.',
    )
  if (values.eventDate) {
    const time = Date.parse(values.eventDate + 'T00:00:00Z')
    check(
      /^\d{4}-\d{2}-\d{2}$/.test(values.eventDate) &&
        Number.isFinite(time) &&
        new Date(time).toISOString().slice(0, 10) === values.eventDate,
      'Enter a valid event date.',
    )
  }
  return values
}
function validate(payload, now) {
  const { total, minutes, shares } = payload
  check(
    Array.isArray(shares) && shares.length >= 1 && shares.length <= 5,
    'Choose one to five buyers.',
  )
  check(
    Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440,
    'Choose an expiry between 1 and 1440 minutes.',
  )
  check(
    payload.kind !== 'personal' || shares.length >= 2,
    'Split this payment between at least two people.',
  )
  const rows = shares.map((s) => ({
    name: label(s?.name, 40, 'participant name'),
    amount: s.amount,
    ...(s.expected ? { expected: wallet(s.expected) } : {}),
    signed: false,
  }))
  const names = rows.map((s) =>
    s.name.normalize('NFKC').replace(/\s+/gu, ' ').toLowerCase(),
  )
  check(
    new Set(names).size === names.length,
    'Give each person a distinct name, such as Ada K. and Ada O.',
  )
  const reserved = rows.map((s) => s.expected).filter(Boolean)
  check(
    new Set([...reserved, payload.merchant]).size === reserved.length + 1,
    'Use different wallets for each payer and the recipient.',
  )
  check(
    rows.reduce((n, s) => n + amount(s.amount), 0n) === amount(total),
    'Shares must add up to the checkout total.',
  )
  return {
    id: secret(),
    title: label(payload.title, 100, 'checkout title'),
    total,
    merchant: wallet(payload.merchant),
    expires: now + minutes * 60,
    status: 'open',
    shares: rows,
  }
}
import {
  checkRefund,
  prepareRefund,
  verifyRefund,
  recordRefund,
  refundActive,
} from './refunds.mjs'
const fullyRefunded = (o) =>
  !!o.refunded && refundUnits(o.refunded) === units(o.total)
import { summaryQuery, formatSummary, slots, payerPath } from './reporting.mjs'
import { retention } from './retention.mjs'
import {
  slotKeys,
  sqliteInventory,
  sqliteSlotIndex,
} from './ticket-inventory.mjs'
const stale = 'Checkout changed. Refresh and try again.'
const denied = 'This checkout link is invalid.'
const pending = 'Checking Stellar for confirmation. Do not pay again.'
const closed =
  'Signing window closed. We will keep checking for ledger confirmation. Do not pay again.'
const inFlight = (o) =>
  o.status === 'pending' ||
  (o.hash && ['expired', 'cancelled'].includes(o.status))

export function createStore(
  provider,
  file = join(
    process.cwd(),
    'local',
    getNetwork().isMainnet ? 'crew-mainnet.sqlite' : 'crew.sqlite',
  ),
  now = () => Math.floor(Date.now() / 1000),
) {
  if (file !== ':memory:' && !file?.data)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const db = file?.data ? new SnapshotDatabase(file) : new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS crew(
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, auth TEXT NOT NULL,
      body TEXT NOT NULL, signatures TEXT NOT NULL,
      hash TEXT UNIQUE, activeSource TEXT UNIQUE, nextPoll INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS crew_orders(
      merchant TEXT NOT NULL, ref TEXT NOT NULL, id TEXT NOT NULL UNIQUE,
      terms TEXT NOT NULL, PRIMARY KEY(merchant,ref)
    );
    ${sqliteSlotIndex}
    CREATE TABLE IF NOT EXISTS crew_requests(
      merchant TEXT NOT NULL, request TEXT NOT NULL, id TEXT NOT NULL,
      PRIMARY KEY(merchant,request)
    );
    CREATE TABLE IF NOT EXISTS crew_archive(
      id TEXT NOT NULL, attempt INTEGER NOT NULL, hash TEXT UNIQUE, result TEXT NOT NULL,
      PRIMARY KEY(id,attempt)
    );
    CREATE TABLE IF NOT EXISTS crew_replaced(
      id TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(id,digest)
    );
    CREATE TRIGGER IF NOT EXISTS crew_rotate AFTER UPDATE OF auth ON crew
    WHEN old.auth <> new.auth BEGIN
      INSERT OR IGNORE INTO crew_replaced(id,digest)
      SELECT old.id, value FROM json_each(old.auth)
      WHERE value NOT IN (SELECT value FROM json_each(new.auth));
    END;
    CREATE TABLE IF NOT EXISTS crew_outbox(
      id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, ledger INTEGER NOT NULL
    );
  `)
  if (!file?.data)
    for (const i of slots)
      db.exec(
        `CREATE INDEX IF NOT EXISTS crew_payer_${i} ON crew(${payerPath(i)})`,
      )
  const read = db.prepare('SELECT * FROM crew WHERE id=?')
  const update =
    db.prepare(`UPDATE crew SET revision=revision+1,auth=?,body=?,signatures=?,hash=?,activeSource=?,nextPoll=?
      WHERE id=? AND revision=?`)
  let privateKey
  const retired =
    'Unused expired order removed. Create a new order with a new reference.'
  function credentials(id) {
    privateKey ??= installationKey(
      file,
      // Event catalogs and SDK settings can exist before the first order.
      !file?.data &&
        !!db
          .prepare(
            "SELECT 1 FROM crew_orders WHERE merchant NOT GLOB 'events/*' AND merchant NOT GLOB 'sdk/*' LIMIT 1",
          )
          .get(),
    )
    const admin = createHmac('sha256', privateKey)
      .update('owner/' + id)
      .digest('base64url')
      .slice(0, 32)
    const record = read.get(id)
    if (record) check(!JSON.parse(record.body).purged, retired, 410)
    if (record)
      check(
        matches(JSON.parse(record.auth)[0], digest(admin)),
        'The order key does not match. Restore the original order key.',
        503,
      )
    return { id, admin }
  }
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const data = fn()
      db.exec('COMMIT')
      return data
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const lookup = db.prepare(
    'SELECT id,terms FROM crew_orders WHERE merchant=? AND ref=?',
  )
  function recover(payload) {
    const record = lookup.get(
      wallet(payload.merchant),
      canonical(payload.reference),
    )
    check(record, 'No order was found for this wallet and reference.', 404)
    return credentials(record.id)
  }
  // Catalogs are immutable, isolated from merchant accounting. Every sale
  // is an ordinary merchant order with a unique slot and generation.
  async function publishEvent(p) {
    const merchant = wallet(p.merchant)
    check(validKey(p.requestId), 'Invalid event request.')
    const { eventDate, support } = saleDetails({
      eventDate: p.eventDate,
      support: p.support,
    })
    const schedule = ticketSchedule(p)
    check(
      schedule.salesCloseAt > now(),
      'Choose a future sales deadline and event start time.',
    )
    check(support, 'Include a support contact.')
    check(
      Array.isArray(p.tiers) && p.tiers.length >= 1 && p.tiers.length <= 5,
      'Choose one to five ticket types.',
    )
    const tiers = p.tiers.map((t) => {
      const name = label(t?.name, 32, 'ticket type')
      check(
        Number.isSafeInteger(t.capacity) && t.capacity > 0 && t.capacity <= 100,
        'Set a capacity from 1 to 100.',
      )
      check(
        typeof t.price === 'string' && amount(t.price) > 0n,
        'Enter a ticket price.',
      )
      return { name, price: t.price, capacity: t.capacity }
    })
    check(
      new Set(tiers.map((t) => t.name.toLowerCase())).size === tiers.length,
      'Give each ticket type a different name.',
    )
    const description =
      typeof p.description === 'string' && p.description.trim()
        ? label(p.description, 600, 'event description')
        : undefined
    const listed = p.listed !== false
    let imageUrl
    if (typeof p.imageUrl === 'string' && p.imageUrl.trim()) {
      const candidate = p.imageUrl.trim()
      const localUpload =
        /^\/api\/event-image\/[a-f0-9-]{36}\.(png|jpg|webp)$/.test(candidate)
      let blobUpload = false
      try {
        const u = new URL(candidate)
        blobUpload =
          u.protocol === 'https:' &&
          u.hostname.endsWith('.public.blob.vercel-storage.com') &&
          /\.(png|jpg|webp)$/i.test(u.pathname)
      } catch {}
      check(
        localUpload || blobUpload,
        'Upload a PNG, JPEG, or WebP cover image under 1 MB.',
      )
      imageUrl = candidate
    }
    const event = {
      seller: label(p.seller, 60, 'organizer'),
      title: label(p.title, 60, 'event title'),
      venue: label(p.venue, 80, 'venue'),
      merchant,
      eventDate,
      ...schedule,
      support,
      tiers,
      ...(description ? { description } : {}),
      ...(listed ? {} : { listed: false }),
      ...(imageUrl ? { imageUrl } : {}),
    }
    const owner = 'events/' + merchant,
      ref = digest(p.requestId),
      terms = JSON.stringify(event)
    await provider.merchantCheck(
      merchant,
      tiers.reduce((a, b) => (amount(a.price) > amount(b.price) ? a : b)).price,
    )
    return atomic(() => {
      const prior = lookup.get(owner, ref)
      if (prior) {
        check(
          prior.terms === terms,
          'This event request was already used.',
          409,
        )
        return { id: prior.id }
      }
      const id = secret()
      const o = { ...event, id, status: 'catalog', shares: [] }
      db.prepare(
        'INSERT INTO crew(id,revision,auth,body,signatures) VALUES(?,0,?,?,?)',
      ).run(id, '[]', JSON.stringify(o), '{}')
      db.prepare('INSERT INTO crew_orders VALUES(?,?,?,?)').run(
        owner,
        ref,
        id,
        terms,
      )
      return { id }
    })
  }

  function catalog(id) {
    check(validKey(id), 'Invalid event link.')
    const record = read.get(id)
    const e = record && JSON.parse(record.body)
    check(e?.status === 'catalog', 'Event not found.', 404)
    return e
  }
  const admitCode = (admin, attempt, index = 0) =>
    invite(
      leaderKey(admin, attempt),
      index === 0 ? 'admit' : 'admit-' + index,
    ).slice(0, 12)
  function inventory(e) {
    const prefix = 'tk-' + digest(e.id).slice(0, 24) + '-'
    const sales = db
      .prepare(sqliteInventory)
      .all(slotKeys(e, prefix), e.merchant)
    const seats = e.tiers.map((t) =>
      Array.from({ length: t.capacity }, () => ({ generation: 0 })),
    )
    for (const { ref, body } of sales) {
      const [tier, slot, generation] = ref
        .slice(prefix.length)
        .split('-')
        .map(Number)
      const seat = seats[tier]?.[slot]
      if (!seat || !(generation > seat.generation)) continue
      const o = JSON.parse(body)
      // Never release a signed or submitted transaction based on wall time.
      const elapsed =
        !o.hash &&
        ['open', 'allocating'].includes(o.status) &&
        now() >= (o.maxTime ?? o.expires)
      const released =
        o.purged ||
        elapsed ||
        (!o.hash && ['expired', 'cancelled'].includes(o.status)) ||
        (o.status === 'failed' && o.ledger) ||
        (o.status === 'unpaid' && o.checkedLedger)
      const slots =
        Array.isArray(o.ticketSlots) && o.ticketSlots.length
          ? o.ticketSlots
          : [{ slot, generation }]
      for (const entry of slots) {
        const target = seats[tier]?.[entry.slot]
        if (!target || entry.generation < target.generation) continue
        target.previous = elapsed && entry.slot === slot ? o : null
        target.generation = entry.generation
        target.order = released ? null : o
        target.primary = entry.slot === slot
      }
    }
    return { prefix, seats }
  }
  // Existing catalogs have only a calendar date. Keep their receipts
  // recoverable but never infer a future start from a free-text venue.
  function salesOpen(e) {
    return now() < e.salesCloseAt && now() + holdSeconds <= e.startsAt
  }
  function checkSales(e) {
    check(salesOpen(e), 'Ticket sales are closed.', 409)
  }
  function replayTicket(e, buyer, tier, requestId) {
    const prior = db
      .prepare('SELECT id FROM crew_requests WHERE merchant=? AND request=?')
      .get(e.merchant, digest(requestId))
    if (!prior) return
    const row = unpack(read.get(prior.id))
    const o = row.o
    const expired =
      'That hold ended. Choose an available ticket to start a new hold.'
    check(!o.purged, expired, 410)
    check(
      o.eventId === e.id &&
        o.ticketBuyer === buyer &&
        o.ticketTier === tier &&
        o.ticketRequest === requestId,
      'Choose the ticket type from your original request.',
      409,
    )
    expire(row)
    check(
      !['expired', 'cancelled', 'failed', 'unpaid'].includes(o.status) ||
        inFlight(o),
      expired,
      410,
    )
    return { id: o.id, leader: leaderKey(credentials(o.id).admin, o.attempt) }
  }
  function ticketStatus(o) {
    if (refundActive(o)) return 'Refund pending'
    if (fullyRefunded(o)) return 'Refunded'
    if (o.delivered)
      return o.refunded ? 'Checked in · Partially refunded' : 'Checked in'
    if (o.refunded) return 'Partially refunded'
    if (inFlight(o)) return 'Checking payment'
    if (o.status === 'settled') return 'Paid · Show entry code'
    return 'Continue checkout'
  }
  const formatUsdc = (n) =>
    n / 10000000n +
    (n % 10000000n
      ? '.' + String(n % 10000000n).padStart(7, '0').replace(/0+$/, '')
      : '')
  function eventStats(e) {
    const { seats } = inventory(e)
    let totalCapacity = 0,
      totalAvailable = 0,
      totalHeld = 0,
      totalSold = 0,
      totalCheckedIn = 0,
      totalRefunded = 0,
      grossUnits = 0n
    const tiers = e.tiers.map((t, i) => {
      let available = 0,
        held = 0,
        sold = 0,
        checkedIn = 0,
        refunded = 0,
        tierGross = 0n
      const priceUnits = amount(t.price)
      for (const s of seats[i]) {
        const o = s.order
        if (!o) available++
        else if (o.status === 'settled') {
          sold++
          tierGross += priceUnits
          if (s.primary !== false) {
            checkedIn += Array.isArray(o.checkedInCodes)
              ? o.checkedInCodes.length
              : o.delivered
                ? 1
                : 0
          }
          if (o.refunded && refundUnits(o.refunded) > 0n) refunded++
        } else held++
      }
      totalCapacity += t.capacity
      totalAvailable += available
      totalHeld += held
      totalSold += sold
      totalCheckedIn += checkedIn
      totalRefunded += refunded
      grossUnits += tierGross
      return {
        ...t,
        available,
        held,
        sold,
        checkedIn,
        refunded,
        grossUsdc: formatUsdc(tierGross),
      }
    })
    return {
      tiers,
      totals: {
        totalCapacity,
        totalAvailable,
        totalHeld,
        totalSold,
        totalCheckedIn,
        totalRefunded,
        grossUsdc: formatUsdc(grossUnits),
      },
    }
  }
  async function tickets(p) {
    check(!getNetwork().isMainnet, 'Tickets are Testnet-only.', 403)
    if (p.action === 'publishEvent') return publishEvent(p)
    if (p.action === 'myEvents') {
      const events = historyPage('events/' + wallet(p.merchant), p.offset, 31).map(
        (r) => {
          const e = JSON.parse(r.body)
          const { tiers, totals } = eventStats(e)
          return {
            ...e,
            closed: !salesOpen(e),
            serverTime: now(),
            tiers,
            stats: totals,
          }
        },
      )
      return { events }
    }
    if (p.action === 'publicEvents') {
      const query =
        typeof p.query === 'string' ? p.query.trim().toLowerCase() : ''
      const rows = db
        .prepare(
          "SELECT id,body FROM crew WHERE json_extract(body,'$.status')='catalog'",
        )
        .all()
      const current = now()
      const list = []
      for (const r of rows) {
        const e = JSON.parse(r.body)
        if (e.listed === false) continue
        if (e.startsAt && e.startsAt < current - 86400) continue
        if (
          query &&
          ![e.title, e.venue, e.seller].some((v) =>
            String(v || '')
              .toLowerCase()
              .includes(query),
          )
        )
          continue
        const { tiers, totals } = eventStats(e)
        list.push({
          id: e.id,
          title: e.title,
          seller: e.seller,
          venue: e.venue,
          eventDate: e.eventDate,
          eventTime: e.eventTime,
          timeZone: e.timeZone,
          salesCloseAt: e.salesCloseAt,
          startsAt: e.startsAt,
          support: e.support,
          ...(e.description ? { description: e.description } : {}),
          ...(e.imageUrl ? { imageUrl: e.imageUrl } : {}),
          closed: !salesOpen(e),
          serverTime: current,
          tiers: tiers.map(({ name, price, capacity, available, held, sold }) => ({
            name,
            price,
            capacity,
            available,
            held,
            sold,
          })),
          stats: {
            totalCapacity: totals.totalCapacity,
            totalAvailable: totals.totalAvailable,
            totalHeld: totals.totalHeld,
            totalSold: totals.totalSold,
          },
        })
      }
      list.sort((a, b) => {
        if (a.closed !== b.closed) return a.closed ? 1 : -1
        return (a.startsAt || 0) - (b.startsAt || 0)
      })
      const offset =
        Number.isSafeInteger(p.offset) && p.offset >= 0 ? p.offset : 0
      const page = list.slice(offset, offset + 25)
      return { events: page.slice(0, 24), hasMore: page.length > 24 }
    }
    const e = catalog(p.id)
    if (p.action === 'event') {
      const { tiers, totals } = eventStats(e)
      return {
        ...e,
        closed: !salesOpen(e),
        serverTime: now(),
        tiers,
        stats: totals,
      }
    }
    const buyer = wallet(p.buyer)
    const result = (id) => ({ id, leader: leaderKey(credentials(id).admin, 1) })
    if (p.action === 'myTickets') {
      const seen = new Set()
      const links = []
      for (const s of inventory(e).seats.flat()) {
        const o = s.order
        if (!o || o.ticketBuyer !== buyer || seen.has(o.id)) continue
        seen.add(o.id)
        links.push({
          ...result(o.id),
          title: o.title,
          reference: o.reference,
          quantity: o.quantity || '1',
          status: ticketStatus(o),
        })
      }
      return { links }
    }
    check(
      buyer !== e.merchant,
      'Use a different wallet from the event organizer.',
    )
    check(
      Number.isInteger(p.tier) && e.tiers[p.tier] && validKey(p.requestId),
      'Select a ticket type.',
    )
    const qty = p.quantity === undefined ? 1 : p.quantity
    check(
      Number.isInteger(qty) && qty >= 1 && qty <= 10,
      'Choose between 1 and 10 tickets.',
    )
    const t = e.tiers[p.tier]
    const totalPrice = formatUsdc(amount(t.price) * BigInt(qty))
    const requestId = digest(JSON.stringify([e.id, buyer, p.requestId])).slice(
      0,
      32,
    )
    await provider.merchantCheck(e.merchant, totalPrice)
    // Keep SQLite selection and creation under the same writer lock. Edge
    // snapshots enforce both uniqueness constraints at the durable insert.
    return atomic(() => {
      const recovered = replayTicket(e, buyer, p.tier, requestId)
      if (recovered) return recovered
      const { prefix, seats } = inventory(e)
      for (const row of seats)
        for (const { order } of row) {
          if (order?.ticketBuyer !== buyer) continue
          if (
            order.ticketRequest === requestId ||
            !['settled', 'failed', 'unpaid'].includes(order.status)
          ) {
            check(
              order.ticketTier === p.tier,
              'Finish your current ticket checkout first.',
              409,
            )
            return result(order.id)
          }
        }
      checkSales(e)
      const chosenSlots = []
      for (let i = 0; i < seats[p.tier].length && chosenSlots.length < qty; i++) {
        if (!seats[p.tier][i].order)
          chosenSlots.push({
            slot: i,
            generation: seats[p.tier][i].generation + 1,
          })
      }
      check(
        chosenSlots.length === qty,
        qty === 1
          ? 'No tickets left in this category. Refresh availability.'
          : `Only ${chosenSlots.length} ticket(s) left in this category.`,
        409,
      )
      // Persist an expired hold before reusing the seat. On D1 and PostgreSQL
      // the earlier row must win its version check before the new insert.
      // Also release the buyer claim if they switched to another tier.
      const picked = new Set(chosenSlots.map((c) => c.slot))
      for (const seat of seats.flat())
        if (
          seat.previous &&
          (seats[p.tier].includes(seat) && picked.has(seats[p.tier].indexOf(seat)) ||
            seat.previous.ticketBuyer === buyer)
        )
          expire(unpack(read.get(seat.previous.id)))
      const first = chosenSlots[0]
      const reference = prefix + [p.tier, first.slot, first.generation].join('-')
      const auth = issue(
        {
          merchant: e.merchant,
          seller: e.seller,
          title:
            e.title +
            ' · ' +
            t.name +
            (qty > 1 ? ' × ' + qty : ''),
          minutes: 15,
          total: totalPrice,
          reference,
          requestId,
          eventDate: e.eventDate,
          quantity: String(qty),
          support: e.support,
          delivery:
            qty > 1
              ? `Show each guest’s entry code at ${e.venue}`
              : 'Show your entry code at ' + e.venue,
          policy: 'Contact the organizer about cancellation or refunds.',
        },
        {
          eventId: e.id,
          ticketTier: p.tier,
          ticketSlot: first.slot,
          ticketGeneration: first.generation,
          ...(qty > 1
            ? {
                ticketCount: qty,
                ticketSlots: chosenSlots,
                checkedInCodes: [],
              }
            : {}),
          eventTime: e.eventTime,
          timeZone: e.timeZone,
          startsAt: e.startsAt,
          ticketBuyer: buyer,
          ticketRequest: requestId,
          venue: e.venue,
        },
      )
      return result(auth.id)
    })
  }
  // A key lives in its own wallet namespace, never in the order or in
  // merchant history. Only a wallet proof can replace or revoke it.
  async function integration(p, charge) {
    check(!getNetwork().isMainnet, 'Integrations are Testnet-only.', 403)
    const merchant = wallet(p.merchant)
    const owner = 'sdk/' + merchant
    const existing = lookup.get(owner, 'v1')
    const current = existing && unpack(read.get(existing.id))
    if (p.action === 'sdkRotate' || p.action === 'sdkRevoke') {
      const key =
        p.action === 'sdkRotate' ? 'cc_test_' + merchant + '.' + secret() : null
      const expires = key ? now() + 7 * 86400 : 0
      const settings = {
        status: 'integration',
        shares: [],
        expires,
        keyHash: key ? digest(key) : null,
      }
      atomic(() => {
        if (current) {
          Object.assign(current.o, settings)
          save(current)
        } else if (key) {
          const id = secret()
          db.prepare(
            'INSERT INTO crew(id,revision,auth,body,signatures) VALUES(?,0,?,?,?)',
          ).run(id, '[]', JSON.stringify({ id, ...settings }), '{}')
          db.prepare('INSERT INTO crew_orders VALUES(?,?,?,?)').run(
            owner,
            'v1',
            id,
            'v1',
          )
        }
      })
      return { key, expires }
    }
    check(
      current?.o.keyHash &&
        current.o.expires > now() &&
        typeof p.apiKey === 'string' &&
        matches(current.o.keyHash, digest(p.apiKey)),
      'Invalid, revoked or expired Testnet key.',
      401,
    )
    await charge?.(merchant)
    check(
      typeof p.reference === 'string' &&
        /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(p.reference),
      'Use an order reference of up to 64 letters, digits, dots, underscores or hyphens.',
    )
    const ref = canonical(p.reference)
    if (p.action === 'sdkCreate') {
      check(
        typeof p.total === 'string',
        'Pass the USDC total as a decimal string.',
      )
      await issue(
        {
          merchant,
          reference: p.reference,
          seller: p.seller,
          title: p.title,
          total: p.total,
          minutes: p.minutes ?? 30,
          support: p.support,
          policy: p.policy,
          delivery: p.delivery,
          requestId: digest('sdk/v1/' + merchant + '/' + ref).slice(0, 32),
        },
        undefined,
        true,
      )
    }
    const found = lookup.get(merchant, ref)
    const row = found && unpack(read.get(found.id))
    check(
      row?.o.integration === true && row.o.merchant === merchant,
      'SDK checkout not found.',
      404,
    )
    expire(row)
    if (p.action === 'sdkStatus') await poll(row)
    const o = row.o
    const confirmed = o.status === 'settled' && !!o.ledger && !!o.hash
    const status = inFlight(o) ? 'pending' : o.status
    return {
      network: 'testnet',
      asset: 'USDC',
      merchant,
      id: o.id,
      reference: o.reference,
      total: o.total,
      status,
      attempt: o.attempt,
      expires: o.expires,
      confirmed,
      canFulfill:
        confirmed && !o.delivered && !refundActive(o) && !fullyRefunded(o),
      refunded: o.refunded ?? '0',
      refundPending: refundActive(o) === true,
      ...(confirmed ? { hash: o.hash, ledger: o.ledger } : {}),
      ...(p.action === 'sdkCreate' &&
      ['allocating', 'open', 'signing'].includes(status)
        ? { leader: leaderKey(credentials(o.id).admin, o.attempt) }
        : {}),
    }
  }
  function issue(payload, ticket, integration = false) {
    const recipient = wallet(payload.merchant)
    const personal = payload.action === 'personal'
    const context = personal
      ? personalContext(wallet(payload.creator), recipient)
      : null
    const merchant = context ? personalOwner(context.creator) : recipient
    const reference = label(payload.reference, 64, 'order reference')
    const ref = canonical(reference)
    check(
      ticket || !/^tk-[a-f0-9]{24}-/.test(ref),
      'Ticket references are reserved.',
    )
    const seller = label(payload.seller, 80, 'seller name')
    const title = label(payload.title, 100, 'checkout title')
    const { minutes, total, requestId } = payload
    check(validKey(requestId), 'Use a valid order request ID.')
    check(
      Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440,
      'Choose an expiry between 1 and 1440 minutes.',
    )
    const details = personal ? {} : saleDetails(payload)
    check(
      minutes >= 2,
      'Choose at least two minutes to allow time for signing.',
    )
    const value = amount(total)
    check(
      context?.kind !== 'personal' || value >= 2n,
      'Enter at least 0.0000002 USDC for two contributors.',
    )
    const terms = JSON.stringify([
      title,
      seller,
      minutes,
      String(value),
      ...(personal ? [recipient] : []),
      ...(ticket ? [ticket] : []),
      ...(integration ? ['sdk/v1'] : []),
      ...(Object.keys(details).length ? [details] : []),
    ])
    const request = digest(requestId)
    function replay() {
      const oldRequest = db
        .prepare('SELECT id FROM crew_requests WHERE merchant=? AND request=?')
        .get(merchant, request)
      const prior = lookup.get(merchant, ref)
      check(
        !oldRequest || oldRequest.id === prior?.id,
        'That request already belongs to a different order. Recover the original order.',
        409,
      )
      if (!prior) return
      check(prior.terms !== 'purged', retired, 410)
      check(
        terms === prior.terms,
        'That order reference already exists with different terms. Recover the original order.',
        409,
      )
      db.prepare('INSERT OR IGNORE INTO crew_requests VALUES(?,?,?)').run(
        merchant,
        request,
        prior.id,
      )
      return credentials(prior.id)
    }
    // Tickets already passed the merchant check and hold the writer lock.
    if (ticket) return insertOrder()
    return checkedIssue()
    async function checkedIssue() {
      const existing = atomic(replay)
      if (existing) return existing
      if (personal && provider.recipientCheck)
        await provider.recipientCheck(recipient, total)
      else await provider.merchantCheck(recipient, total)
      // Re-read both keys under the writer lock after the eligibility check.
      return atomic(insertOrder)
    }
    function insertOrder() {
      const prior = replay()
      if (prior) return prior
      const auth = credentials(secret())
      const o = {
        id: auth.id,
        ...details,
        ...context,
        ...ticket,
        ...(integration ? { integration: true } : {}),
        merchant: recipient,
        seller,
        title,
        total,
        reference,
        minutes,
        expires: now() + minutes * 60,
        attempt: 1,
        hasActivity: false,
        status: 'allocating',
        shares: [],
      }
      const keys = [auth.admin, leaderKey(auth.admin, 1)].map(digest)
      db.prepare(
        'INSERT INTO crew(id,revision,auth,body,signatures) VALUES(?,0,?,?,?)',
      ).run(o.id, JSON.stringify(keys), JSON.stringify(o), '{}')
      db.prepare('INSERT INTO crew_orders VALUES(?,?,?,?)').run(
        merchant,
        ref,
        o.id,
        terms,
      )
      db.prepare('INSERT INTO crew_requests VALUES(?,?,?)').run(
        merchant,
        request,
        o.id,
      )
      return auth
    }
  }
  // Legacy fixture entry point for the original isolated CLI/test flows.
  function create(payload) {
    const o = validate(payload, now())
    const admin = secret(),
      invites = o.shares.map((_, i) => invite(admin, i))
    const auth = JSON.stringify([admin, ...invites].map(digest))
    db.prepare(
      'INSERT INTO crew(id,revision,auth,body,signatures) VALUES(?,0,?,?,?)',
    ).run(o.id, auth, JSON.stringify(o), '{}')
    return { id: o.id, admin, invites }
  }
  function load(id, token) {
    check(validKey(id) && validKey(token), denied, 403)
    const r = read.get(id)
    check(r, denied, 403)
    const h = digest(token)
    const idx = JSON.parse(r.auth).findIndex((a) => matches(a, h))
    if (
      idx < 0 &&
      db
        .prepare('SELECT 1 FROM crew_replaced WHERE id=? AND digest=?')
        .get(id, h)
    )
      check(
        false,
        'This link was replaced and is now invalid. Ask for the newest private link.',
        410,
      )
    check(idx >= 0, denied, 403)
    const row = unpack(r)
    check(!row.o.purged, retired, 410)
    // No admin token is ever issued to a personal creator or recipient.
    check(!row.o.creator || idx !== 0, 'Use the personal split link.', 403)
    row.me =
      idx === 0 ? -1 : row.o.attempt ? (idx === 1 ? -2 : idx - 2) : idx - 1
    return row
  }
  function unpack(r) {
    return {
      o: JSON.parse(r.body),
      sigs: JSON.parse(r.signatures),
      revision: r.revision,
      auth: r.auth,
      next: r.nextPoll,
    }
  }
  function owner(id, token) {
    try {
      const { me, o } = load(id, token)
      return me === -1 ? o.merchant : null
    } catch (e) {
      if (e.httpStatus === 403) return null
      throw e
    }
  }
  function allocate(row, payload) {
    const { me, o } = row
    check(me === -2, 'Only the group leader can allocate shares.', 403)
    const revising = payload.action === 'revise'
    if (revising) check(row.revision === payload.revision, stale, 409)
    check(
      o.status === (revising ? 'open' : 'allocating'),
      'This order is no longer accepting a split.',
      409,
    )
    const { shares } = validate({ ...o, shares: payload.shares }, now())
    // Every rotation increments the row revision. Using the next revision
    // prevents a removed slot from regaining an old URL if the group grows.
    if (revising) {
      for (const share of shares) share.generation = row.revision + 1
      delete o.blocker
    }
    const keys = JSON.parse(row.auth).slice(0, 2)
    row.auth = JSON.stringify([
      ...keys,
      ...shares.map((s, i) => digest(invite(payload.token, i, s.generation))),
    ])
    o.shares = shares
    o.status = 'open'
    save(row)
  }
  async function retry(row, payload) {
    check(
      !row.o.eventId,
      'Choose another available ticket on the event page.',
      409,
    )
    const { o } = row
    check(
      o.attempt &&
        ((o.status === 'failed' && o.ledger) ||
          (o.status === 'unpaid' && o.checkedLedger) ||
          (!o.hash && ['cancelled', 'expired'].includes(o.status))),
      'Only a confirmed failure or an unsigned closed order can restart.',
      409,
    )
    await provider.merchantCheck(o.merchant, o.total)
    const { id, merchant, title, total, seller, reference, minutes } = o
    const attempt = o.attempt + 1
    row.o = {
      ...saleDetails(o),
      ...(o.integration ? { integration: true } : {}),
      id,
      merchant,
      seller,
      title,
      total,
      reference,
      minutes,
      expires: now() + minutes * 60,
      attempt,
      status: 'allocating',
      shares: [],
    }
    row.auth = JSON.stringify(
      [payload.token, leaderKey(payload.token, attempt)].map(digest),
    )
    row.sigs = {}
    row.next = 0
    atomic(() => {
      save(row)
      db.prepare('INSERT INTO crew_archive VALUES(?,?,?,?)').run(
        id,
        o.attempt,
        o.hash ?? null,
        JSON.stringify({
          status: o.status,
          ledger: o.ledger,
          fee: o.fee,
          checkedLedger: o.checkedLedger,
          ended: now(),
        }),
      )
    })
  }
  // Never drop a source reservation just because a signed payment timed out.
  // The settlement worker releases it only after authoritative confirmation.
  function save(row) {
    const { o, revision, sigs, next } = row
    const source = refundActive(o)
      ? o.merchant
      : o.status === 'signing' || inFlight(o)
        ? o.shares[0].address
        : null
    try {
      const changed = update.run(
        row.auth,
        JSON.stringify(o),
        JSON.stringify(sigs),
        o.hash ?? null,
        source,
        next,
        o.id,
        revision,
      )
      check(changed.changes === 1, stale, 409)
      row.revision++
    } catch (e) {
      if (e.errcode === 2067)
        check(
          false,
          'Another checkout already uses this transaction or fee payer. Check the earlier checkout first.',
          409,
        )
      throw e
    }
  }
  function historyPage(owner, offset, limit) {
    return db
      .prepare(
        "SELECT c.* FROM crew c JOIN crew_orders m ON c.id=m.id WHERE m.merchant=? AND m.terms!='purged' ORDER BY m.rowid DESC LIMIT ? OFFSET ?",
      )
      .all(owner, limit, offset)
  }
  function personalHistory(creator, offset = 0, limit = 30) {
    return historyPage(personalOwner(wallet(creator)), offset, limit).map(
      (record) => {
        const row = unpack(record)
        const o = row.o
        check(
          o.creator === creator,
          'This split belongs to another wallet.',
          403,
        )
        expire(row)
        return {
          id: o.id,
          leader: leaderKey(credentials(o.id).admin, o.attempt),
          attempt: o.attempt,
          kind: o.kind,
          creator,
          merchant: o.merchant,
          seller: o.seller,
          title: o.title,
          total: o.total,
          status: o.status,
          reference: o.reference,
          expires: o.expires,
          joined: o.shares.filter((s) => s.address).length,
          count: o.shares.length,
          uncertain: !!inFlight(o),
        }
      },
    )
  }
  function history(merchant, offset = 0, limit = 30) {
    return historyPage(wallet(merchant), offset, limit).map((record) => {
      const row = unpack(record)
      expire(row)
      const {
        id,
        reference,
        title,
        total,
        status,
        delivered,
        attempt,
        expires,
      } = row.o
      return {
        id,
        reference,
        title,
        total,
        status,
        ...(row.o.eventId && { eventId: row.o.eventId }),
        archived: !!row.o.archived,
        delivered: !!delivered,
        ...(row.o.refund && {
          refunded: row.o.refunded ?? '0',
          refundStatus: row.o.refund.status,
        }),
        paid: status === 'settled' ? total : '0',
        joined: row.o.shares.filter((s) => s.address).length,
        signed: row.o.shares.filter((s) => s.signed).length,
        count: row.o.shares.length,
        maxTime: row.o.maxTime,
        serverTime: now(),
        uncertain: !!inFlight(row.o),
        attempt,
        expires,
      }
    })
  }
  function summary(merchant) {
    const address = wallet(merchant)
    const ts = now()
    if (file?.data) return provider.summary?.(address, ts)
    return formatSummary(
      db.prepare(summaryQuery()).get(address, ts, ts + 900),
      ts,
    )
  }
  function activity(payerAddress, offset = 0, limit = 30, before) {
    const payer = wallet(payerAddress)
    // Hosted snapshots are already scoped and paginated in readOrders.
    const rows = file?.data
      ? file.data.crew.slice().reverse()
      : db
          .prepare(
            `SELECT c.* FROM crew c JOIN crew_orders m ON c.id=m.id
          WHERE m.terms!='purged' AND (${slots.map((i) => payerPath(i) + '=?').join(' OR ')})
          ${before ? 'AND m.rowid < (SELECT rowid FROM crew_orders WHERE id=?)' : ''}
          ORDER BY m.rowid DESC LIMIT ? OFFSET ?`,
          )
          .all(
            ...slots.map(() => payer),
            ...(before ? [before] : []),
            limit,
            offset,
          )
    const matches = []
    for (const record of rows) {
      const row = unpack(record)
      expire(row)
      const myIndex = row.o.shares.findIndex((s) => s.address === payer)
      if (myIndex < 0) continue
      const share = row.o.shares[myIndex]
      const { admin } = credentials(row.o.id)
      const leader = leaderKey(admin, row.o.attempt)
      const token = invite(leader, myIndex, share.generation || 0)
      const {
        id,
        reference,
        title,
        seller,
        total,
        status,
        delivered,
        attempt,
        expires,
        maxTime,
        confirmedAt,
        ledger,
        hash,
        fee,
      } = row.o
      matches.push({
        ...(row.o.creator && {
          creator: row.o.creator,
          kind: row.o.kind,
          merchant: row.o.merchant,
        }),
        id,
        reference,
        title,
        seller,
        total,
        status,
        delivered: !!delivered,
        attempt,
        expires,
        maxTime,
        confirmedAt,
        ledger,
        hash,
        fee,
        serverTime: now(),
        uncertain: !!inFlight(row.o),
        myIndex,
        myName: share.name,
        myAmount: share.amount,
        myAsset: share.asset,
        myCap: share.cap,
        mySpent: share.spent,
        ...(row.o.refund && {
          myRefunded: share.refunded ?? '0',
          refundStatus: row.o.refund.status,
        }),
        myLegs: share.legs,
        mySigned: !!share.signed,
        count: row.o.shares.length,
        joined: row.o.shares.filter((s) => s.address).length,
        signed: row.o.shares.filter((s) => s.signed).length,
        invite: token,
      })
    }
    return matches
  }
  function view({ o, me, revision }, token) {
    if (!token) return // The background worker has no user session.
    const result = {
      ...o,
      revision,
      me,
      serverTime: now(),
      uncertain: !!inFlight(o),
      delivered: !!o.delivered,
    }
    delete result.ticketBuyer
    delete result.ticketRequest
    if (o.eventId) {
      const count = o.ticketCount || 1
      const usedCodes = Array.isArray(o.checkedInCodes) ? o.checkedInCodes : []
      result.ticketCount = count
      result.checkedInCount = count > 1 ? usedCodes.length : o.delivered ? 1 : 0
      delete result.checkedInCodes
    }
    if (
      o.eventId &&
      o.status === 'settled' &&
      o.ledger &&
      (me === -2 || (me === 0 && o.shares.length === 1)) &&
      !fullyRefunded(o) &&
      !o.delivered &&
      !refundActive(o)
    ) {
      const admin = credentials(o.id).admin
      const count = o.ticketCount || 1
      result.admission = admitCode(admin, o.attempt, 0)
      if (count > 1) {
        const usedCodes = new Set(
          Array.isArray(o.checkedInCodes) ? o.checkedInCodes : [],
        )
        result.admissions = Array.from({ length: count }, (_, idx) => {
          const code = admitCode(admin, o.attempt, idx)
          return { code, used: usedCodes.has(code) }
        })
      }
    }
    delete result.hasActivity
    delete result.retentionDone
    delete result.cancelledAt
    if (o.refund) {
      result.refund = { ...o.refund }
      if (me !== -1 || o.refund.status !== 'ready')
        delete result.refund.unsigned
      if (me !== -1) {
        delete result.refund.amounts
        delete result.refundHistory
      }
    }
    if (me !== -1) delete result.archived
    if (o.attempt && me === -1) result.leader = leaderKey(token, o.attempt)
    if (me === -2 || (!o.attempt && me === -1))
      result.invites = o.shares.map((s, i) => invite(token, i, s.generation))
    result.shares = o.shares.map((s, i) => {
      const share = { ...s, joined: !!s.address }
      if (me !== -2 && (me !== -1 || o.attempt)) {
        delete share.generation
        if (me !== i) delete share.expected
      }
      if (me >= 0 && me !== i) delete share.needsChange
      if (me >= 0 && me !== i && o.status !== 'signing') {
        if (o.attempt) {
          share.name = i === 0 ? s.name : 'Payer ' + (i + 1)
          share.amount = '0'
        }
        delete share.address
        delete share.refunded
        delete share.spent
        delete share.cap
        delete share.asset
        delete share.legs
        delete share.path
        delete share.assetIssuer
      }
      return share
    })
    if (me < 0 || o.status !== 'signing') delete result.unsigned
    if (o.blocker)
      result.blocker =
        o.blocker.owner === me
          ? o.blocker.private
          : me >= 0 && o.status === 'open'
            ? 'Another person needs to check payment readiness. The group leader can help.'
            : o.blocker.shared
    return result
  }
  function problem(o, e, owner, step) {
    const index = e.merchant
      ? -1
      : Number.isInteger(e.payer) && o.shares[e.payer]
        ? e.payer
        : owner
    const who =
      index === -1
        ? o.creator
          ? 'The recipient'
          : 'The merchant'
        : o.shares[index]?.name
    const reason = who
      ? who + ' needs to check payment readiness.'
      : 'The group payment check did not complete.'
    const shared = reason + ' ' + step
    return {
      owner: index,
      shared,
      private: e.publicMessage ? e.publicMessage + ' ' + step : shared,
    }
  }
  function expire(row) {
    const { o } = row
    if (
      ['allocating', 'open', 'signing'].includes(o.status) &&
      now() >= (o.maxTime ?? o.expires)
    ) {
      delete o.blocker
      o.status = 'expired'
      o.message = o.hash ? closed : 'This checkout has expired.'
      row.sigs = {}
      save(row)
    }
  }
  async function pollRefund(row, token) {
    if (row.next > now()) return view(row, token)
    row.next = now() + 45
    save(row)
    let proof
    try {
      proof = provider.reconcileRefund
        ? await provider.reconcileRefund(row.o, now)
        : await checkRefund(row.o, now)
    } catch {
      // Any transport failure or malformed receipt keeps the claim reserved.
    }
    if (proof) {
      recordRefund(row.o, proof)
      row.next = 0
    } else {
      if (now() >= row.o.refund.maxTime) row.o.refund.status = 'pending'
      row.next = now() + (now() > row.o.refund.maxTime + 600 ? 300 : 10)
    }
    save(row)
    return view(row, token)
  }
  async function poll(row, token) {
    if (refundActive(row.o)) return pollRefund(row, token)
    const { o } = row
    if (!inFlight(o) || row.next > now()) return view(row, token)
    // Short polling lease limits reconciliation load across browsers and
    // expires on a crash. It grants no permission to resubmit.
    row.next = now() + 45
    o.reviewSince ??= now()
    save(row)
    let proof
    try {
      proof = await provider.reconcile(o)
    } catch {
      // Transport errors and malformed responses are inconclusive.
    }
    o.lastChecked = now()
    if (
      proof?.status === 'unpaid' &&
      o.hash &&
      proof.hash === o.hash &&
      now() > o.maxTime &&
      Number.isSafeInteger(proof.checkedLedger) &&
      proof.checkedLedger > 0 &&
      Number.isSafeInteger(proof.closedAt) &&
      proof.closedAt > o.maxTime
    ) {
      o.status = 'unpaid'
      o.checkedLedger = proof.checkedLedger
      o.message = o.creator
        ? 'The deadline passed. No shares settled. Ask the organizer for a new split.'
        : o.eventId
          ? 'No shares settled. Check ticket availability to start a new hold.'
          : 'The deadline passed without this payment using the source wallet sequence. No shares settled. The seller may restart the same order.'
      delete o.blocker
      delete o.escalated
      row.sigs = {}
      save(row)
      return view(row, token)
    }
    if (
      !proof ||
      !['settled', 'failed'].includes(proof.status) ||
      !Number.isSafeInteger(proof.ledger) ||
      proof.ledger <= 0 ||
      typeof proof.fee !== 'string' ||
      !/^\d+$/.test(proof.fee)
    ) {
      o.checks = (o.checks ?? 0) + 1
      row.next =
        now() + Math.min(300, 5 * 2 ** Math.min(6, Math.max(0, o.checks - 2)))
      if (now() - o.reviewSince >= 600) {
        o.escalated = true
        o.message = o.creator
          ? 'Payment still unconfirmed. Do not pay again. Keep this link to check the result.'
          : 'Payment still unconfirmed. Do not repay or deliver. Ask the merchant to review order ' +
            (o.reference ?? o.id.slice(0, 8)) +
            ' with support.'
      }
      save(row)
      return view(row, token)
    }
    delete o.blocker
    delete o.escalated
    o.status = proof.status
    if (proof.status === 'settled') o.confirmedAt = now()
    o.ledger = proof.ledger
    o.fee = proof.fee
    if (
      proof.status === 'settled' &&
      Array.isArray(proof.spent) &&
      proof.spent.length === o.shares.length
    )
      o.shares.forEach((s, i) => {
        if (s.legs) {
          s.legs.forEach((leg, j) => {
            leg.spent = proof.spent[i][j]
          })
        } else s.spent = proof.spent[i]
      })
    o.message =
      o.status === 'settled'
        ? 'Payment confirmed on ' + getNetwork().label + '.'
        : proof.message ||
          'Payment failed. No contributions settled. A network fee may apply.'
    row.sigs = {}
    db.exec('BEGIN IMMEDIATE')
    try {
      save(row)
      if (o.status === 'settled')
        db.prepare('INSERT INTO crew_outbox VALUES(?,?,?)').run(
          o.id,
          o.hash,
          o.ledger,
        )
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      if (token && e.httpStatus === 409) return view(load(o.id, token), token)
      throw e
    }
    return view(row, token)
  }
  const reservedSource = db.prepare('SELECT 1 FROM crew WHERE activeSource=?')
  function checkSigningTime(o) {
    check(
      o.expires - now() >= 90,
      o.creator
        ? 'Less than 90 seconds remain. Ask the organizer for a new split after expiry.'
        : o.eventId
          ? 'Less than 90 seconds remain. After expiry, check ticket availability again.'
          : 'Less than 90 seconds remain. Ask the seller to restart after expiry.',
      409,
    )
  }
  async function joinSlot(row, payload) {
    const { o, me } = row
    check(me >= 0, 'Use a participant invitation.', 403)
    check(
      o.status === 'open',
      'This checkout is no longer open for edits.',
      409,
    )
    checkSigningTime(o)
    const address = wallet(payload.address),
      asset = payload.asset,
      s = o.shares[me]
    check(
      !s.address,
      'This share is already joined. Ask the organizer to replace the invitation to start over.',
      409,
    )
    check(
      !s.expected || address === s.expected,
      'This invitation is reserved for another wallet. Switch accounts or contact the organizer.',
      403,
    )
    check(
      address !== o.merchant &&
        !o.shares.some(
          (x, i) =>
            i !== me && (x.address === address || x.expected === address),
        ),
      o.creator
        ? 'Each participant and the recipient must use a different wallet.'
        : 'Each participant and the merchant must use a different wallet.',
    )
    const multi = asset === 'MULTI'
    if (multi) {
      check(
        !getNetwork().isMainnet &&
          Array.isArray(payload.legs) &&
          payload.legs.length >= 2 &&
          payload.legs.length <= 3 &&
          payload.legs.every(
            (l) =>
              l &&
              typeof l === 'object' &&
              Object.keys(l).every((k) =>
                ['asset', 'assetIssuer', 'amount', 'cap', 'path'].includes(k),
              ),
          ) &&
          !payload.cap &&
          !payload.path &&
          !payload.assetIssuer,
        'Review your combined assets.',
      )
    } else check(payload.legs === undefined, 'Unexpected payment breakdown.')
    const isCustomToken =
      !multi &&
      asset !== 'USDC' &&
      asset !== 'XLM' &&
      typeof asset === 'string' &&
      /^[A-Za-z0-9]{1,12}$/.test(asset) &&
      (asset === 'EURC' ||
        (typeof payload.assetIssuer === 'string' &&
          StrKey.isValidEd25519PublicKey(payload.assetIssuer)))
    check(
      multi || asset === 'USDC' || asset === 'XLM' || isCustomToken,
      'Choose a supported Stellar asset.',
    )
    const cap = asset === 'USDC' ? s.amount : payload.cap
    if (!multi) amount(cap)
    const assetIssuer =
      isCustomToken && typeof payload.assetIssuer === 'string'
        ? payload.assetIssuer
        : undefined
    const path =
      isCustomToken && Array.isArray(payload.path) && payload.path.length <= 5
        ? payload.path
        : undefined
    const minFee = me === 0 ? 100 * o.shares.length : 0
    const maxFee =
      me === 0 ? (getNetwork().isMainnet ? 50000 : 300) * o.shares.length : 0
    check(
      (payload.feePayer === undefined || payload.feePayer === (me === 0)) &&
        (payload.feeStroops === undefined ||
          (Number.isSafeInteger(payload.feeStroops) &&
            payload.feeStroops >= minFee &&
            payload.feeStroops <= maxFee)) &&
        (payload.amount === undefined ||
          amount(payload.amount) === amount(s.amount)) &&
        (payload.merchant === undefined || o.merchant === payload.merchant) &&
        (payload.reference === undefined || o.reference === payload.reference),
      'The invitation differs from this order. Review the current details.',
      409,
    )
    o.hasActivity = true
    Object.assign(s, {
      address,
      asset,
      ...(multi ? { legs: payload.legs } : { cap }),
      ...(assetIssuer ? { assetIssuer } : {}),
      ...(path ? { path } : {}),
    })
    const failedCheck = (e, isPayer) => {
      // A failed eligibility check must never leave an unverified claim.
      delete s.address
      delete s.asset
      delete s.cap
      delete s.assetIssuer
      delete s.legs
      delete s.path
      o.blocker = problem(
        o,
        e,
        isPayer ? me : null,
        'Once resolved, ' + s.name + ' can join again.',
      )
      save(row)
      check(
        false,
        o.blocker.owner === me ? o.blocker.private : o.blocker.shared,
        422,
      )
    }
    const checkSource = () => {
      if (reservedSource.get(o.shares[0].address)) {
        failedCheck(
          {
            payer: 0,
            publicMessage:
              'This fee payer is waiting for a previous order. Resolve it first or choose another wallet.',
          },
          false,
        )
      }
    }
    if (o.attempt) {
      if (me === 0) checkSource()
      try {
        await provider.payerCheck(o, me)
      } catch (e) {
        failedCheck(e, true)
      }
    }
    if (o.blocker?.owner === me) delete o.blocker
    delete s.needsChange
    checkSigningTime(o)
    // Legacy CLI fixtures only. Verified merchant orders always wait for the leader.
    if (!o.attempt && o.shares.every((x) => x.address)) return freeze(row)
    save(row)
  }
  async function freeze(row, payload) {
    const { o, me } = row
    if (o.attempt) {
      check(me === -2, 'Only the group leader can start signing.', 403)
      check(payload.revision === row.revision, stale, 409)
      check(
        o.status === 'open' &&
          o.shares.length >= 1 &&
          o.shares.every((s) => s.address),
        'Wait for everyone to join before starting.',
        409,
      )
      checkSigningTime(o)
      check(
        !reservedSource.get(o.shares[0].address),
        'This fee payer is still committed to another payment. Wait or change wallets.',
        409,
      )
    }
    let built
    try {
      built = await provider.build(o)
    } catch (e) {
      if (o.attempt) {
        o.blocker = problem(
          o,
          e,
          null,
          'Resolve this before the leader starts signing again.',
        )
        save(row)
        check(false, o.blocker.shared, 422)
      }
      check(
        false,
        e.publicMessage ||
          'Could not prepare this payment. Check accounts and quotes, then try again.',
        422,
      )
    }
    const { unsigned, hash, maxTime, fee } = built
    const time = now()
    check(
      Number.isSafeInteger(maxTime) &&
        maxTime - time >= (o.attempt ? 90 : 1) &&
        maxTime <= Math.min(o.expires, time + 300) &&
        typeof unsigned === 'string' &&
        typeof hash === 'string' &&
        /^[a-f0-9]{64}$/.test(hash),
      'No valid signing window. Refresh the checkout.',
      409,
    )
    check(
      !db.prepare('SELECT 1 FROM crew_archive WHERE hash=?').get(hash),
      'This payment was previously attempted. Wait for new terms.',
      409,
    )
    delete o.blocker
    Object.assign(o, {
      unsigned,
      hash,
      maxTime,
      fee: fee ?? String(100 * o.shares.length),
      status: 'signing',
    })
    save(row)
  }
  function withdraw(row, payload) {
    const { o, me } = row
    check(me >= 0, 'A personal link is required.', 403)
    check(o.status === 'open', 'Changes are locked after signing starts.', 409)
    const share = o.shares[me]
    if (payload.action === 'leave') {
      check(
        share.address &&
          share.address === payload.address &&
          o.reference === payload.reference &&
          o.attempt === payload.attempt,
        'Verify the wallet that joined this order.',
        403,
      )
      // A forwarded copy cannot seize an unrestricted invitation after a verified exit.
      share.expected = share.address
      delete share.address
      delete share.asset
      delete share.legs
      delete share.path
      delete share.assetIssuer
      delete share.cap
    } else {
      check(!share.address, 'Verify your wallet to leave a joined share.', 409)
      if (share.needsChange) return
    }
    if (o.blocker?.owner === me) delete o.blocker
    o.hasActivity = true
    share.needsChange = true
    save(row)
  }
  async function sign(row, payload) {
    const { o, me, sigs } = row
    check(me >= 0, 'Use a participant invitation.', 403)
    check(
      o.status === 'signing',
      'This checkout is not collecting signatures.',
      409,
    )
    const s = o.shares[me]
    check(!s.signed, 'Your signature was already accepted.', 409)
    try {
      verifyReply(
        o.unsigned,
        o.hash,
        s.address,
        payload.signed,
        getNetwork().passphrase,
      )
    } catch {
      check(
        false,
        'Invalid signature. Check your wallet, network and transaction details.',
        422,
      )
    }
    s.signed = true
    sigs[s.address] = payload.signed
    if (!o.shares.every((x) => x.signed)) {
      save(row)
      return view(row, payload.token)
    }
    const envelope = combine(o.unsigned, o.hash, sigs, getNetwork().passphrase)
    try {
      await provider.preflight(o)
    } catch (e) {
      s.signed = false
      delete sigs[s.address]
      if (e.retryable === false || now() >= o.maxTime) {
        o.status = now() >= o.maxTime ? 'expired' : 'cancelled'
        o.message =
          'Signing stopped. Checking the original payment. Do not sign or pay again.'
        o.blocker = problem(
          o,
          e,
          null,
          'Frozen terms cannot be changed. Wait for confirmation.',
        )
        row.sigs = {}
      } else {
        o.blocker = problem(
          o,
          e,
          null,
          'The last approval was not submitted. ' +
            s.name +
            ' may try the unchanged review again before expiry.',
        )
      }
      save(row)
      check(
        false,
        o.blocker.owner === me ? o.blocker.private : o.blocker.shared,
        422,
      )
    }
    check(now() < o.maxTime, 'Signing has expired.', 409)
    // Only one caller wins this durable claim. The final envelope remains in
    // memory only. On a crash or ambiguous result, recover by hash, never resend.
    row.sigs = {}
    delete o.blocker
    o.reviewSince = now()
    o.status = 'pending'
    o.message = pending
    row.next = now() + 5
    save(row)
    try {
      await provider.submit(envelope)
    } catch {
      /* Reconcile every outcome */
    }
    const current = load(o.id, payload.token)
    if (current.revision === row.revision) current.next = 0
    return poll(current, payload.token)
  }
  async function handle(payload) {
    check(
      payload && typeof payload === 'object' && !Array.isArray(payload),
      'Invalid request.',
    )
    const { action, id, token } = payload
    if (action === 'personal') {
      check(!getNetwork().isMainnet, 'Personal links are Testnet-only.', 403)
      const auth = await issue(payload)
      return { id: auth.id, leader: leaderKey(auth.admin, 1) }
    }
    if (action === 'issue') return issue(payload)
    if (action === 'recover') return recover(payload)
    if (action === 'create') return create(payload)
    const row = load(id, token)
    const { o, me } = row
    expire(row)
    if (action === 'get') return poll(row, token)
    if (action === 'prepareRefund' || action === 'submitRefund') {
      check(me === -1, 'Only the merchant can refund this order.', 403)
      if (action === 'prepareRefund') {
        check(payload.revision === row.revision, stale, 409)
        check(
          !refundActive(o) && !reservedSource.get(o.merchant),
          'Wait for the previous transaction to finish.',
          409,
        )
        o.refund = await prepareRefund(
          o,
          payload.amount,
          row.revision,
          now,
          provider,
        )
        row.next = o.refund.maxTime + 1
        save(row)
        return view(row, token)
      }
      await verifyRefund(o, payload, now)
      // Persist the claim before network I/O. Never retry an ambiguous POST.
      o.refund.status = 'pending'
      row.next = now() + 5
      save(row)
      try {
        await provider.submit(payload.signed)
      } catch {
        /* Resolve by hash only. */
      }
      const current = load(id, token)
      if (current.revision === row.revision) current.next = 0
      return poll(current, token)
    }
    if (action === 'allocate' || action === 'revise') {
      allocate(row, payload)
      return view(row, token)
    }
    if (['retry', 'deliver', 'archive', 'unarchive'].includes(action)) {
      check(me === -1, 'Only the merchant can manage this order.', 403)
      check(!o.attempt || payload.attempt === o.attempt, stale, 409)
    }
    if (action === 'archive' || action === 'unarchive') {
      check(
        !inFlight(o) &&
          !refundActive(o) &&
          (['cancelled', 'expired', 'unpaid', 'failed'].includes(o.status) ||
            (o.status === 'settled' && (o.delivered || fullyRefunded(o)))),
        'Resolve the payment and complete delivery or cancel the open order before archiving.',
        409,
      )
      const archived = action === 'archive'
      if (Boolean(o.archived) !== archived) {
        o.archived = archived
        // Respect a manual restore after automatic archiving. An unused
        // checkout still expires under the same seven-day retention policy.
        if (!archived && retention(o)?.unused === false) o.retentionDone = true
        save(row)
      }
      return view(row, token)
    }
    if (action === 'retry') {
      await retry(row, payload)
      return view(row, token)
    }
    if (action === 'deliver') {
      check(
        o.status === 'settled' &&
          o.ledger &&
          !refundActive(o) &&
          !fullyRefunded(o),
        'Only confirmed payments can be marked delivered.',
        409,
      )
      if (o.eventId) {
        const count = o.ticketCount || 1
        if (count > 1) {
          check(!o.delivered, 'All tickets on this order have been used.', 409)
          const valid = Array.from({ length: count }, (_, idx) =>
            admitCode(token, o.attempt, idx),
          )
          check(
            valid.includes(payload.admission),
            'Check the private admission code.',
            403,
          )
          const usedCodes = Array.isArray(o.checkedInCodes)
            ? [...o.checkedInCodes]
            : []
          check(
            !usedCodes.includes(payload.admission),
            'This ticket has already been used.',
            409,
          )
          usedCodes.push(payload.admission)
          o.checkedInCodes = usedCodes
          if (usedCodes.length >= count) {
            o.delivered = true
            o.deliveredAt = now()
          }
          save(row)
          return view(row, token)
        }
        check(!o.delivered, 'This ticket has already been used.', 409)
        check(
          payload.admission === admitCode(token, o.attempt, 0),
          'Check the private admission code.',
          403,
        )
      }
      if (!o.delivered) {
        o.delivered = true
        o.deliveredAt = now()
        save(row)
      }
      return view(row, token)
    }
    if (action === 'sign') return sign(row, payload)
    if (action === 'start') await freeze(row, payload)
    else if (action === 'leave' || action === 'requestChange')
      withdraw(row, payload)
    else if (action === 'join') await joinSlot(row, payload)
    else if (action === 'replace') {
      check(
        me === (o.attempt ? -2 : -1),
        'Only the group organizer can replace an invitation.',
        403,
      )
      check(
        o.status === 'open',
        'Invitations are locked once signing starts.',
        409,
      )
      const i = payload.index
      check(
        Number.isInteger(i) && i >= 0 && i < o.shares.length,
        'Select a participant.',
      )
      const share = o.shares[i]
      check(
        payload.generation === (share.generation ?? 0) &&
          (payload.previous ?? '') === (share.address ?? ''),
        stale,
        409,
      )
      share.generation = (share.generation ?? 0) + 1
      delete share.address
      delete share.needsChange
      delete share.asset
      delete share.legs
      delete share.path
      delete share.assetIssuer
      delete share.cap
      const auth = JSON.parse(row.auth)
      if (o.blocker?.owner === i) delete o.blocker
      auth[i + (o.attempt ? 2 : 1)] = digest(invite(token, i, share.generation))
      row.auth = JSON.stringify(auth)
      save(row)
    } else if (action === 'cancel') {
      const organizer = me === -2 && o.creator && !getNetwork().isMainnet
      check(
        me === -1 || organizer,
        'Only the merchant or personal organizer can cancel.',
        403,
      )
      check(!o.attempt || payload.attempt === o.attempt, stale, 409)
      if (organizer) check(payload.reference === o.reference, stale, 409)
      check(
        ['allocating', 'open', 'signing'].includes(o.status),
        'This checkout can no longer be cancelled.',
        409,
      )
      delete o.blocker
      o.status = 'cancelled'
      o.cancelledAt = now()
      o.message = o.hash
        ? 'Collection stopped. Checking payment. Existing signatures cannot be revoked. Do not repay or deliver yet.'
        : organizer
          ? 'The organizer cancelled this split.'
          : 'The merchant cancelled this checkout.'
      row.sigs = {}
      save(row)
    } else check(false, 'Unknown checkout action.')
    return view(row, token)
  }
  function maintain(row) {
    const o = row.o,
      plan = retention(o)
    if (!plan || plan.at > now() || inFlight(o)) return
    if (!plan.unused) {
      Object.assign(o, { archived: true, retentionDone: true })
      save(row)
      return
    }
    // Keep reference and request IDs reserved so a late retry cannot create
    // a second invoice. Remove seller terms, participant names and invite access.
    atomic(() => {
      row.auth = JSON.stringify(JSON.parse(row.auth).slice(0, 1))
      row.o = { id: o.id, status: 'expired', purged: true, shares: [] }
      row.sigs = {}
      save(row)
      db.prepare("UPDATE crew_orders SET terms='purged' WHERE id=?").run(o.id)
    })
  }
  async function sweep() {
    // Query once per pass, reread each row just before claiming the lease.
    // Independent worker instances share the same revision condition as UI polls.
    const due = db
      .prepare(
        `
      SELECT id FROM crew
      WHERE nextPoll<=? AND
       ((hash IS NOT NULL AND json_extract(body,'$.status') IN ('pending','expired','cancelled'))
        OR json_extract(body,'$.refund.status') IN ('ready','pending')
        OR (json_extract(body,'$.status') IN ('open','allocating','signing')
            AND coalesce(json_extract(body,'$.maxTime'),json_extract(body,'$.expires'))<=?))
      ORDER BY nextPoll LIMIT 100
    `,
      )
      .all(now(), now())
    let errors = 0
    for (const { id } of due) {
      try {
        const row = unpack(read.get(id))
        expire(row)
        if (inFlight(row.o) || refundActive(row.o)) await poll(row)
      } catch (e) {
        if (e.httpStatus !== 409) errors++
      }
    }
    const retiredRows = db
      .prepare(
        `
       SELECT id FROM crew WHERE hash IS NULL
       AND json_extract(body,'$.attempt') IS NOT NULL
       AND json_extract(body,'$.retentionDone') IS NULL
       AND json_extract(body,'$.status') IN ('expired','cancelled')
       AND coalesce(json_extract(body,'$.cancelledAt'),json_extract(body,'$.expires')) +
       CASE WHEN json_extract(body,'$.status')='expired' AND json_extract(body,'$.attempt')=1
         AND (json_extract(body,'$.hasActivity')=0 OR json_array_length(body,'$.shares')=0)
         THEN 604800 ELSE 2592000 END <= ?
       LIMIT 100`,
      )
      .all(now())
    for (const { id } of retiredRows) {
      try {
        maintain(unpack(read.get(id)))
      } catch (e) {
        if (e.httpStatus !== 409) errors++
      }
    }
    const escalated = db
      .prepare(
        "SELECT count(*) AS count FROM crew WHERE json_extract(body,'$.escalated')=1",
      )
      .get().count
    return { examined: due.length, errors, escalated }
  }
  return {
    handle,
    owner,
    history,
    integration,
    tickets,
    personalHistory,
    summary,
    activity,
    sweep,
    close: () => db.close(),
  }
}
