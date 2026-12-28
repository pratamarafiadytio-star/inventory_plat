import { reactive, ref } from 'vue'
import type {
  ActivityLogRecord,
  AppSettings,
  CustomerLedgerSummary,
  CustomerPaymentRecord,
  CustomerRecord,
  DashboardSummary,
  DeliveryNoteRecord,
  DeliveryNoteStatus,
  GoodsReturnRecord,
  Item,
  LinkedDeleteItem,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  RealtimeConfig,
  RecipeRecord,
  RecipeType,
  SalesInvoiceRecord,
  SizeCategoryGroup,
  StockInRecord,
  StockMovementRecord,
  StockOpnameRecord,
  StockOutRecord,
  StockOutTransactionType,
  SyncModule,
  SyncVersionsMap,
  UserProfile,
  UserRole,
} from '@shared/types'
import { compressImageForUpload, preloadMediaUrls, registerInstantMediaPreview } from './media'

export class ApiError extends Error {
  status: number
  data?: Record<string, unknown>
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

export function extractCascadeDeleteItems(err: unknown): LinkedDeleteItem[] | null {
  if (!(err instanceof ApiError) || !err.data) return null
  if (err.data.can_cascade !== true || !Array.isArray(err.data.linked_items)) return null
  return err.data.linked_items as LinkedDeleteItem[]
}

export const ALL_SYNC_MODULES: SyncModule[] = [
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

interface CacheEntry<T = unknown> {
  data: T
  etag: string
  module: SyncModule
  stale: boolean
  needsServerBypass: boolean
}

const TAB_SESSION_KEY = 'stokruang_tab_token'
const responseCache = new Map<string, CacheEntry>()
const inflightGet = new Map<string, Promise<unknown>>()
const knownDbVersions: Partial<Record<SyncModule, number>> = {}
const lastLocalMutationAt: Partial<Record<SyncModule, number>> = {}
const lastFetchCompletedAt: Partial<Record<SyncModule, number>> = {}
let cacheEpoch = 0

export const apiMutationVersion = ref(0)
export const moduleSyncVersions = reactive<Record<SyncModule, number>>({
  dashboard: 0,
  items: 0,
  customers: 0,
  'stock-in': 0,
  'stock-out': 0,
  pos: 0,
  'delivery-notes': 0,
  'sales-invoices': 0,
  'customer-payments': 0,
  returns: 0,
  recipes: 0,
  'stock-opnames': 0,
  activities: 0,
  settings: 0,
  users: 0,
})

function urlToSyncModule(url: string): SyncModule {
  if (url.startsWith('/api/dashboard')) return 'dashboard'
  if (url.startsWith('/api/returns')) return 'returns'
  if (url.startsWith('/api/items')) return 'items'
  if (url.startsWith('/api/customers')) return 'customers'
  if (url.startsWith('/api/stock-in')) return 'stock-in'
  if (url.startsWith('/api/stock-out')) return 'stock-out'
  if (url.startsWith('/api/pos')) return 'pos'
  if (url.startsWith('/api/delivery-notes')) return 'delivery-notes'
  if (url.startsWith('/api/sales-invoices')) return 'sales-invoices'
  if (url.startsWith('/api/customer-payments')) return 'customer-payments'
  if (url.startsWith('/api/recipes')) return 'recipes'
  if (url.startsWith('/api/stock-opnames')) return 'stock-opnames'
  if (url.startsWith('/api/activities')) return 'activities'
  if (url.startsWith('/api/settings') || url.startsWith('/api/public/branding')) return 'settings'
  if (url.startsWith('/api/users')) return 'users'
  return 'dashboard'
}

export function getTabSessionToken(): string {
  if (typeof window === 'undefined') return ''
  try {
    return (window.sessionStorage.getItem(TAB_SESSION_KEY) || '').trim()
  } catch {
    return ''
  }
}

export function setTabSessionToken(token: string) {
  if (typeof window === 'undefined') return
  try {
    if (token) window.sessionStorage.setItem(TAB_SESSION_KEY, token)
    else window.sessionStorage.removeItem(TAB_SESSION_KEY)
  } catch {}
}

export function clearTabSessionToken() {
  setTabSessionToken('')
}

let sessionExpiredHandler: (() => void) | null = null

export function setSessionExpiredHandler(handler: () => void) {
  sessionExpiredHandler = handler
}

export function seedKnownDbVersions(versions?: SyncVersionsMap | null) {
  if (!versions) return
  for (const mod of ALL_SYNC_MODULES) {
    const v = versions[mod]
    if (typeof v === 'number' && Number.isFinite(v)) {
      knownDbVersions[mod] = v
    }
  }
}

export function resetSyncState() {
  cacheEpoch += 1
  responseCache.clear()
  inflightGet.clear()
  for (const mod of ALL_SYNC_MODULES) {
    delete knownDbVersions[mod]
    delete lastLocalMutationAt[mod]
    delete lastFetchCompletedAt[mod]
  }
}

const liveChannel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('stokruang_live_sync')
    : null

if (liveChannel) {
  liveChannel.onmessage = (ev: MessageEvent<{ modules?: SyncModule[] }>) => {
    const mods = Array.isArray(ev.data?.modules) && ev.data.modules.length > 0 ? ev.data.modules : ALL_SYNC_MODULES
    markModulesStale(mods, { broadcast: false, remote: true })
  }
}

export function markModulesStale(
  modules: SyncModule[],
  options: { broadcast?: boolean; remote?: boolean; isLocalMutation?: boolean } = {},
) {
  const unique = Array.from(new Set(modules))
  if (unique.length === 0) return

  const now = Date.now()
  cacheEpoch += 1

  for (const mod of unique) {
    if (options.isLocalMutation) {
      lastLocalMutationAt[mod] = now
    }
    for (const [url, entry] of responseCache.entries()) {
      if (entry.module === mod) {
        entry.stale = true
        entry.needsServerBypass = true
      }
      if (inflightGet.has(url) && urlToSyncModule(url) === mod) {
        inflightGet.delete(url)
      }
    }
    moduleSyncVersions[mod] += 1
  }

  apiMutationVersion.value += 1

  if (options.broadcast !== false) {
    try {
      liveChannel?.postMessage({ modules: unique, ts: now })
    } catch {}
  }
}

export function applyRemoteSyncVersions(incoming: SyncVersionsMap): SyncModule[] {
  const now = Date.now()
  const changed: SyncModule[] = []

  for (const mod of ALL_SYNC_MODULES) {
    const nextVer = incoming[mod]
    if (typeof nextVer !== 'number' || !Number.isFinite(nextVer)) continue

    const prevVer = knownDbVersions[mod]
    if (prevVer === undefined) {
      knownDbVersions[mod] = nextVer
      continue
    }

    if (nextVer <= prevVer) continue

    knownDbVersions[mod] = nextVer

    const localMutAt = lastLocalMutationAt[mod] || 0
    const fetchedAt = lastFetchCompletedAt[mod] || 0
    const isSelfEcho =
      nextVer === prevVer + 1 && now - localMutAt < 2500 && fetchedAt >= localMutAt

    if (!isSelfEcho) {
      changed.push(mod)
    }
  }

  if (changed.length > 0) {
    markModulesStale(changed, { broadcast: false, remote: true })
  }

  return changed
}

export function invalidateApiCache(prefixes?: string[]) {
  if (!prefixes || prefixes.length === 0) {
    markModulesStale(ALL_SYNC_MODULES, { broadcast: true, remote: true })
    return
  }
  const mods = new Set<SyncModule>()
  for (const p of prefixes) {
    mods.add(urlToSyncModule(p))
  }
  markModulesStale(Array.from(mods), { broadcast: true, remote: true })
}

export function hasCachedResponse(url: string): boolean {
  const hit = responseCache.get(url)
  return Boolean(hit && !hit.stale)
}

export function prefetchRouteData(path: string) {
  const warm = (fn: () => Promise<unknown>, url: string) => {
    if (hasCachedResponse(url) || inflightGet.has(url)) return
    void fn().catch(() => {})
  }
  switch (path) {
    case '/':
      warm(() => api.dashboard.get(), '/api/dashboard')
      break
    case '/pencarian-cepat':
    case '/barang':
      warm(() => api.items.list(), '/api/items')
      break
    case '/pesanan':
      warm(() => api.pos.list(), '/api/pos')
      break
    case '/delivery-note':
      warm(() => api.deliveryNotes.list(), '/api/delivery-notes')
      break
    case '/faktur-penjualan':
      warm(() => api.salesInvoices.list(), '/api/sales-invoices')
      break
    case '/retur-barang':
      warm(() => api.returns.list(), '/api/returns')
      break
    case '/pembayaran':
      warm(() => api.customerPayments.list(), '/api/customer-payments')
      break
    case '/barang-masuk':
      warm(() => api.stockIn.list(), '/api/stock-in')
      break
    case '/barang-keluar':
      warm(() => api.stockOut.list(), '/api/stock-out')
      break
    case '/resep-atasan':
      warm(() => api.recipes.list(), '/api/recipes')
      break
    case '/stock-opname':
      warm(() => api.stockOpnames.list(), '/api/stock-opnames')
      break
    case '/riwayat-aktivitas':
      warm(() => api.activities.list(250), '/api/activities?limit=250')
      break
    case '/pengaturan':
      warm(() => api.settings.get(), '/api/settings')
      warm(() => api.customers.list(), '/api/customers')
      break
    default:
      break
  }
}

async function rawFetch<T>(
  url: string,
  options: RequestInit = {},
  meta?: { etag?: string; bypassServerCache?: boolean },
): Promise<{ data: T; etag: string; notModified: boolean }> {
  const headers = new Headers(options.headers || {})
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const tabToken = getTabSessionToken()
  if (tabToken && !headers.has('X-Session-Tab')) {
    headers.set('X-Session-Tab', tabToken)
  }
  if (meta?.etag && (!options.method || options.method === 'GET')) {
    headers.set('If-None-Match', meta.etag)
  }
  if (meta?.bypassServerCache) {
    headers.set('X-Sync-Refresh', '1')
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
    cache: 'no-store',
  })

  const responseEtag = (res.headers.get('ETag') || meta?.etag || '').trim()

  if (res.status === 304) {
    return { data: undefined as T, etag: responseEtag, notModified: true }
  }

  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { error: text }
  }

  if (!res.ok) {
    if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/me') {
      clearTabSessionToken()
      resetSyncState()
      sessionExpiredHandler?.()
    }
    const msg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Permintaan gagal (${res.status})`) || 'Terjadi kesalahan'
    const errPayload = data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined
    throw new ApiError(msg, res.status, errPayload)
  }

  return { data: data as T, etag: responseEtag, notModified: false }
}

function fetchAndStore<T>(
  url: string,
  module: SyncModule,
  onData?: (data: T) => void,
): Promise<T> {
  const existing = inflightGet.get(url) as Promise<T> | undefined
  if (existing) return existing

  const prevEntry = responseCache.get(url) as CacheEntry<T> | undefined
  const requestEpoch = cacheEpoch

  const promise = rawFetch<T>(
    url,
    {},
    {
      etag: prevEntry?.etag || undefined,
      bypassServerCache: Boolean(prevEntry?.needsServerBypass),
    },
  )
    .then(({ data, etag, notModified }) => {
      const resolvedData = notModified && prevEntry ? prevEntry.data : data
      lastFetchCompletedAt[module] = Date.now()
      if (requestEpoch === cacheEpoch) {
        responseCache.set(url, {
          data: resolvedData,
          etag: etag || prevEntry?.etag || '',
          module,
          stale: false,
          needsServerBypass: false,
        })
      }
      if (!notModified && onData) onData(resolvedData)
      return resolvedData
    })
    .finally(() => {
      if (inflightGet.get(url) === promise) {
        inflightGet.delete(url)
      }
    })

  inflightGet.set(url, promise)
  return promise
}

function cachedGet<T>(url: string, module: SyncModule, onData?: (data: T) => void): Promise<T> {
  const hit = responseCache.get(url) as CacheEntry<T> | undefined
  if (hit && !hit.stale) {
    return Promise.resolve(hit.data)
  }
  return fetchAndStore<T>(url, module, onData)
}

async function mutate<T>(url: string, options: RequestInit, affectedModules: SyncModule[]): Promise<T> {
  const { data } = await rawFetch<T>(url, options)
  markModulesStale(affectedModules, { broadcast: true, remote: false, isLocalMutation: true })
  return data
}

export const api = {
  auth: {
    me: async () => {
      const { data } = await rawFetch<{
        user: UserProfile | null
        storage_mode: 'supabase' | 'local-demo'
        realtime?: RealtimeConfig | null
        sync_versions?: SyncVersionsMap | null
      }>('/api/auth/me')
      if (data.sync_versions) seedKnownDbVersions(data.sync_versions)
      return data
    },
    login: async (payload: { email: string; password: string }) => {
      resetSyncState()
      const { data } = await rawFetch<{
        user: UserProfile
        storage_mode: 'supabase' | 'local-demo'
        tab_token: string
        realtime?: RealtimeConfig | null
        sync_versions?: SyncVersionsMap | null
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (data.tab_token) {
        setTabSessionToken(data.tab_token)
      }
      if (data.sync_versions) {
        seedKnownDbVersions(data.sync_versions)
      }
      return data
    },
    logout: async () => {
      resetSyncState()
      clearTabSessionToken()
      const { data } = await rawFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
      return data
    },
  },

  sync: {
    checkVersions: async (): Promise<{
      supported: boolean
      realtime_enabled: boolean
      changed: SyncModule[]
    }> => {
      const { data } = await rawFetch<{
        supported: boolean
        realtime_enabled: boolean
        versions: SyncVersionsMap
      }>('/api/sync/versions')
      const changed = applyRemoteSyncVersions(data.versions || {})
      return {
        supported: data.supported,
        realtime_enabled: data.realtime_enabled,
        changed,
      }
    },
  },

  users: {
    list: () => cachedGet<{ users: UserProfile[] }>('/api/users', 'users'),
    create: (payload: { name: string; email: string; password: string; role: UserRole }) =>
      mutate<{ user: UserProfile }>(
        '/api/users',
        { method: 'POST', body: JSON.stringify(payload) },
        ['users', 'activities'],
      ),
    update: (
      id: string,
      payload: { name?: string; email?: string; password?: string; role?: UserRole; is_active?: boolean },
    ) =>
      mutate<{ user: UserProfile }>(
        `/api/users/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['users', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }, ['users', 'activities']),
  },

  dashboard: {
    get: (params?: { date_from?: string; date_to?: string; customer_id?: string }) => {
      const qs = new URLSearchParams()
      if (params?.date_from) qs.set('date_from', params.date_from)
      if (params?.date_to) qs.set('date_to', params.date_to)
      if (params?.customer_id) qs.set('customer_id', params.customer_id)
      const q = qs.toString()
      return cachedGet<DashboardSummary>(q ? `/api/dashboard?${q}` : '/api/dashboard', 'dashboard')
    },
  },

  items: {
    list: () =>
      cachedGet<{ items: Item[] }>('/api/items', 'items', (res) => {
        preloadMediaUrls(res.items.map((it) => it.foto))
      }),
    create: (payload: {
      kode: string
      code_jr_care?: string
      nama: string
      spesifikasi?: string
      ukuran: string
      satuan: string
      harga: number
      foto?: string
      stok_awal: number
    }) =>
      mutate<{ item: Item }>(
        '/api/items',
        { method: 'POST', body: JSON.stringify(payload) },
        ['items', 'dashboard', 'activities'],
      ),
    update: (
      id: string,
      payload: {
        kode?: string
        code_jr_care?: string
        nama?: string
        spesifikasi?: string
        ukuran?: string
        satuan?: string
        harga?: number
        foto?: string
        is_active?: boolean
      },
    ) =>
      mutate<{ item: Item }>(
        `/api/items/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['items', 'dashboard', 'activities'],
      ),
    toggleStatus: (id: string, is_active: boolean) =>
      mutate<{ item: Item }>(
        `/api/items/${id}/status`,
        { method: 'PATCH', body: JSON.stringify({ is_active }) },
        ['items', 'dashboard', 'activities'],
      ),
    quickUpdate: (id: string, payload: { harga: number; foto: string }) =>
      mutate<{ item: Item }>(
        `/api/items/${id}/quick`,
        { method: 'PATCH', body: JSON.stringify(payload) },
        ['items', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(`/api/items/${id}`, { method: 'DELETE' }, ['items', 'dashboard', 'activities']),
  },

  customers: {
    list: () => cachedGet<{ customers: CustomerRecord[] }>('/api/customers', 'customers'),
    create: (payload: {
      name: string
      address?: string
      phone?: string
      email?: string
      nib?: string
      npwp?: string
      notes?: string
    }) =>
      mutate<{ customer: CustomerRecord }>(
        '/api/customers',
        { method: 'POST', body: JSON.stringify(payload) },
        ['customers', 'dashboard', 'activities'],
      ),
    update: (
      id: string,
      payload: {
        name?: string
        address?: string
        phone?: string
        email?: string
        nib?: string
        npwp?: string
        notes?: string
        is_active?: boolean
      },
    ) =>
      mutate<{ customer: CustomerRecord }>(
        `/api/customers/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['customers', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(`/api/customers/${id}`, { method: 'DELETE' }, ['customers', 'dashboard', 'activities']),
  },

  recipes: {
    list: (type?: RecipeType) =>
      cachedGet<{ recipes: RecipeRecord[] }>(
        type ? `/api/recipes?type=${encodeURIComponent(type)}` : '/api/recipes',
        'recipes',
      ),
    nextOutCode: async () => {
      const { data } = await rawFetch<{ next_code: string }>('/api/recipes/next-out-code')
      return data
    },
    create: (payload: {
      recipe_type: RecipeType
      recipe_code?: string
      order_date: string
      notes?: string
      items: Array<{ item_id: string; qty: number }>
    }) =>
      mutate<{ recipe: RecipeRecord }>(
        '/api/recipes',
        { method: 'POST', body: JSON.stringify(payload) },
        ['recipes', 'dashboard', 'activities'],
      ),
    update: (
      id: string,
      payload: {
        recipe_code?: string
        recipe_type?: RecipeType
        order_date: string
        notes?: string
        reason?: string
        items: Array<{ item_id: string; qty: number }>
      },
    ) =>
      mutate<{ recipe: RecipeRecord }>(
        `/api/recipes/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['recipes', 'dashboard', 'activities'],
      ),
    cancel: (id: string, reason?: string) =>
      mutate<{ recipe: RecipeRecord }>(
        `/api/recipes/${id}/cancel`,
        { method: 'POST', body: JSON.stringify({ reason: reason || '' }) },
        ['recipes', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(`/api/recipes/${id}`, { method: 'DELETE' }, ['recipes', 'dashboard', 'activities']),
  },

  stockIn: {
    list: () => cachedGet<{ records: StockInRecord[] }>('/api/stock-in', 'stock-in'),
    createBatch: (payload: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      catatan?: string
      foto?: string
      items?: Array<{ item_id: string; jumlah: number }>
    }) =>
      mutate<{ records: StockInRecord[]; batch_code: string }>(
        '/api/stock-in',
        { method: 'POST', body: JSON.stringify(payload) },
        payload.source === 'recipe'
          ? ['stock-in', 'items', 'pos', 'recipes', 'dashboard', 'activities']
          : ['stock-in', 'items', 'pos', 'dashboard', 'activities'],
      ),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      mutate<{ record: StockInRecord }>(
        `/api/stock-in/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['stock-in', 'items', 'pos', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-in/${id}`,
        { method: 'DELETE' },
        ['stock-in', 'items', 'pos', 'recipes', 'dashboard', 'activities'],
      ),
  },

  stockOut: {
    list: () => cachedGet<{ records: StockOutRecord[] }>('/api/stock-out', 'stock-out'),
    createBatch: (payload: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      transaction_type?: StockOutTransactionType
      customer_id?: string | null
      customer_name?: string
      patient_name?: string
      is_jr_care?: boolean
      delivery_date?: string | null
      stock_deducted?: boolean
      catatan?: string
      items?: Array<{ item_id: string; jumlah: number; unit_price?: number }>
    }) =>
      mutate<{ records: StockOutRecord[]; batch_code: string }>(
        '/api/stock-out',
        { method: 'POST', body: JSON.stringify(payload) },
        payload.source === 'recipe'
          ? ['stock-out', 'items', 'recipes', 'dashboard', 'activities']
          : ['stock-out', 'items', 'delivery-notes', 'dashboard', 'activities'],
      ),
    confirmDeduct: (id: string) =>
      mutate<{ record: StockOutRecord }>(
        `/api/stock-out/${id}/confirm-deduct`,
        { method: 'POST', body: JSON.stringify({}) },
        ['stock-out', 'items', 'dashboard', 'activities'],
      ),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      mutate<{ record: StockOutRecord }>(
        `/api/stock-out/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['stock-out', 'items', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-out/${id}`,
        { method: 'DELETE' },
        ['stock-out', 'items', 'recipes', 'dashboard', 'activities'],
      ),
  },

  pos: {
    list: () => cachedGet<{ pos: PurchaseOrderSummary[] }>('/api/pos', 'pos'),
    get: (id: string) => cachedGet<{ po: PurchaseOrderDetail }>(`/api/pos/${id}`, 'pos'),
    create: (payload: {
      customer_id?: string | null
      customer_name: string
      patient_name?: string
      is_jr_care?: boolean
      order_date: string
      delivery_date?: string | null
      notes?: string
      delivery_address?: string
      pph_percent?: number
      stock_deducted?: boolean
      items: Array<{ item_id: string; qty: number; unit_price?: number }>
      initial_payment_amount?: number
      initial_payment_date?: string
      initial_payment_notes?: string
    }) =>
      mutate<{ po: PurchaseOrderDetail }>(
        '/api/pos',
        { method: 'POST', body: JSON.stringify(payload) },
        ['pos', 'items', 'stock-out', 'dashboard', 'activities'],
      ),
    update: (
      poId: string,
      payload: {
        customer_id?: string | null
        customer_name?: string
        patient_name?: string
        is_jr_care?: boolean
        order_date?: string
        delivery_date?: string | null
        notes?: string
        pph_percent?: number
        items?: Array<{ id: string; qty: number; unit_price: number }>
        deleted_item_ids?: string[]
      },
    ) =>
      mutate<{ po: PurchaseOrderDetail }>(
        `/api/pos/${poId}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['pos', 'items', 'stock-out', 'delivery-notes', 'sales-invoices', 'returns', 'dashboard', 'activities'],
      ),
    confirmDispatch: (poId: string) =>
      mutate<{ po: PurchaseOrderDetail }>(
        `/api/pos/${poId}/confirm-dispatch`,
        { method: 'POST', body: JSON.stringify({}) },
        ['pos', 'items', 'stock-out', 'dashboard', 'activities'],
      ),
    cancel: (poId: string) =>
      mutate<{ po: PurchaseOrderDetail }>(
        `/api/pos/${poId}/cancel`,
        { method: 'POST', body: JSON.stringify({}) },
        ['pos', 'items', 'dashboard', 'activities'],
      ),
    delete: (poId: string, cascade = false) =>
      mutate<{ ok: boolean }>(
        cascade ? `/api/pos/${poId}?cascade=1` : `/api/pos/${poId}`,
        { method: 'DELETE' },
        [
          'pos',
          'items',
          'stock-in',
          'stock-out',
          'delivery-notes',
          'sales-invoices',
          'customer-payments',
          'returns',
          'dashboard',
          'activities',
        ],
      ),
    addItems: (
      poId: string,
      payload: {
        order_date: string
        invoice_id: string | 'new'
        items: Array<{ item_id: string; qty: number; unit_price?: number }>
      },
    ) =>
      mutate<{ po: PurchaseOrderDetail }>(
        `/api/pos/${poId}/items`,
        { method: 'POST', body: JSON.stringify(payload) },
        ['pos', 'items', 'stock-out', 'dashboard', 'activities'],
      ),
    recordPayment: (
      poId: string,
      payload: {
        invoice_id: string
        payment_date: string
        amount: number
        notes?: string
      },
    ) =>
      mutate<{ po: PurchaseOrderDetail; payment: POPaymentRecord }>(
        `/api/pos/${poId}/payments`,
        { method: 'POST', body: JSON.stringify(payload) },
        ['pos', 'customer-payments', 'dashboard', 'activities'],
      ),
    updatePayment: (
      poId: string,
      paymentId: string,
      payload: {
        payment_date?: string
        amount?: number
        notes?: string
      },
    ) =>
      mutate<{ po: PurchaseOrderDetail; payment: POPaymentRecord }>(
        `/api/pos/${poId}/payments/${paymentId}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['pos', 'customer-payments', 'dashboard', 'activities'],
      ),
  },

  deliveryNotes: {
    list: () => cachedGet<{ delivery_notes: DeliveryNoteRecord[] }>('/api/delivery-notes', 'delivery-notes'),
    create: (payload: {
      source_type: 'po' | 'stock_out'
      po_id?: string
      stock_out_batch_code?: string
      delivery_date: string
      ppn_percent?: number
      is_jr_care?: boolean
      received_by?: string
      prepared_by?: string
      approved_by?: string
      notes?: string
      deduct_stock?: boolean
      items?: Array<{ po_item_id?: string; stock_out_id?: string; qty: number }>
    }) =>
      mutate<{ delivery_note: DeliveryNoteRecord }>(
        '/api/delivery-notes',
        { method: 'POST', body: JSON.stringify(payload) },
        ['delivery-notes', 'pos', 'items', 'stock-out', 'sales-invoices', 'customer-payments', 'dashboard', 'activities'],
      ),
    update: (
      id: string,
      payload: {
        delivery_date?: string
        is_jr_care?: boolean
        received_by?: string
        prepared_by?: string
        approved_by?: string
        notes?: string
        status?: DeliveryNoteStatus
      },
    ) =>
      mutate<{ delivery_note: DeliveryNoteRecord }>(
        `/api/delivery-notes/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['delivery-notes', 'pos', 'sales-invoices', 'returns', 'customer-payments', 'dashboard', 'activities'],
      ),
    delete: (id: string, cascade = false) =>
      mutate<{ ok: boolean }>(
        cascade ? `/api/delivery-notes/${id}?cascade=1` : `/api/delivery-notes/${id}`,
        { method: 'DELETE' },
        [
          'delivery-notes',
          'pos',
          'items',
          'stock-in',
          'stock-out',
          'sales-invoices',
          'customer-payments',
          'returns',
          'dashboard',
          'activities',
        ],
      ),
  },

  salesInvoices: {
    list: () => cachedGet<{ invoices: SalesInvoiceRecord[] }>('/api/sales-invoices', 'sales-invoices'),
    create: (payload: {
      delivery_note_id: string
      invoice_date?: string
      ppn_percent?: number
      pph_percent?: number
      is_jr_care?: boolean
      notes?: string
      items?: Array<{ delivery_note_item_id: string; qty: number }>
    }) =>
      mutate<{ invoice: SalesInvoiceRecord }>(
        '/api/sales-invoices',
        { method: 'POST', body: JSON.stringify(payload) },
        ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard', 'activities'],
      ),
    cancel: (id: string) =>
      mutate<{ invoice: SalesInvoiceRecord }>(
        `/api/sales-invoices/${id}/cancel`,
        { method: 'POST', body: JSON.stringify({}) },
        ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard', 'activities'],
      ),
    delete: (id: string, cascade = false) =>
      mutate<{ ok: boolean }>(
        cascade ? `/api/sales-invoices/${id}?cascade=1` : `/api/sales-invoices/${id}`,
        { method: 'DELETE' },
        ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard', 'activities'],
      ),
  },

  customerPayments: {
    list: () =>
      cachedGet<{ payments: CustomerPaymentRecord[]; ledgers: CustomerLedgerSummary[] }>(
        '/api/customer-payments',
        'customer-payments',
      ),
    create: (payload: {
      customer_id?: string | null
      customer_name?: string
      payment_date: string
      amount: number
      payment_method?: string
      proof_url?: string
      proof_name?: string
      notes?: string
      allocations?: Array<{
        doc_type: 'sales_invoice' | 'delivery_note'
        doc_id: string
        amount: number
      }>
    }) =>
      mutate<{ payment: CustomerPaymentRecord }>(
        '/api/customer-payments',
        { method: 'POST', body: JSON.stringify(payload) },
        ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard', 'activities'],
      ),
    cancel: (id: string) =>
      mutate<{ payment: CustomerPaymentRecord }>(
        `/api/customer-payments/${id}/cancel`,
        { method: 'POST', body: JSON.stringify({}) },
        ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/customer-payments/${id}`,
        { method: 'DELETE' },
        ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard', 'activities'],
      ),
  },

  returns: {
    list: () => cachedGet<{ returns: GoodsReturnRecord[] }>('/api/returns', 'returns'),
    create: (payload: {
      delivery_note_id: string
      invoice_id?: string | null
      invoice_number?: string
      return_date?: string
      terms?: string
      notes?: string
      items: Array<{ delivery_note_item_id: string; qty: number; reason?: string }>
    }) =>
      mutate<{ record: GoodsReturnRecord }>(
        '/api/returns',
        { method: 'POST', body: JSON.stringify(payload) },
        ['returns', 'delivery-notes', 'sales-invoices', 'items', 'stock-in', 'pos', 'dashboard', 'activities'],
      ),
    cancel: (id: string) =>
      mutate<{ record: GoodsReturnRecord }>(
        `/api/returns/${id}/cancel`,
        { method: 'POST', body: JSON.stringify({}) },
        ['returns', 'delivery-notes', 'sales-invoices', 'items', 'stock-in', 'pos', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/returns/${id}`,
        { method: 'DELETE' },
        ['returns', 'delivery-notes', 'sales-invoices', 'items', 'stock-in', 'pos', 'dashboard', 'activities'],
      ),
  },

  stockMovements: {
    list: async (itemId?: string, limit = 150) => {
      const qs = new URLSearchParams()
      if (itemId) qs.set('item_id', itemId)
      qs.set('limit', String(limit))
      const { data } = await rawFetch<{ movements: StockMovementRecord[] }>(`/api/stock-movements?${qs.toString()}`)
      return data
    },
  },

  stockOpnames: {
    list: () => cachedGet<{ records: StockOpnameRecord[] }>('/api/stock-opnames', 'stock-opnames'),
    createBatch: (payload: {
      tanggal: string
      items: Array<{ item_id: string; stok_fisik: number; catatan?: string }>
    }) =>
      mutate<{ records: StockOpnameRecord[]; batch_code: string }>(
        '/api/stock-opnames',
        { method: 'POST', body: JSON.stringify(payload) },
        ['stock-opnames', 'items', 'pos', 'dashboard', 'activities'],
      ),
    update: (id: string, payload: { tanggal?: string; stok_fisik?: number; catatan?: string }) =>
      mutate<{ record: StockOpnameRecord }>(
        `/api/stock-opnames/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['stock-opnames', 'items', 'pos', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-opnames/${id}`,
        { method: 'DELETE' },
        ['stock-opnames', 'items', 'pos', 'dashboard', 'activities'],
      ),
  },

  activities: {
    list: (limit = 200) => cachedGet<{ logs: ActivityLogRecord[] }>(`/api/activities?limit=${limit}`, 'activities'),
  },

  branding: {
    get: () =>
      cachedGet<{ store_name: string; store_logo: string; store_tagline: string }>(
        '/api/public/branding',
        'settings',
        (res) => {
          preloadMediaUrls([res.store_logo])
        },
      ),
  },

  settings: {
    get: () =>
      cachedGet<{ settings: AppSettings }>('/api/settings', 'settings', (res) => {
        preloadMediaUrls([
          res.settings.store_logo,
          res.settings.company_stamp,
          ...Object.values(res.settings.item_name_photos || {}),
        ])
      }),
    update: (payload: Partial<{
      store_name: string
      store_logo?: string
      store_tagline?: string
      language?: 'id' | 'en'
      store_address: string
      store_phone: string
      company_email?: string
      company_fax?: string
      company_siup?: string
      company_npwp?: string
      company_ipak?: string
      company_website?: string
      company_stamp?: string
      bank_name?: string
      bank_account_number?: string
      bank_account_holder?: string
      dn_prefix?: string
      dn_next_seq?: number
      invoice_prefix?: string
      invoice_next_seq?: number
      default_ppn_percent?: number
      default_pph_percent?: number
      low_stock_threshold: number
      latitude: number | null
      longitude: number | null
      size_options?: string[]
      size_categories?: SizeCategoryGroup[]
      unit_options?: string[]
      item_name_options?: string[]
      item_name_photos?: Record<string, string>
    }>) =>
      mutate<{ settings: AppSettings }>(
        '/api/settings',
        { method: 'PUT', body: JSON.stringify(payload) },
        ['settings', 'dashboard', 'activities'],
      ),
  },

  media: {
    upload: async (file: File) => {
      const isPdf = file.type === 'application/pdf'
      const prepared = isPdf ? file : await compressImageForUpload(file)
      const fd = new FormData()
      fd.append('file', prepared)
      const { data } = await rawFetch<{ url: string; key: string; storage: string }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      })
      if (!isPdf) registerInstantMediaPreview(data.url, prepared)
      return data
    },
  },
}
