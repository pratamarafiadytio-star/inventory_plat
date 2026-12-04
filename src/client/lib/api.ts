import { ref } from 'vue'
import type {
  ActivityLogRecord,
  AppSettings,
  DashboardSummary,
  Item,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  RecipeRecord,
  RecipeType,
  SizeCategoryGroup,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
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

interface CacheEntry<T = unknown> {
  data: T
  freshUntil: number
}

const DEFAULT_CACHE_TTL_MS = 45_000
const TAB_SESSION_KEY = 'stokruang_tab_token'
const responseCache = new Map<string, CacheEntry>()
const inflightGet = new Map<string, Promise<unknown>>()
let cacheEpoch = 0

export const apiMutationVersion = ref(0)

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

const liveChannel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('stokruang_live_sync')
    : null

if (liveChannel) {
  liveChannel.onmessage = () => {
    cacheEpoch += 1
    responseCache.clear()
    inflightGet.clear()
    apiMutationVersion.value += 1
  }
}

export function invalidateApiCache(prefixes?: string[]) {
  cacheEpoch += 1
  if (!prefixes || prefixes.length === 0) {
    responseCache.clear()
    inflightGet.clear()
  } else {
    for (const key of responseCache.keys()) {
      if (prefixes.some((p) => key.startsWith(p))) {
        responseCache.delete(key)
      }
    }
    for (const key of inflightGet.keys()) {
      if (prefixes.some((p) => key.startsWith(p))) {
        inflightGet.delete(key)
      }
    }
  }
  apiMutationVersion.value += 1
  try {
    liveChannel?.postMessage({ ts: Date.now() })
  } catch {}
}

export function hasCachedResponse(url: string): boolean {
  return responseCache.has(url)
}

async function rawFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {})
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const tabToken = getTabSessionToken()
  if (tabToken && !headers.has('X-Session-Tab')) {
    headers.set('X-Session-Tab', tabToken)
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
    cache: 'no-store',
  })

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
      cacheEpoch += 1
      responseCache.clear()
      inflightGet.clear()
      sessionExpiredHandler?.()
    }
    const msg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Permintaan gagal (${res.status})`) || 'Terjadi kesalahan'
    throw new ApiError(msg, res.status)
  }

  return data as T
}

function fetchAndStore<T>(url: string, ttlMs: number, onData?: (data: T) => void): Promise<T> {
  const existing = inflightGet.get(url) as Promise<T> | undefined
  if (existing) return existing

  const requestEpoch = cacheEpoch
  const promise = rawFetch<T>(url)
    .then((data) => {
      if (requestEpoch === cacheEpoch) {
        responseCache.set(url, {
          data,
          freshUntil: Date.now() + ttlMs,
        })
      }
      if (onData) onData(data)
      return data
    })
    .finally(() => {
      if (inflightGet.get(url) === promise) {
        inflightGet.delete(url)
      }
    })

  inflightGet.set(url, promise)
  return promise
}

function cachedGet<T>(url: string, ttlMs = DEFAULT_CACHE_TTL_MS, onData?: (data: T) => void): Promise<T> {
  const hit = responseCache.get(url) as CacheEntry<T> | undefined
  if (hit) {
    if (Date.now() > hit.freshUntil) {
      void fetchAndStore<T>(url, ttlMs, onData).catch(() => {})
    }
    return Promise.resolve(hit.data)
  }
  return fetchAndStore<T>(url, ttlMs, onData)
}

async function mutate<T>(url: string, options: RequestInit, invalidatePrefixes?: string[]): Promise<T> {
  const res = await rawFetch<T>(url, options)
  invalidateApiCache(invalidatePrefixes)
  return res
}

export const api = {
  auth: {
    me: () => rawFetch<{ user: UserProfile | null; storage_mode: 'supabase' | 'local-demo' }>('/api/auth/me'),
    login: async (payload: { email: string; password: string }) => {
      cacheEpoch += 1
      responseCache.clear()
      inflightGet.clear()
      const res = await rawFetch<{
        user: UserProfile
        storage_mode: 'supabase' | 'local-demo'
        tab_token: string
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (res.tab_token) {
        setTabSessionToken(res.tab_token)
      }
      return res
    },
    logout: async () => {
      cacheEpoch += 1
      responseCache.clear()
      inflightGet.clear()
      clearTabSessionToken()
      return rawFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
    },
  },

  users: {
    list: () => cachedGet<{ users: UserProfile[] }>('/api/users'),
    create: (payload: { name: string; email: string; password: string; role: UserRole }) =>
      mutate<{ user: UserProfile }>(
        '/api/users',
        { method: 'POST', body: JSON.stringify(payload) },
        ['/api/users', '/api/activities'],
      ),
    update: (
      id: string,
      payload: { name?: string; email?: string; password?: string; role?: UserRole; is_active?: boolean },
    ) =>
      mutate<{ user: UserProfile }>(
        `/api/users/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
        ['/api/users', '/api/activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }, ['/api/users', '/api/activities']),
  },

  dashboard: {
    get: () => cachedGet<DashboardSummary>('/api/dashboard'),
  },

  items: {
    list: () =>
      cachedGet<{ items: Item[] }>('/api/items', DEFAULT_CACHE_TTL_MS, (res) => {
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
        ['/api/items', '/api/dashboard', '/api/activities'],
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
        ['/api/items', '/api/dashboard', '/api/activities'],
      ),
    quickUpdate: (id: string, payload: { harga: number; foto: string }) =>
      mutate<{ item: Item }>(
        `/api/items/${id}/quick`,
        { method: 'PATCH', body: JSON.stringify(payload) },
        ['/api/items', '/api/dashboard', '/api/activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(`/api/items/${id}`, { method: 'DELETE' }, ['/api/items', '/api/dashboard', '/api/activities']),
  },

  recipes: {
    list: (type?: RecipeType) =>
      cachedGet<{ recipes: RecipeRecord[] }>(type ? `/api/recipes?type=${encodeURIComponent(type)}` : '/api/recipes'),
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
        ['/api/recipes', '/api/dashboard', '/api/activities'],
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
        ['/api/recipes', '/api/dashboard', '/api/activities'],
      ),
    cancel: (id: string, reason?: string) =>
      mutate<{ recipe: RecipeRecord }>(
        `/api/recipes/${id}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: reason || '' }),
        },
        ['/api/recipes', '/api/dashboard', '/api/activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/recipes/${id}`,
        { method: 'DELETE' },
        ['/api/recipes', '/api/dashboard', '/api/activities'],
      ),
  },

  stockIn: {
    list: () => cachedGet<{ records: StockInRecord[] }>('/api/stock-in'),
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
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        ['/api/stock-in', '/api/items', '/api/recipes', '/api/dashboard', '/api/activities'],
      ),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      mutate<{ record: StockInRecord }>(
        `/api/stock-in/${id}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
        ['/api/stock-in', '/api/items', '/api/dashboard', '/api/activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-in/${id}`,
        { method: 'DELETE' },
        ['/api/stock-in', '/api/items', '/api/dashboard', '/api/activities'],
      ),
  },

  stockOut: {
    list: () => cachedGet<{ records: StockOutRecord[] }>('/api/stock-out'),
    createBatch: (payload: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      catatan?: string
      items?: Array<{ item_id: string; jumlah: number }>
    }) =>
      mutate<{ records: StockOutRecord[]; batch_code: string }>(
        '/api/stock-out',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        ['/api/stock-out', '/api/items', '/api/recipes', '/api/dashboard', '/api/activities'],
      ),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      mutate<{ record: StockOutRecord }>(
        `/api/stock-out/${id}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
        ['/api/stock-out', '/api/items', '/api/dashboard', '/api/activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-out/${id}`,
        { method: 'DELETE' },
        ['/api/stock-out', '/api/items', '/api/dashboard', '/api/activities'],
      ),
  },

  pos: {
    list: () => cachedGet<{ pos: PurchaseOrderSummary[] }>('/api/pos'),
    get: (id: string) => cachedGet<{ po: PurchaseOrderDetail }>(`/api/pos/${id}`),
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
        ['/api/pos', '/api/items', '/api/stock-out', '/api/dashboard', '/api/activities'],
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
        ['/api/pos', '/api/items', '/api/stock-out', '/api/dashboard', '/api/activities'],
      ),
    delete: (poId: string) =>
      mutate<{ ok: boolean }>(
        `/api/pos/${poId}`,
        { method: 'DELETE' },
        ['/api/pos', '/api/items', '/api/stock-out', '/api/dashboard', '/api/activities'],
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
        ['/api/pos', '/api/items', '/api/stock-out', '/api/dashboard', '/api/activities'],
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
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        ['/api/pos', '/api/dashboard', '/api/activities'],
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
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
        ['/api/pos', '/api/dashboard', '/api/activities'],
      ),
  },

  stockOpnames: {
    list: () => cachedGet<{ records: StockOpnameRecord[] }>('/api/stock-opnames'),
    createBatch: (payload: {
      tanggal: string
      items: Array<{ item_id: string; stok_fisik: number; catatan?: string }>
    }) =>
      mutate<{ records: StockOpnameRecord[]; batch_code: string }>(
        '/api/stock-opnames',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        ['/api/stock-opnames', '/api/items', '/api/dashboard', '/api/activities'],
      ),
    update: (id: string, payload: { tanggal?: string; stok_fisik?: number; catatan?: string }) =>
      mutate<{ record: StockOpnameRecord }>(
        `/api/stock-opnames/${id}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
        ['/api/stock-opnames', '/api/items', '/api/dashboard', '/api/activities'],
      ),
    delete: (id: string) =>
      mutate<{ ok: boolean }>(
        `/api/stock-opnames/${id}`,
        { method: 'DELETE' },
        ['/api/stock-opnames', '/api/items', '/api/dashboard', '/api/activities'],
      ),
  },

  activities: {
    list: (limit = 200) => cachedGet<{ logs: ActivityLogRecord[] }>(`/api/activities?limit=${limit}`),
  },

  branding: {
    get: () =>
      cachedGet<{ store_name: string; store_logo: string; store_tagline: string }>(
        '/api/public/branding',
        120_000,
        (res) => {
          preloadMediaUrls([res.store_logo])
        },
      ),
  },

  settings: {
    get: () =>
      cachedGet<{ settings: AppSettings }>('/api/settings', DEFAULT_CACHE_TTL_MS, (res) => {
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
        ['/api/settings', '/api/public/branding', '/api/dashboard', '/api/activities'],
      ),
  },

  media: {
    upload: async (file: File) => {
      const optimized = await compressImageForUpload(file)
      const fd = new FormData()
      fd.append('file', optimized)
      const res = await rawFetch<{ url: string; key: string; storage: string }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      })
      registerInstantMediaPreview(res.url, optimized)
      return res
    },
  },
}
