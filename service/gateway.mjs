// Authentication boundary for the HTTP API. Store functions are internal only.
import { randomBytes } from 'node:crypto'
import { challenge, verify } from './identity.mjs'
import { getNetwork } from './network.mjs'
function requireThat(ok, message, status = 403) {
  if (!ok)
    throw Object.assign(new Error(message), {
      publicMessage: message,
      httpStatus: status,
    })
}
export const accountLimits = Object.freeze({
  issue: 30,
  sdkRotate: 10,
  sdkRevoke: 10,
  sdkCreate: 60,
  sdkStatus: 240,
  publishEvent: 10,
  myEvents: 60,
  publicEvents: 120,
  event: 120,
  reserveTicket: 15,
  myTickets: 60,
  personal: 30,
  personalHistory: 60,
  challenge: 320,
  unlock: 60,
  history: 60,
  activity: 60,
  recover: 60,
  archive: 60,
  unarchive: 60,
  receipt: 60,
  logout: 60,
  allocate: 60,
  start: 60,
  revise: 60,
  leave: 90,
  requestChange: 90,
  join: 180,
  replace: 60,
  sign: 120,
  get: 1500,
  cancel: 60,
  deliver: 60,
  prepareRefund: 30,
  submitRefund: 30,
  retry: 30,
})
// Keep an aggregate ceiling even for anonymous and invalid requests. Give
// authenticated accounts independent allowances within this process or DB.
export const limits = Object.freeze(
  Object.fromEntries(
    Object.entries(accountLimits).map(([action, n]) => [
      action,
      n * (action === 'challenge' ? 2 : action === 'get' ? 4 : 8),
    ]),
  ),
)
export function localAccounts(now = Date.now) {
  const usage = new Map()
  let minute
  return (action, account) => {
    const current = Math.floor(now() / 60000)
    if (current !== minute) {
      usage.clear()
      minute = current
    }
    const key = action + '/' + account
    const used = usage.get(key) || 0
    if (used >= accountLimits[action]) return false
    usage.set(key, used + 1)
    return true
  }
}
export function createGateway(
  store,
  now = Date.now,
  sessions = new Map(),
  pending,
  permit = localAccounts(now),
) {
  const lifetime = 30 * 60
  return async function run(data, origin, cookie = '') {
    const { proof, ...intent } = data
    const { action, merchant, id, token } = intent
    requireThat(
      typeof action === 'string' && Object.hasOwn(limits, action),
      'Invalid checkout request.',
      400,
    )
    async function charge(account) {
      requireThat(
        await permit(action, account),
        'Too many requests. Try again in a minute.',
        429,
      )
    }
    if (['sdkCreate', 'sdkStatus', 'sdkRotate', 'sdkRevoke'].includes(action)) {
      requireThat(!getNetwork().isMainnet, 'Integrations are Testnet-only.')
      if (action === 'sdkRotate' || action === 'sdkRevoke') {
        requireThat(
          typeof merchant === 'string' && merchant.length === 56,
          'Connect the receiving wallet.',
        )
        verify(intent, proof, origin, merchant, pending)
        await charge(merchant)
      }
      return { body: await store.integration(intent, charge) }
    }
    if (action === 'challenge')
      return { body: challenge(data.intent, data.signer, origin, pending) }
    const current = now()
    for (const [key, row] of sessions)
      if (row.expiry <= current) sessions.delete(key)
    const key = cookie.match(/(?:^|;\s*)crew_view=([\w-]{43})(?:;|$)/)?.[1]
    const owner = sessions.get(key)?.address
    function response(body, account) {
      if (!account && action !== 'logout') return { body }
      if (key) sessions.delete(key)
      const value = account ? randomBytes(32).toString('base64url') : ''
      if (account)
        sessions.set(value, {
          address: account,
          expiry: current + lifetime * 1000,
        })
      return {
        body,
        cookie:
          'crew_view=' +
          value +
          '; Path=/api/crew; Max-Age=' +
          (account ? lifetime : 0) +
          '; HttpOnly; SameSite=Strict' +
          (origin.startsWith('https:') ? '; Secure' : ''),
      }
    }
    if (action === 'logout') return response({ ok: true })
    if (
      [
        'event',
        'publicEvents',
        'publishEvent',
        'myEvents',
        'reserveTicket',
        'myTickets',
      ].includes(action)
    ) {
      requireThat(!getNetwork().isMainnet, 'Tickets are Testnet-only.')
      if (action === 'event' || action === 'publicEvents')
        return response(await store.tickets(intent))
      const signer = ['reserveTicket', 'myTickets'].includes(action)
        ? intent.buyer
        : merchant
      requireThat(
        typeof signer === 'string' && signer.length === 56,
        'Connect your wallet.',
      )
      verify(intent, proof, origin, signer, pending)
      await charge(signer)
      if (action === 'myEvents') {
        const offset = intent.offset ?? 0
        requireThat(
          Number.isSafeInteger(offset) && offset >= 0 && offset <= 1000000,
          'Invalid page.',
          400,
        )
        const { events } = await store.tickets({ ...intent, offset })
        return response(
          { events: events.slice(0, 30), hasMore: events.length > 30 },
          signer,
        )
      }
      return response(await store.tickets(intent), signer)
    }
    if (action === 'personal' || action === 'personalHistory') {
      requireThat(!getNetwork().isMainnet, 'Personal links are Testnet-only.')
      const { creator, offset = 0 } = intent
      requireThat(
        typeof creator === 'string' && creator.length === 56,
        'Connect the wallet creating this split.',
      )
      const prove = action === 'personal' || owner !== creator || !!proof
      if (prove) verify(intent, proof, origin, creator, pending)
      await charge(creator)
      if (action === 'personal')
        return response(await store.handle(intent), creator)
      requireThat(
        Number.isSafeInteger(offset) && offset >= 0 && offset <= 1000000,
        'Check the split history page.',
        400,
      )
      const orders = store.personalHistory(creator, offset, 31)
      return response(
        { orders: orders.slice(0, 30), hasMore: orders.length > 30 },
        prove ? creator : null,
      )
    }
    if (['issue', 'recover', 'history'].includes(action)) {
      requireThat(
        typeof merchant === 'string' && merchant.length === 56,
        'Use your receiving wallet.',
      )
      const prove = action === 'issue' || owner !== merchant || !!proof
      if (prove) verify(intent, proof, origin, merchant, pending)
      await charge(merchant)
      if (action === 'history') {
        const { offset = 0 } = intent
        requireThat(
          Number.isSafeInteger(offset) && offset >= 0 && offset <= 1000000,
          'Check the order page.',
          400,
        )
        const orders = store.history(merchant, offset, 31)
        const summary =
          typeof store.summary === 'function'
            ? await store.summary(merchant)
            : undefined
        return response(
          {
            orders: orders.slice(0, 30),
            hasMore: orders.length > 30,
            ...(summary ? { summary } : {}),
          },
          prove ? merchant : null,
        )
      }
      return response(await store.handle(intent), prove ? merchant : null)
    }
    if (action === 'activity') {
      const { payer, offset = 0, before } = intent
      requireThat(
        typeof payer === 'string' && payer.length === 56,
        'Connect your wallet to view activity.',
      )
      requireThat(
        Number.isSafeInteger(offset) &&
          offset >= 0 &&
          offset <= 1000000 &&
          (before === undefined ||
            (offset === 0 &&
              typeof before === 'string' &&
              /^[A-Za-z0-9_-]{32}$/.test(before))),
        'Check the activity page.',
        400,
      )
      const prove = owner !== payer || !!proof
      if (prove) verify(intent, proof, origin, payer, pending)
      await charge(payer)
      const items = store.activity(payer, offset, 31, before)
      return response(
        {
          items: items.slice(0, 30),
          hasMore: items.length > 30,
          nextCursor: items.length > 30 ? items[29].id : null,
        },
        prove ? payer : null,
      )
    }
    const seller = store.owner(id, token)
    if (action === 'cancel' && !seller) {
      requireThat(!getNetwork().isMainnet, 'Personal links are Testnet-only.')
      const view = await store.handle({ id, token, action: 'get' })
      requireThat(
        view.me === -2 && view.creator,
        'Only the organizer can cancel a split.',
      )
      verify(intent, proof, origin, view.creator, pending)
      await charge(view.creator)
      requireThat(
        view.reference === intent.reference && view.attempt === intent.attempt,
        'Split changed. Refresh before cancelling.',
        409,
      )
      return response(await store.handle(intent), view.creator)
    }
    if (
      ['unlock', 'cancel', 'deliver', 'retry', 'archive', 'unarchive'].includes(
        action,
      )
    ) {
      requireThat(seller, 'Only the seller can manage this order.')
      verify(intent, proof, origin, seller, pending)
      await charge(seller)
      if (action === 'unlock') return response({ ok: true }, seller)
      const view = await store.handle({ id, token, action: 'get' })
      requireThat(
        view.reference === intent.reference && view.attempt === intent.attempt,
        'Order changed. Refresh and review this attempt.',
        409,
      )
      return response(await store.handle(intent), seller)
    }
    if (action === 'prepareRefund' || action === 'submitRefund') {
      requireThat(
        seller && owner === seller,
        'Unlock this order with the seller wallet.',
        401,
      )
      await charge(seller)
      return response(await store.handle(intent))
    }
    if (seller) {
      requireThat(
        action === 'get',
        'Use your assigned invitation for this step.',
      )
      requireThat(
        owner === seller,
        'Unlock this order with the seller wallet.',
        401,
      )
    }
    if (action === 'receipt') {
      requireThat(
        typeof intent.address === 'string' && intent.address.length === 56,
        'Verify the paying wallet.',
      )
      verify(intent, proof, origin, intent.address, pending)
      await charge(intent.address)
      const view = await store.handle({ action: 'get', id, token })
      requireThat(
        view.me === -2 &&
          view.status === 'settled' &&
          view.reference === intent.reference &&
          view.attempt === intent.attempt,
        'Open the original paid checkout.',
      )
      const index = view.shares.findIndex((s) => s.address === intent.address)
      requireThat(
        index >= 0,
        'This wallet did not pay a share. Connect the wallet used for payment.',
      )
      return response({ index })
    }
    if (action === 'leave') {
      requireThat(
        typeof intent.address === 'string' && intent.address.length === 56,
        'Verify your original wallet.',
      )
      verify(intent, proof, origin, intent.address, pending)
      await charge(intent.address)
    }
    if (action === 'join') {
      requireThat(
        typeof intent.address === 'string' && intent.address.length === 56,
        'Connect your own wallet.',
      )
      verify(intent, proof, origin, intent.address, pending)
      await charge(intent.address)
      const view = await store.handle({ action: 'get', id, token })
      const index = view.me
      const minFee = index === 0 ? 100 * view.shares.length : 0
      const maxFee =
        index === 0
          ? (getNetwork().isMainnet ? 50000 : 300) * view.shares.length
          : 0
      const feeOk =
        Number.isSafeInteger(intent.feeStroops) &&
        intent.feeStroops >= minFee &&
        intent.feeStroops <= maxFee
      requireThat(
        index >= 0 &&
          view.status === 'open' &&
          intent.reference === view.reference &&
          intent.merchant === view.merchant &&
          intent.attempt === view.attempt &&
          intent.amount === view.shares[index].amount &&
          intent.feePayer === (index === 0) &&
          feeOk,
        'Your invitation changed. Reopen the latest link and review your share.',
        409,
      )
    }
    return response(await store.handle(intent))
  }
}
