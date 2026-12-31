import { slotKeys, pgInventory, d1Inventory } from '../service/ticket-inventory.mjs'
import {
  summaryQuery,
  formatSummary,
  slots,
  payerPath,
} from '../service/reporting.mjs'
import { personalOwner } from '../service/checkout-context.mjs'
import { retention } from '../service/retention.mjs'
import { getNetwork } from '../service/network.mjs'
import { createHash } from './crypto.mjs'

const netId = () => getNetwork().id

export const digest = (value) =>
  createHash('sha256').update(value).digest('hex')
export const now = () => Math.floor(Date.now() / 1000)
export const sql = (db, q, ...args) => db.prepare(q).bind(...args)
export const conflict = () =>
  Object.assign(Error('Conflict'), {
    publicMessage:
      'This order changed. Refresh to see who joined or signed before continuing.',
    httpStatus: 409,
    conflict: true,
  })

export async function checkKey(env) {
  const key = env.CREW_ORDER_KEY
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key))
    throw Error('Missing installation key')
  const db = env.DB
  const tag = digest('crew/order-key/' + key)
  const row = await db
    .prepare(
      'SELECT (SELECT fingerprint FROM crew_meta WHERE id=1) AS fingerprint, EXISTS(SELECT 1 FROM checkout) AS legacy, EXISTS(SELECT 1 FROM crew_order) AS initialized',
    )
    .first()
  if (row.legacy) {
    // Owner-only Sites pilot may have initialized an empty v1 snapshot.
    // Preserve it untouched. Never allow a parallel store with legacy orders.
    const { results } = await db.prepare('SELECT payload FROM checkout').all()
    for (const record of results) {
      const { data, sessions, pending } = JSON.parse(record.payload)
      if (
        !Array.isArray(data?.crew) ||
        !Array.isArray(data?.orders) ||
        !Object.values(data).every(
          (rows) => Array.isArray(rows) && rows.length === 0,
        ) ||
        !Array.isArray(sessions) ||
        sessions.length ||
        !Array.isArray(pending) ||
        pending.length
      )
        throw Error('Migrate old pilot offline')
    }
  }
  if (!row.fingerprint && !row.initialized) {
    await sql(
      db,
      'INSERT OR IGNORE INTO crew_meta(id,fingerprint) VALUES(1,?)',
      tag,
    ).run()
    row.fingerprint = (
      await db.prepare('SELECT fingerprint FROM crew_meta WHERE id=1').first()
    ).fingerprint
  }
  if (row.fingerprint !== tag) throw Error('Restore the installation key')
  return !!row.initialized
}

export async function merchantSummary(db, merchant, ts) {
  const row = await sql(
    db,
    summaryQuery(db.dialect || 'd1'),
    netId(),
    merchant,
    ts,
    ts + 900,
  ).first()
  return formatSummary(row, ts)
}

export async function readOrders(db, intent) {
  const { id, reference } = intent
  let { merchant, action } = intent
  if (['sdkCreate', 'sdkStatus', 'sdkRotate', 'sdkRevoke'].includes(action)) {
    if (typeof merchant !== 'string' || !/^G[A-Z2-7]{55}$/.test(merchant))
      return []
    const config = await sql(
      db,
      'SELECT version,payload FROM crew_order WHERE network=? AND merchant=? AND ref=?',
      netId(),
      'sdk/' + merchant,
      'v1',
    ).first()
    if (!config) return []
    if (
      !['sdkCreate', 'sdkStatus'].includes(action) ||
      typeof reference !== 'string'
    )
      return [config]
    const order = await sql(
      db,
      'SELECT version,payload FROM crew_order WHERE network=? AND merchant=? AND ref=?',
      netId(),
      merchant,
      reference.toLowerCase(),
    ).first()
    return order ? [config, order] : [config]
  }
  if (action === 'publicEvents') {
    const net = netId()
    const events = (
      await sql(
        db,
        "SELECT id,version,payload FROM crew_order WHERE network=? AND merchant LIKE 'events/%' ORDER BY rowid DESC LIMIT 60",
        net,
      ).all()
    ).results
    const seen = new Set(events.map((r) => r.id))
    const all = [...events]
    for (const row of events) {
      const e = JSON.parse(JSON.parse(row.payload).crew[0].body)
      if (e.status !== 'catalog' || e.listed === false) continue
      const prefix = 'tk-' + digest(e.id).slice(0, 24) + '-'
      const sales = await sql(
        db,
        db.dialect === 'postgres' ? pgInventory : d1Inventory,
        slotKeys(e, prefix),
        net,
        e.merchant,
      ).all()
      for (const s of sales.results) {
        if (!seen.has(s.id)) {
          seen.add(s.id)
          all.push(s)
        }
      }
    }
    return all
  }
  if (action === 'publishEvent' || action === 'myEvents') {
    if (typeof merchant !== 'string' || !/^G[A-Z2-7]{55}$/.test(merchant))
      return []
    merchant = 'events/' + merchant
    if (action === 'publishEvent') {
      if (typeof intent.requestId !== 'string') return []
      const row = await sql(
        db,
        'SELECT version,payload FROM crew_order WHERE network=? AND merchant=? AND ref=?',
        netId(),
        merchant,
        digest(intent.requestId),
      ).first()
      return row ? [row] : []
    }
    const net = netId()
    const hasCursor = Number.isSafeInteger(intent.cursor) && intent.cursor > 0
    const rows = (
      await (hasCursor
        ? sql(
            db,
            "SELECT id,version,payload FROM crew_order WHERE network=? AND merchant=? AND rowid<? AND json_extract(payload,'$.orders[0].terms')!='purged' ORDER BY rowid DESC LIMIT 31",
            net,
            merchant,
            intent.cursor,
          )
        : sql(
            db,
            "SELECT id,version,payload FROM crew_order WHERE network=? AND merchant=? AND json_extract(payload,'$.orders[0].terms')!='purged' ORDER BY rowid DESC LIMIT 31 OFFSET ?",
            net,
            merchant,
            Number.isSafeInteger(intent.offset) &&
              intent.offset >= 0 &&
              intent.offset <= 1000000
              ? intent.offset
              : 0,
          )
      ).all()
    ).results.reverse()
    const seen = new Set(rows.map((r) => r.id))
    const all = [...rows]
    for (const row of rows) {
      const e = JSON.parse(JSON.parse(row.payload).crew[0].body)
      if (e.status !== 'catalog') continue
      const prefix = 'tk-' + digest(e.id).slice(0, 24) + '-'
      const sales = await sql(
        db,
        db.dialect === 'postgres' ? pgInventory : d1Inventory,
        slotKeys(e, prefix),
        net,
        e.merchant,
      ).all()
      for (const s of sales.results) {
        if (!seen.has(s.id)) {
          seen.add(s.id)
          all.push(s)
        }
      }
    }
    return all
  }
  if (action === 'personal' || action === 'personalHistory') {
    if (
      typeof intent.creator !== 'string' ||
      !/^G[A-Z2-7]{55}$/.test(intent.creator)
    )
      return []
    merchant = personalOwner(intent.creator)
    action = action === 'personal' ? 'issue' : 'history'
  }
  const net = netId()
  if (['logout', 'challenge'].includes(action)) return []
  if (action === 'activity') {
    if (
      typeof intent.payer !== 'string' ||
      !/^G[A-Z2-7]{55}$/.test(intent.payer)
    )
      return []
    const { before, payer, offset = 0 } = intent
    if (
      before !== undefined &&
      (typeof before !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(before))
    )
      return []
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
      return []
    const pg = db.dialect === 'postgres'
    const predicate = pg
      ? "((payload::json #>> '{crew,0,body}')::jsonb -> 'shares') @> ?::jsonb"
      : slots.map((i) => payerPath(i, true) + '=?').join(' OR ')
    const result = await sql(
      db,
      `SELECT version,payload FROM crew_order WHERE network=? AND (${predicate})
        AND json_extract(payload,'$.orders[0].terms')!='purged'
        ${before ? 'AND rowid < (SELECT rowid FROM crew_order WHERE network=? AND id=?)' : ''}
        ORDER BY rowid DESC LIMIT 31 OFFSET ?`,
      net,
      ...(pg ? [JSON.stringify([{ address: payer }])] : slots.map(() => payer)),
      ...(before ? [net, before] : []),
      offset,
    ).all()
    return result.results.reverse()
  }
  if (['history', 'recover', 'issue'].includes(action)) {
    if (typeof merchant !== 'string') return []
    if (action === 'history') {
      const hasCursor = Number.isSafeInteger(intent.cursor) && intent.cursor > 0
      return (
        await (
          hasCursor
            ? sql(
                db,
                "SELECT version,payload FROM crew_order WHERE network=? AND merchant=? AND rowid<? AND json_extract(payload,'$.orders[0].terms')!='purged' ORDER BY rowid DESC LIMIT 31",
                net,
                merchant,
                intent.cursor,
              )
            : sql(
                db,
                "SELECT version,payload FROM crew_order WHERE network=? AND merchant=? AND json_extract(payload,'$.orders[0].terms')!='purged' ORDER BY rowid DESC LIMIT 31 OFFSET ?",
                net,
                merchant,
                Number.isSafeInteger(intent.offset) &&
                  intent.offset >= 0 &&
                  intent.offset <= 1000000
                  ? intent.offset
                  : 0,
              )
        ).all()
      ).results.reverse()
    }
    if (typeof reference !== 'string') return []
    const row = await sql(
      db,
      'SELECT version,payload FROM crew_order WHERE network=? AND merchant=? AND ref=?',
      net,
      merchant,
      reference.trim().normalize('NFKC').trim().toLowerCase(),
    ).first()
    return row ? [row] : []
  }
  if (typeof id !== 'string') return []
  const row = await sql(
    db,
    'SELECT version,payload FROM crew_order WHERE network=? AND id=?',
    net,
    id,
  ).first()
  if (row && ['event', 'reserveTicket', 'myTickets'].includes(action)) {
    const e = JSON.parse(JSON.parse(row.payload).crew[0].body)
    if (e.status === 'catalog') {
      const prefix = 'tk-' + digest(id).slice(0, 24) + '-'
      const sales = await sql(
        db,
        db.dialect === 'postgres' ? pgInventory : d1Inventory,
        slotKeys(e, prefix),
        net,
        e.merchant,
      ).all()
      if (
        action === 'reserveTicket' &&
        typeof intent.requestId === 'string' &&
        typeof intent.buyer === 'string'
      ) {
        const request = digest(
          JSON.stringify([id, intent.buyer, intent.requestId]),
        ).slice(0, 32)
        const prior = await sql(
          db,
          'SELECT id,version,payload FROM crew_order WHERE network=? AND merchant=? AND id=(SELECT owner FROM crew_claim WHERE claim=?)',
          net,
          e.merchant,
          net + '/' + e.merchant + '/' + digest(request),
        ).first()
        if (prior && !sales.results.some((r) => r.id === prior.id))
          sales.results.push(prior)
      }
      return [row, ...sales.results]
    }
  }
  return row ? [row] : []
}

// Each order owns its complete journal, including the settlement outbox.
// Source exclusivity and transaction/request uniqueness are enforced by SQL.
export async function writeOrder(db, data, version) {
  const { merchant, ref, id } = data.orders[0]
  const { activeSource, nextPoll, body, hash } = data.crew[0]
  const o = JSON.parse(body)
  const checking =
    hash && ['pending', 'cancelled', 'expired'].includes(o.status)
  const refundDue = ['ready', 'pending'].includes(o.refund?.status)
  const due =
    refundDue || checking
      ? nextPoll
      : ['open', 'allocating', 'signing'].includes(o.status)
        ? (o.maxTime ?? o.expires)
        : (retention(o)?.at ?? null)
  const stale =
    o.refund?.status === 'pending'
      ? o.refund.maxTime + 600
      : checking
        ? (o.reviewSince ?? o.maxTime) + 600
        : null
  const net = netId()
  const args = [JSON.stringify(data), activeSource, due, stale, now(), id]
  try {
    const cmd = version
      ? sql(
          db,
          'UPDATE crew_order SET payload=?,source=?,due=?,stale=?,updated=?,version=version+1 WHERE id=? AND network=? AND version=? RETURNING version',
          ...args,
          net,
          version,
        )
      : sql(
          db,
          'INSERT INTO crew_order(payload,source,due,stale,updated,id,network,merchant,ref,version) VALUES(?,?,?,?,?,?,?,?,?,1) RETURNING version',
          ...args,
          net,
          merchant,
          ref,
        )
    if ((await cmd.first())?.version !== version + 1) throw conflict()
  } catch (e) {
    if (/UNIQUE constraint failed/.test(e.message)) {
      const err = conflict()
      if (e.message.includes('crew_order.source'))
        err.publicMessage =
          'The fee payer is committed to another order. Wait or choose a different wallet.'
      if (e.message.includes('crew_claim'))
        err.publicMessage =
          'That request or payment already belongs to an earlier order. Check order history.'
      throw err
    }
    throw e
  }
}

export function snapshot(rows) {
  const prior = new Map()
  const data = {}
  for (const row of rows) {
    const order = JSON.parse(row.payload)
    prior.set(order.crew[0].id, row)
    for (const [k, v] of Object.entries(order)) (data[k] ??= []).push(...v)
  }
  return {
    data,
    async flush(db) {
      for (const { id } of data.crew) {
        const order = Object.fromEntries(
          Object.entries(data).map(([k, v]) => [
            k,
            v.filter((r) => r.id === id),
          ]),
        )
        const old = prior.get(id)
        const payload = JSON.stringify(order)
        if (old?.payload === payload) continue
        const version = old?.version ?? 0
        await writeOrder(db, order, version)
        prior.set(id, { version: version + 1, payload })
      }
    },
  }
}

export async function credentials(db, cookie, proof) {
  const net = netId()
  const key = cookie.match(/(?:^|;\s*)crew_view=([\w-]{43})(?:;|$)/)?.[1]
  const sessions = new Map(),
    pending = new Map()
  if (key) {
    const row = await sql(
      db,
      'SELECT payload FROM crew_auth WHERE digest=? AND expiry>?',
      digest(net + '/session/' + key),
      Date.now(),
    ).first()
    if (row) sessions.set(key, JSON.parse(row.payload))
  }
  const nonce = proof?.nonce
  if (typeof nonce === 'string' && /^[\w-]{32}$/.test(nonce)) {
    // Consume once across all isolates, even for an invalid signature.
    const row = await sql(
      db,
      'DELETE FROM crew_auth WHERE digest=? RETURNING payload',
      digest(net + '/proof/' + nonce),
    ).first()
    if (row) pending.set(nonce, JSON.parse(row.payload))
  }
  return {
    sessions,
    pending,
    async save(s, p) {
      if (key && !s.has(key) && sessions.has(key))
        await sql(
          db,
          'DELETE FROM crew_auth WHERE digest=?',
          digest(net + '/session/' + key),
        ).run()
      for (const [k, v] of s)
        if (k !== key) await add(net + '/session/' + k, v.expiry, v)
      for (const [k, v] of p)
        if (k !== nonce) await add(net + '/proof/' + k, v.expires, v)
    },
  }
  async function add(k, expiry, v) {
    await sql(
      db,
      'INSERT INTO crew_auth VALUES(?,?,?)',
      digest(k),
      expiry,
      JSON.stringify(v),
    ).run()
  }
}

export async function budget(db, action, limit, account) {
  return !!(await sql(
    db,
    'INSERT INTO crew_budget VALUES(?,?,1) ON CONFLICT(minute,action) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',
    Math.floor(now() / 60),
    account ? action + '/' + digest(netId() + '/' + account) : action,
    limit,
  ).first())
}
