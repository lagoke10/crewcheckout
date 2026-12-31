import { serverIntent } from '../../../service/integration-http.mjs'

import { after } from 'next/server.js'
import {
  environment,
  visitSweep,
  checkout,
} from '../../../postgres/runtime.mjs'
import { pilotLimits } from '../../../service/pilot-limits.mjs'
import { createStore } from '../../../service/store.mjs'
import * as stellar from '../../../service/stellar.mjs'

import {
  createGateway,
  accountLimits,
  limits,
} from '../../../service/gateway.mjs'
import { getNetwork } from '../../../service/network.mjs'

const gateways: Record<string, ReturnType<typeof createGateway> | undefined> =
  {}
function respond(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      ...(status === 429
        ? { 'Retry-After': String(60 - (Math.floor(Date.now() / 1000) % 60)) }
        : {}),
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

const permit = pilotLimits(limits, Date.now, accountLimits)
async function readBody(req: Request) {
  const limit = 16384
  if (!req.body || Number(req.headers.get('content-length')) > limit) return
  const reader = req.body.getReader()
  const decoder = new TextDecoder()
  let size = 0,
    body = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if ((size += value.length) > limit) {
      await reader.cancel()
      return
    }
    body += decoder.decode(value, { stream: true })
  }
  return JSON.parse(body + decoder.decode())
}

export async function handleCrew(req: Request, server = false) {
  const reqOrigin = new URL(req.url).origin
  const origin = server ? reqOrigin : req.headers.get('origin'),
    site = req.headers.get('sec-fetch-site')
  const allowed = new Set(
    (process.env.CREW_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  allowed.add(reqOrigin)
  if (
    !origin ||
    (!server && !allowed.has(origin)) ||
    (!server && site && site !== 'same-origin' && site !== 'none')
  )
    return respond({ error: 'Open the original checkout link.' }, 403)
  if (
    req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
  )
    return respond({ error: 'Use JSON for checkout requests.' }, 415)
  const input = await readBody(req).catch(() => undefined)
  const data = server ? serverIntent(req, input) : input
  if (server && !data)
    return respond(
      { error: 'Check your Testnet key and server request fields.' },
      401,
    )
  if (!server && ['sdkCreate', 'sdkStatus'].includes(data?.action))
    return respond({ error: 'Use the server SDK.' }, 403)
  if (typeof data?.action !== 'string' || !Object.hasOwn(limits, data.action))
    return respond({ error: 'Invalid checkout request.' }, 400)
  const budget = permit(data.action, req)
  if (!budget.allowed)
    return respond({ error: 'Too many requests. Try again in a minute.' }, 429)
  function finish(response: Response) {
    if (budget.cookie) response.headers.append('Set-Cookie', budget.cookie)
    return response
  }
  try {
    const env = environment()
    const cookie = server ? '' : req.headers.get('cookie') || ''
    let result
    if (env) {
      result = await checkout(env, data, origin, cookie)
      if (env.visit) {
        const processDue = async () => {
          try {
            await visitSweep(env)
          } catch {
            console.error('Checkout recovery unavailable')
          }
        }
        try {
          after(processDue)
        } catch {
          // Direct invocations outside Next.js have no response lifecycle.
          await processDue()
        }
      }
    } else {
      const netId = getNetwork().id
      gateways[netId] ??= createGateway(createStore(stellar))
      result = await gateways[netId]!(data, origin, cookie)
    }
    if (!result) throw Error('Missing checkout response')
    const reply = respond(result.body)
    if ('cookie' in result && typeof result.cookie === 'string')
      reply.headers.set('Set-Cookie', result.cookie)
    return finish(reply)
  } catch (error) {
    const e = error as { publicMessage?: string; httpStatus?: number }
    if (e?.publicMessage)
      return finish(respond({ error: e.publicMessage }, e.httpStatus ?? 422))
    return finish(
      respond(
        {
          error:
            'Could not verify checkout status. Refresh before trying again.',
        },
        503,
      ),
    )
  }
}
