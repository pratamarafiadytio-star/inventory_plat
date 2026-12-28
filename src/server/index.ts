import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { sign, verify } from 'hono/jwt'
import bcrypt from 'bcryptjs'
import type { RecipeType, SyncModule, SyncVersionsMap, UserProfile, UserRole } from '@shared/types'
import {
  getRealtimeClientConfig,
  isSupabaseConfigured,
  normalizeRole,
  type AuthUser,
  type Bindings,
} from './env'
import { actorFromAuth, AppError, createStore } from './store'
import { invalidateJRCareCache, JRCareService } from './jrcare-store'

const AUTH_COOKIE_NAME = 'stokruang_session'
const TAB_SESSION_HEADER = 'X-Session-Tab'
const TOKEN_TTL_SECONDS = 60 * 60 * 12
const AUTH_USER_CACHE_TTL_MS = 60_000

interface ServerCacheEntry {
  module: SyncModule
  json: string
  etag: string
}

const authUserCache = new Map<string, { user: UserProfile; expiresAt: number }>()
const serverInflightRead = new Map<string, Promise<ServerCacheEntry>>()
const serverLocalVersions: Record<SyncModule, number> = {
  dashboard: 1,
  items: 1,
  customers: 1,
  'stock-in': 1,
  'stock-out': 1,
  pos: 1,
  'delivery-notes': 1,
  'sales-invoices': 1,
  'customer-payments': 1,
  returns: 1,
  recipes: 1,
  'stock-opnames': 1,
  activities: 1,
  settings: 1,
  users: 1,
}
let defaultAccountsEnsured = false

function computeWeakEtag(body: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < body.length; i++) {
    const ch = body.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  const hex1 = (h1 >>> 0).toString(36)
  const hex2 = (h2 >>> 0).toString(36)
  return `W/"${body.length.toString(36)}-${hex1}${hex2}"`
}

function clearServerReadCache() {
  serverInflightRead.clear()
  invalidateJRCareCache()
}

function invalidateServerModules(modules: SyncModule[]) {
  invalidateJRCareCache()
  const set = new Set(modules)
  for (const mod of set) {
    serverLocalVersions[mod] = (serverLocalVersions[mod] || 1) + 1
  }
  serverInflightRead.clear()
}

function resolveMutationModules(path: string): SyncModule[] {
  if (path.startsWith('/api/users')) return ['users', 'activities']
  if (path.startsWith('/api/customers')) return ['customers', 'dashboard', 'activities']
  if (path.startsWith('/api/items')) return ['items', 'dashboard', 'activities']
  if (path.startsWith('/api/recipes')) return ['recipes', 'dashboard', 'activities']
  if (path.startsWith('/api/stock-in')) return ['stock-in', 'items', 'pos', 'recipes', 'dashboard', 'activities']
  if (path.startsWith('/api/stock-out')) return ['stock-out', 'items', 'delivery-notes', 'recipes', 'dashboard', 'activities']
  if (path.startsWith('/api/delivery-notes')) return ['delivery-notes', 'pos', 'items', 'stock-out', 'sales-invoices', 'customer-payments', 'dashboard', 'activities']
  if (path.startsWith('/api/sales-invoices')) return ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard', 'activities']
  if (path.startsWith('/api/customer-payments')) return ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard', 'activities']
  if (path.startsWith('/api/returns')) return ['returns', 'delivery-notes', 'sales-invoices', 'items', 'stock-in', 'pos', 'dashboard', 'activities']
  if (/^\/api\/pos\/[^/]+\/payments/.test(path)) return ['pos', 'customer-payments', 'dashboard', 'activities']
  if (path.startsWith('/api/pos')) return ['pos', 'items', 'stock-out', 'delivery-notes', 'sales-invoices', 'returns', 'dashboard', 'activities']
  if (path.startsWith('/api/stock-opnames')) return ['stock-opnames', 'items', 'pos', 'dashboard', 'activities']
  if (path.startsWith('/api/settings')) return ['settings', 'dashboard', 'activities']
  return [
    'dashboard',
    'items',
    'customers',
    'stock-in',
    'stock-out',
    'pos',
    'delivery-notes',
    'sales-invoices',
    'customer-payments',
    'returns',
    'recipes',
    'stock-opnames',
    'activities',
    'settings',
    'users',
  ]
}

async function cachedJsonResponse<T>(
  c: Context<{ Bindings: Bindings; Variables: AppVariables }>,
  module: SyncModule,
  cacheKey: string,
  loader: () => Promise<T>,
): Promise<Response> {
  // Jangan simpan snapshot data bisnis lintas-request di RAM Worker isolate karena pada Cloudflare Workers
  // request berikutnya bisa mendarat di isolate lain yang masih memegang cache lama (menyebabkan data terlihat hilang/stok belum terpotong).
  // Caching dilakukan di browser (responseCache) + deduplikasi request bersamaan (serverInflightRead) + ETag 304.
  const forceFresh = c.req.header('X-Sync-Refresh') === '1'
  const existingInflight = !forceFresh ? serverInflightRead.get(cacheKey) : undefined
  let entry: ServerCacheEntry
  if (existingInflight) {
    entry = await existingInflight
  } else {
    const promise = loader()
      .then((payload) => {
        const json = JSON.stringify(payload)
        return {
          module,
          json,
          etag: computeWeakEtag(json),
        }
      })
      .finally(() => {
        if (serverInflightRead.get(cacheKey) === promise) {
          serverInflightRead.delete(cacheKey)
        }
      })
    if (!forceFresh) {
      serverInflightRead.set(cacheKey, promise)
    }
    entry = await promise
  }

  const ifNoneMatch = (c.req.header('If-None-Match') || '').trim()
  if (ifNoneMatch && ifNoneMatch === entry.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: entry.etag,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    })
  }

  return new Response(entry.json, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ETag: entry.etag,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  })
}

function invalidateAuthUserCache(userId?: string) {
  if (userId) authUserCache.delete(userId)
  else authUserCache.clear()
}

async function resolveAuthenticatedUser(
  store: ReturnType<typeof createStore>,
  userId: string,
): Promise<UserProfile | null> {
  const now = Date.now()
  const cached = authUserCache.get(userId)
  if (cached && cached.expiresAt > now) {
    return cached.user
  }
  const dbUser = await store.findUserById(userId)
  if (dbUser && dbUser.is_active !== false) {
    authUserCache.set(userId, { user: dbUser, expiresAt: now + AUTH_USER_CACHE_TTL_MS })
  } else {
    authUserCache.delete(userId)
  }
  return dbUser
}

type AppVariables = {
  user: AuthUser
}

const app = new Hono<{ Bindings: Bindings; Variables: AppVariables }>()

function getJwtSecret(c: Context<{ Bindings: Bindings; Variables: AppVariables }>): string {
  const secret = (c.env.JWT_SECRET || '').trim()
  if (!secret) {
    throw new AppError('JWT_SECRET belum dikonfigurasi pada environment.', 500)
  }
  return secret
}

function isSecureRequest(c: Context): boolean {
  try {
    return new URL(c.req.url).protocol === 'https:'
  } catch {
    return false
  }
}

async function issueAuthCookie(
  c: Context<{ Bindings: Bindings; Variables: AppVariables }>,
  payload: Omit<AuthUser, 'exp'>,
): Promise<void> {
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
  const token = await sign({ ...payload, exp }, getJwtSecret(c), 'HS256')
  setCookie(c, AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
  })
}

async function requireAuth(
  c: Context<{ Bindings: Bindings; Variables: AppVariables }>,
  next: () => Promise<void>,
) {
  const token = getCookie(c, AUTH_COOKIE_NAME)
  const tabToken = (c.req.header(TAB_SESSION_HEADER) || '').trim()
  if (!token || !tabToken) {
    return c.json({ error: 'Sesi login tidak ditemukan. Silakan login terlebih dahulu.' }, 401)
  }
  try {
    const decoded = (await verify(token, getJwtSecret(c), 'HS256')) as unknown as AuthUser
    if (!decoded || !decoded.sub || !decoded.sid || decoded.sid !== tabToken) {
      return c.json({ error: 'Sesi tab tidak valid. Silakan login kembali.' }, 401)
    }
    const store = createStore(c.env)
    const dbUser = await resolveAuthenticatedUser(store, decoded.sub)
    if (!dbUser) {
      deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
      return c.json({ error: 'Akun tidak ditemukan. Silakan login kembali.' }, 401)
    }
    if (dbUser.is_active === false) {
      deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
      return c.json({ error: 'Akun Anda telah dinonaktifkan oleh Master (Atasan).' }, 403)
    }
    c.set('user', {
      sub: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: normalizeRole(dbUser.role),
      sid: decoded.sid,
    })
  } catch {
    deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
    return c.json({ error: 'Sesi login telah berakhir. Silakan login kembali.' }, 401)
  }
  await next()
}

async function requireMaster(
  c: Context<{ Bindings: Bindings; Variables: AppVariables }>,
  next: () => Promise<void>,
) {
  const user = c.get('user')
  if (!user || user.role !== 'master') {
    return c.json({ error: 'Akses khusus akun Master (Atasan).' }, 403)
  }
  await next()
}

app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json({ error: err.message, ...(err.details || {}) }, err.status as 400)
  }
  console.error('[API Error]', err)
  return c.json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan pada server.' }, 500)
})

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    app: 'stokruang',
    storage_mode: isSupabaseConfigured(c.env) ? 'supabase' : 'local-demo',
    media_storage: c.env.MEDIA_BUCKET ? 'cloudflare-r2' : 'local-memory',
    realtime_configured: Boolean(getRealtimeClientConfig(c.env)),
    timestamp: new Date().toISOString(),
  })
})

app.post('/api/auth/login', async (c) => {
  const store = createStore(c.env)
  if (!defaultAccountsEnsured) {
    await store.ensureDefaultAccounts()
    defaultAccountsEnsured = true
  }

  const body = await c.req.json<{ email?: string; password?: string }>().catch(() => ({ email: '', password: '' }))
  const email = (body.email || '').trim().toLowerCase()
  const password = body.password || ''

  if (!email || !password) {
    throw new AppError('Email dan kata sandi wajib diisi.', 400)
  }

  const user = await store.findUserByEmail(email)
  if (!user) {
    throw new AppError('Email atau kata sandi salah.', 401)
  }

  const valid = await bcrypt.compare(password, user.password_hash)
  if (!valid) {
    throw new AppError('Email atau kata sandi salah.', 401)
  }

  if (user.is_active === false) {
    throw new AppError('Akun Anda sedang dinonaktifkan oleh Master (Atasan). Hubungi Master untuk mengaktifkan kembali.', 403)
  }

  const role = normalizeRole(user.role)
  const sid = crypto.randomUUID()
  await issueAuthCookie(c, {
    sub: user.id,
    email: user.email,
    name: user.name,
    role,
    sid,
  })

  const syncVersions = await store.getSyncVersions().catch(() => null)
  return c.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      is_active: true,
      created_at: user.created_at,
    },
    storage_mode: store.mode,
    tab_token: sid,
    realtime: getRealtimeClientConfig(c.env),
    sync_versions: syncVersions || { ...serverLocalVersions },
  })
})

app.post('/api/auth/logout', (c) => {
  invalidateAuthUserCache()
  clearServerReadCache()
  deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
  return c.json({ ok: true })
})

app.get('/api/auth/me', async (c) => {
  const token = getCookie(c, AUTH_COOKIE_NAME)
  const tabToken = (c.req.header(TAB_SESSION_HEADER) || '').trim()
  const store = createStore(c.env)
  if (!token || !tabToken) {
    return c.json({ user: null, storage_mode: store.mode })
  }
  try {
    const decoded = (await verify(token, getJwtSecret(c), 'HS256')) as unknown as AuthUser
    if (!decoded || !decoded.sub || !decoded.sid || decoded.sid !== tabToken) {
      return c.json({ user: null, storage_mode: store.mode })
    }
    const user = await resolveAuthenticatedUser(store, decoded.sub)
    if (!user || user.is_active === false) {
      deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
      return c.json({ user: null, storage_mode: store.mode })
    }
    const syncVersions = await store.getSyncVersions().catch(() => null)
    return c.json({
      user,
      storage_mode: store.mode,
      realtime: getRealtimeClientConfig(c.env),
      sync_versions: syncVersions || { ...serverLocalVersions },
    })
  } catch {
    deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
    return c.json({ user: null, storage_mode: store.mode })
  }
})

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
}
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const SAFE_MEDIA_KEY = /^[a-zA-Z0-9._-]+$/
const MAX_HOT_MEDIA_CACHE_BYTES = 24 * 1024 * 1024
const MAX_HOT_SINGLE_MEDIA_BYTES = 2 * 1024 * 1024

interface HotMediaEntry {
  body: ArrayBuffer
  contentType: string
  etag: string
  size: number
}

const memoryMedia = new Map<string, { body: ArrayBuffer; contentType: string }>()
const mediaHotCache = new Map<string, HotMediaEntry>()
let mediaHotCacheBytes = 0

function setHotMediaCache(key: string, body: ArrayBuffer, contentType: string, etag: string) {
  const size = body.byteLength
  if (size <= 0 || size > MAX_HOT_SINGLE_MEDIA_BYTES) return
  const existing = mediaHotCache.get(key)
  if (existing) {
    mediaHotCacheBytes -= existing.size
    mediaHotCache.delete(key)
  }
  while (mediaHotCacheBytes + size > MAX_HOT_MEDIA_CACHE_BYTES && mediaHotCache.size > 0) {
    const oldestKey = mediaHotCache.keys().next().value
    if (!oldestKey) break
    const oldest = mediaHotCache.get(oldestKey)
    if (oldest) mediaHotCacheBytes -= oldest.size
    mediaHotCache.delete(oldestKey)
  }
  mediaHotCache.set(key, { body, contentType, etag, size })
  mediaHotCacheBytes += size
}

function getHotMediaCache(key: string): HotMediaEntry | undefined {
  const entry = mediaHotCache.get(key)
  if (!entry) return undefined
  mediaHotCache.delete(key)
  mediaHotCache.set(key, entry)
  return entry
}

function getEdgeCache(): Cache | null {
  const cacheStorage = (globalThis as unknown as { caches?: { default?: Cache } }).caches
  return cacheStorage?.default || null
}

app.use('/api/*', async (c, next) => {
  const method = c.req.method
  const isMutationPath =
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') &&
    c.req.path !== '/api/media/upload' &&
    c.req.path !== '/api/auth/login' &&
    c.req.path !== '/api/auth/logout'
  if (isMutationPath) {
    invalidateServerModules(resolveMutationModules(c.req.path))
  }
  await next()
  if (isMutationPath && c.res.status >= 200 && c.res.status < 300) {
    invalidateServerModules(resolveMutationModules(c.req.path))
  }
  if (!c.req.path.startsWith('/api/media/') && !c.res.headers.has('Cache-Control')) {
    c.res.headers.set('Cache-Control', 'no-store')
  }
})

app.post('/api/media/upload', requireAuth, async (c) => {
  const formData = await c.req.formData().catch(() => null)
  if (!formData) {
    throw new AppError('Format upload harus multipart/form-data.', 400)
  }

  const file = formData.get('file')
  if (!(file instanceof File)) {
    throw new AppError('File gambar tidak ditemukan pada field "file".', 400)
  }

  const ext = ALLOWED_IMAGE_MIME[file.type]
  if (!ext) {
    throw new AppError('Format file harus JPG, PNG, WebP, GIF, atau PDF.', 400)
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new AppError('Ukuran file maksimal 8 MB.', 400)
  }

  const key = `item-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`
  const buffer = await file.arrayBuffer()
  const etag = `"m-${key}"`

  if (c.env.MEDIA_BUCKET) {
    await c.env.MEDIA_BUCKET.put(key, buffer, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: 'public, max-age=31536000, s-maxage=31536000, immutable',
      },
    })
    setHotMediaCache(key, buffer, file.type, etag)
    const edgeCache = getEdgeCache()
    if (edgeCache) {
      const origin = new URL(c.req.url).origin
      const cacheKey = new Request(`${origin}/api/media/${key}`, { method: 'GET' })
      const cacheRes = new Response(buffer, {
        headers: {
          'Content-Type': file.type,
          'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
          ETag: etag,
        },
      })
      try {
        c.executionCtx.waitUntil(edgeCache.put(cacheKey, cacheRes))
      } catch {
        void edgeCache.put(cacheKey, cacheRes).catch(() => {})
      }
    }
    return c.json({ url: `/api/media/${key}`, key, storage: 'cloudflare-r2' }, 201)
  }

  memoryMedia.set(key, { body: buffer, contentType: file.type })
  setHotMediaCache(key, buffer, file.type, etag)
  return c.json({ url: `/api/media/${key}`, key, storage: 'local-memory' }, 201)
})

app.get('/api/media/:key', async (c) => {
  const key = c.req.param('key')
  if (!SAFE_MEDIA_KEY.test(key)) {
    return c.json({ error: 'Nama file tidak valid.' }, 400)
  }

  const ifNoneMatch = c.req.header('If-None-Match')
  const hotHit = getHotMediaCache(key)
  if (hotHit) {
    if (ifNoneMatch && ifNoneMatch === hotHit.etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: hotHit.etag,
          'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
        },
      })
    }
    return new Response(hotHit.body, {
      headers: {
        'Content-Type': hotHit.contentType,
        'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
        ETag: hotHit.etag,
      },
    })
  }

  if (c.env.MEDIA_BUCKET) {
    const edgeCache = getEdgeCache()
    const cacheKey = edgeCache ? new Request(c.req.url, { method: 'GET' }) : null
    if (edgeCache && cacheKey) {
      const edgeHit = await edgeCache.match(cacheKey).catch(() => undefined)
      if (edgeHit) return edgeHit
    }

    const obj = await c.env.MEDIA_BUCKET.get(key)
    if (!obj) {
      return c.json({ error: 'File tidak ditemukan.' }, 404)
    }

    const etag = obj.httpEtag || `"m-${key}"`
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
        },
      })
    }

    const headers = new Headers()
    obj.writeHttpMetadata(headers)
    const contentType = headers.get('Content-Type') || 'application/octet-stream'
    headers.set('Content-Type', contentType)
    headers.set('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable')
    headers.set('ETag', etag)

    if (obj.size <= MAX_HOT_SINGLE_MEDIA_BYTES) {
      const buf = await obj.arrayBuffer()
      setHotMediaCache(key, buf, contentType, etag)
      const res = new Response(buf, { headers })
      if (edgeCache && cacheKey) {
        try {
          c.executionCtx.waitUntil(edgeCache.put(cacheKey, res.clone()))
        } catch {
          void edgeCache.put(cacheKey, res.clone()).catch(() => {})
        }
      }
      return res
    }

    return new Response(obj.body, { headers })
  }

  const cached = memoryMedia.get(key)
  if (!cached) {
    return c.json({ error: 'File tidak ditemukan.' }, 404)
  }
  return new Response(cached.body, {
    headers: {
      'Content-Type': cached.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
})

app.get('/api/public/branding', async (c) => {
  const store = createStore(c.env)
  return cachedJsonResponse(c, 'settings', `branding:${store.mode}`, async () => {
    const s = await store.getSettings()
    return {
      store_name: s.store_name || 'Stokruang',
      store_logo: s.store_logo || '',
      store_tagline: s.store_tagline || 'Inventori & Pesanan',
    }
  })
})

app.use('/api/sync*', requireAuth)
app.use('/api/dashboard*', requireAuth)
app.use('/api/items*', requireAuth)
app.use('/api/customers*', requireAuth)
app.use('/api/recipes*', requireAuth)
app.use('/api/stock-in*', requireAuth)
app.use('/api/stock-out*', requireAuth)
app.use('/api/pos*', requireAuth)
app.use('/api/delivery-notes*', requireAuth)
app.use('/api/sales-invoices*', requireAuth)
app.use('/api/customer-payments*', requireAuth)
app.use('/api/returns*', requireAuth)
app.use('/api/stock-movements*', requireAuth)
app.use('/api/stock-opnames*', requireAuth)
app.use('/api/activities*', requireAuth)
app.use('/api/settings*', requireAuth)
app.use('/api/users*', requireAuth)

app.get('/api/sync/versions', async (c) => {
  const store = createStore(c.env)
  const dbVersions = await store.getSyncVersions().catch(() => null)
  const versions: SyncVersionsMap = dbVersions || { ...serverLocalVersions }
  return c.json({
    supported: Boolean(dbVersions),
    realtime_enabled: Boolean(getRealtimeClientConfig(c.env)),
    versions,
  })
})

app.get('/api/users', requireMaster, async (c) => {
  const store = createStore(c.env)
  return cachedJsonResponse(c, 'users', `users:${store.mode}`, async () => {
    const users = await store.listUsers()
    return { users }
  })
})

app.post('/api/users', requireMaster, async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req
    .json<{ name?: string; email?: string; password?: string; role?: UserRole }>()
    .catch(() => ({ name: '', email: '', password: '', role: 'administrator' as UserRole }))

  const name = (body.name || '').trim()
  const email = (body.email || '').trim().toLowerCase()
  const password = body.password || ''
  const role = normalizeRole(body.role)

  if (!name || name.length < 2) throw new AppError('Nama lengkap minimal 2 karakter.', 400)
  if (!email || !email.includes('@')) throw new AppError('Format email tidak valid.', 400)
  if (password.length < 6) throw new AppError('Kata sandi minimal 6 karakter.', 400)

  const password_hash = await bcrypt.hash(password, 10)
  const user = await store.createUser({ email, name, password_hash, role }, actor)
  invalidateAuthUserCache(user.id)
  return c.json({ user }, 201)
})

app.delete('/api/users/:id', requireMaster, async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const targetId = c.req.param('id') || ''
  await store.deleteUser(targetId, actor)
  invalidateAuthUserCache(targetId)
  return c.json({ ok: true })
})

app.put('/api/users/:id', requireMaster, async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req
    .json<{ name?: string; email?: string; password?: string; role?: UserRole; is_active?: boolean }>()
    .catch(() => ({} as { name?: string; email?: string; password?: string; role?: UserRole; is_active?: boolean }))

  let password_hash: string | undefined
  if (body.password && body.password.length > 0) {
    if (body.password.length < 6) throw new AppError('Kata sandi minimal 6 karakter.', 400)
    password_hash = await bcrypt.hash(body.password, 10)
  }

  const targetId = c.req.param('id') || ''
  const user = await store.updateUser(
    targetId,
    {
      name: body.name,
      email: body.email,
      role: body.role,
      is_active: body.is_active,
      password_hash,
    },
    actor,
  )
  invalidateAuthUserCache(targetId)
  return c.json({ user })
})

app.get('/api/dashboard', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const dateFrom = (c.req.query('date_from') || '').trim()
  const dateTo = (c.req.query('date_to') || '').trim()
  const customerId = (c.req.query('customer_id') || '').trim()
  const cacheKey = `dashboard:${store.mode}:${dateFrom}:${dateTo}:${customerId}`
  return cachedJsonResponse(c, 'dashboard', cacheKey, () =>
    jrc.getEnrichedDashboard({ dateFrom, dateTo, customerId }),
  )
})

app.get('/api/items', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'items', `items:${store.mode}`, async () => {
    const items = await jrc.listEnrichedItems(true)
    return { items }
  })
})

app.post('/api/items', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const item = await jrc.createEnrichedItem(body, actor)
  return c.json({ item }, 201)
})

app.put('/api/items/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const id = c.req.param('id')
  const body = await c.req.json()
  const item = await jrc.updateEnrichedItem(id, body, actor)
  return c.json({ item })
})

app.patch('/api/items/:id/status', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const id = c.req.param('id')
  const body = await c.req.json<{ is_active?: boolean }>()
  const item = await jrc.toggleItemStatus(id, Boolean(body.is_active), actor)
  return c.json({ item })
})

app.patch('/api/items/:id/quick', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const id = c.req.param('id')
  const body = await c.req.json<{ harga?: number; foto?: string }>()
  const item = await jrc.updateEnrichedItem(
    id,
    {
      harga: body.harga,
      foto: body.foto,
    },
    actor,
  )
  return c.json({ item })
})

app.delete('/api/items/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const id = c.req.param('id')
  await store.deleteItem(id, actor)
  return c.json({ ok: true })
})

app.get('/api/customers', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'customers', `customers:${store.mode}`, async () => {
    const customers = await jrc.listCustomers(true)
    return { customers }
  })
})

app.post('/api/customers', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const customer = await jrc.createCustomer(body, actor)
  return c.json({ customer }, 201)
})

app.put('/api/customers/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const customer = await jrc.updateCustomer(c.req.param('id'), body, actor)
  return c.json({ customer })
})

app.delete('/api/customers/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  await jrc.deleteCustomer(c.req.param('id'), actor)
  return c.json({ ok: true })
})

app.get('/api/recipes/next-out-code', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const next_code = await jrc.peekNextRecipeOutCode()
  return c.json({ next_code })
})

app.get('/api/recipes', async (c) => {
  const store = createStore(c.env)
  const rawType = c.req.query('type')
  const type: RecipeType | undefined = rawType === 'in' || rawType === 'out' ? rawType : undefined
  return cachedJsonResponse(c, 'recipes', `recipes:${store.mode}:${type || 'all'}`, async () => {
    const recipes = await store.listRecipes(type)
    return { recipes }
  })
})

app.post('/api/recipes', requireMaster, async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  if (body && body.recipe_type === 'out') {
    body.recipe_code = await jrc.generateMonotonicRecipeOutCode()
  }
  const recipe = await store.createRecipe(body, actor)
  return c.json({ recipe }, 201)
})

app.put('/api/recipes/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const recipe = await store.updateRecipe(c.req.param('id') || '', body, actor)
  return c.json({ recipe })
})

app.post('/api/recipes/:id/cancel', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json<{ reason?: string }>().catch(() => ({ reason: '' }))
  const recipe = await store.cancelRecipe(c.req.param('id') || '', actor, body.reason)
  return c.json({ recipe })
})

app.delete('/api/recipes/:id', requireMaster, async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteRecipe(c.req.param('id') || '', actor)
  return c.json({ ok: true })
})

app.get('/api/stock-in', async (c) => {
  const store = createStore(c.env)
  return cachedJsonResponse(c, 'stock-in', `stock-in:${store.mode}`, async () => {
    const records = await store.listStockIn()
    return { records }
  })
})

app.post('/api/stock-in', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.createStockInBatch(body, actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  return c.json(result, 201)
})

app.put('/api/stock-in/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const record = await store.updateStockIn(c.req.param('id'), body, actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  return c.json({ record })
})

app.delete('/api/stock-in/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteStockIn(c.req.param('id'), actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  return c.json({ ok: true })
})

app.get('/api/stock-out', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'stock-out', `stock-out:${store.mode}`, async () => {
    const records = await jrc.listEnrichedStockOut()
    return { records }
  })
})

app.post('/api/stock-out', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await jrc.createNonPOStockOutBatch(body, actor)
  return c.json(result, 201)
})

app.post('/api/stock-out/:id/confirm-deduct', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const record = await jrc.confirmStockOutDeduction(c.req.param('id'), actor)
  return c.json({ record })
})

app.put('/api/stock-out/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const record = await store.updateStockOut(c.req.param('id'), body, actor)
  return c.json({ record })
})

app.delete('/api/stock-out/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteStockOut(c.req.param('id'), actor)
  return c.json({ ok: true })
})

app.get('/api/pos', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'pos', `pos:${store.mode}`, async () => {
    const pos = await jrc.listEnrichedPOs()
    return { pos }
  })
})

app.get('/api/pos/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const poId = c.req.param('id')
  return cachedJsonResponse(c, 'pos', `pos-detail:${store.mode}:${poId}`, async () => {
    const po = await jrc.getEnrichedPODetail(poId)
    return { po }
  })
})

app.post('/api/pos', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const po = await jrc.createJRCarePO(body, actor)
  return c.json({ po }, 201)
})

app.put('/api/pos/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const po = await jrc.updateJRCarePO(c.req.param('id'), body, actor)
  return c.json({ po })
})

app.post('/api/pos/:id/confirm-dispatch', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const po = await jrc.confirmPODispatch(c.req.param('id'), actor)
  return c.json({ po })
})

app.post('/api/pos/:id/cancel', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const po = await jrc.cancelPO(c.req.param('id'), actor)
  return c.json({ po })
})

app.delete('/api/pos/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const cascade = c.req.query('cascade') === '1' || c.req.query('cascade') === 'true'
  await jrc.deleteJRCarePO(c.req.param('id'), actor, cascade)
  return c.json({ ok: true })
})

app.post('/api/pos/:id/items', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  await store.addPOItems(c.req.param('id'), body, actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  const po = await jrc.getEnrichedPODetail(c.req.param('id'))
  return c.json({ po })
})

app.post('/api/pos/:id/payments', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.recordPOPayment(c.req.param('id'), body, actor)
  return c.json(result, 201)
})

app.put('/api/pos/:id/payments/:paymentId', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.updatePOPayment(c.req.param('id'), c.req.param('paymentId'), body, actor)
  return c.json(result)
})

app.get('/api/delivery-notes', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'delivery-notes', `delivery-notes:${store.mode}`, async () => {
    const delivery_notes = await jrc.listDeliveryNotes()
    return { delivery_notes }
  })
})

app.post('/api/delivery-notes', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const delivery_note = await jrc.createDeliveryNote(body, actor)
  return c.json({ delivery_note }, 201)
})

app.put('/api/delivery-notes/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const delivery_note = await jrc.updateDeliveryNote(c.req.param('id'), body, actor)
  return c.json({ delivery_note })
})

app.delete('/api/delivery-notes/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const cascade = c.req.query('cascade') === '1' || c.req.query('cascade') === 'true'
  await jrc.deleteDeliveryNote(c.req.param('id'), actor, cascade)
  return c.json({ ok: true })
})

app.get('/api/sales-invoices', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'sales-invoices', `sales-invoices:${store.mode}`, async () => {
    const invoices = await jrc.listSalesInvoices()
    return { invoices }
  })
})

app.post('/api/sales-invoices', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const invoice = await jrc.createSalesInvoiceFromDN(body, actor)
  return c.json({ invoice }, 201)
})

app.post('/api/sales-invoices/:id/cancel', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const invoice = await jrc.cancelSalesInvoice(c.req.param('id'), actor)
  return c.json({ invoice })
})

app.delete('/api/sales-invoices/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const cascade = c.req.query('cascade') === '1' || c.req.query('cascade') === 'true'
  await jrc.deleteSalesInvoice(c.req.param('id'), actor, cascade)
  return c.json({ ok: true })
})

app.get('/api/customer-payments', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'customer-payments', `customer-payments:${store.mode}`, () =>
    jrc.listCustomerPaymentsAndLedgers(),
  )
})

app.post('/api/customer-payments', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const payment = await jrc.recordCustomerPayment(body, actor)
  return c.json({ payment }, 201)
})

app.post('/api/customer-payments/:id/cancel', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const payment = await jrc.cancelCustomerPayment(c.req.param('id'), actor)
  return c.json({ payment })
})

app.delete('/api/customer-payments/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  await jrc.deleteCustomerPayment(c.req.param('id'), actor)
  return c.json({ ok: true })
})

app.get('/api/returns', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'returns', `returns:${store.mode}`, async () => {
    const returns = await jrc.listGoodsReturns()
    return { returns }
  })
})

app.post('/api/returns', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const record = await jrc.createGoodsReturn(body, actor)
  return c.json({ record }, 201)
})

app.post('/api/returns/:id/cancel', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const record = await jrc.cancelGoodsReturn(c.req.param('id'), actor)
  return c.json({ record })
})

app.delete('/api/returns/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  await jrc.deleteGoodsReturn(c.req.param('id'), actor)
  return c.json({ ok: true })
})

app.get('/api/stock-movements', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const itemId = (c.req.query('item_id') || '').trim() || undefined
  const limit = Number(c.req.query('limit') || 150)
  const movements = await jrc.listStockMovements(itemId, Number.isFinite(limit) ? limit : 150)
  return c.json({ movements })
})

app.get('/api/stock-opnames', async (c) => {
  const store = createStore(c.env)
  return cachedJsonResponse(c, 'stock-opnames', `stock-opnames:${store.mode}`, async () => {
    const records = await store.listStockOpnames()
    return { records }
  })
})

app.post('/api/stock-opnames', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.createStockOpnameBatch(body, actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  return c.json(result, 201)
})

app.put('/api/stock-opnames/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const record = await store.updateStockOpname(c.req.param('id'), body, actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  return c.json({ record })
})

app.delete('/api/stock-opnames/:id', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteStockOpname(c.req.param('id'), actor)
  await jrc.reallocateActivePOs(actor).catch(() => {})
  return c.json({ ok: true })
})

app.get('/api/activities', async (c) => {
  const store = createStore(c.env)
  const limit = Number(c.req.query('limit') || 200)
  const safeLimit = Number.isFinite(limit) ? limit : 200
  return cachedJsonResponse(c, 'activities', `activities:${store.mode}:${safeLimit}`, async () => {
    const logs = await store.listActivities(safeLimit)
    return { logs }
  })
})

app.get('/api/settings', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  return cachedJsonResponse(c, 'settings', `settings:${store.mode}`, async () => {
    const settings = await jrc.getEnrichedSettings()
    return { settings }
  })
})

app.put('/api/settings', async (c) => {
  const store = createStore(c.env)
  const jrc = new JRCareService(c.env, store)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const settings = await jrc.updateEnrichedSettings(body, actor)
  return c.json({ settings })
})

app.all('/api/*', (c) => {
  return c.json({ error: 'Endpoint API tidak ditemukan.' }, 404)
})

app.all('*', async (c) => {
  if (c.env && c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw)
  }
  return c.text('Stokruang API Worker aktif. Jalankan frontend di http://localhost:8080.', 200)
})

export default app
