import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import bcrypt from 'bcryptjs'
import type {
  ActivityLogRecord,
  AppSettings,
  DashboardSummary,
  Item,
  OpnameDiffStatus,
  PaymentStatus,
  POInvoiceSummary,
  POItemRecord,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  RecipeEditEntry,
  RecipeItemRecord,
  RecipeRecord,
  RecipeType,
  SizeCategoryGroup,
  StockFlowPoint,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
  SyncModule,
  SyncVersionsMap,
  UserProfile,
  UserRole,
} from '@shared/types'
import { isSupabaseConfigured, normalizeRole, type AuthUser, type Bindings } from './env'

export class AppError extends Error {
  status: number
  details?: Record<string, unknown>
  constructor(message: string, status = 400, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.details = details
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

export interface CreateRecipeInput {
  recipe_type: RecipeType
  recipe_code?: string
  order_date: string
  notes?: string
  items: Array<{ item_id: string; qty: number }>
}

export interface UpdateRecipeInput {
  recipe_code?: string
  recipe_type?: RecipeType
  order_date: string
  notes?: string
  reason?: string
  items: Array<{ item_id: string; qty: number }>
}

export interface CreateStockInBatchInput {
  tanggal: string
  source: 'manual' | 'recipe'
  recipe_id?: string
  catatan?: string
  foto?: string
  items?: Array<{ item_id: string; jumlah: number }>
}

export interface UpdateStockInInput {
  tanggal?: string
  jumlah?: number
  catatan?: string
}

export interface CreateStockOutBatchInput {
  tanggal: string
  source: 'manual' | 'recipe'
  recipe_id?: string
  catatan?: string
  items?: Array<{ item_id: string; jumlah: number }>
}

export interface UpdateStockOutInput {
  tanggal?: string
  jumlah?: number
  catatan?: string
}

export interface CreatePOInput {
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
}

export interface UpdatePOInput {
  customer_name?: string
  order_date?: string
  notes?: string
  items?: Array<{ id: string; qty: number; unit_price: number }>
}

export interface AddPOItemsInput {
  order_date: string
  invoice_id: string | 'new'
  items: Array<{ item_id: string; qty: number; unit_price?: number }>
}

export interface CreatePOPaymentInput {
  invoice_id: string
  payment_date: string
  amount: number
  notes?: string
}

export interface UpdatePOPaymentInput {
  payment_date?: string
  amount?: number
  notes?: string
}

export interface CreateStockOpnameBatchInput {
  tanggal: string
  items: Array<{ item_id: string; stok_fisik: number; catatan?: string }>
}

export interface UpdateStockOpnameInput {
  tanggal?: string
  stok_fisik?: number
  catatan?: string
}

export interface UpdateSettingsInput {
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
}

export interface ActivityActor {
  id: string
  name: string
  email: string
  role: UserRole
}

export interface LogActivityInput {
  action: string
  module: string
  entity_id?: string | null
  entity_label?: string
  description: string
  actor: ActivityActor
}

export interface InventoryStore {
  readonly mode: 'supabase' | 'local-demo'
  findUserByEmail(email: string): Promise<UserRow | null>
  findUserById(id: string): Promise<UserProfile | null>
  listUsers(): Promise<UserProfile[]>
  createUser(
    input: { email: string; name: string; password_hash: string; role: UserRole },
    actor?: ActivityActor,
  ): Promise<UserProfile>
  updateUser(
    id: string,
    input: { name?: string; email?: string; password_hash?: string; role?: UserRole; is_active?: boolean },
    actor: ActivityActor,
  ): Promise<UserProfile>
  deleteUser(id: string, actor: ActivityActor): Promise<void>
  ensureDefaultAccounts(): Promise<void>

  getSettings(): Promise<AppSettings>
  updateSettings(input: UpdateSettingsInput, actor: ActivityActor): Promise<AppSettings>

  listItems(): Promise<Item[]>
  createItem(input: CreateItemInput, actor: ActivityActor): Promise<Item>
  updateItem(id: string, input: UpdateItemInput, actor: ActivityActor): Promise<Item>
  deleteItem(id: string, actor: ActivityActor): Promise<void>

  listRecipes(type?: RecipeType): Promise<RecipeRecord[]>
  createRecipe(input: CreateRecipeInput, actor: ActivityActor): Promise<RecipeRecord>
  updateRecipe(id: string, input: UpdateRecipeInput, actor: ActivityActor): Promise<RecipeRecord>
  cancelRecipe(id: string, actor: ActivityActor, reason?: string): Promise<RecipeRecord>
  deleteRecipe(id: string, actor: ActivityActor): Promise<void>

  listStockIn(): Promise<StockInRecord[]>
  createStockInBatch(
    input: CreateStockInBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockInRecord[]; batch_code: string }>
  updateStockIn(id: string, input: UpdateStockInInput, actor: ActivityActor): Promise<StockInRecord>
  deleteStockIn(id: string, actor: ActivityActor): Promise<void>

  listStockOut(): Promise<StockOutRecord[]>
  createStockOutBatch(
    input: CreateStockOutBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockOutRecord[]; batch_code: string }>
  updateStockOut(id: string, input: UpdateStockOutInput, actor: ActivityActor): Promise<StockOutRecord>
  deleteStockOut(id: string, actor: ActivityActor): Promise<void>

  listPOs(): Promise<PurchaseOrderSummary[]>
  getPODetail(poId: string): Promise<PurchaseOrderDetail>
  createPO(input: CreatePOInput, actor: ActivityActor): Promise<PurchaseOrderDetail>
  updatePO(poId: string, input: UpdatePOInput, actor: ActivityActor): Promise<PurchaseOrderDetail>
  deletePO(poId: string, actor: ActivityActor): Promise<void>
  addPOItems(poId: string, input: AddPOItemsInput, actor: ActivityActor): Promise<PurchaseOrderDetail>
  recordPOPayment(
    poId: string,
    input: CreatePOPaymentInput,
    actor: ActivityActor,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }>
  updatePOPayment(
    poId: string,
    paymentId: string,
    input: UpdatePOPaymentInput,
    actor: ActivityActor,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }>

  listStockOpnames(): Promise<StockOpnameRecord[]>
  createStockOpnameBatch(
    input: CreateStockOpnameBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockOpnameRecord[]; batch_code: string }>
  updateStockOpname(id: string, input: UpdateStockOpnameInput, actor: ActivityActor): Promise<StockOpnameRecord>
  deleteStockOpname(id: string, actor: ActivityActor): Promise<void>

  listActivities(limit?: number): Promise<ActivityLogRecord[]>
  getDashboard(): Promise<DashboardSummary>
  getSyncVersions(): Promise<SyncVersionsMap | null>
}

export const DEFAULT_SIZE_OPTIONS = ['S', 'M', 'L', 'XL', 'XXL', 'All Size', '1.2mm', '2mm', '3mm']
export const DEFAULT_SIZE_CATEGORIES: SizeCategoryGroup[] = [
  { name: 'Pakaian', sizes: ['S', 'M', 'L', 'XL', 'XXL', 'All Size'] },
  { name: 'Plat & Material', sizes: ['1.2mm', '2mm', '3mm', '4mm'] },
]
export const DEFAULT_UNIT_OPTIONS = ['pcs', 'lembar', 'batang', 'dus', 'kg', 'meter', 'pasang']

function sanitizeSizeCategories(input: unknown, fallbackSizes: string[]): SizeCategoryGroup[] {
  if (!Array.isArray(input) || input.length === 0) {
    if (fallbackSizes.length > 0) {
      return [{ name: 'Umum', sizes: sanitizeOptions(fallbackSizes, DEFAULT_SIZE_OPTIONS) }]
    }
    return DEFAULT_SIZE_CATEGORIES.map((c) => ({ name: c.name, sizes: [...c.sizes] }))
  }
  const groups: SizeCategoryGroup[] = []
  const seenCat = new Set<string>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const name = String((raw as { name?: unknown }).name || '').trim()
    if (!name || seenCat.has(name.toLowerCase())) continue
    seenCat.add(name.toLowerCase())
    const sizes = sanitizeOptions((raw as { sizes?: unknown }).sizes, [])
    groups.push({ name, sizes })
  }
  return groups
}

function sanitizePhotoMap(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const key = k.trim()
    const val = String(v || '').trim()
    if (key && val) out[key] = val
  }
  return out
}

export function actorFromAuth(user: AuthUser): ActivityActor {
  return {
    id: user.sub,
    name: user.name,
    email: user.email,
    role: normalizeRole(user.role),
  }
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

export function formatSeqCode(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(5, '0')}`
}

function normalizeKey(kode: string, ukuran: string): string {
  return `${kode.trim().toLowerCase()}::${ukuran.trim().toLowerCase()}`
}

function toNum(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function sanitizeOptions(input: unknown, fallback: string[]): string[] {
  if (!Array.isArray(input)) return [...fallback]
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of input) {
    const val = String(raw || '').trim()
    if (!val) continue
    const key = val.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(val)
  }
  return out
}

function computeDiffStatus(selisih: number): OpnameDiffStatus {
  if (selisih > 0) return 'surplus'
  if (selisih < 0) return 'kurang'
  return 'sesuai'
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
    throw new AppError('Minimal pilih 1 barang.', 400)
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

function parseMaxSeq(codes: Array<string | null | undefined>, prefix: string): number {
  const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i')
  let max = 0
  for (const code of codes) {
    const m = regex.exec((code || '').trim())
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max
}

function buildRecipeDiff(
  prev: { order_date: string; notes: string; items: RecipeItemRecord[] },
  next: {
    order_date: string
    notes: string
    items: Array<{ item_id: string; kode_barang: string; nama_barang: string; ukuran: string; satuan: string; qty: number }>
  },
): string[] {
  const changes: string[] = []
  if ((prev.order_date || '').slice(0, 10) !== (next.order_date || '').slice(0, 10)) {
    changes.push(`Tanggal: ${prev.order_date} → ${next.order_date}`)
  }
  if ((prev.notes || '').trim() !== (next.notes || '').trim()) {
    const fromNote = (prev.notes || '').trim() || '(kosong)'
    const toNote = (next.notes || '').trim() || '(kosong)'
    changes.push(`Catatan: "${fromNote}" → "${toNote}"`)
  }

  const prevAgg = new Map<string, { label: string; satuan: string; qty: number }>()
  for (const it of prev.items) {
    const key = it.item_id || `${it.kode_barang}::${it.ukuran}`
    const cur = prevAgg.get(key)
    if (cur) cur.qty += toNum(it.qty)
    else prevAgg.set(key, { label: `${it.nama_barang} (${it.ukuran})`, satuan: it.satuan, qty: toNum(it.qty) })
  }

  const nextAgg = new Map<string, { label: string; satuan: string; qty: number }>()
  for (const it of next.items) {
    const key = it.item_id || `${it.kode_barang}::${it.ukuran}`
    const cur = nextAgg.get(key)
    if (cur) cur.qty += toNum(it.qty)
    else nextAgg.set(key, { label: `${it.nama_barang} (${it.ukuran})`, satuan: it.satuan, qty: toNum(it.qty) })
  }

  for (const [key, before] of prevAgg.entries()) {
    const after = nextAgg.get(key)
    if (!after) {
      changes.push(`Hapus barang: ${before.label} (${before.qty} ${before.satuan})`)
    } else if (before.qty !== after.qty) {
      changes.push(`${before.label}: ${before.qty} → ${after.qty} ${after.satuan}`)
    }
  }
  for (const [key, after] of nextAgg.entries()) {
    if (!prevAgg.has(key)) {
      changes.push(`Tambah barang: ${after.label} (${after.qty} ${after.satuan})`)
    }
  }

  return changes
}

function formatRecipeEditDescription(recipeCode: string, changes: string[], reason: string): string {
  const parts = [`Mengubah resep ${recipeCode}`, `Perubahan: ${changes.join('; ')}`]
  if (reason.trim()) parts.push(`Alasan: ${reason.trim()}`)
  return parts.join(' || ')
}

function parseRecipeEditEntry(log: {
  id: string
  actor_name: string
  actor_role: string
  description: string
  created_at: string
}): RecipeEditEntry {
  const desc = log.description || ''
  let reason = ''
  let changes: string[] = []

  const segments = desc.split(' || ')
  for (const seg of segments) {
    if (seg.startsWith('Perubahan: ')) {
      changes = seg
        .slice('Perubahan: '.length)
        .split('; ')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (seg.startsWith('Alasan: ')) {
      reason = seg.slice('Alasan: '.length).trim()
    }
  }
  if (changes.length === 0 && desc) {
    changes = [desc]
  }

  return {
    id: log.id,
    edited_at: log.created_at,
    edited_by_name: log.actor_name || 'Petugas',
    edited_by_role: log.actor_role || 'administrator',
    reason,
    changes,
    description: desc,
  }
}

class SupabaseStore implements InventoryStore {
  readonly mode = 'supabase' as const
  private sb: SupabaseClient

  constructor(env: Bindings) {
    this.sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }

  private async logActivity(input: LogActivityInput): Promise<void> {
    try {
      await this.sb.from('activity_logs').insert({
        action: input.action,
        module: input.module,
        entity_id: input.entity_id || null,
        entity_label: input.entity_label || '',
        description: input.description,
        actor_id: input.actor.id || null,
        actor_name: input.actor.name,
        actor_email: input.actor.email,
        actor_role: input.actor.role,
      })
    } catch {

    }
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const { data, error } = await this.sb
      .from('users')
      .select('id, email, name, role, is_active, password_hash, created_at')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle()
    if (error) throw new AppError(`Gagal membaca akun: ${error.message}`, 500)
    if (!data) return null
    return {
      ...data,
      role: normalizeRole(data.role),
      is_active: data.is_active !== false,
    } as UserRow
  }

  async findUserById(id: string): Promise<UserProfile | null> {
    const { data, error } = await this.sb
      .from('users')
      .select('id, email, name, role, is_active, created_at')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new AppError(`Gagal membaca profil pengguna: ${error.message}`, 500)
    if (!data) return null
    return {
      ...data,
      role: normalizeRole(data.role),
      is_active: data.is_active !== false,
    } as UserProfile
  }

  async listUsers(): Promise<UserProfile[]> {
    const { data, error } = await this.sb
      .from('users')
      .select('id, email, name, role, is_active, created_at')
      .order('created_at', { ascending: true })
    if (error) throw new AppError(`Gagal memuat daftar akun: ${error.message}`, 500)
    return (data || []).map((u) => ({
      ...u,
      role: normalizeRole(u.role),
      is_active: u.is_active !== false,
    })) as UserProfile[]
  }

  async createUser(
    input: { email: string; name: string; password_hash: string; role: UserRole },
    actor?: ActivityActor,
  ): Promise<UserProfile> {
    const email = input.email.trim().toLowerCase()
    const role = normalizeRole(input.role)
    const { data, error } = await this.sb
      .from('users')
      .insert({
        email,
        name: input.name.trim(),
        password_hash: input.password_hash,
        role,
        is_active: true,
      })
      .select('id, email, name, role, is_active, created_at')
      .single()
    if (error) {
      if (error.code === '23505') throw new AppError('Email sudah terdaftar.', 409)
      throw new AppError(`Gagal mendaftarkan akun: ${error.message}`, 500)
    }
    const created: UserProfile = {
      ...data,
      role: normalizeRole(data.role),
      is_active: data.is_active !== false,
    }
    if (actor) {
      await this.logActivity({
        action: 'USER_CREATE',
        module: 'Manajemen Akun',
        entity_id: created.id,
        entity_label: created.email,
        description: `Membuat akun ${created.role === 'master' ? 'Master' : 'Administrator'} baru: ${created.name} (${created.email})`,
        actor,
      })
    }
    return created
  }

  async updateUser(
    id: string,
    input: { name?: string; email?: string; password_hash?: string; role?: UserRole; is_active?: boolean },
    actor: ActivityActor,
  ): Promise<UserProfile> {
    if (id === actor.id && input.is_active === false) {
      throw new AppError('Anda tidak dapat menonaktifkan akun yang sedang aktif dipakai.', 400)
    }
    const existing = await this.findUserById(id)
    if (!existing) throw new AppError('Akun tidak ditemukan.', 404)

    if (existing.role === 'master' && input.is_active === false) {
      const all = await this.listUsers()
      const activeMasterCount = all.filter((u) => u.role === 'master' && u.is_active !== false).length
      if (activeMasterCount <= 1) {
        throw new AppError('Minimal harus tersisa 1 akun Master aktif.', 400)
      }
    }

    const patch: Record<string, unknown> = {}
    if (input.name !== undefined) {
      const name = input.name.trim()
      if (name.length < 2) throw new AppError('Nama minimal 2 karakter.', 400)
      patch.name = name
    }
    if (input.email !== undefined) {
      const email = input.email.trim().toLowerCase()
      if (!email.includes('@')) throw new AppError('Format email tidak valid.', 400)
      patch.email = email
    }
    if (input.password_hash !== undefined) patch.password_hash = input.password_hash
    if (input.role !== undefined) patch.role = normalizeRole(input.role)
    if (input.is_active !== undefined) patch.is_active = Boolean(input.is_active)

    const { data, error } = await this.sb
      .from('users')
      .update(patch)
      .eq('id', id)
      .select('id, email, name, role, is_active, created_at')
      .maybeSingle()
    if (error) {
      if (error.code === '23505') throw new AppError('Email sudah digunakan akun lain.', 409)
      throw new AppError(`Gagal memperbarui akun: ${error.message}`, 500)
    }
    if (!data) throw new AppError('Akun tidak ditemukan.', 404)
    const updated: UserProfile = {
      ...data,
      role: normalizeRole(data.role),
      is_active: data.is_active !== false,
    }

    const onlyStatusToggle =
      input.is_active !== undefined &&
      input.name === undefined &&
      input.email === undefined &&
      input.password_hash === undefined &&
      input.role === undefined

    const desc = onlyStatusToggle
      ? updated.is_active
        ? `Mengaktifkan kembali akun ${updated.name} (${updated.email})`
        : `Menonaktifkan akun ${updated.name} (${updated.email})`
      : `Memperbarui akun ${updated.name} (${updated.email}) [${updated.role}]`

    await this.logActivity({
      action: onlyStatusToggle ? (updated.is_active ? 'USER_ACTIVATE' : 'USER_DEACTIVATE') : 'USER_UPDATE',
      module: 'Manajemen Akun',
      entity_id: updated.id,
      entity_label: updated.email,
      description: desc,
      actor,
    })
    return updated
  }

  async deleteUser(id: string, actor: ActivityActor): Promise<void> {
    if (id === actor.id) {
      throw new AppError('Anda tidak dapat menghapus akun yang sedang aktif dipakai.', 400)
    }
    const target = await this.findUserById(id)
    if (!target) throw new AppError('Akun tidak ditemukan.', 404)
    if (target.role === 'master') {
      const all = await this.listUsers()
      const masterCount = all.filter((u) => u.role === 'master').length
      if (masterCount <= 1) {
        throw new AppError('Minimal harus tersisa 1 akun Master aktif.', 400)
      }
    }
    const { error } = await this.sb.from('users').delete().eq('id', id)
    if (error) throw new AppError(`Gagal menghapus akun: ${error.message}`, 500)
    await this.logActivity({
      action: 'USER_DELETE',
      module: 'Manajemen Akun',
      entity_id: id,
      entity_label: target.email,
      description: `Menghapus akun ${target.name} (${target.email})`,
      actor,
    })
  }

  async ensureDefaultAccounts(): Promise<void> {
    const { data: existing, error } = await this.sb.from('users').select('id, email, role')
    if (error) return

    const rows = existing || []
    const hasMaster = rows.some((u) => u.role === 'master' || u.email === 'master@stokruang.id')
    const hasAdmin = rows.some((u) => u.email === 'admin@stokruang.id')

    if (!hasMaster) {
      const password_hash = await bcrypt.hash('master123', 10)
      await this.sb.from('users').insert({
        email: 'master@stokruang.id',
        name: 'Master Atasan',
        password_hash,
        role: 'master',
      })
    }

    if (!hasAdmin) {
      const password_hash = await bcrypt.hash('admin123', 10)
      await this.sb.from('users').insert({
        email: 'admin@stokruang.id',
        name: 'Administrator Gudang',
        password_hash,
        role: 'administrator',
      })
    }
  }

  private normalizeSettings(raw: Record<string, unknown>): AppSettings {
    const sizeCategories = sanitizeSizeCategories(raw.size_categories, sanitizeOptions(raw.size_options, DEFAULT_SIZE_OPTIONS))
    const flatSizes = sanitizeOptions(
      [...sizeCategories.flatMap((g) => g.sizes), ...sanitizeOptions(raw.size_options, [])],
      DEFAULT_SIZE_OPTIONS,
    )
    const rawPhotos = sanitizePhotoMap(raw.item_name_photos)
    const storeLogo = String(raw.store_logo || rawPhotos.__store_logo__ || '').trim()
    const storeTagline = String(raw.store_tagline || rawPhotos.__store_tagline__ || 'Inventori & Pesanan').trim()
    delete rawPhotos.__store_logo__
    delete rawPhotos.__store_tagline__
    delete rawPhotos.__jrcare_v4__

    return {
      id: toNum(raw.id) || 1,
      store_name: String(raw.store_name || 'Stokruang'),
      store_logo: storeLogo,
      store_tagline: storeTagline || 'Inventori & Pesanan',
      store_address: String(raw.store_address || ''),
      store_phone: String(raw.store_phone || ''),
      low_stock_threshold: toNum(raw.low_stock_threshold),
      latitude: raw.latitude != null ? Number(raw.latitude) : null,
      longitude: raw.longitude != null ? Number(raw.longitude) : null,
      size_options: flatSizes,
      size_categories: sizeCategories,
      unit_options: sanitizeOptions(raw.unit_options, DEFAULT_UNIT_OPTIONS),
      item_name_options: sanitizeOptions(raw.item_name_options, []),
      item_name_photos: rawPhotos,
      updated_at: String(raw.updated_at || new Date().toISOString()),
    }
  }

  async getSettings(): Promise<AppSettings> {
    const { data, error } = await this.sb.from('app_settings').select('*').eq('id', 1).maybeSingle()
    if (error) throw new AppError(`Gagal mengambil pengaturan: ${error.message}`, 500)
    if (data) {
      return this.normalizeSettings(data as Record<string, unknown>)
    }

    const defaults = {
      id: 1,
      store_name: 'Stokruang',
      store_address: 'Jl. Gudang Utama No. 12, Bandung',
      store_phone: '0812-3456-7890',
      low_stock_threshold: 5,
      latitude: -6.917464,
      longitude: 107.619123,
    }
    const { data: inserted, error: insErr } = await this.sb.from('app_settings').upsert(defaults).select('*').single()
    if (insErr) throw new AppError(`Gagal inisialisasi pengaturan: ${insErr.message}`, 500)
    return this.normalizeSettings(inserted as Record<string, unknown>)
  }

  async updateSettings(input: UpdateSettingsInput, actor: ActivityActor): Promise<AppSettings> {
    const { data: existingRawRow, error: existingErr } = await this.sb
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
    if (existingErr) throw new AppError(`Gagal membaca pengaturan saat ini: ${existingErr.message}`, 500)

    const current = existingRawRow
      ? this.normalizeSettings(existingRawRow as Record<string, unknown>)
      : await this.getSettings()
    const existingRawPhotos =
      existingRawRow &&
      typeof existingRawRow.item_name_photos === 'object' &&
      existingRawRow.item_name_photos !== null
        ? (existingRawRow.item_name_photos as Record<string, unknown>)
        : {}
    const isMasterActor = actor.role === 'master'

    const mergedPhotos: Record<string, unknown> = {
      ...(input.item_name_photos !== undefined
        ? sanitizePhotoMap(input.item_name_photos)
        : current.item_name_photos),
    }

    // Selalu pertahankan state blob __jrcare_v4__ agar simpan pengaturan / ganti bahasa tidak pernah menghapus data transaksi v4
    if (existingRawPhotos.__jrcare_v4__ !== undefined) {
      mergedPhotos.__jrcare_v4__ = existingRawPhotos.__jrcare_v4__
    }

    const nextLogo =
      isMasterActor && input.store_logo !== undefined
        ? input.store_logo.trim()
        : (current.store_logo || '').trim()
    const nextTagline =
      isMasterActor && input.store_tagline !== undefined
        ? input.store_tagline.trim() || 'Inventori & Pesanan'
        : (current.store_tagline || 'Inventori & Pesanan').trim()
    const nextStoreName =
      isMasterActor && input.store_name !== undefined
        ? input.store_name.trim() || 'Stokruang'
        : current.store_name || 'Stokruang'

    if (nextLogo) mergedPhotos.__store_logo__ = nextLogo
    else delete mergedPhotos.__store_logo__
    if (nextTagline) mergedPhotos.__store_tagline__ = nextTagline

    const payload: Record<string, unknown> = {
      id: 1,
      store_name: nextStoreName,
      store_address: (input.store_address ?? current.store_address).trim(),
      store_phone: (input.store_phone ?? current.store_phone).trim(),
      low_stock_threshold: Math.max(0, Math.floor(Number(input.low_stock_threshold ?? current.low_stock_threshold) || 0)),
      latitude: input.latitude !== undefined ? input.latitude : current.latitude,
      longitude: input.longitude !== undefined ? input.longitude : current.longitude,
      item_name_photos: mergedPhotos,
      updated_at: new Date().toISOString(),
    }

    if (input.size_categories !== undefined) {
      const cats = sanitizeSizeCategories(input.size_categories, [])
      payload.size_categories = cats
      payload.size_options = sanitizeOptions(cats.flatMap((c) => c.sizes), DEFAULT_SIZE_OPTIONS)
    } else if (input.size_options !== undefined) {
      payload.size_options = sanitizeOptions(input.size_options, DEFAULT_SIZE_OPTIONS)
    }
    if (input.unit_options !== undefined) {
      payload.unit_options = sanitizeOptions(input.unit_options, DEFAULT_UNIT_OPTIONS)
    }
    if (input.item_name_options !== undefined) {
      payload.item_name_options = sanitizeOptions(input.item_name_options, [])
    }

    const { data, error } = await this.sb.from('app_settings').upsert(payload).select('*').single()
    if (error) {
      if (error.message.includes('size_options') || error.message.includes('unit_options') || error.message.includes('item_name_options')) {
        throw new AppError(
          'Kolom master data belum ada di Supabase. Jalankan migrasi supabase/migrations/0002_upgrade_stokruang_v2.sql di SQL Editor.',
          500,
        )
      }
      throw new AppError(`Gagal menyimpan pengaturan: ${error.message}`, 500)
    }

    await this.logActivity({
      action: 'SETTINGS_UPDATE',
      module: 'Pengaturan',
      entity_id: '1',
      entity_label: String(payload.store_name),
      description: `Memperbarui pengaturan gudang & master data (${String(payload.store_name)})`,
      actor,
    })

    return this.normalizeSettings(data as Record<string, unknown>)
  }

  async listItems(): Promise<Item[]> {
    const { data, error } = await this.sb
      .from('items')
      .select('*')
      .order('nama', { ascending: true })
      .order('kode', { ascending: true })
      .order('ukuran', { ascending: true })
    if (error) throw new AppError(`Gagal memuat data barang: ${error.message}`, 500)
    return (data || []).map((r) => ({ ...r, harga: toNum(r.harga), stok: toNum(r.stok), stok_awal: toNum(r.stok_awal) }))
  }

  async createItem(input: CreateItemInput, actor: ActivityActor): Promise<Item> {
    const kode = input.kode.trim()
    const nama = input.nama.trim()
    const ukuran = input.ukuran.trim()
    const satuan = input.satuan.trim() || 'pcs'
    const harga = Number(input.harga)
    const stokAwal = Math.floor(Number(input.stok_awal))

    if (!kode || !nama || !ukuran) {
      throw new AppError('Kode, nama barang, dan ukuran wajib diisi.', 400)
    }
    if (!Number.isFinite(harga) || harga < 0) {
      throw new AppError('Harga barang tidak valid.', 400)
    }
    if (!Number.isFinite(stokAwal) || stokAwal < 0) {
      throw new AppError('Stok awal tidak boleh negatif.', 400)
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

    const item = { ...data, harga: toNum(data.harga), stok: toNum(data.stok), stok_awal: toNum(data.stok_awal) }
    await this.logActivity({
      action: 'ITEM_CREATE',
      module: 'Data Barang',
      entity_id: item.id,
      entity_label: `${item.kode} (${item.ukuran})`,
      description: `Menambah barang baru ${item.nama} [${item.kode} • ${item.ukuran}] dengan stok awal ${item.stok_awal} ${item.satuan}`,
      actor,
    })
    return item
  }

  async updateItem(id: string, input: UpdateItemInput, actor: ActivityActor): Promise<Item> {
    const { data: before } = await this.sb.from('items').select('*').eq('id', id).maybeSingle()
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (input.kode !== undefined) {
      const kode = input.kode.trim()
      if (!kode) throw new AppError('Kode barang tidak boleh kosong.', 400)
      patch.kode = kode
    }
    if (input.nama !== undefined) {
      const nama = input.nama.trim()
      if (!nama) throw new AppError('Nama barang tidak boleh kosong.', 400)
      patch.nama = nama
    }
    if (input.ukuran !== undefined) {
      const ukuran = input.ukuran.trim()
      if (!ukuran) throw new AppError('Ukuran barang tidak boleh kosong.', 400)
      patch.ukuran = ukuran
    }
    if (input.satuan !== undefined) {
      patch.satuan = input.satuan.trim() || 'pcs'
    }
    if (input.harga !== undefined) {
      const harga = Number(input.harga)
      if (!Number.isFinite(harga) || harga < 0) throw new AppError('Harga tidak valid.', 400)
      patch.harga = harga
    }
    if (input.foto !== undefined) {
      patch.foto = input.foto.trim()
    }

    const { data, error } = await this.sb.from('items').update(patch).eq('id', id).select('*').maybeSingle()
    if (error) {
      if (error.code === '23505') {
        throw new AppError('Kombinasi kode dan ukuran tersebut sudah digunakan barang lain.', 409)
      }
      throw new AppError(`Gagal memperbarui barang: ${error.message}`, 500)
    }
    if (!data) throw new AppError('Barang tidak ditemukan.', 404)
    const item = { ...data, harga: toNum(data.harga), stok: toNum(data.stok), stok_awal: toNum(data.stok_awal) }

    await this.logActivity({
      action: 'ITEM_UPDATE',
      module: 'Data Barang',
      entity_id: item.id,
      entity_label: `${item.kode} (${item.ukuran})`,
      description: `Mengubah data barang ${before?.nama || item.nama} → ${item.nama} (${item.ukuran}), harga Rp${item.harga.toLocaleString('id-ID')}`,
      actor,
    })
    return item
  }

  async deleteItem(id: string, actor: ActivityActor): Promise<void> {
    const { data: before } = await this.sb.from('items').select('*').eq('id', id).maybeSingle()
    const { error } = await this.sb.from('items').delete().eq('id', id)
    if (error) {
      if (error.code === '23503') {
        throw new AppError('Barang tidak dapat dihapus karena sudah tercatat pada transaksi / PO.', 409)
      }
      throw new AppError(`Gagal menghapus barang: ${error.message}`, 500)
    }
    await this.logActivity({
      action: 'ITEM_DELETE',
      module: 'Data Barang',
      entity_id: id,
      entity_label: before ? `${before.kode} (${before.ukuran})` : id,
      description: before ? `Menghapus barang ${before.nama} [${before.kode} • ${before.ukuran}]` : `Menghapus barang ${id}`,
      actor,
    })
  }

  async listRecipes(type?: RecipeType): Promise<RecipeRecord[]> {
    let q = this.sb.from('recipes').select('*').order('created_at', { ascending: false })
    if (type) q = q.eq('recipe_type', type)

    const [recipesRes, riRes, editLogsRes] = await Promise.all([
      q,
      this.sb.from('recipe_items').select('*').order('created_at', { ascending: true }),
      this.sb
        .from('activity_logs')
        .select('id, entity_id, actor_name, actor_role, description, created_at')
        .eq('action', 'RECIPE_EDIT')
        .order('created_at', { ascending: false }),
    ])

    const { data: recipes, error } = recipesRes
    if (error) {
      if (error.message.includes('recipes')) {
        throw new AppError(
          'Tabel recipes belum ada di Supabase. Jalankan supabase/migrations/0002_upgrade_stokruang_v2.sql di Supabase SQL Editor.',
          500,
        )
      }
      throw new AppError(`Gagal memuat daftar resep: ${error.message}`, 500)
    }
    if (!recipes || recipes.length === 0) return []
    if (riRes.error) throw new AppError(`Gagal memuat rincian barang resep: ${riRes.error.message}`, 500)

    const allowedIds = new Set(recipes.map((r) => r.id))
    const grouped = new Map<string, RecipeItemRecord[]>()
    for (const row of riRes.data || []) {
      if (!allowedIds.has(row.recipe_id)) continue
      const rec: RecipeItemRecord = { ...row, qty: toNum(row.qty) }
      const arr = grouped.get(row.recipe_id) || []
      arr.push(rec)
      grouped.set(row.recipe_id, arr)
    }

    const editMap = new Map<string, RecipeEditEntry[]>()
    for (const log of editLogsRes.data || []) {
      if (!log.entity_id || !allowedIds.has(log.entity_id)) continue
      const arr = editMap.get(log.entity_id) || []
      arr.push(parseRecipeEditEntry(log))
      editMap.set(log.entity_id, arr)
    }

    return recipes.map((r) => {
      const history = editMap.get(r.id) || []
      const latest = history[0] || null
      return {
        ...r,
        items: grouped.get(r.id) || [],
        is_edited: history.length > 0,
        edit_count: history.length,
        edited_by_name: latest?.edited_by_name || null,
        edited_by_role: latest?.edited_by_role || null,
        edited_at: latest?.edited_at || null,
        edit_history: history,
      }
    }) as RecipeRecord[]
  }

  private async getNextCode(table: string, col: string, prefix: string): Promise<string> {
    const { data } = await this.sb.from(table).select(col)
    const codes = ((data || []) as unknown as Array<Record<string, string | null>>).map((r) => r[col])
    return formatSeqCode(prefix, parseMaxSeq(codes, prefix) + 1)
  }

  async createRecipe(input: CreateRecipeInput, actor: ActivityActor): Promise<RecipeRecord> {
    const recipeType: RecipeType = input.recipe_type === 'out' ? 'out' : 'in'
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal resep wajib diisi.', 400)

    const requestedMap = aggregateRequestedQty(input.items)
    const itemIds = [...requestedMap.keys()]
    const { data: dbItems, error: itErr } = await this.sb.from('items').select('*').in('id', itemIds)
    if (itErr) throw new AppError(`Gagal memvalidasi daftar barang: ${itErr.message}`, 500)

    const itemMap = new Map<string, Item>()
    for (const row of dbItems || []) {
      itemMap.set(row.id, { ...row, harga: toNum(row.harga), stok: toNum(row.stok), stok_awal: toNum(row.stok_awal) })
    }
    for (const id of itemIds) {
      if (!itemMap.has(id)) throw new AppError('Salah satu barang yang dipilih tidak ditemukan.', 404)
    }

    const prefix = recipeType === 'in' ? 'RSP-IN' : 'RSP-OUT'
    const customCode = (input.recipe_code || '').trim().toUpperCase()
    const recipeCode = customCode || (await this.getNextCode('recipes', 'recipe_code', prefix))

    const { data: recipe, error: rErr } = await this.sb
      .from('recipes')
      .insert({
        recipe_code: recipeCode,
        recipe_type: recipeType,
        order_date: orderDate,
        status: 'pending',
        notes: (input.notes || '').trim(),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })
      .select('*')
      .single()

    if (rErr) {
      if (rErr.code === '23505') throw new AppError(`Kode resep "${recipeCode}" sudah digunakan.`, 409)
      throw new AppError(`Gagal membuat resep: ${rErr.message}`, 500)
    }

    const linePayloads = input.items.map((l) => {
      const it = itemMap.get(l.item_id)!
      return {
        recipe_id: recipe.id,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        qty: Math.floor(Number(l.qty)),
      }
    })

    const { data: insertedLines, error: liErr } = await this.sb.from('recipe_items').insert(linePayloads).select('*')
    if (liErr) {
      await this.sb.from('recipes').delete().eq('id', recipe.id)
      throw new AppError(`Gagal menyimpan rincian barang resep: ${liErr.message}`, 500)
    }

    const totalQty = linePayloads.reduce((s, x) => s + x.qty, 0)
    await this.logActivity({
      action: 'RECIPE_CREATE',
      module: 'Resep Atasan',
      entity_id: recipe.id,
      entity_label: recipeCode,
      description: `Membuat Resep ${recipeType === 'in' ? 'Barang Masuk' : 'Barang Keluar'} ${recipeCode} (${linePayloads.length} jenis barang, total ${totalQty} unit)`,
      actor,
    })

    return {
      ...recipe,
      items: (insertedLines || []).map((x) => ({ ...x, qty: toNum(x.qty) })),
      is_edited: false,
      edit_count: 0,
      edit_history: [],
    } as RecipeRecord
  }

  async updateRecipe(id: string, input: UpdateRecipeInput, actor: ActivityActor): Promise<RecipeRecord> {
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal resep wajib diisi.', 400)

    const { data: existing, error: exErr } = await this.sb.from('recipes').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca resep: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Resep tidak ditemukan.', 404)
    if (existing.status !== 'pending') {
      throw new AppError('Hanya resep berstatus Menunggu yang dapat diubah.', 400)
    }

    const { data: prevLineRows, error: plErr } = await this.sb
      .from('recipe_items')
      .select('*')
      .eq('recipe_id', id)
      .order('created_at', { ascending: true })
    if (plErr) throw new AppError(`Gagal memuat rincian resep sebelumnya: ${plErr.message}`, 500)
    const prevItems: RecipeItemRecord[] = (prevLineRows || []).map((x) => ({ ...x, qty: toNum(x.qty) }))

    const requestedMap = aggregateRequestedQty(input.items)
    const itemIds = [...requestedMap.keys()]
    const { data: dbItems, error: itErr } = await this.sb.from('items').select('*').in('id', itemIds)
    if (itErr) throw new AppError(`Gagal memvalidasi daftar barang: ${itErr.message}`, 500)

    const itemMap = new Map<string, Item>()
    for (const row of dbItems || []) {
      itemMap.set(row.id, { ...row, harga: toNum(row.harga), stok: toNum(row.stok), stok_awal: toNum(row.stok_awal) })
    }
    for (const itemId of itemIds) {
      if (!itemMap.has(itemId)) throw new AppError('Salah satu barang yang dipilih tidak ditemukan.', 404)
    }

    const nextNotes = (input.notes ?? existing.notes ?? '').trim()
    const nextCode =
      actor.role === 'master' && input.recipe_code !== undefined && input.recipe_code.trim()
        ? input.recipe_code.trim().toUpperCase()
        : existing.recipe_code
    const nextType: RecipeType =
      actor.role === 'master' && (input.recipe_type === 'in' || input.recipe_type === 'out')
        ? input.recipe_type
        : (existing.recipe_type as RecipeType)

    const nextPayloads = input.items.map((l) => {
      const it = itemMap.get(l.item_id)!
      return {
        recipe_id: id,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        qty: Math.floor(Number(l.qty)),
      }
    })

    const changes = buildRecipeDiff(
      { order_date: existing.order_date, notes: existing.notes || '', items: prevItems },
      { order_date: orderDate, notes: nextNotes, items: nextPayloads },
    )
    if (nextCode !== existing.recipe_code) {
      changes.unshift(`Kode Resep: ${existing.recipe_code} → ${nextCode}`)
    }
    if (nextType !== existing.recipe_type) {
      changes.unshift(
        `Jenis: ${existing.recipe_type === 'in' ? 'Barang Masuk' : 'Barang Keluar'} → ${nextType === 'in' ? 'Barang Masuk' : 'Barang Keluar'}`,
      )
    }
    const reason = (input.reason || '').trim()
    if (changes.length === 0) {
      if (reason) {
        await this.logActivity({
          action: 'RECIPE_EDIT',
          module: 'Resep Atasan',
          entity_id: id,
          entity_label: existing.recipe_code,
          description: formatRecipeEditDescription(existing.recipe_code, ['Catatan diperbarui'], reason),
          actor,
        })
      }
      const allNow = await this.listRecipes()
      return allNow.find((x) => x.id === id) || existing
    }

    const { error: upErr } = await this.sb
      .from('recipes')
      .update({
        recipe_code: nextCode,
        recipe_type: nextType,
        order_date: orderDate,
        notes: nextNotes,
      })
      .eq('id', id)
    if (upErr) {
      if (upErr.code === '23505') throw new AppError(`Kode resep "${nextCode}" sudah digunakan.`, 409)
      throw new AppError(`Gagal memperbarui resep: ${upErr.message}`, 500)
    }

    const { error: delErr } = await this.sb.from('recipe_items').delete().eq('recipe_id', id)
    if (delErr) throw new AppError(`Gagal memperbarui baris resep: ${delErr.message}`, 500)

    const { error: insErr } = await this.sb.from('recipe_items').insert(nextPayloads)
    if (insErr) throw new AppError(`Gagal menyimpan rincian resep baru: ${insErr.message}`, 500)

    await this.logActivity({
      action: 'RECIPE_EDIT',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: nextCode,
      description: formatRecipeEditDescription(nextCode, changes, reason),
      actor,
    })

    const all = await this.listRecipes()
    const updated = all.find((r) => r.id === id)
    if (!updated) throw new AppError('Resep gagal dimuat ulang setelah diperbarui.', 500)
    return updated
  }

  async cancelRecipe(id: string, actor: ActivityActor, reason?: string): Promise<RecipeRecord> {
    const { data: existing, error: exErr } = await this.sb.from('recipes').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca resep: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Resep tidak ditemukan.', 404)
    if (existing.status !== 'pending') {
      throw new AppError('Hanya resep berstatus Menunggu yang dapat dibatalkan/ditolak.', 400)
    }

    const { data: updated, error } = await this.sb
      .from('recipes')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .select('*')
      .single()
    if (error) throw new AppError(`Gagal membatalkan resep: ${error.message}`, 500)

    const { data: lines } = await this.sb.from('recipe_items').select('*').eq('recipe_id', id)

    const cleanReason = (reason || '').trim()
    const verb = actor.role === 'master' ? 'Membatalkan resep' : 'Menolak (Tidak ACC) resep'
    await this.logActivity({
      action: 'RECIPE_CANCEL',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: existing.recipe_code,
      description: cleanReason ? `${verb} ${existing.recipe_code} — Alasan: ${cleanReason}` : `${verb} ${existing.recipe_code}`,
      actor,
    })

    return { ...updated, items: (lines || []).map((x) => ({ ...x, qty: toNum(x.qty) })) } as RecipeRecord
  }

  async deleteRecipe(id: string, actor: ActivityActor): Promise<void> {
    const { data: existing } = await this.sb.from('recipes').select('*').eq('id', id).maybeSingle()
    if (!existing) throw new AppError('Resep tidak ditemukan.', 404)
    if (existing.status === 'processed') {
      throw new AppError('Resep yang sudah diproses ke stok tidak dapat dihapus.', 400)
    }
    const { error } = await this.sb.from('recipes').delete().eq('id', id)
    if (error) throw new AppError(`Gagal menghapus resep: ${error.message}`, 500)

    await this.logActivity({
      action: 'RECIPE_DELETE',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: existing.recipe_code,
      description: `Menghapus resep ${existing.recipe_code}`,
      actor,
    })
  }

  async listStockIn(): Promise<StockInRecord[]> {
    const { data, error } = await this.sb
      .from('stock_in')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new AppError(`Gagal memuat barang masuk: ${error.message}`, 500)
    return (data || []).map((r) => ({
      ...r,
      batch_code: r.batch_code || r.recipe_code || '',
      source: r.source === 'recipe' || r.source === 'resep' || Boolean(r.recipe_id || r.recipe_code) ? 'recipe' : 'manual',
      jumlah: toNum(r.jumlah),
    })) as StockInRecord[]
  }

  async createStockInBatch(
    input: CreateStockInBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockInRecord[]; batch_code: string }> {
    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal penerimaan wajib diisi.', 400)

    let batchCode = ''
    let recipe: RecipeRecord | null = null
    let linesToProcess: Array<{ item_id: string; qty: number }> = []

    if (input.source === 'recipe') {
      if (!input.recipe_id) throw new AppError('Pilih Kode Resep Atasan terlebih dahulu.', 400)
      const allRecipes = await this.listRecipes('in')
      recipe = allRecipes.find((r) => r.id === input.recipe_id) || null
      if (!recipe) throw new AppError('Resep barang masuk tidak ditemukan.', 404)
      if (recipe.status !== 'pending') {
        throw new AppError(`Resep ${recipe.recipe_code} sudah diproses atau dibatalkan.`, 400)
      }
      batchCode = recipe.recipe_code
      linesToProcess = recipe.items
        .filter((x) => Boolean(x.item_id))
        .map((x) => ({ item_id: x.item_id!, qty: x.qty }))
      if (linesToProcess.length === 0) {
        throw new AppError('Rincian barang pada resep tidak valid atau barang sudah dihapus.', 400)
      }
    } else {
      const rawItems = input.items || []
      linesToProcess = rawItems.map((x) => ({ item_id: x.item_id, qty: Math.floor(Number(x.jumlah)) }))
      aggregateRequestedQty(linesToProcess)
      batchCode = await this.getNextCode('stock_in', 'batch_code', 'BM')
    }

    const requestedMap = aggregateRequestedQty(linesToProcess)
    const itemIds = [...requestedMap.keys()]
    const { data: dbItems, error: itErr } = await this.sb.from('items').select('*').in('id', itemIds)
    if (itErr) throw new AppError(`Gagal memeriksa data barang: ${itErr.message}`, 500)

    const itemMap = new Map<string, Item>()
    for (const row of dbItems || []) {
      itemMap.set(row.id, { ...row, harga: toNum(row.harga), stok: toNum(row.stok), stok_awal: toNum(row.stok_awal) })
    }
    for (const id of itemIds) {
      if (!itemMap.has(id)) throw new AppError('Salah satu barang tidak ditemukan di inventori.', 404)
    }

    const now = new Date().toISOString()
    for (const [itemId, addQty] of requestedMap.entries()) {
      const it = itemMap.get(itemId)!
      const { error: upErr } = await this.sb
        .from('items')
        .update({ stok: it.stok + addQty, updated_at: now })
        .eq('id', itemId)
      if (upErr) throw new AppError(`Gagal memperbarui stok ${it.nama}: ${upErr.message}`, 500)
    }

    const noteText =
      (input.catatan || '').trim() ||
      (recipe ? `Penerimaan dari Resep Atasan ${recipe.recipe_code}${recipe.notes ? ' — ' + recipe.notes : ''}` : '')

    const payloads = linesToProcess.map((line) => {
      const it = itemMap.get(line.item_id)!
      return {
        batch_code: batchCode,
        tanggal,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        jumlah: line.qty,
        source: input.source,
        recipe_id: recipe?.id || null,
        recipe_code: recipe?.recipe_code || null,
        foto: (input.foto || '').trim(),
        catatan: noteText,
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      }
    })

    let insRes = await this.sb.from('stock_in').insert(payloads).select('*')
    if (insRes.error && /source_check/i.test(insRes.error.message) && input.source === 'recipe') {
      insRes = await this.sb
        .from('stock_in')
        .insert(payloads.map((p) => ({ ...p, source: 'resep' })))
        .select('*')
      if (insRes.error && /source_check/i.test(insRes.error.message)) {
        insRes = await this.sb
          .from('stock_in')
          .insert(payloads.map((p) => ({ ...p, source: 'manual' })))
          .select('*')
      }
    }
    if (insRes.error) {

      for (const [itemId] of requestedMap.entries()) {
        const it = itemMap.get(itemId)!
        await this.sb.from('items').update({ stok: it.stok, updated_at: now }).eq('id', itemId)
      }
      throw new AppError(`Gagal mencatat barang masuk: ${insRes.error.message}`, 500)
    }
    const inserted = insRes.data

    if (recipe) {
      await this.sb
        .from('recipes')
        .update({
          status: 'processed',
          processed_by: actor.id,
          processed_by_name: actor.name,
          processed_at: now,
        })
        .eq('id', recipe.id)
    }

    const totalUnit = linesToProcess.reduce((s, x) => s + x.qty, 0)
    await this.logActivity({
      action: 'STOCK_IN',
      module: 'Barang Masuk',
      entity_id: recipe?.id || inserted?.[0]?.id || null,
      entity_label: batchCode,
      description: `Mencatat Barang Masuk ${batchCode} (${input.source === 'recipe' ? 'Resep Atasan' : 'Manual'}): ${linesToProcess.length} jenis barang, total +${totalUnit} unit`,
      actor,
    })

    return {
      batch_code: batchCode,
      records: (inserted || []).map((r) => ({
        ...r,
        source: r.source === 'recipe' || r.source === 'resep' || Boolean(r.recipe_id || r.recipe_code) ? 'recipe' : 'manual',
        jumlah: toNum(r.jumlah),
      })) as StockInRecord[],
    }
  }

  async updateStockIn(id: string, input: UpdateStockInInput, actor: ActivityActor): Promise<StockInRecord> {
    const { data: existing, error: exErr } = await this.sb.from('stock_in').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca data barang masuk: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Catatan barang masuk tidak ditemukan.', 404)

    const oldJumlah = toNum(existing.jumlah)
    const nextJumlah = input.jumlah !== undefined ? Math.floor(Number(input.jumlah)) : oldJumlah
    if (!Number.isFinite(nextJumlah) || nextJumlah <= 0) {
      throw new AppError('Jumlah barang masuk harus lebih dari 0.', 400)
    }
    const nextTanggal = input.tanggal !== undefined ? input.tanggal.trim() : existing.tanggal
    if (!nextTanggal) throw new AppError('Tanggal barang masuk wajib diisi.', 400)
    const nextCatatan = input.catatan !== undefined ? input.catatan.trim() : existing.catatan || ''

    const delta = nextJumlah - oldJumlah
    const now = new Date().toISOString()
    if (delta !== 0 && existing.item_id) {
      const { data: item, error: itErr } = await this.sb.from('items').select('*').eq('id', existing.item_id).maybeSingle()
      if (itErr) throw new AppError(`Gagal membaca stok barang: ${itErr.message}`, 500)
      if (item) {
        const nextStok = toNum(item.stok) + delta
        if (nextStok < 0) {
          throw new AppError(
            `Jumlah tidak dapat dikurangi karena stok "${item.nama} (${item.ukuran})" saat ini hanya ${toNum(item.stok)} ${item.satuan}.`,
            400,
          )
        }
        const { error: upStokErr } = await this.sb.from('items').update({ stok: nextStok, updated_at: now }).eq('id', item.id)
        if (upStokErr) throw new AppError(`Gagal menyesuaikan stok barang: ${upStokErr.message}`, 500)
      }
    }

    const { data: updated, error: upErr } = await this.sb
      .from('stock_in')
      .update({ tanggal: nextTanggal, jumlah: nextJumlah, catatan: nextCatatan })
      .eq('id', id)
      .select('*')
      .single()
    if (upErr) throw new AppError(`Gagal memperbarui barang masuk: ${upErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_IN_UPDATE',
      module: 'Barang Masuk',
      entity_id: id,
      entity_label: existing.batch_code || existing.kode_barang,
      description: `Mengubah Barang Masuk ${existing.batch_code || ''} (${existing.nama_barang} ${existing.ukuran}): jumlah ${oldJumlah} → ${nextJumlah} ${existing.satuan}`,
      actor,
    })

    return {
      ...updated,
      batch_code: updated.batch_code || updated.recipe_code || '',
      source:
        updated.source === 'recipe' || updated.source === 'resep' || Boolean(updated.recipe_id || updated.recipe_code)
          ? 'recipe'
          : 'manual',
      jumlah: toNum(updated.jumlah),
    } as StockInRecord
  }

  async deleteStockIn(id: string, actor: ActivityActor): Promise<void> {
    const { data: existing, error: exErr } = await this.sb.from('stock_in').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca data barang masuk: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Catatan barang masuk tidak ditemukan.', 404)

    const oldJumlah = toNum(existing.jumlah)
    const now = new Date().toISOString()
    if (existing.item_id && oldJumlah > 0) {
      const { data: item, error: itErr } = await this.sb.from('items').select('*').eq('id', existing.item_id).maybeSingle()
      if (itErr) throw new AppError(`Gagal membaca stok barang: ${itErr.message}`, 500)
      if (item) {
        const nextStok = toNum(item.stok) - oldJumlah
        if (nextStok < 0) {
          throw new AppError(
            `Catatan barang masuk tidak dapat dihapus karena stok "${item.nama} (${item.ukuran})" saat ini (${toNum(item.stok)} ${item.satuan}) lebih kecil dari jumlah masuk (${oldJumlah} ${item.satuan}).`,
            400,
          )
        }
        const { error: upErr } = await this.sb.from('items').update({ stok: nextStok, updated_at: now }).eq('id', item.id)
        if (upErr) throw new AppError(`Gagal mengurangi stok barang: ${upErr.message}`, 500)
      }
    }

    const { error: delErr } = await this.sb.from('stock_in').delete().eq('id', id)
    if (delErr) throw new AppError(`Gagal menghapus catatan barang masuk: ${delErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_IN_DELETE',
      module: 'Barang Masuk',
      entity_id: id,
      entity_label: existing.batch_code || existing.kode_barang,
      description: `Menghapus Barang Masuk ${existing.batch_code || ''} (${existing.nama_barang} ${existing.ukuran}, -${oldJumlah} ${existing.satuan})`,
      actor,
    })
  }

  async listStockOut(): Promise<StockOutRecord[]> {
    const { data, error } = await this.sb
      .from('stock_out')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new AppError(`Gagal memuat barang keluar: ${error.message}`, 500)
    return (data || []).map((r) => {
      const normalizedSource =
        r.source === 'po' || Boolean(r.po_id || r.po_number)
          ? 'po'
          : r.source === 'recipe' || r.source === 'resep' || Boolean(r.recipe_id || r.recipe_code)
            ? 'recipe'
            : 'manual'
      return {
        ...r,
        source: normalizedSource,
        batch_code: r.batch_code || r.po_number || r.recipe_code || '',
        jumlah: toNum(r.jumlah),
      }
    }) as StockOutRecord[]
  }

  async createStockOutBatch(
    input: CreateStockOutBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockOutRecord[]; batch_code: string }> {
    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal pengeluaran wajib diisi.', 400)

    let batchCode = ''
    let recipe: RecipeRecord | null = null
    let linesToProcess: Array<{ item_id: string; qty: number }> = []

    if (input.source === 'recipe') {
      if (!input.recipe_id) throw new AppError('Pilih Kode Resep Atasan terlebih dahulu.', 400)
      const allRecipes = await this.listRecipes('out')
      recipe = allRecipes.find((r) => r.id === input.recipe_id) || null
      if (!recipe) throw new AppError('Resep barang keluar tidak ditemukan.', 404)
      if (recipe.status !== 'pending') {
        throw new AppError(`Resep ${recipe.recipe_code} sudah diproses atau dibatalkan.`, 400)
      }
      batchCode = recipe.recipe_code
      linesToProcess = recipe.items
        .filter((x) => Boolean(x.item_id))
        .map((x) => ({ item_id: x.item_id!, qty: x.qty }))
      if (linesToProcess.length === 0) {
        throw new AppError('Rincian barang pada resep tidak valid.', 400)
      }
    } else {
      const rawItems = input.items || []
      linesToProcess = rawItems.map((x) => ({ item_id: x.item_id, qty: Math.floor(Number(x.jumlah)) }))
      aggregateRequestedQty(linesToProcess)
      batchCode = await this.getNextCode('stock_out', 'batch_code', 'BK')
    }

    const { itemMap, requestedMap } = await this.validateAndFetchItemsForOrder(linesToProcess)

    const now = new Date().toISOString()
    for (const [itemId, deductQty] of requestedMap.entries()) {
      const it = itemMap.get(itemId)!
      const { error: upErr } = await this.sb
        .from('items')
        .update({ stok: it.stok - deductQty, updated_at: now })
        .eq('id', itemId)
      if (upErr) throw new AppError(`Gagal memperbarui stok ${it.nama}: ${upErr.message}`, 500)
    }

    const noteText =
      (input.catatan || '').trim() ||
      (recipe ? `Pengeluaran dari Resep Atasan ${recipe.recipe_code}${recipe.notes ? ' — ' + recipe.notes : ''}` : '')

    const payloads = linesToProcess.map((line) => {
      const it = itemMap.get(line.item_id)!
      return {
        batch_code: batchCode,
        tanggal,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        jumlah: line.qty,
        source: input.source,
        recipe_id: recipe?.id || null,
        recipe_code: recipe?.recipe_code || null,
        catatan: noteText,
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      }
    })

    let insRes = await this.sb.from('stock_out').insert(payloads).select('*')
    if (insRes.error && /source_check/i.test(insRes.error.message) && input.source === 'recipe') {
      insRes = await this.sb
        .from('stock_out')
        .insert(payloads.map((p) => ({ ...p, source: 'resep' })))
        .select('*')
      if (insRes.error && /source_check/i.test(insRes.error.message)) {
        insRes = await this.sb
          .from('stock_out')
          .insert(payloads.map((p) => ({ ...p, source: 'manual' })))
          .select('*')
      }
    }
    if (insRes.error) {

      for (const [itemId] of requestedMap.entries()) {
        const it = itemMap.get(itemId)!
        await this.sb.from('items').update({ stok: it.stok, updated_at: now }).eq('id', itemId)
      }
      throw new AppError(`Gagal mencatat barang keluar: ${insRes.error.message}`, 500)
    }
    const inserted = insRes.data

    if (recipe) {
      await this.sb
        .from('recipes')
        .update({
          status: 'processed',
          processed_by: actor.id,
          processed_by_name: actor.name,
          processed_at: now,
        })
        .eq('id', recipe.id)
    }

    const totalUnit = linesToProcess.reduce((s, x) => s + x.qty, 0)
    await this.logActivity({
      action: 'STOCK_OUT',
      module: 'Barang Keluar',
      entity_id: recipe?.id || inserted?.[0]?.id || null,
      entity_label: batchCode,
      description: `Mencatat Barang Keluar ${batchCode} (${input.source === 'recipe' ? 'Resep Atasan' : 'Manual di luar PO'}): ${linesToProcess.length} jenis barang, total -${totalUnit} unit`,
      actor,
    })

    return {
      batch_code: batchCode,
      records: (inserted || []).map((r) => ({
        ...r,
        source:
          r.source === 'po' || Boolean(r.po_id || r.po_number)
            ? 'po'
            : r.source === 'recipe' || r.source === 'resep' || Boolean(r.recipe_id || r.recipe_code)
              ? 'recipe'
              : 'manual',
        jumlah: toNum(r.jumlah),
      })) as StockOutRecord[],
    }
  }

  async updateStockOut(id: string, input: UpdateStockOutInput, actor: ActivityActor): Promise<StockOutRecord> {
    const { data: existing, error: exErr } = await this.sb.from('stock_out').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca data barang keluar: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Catatan barang keluar tidak ditemukan.', 404)
    if (existing.source === 'po' || existing.po_id) {
      throw new AppError('Barang keluar dari Pesanan / PO hanya dapat diubah melalui menu Pesanan / PO.', 400)
    }

    const oldJumlah = toNum(existing.jumlah)
    const nextJumlah = input.jumlah !== undefined ? Math.floor(Number(input.jumlah)) : oldJumlah
    if (!Number.isFinite(nextJumlah) || nextJumlah <= 0) {
      throw new AppError('Jumlah barang keluar harus lebih dari 0.', 400)
    }
    const nextTanggal = input.tanggal !== undefined ? input.tanggal.trim() : existing.tanggal
    if (!nextTanggal) throw new AppError('Tanggal pengeluaran wajib diisi.', 400)
    const nextCatatan = input.catatan !== undefined ? input.catatan.trim() : existing.catatan || ''

    const delta = nextJumlah - oldJumlah
    const now = new Date().toISOString()
    if (delta !== 0 && existing.item_id) {
      const { data: item, error: itErr } = await this.sb.from('items').select('*').eq('id', existing.item_id).maybeSingle()
      if (itErr) throw new AppError(`Gagal membaca stok barang: ${itErr.message}`, 500)
      if (item) {
        const nextStok = toNum(item.stok) - delta
        if (nextStok < 0) {
          throw new AppError(
            `Stok "${item.nama} (${item.ukuran})" tidak mencukupi. Tersedia ${toNum(item.stok)} ${item.satuan}, tambahan keluar ${delta} ${item.satuan}.`,
            400,
          )
        }
        const { error: upStokErr } = await this.sb.from('items').update({ stok: nextStok, updated_at: now }).eq('id', item.id)
        if (upStokErr) throw new AppError(`Gagal menyesuaikan stok barang: ${upStokErr.message}`, 500)
      }
    }

    const { data: updated, error: upErr } = await this.sb
      .from('stock_out')
      .update({ tanggal: nextTanggal, jumlah: nextJumlah, catatan: nextCatatan })
      .eq('id', id)
      .select('*')
      .single()
    if (upErr) throw new AppError(`Gagal memperbarui barang keluar: ${upErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_OUT_UPDATE',
      module: 'Barang Keluar',
      entity_id: id,
      entity_label: existing.batch_code || existing.kode_barang,
      description: `Mengubah Barang Keluar ${existing.batch_code || ''} (${existing.nama_barang} ${existing.ukuran}): jumlah ${oldJumlah} → ${nextJumlah} ${existing.satuan}`,
      actor,
    })

    return {
      ...updated,
      source:
        updated.source === 'po' || Boolean(updated.po_id || updated.po_number)
          ? 'po'
          : updated.source === 'recipe' || updated.source === 'resep' || Boolean(updated.recipe_id || updated.recipe_code)
            ? 'recipe'
            : 'manual',
      batch_code: updated.batch_code || updated.po_number || updated.recipe_code || '',
      jumlah: toNum(updated.jumlah),
    } as StockOutRecord
  }

  async deleteStockOut(id: string, actor: ActivityActor): Promise<void> {
    const { data: existing, error: exErr } = await this.sb.from('stock_out').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca data barang keluar: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Catatan barang keluar tidak ditemukan.', 404)
    if (existing.source === 'po' || existing.po_id) {
      throw new AppError('Barang keluar dari Pesanan / PO hanya dapat dihapus melalui menu Pesanan / PO.', 400)
    }

    const oldJumlah = toNum(existing.jumlah)
    const now = new Date().toISOString()
    if (existing.item_id && oldJumlah > 0) {
      const { data: item, error: itErr } = await this.sb.from('items').select('*').eq('id', existing.item_id).maybeSingle()
      if (itErr) throw new AppError(`Gagal membaca stok barang: ${itErr.message}`, 500)
      if (item) {
        const nextStok = toNum(item.stok) + oldJumlah
        const { error: upErr } = await this.sb.from('items').update({ stok: nextStok, updated_at: now }).eq('id', item.id)
        if (upErr) throw new AppError(`Gagal mengembalikan stok barang: ${upErr.message}`, 500)
      }
    }

    const { error: delErr } = await this.sb.from('stock_out').delete().eq('id', id)
    if (delErr) throw new AppError(`Gagal menghapus catatan barang keluar: ${delErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_OUT_DELETE',
      module: 'Barang Keluar',
      entity_id: id,
      entity_label: existing.batch_code || existing.kode_barang,
      description: `Menghapus Barang Keluar ${existing.batch_code || ''} (${existing.nama_barang} ${existing.ukuran}, stok dikembalikan +${oldJumlah} ${existing.satuan})`,
      actor,
    })
  }

  private async getNextPONumber(): Promise<string> {
    const { data, error } = await this.sb.from('purchase_orders').select('po_number')
    if (error) throw new AppError(`Gagal membaca nomor PO: ${error.message}`, 500)
    const max = parseMaxSeq((data || []).map((r) => r.po_number), 'PO')
    return formatPONumber(max + 1)
  }

  private async getNextReceiptNumber(): Promise<string> {
    const { data, error } = await this.sb.from('po_payments').select('receipt_number')
    if (error) throw new AppError(`Gagal membaca nomor kwitansi: ${error.message}`, 500)
    const max = parseMaxSeq((data || []).map((r) => r.receipt_number), 'KWT')
    return formatReceiptNumber(max + 1)
  }

  async listPOs(): Promise<PurchaseOrderSummary[]> {
    const [posRes, invRes, itemsRes, payRes] = await Promise.all([
      this.sb.from('purchase_orders').select('*').order('created_at', { ascending: false }),
      this.sb.from('po_invoices').select('id, po_id'),
      this.sb.from('po_items').select('id, po_id, item_id, subtotal'),
      this.sb.from('po_payments').select('id, po_id, amount'),
    ])
    if (posRes.error) throw new AppError(`Gagal memuat daftar PO: ${posRes.error.message}`, 500)
    if (invRes.error) throw new AppError(`Gagal memuat invoice PO: ${invRes.error.message}`, 500)
    if (itemsRes.error) throw new AppError(`Gagal memuat barang PO: ${itemsRes.error.message}`, 500)
    if (payRes.error) throw new AppError(`Gagal memuat pembayaran PO: ${payRes.error.message}`, 500)

    const invCountMap = new Map<string, number>()
    for (const inv of invRes.data || []) {
      invCountMap.set(inv.po_id, (invCountMap.get(inv.po_id) ?? 0) + 1)
    }

    const totalMap = new Map<string, number>()
    const lineCountMap = new Map<string, number>()
    const itemIdsMap = new Map<string, string[]>()
    for (const line of itemsRes.data || []) {
      totalMap.set(line.po_id, (totalMap.get(line.po_id) ?? 0) + toNum(line.subtotal))
      lineCountMap.set(line.po_id, (lineCountMap.get(line.po_id) ?? 0) + 1)
      if (line.item_id) {
        const arr = itemIdsMap.get(line.po_id) || []
        if (!arr.includes(line.item_id)) arr.push(line.item_id)
        itemIdsMap.set(line.po_id, arr)
      }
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
        created_by_name: po.created_by_name || '',
        created_by_role: po.created_by_role || '',
        created_at: po.created_at,
        invoice_count: invCountMap.get(po.id) ?? 0,
        item_line_count: lineCountMap.get(po.id) ?? 0,
        item_ids: itemIdsMap.get(po.id) || [],
        total_amount: total,
        paid_amount: paid,
        remaining_amount: remaining,
        status: computePaymentStatus(total, paid),
      }
    })
  }

  async getPODetail(poId: string): Promise<PurchaseOrderDetail> {
    const [poRes, invRes, itemsRes, payRes] = await Promise.all([
      this.sb.from('purchase_orders').select('*').eq('id', poId).maybeSingle(),
      this.sb.from('po_invoices').select('*').eq('po_id', poId).order('sequence_no', { ascending: true }),
      this.sb.from('po_items').select('*').eq('po_id', poId),
      this.sb.from('po_payments').select('*').eq('po_id', poId),
    ])

    if (poRes.error) throw new AppError(`Gagal memuat PO: ${poRes.error.message}`, 500)
    if (!poRes.data) throw new AppError('PO tidak ditemukan.', 404)
    if (invRes.error) throw new AppError(`Gagal memuat daftar invoice: ${invRes.error.message}`, 500)
    if (itemsRes.error) throw new AppError(`Gagal memuat barang PO: ${itemsRes.error.message}`, 500)
    if (payRes.error) throw new AppError(`Gagal memuat pembayaran PO: ${payRes.error.message}`, 500)

    const invNumberMap = new Map<string, string>()
    for (const inv of invRes.data || []) {
      invNumberMap.set(inv.id, inv.invoice_number)
    }

    const allItems: POItemRecord[] = sortPOItemsAsc(
      (itemsRes.data || []).map((row) => ({
        id: row.id,
        po_id: row.po_id,
        invoice_id: row.invoice_id,
        invoice_number: invNumberMap.get(row.invoice_id) || '-',
        item_id: row.item_id,
        order_date: row.order_date,
        kode_barang: row.kode_barang,
        nama_barang: row.nama_barang,
        ukuran: row.ukuran,
        satuan: row.satuan,
        qty: toNum(row.qty),
        unit_price: toNum(row.unit_price),
        subtotal: toNum(row.subtotal),
        created_at: row.created_at,
      })),
    )

    const allPayments: POPaymentRecord[] = sortPOPaymentsAsc(
      (payRes.data || []).map((row) => ({
        id: row.id,
        receipt_number: row.receipt_number,
        po_id: row.po_id,
        invoice_id: row.invoice_id,
        invoice_number: invNumberMap.get(row.invoice_id) || '-',
        payment_date: row.payment_date,
        amount: toNum(row.amount),
        remaining_after: toNum(row.remaining_after),
        notes: row.notes || '',
        created_by: row.created_by,
        created_by_name: row.created_by_name || '',
        created_by_role: row.created_by_role || '',
        created_at: row.created_at,
      })),
    )

    const invoices: POInvoiceSummary[] = (invRes.data || []).map((inv) => {
      const invItems = allItems.filter((x) => x.invoice_id === inv.id)
      const invPayments = allPayments.filter((x) => x.invoice_id === inv.id)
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

    const po = poRes.data
    const totalAmount = invoices.reduce((s, i) => s + i.total_amount, 0)
    const paidAmount = invoices.reduce((s, i) => s + i.paid_amount, 0)
    const remainingAmount = Math.max(0, totalAmount - paidAmount)

    return {
      id: po.id,
      po_number: po.po_number,
      customer_name: po.customer_name,
      order_date: po.order_date,
      notes: po.notes || '',
      delivery_address: po.delivery_address || '',
      delivery_lat: po.delivery_lat ?? null,
      delivery_lng: po.delivery_lng ?? null,
      created_by_name: po.created_by_name || '',
      created_by_role: po.created_by_role || '',
      created_at: po.created_at,
      invoice_count: invoices.length,
      item_line_count: allItems.length,
      total_amount: totalAmount,
      paid_amount: paidAmount,
      remaining_amount: remainingAmount,
      status: computePaymentStatus(totalAmount, paidAmount),
      invoices,
      items: allItems,
      payments: allPayments,
    }
  }

  private async validateAndFetchItemsForOrder(
    lines: Array<{ item_id: string; qty: number }>,
  ): Promise<{ itemMap: Map<string, Item>; requestedMap: Map<string, number> }> {
    const requestedMap = aggregateRequestedQty(lines)
    const ids = [...requestedMap.keys()]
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

    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = itemMap.get(itemId)
      if (!item) throw new AppError('Salah satu barang tidak ditemukan.', 404)
      if (item.stok < reqQty) {
        throw new AppError(
          `Stok tidak mencukupi untuk "${item.nama} (${item.ukuran})" [${item.kode}]. Tersedia ${item.stok} ${item.satuan}, diminta ${reqQty} ${item.satuan}. Transaksi dibatalkan.`,
          400,
        )
      }
    }

    return { itemMap, requestedMap }
  }

  async createPO(input: CreatePOInput, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const customerName = (input.customer_name || '').trim()
    const orderDate = (input.order_date || '').trim()
    if (!customerName) throw new AppError('Nama pemesan wajib diisi.', 400)
    if (!orderDate) throw new AppError('Tanggal pesan wajib diisi.', 400)

    const { itemMap, requestedMap } = await this.validateAndFetchItemsForOrder(input.items)

    const linePayloads = input.items.map((l) => {
      const item = itemMap.get(l.item_id)!
      const qty = Math.floor(Number(l.qty))
      const rawPrice = l.unit_price !== undefined ? Number(l.unit_price) : item.harga
      const unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : item.harga
      return { item, qty, unit_price: unitPrice, subtotal: unitPrice * qty }
    })
    const grandTotal = linePayloads.reduce((s, x) => s + x.subtotal, 0)

    const initialPay = Number(input.initial_payment_amount || 0)
    if (!Number.isFinite(initialPay) || initialPay < 0) {
      throw new AppError('Nominal pembayaran awal tidak valid.', 400)
    }
    if (initialPay > grandTotal) {
      throw new AppError(
        `Pembayaran awal (Rp${initialPay.toLocaleString('id-ID')}) melebihi total tagihan (Rp${grandTotal.toLocaleString('id-ID')}).`,
        400,
      )
    }

    const poNumber = await this.getNextPONumber()
    const invoiceNumber = formatInvoiceNumber(poNumber, 1)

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
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })
      .select('*')
      .single()
    if (poErr) throw new AppError(`Gagal membuat PO: ${poErr.message}`, 500)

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

    const now = new Date().toISOString()
    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = itemMap.get(itemId)!
      const { error: stErr } = await this.sb
        .from('items')
        .update({ stok: item.stok - reqQty, updated_at: now })
        .eq('id', itemId)
      if (stErr) throw new AppError(`Gagal memotong stok barang: ${stErr.message}`, 500)
    }

    const { error: piErr } = await this.sb.from('po_items').insert(
      linePayloads.map((lp) => ({
        po_id: po.id,
        invoice_id: invoice.id,
        item_id: lp.item.id,
        order_date: orderDate,
        kode_barang: lp.item.kode,
        nama_barang: lp.item.nama,
        ukuran: lp.item.ukuran,
        satuan: lp.item.satuan,
        qty: lp.qty,
        unit_price: lp.unit_price,
        subtotal: lp.subtotal,
      })),
    )
    if (piErr) throw new AppError(`Gagal menyimpan item PO: ${piErr.message}`, 500)

    const { error: soErr } = await this.sb.from('stock_out').insert(
      linePayloads.map((lp) => ({
        batch_code: poNumber,
        tanggal: orderDate,
        item_id: lp.item.id,
        kode_barang: lp.item.kode,
        nama_barang: lp.item.nama,
        ukuran: lp.item.ukuran,
        satuan: lp.item.satuan,
        jumlah: lp.qty,
        source: 'po',
        po_id: po.id,
        po_number: poNumber,
        invoice_number: invoiceNumber,
        customer_name: customerName,
        catatan: `Pesanan otomatis ${poNumber} (${invoiceNumber}) — ${customerName}`,
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })),
    )
    if (soErr) throw new AppError(`Gagal mencatat barang keluar PO: ${soErr.message}`, 500)

    if (initialPay > 0) {
      const receiptNumber = await this.getNextReceiptNumber()
      const { error: payErr } = await this.sb.from('po_payments').insert({
        receipt_number: receiptNumber,
        po_id: po.id,
        invoice_id: invoice.id,
        payment_date: (input.initial_payment_date || orderDate).trim(),
        amount: initialPay,
        remaining_after: Math.max(0, grandTotal - initialPay),
        notes: (input.initial_payment_notes || 'Pembayaran awal').trim(),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })
      if (payErr) throw new AppError(`Gagal menyimpan pembayaran awal: ${payErr.message}`, 500)
    }

    await this.logActivity({
      action: 'PO_CREATE',
      module: 'Pesanan / PO',
      entity_id: po.id,
      entity_label: poNumber,
      description: `Membuat ${poNumber} untuk ${customerName} (${linePayloads.length} baris, total Rp${grandTotal.toLocaleString('id-ID')}${initialPay > 0 ? `, DP Rp${initialPay.toLocaleString('id-ID')}` : ''})`,
      actor,
    })

    return this.getPODetail(po.id)
  }

  async updatePO(poId: string, input: UpdatePOInput, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const detail = await this.getPODetail(poId)
    const nextCustomer = input.customer_name !== undefined ? input.customer_name.trim() : detail.customer_name
    const nextOrderDate = input.order_date !== undefined ? input.order_date.trim() : detail.order_date
    const nextNotes = input.notes !== undefined ? input.notes.trim() : detail.notes
    if (!nextCustomer) throw new AppError('Nama pemesan wajib diisi.', 400)
    if (!nextOrderDate) throw new AppError('Tanggal pesan wajib diisi.', 400)

    const now = new Date().toISOString()

    const itemChanges: Array<{ line: POItemRecord; newQty: number; newUnitPrice: number }> = []
    if (Array.isArray(input.items) && input.items.length > 0) {
      const lineMap = new Map<string, POItemRecord>()
      for (const l of detail.items) lineMap.set(l.id, l)

      const stockDeltaMap = new Map<string, number>()
      const nextLineState = new Map<string, { qty: number; unit_price: number; subtotal: number }>()
      for (const l of detail.items) {
        nextLineState.set(l.id, { qty: l.qty, unit_price: l.unit_price, subtotal: l.subtotal })
      }

      for (const patchLine of input.items) {
        const existingLine = lineMap.get(patchLine.id)
        if (!existingLine) throw new AppError('Salah satu baris barang PO tidak ditemukan.', 404)
        const newQty = Math.floor(Number(patchLine.qty))
        const newUnitPrice = Number(patchLine.unit_price)
        if (!Number.isFinite(newQty) || newQty <= 0) {
          throw new AppError(`Jumlah "${existingLine.nama_barang}" harus lebih dari 0.`, 400)
        }
        if (!Number.isFinite(newUnitPrice) || newUnitPrice < 0) {
          throw new AppError(`Harga "${existingLine.nama_barang}" tidak valid.`, 400)
        }
        if (newQty !== existingLine.qty || newUnitPrice !== existingLine.unit_price) {
          itemChanges.push({ line: existingLine, newQty, newUnitPrice })
          nextLineState.set(existingLine.id, {
            qty: newQty,
            unit_price: newUnitPrice,
            subtotal: newQty * newUnitPrice,
          })
          const delta = newQty - existingLine.qty
          if (delta !== 0 && existingLine.item_id) {
            stockDeltaMap.set(existingLine.item_id, (stockDeltaMap.get(existingLine.item_id) ?? 0) + delta)
          }
        }
      }

      for (const inv of detail.invoices) {
        const nextInvTotal = inv.items.reduce((s, l) => s + (nextLineState.get(l.id)?.subtotal ?? l.subtotal), 0)
        if (nextInvTotal < inv.paid_amount) {
          throw new AppError(
            `Total tagihan ${inv.invoice_number} (Rp. ${nextInvTotal.toLocaleString('id-ID')}) tidak boleh lebih kecil dari pembayaran yang sudah diterima (Rp. ${inv.paid_amount.toLocaleString('id-ID')}).`,
            400,
          )
        }
      }

      const affectedIds = [...stockDeltaMap.keys()]
      if (affectedIds.length > 0) {
        const { data: dbItems, error: itErr } = await this.sb.from('items').select('*').in('id', affectedIds)
        if (itErr) throw new AppError(`Gagal memeriksa stok barang: ${itErr.message}`, 500)
        const itemMap = new Map<string, Item>()
        for (const r of dbItems || []) {
          itemMap.set(r.id, { ...r, harga: toNum(r.harga), stok: toNum(r.stok), stok_awal: toNum(r.stok_awal) })
        }
        for (const [itemId, delta] of stockDeltaMap.entries()) {
          const it = itemMap.get(itemId)
          if (!it) continue
          if (delta > 0 && it.stok < delta) {
            throw new AppError(
              `Stok "${it.nama} (${it.ukuran})" tidak mencukupi. Tersedia ${it.stok} ${it.satuan}, dibutuhkan tambahan ${delta} ${it.satuan}.`,
              400,
            )
          }
        }

        for (const [itemId, delta] of stockDeltaMap.entries()) {
          const it = itemMap.get(itemId)
          if (!it) continue
          const { error: stErr } = await this.sb
            .from('items')
            .update({ stok: Math.max(0, it.stok - delta), updated_at: now })
            .eq('id', itemId)
          if (stErr) throw new AppError(`Gagal menyesuaikan stok ${it.nama}: ${stErr.message}`, 500)
        }
      }

      for (const ch of itemChanges) {
        const nextSubtotal = ch.newQty * ch.newUnitPrice
        const { error: piErr } = await this.sb
          .from('po_items')
          .update({ qty: ch.newQty, unit_price: ch.newUnitPrice, subtotal: nextSubtotal })
          .eq('id', ch.line.id)
        if (piErr) throw new AppError(`Gagal memperbarui item PO: ${piErr.message}`, 500)

        if (ch.newQty !== ch.line.qty && ch.line.item_id) {
          const { data: soRows } = await this.sb
            .from('stock_out')
            .select('id, jumlah')
            .eq('po_id', poId)
            .eq('item_id', ch.line.item_id)
            .eq('invoice_number', ch.line.invoice_number)
            .limit(1)
          if (soRows && soRows[0]) {
            await this.sb
              .from('stock_out')
              .update({ jumlah: Math.max(1, toNum(soRows[0].jumlah) + (ch.newQty - ch.line.qty)) })
              .eq('id', soRows[0].id)
          }
        }
      }
    }

    const { error: poErr } = await this.sb
      .from('purchase_orders')
      .update({ customer_name: nextCustomer, order_date: nextOrderDate, notes: nextNotes })
      .eq('id', poId)
    if (poErr) throw new AppError(`Gagal memperbarui PO: ${poErr.message}`, 500)

    if (nextCustomer !== detail.customer_name) {
      await this.sb.from('stock_out').update({ customer_name: nextCustomer }).eq('po_id', poId)
    }

    await this.logActivity({
      action: 'PO_UPDATE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: detail.po_number,
      description: `Mengubah ${detail.po_number} (${nextCustomer})${itemChanges.length ? `, ${itemChanges.length} baris barang diperbarui` : ''}`,
      actor,
    })

    return this.getPODetail(poId)
  }

  async deletePO(poId: string, actor: ActivityActor): Promise<void> {
    const detail = await this.getPODetail(poId)
    const now = new Date().toISOString()

    const restoreMap = new Map<string, number>()
    for (const line of detail.items) {
      if (line.item_id && line.qty > 0) {
        restoreMap.set(line.item_id, (restoreMap.get(line.item_id) ?? 0) + line.qty)
      }
    }
    const itemIds = [...restoreMap.keys()]
    if (itemIds.length > 0) {
      const { data: dbItems } = await this.sb.from('items').select('id, stok').in('id', itemIds)
      for (const row of dbItems || []) {
        const addQty = restoreMap.get(row.id) ?? 0
        if (addQty > 0) {
          await this.sb
            .from('items')
            .update({ stok: toNum(row.stok) + addQty, updated_at: now })
            .eq('id', row.id)
        }
      }
    }

    await this.sb.from('stock_out').delete().eq('po_id', poId)

    const { error: delErr } = await this.sb.from('purchase_orders').delete().eq('id', poId)
    if (delErr) throw new AppError(`Gagal menghapus PO: ${delErr.message}`, 500)

    await this.logActivity({
      action: 'PO_DELETE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: detail.po_number,
      description: `Menghapus ${detail.po_number} (${detail.customer_name}) dan mengembalikan stok ${detail.items.length} baris barang`,
      actor,
    })
  }

  async addPOItems(poId: string, input: AddPOItemsInput, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal pesan tambahan wajib diisi.', 400)

    const detail = await this.getPODetail(poId)
    const { itemMap, requestedMap } = await this.validateAndFetchItemsForOrder(input.items)

    let targetInvoiceId = ''
    let targetInvoiceNumber = ''

    if (input.invoice_id === 'new') {
      const nextSeq = detail.invoices.reduce((m, inv) => Math.max(m, inv.sequence_no), 0) + 1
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
    } else {
      const found = detail.invoices.find((inv) => inv.id === input.invoice_id)
      if (!found) throw new AppError('Invoice tujuan tidak ditemukan pada PO ini.', 404)
      targetInvoiceId = found.id
      targetInvoiceNumber = found.invoice_number
    }

    const now = new Date().toISOString()
    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = itemMap.get(itemId)!
      const { error: stErr } = await this.sb
        .from('items')
        .update({ stok: item.stok - reqQty, updated_at: now })
        .eq('id', itemId)
      if (stErr) throw new AppError(`Gagal memotong stok barang: ${stErr.message}`, 500)
    }

    const linePayloads = input.items.map((l) => {
      const item = itemMap.get(l.item_id)!
      const qty = Math.floor(Number(l.qty))
      const rawPrice = l.unit_price !== undefined ? Number(l.unit_price) : item.harga
      const unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : item.harga
      return { item, qty, unit_price: unitPrice, subtotal: unitPrice * qty }
    })

    const { error: piErr } = await this.sb.from('po_items').insert(
      linePayloads.map((lp) => ({
        po_id: poId,
        invoice_id: targetInvoiceId,
        item_id: lp.item.id,
        order_date: orderDate,
        kode_barang: lp.item.kode,
        nama_barang: lp.item.nama,
        ukuran: lp.item.ukuran,
        satuan: lp.item.satuan,
        qty: lp.qty,
        unit_price: lp.unit_price,
        subtotal: lp.subtotal,
      })),
    )
    if (piErr) throw new AppError(`Gagal menambah baris barang PO: ${piErr.message}`, 500)

    const { error: soErr } = await this.sb.from('stock_out').insert(
      linePayloads.map((lp) => ({
        batch_code: detail.po_number,
        tanggal: orderDate,
        item_id: lp.item.id,
        kode_barang: lp.item.kode,
        nama_barang: lp.item.nama,
        ukuran: lp.item.ukuran,
        satuan: lp.item.satuan,
        jumlah: lp.qty,
        source: 'po',
        po_id: poId,
        po_number: detail.po_number,
        invoice_number: targetInvoiceNumber,
        customer_name: detail.customer_name,
        catatan: `Tambahan pesanan ${detail.po_number} (${targetInvoiceNumber}) — ${detail.customer_name}`,
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })),
    )
    if (soErr) throw new AppError(`Gagal mencatat barang keluar tambahan PO: ${soErr.message}`, 500)

    await this.logActivity({
      action: 'PO_ADD_ITEMS',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: targetInvoiceNumber,
      description: `Menambah ${linePayloads.length} baris pesanan ke ${detail.po_number} (${targetInvoiceNumber})`,
      actor,
    })

    return this.getPODetail(poId)
  }

  async recordPOPayment(
    poId: string,
    input: CreatePOPaymentInput,
    actor: ActivityActor,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }> {
    const paymentDate = (input.payment_date || '').trim()
    const amount = Number(input.amount)
    if (!paymentDate) throw new AppError('Tanggal pembayaran wajib diisi.', 400)
    if (!Number.isFinite(amount) || amount <= 0) throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)

    const detail = await this.getPODetail(poId)
    const invoice = detail.invoices.find((inv) => inv.id === input.invoice_id)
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

    const receiptNumber = await this.getNextReceiptNumber()
    const remainingAfter = Math.max(0, invoice.remaining_amount - amount)

    const { data: payRow, error } = await this.sb
      .from('po_payments')
      .insert({
        receipt_number: receiptNumber,
        po_id: poId,
        invoice_id: invoice.id,
        payment_date: paymentDate,
        amount,
        remaining_after: remainingAfter,
        notes: (input.notes || '').trim(),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })
      .select('*')
      .single()
    if (error) throw new AppError(`Gagal mencatat pembayaran: ${error.message}`, 500)

    await this.logActivity({
      action: 'PO_PAYMENT',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: receiptNumber,
      description: `Mencatat pembayaran ${receiptNumber} sebesar Rp${amount.toLocaleString('id-ID')} untuk ${invoice.invoice_number} (${detail.customer_name})`,
      actor,
    })

    const updatedPo = await this.getPODetail(poId)
    const payment: POPaymentRecord = {
      id: payRow.id,
      receipt_number: payRow.receipt_number,
      po_id: payRow.po_id,
      invoice_id: payRow.invoice_id,
      invoice_number: invoice.invoice_number,
      payment_date: payRow.payment_date,
      amount: toNum(payRow.amount),
      remaining_after: toNum(payRow.remaining_after),
      notes: payRow.notes || '',
      created_by: payRow.created_by,
      created_by_name: payRow.created_by_name || actor.name,
      created_by_role: payRow.created_by_role || actor.role,
      created_at: payRow.created_at,
    }
    return { po: updatedPo, payment }
  }

  async updatePOPayment(
    poId: string,
    paymentId: string,
    input: UpdatePOPaymentInput,
    actor: ActivityActor,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }> {
    const detail = await this.getPODetail(poId)
    const existingPay = detail.payments.find((p) => p.id === paymentId)
    if (!existingPay) {
      throw new AppError('Data pembayaran tidak ditemukan pada PO ini.', 404)
    }

    const invoice = detail.invoices.find((inv) => inv.id === existingPay.invoice_id)
    if (!invoice) {
      throw new AppError('Invoice terkait pembayaran tidak ditemukan.', 404)
    }

    const nextDate = input.payment_date !== undefined ? input.payment_date.trim() : existingPay.payment_date
    const nextAmount = input.amount !== undefined ? Number(input.amount) : existingPay.amount
    const nextNotes = input.notes !== undefined ? input.notes.trim() : existingPay.notes

    if (!nextDate) throw new AppError('Tanggal pembayaran wajib diisi.', 400)
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
      throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)
    }

    const otherPaidTotal = invoice.payments
      .filter((p) => p.id !== paymentId)
      .reduce((sum, p) => sum + p.amount, 0)
    const maxAllowed = Math.max(0, invoice.total_amount - otherPaidTotal)

    if (nextAmount > maxAllowed) {
      throw new AppError(
        `Nominal pembayaran melebihi batas tagihan invoice ${invoice.invoice_number} (maksimal Rp${maxAllowed.toLocaleString('id-ID')}).`,
        400,
      )
    }

    const reordered = invoice.payments
      .map((p) =>
        p.id === paymentId
          ? { ...p, payment_date: nextDate, amount: nextAmount, notes: nextNotes }
          : { ...p },
      )
      .sort((a, b) => a.payment_date.localeCompare(b.payment_date) || a.created_at.localeCompare(b.created_at))

    let runningPaid = 0
    for (const p of reordered) {
      runningPaid += p.amount
      const nextRem = Math.max(0, invoice.total_amount - runningPaid)
      if (p.id === paymentId) {
        const { error: upErr } = await this.sb
          .from('po_payments')
          .update({
            payment_date: nextDate,
            amount: nextAmount,
            remaining_after: nextRem,
            notes: nextNotes,
          })
          .eq('id', p.id)
        if (upErr) throw new AppError(`Gagal memperbarui pembayaran: ${upErr.message}`, 500)
      } else if (p.remaining_after !== nextRem) {
        const { error: remErr } = await this.sb
          .from('po_payments')
          .update({ remaining_after: nextRem })
          .eq('id', p.id)
        if (remErr) throw new AppError(`Gagal menyinkronkan sisa pembayaran: ${remErr.message}`, 500)
      }
    }

    await this.logActivity({
      action: 'PO_PAYMENT_UPDATE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: existingPay.receipt_number,
      description: `Mengubah pembayaran ${existingPay.receipt_number} (${invoice.invoice_number}): Rp${existingPay.amount.toLocaleString('id-ID')} -> Rp${nextAmount.toLocaleString('id-ID')}`,
      actor,
    })

    const updatedPo = await this.getPODetail(poId)
    const updatedPayment = updatedPo.payments.find((p) => p.id === paymentId)!
    return { po: updatedPo, payment: updatedPayment }
  }

  async listStockOpnames(): Promise<StockOpnameRecord[]> {
    const { data, error } = await this.sb
      .from('stock_opnames')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new AppError(`Gagal memuat riwayat stock opname: ${error.message}`, 500)
    return (data || []).map((r) => {
      const selisih = toNum(r.selisih)
      return {
        ...r,
        batch_code: r.batch_code || '',
        stok_sistem: toNum(r.stok_sistem),
        stok_fisik: toNum(r.stok_fisik),
        selisih,
        status_selisih: (r.status_selisih as OpnameDiffStatus) || computeDiffStatus(selisih),
      }
    }) as StockOpnameRecord[]
  }

  async createStockOpnameBatch(
    input: CreateStockOpnameBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockOpnameRecord[]; batch_code: string }> {
    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal stock opname wajib diisi.', 400)
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new AppError('Minimal ada 1 barang yang di-opname.', 400)
    }

    const itemIds = [...new Set(input.items.map((x) => x.item_id).filter(Boolean))]
    const { data: dbItems, error: itErr } = await this.sb.from('items').select('*').in('id', itemIds)
    if (itErr) throw new AppError(`Gagal membaca data barang: ${itErr.message}`, 500)

    const itemMap = new Map<string, Item>()
    for (const row of dbItems || []) {
      itemMap.set(row.id, { ...row, harga: toNum(row.harga), stok: toNum(row.stok), stok_awal: toNum(row.stok_awal) })
    }

    const batchCode = await this.getNextCode('stock_opnames', 'batch_code', 'SO')
    const now = new Date().toISOString()
    const payloads: Array<Record<string, unknown>> = []

    let surplusCount = 0
    let kurangCount = 0

    for (const row of input.items) {
      const item = itemMap.get(row.item_id)
      if (!item) throw new AppError('Salah satu barang opname tidak ditemukan.', 404)
      const stokFisik = Math.floor(Number(row.stok_fisik))
      if (!Number.isFinite(stokFisik) || stokFisik < 0) {
        throw new AppError(`Stok aktual "${item.nama}" tidak boleh negatif.`, 400)
      }

      const stokSistem = item.stok
      const selisih = stokFisik - stokSistem
      const statusSelisih = computeDiffStatus(selisih)
      if (statusSelisih === 'surplus') surplusCount += 1
      if (statusSelisih === 'kurang') kurangCount += 1

      if (selisih !== 0) {
        const { error: upErr } = await this.sb
          .from('items')
          .update({ stok: stokFisik, updated_at: now })
          .eq('id', item.id)
        if (upErr) throw new AppError(`Gagal menyesuaikan stok ${item.nama}: ${upErr.message}`, 500)
        item.stok = stokFisik
      }

      payloads.push({
        batch_code: batchCode,
        tanggal,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        stok_sistem: stokSistem,
        stok_fisik: stokFisik,
        selisih,
        status_selisih: statusSelisih,
        catatan: (row.catatan || '').trim(),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
      })
    }

    const { data: inserted, error: insErr } = await this.sb.from('stock_opnames').insert(payloads).select('*')
    if (insErr) throw new AppError(`Gagal menyimpan stock opname: ${insErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_OPNAME',
      module: 'Stock Opname',
      entity_id: inserted?.[0]?.id || null,
      entity_label: batchCode,
      description: `Menyimpan Stock Opname ${batchCode} untuk ${payloads.length} barang (${surplusCount} surplus, ${kurangCount} kurang/hilang)`,
      actor,
    })

    return {
      batch_code: batchCode,
      records: (inserted || []).map((r) => ({
        ...r,
        stok_sistem: toNum(r.stok_sistem),
        stok_fisik: toNum(r.stok_fisik),
        selisih: toNum(r.selisih),
        status_selisih: (r.status_selisih as OpnameDiffStatus) || computeDiffStatus(toNum(r.selisih)),
      })) as StockOpnameRecord[],
    }
  }

  async updateStockOpname(id: string, input: UpdateStockOpnameInput, actor: ActivityActor): Promise<StockOpnameRecord> {
    const { data: existing, error: exErr } = await this.sb.from('stock_opnames').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca data stock opname: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Catatan stock opname tidak ditemukan.', 404)

    const oldFisik = toNum(existing.stok_fisik)
    const stokSistem = toNum(existing.stok_sistem)
    const nextFisik = input.stok_fisik !== undefined ? Math.floor(Number(input.stok_fisik)) : oldFisik
    if (!Number.isFinite(nextFisik) || nextFisik < 0) {
      throw new AppError('Stok aktual tidak boleh negatif.', 400)
    }
    const nextTanggal = input.tanggal !== undefined ? input.tanggal.trim() : existing.tanggal
    if (!nextTanggal) throw new AppError('Tanggal opname wajib diisi.', 400)
    const nextCatatan = input.catatan !== undefined ? input.catatan.trim() : existing.catatan || ''

    const nextSelisih = nextFisik - stokSistem
    const nextStatus = computeDiffStatus(nextSelisih)
    const delta = nextFisik - oldFisik
    const now = new Date().toISOString()

    if (delta !== 0 && existing.item_id) {
      const { data: item } = await this.sb.from('items').select('id, stok').eq('id', existing.item_id).maybeSingle()
      if (item) {
        const nextStok = Math.max(0, toNum(item.stok) + delta)
        const { error: upItErr } = await this.sb.from('items').update({ stok: nextStok, updated_at: now }).eq('id', item.id)
        if (upItErr) throw new AppError(`Gagal menyesuaikan stok barang: ${upItErr.message}`, 500)
      }
    }

    const { data: updated, error: upErr } = await this.sb
      .from('stock_opnames')
      .update({
        tanggal: nextTanggal,
        stok_fisik: nextFisik,
        selisih: nextSelisih,
        status_selisih: nextStatus,
        catatan: nextCatatan,
      })
      .eq('id', id)
      .select('*')
      .single()
    if (upErr) throw new AppError(`Gagal memperbarui stock opname: ${upErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_OPNAME_UPDATE',
      module: 'Stock Opname',
      entity_id: id,
      entity_label: existing.batch_code || existing.kode_barang,
      description: `Mengubah Stock Opname ${existing.batch_code || ''} (${existing.nama_barang} ${existing.ukuran}): aktual ${oldFisik} → ${nextFisik} ${existing.satuan}`,
      actor,
    })

    return {
      ...updated,
      batch_code: updated.batch_code || '',
      stok_sistem: toNum(updated.stok_sistem),
      stok_fisik: toNum(updated.stok_fisik),
      selisih: toNum(updated.selisih),
      status_selisih: (updated.status_selisih as OpnameDiffStatus) || computeDiffStatus(toNum(updated.selisih)),
    } as StockOpnameRecord
  }

  async deleteStockOpname(id: string, actor: ActivityActor): Promise<void> {
    const { data: existing, error: exErr } = await this.sb.from('stock_opnames').select('*').eq('id', id).maybeSingle()
    if (exErr) throw new AppError(`Gagal membaca data stock opname: ${exErr.message}`, 500)
    if (!existing) throw new AppError('Catatan stock opname tidak ditemukan.', 404)

    const oldSelisih = toNum(existing.selisih)
    const now = new Date().toISOString()
    if (oldSelisih !== 0 && existing.item_id) {
      const { data: item } = await this.sb.from('items').select('id, stok').eq('id', existing.item_id).maybeSingle()
      if (item) {
        const nextStok = Math.max(0, toNum(item.stok) - oldSelisih)
        await this.sb.from('items').update({ stok: nextStok, updated_at: now }).eq('id', item.id)
      }
    }

    const { error: delErr } = await this.sb.from('stock_opnames').delete().eq('id', id)
    if (delErr) throw new AppError(`Gagal menghapus catatan stock opname: ${delErr.message}`, 500)

    await this.logActivity({
      action: 'STOCK_OPNAME_DELETE',
      module: 'Stock Opname',
      entity_id: id,
      entity_label: existing.batch_code || existing.kode_barang,
      description: `Menghapus Stock Opname ${existing.batch_code || ''} (${existing.nama_barang} ${existing.ukuran}, selisih ${oldSelisih > 0 ? '+' : ''}${oldSelisih})`,
      actor,
    })
  }

  async listActivities(limit = 200): Promise<ActivityLogRecord[]> {
    const { data, error } = await this.sb
      .from('activity_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(Math.min(Math.max(1, limit), 500))
    if (error) {
      if (error.message.includes('activity_logs')) return []
      throw new AppError(`Gagal memuat riwayat aktivitas: ${error.message}`, 500)
    }
    return (data || []) as ActivityLogRecord[]
  }

  async getDashboard(): Promise<DashboardSummary> {
    const cutoffDate = new Date(Date.now() - 32 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const [
      settings,
      items,
      pos,
      stockInRes,
      stockOutRes,
      flowInRes,
      flowOutRes,
      activities,
      recipesRes,
      recipeEditsRes,
    ] = await Promise.all([
      this.getSettings(),
      this.listItems(),
      this.listPOs(),
      this.sb
        .from('stock_in')
        .select('*')
        .order('tanggal', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(6),
      this.sb
        .from('stock_out')
        .select('*')
        .order('tanggal', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(6),
      this.sb.from('stock_in').select('tanggal, jumlah').gte('tanggal', cutoffDate),
      this.sb.from('stock_out').select('tanggal, jumlah').gte('tanggal', cutoffDate),
      this.listActivities(8).catch(() => [] as ActivityLogRecord[]),
      this.sb.from('recipes').select('id, recipe_type, status'),
      this.sb.from('activity_logs').select('entity_id').eq('action', 'RECIPE_EDIT'),
    ])

    if (stockInRes.error) throw new AppError(`Gagal memuat barang masuk: ${stockInRes.error.message}`, 500)
    if (stockOutRes.error) throw new AppError(`Gagal memuat barang keluar: ${stockOutRes.error.message}`, 500)

    const flowStockIn: StockFlowPoint[] = (flowInRes.error ? [] : flowInRes.data || []).map((r) => ({
      tanggal: String(r.tanggal || ''),
      jumlah: toNum(r.jumlah),
    }))
    const flowStockOut: StockFlowPoint[] = (flowOutRes.error ? [] : flowOutRes.data || []).map((r) => ({
      tanggal: String(r.tanggal || ''),
      jumlah: toNum(r.jumlah),
    }))

    const recentStockIn = (stockInRes.data || []).map((r) => ({
      ...r,
      batch_code: r.batch_code || r.recipe_code || '',
      source:
        r.source === 'recipe' || r.source === 'resep' || Boolean(r.recipe_id || r.recipe_code) ? 'recipe' : 'manual',
      jumlah: toNum(r.jumlah),
    })) as StockInRecord[]

    const recentStockOut = (stockOutRes.data || []).map((r) => {
      const normalizedSource =
        r.source === 'po' || Boolean(r.po_id || r.po_number)
          ? 'po'
          : r.source === 'recipe' || r.source === 'resep' || Boolean(r.recipe_id || r.recipe_code)
            ? 'recipe'
            : 'manual'
      return {
        ...r,
        source: normalizedSource,
        batch_code: r.batch_code || r.po_number || r.recipe_code || '',
        jumlah: toNum(r.jumlah),
      }
    }) as StockOutRecord[]

    const recipeRows = recipesRes.error ? [] : recipesRes.data || []
    const editedRecipeIds = new Set<string>()
    if (!recipeEditsRes.error) {
      for (const row of recipeEditsRes.data || []) {
        if (row.entity_id) editedRecipeIds.add(String(row.entity_id))
      }
    }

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
      pending_recipe_in_count: recipeRows.filter((r) => r.recipe_type === 'in' && r.status === 'pending').length,
      pending_recipe_out_count: recipeRows.filter((r) => r.recipe_type === 'out' && r.status === 'pending').length,
      edited_recipes_count: recipeRows.filter((r) => editedRecipeIds.has(String(r.id))).length,
      low_stock_items: lowStockItems.slice(0, 8),
      recent_pos: pos.slice(0, 6),
      recent_stock_in: recentStockIn,
      recent_stock_out: recentStockOut,
      flow_stock_in: flowStockIn,
      flow_stock_out: flowStockOut,
      recent_activities: activities.slice(0, 8),
      total_reserved_stock: 0,
      total_available_stock: items.reduce((s, i) => s + i.stok, 0),
      out_of_stock_count: items.filter((i) => i.stok <= 0).length,
      po_pending_count: 0,
      po_waiting_procurement_count: 0,
      po_ready_count: 0,
      po_shipped_count: pos.length,
      total_sales_amount: pos.reduce((s, p) => s + p.total_amount, 0),
      total_billed_amount: pos.reduce((s, p) => s + p.total_amount, 0),
      total_customer_paid: pos.reduce((s, p) => s + p.paid_amount, 0),
      total_customer_receivable: pos.reduce((s, p) => s + p.remaining_amount, 0),
      urgent_items: [],
      recent_customer_payments: [],
      storage_mode: this.mode,
    }
  }

  async getSyncVersions(): Promise<SyncVersionsMap | null> {
    const { data, error } = await this.sb.from('sync_versions').select('module, version')
    if (error) {
      // Migrasi 0003 belum dijalankan di Supabase -> fallback aman tanpa error
      return null
    }
    const map: SyncVersionsMap = {}
    for (const row of data || []) {
      const mod = String(row.module || '') as SyncModule
      if (mod) map[mod] = toNum(row.version)
    }
    return map
  }
}

interface DemoPO {
  id: string
  po_number: string
  customer_name: string
  order_date: string
  notes: string
  delivery_address: string
  delivery_lat: number | null
  delivery_lng: number | null
  created_by_name: string
  created_by_role: string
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
  recipes: RecipeRecord[]
  stockIn: StockInRecord[]
  stockOut: StockOutRecord[]
  stockOpnames: StockOpnameRecord[]
  pos: DemoPO[]
  invoices: DemoPOInvoice[]
  poItems: POItemRecord[]
  poPayments: POPaymentRecord[]
  activities: ActivityLogRecord[]
  poSeq: number
  receiptSeq: number
  bmSeq: number
  bkSeq: number
  soSeq: number
  rspInSeq: number
  rspOutSeq: number
}

const DEMO_GLOBAL_KEY = '__STOKRUANG_DEMO_STATE_V2__'

function getDemoState(): DemoState {
  const g = globalThis as unknown as Record<string, DemoState | undefined>
  if (!g[DEMO_GLOBAL_KEY]) {
    const now = new Date().toISOString()
    const masterHash = bcrypt.hashSync('master123', 8)
    const adminHash = bcrypt.hashSync('admin123', 8)

    const masterId = '00000000-0000-4000-8000-000000000001'
    const adminId = '00000000-0000-4000-8000-000000000002'
    const itemA = '10000000-0000-4000-8000-000000000001'
    const itemB = '10000000-0000-4000-8000-000000000002'
    const itemC = '10000000-0000-4000-8000-000000000003'
    const po1Id = '20000000-0000-4000-8000-000000000001'
    const inv1Id = '30000000-0000-4000-8000-000000000001'
    const rspIn1Id = '40000000-0000-4000-8000-000000000001'

    g[DEMO_GLOBAL_KEY] = {
      users: [
        {
          id: masterId,
          email: 'master@stokruang.id',
          name: 'Master Atasan',
          role: 'master',
          password_hash: masterHash,
          is_active: true,
          created_at: now,
        },
        {
          id: adminId,
          email: 'admin@stokruang.id',
          name: 'Administrator Gudang',
          role: 'administrator',
          password_hash: adminHash,
          is_active: true,
          created_at: now,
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
        size_options: ['1.2mm', '2mm', '3mm', 'S', 'M', 'L', 'XL'],
        size_categories: [
          { name: 'Plat & Material', sizes: ['1.2mm', '2mm', '3mm'] },
          { name: 'Pakaian', sizes: ['S', 'M', 'L', 'XL'] },
        ],
        unit_options: ['pcs', 'lembar', 'batang', 'dus', 'kg', 'meter'],
        item_name_options: ['Plat Hitam', 'Plat Galvanis', 'Besi Hollow', 'Kaos Katun Combed'],
        item_name_photos: {},
        store_logo: '',
        store_tagline: 'Inventori & Pesanan',
        updated_at: now,
      },
      items: [
        {
          id: itemA,
          kode: 'PLT-001',
          nama: 'Plat Hitam',
          ukuran: '2mm',
          satuan: 'lembar',
          harga: 245000,
          foto: '',
          stok_awal: 20,
          stok: 14,
          created_at: now,
          updated_at: now,
        },
        {
          id: itemB,
          kode: 'PLT-001',
          nama: 'Plat Hitam',
          ukuran: '3mm',
          satuan: 'lembar',
          harga: 350000,
          foto: '',
          stok_awal: 10,
          stok: 4,
          created_at: now,
          updated_at: now,
        },
        {
          id: itemC,
          kode: 'GLV-002',
          nama: 'Plat Galvanis',
          ukuran: '1.2mm',
          satuan: 'lembar',
          harga: 195000,
          foto: '',
          stok_awal: 25,
          stok: 25,
          created_at: now,
          updated_at: now,
        },
      ],
      recipes: [
        {
          id: rspIn1Id,
          recipe_code: 'RSP-IN-00001',
          recipe_type: 'in',
          order_date: '2026-12-02',
          status: 'pending',
          notes: 'Restock mingguan dari supplier utama',
          created_by: masterId,
          created_by_name: 'Master Atasan',
          created_by_role: 'master',
          created_at: now,
          items: [
            {
              id: crypto.randomUUID(),
              recipe_id: rspIn1Id,
              item_id: itemA,
              kode_barang: 'PLT-001',
              nama_barang: 'Plat Hitam',
              ukuran: '2mm',
              satuan: 'lembar',
              qty: 10,
              created_at: now,
            },
            {
              id: crypto.randomUUID(),
              recipe_id: rspIn1Id,
              item_id: itemB,
              kode_barang: 'PLT-001',
              nama_barang: 'Plat Hitam',
              ukuran: '3mm',
              satuan: 'lembar',
              qty: 8,
              created_at: now,
            },
          ],
        },
      ],
      stockIn: [
        {
          id: crypto.randomUUID(),
          batch_code: 'BM-00001',
          tanggal: '2026-12-01',
          item_id: itemA,
          kode_barang: 'PLT-001',
          nama_barang: 'Plat Hitam',
          ukuran: '2mm',
          satuan: 'lembar',
          jumlah: 5,
          source: 'manual',
          catatan: 'Restock awal',
          created_by: adminId,
          created_by_name: 'Administrator Gudang',
          created_by_role: 'administrator',
          created_at: now,
        },
      ],
      stockOut: [
        {
          id: crypto.randomUUID(),
          batch_code: 'PO-00001',
          tanggal: '2026-12-02',
          item_id: itemA,
          kode_barang: 'PLT-001',
          nama_barang: 'Plat Hitam',
          ukuran: '2mm',
          satuan: 'lembar',
          jumlah: 3,
          source: 'po',
          po_id: po1Id,
          po_number: 'PO-00001',
          invoice_number: 'INV-PO-00001',
          customer_name: 'Rina',
          catatan: 'Pesanan otomatis PO-00001 (INV-PO-00001) — Rina',
          created_by: adminId,
          created_by_name: 'Administrator Gudang',
          created_by_role: 'administrator',
          created_at: now,
        },
      ],
      stockOpnames: [],
      pos: [
        {
          id: po1Id,
          po_number: 'PO-00001',
          customer_name: 'Rina',
          order_date: '2026-12-02',
          notes: 'Pengiriman bertahap',
          delivery_address: 'Jl. Asia Afrika No. 45, Bandung',
          delivery_lat: -6.9218,
          delivery_lng: 107.6071,
          created_by_name: 'Administrator Gudang',
          created_by_role: 'administrator',
          created_at: now,
        },
      ],
      invoices: [
        {
          id: inv1Id,
          po_id: po1Id,
          invoice_number: 'INV-PO-00001',
          sequence_no: 1,
          created_at: now,
        },
      ],
      poItems: [
        {
          id: crypto.randomUUID(),
          po_id: po1Id,
          invoice_id: inv1Id,
          invoice_number: 'INV-PO-00001',
          item_id: itemA,
          order_date: '2026-12-02',
          kode_barang: 'PLT-001',
          nama_barang: 'Plat Hitam',
          ukuran: '2mm',
          satuan: 'lembar',
          qty: 3,
          unit_price: 245000,
          subtotal: 735000,
          created_at: now,
        },
      ],
      poPayments: [
        {
          id: crypto.randomUUID(),
          receipt_number: 'KWT-00001',
          po_id: po1Id,
          invoice_id: inv1Id,
          invoice_number: 'INV-PO-00001',
          payment_date: '2026-12-02',
          amount: 300000,
          remaining_after: 435000,
          notes: 'DP awal',
          created_by: adminId,
          created_by_name: 'Administrator Gudang',
          created_by_role: 'administrator',
          created_at: now,
        },
      ],
      activities: [
        {
          id: crypto.randomUUID(),
          action: 'RECIPE_CREATE',
          module: 'Resep Atasan',
          entity_id: rspIn1Id,
          entity_label: 'RSP-IN-00001',
          description: 'Membuat Resep Barang Masuk RSP-IN-00001 (2 jenis barang, total 18 lembar)',
          actor_id: masterId,
          actor_name: 'Master Atasan',
          actor_email: 'master@stokruang.id',
          actor_role: 'master',
          created_at: now,
        },
      ],
      poSeq: 1,
      receiptSeq: 1,
      bmSeq: 1,
      bkSeq: 0,
      soSeq: 0,
      rspInSeq: 1,
      rspOutSeq: 0,
    }
  }
  return g[DEMO_GLOBAL_KEY]!
}

class LocalDemoStore implements InventoryStore {
  readonly mode = 'local-demo' as const
  private state: DemoState

  constructor() {
    this.state = getDemoState()
  }

  private addLog(input: LogActivityInput) {
    this.state.activities.unshift({
      id: crypto.randomUUID(),
      action: input.action,
      module: input.module,
      entity_id: input.entity_id || null,
      entity_label: input.entity_label || '',
      description: input.description,
      actor_id: input.actor.id,
      actor_name: input.actor.name,
      actor_email: input.actor.email,
      actor_role: input.actor.role,
      created_at: new Date().toISOString(),
    })
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const e = email.trim().toLowerCase()
    return this.state.users.find((u) => u.email.toLowerCase() === e) || null
  }

  async findUserById(id: string): Promise<UserProfile | null> {
    const u = this.state.users.find((x) => x.id === id)
    if (!u) return null
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      role: normalizeRole(u.role),
      is_active: u.is_active !== false,
      created_at: u.created_at,
    }
  }

  async listUsers(): Promise<UserProfile[]> {
    return this.state.users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: normalizeRole(u.role),
      is_active: u.is_active !== false,
      created_at: u.created_at,
    }))
  }

  async createUser(
    input: { email: string; name: string; password_hash: string; role: UserRole },
    actor?: ActivityActor,
  ): Promise<UserProfile> {
    const email = input.email.trim().toLowerCase()
    if (this.state.users.some((u) => u.email.toLowerCase() === email)) {
      throw new AppError('Email sudah terdaftar.', 409)
    }
    const row: UserRow = {
      id: crypto.randomUUID(),
      email,
      name: input.name.trim(),
      role: normalizeRole(input.role),
      password_hash: input.password_hash,
      is_active: true,
      created_at: new Date().toISOString(),
    }
    this.state.users.push(row)
    if (actor) {
      this.addLog({
        action: 'USER_CREATE',
        module: 'Manajemen Akun',
        entity_id: row.id,
        entity_label: row.email,
        description: `Membuat akun ${row.role === 'master' ? 'Master' : 'Administrator'} baru: ${row.name} (${row.email})`,
        actor,
      })
    }
    return { id: row.id, email: row.email, name: row.name, role: row.role, is_active: true, created_at: row.created_at }
  }

  async updateUser(
    id: string,
    input: { name?: string; email?: string; password_hash?: string; role?: UserRole; is_active?: boolean },
    actor: ActivityActor,
  ): Promise<UserProfile> {
    if (id === actor.id && input.is_active === false) {
      throw new AppError('Anda tidak dapat menonaktifkan akun yang sedang aktif dipakai.', 400)
    }
    const u = this.state.users.find((x) => x.id === id)
    if (!u) throw new AppError('Akun tidak ditemukan.', 404)
    if (u.role === 'master' && input.is_active === false) {
      const activeMasters = this.state.users.filter((x) => x.role === 'master' && x.is_active !== false).length
      if (activeMasters <= 1) throw new AppError('Minimal harus tersisa 1 akun Master aktif.', 400)
    }

    if (input.name !== undefined) u.name = input.name.trim() || u.name
    if (input.email !== undefined) {
      const email = input.email.trim().toLowerCase()
      if (this.state.users.some((x) => x.id !== id && x.email.toLowerCase() === email)) {
        throw new AppError('Email sudah digunakan akun lain.', 409)
      }
      u.email = email
    }
    if (input.password_hash !== undefined) u.password_hash = input.password_hash
    if (input.role !== undefined) u.role = normalizeRole(input.role)
    if (input.is_active !== undefined) u.is_active = Boolean(input.is_active)

    const onlyStatusToggle =
      input.is_active !== undefined &&
      input.name === undefined &&
      input.email === undefined &&
      input.password_hash === undefined &&
      input.role === undefined

    this.addLog({
      action: onlyStatusToggle ? (u.is_active !== false ? 'USER_ACTIVATE' : 'USER_DEACTIVATE') : 'USER_UPDATE',
      module: 'Manajemen Akun',
      entity_id: u.id,
      entity_label: u.email,
      description: onlyStatusToggle
        ? u.is_active !== false
          ? `Mengaktifkan kembali akun ${u.name} (${u.email})`
          : `Menonaktifkan akun ${u.name} (${u.email})`
        : `Memperbarui akun ${u.name} (${u.email})`,
      actor,
    })
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      is_active: u.is_active !== false,
      created_at: u.created_at,
    }
  }

  async deleteUser(id: string, actor: ActivityActor): Promise<void> {
    if (id === actor.id) throw new AppError('Tidak dapat menghapus akun yang sedang digunakan.', 400)
    const idx = this.state.users.findIndex((u) => u.id === id)
    if (idx === -1) throw new AppError('Akun tidak ditemukan.', 404)
    const target = this.state.users[idx]
    if (target.role === 'master' && this.state.users.filter((u) => u.role === 'master').length <= 1) {
      throw new AppError('Minimal harus tersisa 1 akun Master aktif.', 400)
    }
    this.state.users.splice(idx, 1)
    this.addLog({
      action: 'USER_DELETE',
      module: 'Manajemen Akun',
      entity_id: id,
      entity_label: target.email,
      description: `Menghapus akun ${target.name} (${target.email})`,
      actor,
    })
  }

  async ensureDefaultAccounts(): Promise<void> {

  }

  async getSettings(): Promise<AppSettings> {
    return { ...this.state.settings }
  }

  async updateSettings(input: UpdateSettingsInput, actor: ActivityActor): Promise<AppSettings> {
    const isMasterActor = actor.role === 'master'
    this.state.settings = {
      ...this.state.settings,
      store_name:
        isMasterActor && input.store_name !== undefined
          ? input.store_name.trim() || 'Stokruang'
          : this.state.settings.store_name,
      store_logo:
        isMasterActor && input.store_logo !== undefined
          ? input.store_logo.trim()
          : this.state.settings.store_logo || '',
      store_tagline:
        isMasterActor && input.store_tagline !== undefined
          ? input.store_tagline.trim() || 'Inventori & Pesanan'
          : this.state.settings.store_tagline || 'Inventori & Pesanan',
      store_address: input.store_address.trim(),
      store_phone: input.store_phone.trim(),
      low_stock_threshold: Math.max(0, Math.floor(Number(input.low_stock_threshold) || 0)),
      latitude: input.latitude,
      longitude: input.longitude,
      size_categories:
        input.size_categories !== undefined
          ? sanitizeSizeCategories(input.size_categories, [])
          : this.state.settings.size_categories,
      size_options:
        input.size_categories !== undefined
          ? sanitizeOptions(
              sanitizeSizeCategories(input.size_categories, []).flatMap((c) => c.sizes),
              DEFAULT_SIZE_OPTIONS,
            )
          : input.size_options !== undefined
            ? sanitizeOptions(input.size_options, DEFAULT_SIZE_OPTIONS)
            : this.state.settings.size_options,
      unit_options:
        input.unit_options !== undefined
          ? sanitizeOptions(input.unit_options, DEFAULT_UNIT_OPTIONS)
          : this.state.settings.unit_options,
      item_name_options:
        input.item_name_options !== undefined
          ? sanitizeOptions(input.item_name_options, [])
          : this.state.settings.item_name_options,
      item_name_photos:
        input.item_name_photos !== undefined
          ? sanitizePhotoMap(input.item_name_photos)
          : this.state.settings.item_name_photos,
      updated_at: new Date().toISOString(),
    }
    this.addLog({
      action: 'SETTINGS_UPDATE',
      module: 'Pengaturan',
      entity_id: '1',
      entity_label: this.state.settings.store_name,
      description: `Memperbarui pengaturan gudang & master data (${this.state.settings.store_name})`,
      actor,
    })
    return { ...this.state.settings }
  }

  async listItems(): Promise<Item[]> {
    return [...this.state.items].sort(
      (a, b) => a.nama.localeCompare(b.nama) || a.kode.localeCompare(b.kode) || a.ukuran.localeCompare(b.ukuran),
    )
  }

  async createItem(input: CreateItemInput, actor: ActivityActor): Promise<Item> {
    const kode = input.kode.trim()
    const nama = input.nama.trim()
    const ukuran = input.ukuran.trim()
    const satuan = input.satuan.trim() || 'pcs'
    const harga = Number(input.harga)
    const stokAwal = Math.floor(Number(input.stok_awal))

    if (!kode || !nama || !ukuran) throw new AppError('Kode, nama barang, dan ukuran wajib diisi.', 400)
    if (!Number.isFinite(harga) || harga < 0) throw new AppError('Harga barang tidak valid.', 400)
    if (!Number.isFinite(stokAwal) || stokAwal < 0) throw new AppError('Stok awal tidak boleh negatif.', 400)

    const key = normalizeKey(kode, ukuran)
    if (this.state.items.some((i) => normalizeKey(i.kode, i.ukuran) === key)) {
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
    this.addLog({
      action: 'ITEM_CREATE',
      module: 'Data Barang',
      entity_id: item.id,
      entity_label: `${item.kode} (${item.ukuran})`,
      description: `Menambah barang baru ${item.nama} [${item.kode} • ${item.ukuran}] dengan stok awal ${item.stok_awal} ${item.satuan}`,
      actor,
    })
    return { ...item }
  }

  async updateItem(id: string, input: UpdateItemInput, actor: ActivityActor): Promise<Item> {
    const item = this.state.items.find((i) => i.id === id)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    const nextKode = input.kode !== undefined ? input.kode.trim() : item.kode
    const nextUkuran = input.ukuran !== undefined ? input.ukuran.trim() : item.ukuran
    if (!nextKode || !nextUkuran) throw new AppError('Kode dan ukuran tidak boleh kosong.', 400)

    const key = normalizeKey(nextKode, nextUkuran)
    if (this.state.items.some((i) => i.id !== id && normalizeKey(i.kode, i.ukuran) === key)) {
      throw new AppError('Kombinasi kode dan ukuran tersebut sudah digunakan barang lain.', 409)
    }

    item.kode = nextKode
    item.ukuran = nextUkuran
    if (input.nama !== undefined) item.nama = input.nama.trim() || item.nama
    if (input.satuan !== undefined) item.satuan = input.satuan.trim() || 'pcs'
    if (input.harga !== undefined) item.harga = Number(input.harga)
    if (input.foto !== undefined) item.foto = input.foto.trim()
    item.updated_at = new Date().toISOString()

    this.addLog({
      action: 'ITEM_UPDATE',
      module: 'Data Barang',
      entity_id: item.id,
      entity_label: `${item.kode} (${item.ukuran})`,
      description: `Mengubah data barang ${item.nama} (${item.ukuran}), harga Rp${item.harga.toLocaleString('id-ID')}`,
      actor,
    })
    return { ...item }
  }

  async deleteItem(id: string, actor: ActivityActor): Promise<void> {
    const used =
      this.state.stockIn.some((r) => r.item_id === id) ||
      this.state.stockOut.some((r) => r.item_id === id) ||
      this.state.poItems.some((r) => r.item_id === id) ||
      this.state.stockOpnames.some((r) => r.item_id === id)
    if (used) throw new AppError('Barang tidak dapat dihapus karena sudah tercatat pada transaksi / PO.', 409)
    const idx = this.state.items.findIndex((i) => i.id === id)
    if (idx === -1) throw new AppError('Barang tidak ditemukan.', 404)
    const removed = this.state.items[idx]
    this.state.items.splice(idx, 1)
    this.addLog({
      action: 'ITEM_DELETE',
      module: 'Data Barang',
      entity_id: id,
      entity_label: `${removed.kode} (${removed.ukuran})`,
      description: `Menghapus barang ${removed.nama} [${removed.kode} • ${removed.ukuran}]`,
      actor,
    })
  }

  async listRecipes(type?: RecipeType): Promise<RecipeRecord[]> {
    const editLogs = this.state.activities.filter((a) => a.action === 'RECIPE_EDIT')
    return this.state.recipes
      .filter((r) => !type || r.recipe_type === type)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => {
        const history = editLogs.filter((l) => l.entity_id === r.id).map((l) => parseRecipeEditEntry(l))
        const latest = history[0] || null
        return {
          ...r,
          is_edited: history.length > 0,
          edit_count: history.length,
          edited_by_name: latest?.edited_by_name || null,
          edited_by_role: latest?.edited_by_role || null,
          edited_at: latest?.edited_at || null,
          edit_history: history,
        }
      })
  }

  async createRecipe(input: CreateRecipeInput, actor: ActivityActor): Promise<RecipeRecord> {
    const recipeType: RecipeType = input.recipe_type === 'out' ? 'out' : 'in'
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal resep wajib diisi.', 400)
    aggregateRequestedQty(input.items)

    const customCode = (input.recipe_code || '').trim().toUpperCase()
    let recipeCode = customCode
    if (!recipeCode) {
      if (recipeType === 'in') {
        this.state.rspInSeq += 1
        recipeCode = formatSeqCode('RSP-IN', this.state.rspInSeq)
      } else {
        this.state.rspOutSeq += 1
        recipeCode = formatSeqCode('RSP-OUT', this.state.rspOutSeq)
      }
    }
    if (this.state.recipes.some((r) => r.recipe_code.toLowerCase() === recipeCode.toLowerCase())) {
      throw new AppError(`Kode resep "${recipeCode}" sudah digunakan.`, 409)
    }

    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    const lines: RecipeItemRecord[] = input.items.map((l) => {
      const it = this.state.items.find((x) => x.id === l.item_id)
      if (!it) throw new AppError('Salah satu barang tidak ditemukan.', 404)
      return {
        id: crypto.randomUUID(),
        recipe_id: id,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        qty: Math.floor(Number(l.qty)),
        created_at: now,
      }
    })

    const rec: RecipeRecord = {
      id,
      recipe_code: recipeCode,
      recipe_type: recipeType,
      order_date: orderDate,
      status: 'pending',
      notes: (input.notes || '').trim(),
      created_by: actor.id,
      created_by_name: actor.name,
      created_by_role: actor.role,
      created_at: now,
      items: lines,
    }
    this.state.recipes.unshift(rec)
    this.addLog({
      action: 'RECIPE_CREATE',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: recipeCode,
      description: `Membuat Resep ${recipeType === 'in' ? 'Barang Masuk' : 'Barang Keluar'} ${recipeCode} (${lines.length} jenis barang)`,
      actor,
    })
    return rec
  }

  async updateRecipe(id: string, input: UpdateRecipeInput, actor: ActivityActor): Promise<RecipeRecord> {
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal resep wajib diisi.', 400)
    const rec = this.state.recipes.find((r) => r.id === id)
    if (!rec) throw new AppError('Resep tidak ditemukan.', 404)
    if (rec.status !== 'pending') throw new AppError('Hanya resep berstatus Menunggu yang dapat diubah.', 400)
    aggregateRequestedQty(input.items)

    const now = new Date().toISOString()
    const nextNotes = (input.notes ?? rec.notes ?? '').trim()
    const nextLines: RecipeItemRecord[] = input.items.map((l) => {
      const it = this.state.items.find((x) => x.id === l.item_id)
      if (!it) throw new AppError('Salah satu barang tidak ditemukan.', 404)
      return {
        id: crypto.randomUUID(),
        recipe_id: id,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        qty: Math.floor(Number(l.qty)),
        created_at: now,
      }
    })

    const changes = buildRecipeDiff(
      { order_date: rec.order_date, notes: rec.notes || '', items: rec.items },
      {
        order_date: orderDate,
        notes: nextNotes,
        items: nextLines.map((x) => ({
          item_id: x.item_id || '',
          kode_barang: x.kode_barang,
          nama_barang: x.nama_barang,
          ukuran: x.ukuran,
          satuan: x.satuan,
          qty: x.qty,
        })),
      },
    )
    const reason = (input.reason || '').trim()
    if (changes.length === 0) {
      if (reason) {
        this.addLog({
          action: 'RECIPE_EDIT',
          module: 'Resep Atasan',
          entity_id: id,
          entity_label: rec.recipe_code,
          description: formatRecipeEditDescription(rec.recipe_code, ['Catatan diperbarui'], reason),
          actor,
        })
      }
      const allNow = await this.listRecipes()
      return allNow.find((x) => x.id === id) || rec
    }

    rec.order_date = orderDate
    rec.notes = nextNotes
    rec.items = nextLines

    this.addLog({
      action: 'RECIPE_EDIT',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: rec.recipe_code,
      description: formatRecipeEditDescription(rec.recipe_code, changes, reason),
      actor,
    })

    const all = await this.listRecipes()
    return all.find((x) => x.id === id) || rec
  }

  async cancelRecipe(id: string, actor: ActivityActor, reason?: string): Promise<RecipeRecord> {
    const rec = this.state.recipes.find((r) => r.id === id)
    if (!rec) throw new AppError('Resep tidak ditemukan.', 404)
    if (rec.status !== 'pending') throw new AppError('Hanya resep Menunggu yang bisa dibatalkan/ditolak.', 400)
    rec.status = 'cancelled'
    const cleanReason = (reason || '').trim()
    const verb = actor.role === 'master' ? 'Membatalkan resep' : 'Menolak (Tidak ACC) resep'
    this.addLog({
      action: 'RECIPE_CANCEL',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: rec.recipe_code,
      description: cleanReason ? `${verb} ${rec.recipe_code} — Alasan: ${cleanReason}` : `${verb} ${rec.recipe_code}`,
      actor,
    })
    return rec
  }

  async deleteRecipe(id: string, actor: ActivityActor): Promise<void> {
    const idx = this.state.recipes.findIndex((r) => r.id === id)
    if (idx === -1) throw new AppError('Resep tidak ditemukan.', 404)
    if (this.state.recipes[idx].status === 'processed') {
      throw new AppError('Resep yang sudah diproses tidak dapat dihapus.', 400)
    }
    const removed = this.state.recipes[idx]
    this.state.recipes.splice(idx, 1)
    this.addLog({
      action: 'RECIPE_DELETE',
      module: 'Resep Atasan',
      entity_id: id,
      entity_label: removed.recipe_code,
      description: `Menghapus resep ${removed.recipe_code}`,
      actor,
    })
  }

  async listStockIn(): Promise<StockInRecord[]> {
    return [...this.state.stockIn].sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at),
    )
  }

  async createStockInBatch(
    input: CreateStockInBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockInRecord[]; batch_code: string }> {
    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal penerimaan wajib diisi.', 400)

    let batchCode = ''
    let recipe: RecipeRecord | null = null
    let lines: Array<{ item_id: string; qty: number }> = []

    if (input.source === 'recipe') {
      recipe = this.state.recipes.find((r) => r.id === input.recipe_id && r.recipe_type === 'in') || null
      if (!recipe) throw new AppError('Resep barang masuk tidak ditemukan.', 404)
      if (recipe.status !== 'pending') throw new AppError(`Resep ${recipe.recipe_code} sudah diproses.`, 400)
      batchCode = recipe.recipe_code
      lines = recipe.items.filter((x) => x.item_id).map((x) => ({ item_id: x.item_id!, qty: x.qty }))
    } else {
      lines = (input.items || []).map((x) => ({ item_id: x.item_id, qty: Math.floor(Number(x.jumlah)) }))
      aggregateRequestedQty(lines)
      this.state.bmSeq += 1
      batchCode = formatSeqCode('BM', this.state.bmSeq)
    }

    const now = new Date().toISOString()
    const created: StockInRecord[] = []
    for (const line of lines) {
      const it = this.state.items.find((x) => x.id === line.item_id)
      if (!it) throw new AppError('Barang tidak ditemukan.', 404)
      it.stok += line.qty
      it.updated_at = now
      const rec: StockInRecord = {
        id: crypto.randomUUID(),
        batch_code: batchCode,
        tanggal,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        jumlah: line.qty,
        source: input.source,
        recipe_id: recipe?.id || null,
        recipe_code: recipe?.recipe_code || null,
        foto: (input.foto || '').trim(),
        catatan: (input.catatan || '').trim() || (recipe ? `Resep Atasan ${recipe.recipe_code}` : ''),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
        created_at: now,
      }
      this.state.stockIn.unshift(rec)
      created.push(rec)
    }

    if (recipe) {
      recipe.status = 'processed'
      recipe.processed_by = actor.id
      recipe.processed_by_name = actor.name
      recipe.processed_at = now
    }

    this.addLog({
      action: 'STOCK_IN',
      module: 'Barang Masuk',
      entity_id: recipe?.id || created[0]?.id || null,
      entity_label: batchCode,
      description: `Mencatat Barang Masuk ${batchCode} (${lines.length} jenis barang)`,
      actor,
    })

    return { records: created, batch_code: batchCode }
  }

  async updateStockIn(id: string, input: UpdateStockInInput, actor: ActivityActor): Promise<StockInRecord> {
    const rec = this.state.stockIn.find((r) => r.id === id)
    if (!rec) throw new AppError('Catatan barang masuk tidak ditemukan.', 404)
    const oldJumlah = rec.jumlah
    const nextJumlah = input.jumlah !== undefined ? Math.floor(Number(input.jumlah)) : oldJumlah
    if (!Number.isFinite(nextJumlah) || nextJumlah <= 0) throw new AppError('Jumlah harus lebih dari 0.', 400)
    const delta = nextJumlah - oldJumlah
    const item = this.state.items.find((i) => i.id === rec.item_id)
    if (item && delta !== 0) {
      if (item.stok + delta < 0) throw new AppError('Stok saat ini tidak mencukupi untuk pengurangan tersebut.', 400)
      item.stok += delta
      item.updated_at = new Date().toISOString()
    }
    if (input.tanggal !== undefined) rec.tanggal = input.tanggal.trim() || rec.tanggal
    rec.jumlah = nextJumlah
    if (input.catatan !== undefined) rec.catatan = input.catatan.trim()
    this.addLog({
      action: 'STOCK_IN_UPDATE',
      module: 'Barang Masuk',
      entity_id: id,
      entity_label: rec.batch_code,
      description: `Mengubah Barang Masuk ${rec.batch_code}: ${oldJumlah} → ${nextJumlah}`,
      actor,
    })
    return { ...rec }
  }

  async deleteStockIn(id: string, actor: ActivityActor): Promise<void> {
    const idx = this.state.stockIn.findIndex((r) => r.id === id)
    if (idx === -1) throw new AppError('Catatan barang masuk tidak ditemukan.', 404)
    const rec = this.state.stockIn[idx]
    const item = this.state.items.find((i) => i.id === rec.item_id)
    if (item) {
      if (item.stok - rec.jumlah < 0) throw new AppError('Stok saat ini lebih kecil dari jumlah masuk yang akan dihapus.', 400)
      item.stok -= rec.jumlah
      item.updated_at = new Date().toISOString()
    }
    this.state.stockIn.splice(idx, 1)
    this.addLog({
      action: 'STOCK_IN_DELETE',
      module: 'Barang Masuk',
      entity_id: id,
      entity_label: rec.batch_code,
      description: `Menghapus Barang Masuk ${rec.batch_code} (${rec.nama_barang})`,
      actor,
    })
  }

  async listStockOut(): Promise<StockOutRecord[]> {
    return [...this.state.stockOut].sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at),
    )
  }

  private validateStockLocal(lines: Array<{ item_id: string; qty: number }>): {
    itemMap: Map<string, Item>
    requestedMap: Map<string, number>
  } {
    const requestedMap = aggregateRequestedQty(lines)
    const itemMap = new Map<string, Item>()
    for (const [itemId, reqQty] of requestedMap.entries()) {
      const item = this.state.items.find((i) => i.id === itemId)
      if (!item) throw new AppError('Salah satu barang tidak ditemukan.', 404)
      if (item.stok < reqQty) {
        throw new AppError(
          `Stok tidak mencukupi untuk "${item.nama} (${item.ukuran})" [${item.kode}]. Tersedia ${item.stok} ${item.satuan}, diminta ${reqQty} ${item.satuan}.`,
          400,
        )
      }
      itemMap.set(itemId, item)
    }
    return { itemMap, requestedMap }
  }

  async createStockOutBatch(
    input: CreateStockOutBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockOutRecord[]; batch_code: string }> {
    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal pengeluaran wajib diisi.', 400)

    let batchCode = ''
    let recipe: RecipeRecord | null = null
    let lines: Array<{ item_id: string; qty: number }> = []

    if (input.source === 'recipe') {
      recipe = this.state.recipes.find((r) => r.id === input.recipe_id && r.recipe_type === 'out') || null
      if (!recipe) throw new AppError('Resep barang keluar tidak ditemukan.', 404)
      if (recipe.status !== 'pending') throw new AppError(`Resep ${recipe.recipe_code} sudah diproses.`, 400)
      batchCode = recipe.recipe_code
      lines = recipe.items.filter((x) => x.item_id).map((x) => ({ item_id: x.item_id!, qty: x.qty }))
    } else {
      lines = (input.items || []).map((x) => ({ item_id: x.item_id, qty: Math.floor(Number(x.jumlah)) }))
      aggregateRequestedQty(lines)
      this.state.bkSeq += 1
      batchCode = formatSeqCode('BK', this.state.bkSeq)
    }

    const { itemMap, requestedMap } = this.validateStockLocal(lines)
    const now = new Date().toISOString()

    for (const [itemId, reqQty] of requestedMap.entries()) {
      const it = itemMap.get(itemId)!
      it.stok -= reqQty
      it.updated_at = now
    }

    const created: StockOutRecord[] = []
    for (const line of lines) {
      const it = itemMap.get(line.item_id)!
      const rec: StockOutRecord = {
        id: crypto.randomUUID(),
        batch_code: batchCode,
        tanggal,
        item_id: it.id,
        kode_barang: it.kode,
        nama_barang: it.nama,
        ukuran: it.ukuran,
        satuan: it.satuan,
        jumlah: line.qty,
        source: input.source,
        recipe_id: recipe?.id || null,
        recipe_code: recipe?.recipe_code || null,
        catatan: (input.catatan || '').trim() || (recipe ? `Resep Atasan ${recipe.recipe_code}` : ''),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
        created_at: now,
      }
      this.state.stockOut.unshift(rec)
      created.push(rec)
    }

    if (recipe) {
      recipe.status = 'processed'
      recipe.processed_by = actor.id
      recipe.processed_by_name = actor.name
      recipe.processed_at = now
    }

    this.addLog({
      action: 'STOCK_OUT',
      module: 'Barang Keluar',
      entity_id: recipe?.id || created[0]?.id || null,
      entity_label: batchCode,
      description: `Mencatat Barang Keluar ${batchCode} (${lines.length} jenis barang)`,
      actor,
    })

    return { records: created, batch_code: batchCode }
  }

  async updateStockOut(id: string, input: UpdateStockOutInput, actor: ActivityActor): Promise<StockOutRecord> {
    const rec = this.state.stockOut.find((r) => r.id === id)
    if (!rec) throw new AppError('Catatan barang keluar tidak ditemukan.', 404)
    if (rec.source === 'po' || rec.po_id) {
      throw new AppError('Barang keluar dari Pesanan / PO hanya dapat diubah melalui menu Pesanan / PO.', 400)
    }
    const oldJumlah = rec.jumlah
    const nextJumlah = input.jumlah !== undefined ? Math.floor(Number(input.jumlah)) : oldJumlah
    if (!Number.isFinite(nextJumlah) || nextJumlah <= 0) throw new AppError('Jumlah harus lebih dari 0.', 400)
    const delta = nextJumlah - oldJumlah
    const item = this.state.items.find((i) => i.id === rec.item_id)
    if (item && delta !== 0) {
      if (item.stok - delta < 0) throw new AppError('Stok tidak mencukupi untuk penambahan barang keluar.', 400)
      item.stok -= delta
      item.updated_at = new Date().toISOString()
    }
    if (input.tanggal !== undefined) rec.tanggal = input.tanggal.trim() || rec.tanggal
    rec.jumlah = nextJumlah
    if (input.catatan !== undefined) rec.catatan = input.catatan.trim()
    this.addLog({
      action: 'STOCK_OUT_UPDATE',
      module: 'Barang Keluar',
      entity_id: id,
      entity_label: rec.batch_code,
      description: `Mengubah Barang Keluar ${rec.batch_code}: ${oldJumlah} → ${nextJumlah}`,
      actor,
    })
    return { ...rec }
  }

  async deleteStockOut(id: string, actor: ActivityActor): Promise<void> {
    const idx = this.state.stockOut.findIndex((r) => r.id === id)
    if (idx === -1) throw new AppError('Catatan barang keluar tidak ditemukan.', 404)
    const rec = this.state.stockOut[idx]
    if (rec.source === 'po' || rec.po_id) {
      throw new AppError('Barang keluar dari Pesanan / PO hanya dapat dihapus melalui menu Pesanan / PO.', 400)
    }
    const item = this.state.items.find((i) => i.id === rec.item_id)
    if (item) {
      item.stok += rec.jumlah
      item.updated_at = new Date().toISOString()
    }
    this.state.stockOut.splice(idx, 1)
    this.addLog({
      action: 'STOCK_OUT_DELETE',
      module: 'Barang Keluar',
      entity_id: id,
      entity_label: rec.batch_code,
      description: `Menghapus Barang Keluar ${rec.batch_code} (${rec.nama_barang})`,
      actor,
    })
  }

  async listPOs(): Promise<PurchaseOrderSummary[]> {
    return [...this.state.pos]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((po) => {
        const invs = this.state.invoices.filter((i) => i.po_id === po.id)
        const lines = this.state.poItems.filter((x) => x.po_id === po.id)
        const pays = this.state.poPayments.filter((x) => x.po_id === po.id)
        const total = lines.reduce((s, x) => s + x.subtotal, 0)
        const paid = pays.reduce((s, x) => s + x.amount, 0)
        return {
          ...po,
          invoice_count: invs.length,
          item_line_count: lines.length,
          item_ids: [...new Set(lines.map((l) => l.item_id).filter(Boolean))],
          total_amount: total,
          paid_amount: paid,
          remaining_amount: Math.max(0, total - paid),
          status: computePaymentStatus(total, paid),
        }
      })
  }

  async getPODetail(poId: string): Promise<PurchaseOrderDetail> {
    const po = this.state.pos.find((p) => p.id === poId)
    if (!po) throw new AppError('PO tidak ditemukan.', 404)

    const invRows = this.state.invoices
      .filter((i) => i.po_id === poId)
      .sort((a, b) => a.sequence_no - b.sequence_no)
    const allItems = sortPOItemsAsc(this.state.poItems.filter((x) => x.po_id === poId))
    const allPayments = sortPOPaymentsAsc(this.state.poPayments.filter((x) => x.po_id === poId))

    const invoices: POInvoiceSummary[] = invRows.map((inv) => {
      const invItems = allItems.filter((x) => x.invoice_id === inv.id)
      const invPays = allPayments.filter((x) => x.invoice_id === inv.id)
      const total = invItems.reduce((s, x) => s + x.subtotal, 0)
      const paid = invPays.reduce((s, x) => s + x.amount, 0)
      return {
        ...inv,
        total_amount: total,
        paid_amount: paid,
        remaining_amount: Math.max(0, total - paid),
        status: computePaymentStatus(total, paid),
        items: invItems,
        payments: invPays,
      }
    })

    const totalAmount = invoices.reduce((s, x) => s + x.total_amount, 0)
    const paidAmount = invoices.reduce((s, x) => s + x.paid_amount, 0)

    return {
      ...po,
      invoice_count: invoices.length,
      item_line_count: allItems.length,
      total_amount: totalAmount,
      paid_amount: paidAmount,
      remaining_amount: Math.max(0, totalAmount - paidAmount),
      status: computePaymentStatus(totalAmount, paidAmount),
      invoices,
      items: allItems,
      payments: allPayments,
    }
  }

  async createPO(input: CreatePOInput, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const customerName = (input.customer_name || '').trim()
    const orderDate = (input.order_date || '').trim()
    if (!customerName) throw new AppError('Nama pemesan wajib diisi.', 400)
    if (!orderDate) throw new AppError('Tanggal pesan wajib diisi.', 400)

    const { itemMap, requestedMap } = this.validateStockLocal(input.items)
    const grandTotal = input.items.reduce((s, l) => {
      const it = itemMap.get(l.item_id)!
      const rawPrice = l.unit_price !== undefined ? Number(l.unit_price) : it.harga
      const unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : it.harga
      return s + unitPrice * Math.floor(Number(l.qty))
    }, 0)

    const initialPay = Number(input.initial_payment_amount || 0)
    if (!Number.isFinite(initialPay) || initialPay < 0) throw new AppError('Pembayaran awal tidak valid.', 400)
    if (initialPay > grandTotal) throw new AppError('Pembayaran awal melebihi total tagihan.', 400)

    this.state.poSeq += 1
    const poNumber = formatPONumber(this.state.poSeq)
    const invoiceNumber = formatInvoiceNumber(poNumber, 1)
    const now = new Date().toISOString()
    const poId = crypto.randomUUID()
    const invId = crypto.randomUUID()

    this.state.pos.unshift({
      id: poId,
      po_number: poNumber,
      customer_name: customerName,
      order_date: orderDate,
      notes: (input.notes || '').trim(),
      delivery_address: (input.delivery_address || '').trim(),
      delivery_lat: input.delivery_lat ?? null,
      delivery_lng: input.delivery_lng ?? null,
      created_by_name: actor.name,
      created_by_role: actor.role,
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

    for (const line of input.items) {
      const item = itemMap.get(line.item_id)!
      const qty = Math.floor(Number(line.qty))
      const rawPrice = line.unit_price !== undefined ? Number(line.unit_price) : item.harga
      const unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : item.harga
      this.state.poItems.push({
        id: crypto.randomUUID(),
        po_id: poId,
        invoice_id: invId,
        invoice_number: invoiceNumber,
        item_id: item.id,
        order_date: orderDate,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        qty,
        unit_price: unitPrice,
        subtotal: unitPrice * qty,
        created_at: now,
      })
      this.state.stockOut.unshift({
        id: crypto.randomUUID(),
        batch_code: poNumber,
        tanggal: orderDate,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        jumlah: qty,
        source: 'po',
        po_id: poId,
        po_number: poNumber,
        invoice_number: invoiceNumber,
        customer_name: customerName,
        catatan: `Pesanan otomatis ${poNumber} (${invoiceNumber}) — ${customerName}`,
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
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
        payment_date: (input.initial_payment_date || orderDate).trim(),
        amount: initialPay,
        remaining_after: Math.max(0, grandTotal - initialPay),
        notes: (input.initial_payment_notes || 'Pembayaran awal').trim(),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
        created_at: now,
      })
    }

    this.addLog({
      action: 'PO_CREATE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: poNumber,
      description: `Membuat ${poNumber} untuk ${customerName} (total Rp${grandTotal.toLocaleString('id-ID')})`,
      actor,
    })

    return this.getPODetail(poId)
  }

  async updatePO(poId: string, input: UpdatePOInput, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const po = this.state.pos.find((p) => p.id === poId)
    if (!po) throw new AppError('PO tidak ditemukan.', 404)
    if (input.customer_name !== undefined) {
      const c = input.customer_name.trim()
      if (!c) throw new AppError('Nama pemesan wajib diisi.', 400)
      po.customer_name = c
    }
    if (input.order_date !== undefined) {
      const d = input.order_date.trim()
      if (!d) throw new AppError('Tanggal pesan wajib diisi.', 400)
      po.order_date = d
    }
    if (input.notes !== undefined) po.notes = input.notes.trim()

    if (Array.isArray(input.items)) {
      for (const patchLine of input.items) {
        const line = this.state.poItems.find((x) => x.id === patchLine.id && x.po_id === poId)
        if (!line) throw new AppError('Baris barang PO tidak ditemukan.', 404)
        const newQty = Math.floor(Number(patchLine.qty))
        const newPrice = Number(patchLine.unit_price)
        if (!Number.isFinite(newQty) || newQty <= 0) throw new AppError('Jumlah harus > 0.', 400)
        if (!Number.isFinite(newPrice) || newPrice < 0) throw new AppError('Harga tidak valid.', 400)
        const delta = newQty - line.qty
        const it = this.state.items.find((i) => i.id === line.item_id)
        if (it && delta !== 0) {
          if (delta > 0 && it.stok < delta) throw new AppError(`Stok "${it.nama}" tidak mencukupi.`, 400)
          it.stok -= delta
          it.updated_at = new Date().toISOString()
        }
        line.qty = newQty
        line.unit_price = newPrice
        line.subtotal = newQty * newPrice
      }
    }
    this.addLog({
      action: 'PO_UPDATE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: po.po_number,
      description: `Mengubah ${po.po_number} (${po.customer_name})`,
      actor,
    })
    return this.getPODetail(poId)
  }

  async deletePO(poId: string, actor: ActivityActor): Promise<void> {
    const idx = this.state.pos.findIndex((p) => p.id === poId)
    if (idx === -1) throw new AppError('PO tidak ditemukan.', 404)
    const po = this.state.pos[idx]
    const lines = this.state.poItems.filter((x) => x.po_id === poId)
    for (const line of lines) {
      const it = this.state.items.find((i) => i.id === line.item_id)
      if (it) {
        it.stok += line.qty
        it.updated_at = new Date().toISOString()
      }
    }
    this.state.pos.splice(idx, 1)
    this.state.invoices = this.state.invoices.filter((x) => x.po_id !== poId)
    this.state.poItems = this.state.poItems.filter((x) => x.po_id !== poId)
    this.state.poPayments = this.state.poPayments.filter((x) => x.po_id !== poId)
    this.state.stockOut = this.state.stockOut.filter((x) => x.po_id !== poId)
    this.addLog({
      action: 'PO_DELETE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: po.po_number,
      description: `Menghapus ${po.po_number} (${po.customer_name})`,
      actor,
    })
  }

  async addPOItems(poId: string, input: AddPOItemsInput, actor: ActivityActor): Promise<PurchaseOrderDetail> {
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
      const rawPrice = line.unit_price !== undefined ? Number(line.unit_price) : item.harga
      const unitPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : item.harga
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
        unit_price: unitPrice,
        subtotal: unitPrice * qty,
        created_at: now,
      })
      this.state.stockOut.unshift({
        id: crypto.randomUUID(),
        batch_code: po.po_number,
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
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
        created_at: now,
      })
    }

    this.addLog({
      action: 'PO_ADD_ITEMS',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: targetInv.invoice_number,
      description: `Menambah ${input.items.length} baris pesanan ke ${po.po_number} (${targetInv.invoice_number})`,
      actor,
    })

    return this.getPODetail(poId)
  }

  async recordPOPayment(
    poId: string,
    input: CreatePOPaymentInput,
    actor: ActivityActor,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }> {
    const paymentDate = (input.payment_date || '').trim()
    const amount = Number(input.amount)
    if (!paymentDate) throw new AppError('Tanggal bayar wajib diisi.', 400)
    if (!Number.isFinite(amount) || amount <= 0) throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)

    const detail = await this.getPODetail(poId)
    const invoice = detail.invoices.find((i) => i.id === input.invoice_id)
    if (!invoice) throw new AppError('Invoice tujuan tidak ditemukan pada PO ini.', 404)
    if (invoice.remaining_amount <= 0) throw new AppError(`Invoice ${invoice.invoice_number} sudah lunas.`, 400)
    if (amount > invoice.remaining_amount) {
      throw new AppError(`Nominal melebihi sisa tagihan invoice ${invoice.invoice_number}.`, 400)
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
      created_by: actor.id,
      created_by_name: actor.name,
      created_by_role: actor.role,
      created_at: new Date().toISOString(),
    }
    this.state.poPayments.push(payment)

    this.addLog({
      action: 'PO_PAYMENT',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: payment.receipt_number,
      description: `Mencatat pembayaran ${payment.receipt_number} Rp${amount.toLocaleString('id-ID')} (${invoice.invoice_number})`,
      actor,
    })

    const updatedPo = await this.getPODetail(poId)
    return { po: updatedPo, payment }
  }

  async updatePOPayment(
    poId: string,
    paymentId: string,
    input: UpdatePOPaymentInput,
    actor: ActivityActor,
  ): Promise<{ po: PurchaseOrderDetail; payment: POPaymentRecord }> {
    const detail = await this.getPODetail(poId)
    const existing = this.state.poPayments.find((p) => p.id === paymentId && p.po_id === poId)
    if (!existing) throw new AppError('Data pembayaran tidak ditemukan pada PO ini.', 404)

    const invoice = detail.invoices.find((i) => i.id === existing.invoice_id)
    if (!invoice) throw new AppError('Invoice terkait pembayaran tidak ditemukan.', 404)

    const nextDate = input.payment_date !== undefined ? input.payment_date.trim() : existing.payment_date
    const nextAmount = input.amount !== undefined ? Number(input.amount) : existing.amount
    const nextNotes = input.notes !== undefined ? input.notes.trim() : existing.notes

    if (!nextDate) throw new AppError('Tanggal pembayaran wajib diisi.', 400)
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)

    const otherPaidTotal = invoice.payments
      .filter((p) => p.id !== paymentId)
      .reduce((sum, p) => sum + p.amount, 0)
    const maxAllowed = Math.max(0, invoice.total_amount - otherPaidTotal)
    if (nextAmount > maxAllowed) {
      throw new AppError(`Nominal pembayaran melebihi batas tagihan invoice ${invoice.invoice_number}.`, 400)
    }

    const oldAmount = existing.amount
    existing.payment_date = nextDate
    existing.amount = nextAmount
    existing.notes = nextNotes

    const invPayments = this.state.poPayments
      .filter((p) => p.invoice_id === invoice.id)
      .sort((a, b) => a.payment_date.localeCompare(b.payment_date) || a.created_at.localeCompare(b.created_at))

    let runningPaid = 0
    for (const p of invPayments) {
      runningPaid += p.amount
      p.remaining_after = Math.max(0, invoice.total_amount - runningPaid)
    }

    this.addLog({
      action: 'PO_PAYMENT_UPDATE',
      module: 'Pesanan / PO',
      entity_id: poId,
      entity_label: existing.receipt_number,
      description: `Mengubah pembayaran ${existing.receipt_number} (${invoice.invoice_number}): Rp${oldAmount.toLocaleString('id-ID')} -> Rp${nextAmount.toLocaleString('id-ID')}`,
      actor,
    })

    const updatedPo = await this.getPODetail(poId)
    const updatedPayment = updatedPo.payments.find((p) => p.id === paymentId)!
    return { po: updatedPo, payment: updatedPayment }
  }

  async listStockOpnames(): Promise<StockOpnameRecord[]> {
    return [...this.state.stockOpnames].sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at),
    )
  }

  async createStockOpnameBatch(
    input: CreateStockOpnameBatchInput,
    actor: ActivityActor,
  ): Promise<{ records: StockOpnameRecord[]; batch_code: string }> {
    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal opname wajib diisi.', 400)
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new AppError('Minimal ada 1 barang yang di-opname.', 400)
    }

    this.state.soSeq += 1
    const batchCode = formatSeqCode('SO', this.state.soSeq)
    const now = new Date().toISOString()
    const created: StockOpnameRecord[] = []

    for (const row of input.items) {
      const item = this.state.items.find((i) => i.id === row.item_id)
      if (!item) throw new AppError('Barang tidak ditemukan.', 404)
      const stokFisik = Math.floor(Number(row.stok_fisik))
      if (!Number.isFinite(stokFisik) || stokFisik < 0) throw new AppError('Stok fisik tidak boleh negatif.', 400)

      const stokSistem = item.stok
      const selisih = stokFisik - stokSistem
      item.stok = stokFisik
      item.updated_at = now

      const rec: StockOpnameRecord = {
        id: crypto.randomUUID(),
        batch_code: batchCode,
        tanggal,
        item_id: item.id,
        kode_barang: item.kode,
        nama_barang: item.nama,
        ukuran: item.ukuran,
        satuan: item.satuan,
        stok_sistem: stokSistem,
        stok_fisik: stokFisik,
        selisih,
        status_selisih: computeDiffStatus(selisih),
        catatan: (row.catatan || '').trim(),
        created_by: actor.id,
        created_by_name: actor.name,
        created_by_role: actor.role,
        created_at: now,
      }
      this.state.stockOpnames.unshift(rec)
      created.push(rec)
    }

    this.addLog({
      action: 'STOCK_OPNAME',
      module: 'Stock Opname',
      entity_id: created[0]?.id || null,
      entity_label: batchCode,
      description: `Menyimpan Stock Opname ${batchCode} (${created.length} barang)`,
      actor,
    })

    return { records: created, batch_code: batchCode }
  }

  async updateStockOpname(id: string, input: UpdateStockOpnameInput, actor: ActivityActor): Promise<StockOpnameRecord> {
    const rec = this.state.stockOpnames.find((r) => r.id === id)
    if (!rec) throw new AppError('Catatan stock opname tidak ditemukan.', 404)
    const oldFisik = rec.stok_fisik
    const nextFisik = input.stok_fisik !== undefined ? Math.floor(Number(input.stok_fisik)) : oldFisik
    if (!Number.isFinite(nextFisik) || nextFisik < 0) throw new AppError('Stok aktual tidak boleh negatif.', 400)
    const delta = nextFisik - oldFisik
    const item = this.state.items.find((i) => i.id === rec.item_id)
    if (item && delta !== 0) {
      item.stok = Math.max(0, item.stok + delta)
      item.updated_at = new Date().toISOString()
    }
    if (input.tanggal !== undefined) rec.tanggal = input.tanggal.trim() || rec.tanggal
    rec.stok_fisik = nextFisik
    rec.selisih = nextFisik - rec.stok_sistem
    rec.status_selisih = computeDiffStatus(rec.selisih)
    if (input.catatan !== undefined) rec.catatan = input.catatan.trim()
    this.addLog({
      action: 'STOCK_OPNAME_UPDATE',
      module: 'Stock Opname',
      entity_id: id,
      entity_label: rec.batch_code,
      description: `Mengubah Stock Opname ${rec.batch_code}: aktual ${oldFisik} → ${nextFisik}`,
      actor,
    })
    return { ...rec }
  }

  async deleteStockOpname(id: string, actor: ActivityActor): Promise<void> {
    const idx = this.state.stockOpnames.findIndex((r) => r.id === id)
    if (idx === -1) throw new AppError('Catatan stock opname tidak ditemukan.', 404)
    const rec = this.state.stockOpnames[idx]
    const item = this.state.items.find((i) => i.id === rec.item_id)
    if (item && rec.selisih !== 0) {
      item.stok = Math.max(0, item.stok - rec.selisih)
      item.updated_at = new Date().toISOString()
    }
    this.state.stockOpnames.splice(idx, 1)
    this.addLog({
      action: 'STOCK_OPNAME_DELETE',
      module: 'Stock Opname',
      entity_id: id,
      entity_label: rec.batch_code,
      description: `Menghapus Stock Opname ${rec.batch_code} (${rec.nama_barang})`,
      actor,
    })
  }

  async listActivities(limit = 200): Promise<ActivityLogRecord[]> {
    return this.state.activities.slice(0, limit)
  }

  async getDashboard(): Promise<DashboardSummary> {
    const [settings, items, pos, stockIn, stockOut, activities, recipes] = await Promise.all([
      this.getSettings(),
      this.listItems(),
      this.listPOs(),
      this.listStockIn(),
      this.listStockOut(),
      this.listActivities(10),
      this.listRecipes(),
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
      pending_recipe_in_count: recipes.filter((r) => r.recipe_type === 'in' && r.status === 'pending').length,
      pending_recipe_out_count: recipes.filter((r) => r.recipe_type === 'out' && r.status === 'pending').length,
      edited_recipes_count: recipes.filter((r) => r.is_edited).length,
      low_stock_items: lowStockItems.slice(0, 8),
      recent_pos: pos.slice(0, 6),
      recent_stock_in: stockIn.slice(0, 6),
      recent_stock_out: stockOut.slice(0, 6),
      flow_stock_in: stockIn.map((r) => ({ tanggal: r.tanggal, jumlah: r.jumlah })),
      flow_stock_out: stockOut.map((r) => ({ tanggal: r.tanggal, jumlah: r.jumlah })),
      recent_activities: activities.slice(0, 8),
      total_reserved_stock: 0,
      total_available_stock: items.reduce((s, i) => s + i.stok, 0),
      out_of_stock_count: items.filter((i) => i.stok <= 0).length,
      po_pending_count: 0,
      po_waiting_procurement_count: 0,
      po_ready_count: 0,
      po_shipped_count: pos.length,
      total_sales_amount: pos.reduce((s, p) => s + p.total_amount, 0),
      total_billed_amount: pos.reduce((s, p) => s + p.total_amount, 0),
      total_customer_paid: pos.reduce((s, p) => s + p.paid_amount, 0),
      total_customer_receivable: pos.reduce((s, p) => s + p.remaining_amount, 0),
      urgent_items: [],
      recent_customer_payments: [],
      storage_mode: this.mode,
    }
  }

  async getSyncVersions(): Promise<SyncVersionsMap | null> {
    return null
  }
}

export function createStore(env: Bindings): InventoryStore {
  if (isSupabaseConfigured(env)) {
    return new SupabaseStore(env)
  }
  return new LocalDemoStore()
}
