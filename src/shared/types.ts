export type PaymentStatus = 'Belum bayar' | 'Sebagian' | 'Lunas'

export interface UserProfile {
  id: string
  email: string
  name: string
  role: string
  created_at: string
}

export interface AppSettings {
  id: number
  store_name: string
  store_address: string
  store_phone: string
  low_stock_threshold: number
  latitude: number | null
  longitude: number | null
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

export interface StockInRecord {
  id: string
  tanggal: string
  item_id: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  jumlah: number
  catatan: string
  created_by?: string | null
  created_at: string
}

export interface StockOutRecord {
  id: string
  tanggal: string
  item_id: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  jumlah: number
  source: 'manual' | 'po'
  po_id?: string | null
  po_number?: string | null
  invoice_number?: string | null
  customer_name?: string | null
  catatan: string
  created_by?: string | null
  created_at: string
}

export interface StockOpnameRecord {
  id: string
  tanggal: string
  item_id: string
  kode_barang: string
  nama_barang: string
  ukuran: string
  satuan: string
  stok_sistem: number
  stok_fisik: number
  selisih: number
  catatan: string
  created_by?: string | null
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
  created_at: string
  invoice_count: number
  item_line_count: number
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
  low_stock_items: Item[]
  recent_pos: PurchaseOrderSummary[]
  recent_stock_in: StockInRecord[]
  recent_stock_out: StockOutRecord[]
  storage_mode: 'supabase' | 'local-demo'
}
