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

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {})
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  })

  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { error: text }
  }

  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Permintaan gagal (${res.status})`) || 'Terjadi kesalahan'
    throw new ApiError(msg, res.status)
  }

  return data as T
}

export const api = {
  auth: {
    me: () => request<{ user: UserProfile | null; storage_mode: 'supabase' | 'local-demo' }>('/api/auth/me'),
    login: (payload: { email: string; password: string }) =>
      request<{ user: UserProfile; storage_mode: 'supabase' | 'local-demo' }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  },

  users: {
    list: () => request<{ users: UserProfile[] }>('/api/users'),
    create: (payload: { name: string; email: string; password: string; role: UserRole }) =>
      request<{ user: UserProfile }>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
    update: (
      id: string,
      payload: { name?: string; email?: string; password?: string; role?: UserRole; is_active?: boolean },
    ) => request<{ user: UserProfile }>(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),
  },

  dashboard: {
    get: () => request<DashboardSummary>('/api/dashboard'),
  },

  items: {
    list: () => request<{ items: Item[] }>('/api/items'),
    create: (payload: {
      kode: string
      nama: string
      ukuran: string
      satuan: string
      harga: number
      foto?: string
      stok_awal: number
    }) => request<{ item: Item }>('/api/items', { method: 'POST', body: JSON.stringify(payload) }),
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
    ) => request<{ item: Item }>(`/api/items/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    quickUpdate: (id: string, payload: { harga: number; foto: string }) =>
      request<{ item: Item }>(`/api/items/${id}/quick`, { method: 'PATCH', body: JSON.stringify(payload) }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/items/${id}`, { method: 'DELETE' }),
  },

  recipes: {
    list: (type?: RecipeType) =>
      request<{ recipes: RecipeRecord[] }>(type ? `/api/recipes?type=${encodeURIComponent(type)}` : '/api/recipes'),
    create: (payload: {
      recipe_type: RecipeType
      recipe_code?: string
      order_date: string
      notes?: string
      items: Array<{ item_id: string; qty: number }>
    }) => request<{ recipe: RecipeRecord }>('/api/recipes', { method: 'POST', body: JSON.stringify(payload) }),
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
    ) => request<{ recipe: RecipeRecord }>(`/api/recipes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    cancel: (id: string, reason?: string) =>
      request<{ recipe: RecipeRecord }>(`/api/recipes/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason || '' }),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/recipes/${id}`, { method: 'DELETE' }),
  },

  stockIn: {
    list: () => request<{ records: StockInRecord[] }>('/api/stock-in'),
    createBatch: (payload: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      catatan?: string
      foto?: string
      items?: Array<{ item_id: string; jumlah: number }>
    }) =>
      request<{ records: StockInRecord[]; batch_code: string }>('/api/stock-in', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      request<{ record: StockInRecord }>(`/api/stock-in/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/stock-in/${id}`, { method: 'DELETE' }),
  },

  stockOut: {
    list: () => request<{ records: StockOutRecord[] }>('/api/stock-out'),
    createBatch: (payload: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      catatan?: string
      items?: Array<{ item_id: string; jumlah: number }>
    }) =>
      request<{ records: StockOutRecord[]; batch_code: string }>('/api/stock-out', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: { tanggal?: string; jumlah?: number; catatan?: string }) =>
      request<{ record: StockOutRecord }>(`/api/stock-out/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/stock-out/${id}`, { method: 'DELETE' }),
  },

  pos: {
    list: () => request<{ pos: PurchaseOrderSummary[] }>('/api/pos'),
    get: (id: string) => request<{ po: PurchaseOrderDetail }>(`/api/pos/${id}`),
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
    }) => request<{ po: PurchaseOrderDetail }>('/api/pos', { method: 'POST', body: JSON.stringify(payload) }),
    update: (
      poId: string,
      payload: {
        customer_name?: string
        order_date?: string
        notes?: string
        items?: Array<{ id: string; qty: number; unit_price: number }>
      },
    ) => request<{ po: PurchaseOrderDetail }>(`/api/pos/${poId}`, { method: 'PUT', body: JSON.stringify(payload) }),
    delete: (poId: string) => request<{ ok: boolean }>(`/api/pos/${poId}`, { method: 'DELETE' }),
    addItems: (
      poId: string,
      payload: {
        order_date: string
        invoice_id: string | 'new'
        items: Array<{ item_id: string; qty: number; unit_price?: number }>
      },
    ) => request<{ po: PurchaseOrderDetail }>(`/api/pos/${poId}/items`, { method: 'POST', body: JSON.stringify(payload) }),
    recordPayment: (
      poId: string,
      payload: {
        invoice_id: string
        payment_date: string
        amount: number
        notes?: string
      },
    ) =>
      request<{ po: PurchaseOrderDetail; payment: POPaymentRecord }>(`/api/pos/${poId}/payments`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  stockOpnames: {
    list: () => request<{ records: StockOpnameRecord[] }>('/api/stock-opnames'),
    createBatch: (payload: {
      tanggal: string
      items: Array<{ item_id: string; stok_fisik: number; catatan?: string }>
    }) =>
      request<{ records: StockOpnameRecord[]; batch_code: string }>('/api/stock-opnames', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: { tanggal?: string; stok_fisik?: number; catatan?: string }) =>
      request<{ record: StockOpnameRecord }>(`/api/stock-opnames/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) => request<{ ok: boolean }>(`/api/stock-opnames/${id}`, { method: 'DELETE' }),
  },

  activities: {
    list: (limit = 200) => request<{ logs: ActivityLogRecord[] }>(`/api/activities?limit=${limit}`),
  },

  branding: {
    get: () =>
      request<{ store_name: string; store_logo: string; store_tagline: string }>('/api/public/branding'),
  },

  settings: {
    get: () => request<{ settings: AppSettings }>('/api/settings'),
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
    }) => request<{ settings: AppSettings }>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  },

  media: {
    upload: (file: File) => {
      const fd = new FormData()
      fd.append('file', file)
      return request<{ url: string; key: string; storage: string }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      })
    },
  },
}
