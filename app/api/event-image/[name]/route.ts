import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const mimeByExt: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params
  const match = name.match(/^[a-f0-9-]{36}\.(png|jpg|webp)$/)
  if (!match)
    return Response.json({ error: 'Invalid image name.' }, { status: 400 })
  try {
    const file = await readFile(join(process.cwd(), 'local', 'uploads', name))
    return new Response(file, {
      status: 200,
      headers: {
        'Content-Type': mimeByExt[match[1]],
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return Response.json({ error: 'Image not found.' }, { status: 404 })
  }
}
