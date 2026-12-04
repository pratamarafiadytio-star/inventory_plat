export type PaymentStatus = 'Belum bayar' | 'Sebagian' | 'Lunas'
export type UserRole = 'master' | 'administrator'
export type StockInSource = 'manual' | 'recipe'
export type StockOutSource = 'manual' | 'po' | 'recipe'
export type RecipeType = 'in' | 'out'
export type RecipeStatus = 'pending' | 'processed' | 'cancelled'
export type OpnameDiffStatus = 'surplus' | 'kurang' | 'sesuai'

export interface UserProfile {
  id: string
  email: string
  name: string
  role: UserRole
  is_active?: boolean
  created_at: string
}

export interface SizeCategoryGroup {
  name: string
  sizes: string[]
}

export interface PublicBranding {
  store_name: string
  store_logo: string
  store_tagline: string
}

export interface AppSettings {
  id: number
  store_name: string
  store_logo?: string
  store_tagline?: string
  store_address: string
  store_phone: string
  low_stock_threshold: number
  latitude: number | null
  longitude: number | null
  size_options: string[]
  size_categories: SizeCategoryGroup[]
  unit_options: string[]
  item_name_options: string[]
  item_name_photos: Record<string, string>
  updated_at: string
}

export interface Item {
  id: string
  kode: string
  nama: string
  ukuran: string
  satuan: string
  harga: number
  foto: string
  stok_awal: number
  stok: number
  created_at: string
  updated_at: string
}

export interface RecipeItemRecord {
  id: string
  recipe_id: string
  item_id: string | null
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  qty: number
  created_at: string
}

export interface RecipeEditEntry {
  id: string
  edited_at: string
  edited_by_name: string
  edited_by_role: string
  reason: string
  changes: string[]
  description: string
}

export interface RecipeRecord {
  id: string
  recipe_code: string
  recipe_type: RecipeType
  order_date: string
  status: RecipeStatus
  notes: string
  created_by?: string | null
  created_by_name: string
  created_by_role: string
  processed_by?: string | null
  processed_by_name?: string | null
  processed_at?: string | null
  created_at: string
  items: RecipeItemRecord[]
  is_edited?: boolean
  edit_count?: number
  edited_by_name?: string | null
  edited_by_role?: string | null
  edited_at?: string | null
  edit_history?: RecipeEditEntry[]
}

export interface StockInRecord {
  id: string
  batch_code: string
  tanggal: string
  item_id: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  jumlah: number
  source: StockInSource
  recipe_id?: string | null
  recipe_code?: string | null
  foto?: string
  catatan: string
  created_by?: string | null
  created_by_name?: string
  created_by_role?: string
  created_at: string
}

export interface StockOutRecord {
  id: string
  batch_code: string
  tanggal: string
  item_id: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  jumlah: number
  source: StockOutSource
  po_id?: string | null
  po_number?: string | null
  invoice_number?: string | null
  customer_name?: string | null
  recipe_id?: string | null
  recipe_code?: string | null
  catatan: string
  created_by?: string | null
  created_by_name?: string
  created_by_role?: string
  created_at: string
}

export interface StockOpnameRecord {
  id: string
  batch_code: string
  tanggal: string
  item_id: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  stok_sistem: number
  stok_fisik: number
  selisih: number
  status_selisih: OpnameDiffStatus
  catatan: string
  created_by?: string | null
  created_by_name?: string
  created_by_role?: string
  created_at: string
}

export interface POItemRecord {
  id: string
  po_id: string
  invoice_id: string
  invoice_number: string
  item_id: string
  order_date: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  qty: number
  unit_price: number
  subtotal: number
  created_at: string
}

export interface POPaymentRecord {
  id: string
  receipt_number: string
  po_id: string
  invoice_id: string
  invoice_number: string
  payment_date: string
  amount: number
  remaining_after: number
  notes: string
  created_by?: string | null
  created_by_name?: string
  created_by_role?: string
  created_at: string
}

export interface POInvoiceSummary {
  id: string
  po_id: string
  invoice_number: string
  sequence_no: number
  created_at: string
  total_amount: number
  paid_amount: number
  remaining_amount: number
  status: PaymentStatus
  items: POItemRecord[]
  payments: POPaymentRecord[]
}

export interface PurchaseOrderSummary {
  id: string
  po_number: string
  customer_name: string
  order_date: string
  notes: string
  delivery_address: string
  delivery_lat: number | null
  delivery_lng: number | null
  created_by_name?: string
  created_by_role?: string
  created_at: string
  invoice_count: number
  item_line_count: number
  item_ids?: string[]
  total_amount: number
  paid_amount: number
  remaining_amount: number
  status: PaymentStatus
}

export interface PurchaseOrderDetail extends PurchaseOrderSummary {
  invoices: POInvoiceSummary[]
  items: POItemRecord[]
  payments: POPaymentRecord[]
}

export interface ActivityLogRecord {
  id: string
  action: string
  module: string
  entity_id?: string | null
  entity_label: string
  description: string
  actor_id?: string | null
  actor_name: string
  actor_email: string
  actor_role: string
  created_at: string
}

export type SyncModule =
  | 'dashboard'
  | 'items'
  | 'stock-in'
  | 'stock-out'
  | 'pos'
  | 'recipes'
  | 'stock-opnames'
  | 'activities'
  | 'settings'
  | 'users'

export type SyncVersionsMap = Partial<Record<SyncModule, number>>

export interface RealtimeConfig {
  url: string
  anon_key: string
}

export interface StockFlowPoint {
  tanggal: string
  jumlah: number
}

export interface DashboardSummary {
  total_item_types: number
  total_stock: number
  low_stock_count: number
  low_stock_threshold: number
  total_po_count: number
  po_unpaid_count: number
  po_partial_count: number
  po_paid_count: number
  total_po_amount: number
  total_po_paid: number
  total_po_remaining: number
  pending_recipe_in_count: number
  pending_recipe_out_count: number
  edited_recipes_count?: number
  low_stock_items: Item[]
  recent_pos: PurchaseOrderSummary[]
  recent_stock_in: StockInRecord[]
  recent_stock_out: StockOutRecord[]
  flow_stock_in?: StockFlowPoint[]
  flow_stock_out?: StockFlowPoint[]
  recent_activities: ActivityLogRecord[]
  storage_mode: 'supabase' | 'local-demo'
}
