// Deployment role comes from the server alone.
// Mainnet stays locked unless CREW_MAINNET_LIVE=1 is explicitly set with mainnet or dual.
export function canUseTestnet(
  env = typeof process === 'undefined' ? {} : process.env,
) {
  if (env.CREW_ENVIRONMENT !== undefined)
    return env.CREW_ENVIRONMENT === 'sandbox' || env.CREW_ENVIRONMENT === 'dual'
  // Local, disposable SQLite development only.
  return !env.VERCEL && !env.DATABASE_URL
}

export function canUseMainnet(
  env = typeof process === 'undefined' ? {} : process.env,
) {
  return (
    env.CREW_MAINNET_LIVE === '1' &&
    (env.CREW_ENVIRONMENT === 'mainnet' || env.CREW_ENVIRONMENT === 'dual')
  )
}

export function canUsePayments(
  env = typeof process === 'undefined' ? {} : process.env,
) {
  return canUseTestnet(env) || canUseMainnet(env)
}

export function unavailable() {
  return Response.json(
    { error: 'Payments are disabled on this deployment.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  )
}

function validOrigin(raw, env) {
  try {
    const url = new URL(raw)
    const isLocal =
      !env.VERCEL &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(url.hostname)
    if (
      (url.protocol === 'https:' || isLocal) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
      return url.origin
  } catch {}
  return null
}

export function sandboxUrl(env = process.env) {
  const origin = validOrigin(env.CREW_SANDBOX_ORIGIN, env)
  return origin ? origin + '/sandbox' : null
}

export function mainnetUrl(env = process.env) {
  const origin = validOrigin(env.CREW_MAINNET_ORIGIN, env)
  return origin ? origin + '/mainnet' : null
}
