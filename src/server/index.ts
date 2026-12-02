import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { sign, verify } from 'hono/jwt'
import bcrypt from 'bcryptjs'
import type { RecipeType, UserRole } from '@shared/types'
import { isSupabaseConfigured, normalizeRole, type AuthUser, type Bindings } from './env'
import { actorFromAuth, AppError, createStore } from './store'

const AUTH_COOKIE_NAME = 'stokruang_session'
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 hari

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
    maxAge: TOKEN_TTL_SECONDS,
  })
}

async function requireAuth(
  c: Context<{ Bindings: Bindings; Variables: AppVariables }>,
  next: () => Promise<void>,
) {
  const token = getCookie(c, AUTH_COOKIE_NAME)
  if (!token) {
    return c.json({ error: 'Sesi login tidak ditemukan. Silakan login terlebih dahulu.' }, 401)
  }
  try {
    const decoded = (await verify(token, getJwtSecret(c), 'HS256')) as unknown as AuthUser
    if (!decoded || !decoded.sub) {
      return c.json({ error: 'Token sesi tidak valid.' }, 401)
    }
    const store = createStore(c.env)
    const dbUser = await store.findUserById(decoded.sub)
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

// Global error handler
app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json({ error: err.message }, err.status as 400)
  }
  console.error('[API Error]', err)
  return c.json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan pada server.' }, 500)
})

/* ============================================================================
 * HEALTH & PUBLIC AUTH ROUTES
 * ========================================================================== */

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    app: 'stokruang',
    storage_mode: isSupabaseConfigured(c.env) ? 'supabase' : 'local-demo',
    media_storage: c.env.MEDIA_BUCKET ? 'cloudflare-r2' : 'local-memory',
    timestamp: new Date().toISOString(),
  })
})

app.post('/api/auth/login', async (c) => {
  const store = createStore(c.env)
  await store.ensureDefaultAccounts()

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
  await issueAuthCookie(c, {
    sub: user.id,
    email: user.email,
    name: user.name,
    role,
  })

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
  })
})

app.post('/api/auth/logout', (c) => {
  deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
  return c.json({ ok: true })
})

app.get('/api/auth/me', async (c) => {
  const token = getCookie(c, AUTH_COOKIE_NAME)
  const store = createStore(c.env)
  if (!token) {
    return c.json({ user: null, storage_mode: store.mode })
  }
  try {
    const decoded = (await verify(token, getJwtSecret(c), 'HS256')) as unknown as AuthUser
    const user = await store.findUserById(decoded.sub)
    if (!user || user.is_active === false) {
      deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
      return c.json({ user: null, storage_mode: store.mode })
    }
    return c.json({ user, storage_mode: store.mode })
  } catch {
    deleteCookie(c, AUTH_COOKIE_NAME, { path: '/' })
    return c.json({ user: null, storage_mode: store.mode })
  }
})

/* ============================================================================
 * MEDIA UPLOAD & SERVE (Cloudflare R2 saat deploy; lokal di-handle disk via Vite)
 * ========================================================================== */

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 // 5 MB
const SAFE_MEDIA_KEY = /^[a-zA-Z0-9._-]+$/

const memoryMedia = new Map<string, { body: ArrayBuffer; contentType: string }>()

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
    throw new AppError('Format gambar harus JPG, PNG, WebP, atau GIF.', 400)
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new AppError('Ukuran gambar maksimal 5 MB.', 400)
  }

  const key = `item-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`
  const buffer = await file.arrayBuffer()

  if (c.env.MEDIA_BUCKET) {
    await c.env.MEDIA_BUCKET.put(key, buffer, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    })
    return c.json({ url: `/api/media/${key}`, key, storage: 'cloudflare-r2' }, 201)
  }

  memoryMedia.set(key, { body: buffer, contentType: file.type })
  return c.json({ url: `/api/media/${key}`, key, storage: 'local-memory' }, 201)
})

app.get('/api/media/:key', async (c) => {
  const key = c.req.param('key')
  if (!SAFE_MEDIA_KEY.test(key)) {
    return c.json({ error: 'Nama file tidak valid.' }, 400)
  }

  if (c.env.MEDIA_BUCKET) {
    const obj = await c.env.MEDIA_BUCKET.get(key)
    if (!obj) {
      return c.json({ error: 'File tidak ditemukan.' }, 404)
    }
    const headers = new Headers()
    obj.writeHttpMetadata(headers)
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/octet-stream')
    headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    headers.set('ETag', obj.httpEtag)
    return new Response(obj.body, { headers })
  }

  const cached = memoryMedia.get(key)
  if (!cached) {
    return c.json({ error: 'File tidak ditemukan.' }, 404)
  }
  return new Response(cached.body, {
    headers: {
      'Content-Type': cached.contentType,
      'Cache-Control': 'public, max-age=3600',
    },
  })
})

/* ============================================================================
 * PROTECTED API ROUTES
 * ========================================================================== */

app.use('/api/dashboard*', requireAuth)
app.use('/api/items*', requireAuth)
app.use('/api/recipes*', requireAuth)
app.use('/api/stock-in*', requireAuth)
app.use('/api/stock-out*', requireAuth)
app.use('/api/pos*', requireAuth)
app.use('/api/stock-opnames*', requireAuth)
app.use('/api/activities*', requireAuth)
app.use('/api/settings*', requireAuth)
app.use('/api/users*', requireAuth)

// Manajemen Akun (Master Only)
app.get('/api/users', requireMaster, async (c) => {
  const store = createStore(c.env)
  const users = await store.listUsers()
  return c.json({ users })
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
  return c.json({ user }, 201)
})

app.delete('/api/users/:id', requireMaster, async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteUser(c.req.param('id') || '', actor)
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

  const user = await store.updateUser(
    c.req.param('id') || '',
    {
      name: body.name,
      email: body.email,
      role: body.role,
      is_active: body.is_active,
      password_hash,
    },
    actor,
  )
  return c.json({ user })
})

// Dashboard
app.get('/api/dashboard', async (c) => {
  const store = createStore(c.env)
  const data = await store.getDashboard()
  return c.json(data)
})

// Data Barang
app.get('/api/items', async (c) => {
  const store = createStore(c.env)
  const items = await store.listItems()
  return c.json({ items })
})

app.post('/api/items', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const item = await store.createItem(body, actor)
  return c.json({ item }, 201)
})

app.put('/api/items/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const id = c.req.param('id')
  const body = await c.req.json()
  const item = await store.updateItem(id, body, actor)
  return c.json({ item })
})

app.patch('/api/items/:id/quick', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const id = c.req.param('id')
  const body = await c.req.json<{ harga?: number; foto?: string }>()
  const item = await store.updateItem(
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

// Resep Atasan (List bisa diakses Master & Admin untuk diproses; Create/Cancel/Delete khusus Master)
app.get('/api/recipes', async (c) => {
  const store = createStore(c.env)
  const rawType = c.req.query('type')
  const type: RecipeType | undefined = rawType === 'in' || rawType === 'out' ? rawType : undefined
  const recipes = await store.listRecipes(type)
  return c.json({ recipes })
})

app.post('/api/recipes', requireMaster, async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const recipe = await store.createRecipe(body, actor)
  return c.json({ recipe }, 201)
})

// Admin & Master bisa edit resep pending; setiap perubahan otomatis tercatat di tracking Atasan
app.put('/api/recipes/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const recipe = await store.updateRecipe(c.req.param('id') || '', body, actor)
  return c.json({ recipe })
})

// Master & Admin bisa batalkan/tolak resep yang masih pending (tercatat di audit log)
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

// Barang Masuk (Batch Multi-item + Manual / Resep Atasan)
app.get('/api/stock-in', async (c) => {
  const store = createStore(c.env)
  const records = await store.listStockIn()
  return c.json({ records })
})

app.post('/api/stock-in', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.createStockInBatch(body, actor)
  return c.json(result, 201)
})

app.put('/api/stock-in/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const record = await store.updateStockIn(c.req.param('id'), body, actor)
  return c.json({ record })
})

app.delete('/api/stock-in/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteStockIn(c.req.param('id'), actor)
  return c.json({ ok: true })
})

// Barang Keluar (Batch Multi-item + Manual / Resep Atasan + PO)
app.get('/api/stock-out', async (c) => {
  const store = createStore(c.env)
  const records = await store.listStockOut()
  return c.json({ records })
})

app.post('/api/stock-out', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.createStockOutBatch(body, actor)
  return c.json(result, 201)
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

// Pesanan / PO
app.get('/api/pos', async (c) => {
  const store = createStore(c.env)
  const pos = await store.listPOs()
  return c.json({ pos })
})

app.get('/api/pos/:id', async (c) => {
  const store = createStore(c.env)
  const po = await store.getPODetail(c.req.param('id'))
  return c.json({ po })
})

app.post('/api/pos', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const po = await store.createPO(body, actor)
  return c.json({ po }, 201)
})

app.put('/api/pos/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const po = await store.updatePO(c.req.param('id'), body, actor)
  return c.json({ po })
})

app.delete('/api/pos/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  await store.deletePO(c.req.param('id'), actor)
  return c.json({ ok: true })
})

app.post('/api/pos/:id/items', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const po = await store.addPOItems(c.req.param('id'), body, actor)
  return c.json({ po })
})

app.post('/api/pos/:id/payments', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.recordPOPayment(c.req.param('id'), body, actor)
  return c.json(result, 201)
})

// Stock Opname (Batch All Items)
app.get('/api/stock-opnames', async (c) => {
  const store = createStore(c.env)
  const records = await store.listStockOpnames()
  return c.json({ records })
})

app.post('/api/stock-opnames', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const result = await store.createStockOpnameBatch(body, actor)
  return c.json(result, 201)
})

app.put('/api/stock-opnames/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const record = await store.updateStockOpname(c.req.param('id'), body, actor)
  return c.json({ record })
})

app.delete('/api/stock-opnames/:id', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  await store.deleteStockOpname(c.req.param('id'), actor)
  return c.json({ ok: true })
})

// Riwayat Aktivitas / Audit Log
app.get('/api/activities', async (c) => {
  const store = createStore(c.env)
  const limit = Number(c.req.query('limit') || 200)
  const logs = await store.listActivities(Number.isFinite(limit) ? limit : 200)
  return c.json({ logs })
})

// Pengaturan
app.get('/api/settings', async (c) => {
  const store = createStore(c.env)
  const settings = await store.getSettings()
  return c.json({ settings })
})

app.put('/api/settings', async (c) => {
  const store = createStore(c.env)
  const actor = actorFromAuth(c.get('user'))
  const body = await c.req.json()
  const settings = await store.updateSettings(body, actor)
  return c.json({ settings })
})

// API 404 fallback
app.all('/api/*', (c) => {
  return c.json({ error: 'Endpoint API tidak ditemukan.' }, 404)
})

// Cloudflare Workers / Pages static assets fallback (SPA)
app.all('*', async (c) => {
  if (c.env && c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw)
  }
  return c.text('Stokruang API Worker aktif. Jalankan frontend di http://localhost:8080.', 200)
})

export default app
