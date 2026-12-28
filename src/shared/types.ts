export type PaymentStatus = 'Belum bayar' | 'Sebagian' | 'Lunas'
export type UserRole = 'master' | 'administrator'
export type StockInSource = 'manual' | 'recipe'
export type StockOutSource = 'manual' | 'po' | 'recipe'
export type StockOutTransactionType = 'sale' | 'internal' | 'non_sale'
export type RecipeType = 'in' | 'out'
export type RecipeStatus = 'pending' | 'processed' | 'cancelled'
export type OpnameDiffStatus = 'surplus' | 'kurang' | 'sesuai'
export type POOperationalStatus =
  | 'pending'
  | 'partial'
  | 'waiting_procurement'
  | 'ready'
  | 'shipped'
  | 'cancelled'
export type DeliveryNoteStatus = 'issued' | 'delivered' | 'cancelled'
export type SalesInvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'cancelled'
export type CustomerPaymentStatus = 'posted' | 'cancelled'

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

export type AppLocale = 'id' | 'en'

export interface AppSettings {
  id: number
  store_name: string
  store_logo?: string
  store_tagline?: string
  language?: AppLocale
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
  recipe_out_next_seq?: number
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

export interface CustomerRecord {
  id: string
  name: string
  address: string
  phone: string
  email: string
  nib: string
  npwp: string
  notes: string
  is_active: boolean
  created_by?: string | null
  created_at: string
  updated_at: string
}

export interface Item {
  id: string
  kode: string
  code_jr_care?: string
  nama: string
  spesifikasi?: string
  ukuran: string
  satuan: string
  harga: number
  foto: string
  stok_awal: number
  stok: number
  reserved_stock?: number
  available_stock?: number
  is_active?: boolean
  created_at: string
  updated_at: string
}

export interface StockMovementRecord {
  id: string
  item_id: string
  kode_barang: string
  code_jr_care: string
  nama_barang: string
  ukuran: string
  movement_type:
    | 'stock_in'
    | 'stock_out'
    | 'return_in'
    | 'po_reserve'
    | 'po_release'
    | 'po_dispatch'
    | 'dn_dispatch'
    | 'opname_adjust'
    | 'reversal'
  qty_change: number
  reserved_change: number
  on_hand_after: number
  reserved_after: number
  available_after: number
  reference_type: string
  reference_id?: string | null
  reference_number: string
  notes: string
  actor_id?: string | null
  actor_name: string
  created_at: string
}

export interface RecipeItemRecord {
  id: string
  recipe_id: string
  item_id: string | null
  kode_barang: string
  code_jr_care?: string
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
  code_jr_care?: string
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
  code_jr_care?: string
  nama_barang: string
  ukuran: string
  satuan: string
  jumlah: number
  source: StockOutSource
  transaction_type?: StockOutTransactionType
  po_id?: string | null
  po_number?: string | null
  invoice_number?: string | null
  customer_id?: string | null
  customer_name?: string | null
  patient_name?: string | null
  is_jr_care?: boolean
  delivery_date?: string | null
  unit_price?: number
  subtotal?: number
  stock_deducted?: boolean
  stock_deducted_at?: string | null
  delivery_note_id?: string | null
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
  code_jr_care?: string
  nama_barang: string
  ukuran: string
  satuan: string
  qty: number
  reserved_qty?: number
  dispatched_qty?: number
  shortage_qty?: number
  available_at_check?: number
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
  customer_id?: string | null
  customer_name: string
  patient_name?: string
  is_jr_care?: boolean
  order_date: string
  delivery_date?: string | null
  notes: string
  delivery_address: string
  delivery_lat: number | null
  delivery_lng: number | null
  subtotal_amount?: number
  pph_percent?: number
  pph_amount?: number
  grand_total?: number
  po_status?: POOperationalStatus
  stock_deducted?: boolean
  stock_deducted_at?: string | null
  stock_deducted_by_name?: string
  created_by_name?: string
  created_by_role?: string
  created_at: string
  invoice_count: number
  item_line_count: number
  item_ids?: string[]
  total_amount: number
  paid_amount: number
  remaining_amount: number
  total_shortage_qty?: number
  total_reserved_qty?: number
  total_dispatched_qty?: number
  total_ordered_qty?: number
  status: PaymentStatus
}

export interface PurchaseOrderDetail extends PurchaseOrderSummary {
  invoices: POInvoiceSummary[]
  items: POItemRecord[]
  payments: POPaymentRecord[]
  delivery_notes?: DeliveryNoteRecord[]
}

export interface DeliveryNoteItemRecord {
  id: string
  delivery_note_id: string
  po_item_id?: string | null
  stock_out_id?: string | null
  item_id: string | null
  kode_barang: string
  code_jr_care: string
  nama_barang: string
  ukuran: string
  satuan: string
  qty: number
  billed_qty?: number
  remaining_billable_qty?: number
  returned_qty?: number
  remaining_returnable_qty?: number
  unit_price: number
  subtotal: number
  created_at: string
}

export interface DeliveryNoteRecord {
  id: string
  dn_number: string
  source_type: 'po' | 'stock_out'
  po_id?: string | null
  po_number: string
  po_date?: string | null
  stock_out_batch_code: string
  customer_id?: string | null
  customer_name: string
  customer_address: string
  patient_name: string
  is_jr_care?: boolean
  delivery_date: string
  subtotal: number
  ppn_percent: number
  ppn_amount: number
  grand_total: number
  received_by: string
  prepared_by: string
  approved_by: string
  notes: string
  is_billable: boolean
  stock_deducted: boolean
  status: DeliveryNoteStatus
  invoiced_amount?: number
  has_invoice?: boolean
  fully_invoiced?: boolean
  created_by?: string | null
  created_by_name: string
  created_by_role: string
  created_at: string
  items: DeliveryNoteItemRecord[]
}

export interface SalesInvoiceItemRecord {
  id: string
  sales_invoice_id: string
  delivery_note_item_id?: string | null
  item_id: string | null
  kode_barang: string
  code_jr_care: string
  nama_barang: string
  ukuran: string
  satuan: string
  qty: number
  unit_price: number
  subtotal: number
  created_at: string
}

export interface SalesInvoiceRecord {
  id: string
  invoice_number: string
  delivery_note_id: string
  dn_number: string
  po_id?: string | null
  po_number: string
  customer_id?: string | null
  customer_name: string
  customer_address: string
  patient_name: string
  is_jr_care?: boolean
  invoice_date: string
  subtotal: number
  ppn_percent: number
  ppn_amount: number
  pph_percent: number
  pph_amount: number
  grand_total: number
  paid_amount: number
  remaining_amount: number
  notes: string
  status: SalesInvoiceStatus
  created_by?: string | null
  created_by_name: string
  created_by_role: string
  created_at: string
  items: SalesInvoiceItemRecord[]
}

export interface CustomerPaymentAllocationRecord {
  id: string
  payment_id: string
  sales_invoice_id?: string | null
  delivery_note_id?: string | null
  document_number: string
  allocated_amount: number
  created_at: string
}

export interface CustomerPaymentRecord {
  id: string
  payment_number: string
  customer_id?: string | null
  customer_name: string
  payment_date: string
  amount: number
  allocated_amount: number
  credit_balance: number
  payment_method: string
  proof_url: string
  proof_name: string
  notes: string
  status: CustomerPaymentStatus
  created_by?: string | null
  created_by_name: string
  created_by_role: string
  created_at: string
  allocations: CustomerPaymentAllocationRecord[]
}

export interface CustomerReceivableDocument {
  id: string
  doc_type: 'sales_invoice' | 'delivery_note'
  document_number: string
  dn_number: string
  po_number: string
  date: string
  patient_name: string
  grand_total: number
  paid_amount: number
  remaining_amount: number
  status: 'unpaid' | 'partial' | 'paid'
}

export interface CustomerLedgerSummary {
  customer_id: string | null
  customer_name: string
  total_billed: number
  total_paid: number
  remaining_receivable: number
  credit_balance: number
  document_count: number
  unpaid_count: number
  status: 'Lunas' | 'Sebagian' | 'Belum Lunas' | 'Saldo Lebih'
  documents: CustomerReceivableDocument[]
}

export type GoodsReturnStatus = 'posted' | 'cancelled'

export interface GoodsReturnItemRecord {
  id: string
  return_id: string
  delivery_note_item_id?: string | null
  item_id: string | null
  kode_barang: string
  code_jr_care: string
  nama_barang: string
  ukuran: string
  satuan: string
  qty: number
  reason: string
  unit_price: number
  subtotal: number
  created_at: string
}

export interface GoodsReturnRecord {
  id: string
  return_number: string
  delivery_note_id: string
  dn_number: string
  invoice_id?: string | null
  invoice_number: string
  po_number: string
  customer_id?: string | null
  customer_name: string
  customer_address: string
  customer_phone: string
  patient_name: string
  is_jr_care?: boolean
  return_date: string
  terms: string
  notes: string
  total_qty: number
  status: GoodsReturnStatus
  created_by?: string | null
  created_by_name: string
  created_by_role: string
  created_at: string
  items: GoodsReturnItemRecord[]
}

export interface UrgentItemRecord {
  po_id: string
  po_number: string
  po_item_id: string
  item_id: string
  kode_barang: string
  code_jr_care: string
  nama_barang: string
  ukuran: string
  satuan: string
  customer_id?: string | null
  customer_name: string
  delivery_date?: string | null
  qty_ordered: number
  qty_dispatched: number
  qty_reserved: number
  on_hand_stock: number
  available_stock: number
  shortage_qty: number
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

export interface LinkedDeleteItem {
  type: 'delivery_note' | 'sales_invoice' | 'goods_return' | 'customer_payment'
  type_label: string
  id: string
  number: string
  detail: string
}

export type SyncModule =
  | 'dashboard'
  | 'items'
  | 'customers'
  | 'stock-in'
  | 'stock-out'
  | 'pos'
  | 'delivery-notes'
  | 'sales-invoices'
  | 'customer-payments'
  | 'returns'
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
  total_reserved_stock: number
  total_available_stock: number
  out_of_stock_count: number
  low_stock_count: number
  low_stock_threshold: number
  total_po_count: number
  po_pending_count: number
  po_partial_count: number
  po_waiting_procurement_count: number
  po_ready_count: number
  po_shipped_count: number
  po_unpaid_count: number
  po_paid_count: number
  total_sales_amount: number
  total_billed_amount: number
  total_po_amount: number
  total_po_paid: number
  total_po_remaining: number
  total_customer_paid: number
  total_customer_receivable: number
  pending_recipe_in_count: number
  pending_recipe_out_count: number
  edited_recipes_count?: number
  urgent_items: UrgentItemRecord[]
  low_stock_items: Item[]
  recent_pos: PurchaseOrderSummary[]
  recent_stock_in: StockInRecord[]
  recent_stock_out: StockOutRecord[]
  recent_customer_payments: CustomerPaymentRecord[]
  flow_stock_in?: StockFlowPoint[]
  flow_stock_out?: StockFlowPoint[]
  recent_activities: ActivityLogRecord[]
  storage_mode: 'supabase' | 'local-demo'
}
