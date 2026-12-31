import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 1024 * 1024 // 1 MB

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })

let rateMinute = 0
let rateCount = 0
function allowRate() {
  const m = Math.floor(Date.now() / 60000)
  if (rateMinute !== m) {
    rateMinute = m
    rateCount = 0
  }
  return ++rateCount <= 30
}

function allowedOrigin(req: Request) {
  const reqOrigin = new URL(req.url).origin
  const origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  if (!origin || (site && site !== 'same-origin' && site !== 'none'))
    return false
  if (origin === reqOrigin) return true
  const extra = (process.env.CREW_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return extra.includes(origin)
}

function detectImageType(
  buf: Uint8Array,
): { mime: string; ext: 'png' | 'jpg' | 'webp' } | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  )
    return { mime: 'image/png', ext: 'png' }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { mime: 'image/jpeg', ext: 'jpg' }
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  )
    return { mime: 'image/webp', ext: 'webp' }
  return null
}

function uploadMode() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob'
  if (!process.env.VERCEL) return 'local'
  return 'disabled'
}

export async function GET() {
  const mode = uploadMode()
  return reply({
    enabled: mode !== 'disabled',
    mode,
    maxBytes: MAX_BYTES,
  })
}

export async function POST(req: Request) {
  if (!allowedOrigin(req))
    return reply({ error: 'Upload from the event form directly.' }, 403)
  if (!allowRate())
    return reply({ error: 'Too many uploads. Try again in a minute.' }, 429)

  const mode = uploadMode()
  if (mode === 'disabled')
    return reply(
      {
        error:
          'Image uploads require BLOB_READ_WRITE_TOKEN on hosted deployments.',
      },
      503,
    )

  const contentLength = Number(req.headers.get('content-length') || '0')
  if (contentLength > MAX_BYTES + 65536)
    return reply({ error: 'Image must be 1 MB or smaller.' }, 413)

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return reply({ error: 'Send a PNG, JPEG, or WebP image file.' }, 400)
  }

  const file = form.get('file')
  if (!(file instanceof File))
    return reply({ error: 'Select an image file first.' }, 400)
  if (file.size === 0) return reply({ error: 'The selected file is empty.' }, 400)
  if (file.size > MAX_BYTES)
    return reply({ error: 'Image must be 1 MB or smaller.' }, 413)

  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    return reply({ error: 'Only PNG, JPEG, and WebP images are allowed.' }, 400)

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length > MAX_BYTES)
    return reply({ error: 'Image must be 1 MB or smaller.' }, 413)
  const detected = detectImageType(bytes)
  if (!detected || detected.mime !== file.type)
    return reply(
      { error: 'File contents do not match a valid PNG, JPEG, or WebP image.' },
      400,
    )

  const name = randomUUID() + '.' + detected.ext

  if (mode === 'blob') {
    const token = process.env.BLOB_READ_WRITE_TOKEN!
    const upload = await fetch(
      'https://blob.vercel-storage.com/events/' + name,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': detected.mime,
          'x-add-random-suffix': 'false',
          'x-cache-control-max-age': '31536000',
        },
        body: bytes,
        signal: AbortSignal.timeout(15000),
      },
    )
    if (!upload.ok)
      return reply({ error: 'Could not store image. Try again.' }, 502)
    const saved = (await upload.json()) as { url?: string }
    if (!saved?.url)
      return reply({ error: 'Image upload did not return a URL.' }, 502)
    return reply({ url: saved.url }, 201)
  }

  const dir = join(process.cwd(), 'local', 'uploads')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, name), bytes)
  return reply({ url: '/api/event-image/' + name }, 201)
}
