import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { harness, proofs, key } from './fixtures/gateway.mjs'
import { database } from '../postgres/database.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Keypair } from '@stellar/stellar-sdk'
import { createStore } from '../service/store.mjs'
import * as stellar from '../service/stellar.mjs'

import { paymentLedger } from './fixtures/payments.mjs'
import { localD1 } from './fixtures/local-d1.mjs'

async function exercise(t, DB, refund = false) {
  const run = harness(t, DB)
  const lead = Keypair.random()
  const recipient = Keypair.random()
  const payers = [lead, Keypair.random()]
  const creator = lead.publicKey()
  const merchant = recipient.publicKey()
  const { sent, parse } = paymentLedger(t, merchant, payers, () =>
    Math.floor(Date.now() / 1000),
  )
  const prove = proofs(run)
  const publish = {
    action: 'publishEvent',
    merchant,
    requestId: key(),
    title: 'Lagos Live',
    seller: 'Lagos',
    venue: 'Hall A',
    support: 'contact@example.org',
    eventDate: '2099-02-03',
    eventTime: '19:00',
    timeZone: 'Africa/Lagos',
    tiers: [
      { name: 'Standard', price: '10', capacity: 1 },
      { name: 'VIP', price: '20', capacity: 2 },
    ],
  }
  await assert.rejects(prove(publish, lead))
  await assert.rejects(prove({ ...publish, tiers: [] }, recipient))
  const event = (await prove(publish, recipient)).body.id
  assert.equal((await prove(publish, recipient)).body.id, event)
  assert.equal(
    (await prove({ action: 'myEvents', merchant }, recipient)).body.events[0]
      .id,
    event,
  )
  const available = async () =>
    (await run({ action: 'event', id: event })).body.tiers.map(
      (t) => t.available,
    )
  assert.deepEqual(await available(), [1, 2])
  const reserve = {
    action: 'reserveTicket',
    buyer: creator,
    requestId: key(),
    tier: 0,
    id: event,
    total: '0.1',
  }
  await assert.rejects(run(reserve))
  const { body: link } = await prove(reserve, lead)
  const { id, leader } = link
  assert.equal(link.admin, undefined)
  assert.deepEqual((await prove(reserve, lead)).body, link)
  await assert.rejects(
    prove(
      { ...reserve, requestId: key(), buyer: payers[1].publicKey() },
      payers[1],
    ),
  )
  assert.deepEqual(await available(), [0, 2])
  const get = async (token = leader) =>
    (await run({ action: 'get', id, token })).body
  const { reference, total, admission } = await get()
  assert.equal(admission, undefined)
  assert.equal(total, '10')
  const allocate = (shares) =>
    run({ action: 'allocate', id, token: leader, shares })
  const shares = [
    { amount: '4', name: 'Ada' },
    { amount: '6', name: 'Tobi' },
  ]
  const {
    body: { invites },
  } = await allocate(shares)
  assert.equal(new Set(invites).size, 2)
  const join = (i, k) =>
    prove(
      {
        action: 'join',
        id,
        token: invites[i],
        address: k.publicKey(),
        merchant,
        reference,
        attempt: 1,
        asset: 'USDC',
        amount: shares[i].amount,
        cap: shares[i].amount,
        feePayer: i === 0,
        feeStroops: i === 0 ? 200 : 0,
      },
      k,
    )
  await assert.rejects(join(0, recipient))
  for (const [i, k] of payers.entries()) {
    const payer = await get(invites[i])
    assert.equal(payer.ticketBuyer, undefined)
    assert.equal(payer.invites, undefined)
    await join(i, k)
    if (!i) await assert.rejects(join(1, k))
  }
  assert.equal(sent.length, 0)
  await run({
    action: 'start',
    id,
    token: leader,
    revision: (await get()).revision,
  })
  for (const [i, k] of payers.entries()) {
    const tx = parse((await get(invites[i])).unsigned)
    assert.ok(tx.operations.every((op) => op.destination === merchant))
    assert.equal(tx.operations[i].source, k.publicKey())
    assert.equal(Number(tx.operations[i].amount), Number(shares[i].amount))
    tx.sign(k)
    await run({ action: 'sign', id, token: invites[i], signed: tx.toXDR() })
  }
  assert.equal((await get()).status, 'settled')
  assert.equal(sent.length, 1)

  const find = { action: 'myTickets', id: event, buyer: creator }
  await assert.rejects(prove(find, payers[1]))
  assert.equal((await prove(find, lead)).body.links[0].leader, leader)
  assert.equal(
    (await prove({ ...find, buyer: payers[1].publicKey() }, payers[1])).body
      .links.length,
    0,
  )
  const history = await prove({ action: 'history', merchant }, recipient)
  const ticket = history.body.orders.find((order) => order.id === id)
  assert.equal(ticket.eventId, event)
  assert.equal(ticket.admission, undefined)
  const code = (await get()).admission
  assert.equal(code.length, 12)
  assert.equal((await get(invites[0])).admission, undefined)
  const {
    body: { admin },
    cookie,
  } = await prove({ action: 'recover', merchant, reference }, recipient)
  const admit = {
    action: 'deliver',
    id,
    token: admin,
    reference,
    attempt: 1,
    admission: code,
  }
  const recoveredStatus = async () =>
    (await prove(find, lead)).body.links[0].status
  assert.equal(await recoveredStatus(), 'Paid · Show entry code')
  if (refund) {
    const command = async (action, details = {}) =>
      (await run({ action, id, token: admin, ...details }, cookie)).body
    const { revision } = await command('get')
    const { refund: plan } = await command('prepareRefund', {
      amount: '10',
      revision,
    })
    assert.equal(await recoveredStatus(), 'Refund pending')
    assert.equal((await get()).admission, undefined)
    const tx = parse(plan.unsigned)
    tx.sign(recipient)
    await command('submitRefund', { hash: plan.hash, signed: tx.toXDR() })
    assert.equal((await command('get')).refunded, '10.0000000')
    assert.equal(await recoveredStatus(), 'Refunded')
    assert.equal((await get()).admission, undefined)
    await assert.rejects(prove(admit, recipient))
    return
  }
  await assert.rejects(prove({ ...admit, admission: 'wrong' }, recipient))
  assert.equal((await prove(admit, recipient)).body.delivered, true)
  assert.equal(await recoveredStatus(), 'Checked in')
  await assert.rejects(prove(admit, recipient))
  assert.equal((await get()).admission, undefined)
  assert.deepEqual(await available(), [0, 2])
}
test('Tickets · SQLite publish, hold, split and single admission', (t) =>
  exercise(t))
test('Tickets · D1 publish, hold, split and single admission', (t) =>
  exercise(t, localD1(t)))
test('Tickets · an expired seat can be taken once and never restarted', async (t) => {
  let now = 1900000000
  const store = createStore(
    { merchantCheck: async () => {} },
    ':memory:',
    () => now,
  )
  t.after(() => store.close())
  const merchant = Keypair.random().publicKey()
  const { id } = await store.tickets({
    action: 'publishEvent',
    merchant,
    requestId: key(),
    title: 'Test',
    seller: 'Test',
    venue: 'Hall',
    support: 'email',
    eventDate: '2099-02-03',
    eventTime: '19:00',
    timeZone: 'Africa/Lagos',
    tiers: [{ name: 'VIP', price: '3', capacity: 1 }],
  })
  const reserve = () =>
    store.tickets({
      action: 'reserveTicket',
      buyer: Keypair.random().publicKey(),
      id,
      tier: 0,
      requestId: key(),
    })
  const results = await Promise.allSettled([reserve(), reserve()])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const first = results.find((r) => r.value).value
  const get = () =>
    store.handle({ action: 'get', id: first.id, token: first.leader })
  const { reference } = await get()
  now += 901
  const next = await reserve()
  assert.notEqual(next.id, first.id)
  assert.equal((await get()).status, 'expired')
  const { admin } = await store.handle({
    action: 'recover',
    merchant,
    reference,
  })
  await assert.rejects(
    store.handle({ action: 'retry', id: first.id, token: admin, attempt: 1 }),
  )
  const solo = await store.handle({
    action: 'allocate',
    id: next.id,
    token: next.leader,
    shares: [{ name: 'Ada', amount: '3' }],
  })
  assert.equal(solo.invites.length, 1)
})

const url = process.env.CREW_PERSONAL_TEST_DATABASE_URL
if (url)
  test('Tickets · PostgreSQL payment and admission', async (t) => {
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname),
    )
    const db = database(url)
    t.after(() => db.close())
    await exercise(t, db)
  })

test('Ticket recovery reflects pending and completed refunds and blocks entry', (t) =>
  exercise(t, null, true))
test('D1 ticket recovery reflects pending and completed refunds', (t) =>
  exercise(t, localD1(t), true))

test('Tickets · myEvents returns live inventory stats and publicEvents hides unlisted events', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'crew-ticket-stats-'))
  const merchant = Keypair.random().publicKey()
  const buyer = Keypair.random().publicKey()
  const now = Math.floor(Date.now() / 1000)
  const store = createStore(
    { merchantCheck: async () => ({ ok: true }) },
    join(dir, 'stats.sqlite'),
    () => now,
  )
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const baseEvent = {
    action: 'publishEvent',
    merchant,
    seller: 'Courtyard',
    venue: 'Lagos Hall',
    eventDate: '2027-06-10',
    eventTime: '19:00',
    timeZone: 'Africa/Lagos',
    support: 'hi@example.com',
    tiers: [{ name: 'VIP', price: '10', capacity: 2 }],
  }
  const pub = await store.tickets({
    ...baseEvent,
    title: 'Public Night',
    description: 'Doors open at 6pm.',
    listed: true,
    requestId: key(),
  })
  const priv = await store.tickets({
    ...baseEvent,
    title: 'Secret Dinner',
    listed: false,
    requestId: key(),
  })
  await store.tickets({
    action: 'reserveTicket',
    id: pub.id,
    buyer,
    tier: 0,
    requestId: key(),
  })
  const mine = await store.tickets({ action: 'myEvents', merchant, offset: 0 })
  const pubMine = mine.events.find((e) => e.id === pub.id)
  assert.equal(pubMine.stats.totalCapacity, 2)
  assert.equal(pubMine.stats.totalHeld, 1)
  assert.equal(pubMine.stats.totalAvailable, 1)
  assert.equal(pubMine.stats.totalSold, 0)
  assert.equal(pubMine.description, 'Doors open at 6pm.')
  const listing = await store.tickets({
    action: 'publicEvents',
    query: 'Public',
  })
  assert.equal(listing.events.length, 1)
  assert.equal(listing.events[0].id, pub.id)
  assert.equal(listing.events[0].merchant, undefined)
  assert.equal(listing.events[0].stats.totalHeld, 1)
  assert.equal(listing.events[0].stats.totalAvailable, 1)
  const all = await store.tickets({ action: 'publicEvents' })
  assert.equal(
    all.events.some((e) => e.id === priv.id),
    false,
  )
})

test('Event image upload rejects >1MB, SVG, and spoofed magic bytes; accepts valid PNG', async (t) => {
  const { POST, GET } = await import('../app/api/event-image/route.ts')
  const { GET: getImage } = await import(
    '../app/api/event-image/[name]/route.ts'
  )
  const status = await (await GET()).json()
  assert.equal(status.maxBytes, 1024 * 1024)
  const makeReq = (file) => {
    const form = new FormData()
    form.append('file', file)
    return new Request('http://localhost/api/event-image', {
      method: 'POST',
      headers: { origin: 'http://localhost' },
      body: form,
    })
  }
  const svg = new File(['<svg></svg>'], 'x.svg', { type: 'image/svg+xml' })
  assert.equal((await POST(makeReq(svg))).status, 400)
  const spoof = new File(['not a png'], 'x.png', { type: 'image/png' })
  assert.equal((await POST(makeReq(spoof))).status, 400)
  const huge = new File([new Uint8Array(1024 * 1024 + 10)], 'big.png', {
    type: 'image/png',
  })
  assert.equal((await POST(makeReq(huge))).status, 413)
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
  ])
  const valid = new File([pngBytes], 'cover.png', { type: 'image/png' })
  const uploaded = await POST(makeReq(valid))
  assert.equal(uploaded.status, 201)
  const { url: imgUrl } = await uploaded.json()
  assert.match(imgUrl, /^\/api\/event-image\/[a-f0-9-]{36}\.png$/)
  const name = imgUrl.split('/').pop()
  const fetched = await getImage(new Request('http://localhost' + imgUrl), {
    params: Promise.resolve({ name }),
  })
  assert.equal(fetched.status, 200)
  assert.equal(fetched.headers.get('content-type'), 'image/png')
  t.after(() =>
    rmSync(join(process.cwd(), 'local', 'uploads', name), { force: true }),
  )
})

test('Tickets · multi-ticket bundle reserves N slots, issues N distinct codes, and checks each in once', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'crew-ticket-bundle-'))
  const merchant = Keypair.random().publicKey()
  const buyer = Keypair.random()
  let now = Math.floor(Date.now() / 1000)
  const settled = new Map()
  const provider = {
    merchantCheck: async () => ({ ok: true }),
    preflight: async () => ({ fee: '300' }),
    submit: async (tx) => {
      const hash = Buffer.from(tx.hash()).toString('hex')
      settled.set(hash, tx)
      return { hash, ledger: 50 }
    },
    build: async () => ({}),
    reconcile: async () => ({}),
  }
  const store = createStore(provider, join(dir, 'bundle.sqlite'), () => now)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const ev = await store.tickets({
    action: 'publishEvent',
    merchant,
    seller: 'Courtyard',
    title: 'Group Concert',
    venue: 'Lagos Hall',
    eventDate: '2027-07-01',
    eventTime: '20:00',
    timeZone: 'Africa/Lagos',
    support: 'hi@example.com',
    tiers: [{ name: 'Regular', price: '10', capacity: 5 }],
    requestId: key(),
  })
  const hold = await store.tickets({
    action: 'reserveTicket',
    id: ev.id,
    buyer: buyer.publicKey(),
    tier: 0,
    quantity: 3,
    requestId: key(),
  })
  const beforePay = await store.handle({
    action: 'get',
    id: hold.id,
    token: hold.leader,
  })
  assert.equal(beforePay.total, '30')
  assert.equal(beforePay.quantity, '3')
  assert.equal(beforePay.ticketCount, 3)

  const statsHeld = (await store.tickets({ action: 'event', id: ev.id })).stats
  assert.equal(statsHeld.totalHeld, 3)
  assert.equal(statsHeld.totalAvailable, 2)

  // Another buyer requesting 3 when only 2 are left must fail cleanly.
  await assert.rejects(
    store.tickets({
      action: 'reserveTicket',
      id: ev.id,
      buyer: Keypair.random().publicKey(),
      tier: 0,
      quantity: 3,
      requestId: key(),
    }),
    /Only 2 ticket/,
  )

  // Verify merchant recovery never exposes unused admission codes.
  const { admin } = await store.handle({
    action: 'recover',
    merchant,
    reference: beforePay.reference,
  })
  // Simulate direct solo settlement via internal test harness isn't needed — mark
  // the order settled cleanly through a sqlite update mirroring ledger confirmation.
  const { DatabaseSync } = await import('node:sqlite')
  const raw = new DatabaseSync(join(dir, 'bundle.sqlite'))
  const row = raw.prepare('SELECT body FROM crew WHERE id=?').get(hold.id)
  const parsed = JSON.parse(row.body)
  parsed.status = 'settled'
  parsed.ledger = 100
  parsed.hash = 'a'.repeat(64)
  raw.prepare('UPDATE crew SET body=?, hash=? WHERE id=?').run(
    JSON.stringify(parsed),
    parsed.hash,
    hold.id,
  )
  raw.close()

  const buyerView = await store.handle({
    action: 'get',
    id: hold.id,
    token: hold.leader,
  })
  assert.equal(buyerView.admissions.length, 3)
  const codes = buyerView.admissions.map((a) => a.code)
  assert.equal(new Set(codes).size, 3)

  const merchantView = await store.handle({
    action: 'get',
    id: hold.id,
    token: admin,
  })
  assert.equal(merchantView.admissions, undefined)

  // Check in code 1 -> partial (delivered still false), then duplicate fails.
  const after1 = await store.handle({
    action: 'deliver',
    id: hold.id,
    token: admin,
    reference: beforePay.reference,
    attempt: 1,
    admission: codes[0],
  })
  assert.equal(after1.delivered, false)
  assert.equal(after1.checkedInCount, 1)
  await assert.rejects(
    store.handle({
      action: 'deliver',
      id: hold.id,
      token: admin,
      reference: beforePay.reference,
      attempt: 1,
      admission: codes[0],
    }),
    /already been used/,
  )
  // Check in codes 2 and 3 -> delivered becomes true & stats reflect all 3!
  await store.handle({
    action: 'deliver',
    id: hold.id,
    token: admin,
    reference: beforePay.reference,
    attempt: 1,
    admission: codes[1],
  })
  const after3 = await store.handle({
    action: 'deliver',
    id: hold.id,
    token: admin,
    reference: beforePay.reference,
    attempt: 1,
    admission: codes[2],
  })
  assert.equal(after3.delivered, true)
  assert.equal(after3.checkedInCount, 3)
  const finalStats = (await store.tickets({ action: 'event', id: ev.id })).stats
  assert.equal(finalStats.totalSold, 3)
  assert.equal(finalStats.totalAvailable, 2)
  assert.equal(finalStats.totalCheckedIn, 3)
  assert.equal(finalStats.grossUsdc, '30')
})
