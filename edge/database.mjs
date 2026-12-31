import { sqliteInventory } from '../service/ticket-inventory.mjs'
// A request-scoped snapshot for the fixed statements in service/store.mjs.
// Persistence and cross-request isolation belong to the D1 compare-and-swap
// boundary. Never submit a transaction until the pending snapshot is durable.
const tables = ['crew', 'orders', 'requests', 'archive', 'replaced', 'outbox']
const normalize = (sql) => sql.trim().toLowerCase().replace(/\s+/g, ' ')
const insert = { changes: 1 },
  unchanged = { changes: 0 }
function unique(conflict) {
  if (conflict)
    throw Object.assign(new Error('Duplicate record.'), { errcode: 2067 })
}
function match(rows, predicate) {
  const row = rows.find(predicate)
  if (row) return { ...row }
}
const exists = (rows, predicate) =>
  rows.some(predicate) ? { 1: 1 } : undefined
const checkArgs = (args) => {
  if (args.some((v) => v == null)) throw Error('Missing required field.')
}
export class DatabaseSync {
  constructor(file) {
    this.data = file.data ??= {}
    for (const table of tables) {
      if (!Object.hasOwn(this.data, table)) this.data[table] = []
      if (!Array.isArray(this.data[table]))
        throw Error('Invalid checkout table.')
    }
  }
  close() {}
  exec(sql) {
    const q = normalize(sql)
    if (
      q.startsWith('pragma busy_timeout=5000;') &&
      q.includes('create table if not exists crew(')
    )
      return
    if (q === 'begin immediate' && !this.before) {
      this.before = Object.fromEntries(
        tables.map((k) => [k, this.data[k].slice()]),
      )
      return
    }
    if (this.before && (q === 'commit' || q === 'rollback')) {
      // Rows contain scalar fields only and updates replace entire row objects.
      if (q === 'rollback') Object.assign(this.data, this.before)
      this.before = undefined
      return
    }
    throw Error('Unknown checkout transaction.')
  }
  prepare(sql) {
    const db = this.data
    if (
      normalize(sql).startsWith(
        'select id from crew where hash is null and json_extract(body,',
      )
    )
      return {
        all: () => db.crew.filter((r) => !r.hash).map((r) => ({ id: r.id })),
      }
    if (
      normalize(sql) ===
      "select id,body from crew where json_extract(body,'$.status')='catalog'"
    )
      return {
        all: () =>
          db.crew
            .filter((r) => {
              try {
                return JSON.parse(r.body).status === 'catalog'
              } catch {
                return false
              }
            })
            .map((r) => ({ id: r.id, body: r.body })),
      }
    switch (normalize(sql)) {
      case normalize(sqliteInventory):
        // The durable query already selected one generation per slot. A
        // request replay can additionally preload one older generation.
        return {
          all: (keys, merchant) => {
            const slots = new Set(JSON.parse(keys))
            const bodies = new Map(db.crew.map((c) => [c.id, c.body]))
            return db.orders
              .filter(
                (o) =>
                  o.merchant === merchant &&
                  slots.has(o.ref.slice(0, o.ref.lastIndexOf('-') + 1)),
              )
              .map((o) => ({ ref: o.ref, body: bodies.get(o.id) }))
          },
        }
      case 'select * from crew where id=?':
        return { get: (id) => match(db.crew, (r) => r.id === id) }
      case 'select 1 from crew_orders limit 1':
        return { get: () => (db.orders.length ? { 1: 1 } : undefined) }
      case 'select id,terms from crew_orders where merchant=? and ref=?':
        return {
          get(merchant, ref) {
            const r = db.orders.find(
              (o) => o.merchant === merchant && o.ref === ref,
            )
            if (r) return { id: r.id, terms: r.terms }
          },
        }
      case 'select id from crew_requests where merchant=? and request=?':
        return {
          get(merchant, request) {
            const r = db.requests.find(
              (o) => o.merchant === merchant && o.request === request,
            )
            if (r) return { id: r.id }
          },
        }
      case 'select 1 from crew_replaced where id=? and digest=?':
        return {
          get: (id, digest) =>
            exists(db.replaced, (r) => r.id === id && r.digest === digest),
        }
      case 'select 1 from crew where activesource=?':
        return {
          get: (source) =>
            exists(db.crew, (r) => source != null && r.activeSource === source),
        }
      case 'select 1 from crew_archive where hash=?':
        return {
          get: (hash) =>
            exists(db.archive, (r) => hash != null && r.hash === hash),
        }
      case 'select count(*) n from crew_outbox':
        return { get: () => ({ n: db.outbox.length }) }
      case "select count(*) as count from crew where json_extract(body,'$.escalated')=1":
        return {
          get: () => ({
            count: db.crew.filter((r) => JSON.parse(r.body).escalated === true)
              .length,
          }),
        }
      case "update crew_orders set terms='purged' where id=?":
        return {
          run(id) {
            const i = db.orders.findIndex((r) => r.id === id)
            if (i < 0) throw Error('Missing order')
            db.orders[i] = { ...db.orders[i], terms: 'purged' }
            return insert
          },
        }
      case "select c.* from crew c join crew_orders m on c.id=m.id where m.merchant=? and m.terms!='purged' order by m.rowid desc limit ? offset ?":
        return {
          // D1 already selected the requested page in reverse rowid order.
          all: (merchant, limit) =>
            db.orders
              .filter((r) => r.merchant === merchant && r.terms !== 'purged')
              .slice(-limit)
              .reverse()
              .map(({ id }) => match(db.crew, (r) => r.id === id)),
        }
      case "select id from crew where nextpoll<=? and ((hash is not null and json_extract(body,'$.status') in ('pending','expired','cancelled')) or json_extract(body,'$.refund.status') in ('ready','pending') or (json_extract(body,'$.status') in ('open','allocating','signing') and coalesce(json_extract(body,'$.maxtime'),json_extract(body,'$.expires'))<=?)) order by nextpoll limit 100":
        return {
          all: (due, until) =>
            db.crew
              .filter((r) => {
                if (r.nextPoll > due) return false
                const o = JSON.parse(r.body)
                return (
                  ['ready', 'pending'].includes(o.refund?.status) ||
                  (r.hash != null &&
                    ['pending', 'expired', 'cancelled'].includes(o.status)) ||
                  (['open', 'allocating', 'signing'].includes(o.status) &&
                    (o.maxTime ?? o.expires) <= until)
                )
              })
              .sort((a, b) => a.nextPoll - b.nextPoll)
              .slice(0, 100)
              .map(({ id }) => ({ id })),
        }
      case 'insert into crew(id,revision,auth,body,signatures) values(?,0,?,?,?)':
        return {
          run(id, auth, body, signatures) {
            checkArgs([id, auth, body, signatures])
            unique(db.crew.some((r) => r.id === id))
            db.crew.push({
              id,
              revision: 0,
              auth,
              body,
              signatures,
              hash: null,
              activeSource: null,
              nextPoll: 0,
            })
            return insert
          },
        }
      case 'insert into crew_orders values(?,?,?,?)':
        return {
          run(merchant, ref, id, terms) {
            checkArgs([merchant, ref, id, terms])
            unique(
              db.orders.some(
                (r) =>
                  r.id === id || (r.merchant === merchant && r.ref === ref),
              ),
            )
            db.orders.push({ merchant, ref, id, terms })
            return insert
          },
        }
      case 'insert into crew_requests values(?,?,?)':
      case 'insert or ignore into crew_requests values(?,?,?)':
        return {
          run(merchant, request, id) {
            checkArgs([merchant, request, id])
            const prior = db.requests.some(
              (r) => r.merchant === merchant && r.request === request,
            )
            if (prior && normalize(sql).startsWith('insert or ignore'))
              return unchanged
            unique(prior)
            db.requests.push({ merchant, request, id })
            return insert
          },
        }
      case 'insert into crew_archive values(?,?,?,?)':
        return {
          run(id, attempt, hash, result) {
            checkArgs([id, attempt, result])
            unique(
              db.archive.some(
                (r) =>
                  (r.id === id && r.attempt === attempt) ||
                  (hash != null && r.hash === hash),
              ) ||
                (hash != null && db.crew.some((r) => r.hash === hash)),
            )
            db.archive.push({ id, attempt, hash, result })
            return insert
          },
        }
      case 'insert into crew_outbox values(?,?,?)':
        return {
          run(id, hash, ledger) {
            checkArgs([id, hash, ledger])
            unique(db.outbox.some((r) => r.id === id || r.hash === hash))
            db.outbox.push({ id, hash, ledger })
            return insert
          },
        }
      case 'update crew set revision=revision+1,auth=?,body=?,signatures=?,hash=?,activesource=?,nextpoll=? where id=? and revision=?':
        return {
          run(
            auth,
            body,
            signatures,
            hash,
            activeSource,
            nextPoll,
            id,
            revision,
          ) {
            const index = db.crew.findIndex(
              (r) => r.id === id && r.revision === revision,
            )
            if (index < 0) return unchanged
            checkArgs([auth, body, signatures, nextPoll])
            unique(
              db.crew.some(
                (r) =>
                  r.id !== id &&
                  ((hash != null && r.hash === hash) ||
                    (activeSource != null && r.activeSource === activeSource)),
              ) ||
                (hash != null && db.archive.some((r) => r.hash === hash)),
            )
            const old = db.crew[index]
            if (old.auth !== auth) {
              const next = new Set(JSON.parse(auth))
              for (const digest of JSON.parse(old.auth)) {
                if (
                  !next.has(digest) &&
                  !db.replaced.some((r) => r.id === id && r.digest === digest)
                )
                  db.replaced.push({ id, digest })
              }
            }
            db.crew[index] = {
              id,
              revision: revision + 1,
              auth,
              body,
              signatures,
              hash,
              activeSource,
              nextPoll,
            }
            return insert
          },
        }
      default:
        throw Error('Unsupported checkout statement.')
    }
  }
}
