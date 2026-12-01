import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import bcrypt from 'bcryptjs'
import type {
  AppSettings,
  DashboardSummary,
  Item,
  PaymentStatus,
  POInvoiceSummary,
  POItemRecord,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
  UserProfile,
} from '@shared/types'
import { isSupabaseConfigured, type Bindings } from './env'

export class AppError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export interface UserRow extends UserProfile {
  password_hash: string
}

export interface CreateItemInput {
  kode: string
  nama: string
  ukuran: string
  satuan: string
  harga: number
  foto?: string
  stok_awal: number
}

export interface UpdateItemInput {
  kode?: string
  nama?: string
  ukuran?: string
  satuan?: string
  harga?: number
  foto?: string
}

export interface CreateStockInInput {
  tanggal: string
  item_id: string
  jumlah: number
  catatan?: string
}

export interface CreateStockOutInput {
  tanggal: string
  item_id: string
  jumlah: number
  catatan?: string
}

export interface CreatePOInput {
  customer_name: string
  order_date: string
  notes?: string
  delivery_address?: string
  delivery_lat?: number | null
  delivery_lng?: number | null
  items: Array<{ item_id: string; qty: number }>
  initial_payment_amount?: number
  initial_payment_date?: string
  initial_payment_notes?: string
}

export interface AddPOItemsInput {
  order_date: string
  invoice_id: string | 'new'
  items: Array<{ item_id: string; qty: number }>
}

export interface CreatePOPaymentInput {
  invoice_id: string
  payment_date: string
  amount: number
  notes?: string
}

export interface CreateStockOpnameInput {
  tanggal: string
  item_id: string
  stok_fisik: number
  catatan?: string
}

export interface UpdateSettingsInput {
  store_name: string
  store_address: string
  store_phone: string
  low_stock_threshold: number
  latitude: number | null
  longitude: number | null
}

export interface InventoryStore {
  readonly mode: 'supabase' | 'local-demo'
  findUserByEmail(email: string): Promise<UserRow | null>
  findUserById(id: string): Promise<UserProfile | null>
  createUser(input: { email: string; name: string; password_hash: string; role?: string }): Promise<UserProfile>
  ensureDefaultAdmin(): Promise<void>

  getSettings(): Promise<AppSettings>
  updateSettings(input: UpdateSettingsInput): Promise<AppSettings>

  listItems(): Promise<Item[]>
  createItem(input: CreateItemInput): Promise<Item>
  updateItem(id: string, input: UpdateItemInput): Promise<Item>
  deleteItem(id: string): Promise<void>

  listStockIn(): Promise<StockInRecord[]>
  createStockIn(input: CreateStockInInput, userId: string): Promise<StockInRecord>

  listStockOut(): Promise<StockOutRecord[]>
  createManualStockOut(input: CreateStockOutInput, userId: string): Promise<StockOutRecord>

  listPOs(): Promise<PurchaseOrderSummary[]>
  getPODetail(poId: string): Promise<PurchaseOrderDetail>
  createPO(input: CreatePOInput, userId: string): Promise<PurchaseOrderDetail>
  addPOItems(poId: string, input: AddPOItemsInput, userId: string): Promise<PurchaseOrderDetail>
  recordPOPayment(poId: string, input: CreatePOPaymentInput, userId: string): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }>

  listStockOpnames(): Promise<StockOpnameRecord[]>
  createStockOpname(input: CreateStockOpnameInput, userId: string): Promise<StockOpnameRecord>

  getDashboard(): Promise<DashboardSummary>
}

export function computePaymentStatus(total: number, paid: number): PaymentStatus {
  if (total <= 0) return 'Lunas'
  if (paid <= 0) return 'Belum bayar'
  if (paid >= total) return 'Lunas'
  return 'Sebagian'
}

export function formatPONumber(seq: number): string {
  return `PO-${String(seq).padStart(5, '0')}`
}

export function formatInvoiceNumber(poNumber: string, sequenceNo: number): string {
  if (sequenceNo <= 1) return `INV-${poNumber}`
  return `INV-${poNumber}-${String(sequenceNo).padStart(2, '0')}`
}

export function formatReceiptNumber(seq: number): string {
  return `KWT-${String(seq).padStart(5, '0')}`
}

function normalizeKey(kode: string, ukuran: string): string {
  return `${kode.trim().toLowerCase()}::${ukuran.trim().toLowerCase()}`
}

function toNum(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function sortPOItemsAsc(items: POItemRecord[]): POItemRecord[] {
  return [...items].sort((a, b) => {
    const d = a.order_date.localeCompare(b.order_date)
    if (d !== 0) return d
    return a.created_at.localeCompare(b.created_at)
  })
}

function sortPOPaymentsAsc(payments: POPaymentRecord[]): POPaymentRecord[] {
  return [...payments].sort((a, b) => {
    const d = a.payment_date.localeCompare(b.payment_date)
    if (d !== 0) return d
    return a.created_at.localeCompare(b.created_at)
  })
}

function aggregateRequestedQty(lines: Array<{ item_id: string; qty: number }>): Map<string, number> {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new AppError('Minimal pilih 1 barang untuk pesanan.', 400)
  }
  const map = new Map<string, number>()
  for (const line of lines) {
    if (!line.item_id) throw new AppError('Barang wajib dipilih pada setiap baris.', 400)
    const qty = Math.floor(Number(line.qty))
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new AppError('Jumlah barang harus lebih dari 0.', 400)
    }
    map.set(line.item_id, (map.get(line.item_id) ?? 0) + qty)
  }
  return map
}

/* ============================================================================
 * 1. SUPABASE POSTGRESQL STORE (Production & Local with .dev.vars)
 * ========================================================================== */

class SupabaseStore implements InventoryStore {
  readonly mode = 'supabase' as const
  private sb: SupabaseClient

  constructor(env: Bindings) {
    this.sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const { data, error } = await this.sb
      .from('users')
      .select('id, email, name, role, password_hash, created_at')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle()
    if (error) throw new AppError(`Gagal membaca akun: ${error.message}`, 500)
    return data as UserRow | null
  }

  async findUserById(id: string): Promise<UserProfile | null> {
    const { data, error } = await this.sb
      .from('users')
      .select('id, email, name, role, created_at')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new AppError(`Gagal membaca profil pengguna: ${error.message}`, 500)
    return data as UserProfile | null
  }

  async createUser(input: { email: string; name: string; password_hash: string; role?: string }): Promise<UserProfile> {
    const email = input.email.trim().toLowerCase()
    const { data, error } = await this.sb
      .from('users')
      .insert({
        email,
        name: input.name.trim(),
        password_hash: input.password_hash,
        role: input.role || 'petugas',
      })
      .select('id, email, name, role, created_at')
      .single()
    if (error) {
      if (error.code === '23505') throw new AppError('Email sudah terdaftar.', 409)
      throw new AppError(`Gagal mendaftarkan pengguna: ${error.message}`, 500)
    }
    return data as UserProfile
  }

  async ensureDefaultAdmin(): Promise<void> {
    const { count, error } = await this.sb.from('users').select('id', { count: 'exact', head: true })
    if (error || (count && count > 0)) return
    const password_hash = await bcrypt.hash('admin123', 10)
    await this.sb.from('users').insert({
      email: 'admin@stokruang.id',
      name: 'Admin Stokruang',
      password_hash,
      role: 'admin',
    })
  }

  async getSettings(): Promise<AppSettings> {
    const { data, error } = await this.sb.from('app_settings').select('*').eq('id', 1).maybeSingle()
    if (error) throw new AppError(`Gagal mengambil pengaturan: ${error.message}`, 500)
    if (data) return data as AppSettings
    const defaults = {
      id: 1,
      store_name: 'Stokruang',
      store_address: 'Jl. Gudang Utama No. 12, Bandung',
      store_phone: '0812-3456-7890',
      low_stock_threshold: 5,
      latitude: -6.917464,
      longitude: 107.619123,
    }
    const { data: inserted, error: insErr } = await this.sb
      .from('app_settings')
      .upsert(defaults)
      .select('*')
      .single()
    if (insErr) throw new AppError(`Gagal inisialisasi pengaturan: ${insErr.message}`, 500)
    return inserted as AppSettings
  }

  async updateSettings(input: UpdateSettingsInput): Promise<AppSettings> {
    const { data, error } = await this.sb
      .from('app_settings')
      .upsert({
        id: 1,
        store_name: input.store_name.trim() || 'Stokruang',
        store_address: input.store_address.trim(),
        store_phone: input.store_phone.trim(),
        low_stock_threshold: Math.max(0, Math.floor(Number(input.low_stock_threshold) || 0)),
        latitude: input.latitude,
        longitude: input.longitude,
        updated_at: new Date().toISOString(),
      })
      .select('*')
      .single()
    if (error) throw new AppError(`Gagal menyimpan pengaturan: ${error.message}`, 500)
    return data as AppSettings
  }

  async listItems(): Promise<Item[]> {
    const { data, error } = await this.sb
      .from('items')
      .select('*')
      .order('kode', { ascending: true })
      .order('ukuran', { ascending: true })
    if (error) throw new AppError(`Gagal memuat data barang: ${error.message}`, 500)
    return (data || []).map((r) => ({ ...r, harga: toNum(r.harga), stok: toNum(r.stok), stok_awal: toNum(r.stok_awal) }))
  }

  async createItem(input: CreateItemInput): Promise<Item> {
    const kode = input.kode.trim()
    const nama = input.nama.trim()
    const ukuran = input.ukuran.trim()
    const satuan = (input.satuan || 'pcs').trim()
    const harga = Number(input.harga)
    const stokAwal = Math.floor(Number(input.stok_awal) || 0)

    if (!kode || !nama || !ukuran || !satuan) {
      throw new AppError('Kode, nama, ukuran, dan satuan wajib diisi.', 400)
    }
    if (!Number.isFinite(harga) || harga < 0) throw new AppError('Harga tidak valid.', 400)
    if (!Number.isFinite(stokAwal) || stokAwal < 0) throw new AppError('Stok awal tidak valid.', 400)

    const existing = await this.listItems()
    if (existing.some((it) => normalizeKey(it.kode, it.ukuran) === normalizeKey(kode, ukuran))) {
      throw new AppError(`Kombinasi kode "${kode}" dan ukuran "${ukuran}" sudah terdaftar.`, 409)
    }

    const { data, error } = await this.sb
      .from('items')
      .insert({
        kode,
        nama,
        ukuran,
        satuan,
        harga,
        foto: (input.foto || '').trim(),
        stok_awal: stokAwal,
        stok: stokAwal,
      })
      .select('*')
      .single()
    if (error) {
      if (error.code === '23505') {
        throw new AppError(`Kombinasi kode "${kode}" dan ukuran "${ukuran}" sudah terdaftar.`, 409)
      }
      throw new AppError(`Gagal menambah barang: ${error.message}`, 500)
    }
    return { ...data, harga: toNum(data.harga), stok: toNum(data.stok), stok_awal: toNum(data.stok_awal) }
  }

  async updateItem(id: string, input: UpdateItemInput): Promise<Item> {
    const { data: current, error: findErr } = await this.sb.from('items').select('*').eq('id', id).maybeSingle()
    if (findErr) throw new AppError(`Gagal mencari barang: ${findErr.message}`, 500)
    if (!current) throw new AppError('Barang tidak ditemukan.', 404)

    const nextKode = input.kode !== undefined ? input.kode.trim() : current.kode
    const nextNama = input.nama !== undefined ? input.nama.trim() : current.nama
    const nextUkuran = input.ukuran !== undefined ? input.ukuran.trim() : current.ukuran
    const nextSatuan = input.satuan !== undefined ? input.satuan.trim() : current.satuan
    const nextHarga = input.harga !== undefined ? Number(input.harga) : toNum(current.harga)
    const nextFoto = input.foto !== undefined ? input.foto.trim() : current.foto

    if (!nextKode || !nextNama || !nextUkuran || !nextSatuan) {
      throw new AppError('Kode, nama, ukuran, dan satuan wajib diisi.', 400)
    }
    if (!Number.isFinite(nextHarga) || nextHarga < 0) throw new AppError('Harga tidak valid.', 400)

    const all = await this.listItems()
    if (all.some((it) => it.id !== id && normalizeKey(it.kode, it.ukuran) === normalizeKey(nextKode, nextUkuran))) {
      throw new AppError(`Kombinasi kode "${nextKode}" dan ukuran "${nextUkuran}" sudah dipakai barang lain.`, 409)
    }

    const { data, error } = await this.sb
      .from('items')
      .update({
        kode: nextKode,
        nama: nextNama,
        ukuran: nextUkuran,
        satuan: nextSatuan,
        harga: nextHarga,
        foto: nextFoto,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single()

    if (error) {
      if (error.code === '23505') {
        throw new AppError(`Kombinasi kode "${nextKode}" dan ukuran "${nextUkuran}" sudah dipakai barang lain.`, 409)
      }
      throw new AppError(`Gagal mengubah barang: ${error.message}`, 500)
    }
    return { ...data, harga: toNum(data.harga), stok: toNum(data.stok), stok_awal: toNum(data.stok_awal) }
  }

  async deleteItem(id: string): Promise<void> {
    const { error } = await this.sb.from('items').delete().eq('id', id)
    if (error) {
      if (error.code === '23503') {
        throw new AppError('Barang tidak dapat dihapus karena sudah tercatat pada transaksi/PO.', 409)
      }
      throw new AppError(`Gagal menghapus barang: ${error.message}`, 500)
    }
  }

  async listStockIn(): Promise<StockInRecord[]> {
    const { data, error } = await this.sb
      .from('stock_in')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new AppError(`Gagal memuat barang masuk: ${error.message}`, 500)
    return (data || []).map((r) => ({ ...r, jumlah: toNum(r.jumlah) }))
  }

  async createStockIn(input: CreateStockInInput, userId: string): Promise<StockInRecord> {
    const jumlah = Math.floor(Number(input.jumlah))
    if (!input.tanggal) throw new AppError('Tanggal barang masuk wajib diisi.', 400)
    if (!input.item_id) throw new AppError('Barang wajib dipilih.', 400)
    if (!Number.isFinite(jumlah) || jumlah <= 0) throw new AppError('Jumlah masuk harus lebih dari 0.', 400)

    const { data: item, error: itemErr } = await this.sb.from('items').select('*').eq('id', input.item_id).maybeSingle()
    if (itemErr) throw new AppError(`Gagal mencari barang: ${itemErr.message}`, 500)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    const nextStock = toNum(item.stok) + jumlah
    const { error: updErr } = await this.sb
      .from('items')
      .update({ stok: nextStock, updated_at: new Date().toISOString() })
      .eq('id', item.id)
    if (updErr) throw new AppError(`Gagal menambah stok: ${updErr.message}`, 500)

    const { data, error } = await this.sb
      .from('stock_in')
      .insert({
        tanggal: input.tanggal,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        jumlah,
        catatan: (input.catatan || '').trim(),
        created_by: userId,
      })
      .select('*')
      .single()
    if (error) {
      await this.sb.from('items').update({ stok: toNum(item.stok) }).eq('id', item.id)
      throw new AppError(`Gagal menyimpan transaksi barang masuk: ${error.message}`, 500)
    }
    return { ...data, jumlah: toNum(data.jumlah) }
  }

  async listStockOut(): Promise<StockOutRecord[]> {
    const { data, error } = await this.sb
      .from('stock_out')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new AppError(`Gagal memuat barang keluar: ${error.message}`, 500)
    return (data || []).map((r) => ({ ...r, jumlah: toNum(r.jumlah) }))
  }

  async createManualStockOut(input: CreateStockOutInput, userId: string): Promise<StockOutRecord> {
    const jumlah = Math.floor(Number(input.jumlah))
    if (!input.tanggal) throw new AppError('Tanggal pengeluaran wajib diisi.', 400)
    if (!input.item_id) throw new AppError('Barang wajib dipilih.', 400)
    if (!Number.isFinite(jumlah) || jumlah <= 0) throw new AppError('Jumlah keluar harus lebih dari 0.', 400)

    const { data: item, error: itemErr } = await this.sb.from('items').select('*').eq('id', input.item_id).maybeSingle()
    if (itemErr) throw new AppError(`Gagal mencari barang: ${itemErr.message}`, 500)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    const currentStock = toNum(item.stok)
    if (currentStock < jumlah) {
      throw new AppError(
        `Stok "${item.nama} (${item.ukuran})" tidak mencukupi. Tersedia ${currentStock} ${item.satuan}, diminta ${jumlah} ${item.satuan}.`,
        400,
      )
    }

    const { error: updErr } = await this.sb
      .from('items')
      .update({ stok: currentStock - jumlah, updated_at: new Date().toISOString() })
      .eq('id', item.id)
    if (updErr) throw new AppError(`Gagal mengurangi stok: ${updErr.message}`, 500)

    const { data, error } = await this.sb
      .from('stock_out')
      .insert({
        tanggal: input.tanggal,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        jumlah,
        source: 'manual',
        catatan: (input.catatan || '').trim(),
        created_by: userId,
      })
      .select('*')
      .single()
    if (error) {
      await this.sb.from('items').update({ stok: currentStock }).eq('id', item.id)
      throw new AppError(`Gagal menyimpan transaksi barang keluar: ${error.message}`, 500)
    }
    return { ...data, jumlah: toNum(data.jumlah) }
  }

  private async nextPONumber(): Promise<string> {
    const { data, error } = await this.sb.from('purchase_orders').select('po_number')
    if (error) throw new AppError(`Gagal membuat nomor PO: ${error.message}`, 500)
    let maxSeq = 0
    for (const row of data || []) {
      const m = /^PO-(\d+)$/.exec(row.po_number || '')
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]))
    }
    return formatPONumber(maxSeq + 1)
  }

  private async nextReceiptNumber(): Promise<string> {
    const { data, error } = await this.sb.from('po_payments').select('receipt_number')
    if (error) throw new AppError(`Gagal membuat nomor kwitansi: ${error.message}`, 500)
    let maxSeq = 0
    for (const row of data || []) {
      const m = /^KWT-(\d+)$/.exec(row.receipt_number || '')
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]))
    }
    return formatReceiptNumber(maxSeq + 1)
  }

  async listPOs(): Promise<PurchaseOrderSummary[]> {
    const [posRes, invRes, itemsRes, payRes] = await Promise.all([
      this.sb.from('purchase_orders').select('*').order('created_at', { ascending: false }),
      this.sb.from('po_invoices').select('id, po_id'),
      this.sb.from('po_items').select('id, po_id, subtotal'),
      this.sb.from('po_payments').select('id, po_id, amount'),
    ])
    if (posRes.error) throw new AppError(`Gagal memuat daftar PO: ${posRes.error.message}`, 500)
    if (invRes.error) throw new AppError(`Gagal memuat invoice PO: ${invRes.error.message}`, 500)
    if (itemsRes.error) throw new AppError(`Gagal memuat item PO: ${itemsRes.error.message}`, 500)
    if (payRes.error) throw new AppError(`Gagal memuat pembayaran PO: ${payRes.error.message}`, 500)

    const invCountMap = new Map<string, number>()
    for (const inv of invRes.data || []) {
      invCountMap.set(inv.po_id, (invCountMap.get(inv.po_id) ?? 0) + 1)
    }

    const totalMap = new Map<string, number>()
    const lineCountMap = new Map<string, number>()
    for (const it of itemsRes.data || []) {
      totalMap.set(it.po_id, (totalMap.get(it.po_id) ?? 0) + toNum(it.subtotal))
      lineCountMap.set(it.po_id, (lineCountMap.get(it.po_id) ?? 0) + 1)
    }

    const paidMap = new Map<string, number>()
    for (const pay of payRes.data || []) {
      paidMap.set(pay.po_id, (paidMap.get(pay.po_id) ?? 0) + toNum(pay.amount))
    }

    return (posRes.data || []).map((po) => {
      const total = totalMap.get(po.id) ?? 0
      const paid = paidMap.get(po.id) ?? 0
      const remaining = Math.max(0, total - paid)
      return {
        id: po.id,
        po_number: po.po_number,
        customer_name: po.customer_name,
        order_date: po.order_date,
        notes: po.notes || '',
        delivery_address: po.delivery_address || '',
        delivery_lat: po.delivery_lat ?? null,
        delivery_lng: po.delivery_lng ?? null,
        created_at: po.created_at,
        invoice_count: invCountMap.get(po.id) ?? 0,
        item_line_count: lineCountMap.get(po.id) ?? 0,
        total_amount: total,
        paid_amount: paid,
        remaining_amount: remaining,
        status: computePaymentStatus(total, paid),
      }
    })
  }

  async getPODetail(poId: string): Promise<PurchaseOrderDetail> {
    const { data: po, error: poErr } = await this.sb.from('purchase_orders').select('*').eq('id', poId).maybeSingle()
    if (poErr) throw new AppError(`Gagal memuat rincian PO: ${poErr.message}`, 500)
    if (!po) throw new AppError('PO tidak ditemukan.', 404)

    const [invRes, itemsRes, payRes] = await Promise.all([
      this.sb.from('po_invoices').select('*').eq('po_id', poId).order('sequence_no', { ascending: true }),
      this.sb.from('po_items').select('*').eq('po_id', poId),
      this.sb.from('po_payments').select('*').eq('po_id', poId),
    ])
    if (invRes.error) throw new AppError(invRes.error.message, 500)
    if (itemsRes.error) throw new AppError(itemsRes.error.message, 500)
    if (payRes.error) throw new AppError(payRes.error.message, 500)

    const invMap = new Map<string, string>()
    for (const inv of invRes.data || []) {
      invMap.set(inv.id, inv.invoice_number)
    }

    const allItems: POItemRecord[] = sortPOItemsAsc(
      (itemsRes.data || []).map((it) => ({
        ...it,
        invoice_number: invMap.get(it.invoice_id) || '',
        qty: toNum(it.qty),
        unit_price: toNum(it.unit_price),
        subtotal: toNum(it.subtotal),
      })),
    )

    const allPayments: POPaymentRecord[] = sortPOPaymentsAsc(
      (payRes.data || []).map((p) => ({
        ...p,
        invoice_number: invMap.get(p.invoice_id) || '',
        amount: toNum(p.amount),
        remaining_after: toNum(p.remaining_after),
      })),
    )

    const invoices: POInvoiceSummary[] = (invRes.data || []).map((inv) => {
      const invItems = allItems.filter((it) => it.invoice_id === inv.id)
      const invPayments = allPayments.filter((p) => p.invoice_id === inv.id)
      const total = invItems.reduce((s, x) => s + x.subtotal, 0)
      const paid = invPayments.reduce((s, x) => s + x.amount, 0)
      const remaining = Math.max(0, total - paid)
      return {
        id: inv.id,
        po_id: inv.po_id,
        invoice_number: inv.invoice_number,
        sequence_no: toNum(inv.sequence_no),
        created_at: inv.created_at,
        total_amount: total,
        paid_amount: paid,
        remaining_amount: remaining,
        status: computePaymentStatus(total, paid),
        items: invItems,
        payments: invPayments,
      }
    })

    const total = invoices.reduce((s, i) => s + i.total_amount, 0)
    const paid = invoices.reduce((s, i) => s + i.paid_amount, 0)
    const remaining = Math.max(0, total - paid)

    return {
      id: po.id,
      po_number: po.po_number,
      customer_name: po.customer_name,
      order_date: po.order_date,
      notes: po.notes || '',
      delivery_address: po.delivery_address || '',
      delivery_lat: po.delivery_lat ?? null,
      delivery_lng: po.delivery_lng ?? null,
      created_at: po.created_at,
      invoice_count: invoices.length,
      item_line_count: allItems.length,
      total_amount: total,
      paid_amount: paid,
      remaining_amount: remaining,
      status: computePaymentStatus(total, paid),
      invoices,
      items: allItems,
      payments: allPayments,
    }
  }

  private async fetchAndValidateItems(lines: Array<{ item_id: string; qty: number }>): Promise<{
    itemMap: Map<string, Item>
    requestedMap: Map<string, number>
  }> {
    const requestedMap = aggregateRequestedQty(lines)
    const ids = Array.from(requestedMap.keys())
    const { data, error } = await this.sb.from('items').select('*').in('id', ids)
    if (error) throw new AppError(`Gagal memeriksa stok barang: ${error.message}`, 500)

    const itemMap = new Map<string, Item>()
    for (const row of data || []) {
      itemMap.set(row.id, {
        ...row,
        harga: toNum(row.harga),
        stok: toNum(row.stok),
        stok_awal: toNum(row.stok_awal),
      })
    }

    // Validasi stok keseluruhan sebelum memotong satu pun barang
    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = itemMap.get(itemId)
      if (!item) {
        throw new AppError('Salah satu barang yang dipilih tidak ditemukan.', 404)
      }
      if (item.stok < reqQty) {
        throw new AppError(
          `Stok "${item.nama} (${item.ukuran})" tidak mencukupi (tersedia ${item.stok} ${item.satuan}, diminta ${reqQty} ${item.satuan}). Seluruh transaksi ditolak.`,
          400,
        )
      }
    }

    return { itemMap, requestedMap }
  }

  async createPO(input: CreatePOInput, userId: string): Promise<PurchaseOrderDetail> {
    const customerName = (input.customer_name || '').trim()
    const orderDate = (input.order_date || '').trim()
    if (!customerName) throw new AppError('Nama pemesan wajib diisi.', 400)
    if (!orderDate) throw new AppError('Tanggal pesan wajib diisi.', 400)

    const { itemMap, requestedMap } = await this.fetchAndValidateItems(input.items)

    const computedLines = input.items.map((line) => {
      const item = itemMap.get(line.item_id)!
      const qty = Math.floor(Number(line.qty))
      return {
        item,
        qty,
        unit_price: item.harga,
        subtotal: item.harga * qty,
      }
    })
    const grandTotal = computedLines.reduce((s, l) => s + l.subtotal, 0)

    const initialPay = Number(input.initial_payment_amount || 0)
    if (!Number.isFinite(initialPay) || initialPay < 0) {
      throw new AppError('Nominal pembayaran awal tidak valid.', 400)
    }
    if (initialPay > grandTotal) {
      throw new AppError(`Pembayaran awal tidak boleh melebihi total tagihan (Rp${grandTotal.toLocaleString('id-ID')}).`, 400)
    }
    const payDate = (input.initial_payment_date || orderDate).trim()

    const poNumber = await this.nextPONumber()
    const invoiceNumber = formatInvoiceNumber(poNumber, 1)

    // 1. Insert PO
    const { data: po, error: poErr } = await this.sb
      .from('purchase_orders')
      .insert({
        po_number: poNumber,
        customer_name: customerName,
        order_date: orderDate,
        notes: (input.notes || '').trim(),
        delivery_address: (input.delivery_address || '').trim(),
        delivery_lat: input.delivery_lat ?? null,
        delivery_lng: input.delivery_lng ?? null,
        created_by: userId,
      })
      .select('*')
      .single()
    if (poErr) throw new AppError(`Gagal membuat PO: ${poErr.message}`, 500)

    // 2. Insert first invoice
    const { data: invoice, error: invErr } = await this.sb
      .from('po_invoices')
      .insert({
        po_id: po.id,
        invoice_number: invoiceNumber,
        sequence_no: 1,
      })
      .select('*')
      .single()
    if (invErr) {
      await this.sb.from('purchase_orders').delete().eq('id', po.id)
      throw new AppError(`Gagal membuat invoice pertama: ${invErr.message}`, 500)
    }

    // 3. Deduct stocks
    const deducted: Array<{ id: string; prevStock: number }> = []
    try {
      for (const [itemId, reqQty] of requestedMap.entries()) {
        const item = itemMap.get(itemId)!
        const { error: updErr } = await this.sb
          .from('items')
          .update({ stok: item.stok - reqQty, updated_at: new Date().toISOString() })
          .eq('id', itemId)
        if (updErr) throw updErr
        deducted.push({ id: itemId, prevStock: item.stok })
      }

      // 4. Insert PO items
      const poItemsPayload = computedLines.map((l) => ({
        po_id: po.id,
        invoice_id: invoice.id,
        item_id: l.item.id,
        order_date: orderDate,
        kode_barang: l.item.kode,
        nama_barang: l.item.nama,
        ukuran: l.item.ukuran,
        satuan: l.item.satuan,
        qty: l.qty,
        unit_price: l.unit_price,
        subtotal: l.subtotal,
      }))
      const { error: piErr } = await this.sb.from('po_items').insert(poItemsPayload)
      if (piErr) throw piErr

      // 5. Insert automatic stock_out logs
      const stockOutPayload = computedLines.map((l) => ({
        tanggal: orderDate,
        item_id: l.item.id,
        kode_barang: l.item.kode,
        nama_barang: l.item.nama,
        ukuran: l.item.ukuran,
        satuan: l.item.satuan,
        jumlah: l.qty,
        source: 'po',
        po_id: po.id,
        po_number: poNumber,
        invoice_number: invoiceNumber,
        customer_name: customerName,
        catatan: `Pesanan otomatis ${poNumber} (${invoiceNumber}) — ${customerName}`,
        created_by: userId,
      }))
      const { error: soErr } = await this.sb.from('stock_out').insert(stockOutPayload)
      if (soErr) throw soErr

      // 6. Optional initial payment -> receipt
      if (initialPay > 0) {
        const receiptNumber = await this.nextReceiptNumber()
        const { error: payErr } = await this.sb.from('po_payments').insert({
          receipt_number: receiptNumber,
          po_id: po.id,
          invoice_id: invoice.id,
          payment_date: payDate,
          amount: initialPay,
          remaining_after: Math.max(0, grandTotal - initialPay),
          notes: (input.initial_payment_notes || 'Pembayaran awal').trim(),
          created_by: userId,
        })
        if (payErr) throw payErr
      }
    } catch (err) {
      for (const d of deducted) {
        await this.sb.from('items').update({ stok: d.prevStock }).eq('id', d.id)
      }
      await this.sb.from('stock_out').delete().eq('po_id', po.id)
      await this.sb.from('purchase_orders').delete().eq('id', po.id)
      throw new AppError(`Transaksi PO dibatalkan: ${err instanceof Error ? err.message : 'Kesalahan database'}`, 500)
    }

    return this.getPODetail(po.id)
  }

  async addPOItems(poId: string, input: AddPOItemsInput, userId: string): Promise<PurchaseOrderDetail> {
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal pesan tambahan wajib diisi.', 400)

    const detail = await this.getPODetail(poId)
    const { itemMap, requestedMap } = await this.fetchAndValidateItems(input.items)

    let targetInvoiceId: string
    let targetInvoiceNumber: string
    let createdNewInvoiceId: string | null = null

    if (input.invoice_id === 'new') {
      const maxSeq = detail.invoices.reduce((m, i) => Math.max(m, i.sequence_no), 0)
      const nextSeq = maxSeq + 1
      targetInvoiceNumber = formatInvoiceNumber(detail.po_number, nextSeq)
      const { data: newInv, error: invErr } = await this.sb
        .from('po_invoices')
        .insert({
          po_id: poId,
          invoice_number: targetInvoiceNumber,
          sequence_no: nextSeq,
        })
        .select('*')
        .single()
      if (invErr) throw new AppError(`Gagal membuat invoice baru: ${invErr.message}`, 500)
      targetInvoiceId = newInv.id
      createdNewInvoiceId = newInv.id
    } else {
      const found = detail.invoices.find((i) => i.id === input.invoice_id)
      if (!found) throw new AppError('Invoice tujuan tidak ditemukan pada PO ini.', 404)
      targetInvoiceId = found.id
      targetInvoiceNumber = found.invoice_number
    }

    const computedLines = input.items.map((line) => {
      const item = itemMap.get(line.item_id)!
      const qty = Math.floor(Number(line.qty))
      return {
        item,
        qty,
        unit_price: item.harga,
        subtotal: item.harga * qty,
      }
    })

    const deducted: Array<{ id: string; prevStock: number }> = []
    try {
      for (const [itemId, reqQty] of requestedMap.entries()) {
        const item = itemMap.get(itemId)!
        const { error: updErr } = await this.sb
          .from('items')
          .update({ stok: item.stok - reqQty, updated_at: new Date().toISOString() })
          .eq('id', itemId)
        if (updErr) throw updErr
        deducted.push({ id: itemId, prevStock: item.stok })
      }

      const poItemsPayload = computedLines.map((l) => ({
        po_id: poId,
        invoice_id: targetInvoiceId,
        item_id: l.item.id,
        order_date: orderDate,
        kode_barang: l.item.kode,
        nama_barang: l.item.nama,
        ukuran: l.item.ukuran,
        satuan: l.item.satuan,
        qty: l.qty,
        unit_price: l.unit_price,
        subtotal: l.subtotal,
      }))
      const { error: piErr } = await this.sb.from('po_items').insert(poItemsPayload)
      if (piErr) throw piErr

      const stockOutPayload = computedLines.map((l) => ({
        tanggal: orderDate,
        item_id: l.item.id,
        kode_barang: l.item.kode,
        nama_barang: l.item.nama,
        ukuran: l.item.ukuran,
        satuan: l.item.satuan,
        jumlah: l.qty,
        source: 'po',
        po_id: poId,
        po_number: detail.po_number,
        invoice_number: targetInvoiceNumber,
        customer_name: detail.customer_name,
        catatan: `Tambahan pesanan ${detail.po_number} (${targetInvoiceNumber}) — ${detail.customer_name}`,
        created_by: userId,
      }))
      const { error: soErr } = await this.sb.from('stock_out').insert(stockOutPayload)
      if (soErr) throw soErr
    } catch (err) {
      for (const d of deducted) {
        await this.sb.from('items').update({ stok: d.prevStock }).eq('id', d.id)
      }
      if (createdNewInvoiceId) {
        await this.sb.from('po_invoices').delete().eq('id', createdNewInvoiceId)
      }
      throw new AppError(`Penambahan pesanan dibatalkan: ${err instanceof Error ? err.message : 'Kesalahan database'}`, 500)
    }

    return this.getPODetail(poId)
  }

  async recordPOPayment(
    poId: string,
    input: CreatePOPaymentInput,
    userId: string,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }> {
    const paymentDate = (input.payment_date || '').trim()
    const amount = Number(input.amount)
    if (!paymentDate) throw new AppError('Tanggal bayar wajib diisi.', 400)
    if (!Number.isFinite(amount) || amount <= 0) throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)

    const detail = await this.getPODetail(poId)
    const invoice = detail.invoices.find((i) => i.id === input.invoice_id)
    if (!invoice) throw new AppError('Invoice tujuan tidak ditemukan pada PO ini.', 404)
    if (invoice.remaining_amount <= 0) {
      throw new AppError(`Invoice ${invoice.invoice_number} sudah lunas.`, 400)
    }
    if (amount > invoice.remaining_amount) {
      throw new AppError(
        `Nominal melebihi sisa tagihan invoice ${invoice.invoice_number} (maksimal Rp${invoice.remaining_amount.toLocaleString('id-ID')}).`,
        400,
      )
    }

    const receiptNumber = await this.nextReceiptNumber()
    const remainingAfter = Math.max(0, invoice.remaining_amount - amount)

    const { data, error } = await this.sb
      .from('po_payments')
      .insert({
        receipt_number: receiptNumber,
        po_id: poId,
        invoice_id: invoice.id,
        payment_date: paymentDate,
        amount,
        remaining_after: remainingAfter,
        notes: (input.notes || '').trim(),
        created_by: userId,
      })
      .select('*')
      .single()
    if (error) throw new AppError(`Gagal mencatat pembayaran: ${error.message}`, 500)

    const updatedPo = await this.getPODetail(poId)
    const payment: POPaymentRecord = {
      ...data,
      invoice_number: invoice.invoice_number,
      amount: toNum(data.amount),
      remaining_after: toNum(data.remaining_after),
    }
    return { po: updatedPo, payment }
  }

  async listStockOpnames(): Promise<StockOpnameRecord[]> {
    const { data, error } = await this.sb
      .from('stock_opnames')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new AppError(`Gagal memuat riwayat stock opname: ${error.message}`, 500)
    return (data || []).map((r) => ({
      ...r,
      stok_sistem: toNum(r.stok_sistem),
      stok_fisik: toNum(r.stok_fisik),
      selisih: toNum(r.selisih),
    }))
  }

  async createStockOpname(input: CreateStockOpnameInput, userId: string): Promise<StockOpnameRecord> {
    const stokFisik = Math.floor(Number(input.stok_fisik))
    if (!input.tanggal) throw new AppError('Tanggal opname wajib diisi.', 400)
    if (!input.item_id) throw new AppError('Barang wajib dipilih.', 400)
    if (!Number.isFinite(stokFisik) || stokFisik < 0) throw new AppError('Hasil hitung fisik tidak boleh negatif.', 400)

    const { data: item, error: itemErr } = await this.sb.from('items').select('*').eq('id', input.item_id).maybeSingle()
    if (itemErr) throw new AppError(`Gagal mencari barang: ${itemErr.message}`, 500)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    const stokSistem = toNum(item.stok)
    const selisih = stokFisik - stokSistem

    const { error: updErr } = await this.sb
      .from('items')
      .update({ stok: stokFisik, updated_at: new Date().toISOString() })
      .eq('id', item.id)
    if (updErr) throw new AppError(`Gagal menyesuaikan stok: ${updErr.message}`, 500)

    const { data, error } = await this.sb
      .from('stock_opnames')
      .insert({
        tanggal: input.tanggal,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        stok_sistem: stokSistem,
        stok_fisik: stokFisik,
        selisih,
        catatan: (input.catatan || '').trim(),
        created_by: userId,
      })
      .select('*')
      .single()
    if (error) {
      await this.sb.from('items').update({ stok: stokSistem }).eq('id', item.id)
      throw new AppError(`Gagal menyimpan stock opname: ${error.message}`, 500)
    }

    return {
      ...data,
      stok_sistem: toNum(data.stok_sistem),
      stok_fisik: toNum(data.stok_fisik),
      selisih: toNum(data.selisih),
    }
  }

  async getDashboard(): Promise<DashboardSummary> {
    const [settings, items, pos, stockIn, stockOut] = await Promise.all([
      this.getSettings(),
      this.listItems(),
      this.listPOs(),
      this.listStockIn(),
      this.listStockOut(),
    ])
    const threshold = settings.low_stock_threshold
    const lowStockItems = items.filter((i) => i.stok <= threshold)
    return {
      total_item_types: items.length,
      total_stock: items.reduce((s, i) => s + i.stok, 0),
      low_stock_count: lowStockItems.length,
      low_stock_threshold: threshold,
      total_po_count: pos.length,
      po_unpaid_count: pos.filter((p) => p.status === 'Belum bayar').length,
      po_partial_count: pos.filter((p) => p.status === 'Sebagian').length,
      po_paid_count: pos.filter((p) => p.status === 'Lunas').length,
      total_po_amount: pos.reduce((s, p) => s + p.total_amount, 0),
      total_po_paid: pos.reduce((s, p) => s + p.paid_amount, 0),
      total_po_remaining: pos.reduce((s, p) => s + p.remaining_amount, 0),
      low_stock_items: lowStockItems.slice(0, 8),
      recent_pos: pos.slice(0, 6),
      recent_stock_in: stockIn.slice(0, 5),
      recent_stock_out: stockOut.slice(0, 5),
      storage_mode: this.mode,
    }
  }
}

/* ============================================================================
 * 2. LOCAL DEMO STORE (Active automatically when .dev.vars has placeholder URL)
 *    Implements 100% identical business logic & pre-seeds the Stokruang spec!
 * ========================================================================== */

interface DemoPO {
  id: string
  po_number: string
  customer_name: string
  order_date: string
  notes: string
  delivery_address: string
  delivery_lat: number | null
  delivery_lng: number | null
  created_by: string | null
  created_at: string
}

interface DemoPOInvoice {
  id: string
  po_id: string
  invoice_number: string
  sequence_no: number
  created_at: string
}

interface DemoState {
  users: UserRow[]
  settings: AppSettings
  items: Item[]
  stockIn: StockInRecord[]
  stockOut: StockOutRecord[]
  pos: DemoPO[]
  invoices: DemoPOInvoice[]
  poItems: POItemRecord[]
  poPayments: POPaymentRecord[]
  stockOpnames: StockOpnameRecord[]
  poSeq: number
  receiptSeq: number
}

declare global {
  // eslint-disable-next-line no-var
  var __stokruangDemoState: DemoState | undefined
}

function createInitialDemoState(): DemoState {
  const adminId = '00000000-0000-4000-8000-000000000001'
  const adminHash = bcrypt.hashSync('admin123', 8)

  const kaosId = '10000000-0000-4000-8000-000000000001'
  const kaosMId = '10000000-0000-4000-8000-000000000002'
  const hoodieId = '10000000-0000-4000-8000-000000000003'
  const topiId = '10000000-0000-4000-8000-000000000004'
  const celanaId = '10000000-0000-4000-8000-000000000005'
  const sepatuId = '10000000-0000-4000-8000-000000000006'

  const po1Id = '20000000-0000-4000-8000-000000000001'
  const inv1Id = '30000000-0000-4000-8000-000000000001'
  const inv2Id = '30000000-0000-4000-8000-000000000002'

  return {
    users: [
      {
        id: adminId,
        email: 'admin@stokruang.id',
        name: 'Admin Stokruang',
        role: 'admin',
        password_hash: adminHash,
        created_at: '2026-11-25T08:00:00.000Z',
      },
    ],
    settings: {
      id: 1,
      store_name: 'Stokruang Gudang Utama',
      store_address: 'Jl. Gudang Utama No. 12, Bandung',
      store_phone: '0812-3456-7890',
      low_stock_threshold: 5,
      latitude: -6.917464,
      longitude: 107.619123,
      updated_at: '2026-12-01T08:00:00.000Z',
    },
    items: [
      {
        id: kaosId,
        kode: 'KS-001',
        nama: 'Kaos',
        ukuran: 'L',
        satuan: 'pcs',
        harga: 75000,
        foto: '',
        stok_awal: 30,
        stok: 25,
        created_at: '2026-11-28T08:00:00.000Z',
        updated_at: '2026-12-01T09:00:00.000Z',
      },
      {
        id: kaosMId,
        kode: 'KS-001',
        nama: 'Kaos',
        ukuran: 'M',
        satuan: 'pcs',
        harga: 75000,
        foto: '',
        stok_awal: 20,
        stok: 20,
        created_at: '2026-11-28T08:05:00.000Z',
        updated_at: '2026-11-28T08:05:00.000Z',
      },
      {
        id: hoodieId,
        kode: 'HD-001',
        nama: 'Hoodie',
        ukuran: 'XL',
        satuan: 'pcs',
        harga: 185000,
        foto: '',
        stok_awal: 15,
        stok: 13,
        created_at: '2026-11-28T08:10:00.000Z',
        updated_at: '2026-12-03T10:00:00.000Z',
      },
      {
        id: topiId,
        kode: 'TP-001',
        nama: 'Topi',
        ukuran: 'All size',
        satuan: 'pcs',
        harga: 65000,
        foto: '',
        stok_awal: 25,
        stok: 22,
        created_at: '2026-11-28T08:15:00.000Z',
        updated_at: '2026-12-05T11:00:00.000Z',
      },
      {
        id: celanaId,
        kode: 'CL-002',
        nama: 'Celana Cargo',
        ukuran: '32',
        satuan: 'pcs',
        harga: 145000,
        foto: '',
        stok_awal: 4,
        stok: 4,
        created_at: '2026-11-29T09:00:00.000Z',
        updated_at: '2026-11-29T09:00:00.000Z',
      },
      {
        id: sepatuId,
        kode: 'SP-003',
        nama: 'Sepatu Kanvas',
        ukuran: '42',
        satuan: 'pasang',
        harga: 240000,
        foto: '',
        stok_awal: 3,
        stok: 3,
        created_at: '2026-11-29T09:30:00.000Z',
        updated_at: '2026-11-29T09:30:00.000Z',
      },
    ],
    stockIn: [
      {
        id: '40000000-0000-4000-8000-000000000001',
        tanggal: '2026-11-30',
        item_id: kaosId,
        kode_barang: 'KS-001',
        nama_barang: 'Kaos',
        ukuran: 'L',
        satuan: 'pcs',
        jumlah: 10,
        catatan: 'Restock awal dari konveksi',
        created_by: adminId,
        created_at: '2026-11-30T10:00:00.000Z',
      },
    ],
    stockOut: [
      {
        id: '50000000-0000-4000-8000-000000000001',
        tanggal: '2026-12-01',
        item_id: kaosId,
        kode_barang: 'KS-001',
        nama_barang: 'Kaos',
        ukuran: 'L',
        satuan: 'pcs',
        jumlah: 5,
        source: 'po',
        po_id: po1Id,
        po_number: 'PO-00001',
        invoice_number: 'INV-PO-00001',
        customer_name: 'Rina',
        catatan: 'Pesanan otomatis PO-00001 (INV-PO-00001) — Rina',
        created_by: adminId,
        created_at: '2026-12-01T09:00:00.000Z',
      },
      {
        id: '50000000-0000-4000-8000-000000000002',
        tanggal: '2026-12-03',
        item_id: hoodieId,
        kode_barang: 'HD-001',
        nama_barang: 'Hoodie',
        ukuran: 'XL',
        satuan: 'pcs',
        jumlah: 2,
        source: 'po',
        po_id: po1Id,
        po_number: 'PO-00001',
        invoice_number: 'INV-PO-00001',
        customer_name: 'Rina',
        catatan: 'Tambahan pesanan PO-00001 (INV-PO-00001) — Rina',
        created_by: adminId,
        created_at: '2026-12-03T10:00:00.000Z',
      },
      {
        id: '50000000-0000-4000-8000-000000000003',
        tanggal: '2026-12-05',
        item_id: topiId,
        kode_barang: 'TP-001',
        nama_barang: 'Topi',
        ukuran: 'All size',
        satuan: 'pcs',
        jumlah: 3,
        source: 'po',
        po_id: po1Id,
        po_number: 'PO-00001',
        invoice_number: 'INV-PO-00001-02',
        customer_name: 'Rina',
        catatan: 'Tambahan pesanan PO-00001 (INV-PO-00001-02) — Rina',
        created_by: adminId,
        created_at: '2026-12-05T11:00:00.000Z',
      },
    ],
    pos: [
      {
        id: po1Id,
        po_number: 'PO-00001',
        customer_name: 'Rina',
        order_date: '2026-12-01',
        notes: 'Contoh PO dengan dua invoice',
        delivery_address: 'Jl. Dago No. 45, Bandung',
        delivery_lat: -6.8898,
        delivery_lng: 107.6131,
        created_by: adminId,
        created_at: '2026-12-01T09:00:00.000Z',
      },
    ],
    invoices: [
      {
        id: inv1Id,
        po_id: po1Id,
        invoice_number: 'INV-PO-00001',
        sequence_no: 1,
        created_at: '2026-12-01T09:00:00.000Z',
      },
      {
        id: inv2Id,
        po_id: po1Id,
        invoice_number: 'INV-PO-00001-02',
        sequence_no: 2,
        created_at: '2026-12-05T11:00:00.000Z',
      },
    ],
    poItems: [
      {
        id: '60000000-0000-4000-8000-000000000001',
        po_id: po1Id,
        invoice_id: inv1Id,
        invoice_number: 'INV-PO-00001',
        item_id: kaosId,
        order_date: '2026-12-01',
        kode_barang: 'KS-001',
        nama_barang: 'Kaos',
        ukuran: 'L',
        satuan: 'pcs',
        qty: 5,
        unit_price: 75000,
        subtotal: 375000,
        created_at: '2026-12-01T09:00:00.000Z',
      },
      {
        id: '60000000-0000-4000-8000-000000000002',
        po_id: po1Id,
        invoice_id: inv1Id,
        invoice_number: 'INV-PO-00001',
        item_id: hoodieId,
        order_date: '2026-12-03',
        kode_barang: 'HD-001',
        nama_barang: 'Hoodie',
        ukuran: 'XL',
        satuan: 'pcs',
        qty: 2,
        unit_price: 185000,
        subtotal: 370000,
        created_at: '2026-12-03T10:00:00.000Z',
      },
      {
        id: '60000000-0000-4000-8000-000000000003',
        po_id: po1Id,
        invoice_id: inv2Id,
        invoice_number: 'INV-PO-00001-02',
        item_id: topiId,
        order_date: '2026-12-05',
        kode_barang: 'TP-001',
        nama_barang: 'Topi',
        ukuran: 'All size',
        satuan: 'pcs',
        qty: 3,
        unit_price: 65000,
        subtotal: 195000,
        created_at: '2026-12-05T11:00:00.000Z',
      },
    ],
    poPayments: [
      {
        id: '70000000-0000-4000-8000-000000000001',
        receipt_number: 'KWT-00001',
        po_id: po1Id,
        invoice_id: inv1Id,
        invoice_number: 'INV-PO-00001',
        payment_date: '2026-12-01',
        amount: 100000,
        remaining_after: 275000,
        notes: 'DP awal pesanan',
        created_by: adminId,
        created_at: '2026-12-01T09:05:00.000Z',
      },
      {
        id: '70000000-0000-4000-8000-000000000002',
        receipt_number: 'KWT-00002',
        po_id: po1Id,
        invoice_id: inv1Id,
        invoice_number: 'INV-PO-00001',
        payment_date: '2026-12-04',
        amount: 645000,
        remaining_after: 0,
        notes: 'Pelunasan invoice pertama',
        created_by: adminId,
        created_at: '2026-12-04T14:00:00.000Z',
      },
    ],
    stockOpnames: [],
    poSeq: 1,
    receiptSeq: 2,
  }
}

function getDemoState(): DemoState {
  if (!globalThis.__stokruangDemoState) {
    globalThis.__stokruangDemoState = createInitialDemoState()
  }
  return globalThis.__stokruangDemoState
}

class LocalDemoStore implements InventoryStore {
  readonly mode = 'local-demo' as const

  private get state(): DemoState {
    return getDemoState()
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const target = email.trim().toLowerCase()
    return this.state.users.find((u) => u.email.toLowerCase() === target) || null
  }

  async findUserById(id: string): Promise<UserProfile | null> {
    const u = this.state.users.find((x) => x.id === id)
    if (!u) return null
    const { password_hash: _, ...profile } = u
    return profile
  }

  async createUser(input: { email: string; name: string; password_hash: string; role?: string }): Promise<UserProfile> {
    const email = input.email.trim().toLowerCase()
    if (this.state.users.some((u) => u.email.toLowerCase() === email)) {
      throw new AppError('Email sudah terdaftar.', 409)
    }
    const row: UserRow = {
      id: crypto.randomUUID(),
      email,
      name: input.name.trim(),
      role: input.role || 'petugas',
      password_hash: input.password_hash,
      created_at: new Date().toISOString(),
    }
    this.state.users.push(row)
    const { password_hash: _, ...profile } = row
    return profile
  }

  async ensureDefaultAdmin(): Promise<void> {
    getDemoState()
  }

  async getSettings(): Promise<AppSettings> {
    return { ...this.state.settings }
  }

  async updateSettings(input: UpdateSettingsInput): Promise<AppSettings> {
    this.state.settings = {
      ...this.state.settings,
      store_name: input.store_name.trim() || 'Stokruang',
      store_address: input.store_address.trim(),
      store_phone: input.store_phone.trim(),
      low_stock_threshold: Math.max(0, Math.floor(Number(input.low_stock_threshold) || 0)),
      latitude: input.latitude,
      longitude: input.longitude,
      updated_at: new Date().toISOString(),
    }
    return { ...this.state.settings }
  }

  async listItems(): Promise<Item[]> {
    return [...this.state.items].sort((a, b) => a.kode.localeCompare(b.kode) || a.ukuran.localeCompare(b.ukuran))
  }

  async createItem(input: CreateItemInput): Promise<Item> {
    const kode = input.kode.trim()
    const nama = input.nama.trim()
    const ukuran = input.ukuran.trim()
    const satuan = (input.satuan || 'pcs').trim()
    const harga = Number(input.harga)
    const stokAwal = Math.floor(Number(input.stok_awal) || 0)

    if (!kode || !nama || !ukuran || !satuan) {
      throw new AppError('Kode, nama, ukuran, dan satuan wajib diisi.', 400)
    }
    if (!Number.isFinite(harga) || harga < 0) throw new AppError('Harga tidak valid.', 400)
    if (!Number.isFinite(stokAwal) || stokAwal < 0) throw new AppError('Stok awal tidak valid.', 400)

    if (this.state.items.some((it) => normalizeKey(it.kode, it.ukuran) === normalizeKey(kode, ukuran))) {
      throw new AppError(`Kombinasi kode "${kode}" dan ukuran "${ukuran}" sudah terdaftar.`, 409)
    }

    const now = new Date().toISOString()
    const item: Item = {
      id: crypto.randomUUID(),
      kode,
      nama,
      ukuran,
      satuan,
      harga,
      foto: (input.foto || '').trim(),
      stok_awal: stokAwal,
      stok: stokAwal,
      created_at: now,
      updated_at: now,
    }
    this.state.items.push(item)
    return { ...item }
  }

  async updateItem(id: string, input: UpdateItemInput): Promise<Item> {
    const idx = this.state.items.findIndex((i) => i.id === id)
    if (idx === -1) throw new AppError('Barang tidak ditemukan.', 404)
    const cur = this.state.items[idx]

    const nextKode = input.kode !== undefined ? input.kode.trim() : cur.kode
    const nextNama = input.nama !== undefined ? input.nama.trim() : cur.nama
    const nextUkuran = input.ukuran !== undefined ? input.ukuran.trim() : cur.ukuran
    const nextSatuan = input.satuan !== undefined ? input.satuan.trim() : cur.satuan
    const nextHarga = input.harga !== undefined ? Number(input.harga) : cur.harga
    const nextFoto = input.foto !== undefined ? input.foto.trim() : cur.foto

    if (!nextKode || !nextNama || !nextUkuran || !nextSatuan) {
      throw new AppError('Kode, nama, ukuran, dan satuan wajib diisi.', 400)
    }
    if (!Number.isFinite(nextHarga) || nextHarga < 0) throw new AppError('Harga tidak valid.', 400)

    if (
      this.state.items.some(
        (it) => it.id !== id && normalizeKey(it.kode, it.ukuran) === normalizeKey(nextKode, nextUkuran),
      )
    ) {
      throw new AppError(`Kombinasi kode "${nextKode}" dan ukuran "${nextUkuran}" sudah dipakai barang lain.`, 409)
    }

    const updated: Item = {
      ...cur,
      kode: nextKode,
      nama: nextNama,
      ukuran: nextUkuran,
      satuan: nextSatuan,
      harga: nextHarga,
      foto: nextFoto,
      updated_at: new Date().toISOString(),
    }
    this.state.items[idx] = updated
    return { ...updated }
  }

  async deleteItem(id: string): Promise<void> {
    const used =
      this.state.stockIn.some((r) => r.item_id === id) ||
      this.state.stockOut.some((r) => r.item_id === id) ||
      this.state.poItems.some((r) => r.item_id === id) ||
      this.state.stockOpnames.some((r) => r.item_id === id)
    if (used) {
      throw new AppError('Barang tidak dapat dihapus karena sudah tercatat pada transaksi/PO.', 409)
    }
    const idx = this.state.items.findIndex((i) => i.id === id)
    if (idx === -1) throw new AppError('Barang tidak ditemukan.', 404)
    this.state.items.splice(idx, 1)
  }

  async listStockIn(): Promise<StockInRecord[]> {
    return [...this.state.stockIn].sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at),
    )
  }

  async createStockIn(input: CreateStockInInput, userId: string): Promise<StockInRecord> {
    const jumlah = Math.floor(Number(input.jumlah))
    if (!input.tanggal) throw new AppError('Tanggal barang masuk wajib diisi.', 400)
    if (!input.item_id) throw new AppError('Barang wajib dipilih.', 400)
    if (!Number.isFinite(jumlah) || jumlah <= 0) throw new AppError('Jumlah masuk harus lebih dari 0.', 400)

    const item = this.state.items.find((i) => i.id === input.item_id)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    item.stok += jumlah
    item.updated_at = new Date().toISOString()

    const rec: StockInRecord = {
      id: crypto.randomUUID(),
      tanggal: input.tanggal,
      item_id: item.id,
      kode_barang: item.kode,
      nama_barang: item.nama,
      ukuran: item.ukuran,
      satuan: item.satuan,
      jumlah,
      catatan: (input.catatan || '').trim(),
      created_by: userId,
      created_at: new Date().toISOString(),
    }
    this.state.stockIn.unshift(rec)
    return { ...rec }
  }

  async listStockOut(): Promise<StockOutRecord[]> {
    return [...this.state.stockOut].sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at),
    )
  }

  async createManualStockOut(input: CreateStockOutInput, userId: string): Promise<StockOutRecord> {
    const jumlah = Math.floor(Number(input.jumlah))
    if (!input.tanggal) throw new AppError('Tanggal pengeluaran wajib diisi.', 400)
    if (!input.item_id) throw new AppError('Barang wajib dipilih.', 400)
    if (!Number.isFinite(jumlah) || jumlah <= 0) throw new AppError('Jumlah keluar harus lebih dari 0.', 400)

    const item = this.state.items.find((i) => i.id === input.item_id)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)
    if (item.stok < jumlah) {
      throw new AppError(
        `Stok "${item.nama} (${item.ukuran})" tidak mencukupi. Tersedia ${item.stok} ${item.satuan}, diminta ${jumlah} ${item.satuan}.`,
        400,
      )
    }

    item.stok -= jumlah
    item.updated_at = new Date().toISOString()

    const rec: StockOutRecord = {
      id: crypto.randomUUID(),
      tanggal: input.tanggal,
      item_id: item.id,
      kode_barang: item.kode,
      nama_barang: item.nama,
      ukuran: item.ukuran,
      satuan: item.satuan,
      jumlah,
      source: 'manual',
      catatan: (input.catatan || '').trim(),
      created_by: userId,
      created_at: new Date().toISOString(),
    }
    this.state.stockOut.unshift(rec)
    return { ...rec }
  }

  async listPOs(): Promise<PurchaseOrderSummary[]> {
    return [...this.state.pos]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((po) => {
        const invoices = this.state.invoices.filter((i) => i.po_id === po.id)
        const items = this.state.poItems.filter((i) => i.po_id === po.id)
        const payments = this.state.poPayments.filter((p) => p.po_id === po.id)
        const total = items.reduce((s, x) => s + x.subtotal, 0)
        const paid = payments.reduce((s, x) => s + x.amount, 0)
        const remaining = Math.max(0, total - paid)
        return {
          id: po.id,
          po_number: po.po_number,
          customer_name: po.customer_name,
          order_date: po.order_date,
          notes: po.notes,
          delivery_address: po.delivery_address,
          delivery_lat: po.delivery_lat,
          delivery_lng: po.delivery_lng,
          created_at: po.created_at,
          invoice_count: invoices.length,
          item_line_count: items.length,
          total_amount: total,
          paid_amount: paid,
          remaining_amount: remaining,
          status: computePaymentStatus(total, paid),
        }
      })
  }

  async getPODetail(poId: string): Promise<PurchaseOrderDetail> {
    const po = this.state.pos.find((p) => p.id === poId)
    if (!po) throw new AppError('PO tidak ditemukan.', 404)

    const invList = this.state.invoices
      .filter((i) => i.po_id === poId)
      .sort((a, b) => a.sequence_no - b.sequence_no)
    const invNumberMap = new Map(invList.map((i) => [i.id, i.invoice_number]))

    const allItems = sortPOItemsAsc(
      this.state.poItems
        .filter((i) => i.po_id === poId)
        .map((i) => ({ ...i, invoice_number: invNumberMap.get(i.invoice_id) || i.invoice_number })),
    )
    const allPayments = sortPOPaymentsAsc(
      this.state.poPayments
        .filter((p) => p.po_id === poId)
        .map((p) => ({ ...p, invoice_number: invNumberMap.get(p.invoice_id) || p.invoice_number })),
    )

    const invoices: POInvoiceSummary[] = invList.map((inv) => {
      const invItems = allItems.filter((i) => i.invoice_id === inv.id)
      const invPayments = allPayments.filter((p) => p.invoice_id === inv.id)
      const total = invItems.reduce((s, x) => s + x.subtotal, 0)
      const paid = invPayments.reduce((s, x) => s + x.amount, 0)
      const remaining = Math.max(0, total - paid)
      return {
        id: inv.id,
        po_id: inv.po_id,
        invoice_number: inv.invoice_number,
        sequence_no: inv.sequence_no,
        created_at: inv.created_at,
        total_amount: total,
        paid_amount: paid,
        remaining_amount: remaining,
        status: computePaymentStatus(total, paid),
        items: invItems,
        payments: invPayments,
      }
    })

    const total = invoices.reduce((s, i) => s + i.total_amount, 0)
    const paid = invoices.reduce((s, i) => s + i.paid_amount, 0)
    const remaining = Math.max(0, total - paid)

    return {
      id: po.id,
      po_number: po.po_number,
      customer_name: po.customer_name,
      order_date: po.order_date,
      notes: po.notes,
      delivery_address: po.delivery_address,
      delivery_lat: po.delivery_lat,
      delivery_lng: po.delivery_lng,
      created_at: po.created_at,
      invoice_count: invoices.length,
      item_line_count: allItems.length,
      total_amount: total,
      paid_amount: paid,
      remaining_amount: remaining,
      status: computePaymentStatus(total, paid),
      invoices,
      items: allItems,
      payments: allPayments,
    }
  }

  private validateStockLocal(lines: Array<{ item_id: string; qty: number }>): {
    itemMap: Map<string, Item>
    requestedMap: Map<string, number>
  } {
    const requestedMap = aggregateRequestedQty(lines)
    const itemMap = new Map<string, Item>()

    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = this.state.items.find((i) => i.id === itemId)
      if (!item) throw new AppError('Salah satu barang yang dipilih tidak ditemukan.', 404)
      if (item.stok < reqQty) {
        throw new AppError(
          `Stok "${item.nama} (${item.ukuran})" tidak mencukupi (tersedia ${item.stok} ${item.satuan}, diminta ${reqQty} ${item.satuan}). Seluruh transaksi ditolak.`,
          400,
        )
      }
      itemMap.set(itemId, item)
    }

    return { itemMap, requestedMap }
  }

  async createPO(input: CreatePOInput, userId: string): Promise<PurchaseOrderDetail> {
    const customerName = (input.customer_name || '').trim()
    const orderDate = (input.order_date || '').trim()
    if (!customerName) throw new AppError('Nama pemesan wajib diisi.', 400)
    if (!orderDate) throw new AppError('Tanggal pesan wajib diisi.', 400)

    const { itemMap, requestedMap } = this.validateStockLocal(input.items)

    const computedLines = input.items.map((line) => {
      const item = itemMap.get(line.item_id)!
      const qty = Math.floor(Number(line.qty))
      return { item, qty, unit_price: item.harga, subtotal: item.harga * qty }
    })
    const grandTotal = computedLines.reduce((s, l) => s + l.subtotal, 0)

    const initialPay = Number(input.initial_payment_amount || 0)
    if (!Number.isFinite(initialPay) || initialPay < 0) {
      throw new AppError('Nominal pembayaran awal tidak valid.', 400)
    }
    if (initialPay > grandTotal) {
      throw new AppError(`Pembayaran awal tidak boleh melebihi total tagihan (Rp${grandTotal.toLocaleString('id-ID')}).`, 400)
    }
    const payDate = (input.initial_payment_date || orderDate).trim()

    // Atomic commit in memory
    this.state.poSeq += 1
    const poNumber = formatPONumber(this.state.poSeq)
    const invoiceNumber = formatInvoiceNumber(poNumber, 1)
    const now = new Date().toISOString()

    const poId = crypto.randomUUID()
    const invId = crypto.randomUUID()

    this.state.pos.push({
      id: poId,
      po_number: poNumber,
      customer_name: customerName,
      order_date: orderDate,
      notes: (input.notes || '').trim(),
      delivery_address: (input.delivery_address || '').trim(),
      delivery_lat: input.delivery_lat ?? null,
      delivery_lng: input.delivery_lng ?? null,
      created_by: userId,
      created_at: now,
    })

    this.state.invoices.push({
      id: invId,
      po_id: poId,
      invoice_number: invoiceNumber,
      sequence_no: 1,
      created_at: now,
    })

    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = itemMap.get(itemId)!
      item.stok -= reqQty
      item.updated_at = now
    }

    for (const l of computedLines) {
      this.state.poItems.push({
        id: crypto.randomUUID(),
        po_id: poId,
        invoice_id: invId,
        invoice_number: invoiceNumber,
        item_id: l.item.id,
        order_date: orderDate,
        kode_barang: l.item.kode,
        nama_barang: l.item.nama,
        ukuran: l.item.ukuran,
        satuan: l.item.satuan,
        qty: l.qty,
        unit_price: l.unit_price,
        subtotal: l.subtotal,
        created_at: now,
      })

      this.state.stockOut.unshift({
        id: crypto.randomUUID(),
        tanggal: orderDate,
        item_id: l.item.id,
        kode_barang: l.item.kode,
        nama_barang: l.item.nama,
        ukuran: l.item.ukuran,
        satuan: l.item.satuan,
        jumlah: l.qty,
        source: 'po',
        po_id: poId,
        po_number: poNumber,
        invoice_number: invoiceNumber,
        customer_name: customerName,
        catatan: `Pesanan otomatis ${poNumber} (${invoiceNumber}) — ${customerName}`,
        created_by: userId,
        created_at: now,
      })
    }

    if (initialPay > 0) {
      this.state.receiptSeq += 1
      this.state.poPayments.push({
        id: crypto.randomUUID(),
        receipt_number: formatReceiptNumber(this.state.receiptSeq),
        po_id: poId,
        invoice_id: invId,
        invoice_number: invoiceNumber,
        payment_date: payDate,
        amount: initialPay,
        remaining_after: Math.max(0, grandTotal - initialPay),
        notes: (input.initial_payment_notes || 'Pembayaran awal').trim(),
        created_by: userId,
        created_at: now,
      })
    }

    return this.getPODetail(poId)
  }

  async addPOItems(poId: string, input: AddPOItemsInput, userId: string): Promise<PurchaseOrderDetail> {
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal pesan tambahan wajib diisi.', 400)

    const po = this.state.pos.find((p) => p.id === poId)
    if (!po) throw new AppError('PO tidak ditemukan.', 404)

    const { itemMap, requestedMap } = this.validateStockLocal(input.items)

    const now = new Date().toISOString()
    let targetInv: DemoPOInvoice

    if (input.invoice_id === 'new') {
      const existingInvs = this.state.invoices.filter((i) => i.po_id === poId)
      const nextSeq = existingInvs.reduce((m, i) => Math.max(m, i.sequence_no), 0) + 1
      targetInv = {
        id: crypto.randomUUID(),
        po_id: poId,
        invoice_number: formatInvoiceNumber(po.po_number, nextSeq),
        sequence_no: nextSeq,
        created_at: now,
      }
      this.state.invoices.push(targetInv)
    } else {
      const found = this.state.invoices.find((i) => i.po_id === poId && i.id === input.invoice_id)
      if (!found) throw new AppError('Invoice tujuan tidak ditemukan pada PO ini.', 404)
      targetInv = found
    }

    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = itemMap.get(itemId)!
      item.stok -= reqQty
      item.updated_at = now
    }

    for (const line of input.items) {
      const item = itemMap.get(line.item_id)!
      const qty = Math.floor(Number(line.qty))
      this.state.poItems.push({
        id: crypto.randomUUID(),
        po_id: poId,
        invoice_id: targetInv.id,
        invoice_number: targetInv.invoice_number,
        item_id: item.id,
        order_date: orderDate,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        qty,
        unit_price: item.harga,
        subtotal: item.harga * qty,
        created_at: now,
      })

      this.state.stockOut.unshift({
        id: crypto.randomUUID(),
        tanggal: orderDate,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        jumlah: qty,
        source: 'po',
        po_id: poId,
        po_number: po.po_number,
        invoice_number: targetInv.invoice_number,
        customer_name: po.customer_name,
        catatan: `Tambahan pesanan ${po.po_number} (${targetInv.invoice_number}) — ${po.customer_name}`,
        created_by: userId,
        created_at: now,
      })
    }

    return this.getPODetail(poId)
  }

  async recordPOPayment(
    poId: string,
    input: CreatePOPaymentInput,
    userId: string,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }> {
    const paymentDate = (input.payment_date || '').trim()
    const amount = Number(input.amount)
    if (!paymentDate) throw new AppError('Tanggal bayar wajib diisi.', 400)
    if (!Number.isFinite(amount) || amount <= 0) throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)

    const detail = await this.getPODetail(poId)
    const invoice = detail.invoices.find((i) => i.id === input.invoice_id)
    if (!invoice) throw new AppError('Invoice tujuan tidak ditemukan pada PO ini.', 404)
    if (invoice.remaining_amount <= 0) {
      throw new AppError(`Invoice ${invoice.invoice_number} sudah lunas.`, 400)
    }
    if (amount > invoice.remaining_amount) {
      throw new AppError(
        `Nominal melebihi sisa tagihan invoice ${invoice.invoice_number} (maksimal Rp${invoice.remaining_amount.toLocaleString('id-ID')}).`,
        400,
      )
    }

    this.state.receiptSeq += 1
    const payment: POPaymentRecord = {
      id: crypto.randomUUID(),
      receipt_number: formatReceiptNumber(this.state.receiptSeq),
      po_id: poId,
      invoice_id: invoice.id,
      invoice_number: invoice.invoice_number,
      payment_date: paymentDate,
      amount,
      remaining_after: Math.max(0, invoice.remaining_amount - amount),
      notes: (input.notes || '').trim(),
      created_by: userId,
      created_at: new Date().toISOString(),
    }
    this.state.poPayments.push(payment)

    const updatedPo = await this.getPODetail(poId)
    return { po: updatedPo, payment }
  }

  async listStockOpnames(): Promise<StockOpnameRecord[]> {
    return [...this.state.stockOpnames].sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at),
    )
  }

  async createStockOpname(input: CreateStockOpnameInput, userId: string): Promise<StockOpnameRecord> {
    const stokFisik = Math.floor(Number(input.stok_fisik))
    if (!input.tanggal) throw new AppError('Tanggal opname wajib diisi.', 400)
    if (!input.item_id) throw new AppError('Barang wajib dipilih.', 400)
    if (!Number.isFinite(stokFisik) || stokFisik < 0) throw new AppError('Hasil hitung fisik tidak boleh negatif.', 400)

    const item = this.state.items.find((i) => i.id === input.item_id)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    const stokSistem = item.stok
    const selisih = stokFisik - stokSistem
    item.stok = stokFisik
    item.updated_at = new Date().toISOString()

    const rec: StockOpnameRecord = {
      id: crypto.randomUUID(),
      tanggal: input.tanggal,
      item_id: item.id,
      kode_barang: item.kode,
      nama_barang: item.nama,
      ukuran: item.ukuran,
      satuan: item.satuan,
      stok_sistem: stokSistem,
      stok_fisik: stokFisik,
      selisih,
      catatan: (input.catatan || '').trim(),
      created_by: userId,
      created_at: new Date().toISOString(),
    }
    this.state.stockOpnames.unshift(rec)
    return { ...rec }
  }

  async getDashboard(): Promise<DashboardSummary> {
    const [settings, items, pos, stockIn, stockOut] = await Promise.all([
      this.getSettings(),
      this.listItems(),
      this.listPOs(),
      this.listStockIn(),
      this.listStockOut(),
    ])
    const threshold = settings.low_stock_threshold
    const lowStockItems = items.filter((i) => i.stok <= threshold)
    return {
      total_item_types: items.length,
      total_stock: items.reduce((s, i) => s + i.stok, 0),
      low_stock_count: lowStockItems.length,
      low_stock_threshold: threshold,
      total_po_count: pos.length,
      po_unpaid_count: pos.filter((p) => p.status === 'Belum bayar').length,
      po_partial_count: pos.filter((p) => p.status === 'Sebagian').length,
      po_paid_count: pos.filter((p) => p.status === 'Lunas').length,
      total_po_amount: pos.reduce((s, p) => s + p.total_amount, 0),
      total_po_paid: pos.reduce((s, p) => s + p.paid_amount, 0),
      total_po_remaining: pos.reduce((s, p) => s + p.remaining_amount, 0),
      low_stock_items: lowStockItems.slice(0, 8),
      recent_pos: pos.slice(0, 6),
      recent_stock_in: stockIn.slice(0, 5),
      recent_stock_out: stockOut.slice(0, 5),
      storage_mode: this.mode,
    }
  }
}

export function createStore(env: Bindings): InventoryStore {
  if (isSupabaseConfigured(env)) {
    return new SupabaseStore(env)
  }
  return new LocalDemoStore()
}
