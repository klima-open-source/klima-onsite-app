// A stand-in for the hosted services, for local development only.
//
// It answers on one port the way a Supabase project does on one URL:
//   /rest/v1/*     → forwarded to a real PostgREST over a real Postgres, so the
//                    migrations and row-level security are the genuine article
//   /auth/v1/*     → a fake of Supabase Auth with the demo users
//   /storage/v1/*  → files kept in memory
//   /discord/api/* → Discord's message API — create (with its nonce), edit and
//                    delete — recording what it was sent (read it back at
//                    /discord/messages: each message as it is now, with how many
//                    times it was edited and whether it was deleted)
//
// Nothing here is used, bundled or deployed with the app.
import { createHmac, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.env.GATEWAY_PORT ?? 54321)
const POSTGREST = process.env.POSTGREST_URL ?? 'http://127.0.0.1:54322'
const JWT_SECRET = process.env.JWT_SECRET
const PASSWORD = 'demo1234'
const BOT_TOKEN = 'local-bot-token'
const ACCESS_TOKEN_SECONDS = Number(process.env.ACCESS_TOKEN_SECONDS ?? 3600)

const USERS = [
  {
    id: '00000000-0000-0000-0000-00000000000a',
    email: 'residente@demo.test',
    name: 'Ana Residente',
    role: 'residente',
  },
  {
    id: '00000000-0000-0000-0000-00000000000b',
    email: 'otro@demo.test',
    name: 'Beto Residente',
    role: 'residente',
  },
  {
    id: '00000000-0000-0000-0000-00000000000c',
    email: 'coordinador@demo.test',
    name: 'Carla Coordinadora',
    role: 'coordinador',
  },
  {
    id: '00000000-0000-0000-0000-00000000000d',
    email: 'admin@demo.test',
    name: 'Darío Admin',
    role: 'admin',
  },
  {
    id: '00000000-0000-0000-0000-00000000000e',
    email: 'nuevo@demo.test',
    name: 'Eva Nueva',
    role: 'residente',
  },
  {
    id: '00000000-0000-0000-0000-00000000000f',
    email: 'lider@demo.test',
    name: 'Lina Líder',
    role: 'lider_regional',
  },
  {
    id: '00000000-0000-0000-0000-000000000010',
    email: 'calidad@demo.test',
    name: 'Gina Calidad',
    role: 'calidad',
  },
]

const files = new Map()
const refreshTokens = new Map()
const discordMessages = []

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function signJwt(user) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: user.id,
    role: 'authenticated',
    email: user.email,
    app_metadata: { role: user.role, name: user.name },
    exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_SECONDS,
  })}`
  return `${body}.${createHmac('sha256', JWT_SECRET).update(body).digest('base64url')}`
}

function userFromToken(header) {
  const token = (header ?? '').replace(/^Bearer /, '')
  const [head, payload, signature] = token.split('.')
  if (!signature) return null
  const expected = createHmac('sha256', JWT_SECRET).update(`${head}.${payload}`).digest('base64url')
  if (expected !== signature) return null
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
  if (claims.exp < Date.now() / 1000) return null
  return USERS.find((user) => user.id === claims.sub) ?? null
}

const wireUser = (user) => ({
  id: user.id,
  email: user.email,
  app_metadata: { role: user.role, name: user.name },
  user_metadata: { name: user.name },
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
})

function issueSession(user) {
  const refresh = randomUUID()
  refreshTokens.set(refresh, user.id)
  return {
    access_token: signJwt(user),
    refresh_token: refresh,
    expires_in: ACCESS_TOKEN_SECONDS,
    user: wireUser(user),
  }
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

function send(res, status, body, headers = {}) {
  const payload = body === null ? '' : Buffer.isBuffer(body) ? body : JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(payload)
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  const body = await readBody(req)

  try {
    // ── Auth ──
    if (url.pathname === '/auth/v1/token') {
      const input = JSON.parse(body.toString() || '{}')
      if (url.searchParams.get('grant_type') === 'password') {
        const user = USERS.find((item) => item.email === input.email)
        if (!user || input.password !== PASSWORD) {
          return send(res, 400, {
            error_code: 'invalid_credentials',
            msg: 'Invalid login credentials',
          })
        }
        return send(res, 200, issueSession(user))
      }
      const userId = refreshTokens.get(input.refresh_token)
      const user = USERS.find((item) => item.id === userId)
      if (!user)
        return send(res, 400, {
          error_code: 'refresh_token_not_found',
          msg: 'Invalid Refresh Token',
        })
      refreshTokens.delete(input.refresh_token)
      return send(res, 200, issueSession(user))
    }

    if (url.pathname === '/auth/v1/recover') return send(res, 200, {})

    if (url.pathname === '/auth/v1/user') {
      const user = userFromToken(req.headers.authorization)
      // PUT sets the password; here every account shares one, so it is only acknowledged.
      return user
        ? send(res, 200, wireUser(user))
        : send(res, 403, { error_code: 'bad_jwt', msg: 'invalid JWT' })
    }

    // ── Storage ──
    if (url.pathname.startsWith('/storage/v1/object/')) {
      if (!userFromToken(req.headers.authorization))
        return send(res, 403, { message: 'Unauthorized' })
      const key = url.pathname.replace('/storage/v1/object/', '').replace(/^authenticated\//, '')
      if (req.method === 'POST') {
        if (files.has(key))
          return send(res, 400, {
            statusCode: '409',
            error: 'Duplicate',
            message: 'The resource already exists',
          })
        files.set(key, { data: body, type: req.headers['content-type'] })
        return send(res, 200, { Key: key })
      }
      const file = files.get(key)
      return file
        ? send(res, 200, file.data, { 'content-type': file.type })
        : send(res, 404, { message: 'Object not found' })
    }

    // ── Discord ──
    const discord = /^\/discord\/api\/channels\/(\d+)\/messages$/.exec(url.pathname)
    const oneMessage = /^\/discord\/api\/channels\/(\d+)\/messages\/(\d+)$/.exec(url.pathname)
    if ((discord || oneMessage) && req.headers.authorization !== `Bot ${BOT_TOKEN}`)
      return send(res, 401, { message: '401: Unauthorized' })
    if (discord && req.method === 'POST') {
      const form = await new Request(url, { method: 'POST', headers: req.headers, body }).formData()
      const payload = JSON.parse(form.get('payload_json'))
      // Like Discord with `enforce_nonce`: a nonce it has seen gets the message it has, as it is now.
      const seen = discordMessages.find(
        (item) => item.thread_id === discord[1] && payload.nonce && item.nonce === payload.nonce,
      )
      if (seen) return send(res, 200, { id: seen.id, content: seen.content })
      const message = {
        id: `${1500000000000000000n + BigInt(discordMessages.length)}`,
        thread_id: discord[1],
        nonce: payload.nonce,
        content: payload.content,
        allowed_mentions: payload.allowed_mentions,
        edits: 0,
        deleted: false,
        files: [...form.entries()]
          .filter(([name]) => name.startsWith('files['))
          .map(([, file]) => ({ name: file.name, type: file.type, bytes: file.size })),
      }
      discordMessages.push(message)
      return send(res, 200, { id: message.id, content: message.content })
    }
    if (oneMessage) {
      const message = discordMessages.find(
        (item) => item.thread_id === oneMessage[1] && item.id === oneMessage[2] && !item.deleted,
      )
      if (!message) return send(res, 404, { message: 'Unknown Message', code: 10008 })
      if (req.method === 'PATCH') {
        const payload = JSON.parse(body.toString() || '{}')
        message.content = payload.content
        message.allowed_mentions = payload.allowed_mentions
        message.edits += 1
        return send(res, 200, { id: message.id, content: message.content })
      }
      if (req.method === 'DELETE') {
        message.deleted = true
        return send(res, 204, null)
      }
    }
    if (url.pathname === '/discord/messages') return send(res, 200, discordMessages)
    if (url.pathname === '/storage/keys') return send(res, 200, [...files.keys()])

    // ── Database: the real thing ──
    if (url.pathname.startsWith('/rest/v1/')) {
      const headers = { ...req.headers }
      delete headers.host
      delete headers.apikey
      delete headers['content-length']
      const upstream = await fetch(
        `${POSTGREST}${url.pathname.replace('/rest/v1', '')}${url.search}`,
        {
          method: req.method,
          headers,
          body: req.method === 'GET' ? undefined : body,
        },
      )
      const data = Buffer.from(await upstream.arrayBuffer())
      return send(res, upstream.status, data, {
        'content-type': upstream.headers.get('content-type') ?? 'application/json',
      })
    }

    send(res, 404, { message: `No fake for ${req.method} ${url.pathname}` })
  } catch (err) {
    send(res, 500, { message: String(err) })
  }
}).listen(PORT, '127.0.0.1', () => console.log(`local stack gateway on http://127.0.0.1:${PORT}`))
