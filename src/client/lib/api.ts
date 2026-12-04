import { reactive, ref } from 'vue'
import type {
  ActivityLogRecord,
  AppSettings,
  DashboardSummary,
  Item,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  RealtimeConfig,
  RecipeRecord,
  RecipeType,
  SizeCategoryGroup,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
  SyncModule,
  SyncVersionsMap,
  UserProfile,
  UserRole,
} from '@shared/types'
import { compressImageForUpload, preloadMediaUrls, registerInstantMediaPreview } from './media'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export const ALL_SYNC_MODULES: SyncModule[] = [
  'dashboard',
  'items',
  'stock-in',
  'stock-out',
  'pos',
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
  'stock-in': 0,
  'stock-out': 0,
  pos: 0,
  recipes: 0,
  'stock-opnames': 0,
  activities: 0,
  settings: 0,
  users: 0,
})

function urlToSyncModule(url: string): SyncModule {
  if (url.startsWith('/api/dashboard')) return 'dashboard'
  if (url.startsWith('/api/items')) return 'items'
  if (url.startsWith('/api/stock-in')) return 'stock-in'
  if (url.startsWith('/api/stock-out')) return 'stock-out'
  if (url.startsWith('/api/pos')) return 'pos'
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
        if (options.remote) {
          entry.needsServerBypass = true
        }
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

/**
 * Dipanggil ketika Supabase Realtime atau /api/sync/versions menerima perubahan dari database.
 * Otomatis meredam echo mutasi sendiri agar tidak terjadi double-request!
 */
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

    // Jika mutasi lokal pada modul ini baru saja selesai (< 2 detik) dan delta hanya +1
    // serta data sudah selesai di-fetch ulang setelah mutasi lokal, itu echo mutasi kita sendiri.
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
    throw new ApiError(msg, res.status)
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

/**
 * Change-Driven Cache:
 * Sekali diambil, data tetap dipakai TANPA background refetch diam-diam.
 * Hanya melakukan request baru ke Cloudflare jika modul ditandai berubah
 * (oleh mutasi lokal, tab lain, atau perubahan di Supabase).
 */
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
    /**
     * Cek versi modul terbaru dari Supabase (1 request super ringan).
     * Jika tidak ada yang berubah di Supabase -> 0 request data!
     */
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
    get: () => cachedGet<DashboardSummary>('/api/dashboard', 'dashboard'),
  },

  items: {
    list: () =>
      cachedGet<{ items: Item[] }>('/api/items', 'items', (res) => {
        preloadMediaUrls(res.items.map((it) => it.foto))
      }),
    create: (payload: {
      kode: string
      nama: string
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
        nama?: string
        ukuran?: string
        satuan?: string
        harga?: number
        foto?: string
      },
    ) =>
      mutate<{ item: Item }>(
        `/api/items/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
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

  recipes: {
    list: (type?: RecipeType) =>
      cachedGet<{ recipes: RecipeRecord[] }>(
        type ? `/api/recipes?type=${encodeURIComponent(type)}` : '/api/recipes',
        'recipes',
      ),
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
          ? ['stock-in', 'items', 'recipes', 'dashboard', 'activities']
          : ['stock-in', 'items', 'dashboard', 'activities'],
      ),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      mutate<{ record: StockInRecord }>(
        `/api/stock-in/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['stock-in', 'items', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-in/${id}`,
        { method: 'DELETE' },
        ['stock-in', 'items', 'recipes', 'dashboard', 'activities'],
      ),
  },

  stockOut: {
    list: () => cachedGet<{ records: StockOutRecord[] }>('/api/stock-out', 'stock-out'),
    createBatch: (payload: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      catatan?: string
      items?: Array<{ item_id: string; jumlah: number }>
    }) =>
      mutate<{ records: StockOutRecord[]; batch_code: string }>(
        '/api/stock-out',
        { method: 'POST', body: JSON.stringify(payload) },
        payload.source === 'recipe'
          ? ['stock-out', 'items', 'recipes', 'dashboard', 'activities']
          : ['stock-out', 'items', 'dashboard', 'activities'],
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
      customer_name: string
      order_date: string
      notes?: string
      delivery_address?: string
      delivery_lat?: number | null
      delivery_lng?: number | null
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
        customer_name?: string
        order_date?: string
        notes?: string
        items?: Array<{ id: string; qty: number; unit_price: number }>
      },
    ) =>
      mutate<{ po: PurchaseOrderDetail }>(
        `/api/pos/${poId}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['pos', 'items', 'stock-out', 'dashboard', 'activities'],
      ),
    delete: (poId: string) =>
      mutate<{ ok: boolean }>(
        `/api/pos/${poId}`,
        { method: 'DELETE' },
        ['pos', 'items', 'stock-out', 'dashboard', 'activities'],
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
        ['pos', 'dashboard', 'activities'],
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
        ['pos', 'dashboard', 'activities'],
      ),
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
        ['stock-opnames', 'items', 'dashboard', 'activities'],
      ),
    update: (id: string, payload: { tanggal?: string; stok_fisik?: number; catatan?: string }) =>
      mutate<{ record: StockOpnameRecord }>(
        `/api/stock-opnames/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['stock-opnames', 'items', 'dashboard', 'activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-opnames/${id}`,
        { method: 'DELETE' },
        ['stock-opnames', 'items', 'dashboard', 'activities'],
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
          ...Object.values(res.settings.item_name_photos || {}),
        ])
      }),
    update: (payload: {
      store_name: string
      store_logo?: string
      store_tagline?: string
      store_address: string
      store_phone: string
      low_stock_threshold: number
      latitude: number | null
      longitude: number | null
      size_options?: string[]
      size_categories?: SizeCategoryGroup[]
      unit_options?: string[]
      item_name_options?: string[]
      item_name_photos?: Record<string, string>
    }) =>
      mutate<{ settings: AppSettings }>(
        '/api/settings',
        { method: 'PUT', body: JSON.stringify(payload) },
        ['settings', 'dashboard', 'activities'],
      ),
  },

  media: {
    upload: async (file: File) => {
      const optimized = await compressImageForUpload(file)
      const fd = new FormData()
      fd.append('file', optimized)
      const { data } = await rawFetch<{ url: string; key: string; storage: string }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      })
      registerInstantMediaPreview(data.url, optimized)
      return data
    },
  },
}
