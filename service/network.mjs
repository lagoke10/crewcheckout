// Single source of truth for Stellar network configuration (Testnet Sandbox vs Mainnet).
// Keep public-network metadata for offline validation only.
import { AsyncLocalStorage } from 'node:async_hooks'
import { canUseMainnet } from './deployment.mjs'

const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015'
const MAINNET_PASSPHRASE = 'Public Global Stellar Network ; September 2015'

const TESTNET_USDC_ISSUER =
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
const MAINNET_USDC_ISSUER =
  'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
const TESTNET_EURC_ISSUER =
  'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO'
const MAINNET_EURC_ISSUER =
  'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2'

const requestNetwork = new AsyncLocalStorage()

function validHorizon(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    if (url.protocol === 'https:' && !url.username && !url.password)
      return url.origin + url.pathname.replace(/\/+$/, '')
  } catch {}
  return null
}

export function resolveRequestNetwork(req, env = process.env) {
  if (env.CREW_ENVIRONMENT === 'sandbox') return 'testnet'
  if (env.CREW_ENVIRONMENT === 'mainnet') return 'mainnet'
  if (env.CREW_ENVIRONMENT === 'dual') {
    const wantsMainnet =
      req?.headers?.get?.('x-crew-network') === 'mainnet' ||
      (req?.url && new URL(req.url).searchParams.get('network') === 'mainnet')
    return wantsMainnet && canUseMainnet(env) ? 'mainnet' : 'testnet'
  }
  return 'testnet'
}

export function runWithNetwork(req, fn) {
  const wantsMainnet =
    req?.headers?.get?.('x-crew-network') === 'mainnet' ||
    (req?.url && new URL(req.url).searchParams.get('network') === 'mainnet')
  if (wantsMainnet && !canUseMainnet())
    return Response.json(
      { error: 'Mainnet payments are disabled.' },
      { status: 403 },
    )
  const mode = resolveRequestNetwork(req)
  if (mode === 'mainnet' && !canUseMainnet())
    return Response.json(
      { error: 'Mainnet payments are disabled.' },
      { status: 403 },
    )
  return requestNetwork.run(mode, fn)
}

export function runWithNetworkMode(mode, fn) {
  return requestNetwork.run(mode === 'mainnet' ? 'mainnet' : 'testnet', fn)
}

export function getNetwork(
  env = typeof process === 'undefined' ? {} : process.env,
) {
  const scoped =
    env === (typeof process === 'undefined' ? undefined : process.env)
      ? requestNetwork.getStore()
      : undefined
  const isMainnet = scoped
    ? scoped === 'mainnet'
    : env.CREW_ENVIRONMENT === 'mainnet'
  if (isMainnet) {
    return Object.freeze({
      id: 'mainnet',
      isMainnet: true,
      live: canUseMainnet(env),
      label: 'Stellar Mainnet',
      shortLabel: 'Mainnet',
      assetLabel: 'USDC',
      passphrase: MAINNET_PASSPHRASE,
      horizonUrl:
        validHorizon(env.STELLAR_HORIZON_URL) || 'https://horizon.stellar.org',
      usdcIssuer: MAINNET_USDC_ISSUER,
      eurcIssuer: MAINNET_EURC_ISSUER,
      explorerTxBase: 'https://stellar.expert/explorer/public/tx/',
      allowFriendbot: false,
    })
  }
  return Object.freeze({
    id: 'testnet',
    isMainnet: false,
    live: true,
    label: 'Stellar Testnet',
    shortLabel: 'Testnet Sandbox',
    assetLabel: 'test USDC',
    passphrase: TESTNET_PASSPHRASE,
    horizonUrl:
      (validHorizon(env.STELLAR_HORIZON_URL)?.startsWith(
        'https://horizon.stellar.org',
      )
        ? null
        : validHorizon(env.STELLAR_HORIZON_URL)) ||
      'https://horizon-testnet.stellar.org',
    usdcIssuer: TESTNET_USDC_ISSUER,
    eurcIssuer: TESTNET_EURC_ISSUER,
    explorerTxBase: 'https://stellar.expert/explorer/testnet/tx/',
    allowFriendbot: true,
  })
}

export function publicNetwork(
  env = typeof process === 'undefined' ? {} : process.env,
) {
  const n = getNetwork(env)
  return {
    id: n.id,
    isMainnet: n.isMainnet,
    live: n.live,
    label: n.label,
    shortLabel: n.shortLabel,
    assetLabel: n.assetLabel,
    passphrase: n.passphrase,
    usdcIssuer: n.usdcIssuer,
    eurcIssuer: n.eurcIssuer,
    explorerTxBase: n.explorerTxBase,
    allowFriendbot: n.allowFriendbot,
  }
}
