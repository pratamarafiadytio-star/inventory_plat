import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type {
  AppSettings,
  CustomerLedgerSummary,
  CustomerPaymentAllocationRecord,
  CustomerPaymentRecord,
  CustomerReceivableDocument,
  CustomerRecord,
  DashboardSummary,
  DeliveryNoteItemRecord,
  DeliveryNoteRecord,
  DeliveryNoteStatus,
  GoodsReturnItemRecord,
  GoodsReturnRecord,
  Item,
  LinkedDeleteItem,
  POItemRecord,
  POOperationalStatus,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  SalesInvoiceItemRecord,
  SalesInvoiceRecord,
  SalesInvoiceStatus,
  StockMovementRecord,
  StockOutRecord,
  StockOutTransactionType,
  SyncModule,
  UrgentItemRecord,
} from '@shared/types'
import { isSupabaseConfigured, type Bindings } from './env'
import { AppError, type ActivityActor, type InventoryStore } from './store'

export interface ItemMetaEntry {
  code_jr_care: string
  spesifikasi: string
  is_active: boolean
}

export interface POItemMetaEntry {
  code_jr_care: string
  reserved_qty: number
  dispatched_qty: number
  stock_deducted_qty?: number
  shortage_qty: number
}

export interface POMetaEntry {
  customer_id: string | null
  patient_name: string
  is_jr_care?: boolean
  delivery_date: string | null
  subtotal_amount: number
  pph_percent: number
  pph_amount: number
  grand_total: number
  po_status: POOperationalStatus
  stock_deducted: boolean
  stock_deducted_at: string | null
  stock_deducted_by_name: string
  item_meta: Record<string, POItemMetaEntry>
}

export interface StockOutMetaEntry {
  customer_id: string | null
  customer_name: string
  code_jr_care: string
  patient_name: string
  is_jr_care?: boolean
  delivery_date: string | null
  transaction_type: StockOutTransactionType
  unit_price: number
  subtotal: number
  stock_deducted: boolean
  stock_deducted_at: string | null
  delivery_note_id: string | null
}

export interface CompanyConfigMeta {
  language: 'id' | 'en'
  company_email: string
  company_fax: string
  company_siup: string
  company_npwp: string
  company_ipak: string
  company_website: string
  company_stamp: string
  bank_name: string
  bank_account_number: string
  bank_account_holder: string
  dn_prefix: string
  dn_next_seq: number
  invoice_prefix: string
  invoice_next_seq: number
  return_prefix: string
  return_next_seq: number
  payment_next_seq: number
  recipe_out_next_seq: number
  default_ppn_percent: number
  default_pph_percent: number
}

interface V4StateBlob {
  company: CompanyConfigMeta
  item_meta: Record<string, ItemMetaEntry>
  customers: CustomerRecord[]
  po_meta: Record<string, POMetaEntry>
  stock_out_meta: Record<string, StockOutMetaEntry>
  delivery_notes: DeliveryNoteRecord[]
  sales_invoices: SalesInvoiceRecord[]
  customer_payments: CustomerPaymentRecord[]
  goods_returns: GoodsReturnRecord[]
  stock_movements: StockMovementRecord[]
}

const V4_BLOB_KEY = '__jrcare_v4__'

const DEFAULT_COMPANY_CONFIG: CompanyConfigMeta = {
  language: 'id',
  company_email: 'gbwmedica@gmail.com',
  company_fax: '',
  company_siup: '8120319100766',
  company_npwp: '31.277.490.4-517.000',
  company_ipak: 'FK.01.01/VI/065-e/2019',
  company_website: 'https://www.globalbagjawiratama.co.id',
  company_stamp: '/gbw-stamp.png',
  bank_name: 'Bank BNI',
  bank_account_number: '231407343',
  bank_account_holder: 'PT Global Bagja Wiratama',
  dn_prefix: 'DN/GWB/2026/',
  dn_next_seq: 1,
  invoice_prefix: 'FP/GWB/2026/',
  invoice_next_seq: 1,
  return_prefix: 'RTR/GWB/2026/',
  return_next_seq: 1,
  payment_next_seq: 1,
  recipe_out_next_seq: 1,
  default_ppn_percent: 11,
  default_pph_percent: 2,
}

function createEmptyV4State(): V4StateBlob {
  return {
    company: { ...DEFAULT_COMPANY_CONFIG },
    item_meta: {},
    customers: [],
    po_meta: {},
    stock_out_meta: {},
    delivery_notes: [],
    sales_invoices: [],
    customer_payments: [],
    goods_returns: [],
    stock_movements: [],
  }
}

let memoryV4State: V4StateBlob = createEmptyV4State()

export function invalidateJRCareCache() {
  // No cross-request isolate cache is kept for Supabase V4 state to prevent stale reads across Cloudflare Workers isolates.
}

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function roundMoney(v: number): number {
  return Math.round(v)
}

function normKey(s: string | null | undefined): string {
  return (s || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function padSeq(n: number, width = 3): string {
  return String(Math.max(1, Math.floor(n))).padStart(width, '0')
}

function normalizePrefix(prefix: string, fallback: string): string {
  const clean = (prefix || '').trim()
  return clean || fallback
}

function isMissingTableOrCol(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const code = String(err.code || '')
  const msg = String(err.message || '')
  return (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    /could not find the table|could not find the.*column|does not exist/i.test(msg)
  )
}

export function validateDuplicateLines(
  lines: Array<{ item_id: string }>,
  itemMap: Map<string, Item>,
): void {
  const seenByItemId = new Map<string, number>()
  const seenByCombo = new Map<string, number>()

  for (let i = 0; i < lines.length; i += 1) {
    const id = (lines[i]?.item_id || '').trim()
    if (!id) continue
    const item = itemMap.get(id)
    const existingById = seenByItemId.get(id)
    if (existingById !== undefined) {
      const nama = item?.nama || 'Barang'
      const ukuran = item?.ukuran || '-'
      throw new AppError(
        `Barang ${nama} ukuran ${ukuran} sudah ditambahkan pada urutan ke-${existingById + 1}. Silakan ubah jumlah pada item tersebut.`,
        400,
      )
    }
    if (item) {
      const combo = `${normKey(item.nama)}::${normKey(item.spesifikasi)}::${normKey(item.ukuran)}`
      const existingByCombo = seenByCombo.get(combo)
      if (existingByCombo !== undefined) {
        throw new AppError(
          `Barang ${item.nama} ukuran ${item.ukuran} sudah ditambahkan pada urutan ke-${existingByCombo + 1}. Silakan ubah jumlah pada item tersebut.`,
          400,
        )
      }
      seenByCombo.set(combo, i)
    }
    seenByItemId.set(id, i)
  }
}

export class JRCareService {
  private readonly sb: SupabaseClient | null
  private readonly baseStore: InventoryStore
  private reqState: V4StateBlob | null = null

  constructor(env: Bindings, baseStore: InventoryStore) {
    this.baseStore = baseStore
    this.sb = isSupabaseConfigured(env)
      ? createClient(env.SUPABASE_URL.trim(), env.SUPABASE_SERVICE_ROLE_KEY.trim(), {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null
  }

  private async loadState(forceFresh = false): Promise<V4StateBlob> {
    if (!this.sb) {
      return memoryV4State
    }
    if (!forceFresh && this.reqState) {
      return this.reqState
    }
    const { data, error } = await this.sb
      .from('app_settings')
      .select('item_name_photos')
      .eq('id', 1)
      .maybeSingle()

    if (error) {
      throw new AppError(`Gagal membaca data transaksi dari database: ${error.message}`, 500)
    }

    const rawPhotos =
      data && typeof data.item_name_photos === 'object' && data.item_name_photos !== null
        ? (data.item_name_photos as Record<string, unknown>)
        : {}

    const rawBlob = rawPhotos[V4_BLOB_KEY]
    let parsed: Partial<V4StateBlob> = {}
    if (typeof rawBlob === 'string' && rawBlob.trim()) {
      try {
        parsed = JSON.parse(rawBlob) as Partial<V4StateBlob>
      } catch {
        throw new AppError('Data state JR Care di database korup atau tidak terbaca lengkap. Coba muat ulang.', 500)
      }
    } else if (rawBlob && typeof rawBlob === 'object') {
      parsed = rawBlob as Partial<V4StateBlob>
    }

    const state: V4StateBlob = {
      company: {
        ...DEFAULT_COMPANY_CONFIG,
        ...(parsed.company || {}),
      },
      item_meta: { ...(parsed.item_meta || {}) },
      customers: Array.isArray(parsed.customers) ? parsed.customers : [],
      po_meta: { ...(parsed.po_meta || {}) },
      stock_out_meta: { ...(parsed.stock_out_meta || {}) },
      delivery_notes: Array.isArray(parsed.delivery_notes) ? parsed.delivery_notes : [],
      sales_invoices: Array.isArray(parsed.sales_invoices) ? parsed.sales_invoices : [],
      customer_payments: Array.isArray(parsed.customer_payments) ? parsed.customer_payments : [],
      goods_returns: Array.isArray(parsed.goods_returns) ? parsed.goods_returns : [],
      stock_movements: Array.isArray(parsed.stock_movements) ? parsed.stock_movements : [],
    }

    this.reqState = state
    return state
  }

  private async bumpSyncModules(modules: SyncModule[]): Promise<void> {
    if (!this.sb || modules.length === 0) return
    const unique = Array.from(new Set(modules))
    try {
      const { data: existing } = await this.sb
        .from('sync_versions')
        .select('module, version')
        .in('module', unique)
      const curMap = new Map<string, number>()
      for (const row of existing || []) {
        curMap.set(String(row.module), toNum(row.version, 1))
      }
      const now = new Date().toISOString()
      await this.sb.from('sync_versions').upsert(
        unique.map((mod) => ({
          module: mod,
          version: (curMap.get(mod) || 1) + 1,
          updated_at: now,
        })),
        { onConflict: 'module' },
      )
    } catch {
      // Ignore if sync_versions table has not been migrated yet
    }
  }

  private async saveState(state: V4StateBlob, bumpModules?: SyncModule[]): Promise<void> {
    if (!this.sb) {
      memoryV4State = state
      return
    }
    const { data, error: readErr } = await this.sb
      .from('app_settings')
      .select('item_name_photos')
      .eq('id', 1)
      .maybeSingle()

    if (readErr) {
      throw new AppError(`Gagal membaca pengaturan sebelum menyimpan state: ${readErr.message}`, 500)
    }

    const existingPhotos: Record<string, unknown> =
      data && typeof data.item_name_photos === 'object' && data.item_name_photos !== null
        ? { ...(data.item_name_photos as Record<string, unknown>) }
        : {}

    existingPhotos[V4_BLOB_KEY] = JSON.stringify(state)

    const { error } = await this.sb
      .from('app_settings')
      .update({
        item_name_photos: existingPhotos,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)

    if (error) {
      throw new AppError(`Gagal menyimpan state JR Care: ${error.message}`, 500)
    }
    this.reqState = state
    if (bumpModules && bumpModules.length > 0) {
      await this.bumpSyncModules(bumpModules)
    }
  }

  private async tryMirrorNativeTable(
    table: string,
    op: 'upsert' | 'insert' | 'delete',
    payload: Record<string, unknown> | Array<Record<string, unknown>>,
    matchCol = 'id',
    matchVal?: string,
  ): Promise<void> {
    if (!this.sb) return
    try {
      if (op === 'delete' && matchVal) {
        await this.sb.from(table).delete().eq(matchCol, matchVal)
      } else if (op === 'upsert') {
        await this.sb.from(table).upsert(payload)
      } else if (op === 'insert') {
        await this.sb.from(table).insert(payload)
      }
    } catch {
    }
  }

  private async logActivity(
    actor: ActivityActor,
    action: string,
    module: string,
    entityId: string | null,
    entityLabel: string,
    description: string,
  ): Promise<void> {
    if (!this.sb) return
    try {
      await this.sb.from('activity_logs').insert({
        action,
        module,
        entity_id: entityId,
        entity_label: entityLabel,
        description,
        actor_id: actor.id,
        actor_name: actor.name,
        actor_email: actor.email,
        actor_role: actor.role,
      })
    } catch {
    }
  }

  private pushMovement(
    state: V4StateBlob,
    entry: Omit<StockMovementRecord, 'id' | 'created_at'>,
  ): StockMovementRecord {
    const rec: StockMovementRecord = {
      id: crypto.randomUUID(),
      ...entry,
      created_at: new Date().toISOString(),
    }
    state.stock_movements.unshift(rec)
    if (state.stock_movements.length > 2000) {
      state.stock_movements = state.stock_movements.slice(0, 2000)
    }
    void this.tryMirrorNativeTable('stock_movements', 'insert', rec as unknown as Record<string, unknown>)
    return rec
  }

  private computeReservedMap(state: V4StateBlob, activePOIds?: Set<string>): Map<string, number> {
    const map = new Map<string, number>()
    for (const [poId, meta] of Object.entries(state.po_meta)) {
      if (activePOIds && !activePOIds.has(poId)) continue
      if (meta.po_status === 'cancelled' || meta.po_status === 'shipped') continue
      for (const lineMeta of Object.values(meta.item_meta || {})) {
        const resv = Math.max(0, toNum(lineMeta.reserved_qty))
        if (resv <= 0) continue
      }
    }
    return map
  }

  async getEnrichedSettings(): Promise<AppSettings> {
    const [base, state] = await Promise.all([this.baseStore.getSettings(), this.loadState()])
    const cleanPhotos = { ...(base.item_name_photos || {}) }
    delete (cleanPhotos as Record<string, unknown>)[V4_BLOB_KEY]
    return {
      ...base,
      item_name_photos: cleanPhotos,
      language: state.company.language === 'en' ? 'en' : 'id',
      company_email: state.company.company_email,
      company_fax: state.company.company_fax,
      company_siup: state.company.company_siup,
      company_npwp: state.company.company_npwp,
      company_ipak: state.company.company_ipak,
      company_website: state.company.company_website,
      company_stamp: state.company.company_stamp || '/gbw-stamp.png',
      bank_name: state.company.bank_name,
      bank_account_number: state.company.bank_account_number,
      bank_account_holder: state.company.bank_account_holder,
      dn_prefix: state.company.dn_prefix,
      dn_next_seq: state.company.dn_next_seq,
      invoice_prefix: state.company.invoice_prefix,
      invoice_next_seq: state.company.invoice_next_seq,
      default_ppn_percent: state.company.default_ppn_percent,
      default_pph_percent: state.company.default_pph_percent,
      recipe_out_next_seq: state.company.recipe_out_next_seq,
    }
  }

  async updateEnrichedSettings(
    body: Record<string, unknown>,
    actor: ActivityActor,
  ): Promise<AppSettings> {
    const currentBase = await this.baseStore.getSettings()
    const baseActor: ActivityActor = { ...actor, role: 'master' }
    await this.baseStore.updateSettings(
      {
        store_name: body.store_name !== undefined ? String(body.store_name) : currentBase.store_name,
        store_logo: body.store_logo !== undefined ? String(body.store_logo) : currentBase.store_logo,
        store_tagline: body.store_tagline !== undefined ? String(body.store_tagline) : currentBase.store_tagline,
        store_address: body.store_address !== undefined ? String(body.store_address) : currentBase.store_address,
        store_phone: body.store_phone !== undefined ? String(body.store_phone) : currentBase.store_phone,
        low_stock_threshold:
          body.low_stock_threshold !== undefined
            ? Math.max(0, Math.floor(toNum(body.low_stock_threshold, currentBase.low_stock_threshold)))
            : currentBase.low_stock_threshold,
        latitude: body.latitude !== undefined ? (body.latitude as number | null) : currentBase.latitude,
        longitude: body.longitude !== undefined ? (body.longitude as number | null) : currentBase.longitude,
        size_options: (body.size_options as string[] | undefined) ?? currentBase.size_options,
        size_categories:
          (body.size_categories as AppSettings['size_categories'] | undefined) ?? currentBase.size_categories,
        unit_options: (body.unit_options as string[] | undefined) ?? currentBase.unit_options,
        item_name_options: (body.item_name_options as string[] | undefined) ?? currentBase.item_name_options,
        item_name_photos:
          (body.item_name_photos as Record<string, string> | undefined) ?? currentBase.item_name_photos,
      },
      baseActor,
    )

    const state = await this.loadState(true)
    const nextCompany: CompanyConfigMeta = {
      ...state.company,
      language:
        body.language === 'en' ? 'en' : body.language === 'id' ? 'id' : state.company.language || 'id',
      company_email:
        body.company_email !== undefined ? String(body.company_email || '').trim() : state.company.company_email,
      company_fax:
        body.company_fax !== undefined ? String(body.company_fax || '').trim() : state.company.company_fax,
      company_siup:
        body.company_siup !== undefined ? String(body.company_siup || '').trim() : state.company.company_siup,
      company_npwp:
        body.company_npwp !== undefined ? String(body.company_npwp || '').trim() : state.company.company_npwp,
      company_ipak:
        body.company_ipak !== undefined ? String(body.company_ipak || '').trim() : state.company.company_ipak,
      company_website:
        body.company_website !== undefined
          ? String(body.company_website || '').trim()
          : state.company.company_website,
      company_stamp:
        body.company_stamp !== undefined ? String(body.company_stamp || '').trim() : state.company.company_stamp,
      bank_name:
        body.bank_name !== undefined ? String(body.bank_name || '').trim() : state.company.bank_name,
      bank_account_number:
        body.bank_account_number !== undefined
          ? String(body.bank_account_number || '').trim()
          : state.company.bank_account_number,
      bank_account_holder:
        body.bank_account_holder !== undefined
          ? String(body.bank_account_holder || '').trim()
          : state.company.bank_account_holder,
      dn_prefix:
        body.dn_prefix !== undefined
          ? normalizePrefix(String(body.dn_prefix || ''), state.company.dn_prefix)
          : state.company.dn_prefix,
      dn_next_seq:
        body.dn_next_seq !== undefined
          ? Math.max(state.company.dn_next_seq, Math.floor(toNum(body.dn_next_seq, state.company.dn_next_seq)))
          : state.company.dn_next_seq,
      invoice_prefix:
        body.invoice_prefix !== undefined
          ? normalizePrefix(String(body.invoice_prefix || ''), state.company.invoice_prefix)
          : state.company.invoice_prefix,
      invoice_next_seq:
        body.invoice_next_seq !== undefined
          ? Math.max(
              state.company.invoice_next_seq,
              Math.floor(toNum(body.invoice_next_seq, state.company.invoice_next_seq)),
            )
          : state.company.invoice_next_seq,
      default_ppn_percent:
        body.default_ppn_percent !== undefined
          ? Math.max(0, Math.min(100, toNum(body.default_ppn_percent, 11)))
          : state.company.default_ppn_percent,
      default_pph_percent:
        body.default_pph_percent !== undefined
          ? Math.max(0, Math.min(100, toNum(body.default_pph_percent, 2)))
          : state.company.default_pph_percent,
    }
    state.company = nextCompany

    await this.saveState(state, ['settings', 'dashboard'])
    return this.getEnrichedSettings()
  }

  private async getReservedStockByItem(state: V4StateBlob): Promise<Map<string, number>> {
    const reservedByItem = new Map<string, number>()
    const pos = await this.baseStore.listPOs()
    const poIds = new Set(pos.map((p) => p.id))
    const activePOIds = pos
      .filter((p) => {
        const meta = state.po_meta[p.id]
        if (!meta) return false
        return meta.po_status !== 'cancelled' && meta.po_status !== 'shipped' && !meta.stock_deducted
      })
      .map((p) => p.id)

    if (activePOIds.length === 0) return reservedByItem

    const poItemsByPo = new Map<string, POItemRecord[]>()
    if (this.sb) {
      const { data } = await this.sb.from('po_items').select('*').in('po_id', activePOIds)
      for (const row of (data || []) as POItemRecord[]) {
        const arr = poItemsByPo.get(row.po_id) || []
        arr.push(row)
        poItemsByPo.set(row.po_id, arr)
      }
    } else {
      for (const id of activePOIds) {
        if (!poIds.has(id)) continue
        const d = await this.baseStore.getPODetail(id)
        poItemsByPo.set(id, d.items)
      }
    }

    for (const poId of activePOIds) {
      const meta = state.po_meta[poId]
      if (!meta) continue
      const lines = poItemsByPo.get(poId) || []
      for (const line of lines) {
        const lm = meta.item_meta[line.id]
        const resv = Math.max(0, toNum(lm?.reserved_qty, 0))
        if (resv > 0 && line.item_id) {
          reservedByItem.set(line.item_id, (reservedByItem.get(line.item_id) || 0) + resv)
        }
      }
    }
    return reservedByItem
  }

  async listEnrichedItems(includeInactive = true): Promise<Item[]> {
    const [rawItems, state] = await Promise.all([this.baseStore.listItems(), this.loadState()])
    const reservedByItem = await this.getReservedStockByItem(state)

    const enriched = rawItems.map((it) => {
      const meta = state.item_meta[it.id]
      const onHand = toNum(it.stok)
      const reserved = Math.min(Math.max(0, onHand), reservedByItem.get(it.id) || 0)
      const available = onHand < 0 ? onHand : Math.max(0, onHand - reserved)
      return {
        ...it,
        code_jr_care: meta?.code_jr_care ?? it.code_jr_care ?? '',
        spesifikasi: meta?.spesifikasi ?? it.spesifikasi ?? '',
        is_active: meta ? meta.is_active !== false : it.is_active !== false,
        reserved_stock: reserved,
        available_stock: available,
      }
    })

    return includeInactive ? enriched : enriched.filter((it) => it.is_active !== false)
  }

  async createEnrichedItem(
    body: {
      kode: string
      code_jr_care?: string
      nama: string
      spesifikasi?: string
      ukuran: string
      satuan: string
      harga: number
      foto?: string
      stok_awal: number
    },
    actor: ActivityActor,
  ): Promise<Item> {
    const existingItems = await this.listEnrichedItems(true)
    const nama = (body.nama || '').trim()
    const spesifikasi = (body.spesifikasi || '').trim()
    const ukuran = (body.ukuran || '').trim()
    const satuan = (body.satuan || 'pcs').trim() || 'pcs'
    const codeJrCare = (body.code_jr_care || '').trim()

    const dupCombo = existingItems.find(
      (it) =>
        normKey(it.nama) === normKey(nama) &&
        normKey(it.spesifikasi) === normKey(spesifikasi) &&
        normKey(it.ukuran) === normKey(ukuran) &&
        normKey(it.satuan) === normKey(satuan),
    )
    if (dupCombo) {
      throw new AppError(
        `Barang "${nama}" ukuran "${ukuran}" (${satuan}) dengan spesifikasi yang sama sudah terdaftar dengan kode "${dupCombo.kode}".`,
        409,
      )
    }

    const created = await this.baseStore.createItem(
      {
        kode: body.kode,
        nama,
        ukuran,
        satuan,
        harga: toNum(body.harga),
        foto: body.foto || '',
        stok_awal: Math.max(0, Math.floor(toNum(body.stok_awal))),
      },
      actor,
    )

    const state = await this.loadState(true)
    state.item_meta[created.id] = {
      code_jr_care: codeJrCare,
      spesifikasi,
      is_active: true,
    }

    if (created.stok_awal > 0) {
      this.pushMovement(state, {
        item_id: created.id,
        kode_barang: created.kode,
        code_jr_care: codeJrCare,
        nama_barang: created.nama,
        ukuran: created.ukuran,
        movement_type: 'stock_in',
        qty_change: created.stok_awal,
        reserved_change: 0,
        on_hand_after: created.stok,
        reserved_after: 0,
        available_after: created.stok,
        reference_type: 'item_init',
        reference_id: created.id,
        reference_number: created.kode,
        notes: 'Stok awal saat registrasi Master Barang',
        actor_id: actor.id,
        actor_name: actor.name,
      })
    }

    await this.saveState(state)
    if (this.sb) {
      const { error } = await this.sb
        .from('items')
        .update({ code_jr_care: codeJrCare, spesifikasi, is_active: true })
        .eq('id', created.id)
      if (error && !isMissingTableOrCol(error)) {
      }
    }

    return {
      ...created,
      code_jr_care: codeJrCare,
      spesifikasi,
      is_active: true,
      reserved_stock: 0,
      available_stock: created.stok,
    }
  }

  async updateEnrichedItem(
    id: string,
    body: {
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
    actor: ActivityActor,
  ): Promise<Item> {
    const existingItems = await this.listEnrichedItems(true)
    const current = existingItems.find((x) => x.id === id)
    if (!current) throw new AppError('Barang tidak ditemukan.', 404)

    const nextNama = body.nama !== undefined ? body.nama.trim() : current.nama
    const nextSpec = body.spesifikasi !== undefined ? body.spesifikasi.trim() : current.spesifikasi || ''
    const nextUkuran = body.ukuran !== undefined ? body.ukuran.trim() : current.ukuran
    const nextSatuan = body.satuan !== undefined ? body.satuan.trim() || 'pcs' : current.satuan

    const dupCombo = existingItems.find(
      (it) =>
        it.id !== id &&
        normKey(it.nama) === normKey(nextNama) &&
        normKey(it.spesifikasi) === normKey(nextSpec) &&
        normKey(it.ukuran) === normKey(nextUkuran) &&
        normKey(it.satuan) === normKey(nextSatuan),
    )
    if (dupCombo) {
      throw new AppError(
        `Barang "${nextNama}" ukuran "${nextUkuran}" (${nextSatuan}) dengan spesifikasi yang sama sudah digunakan oleh kode "${dupCombo.kode}".`,
        409,
      )
    }

    const updated = await this.baseStore.updateItem(
      id,
      {
        kode: body.kode,
        nama: body.nama,
        ukuran: body.ukuran,
        satuan: body.satuan,
        harga: body.harga,
        foto: body.foto,
      },
      actor,
    )

    const state = await this.loadState(true)
    const prevMeta = state.item_meta[id] || {
      code_jr_care: current.code_jr_care || '',
      spesifikasi: current.spesifikasi || '',
      is_active: current.is_active !== false,
    }
    const nextMeta: ItemMetaEntry = {
      code_jr_care: body.code_jr_care !== undefined ? body.code_jr_care.trim() : prevMeta.code_jr_care,
      spesifikasi: body.spesifikasi !== undefined ? body.spesifikasi.trim() : prevMeta.spesifikasi,
      is_active: body.is_active !== undefined ? Boolean(body.is_active) : prevMeta.is_active,
    }
    state.item_meta[id] = nextMeta
    await this.saveState(state)

    if (this.sb) {
      await this.sb
        .from('items')
        .update({
          code_jr_care: nextMeta.code_jr_care,
          spesifikasi: nextMeta.spesifikasi,
          is_active: nextMeta.is_active,
        })
        .eq('id', id)
    }

    const reserved = current.reserved_stock || 0
    return {
      ...updated,
      code_jr_care: nextMeta.code_jr_care,
      spesifikasi: nextMeta.spesifikasi,
      is_active: nextMeta.is_active,
      reserved_stock: reserved,
      available_stock: Math.max(0, updated.stok - reserved),
    }
  }

  async toggleItemStatus(id: string, isActive: boolean, actor: ActivityActor): Promise<Item> {
    return this.updateEnrichedItem(id, { is_active: isActive }, actor)
  }

  async listCustomers(includeInactive = true): Promise<CustomerRecord[]> {
    const state = await this.loadState()
    const list = [...state.customers].sort((a, b) => a.name.localeCompare(b.name))
    return includeInactive ? list : list.filter((c) => c.is_active !== false)
  }

  async createCustomer(
    input: {
      name: string
      address?: string
      phone?: string
      email?: string
      nib?: string
      npwp?: string
      notes?: string
    },
    actor: ActivityActor,
  ): Promise<CustomerRecord> {
    const name = (input.name || '').trim()
    if (!name) throw new AppError('Nama customer / rumah sakit wajib diisi.', 400)

    const state = await this.loadState(true)
    if (state.customers.some((c) => normKey(c.name) === normKey(name))) {
      throw new AppError(`Customer "${name}" sudah terdaftar di Master Customer.`, 409)
    }

    const now = new Date().toISOString()
    const customer: CustomerRecord = {
      id: crypto.randomUUID(),
      name,
      address: (input.address || '').trim(),
      phone: (input.phone || '').trim(),
      email: (input.email || '').trim(),
      nib: (input.nib || '').trim(),
      npwp: (input.npwp || '').trim(),
      notes: (input.notes || '').trim(),
      is_active: true,
      created_by: actor.id,
      created_at: now,
      updated_at: now,
    }
    state.customers.push(customer)
    await this.saveState(state, ['customers', 'dashboard'])
    await this.tryMirrorNativeTable('customers', 'upsert', customer as unknown as Record<string, unknown>)

    await this.logActivity(
      actor,
      'CUSTOMER_CREATE',
      'Master Customer',
      customer.id,
      customer.name,
      `Menambah customer "${customer.name}"${customer.phone ? ` (${customer.phone})` : ''}`,
    )
    return customer
  }

  async updateCustomer(
    id: string,
    input: {
      name?: string
      address?: string
      phone?: string
      email?: string
      nib?: string
      npwp?: string
      notes?: string
      is_active?: boolean
    },
    actor: ActivityActor,
  ): Promise<CustomerRecord> {
    const state = await this.loadState(true)
    const idx = state.customers.findIndex((c) => c.id === id)
    if (idx === -1) throw new AppError('Data customer tidak ditemukan.', 404)

    const existing = state.customers[idx]
    const nextName = input.name !== undefined ? input.name.trim() : existing.name
    if (!nextName) throw new AppError('Nama customer wajib diisi.', 400)
    if (state.customers.some((c) => c.id !== id && normKey(c.name) === normKey(nextName))) {
      throw new AppError(`Nama customer "${nextName}" sudah digunakan customer lain.`, 409)
    }

    const updated: CustomerRecord = {
      ...existing,
      name: nextName,
      address: input.address !== undefined ? input.address.trim() : existing.address,
      phone: input.phone !== undefined ? input.phone.trim() : existing.phone,
      email: input.email !== undefined ? input.email.trim() : existing.email,
      nib: input.nib !== undefined ? input.nib.trim() : existing.nib,
      npwp: input.npwp !== undefined ? input.npwp.trim() : existing.npwp,
      notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
      is_active: input.is_active !== undefined ? Boolean(input.is_active) : existing.is_active,
      updated_at: new Date().toISOString(),
    }
    state.customers[idx] = updated
    await this.saveState(state, ['customers', 'dashboard'])
    await this.tryMirrorNativeTable('customers', 'upsert', updated as unknown as Record<string, unknown>)

    await this.logActivity(
      actor,
      'CUSTOMER_UPDATE',
      'Master Customer',
      updated.id,
      updated.name,
      `Memperbarui data customer "${updated.name}"`,
    )
    return updated
  }

  async deleteCustomer(id: string, actor: ActivityActor): Promise<void> {
    const state = await this.loadState(true)
    const target = state.customers.find((c) => c.id === id)
    if (!target) throw new AppError('Customer tidak ditemukan.', 404)

    const usedInPO = Object.values(state.po_meta).some((m) => m.customer_id === id)
    const usedInDN = state.delivery_notes.some((d) => d.customer_id === id)
    const usedInPay = state.customer_payments.some((p) => p.customer_id === id)
    if (usedInPO || usedInDN || usedInPay) {
      throw new AppError(
        `Customer "${target.name}" sudah memiliki histori transaksi. Gunakan tombol Nonaktifkan sebagai gantinya.`,
        409,
      )
    }

    state.customers = state.customers.filter((c) => c.id !== id)
    await this.saveState(state, ['customers', 'dashboard'])
    await this.tryMirrorNativeTable('customers', 'delete', {}, 'id', id)

    await this.logActivity(
      actor,
      'CUSTOMER_DELETE',
      'Master Customer',
      id,
      target.name,
      `Menghapus customer "${target.name}"`,
    )
  }

  async generateMonotonicRecipeOutCode(): Promise<string> {
    const state = await this.loadState(true)
    const existingRecipes = await this.baseStore.listRecipes('out')
    let maxExisting = 0
    for (const r of existingRecipes) {
      const m = r.recipe_code.toUpperCase().match(/^RSP-OUT-(\d+)$/)
      if (m) {
        const n = Number(m[1])
        if (Number.isFinite(n) && n > maxExisting) maxExisting = n
      }
    }
    const nextNum = Math.max(state.company.recipe_out_next_seq || 1, maxExisting + 1)
    state.company.recipe_out_next_seq = nextNum + 1
    await this.saveState(state)
    return `RSP-OUT-${padSeq(nextNum, 3)}`
  }

  async peekNextRecipeOutCode(): Promise<string> {
    const state = await this.loadState()
    const existingRecipes = await this.baseStore.listRecipes('out')
    let maxExisting = 0
    for (const r of existingRecipes) {
      const m = r.recipe_code.toUpperCase().match(/^RSP-OUT-(\d+)$/)
      if (m) {
        const n = Number(m[1])
        if (Number.isFinite(n) && n > maxExisting) maxExisting = n
      }
    }
    const nextNum = Math.max(state.company.recipe_out_next_seq || 1, maxExisting + 1)
    return `RSP-OUT-${padSeq(nextNum, 3)}`
  }

  private async adjustItemStockDirect(
    itemId: string,
    newOnHand: number,
    allowNegative = false,
  ): Promise<number> {
    const targetStock = allowNegative ? Math.floor(newOnHand) : Math.max(0, Math.floor(newOnHand))
    if (this.sb) {
      const { error } = await this.sb
        .from('items')
        .update({ stok: targetStock, updated_at: new Date().toISOString() })
        .eq('id', itemId)
      if (error) {
        if (
          allowNegative &&
          targetStock < 0 &&
          (error.code === '23514' || /check constraint|items_stok_check/i.test(error.message || ''))
        ) {
          const { error: fallbackErr } = await this.sb
            .from('items')
            .update({ stok: 0, updated_at: new Date().toISOString() })
            .eq('id', itemId)
          if (fallbackErr) {
            throw new AppError(`Gagal memperbarui stok fisik: ${fallbackErr.message}`, 500)
          }
          return 0
        }
        throw new AppError(`Gagal memperbarui stok fisik: ${error.message}`, 500)
      }
      return targetStock
    } else {
      const items = await this.baseStore.listItems()
      const it = items.find((x) => x.id === itemId)
      if (it) it.stok = targetStock
      return targetStock
    }
  }

  private async cascadeCleanupPaymentsInState(
    state: V4StateBlob,
    invoiceIds: Set<string>,
    dnIds: Set<string>,
  ): Promise<number> {
    let removedOrUpdated = 0
    const keptPayments: CustomerPaymentRecord[] = []
    for (const pay of state.customer_payments) {
      const hasMatch = pay.allocations.some(
        (a) =>
          (a.sales_invoice_id && invoiceIds.has(a.sales_invoice_id)) ||
          (a.delivery_note_id && dnIds.has(a.delivery_note_id)),
      )
      if (!hasMatch) {
        keptPayments.push(pay)
        continue
      }
      removedOrUpdated += 1
      const remainingAllocs = pay.allocations.filter(
        (a) =>
          !(a.sales_invoice_id && invoiceIds.has(a.sales_invoice_id)) &&
          !(a.delivery_note_id && dnIds.has(a.delivery_note_id)),
      )
      if (remainingAllocs.length === 0) {
        await this.tryMirrorNativeTable('customer_payments', 'delete', {}, 'id', pay.id)
      } else {
        const allocated = remainingAllocs.reduce((s, a) => s + toNum(a.allocated_amount), 0)
        keptPayments.push({
          ...pay,
          allocations: remainingAllocs,
          allocated_amount: allocated,
          credit_balance: Math.max(0, pay.amount - allocated),
        })
      }
    }
    state.customer_payments = keptPayments
    return removedOrUpdated
  }

  private async reverseReturnInState(
    state: V4StateBlob,
    ret: GoodsReturnRecord,
    itemMap: Map<string, Item>,
    actor: ActivityActor,
    noteLabel: string,
  ): Promise<void> {
    if (ret.status !== 'cancelled') {
      for (const line of ret.items) {
        if (!line.item_id) continue
        const item = itemMap.get(line.item_id)
        if (!item) continue
        const appliedOnHand = await this.adjustItemStockDirect(item.id, item.stok - line.qty, true)
        item.stok = appliedOnHand
        const resv = toNum(item.reserved_stock)

        this.pushMovement(state, {
          item_id: item.id,
          kode_barang: item.kode,
          code_jr_care: item.code_jr_care || '',
          nama_barang: item.nama,
          ukuran: item.ukuran,
          movement_type: 'reversal',
          qty_change: -line.qty,
          reserved_change: 0,
          on_hand_after: appliedOnHand,
          reserved_after: resv,
          available_after: appliedOnHand < 0 ? appliedOnHand : Math.max(0, appliedOnHand - resv),
          reference_type: 'return',
          reference_id: ret.id,
          reference_number: ret.return_number,
          notes: `${noteLabel} ${ret.return_number}`,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      }
      if (this.sb) {
        await this.sb.from('stock_in').delete().eq('batch_code', ret.return_number)
      }
    }
  }

  private async reverseDNInState(
    state: V4StateBlob,
    dn: DeliveryNoteRecord,
    itemMap: Map<string, Item>,
    actor: ActivityActor,
  ): Promise<Map<string, number>> {
    const deductedByItemId = new Map<string, number>()
    if (dn.status !== 'cancelled') {
      const dnDeductMovements = state.stock_movements.filter(
        (m) => m.reference_type === 'delivery_note' && m.reference_id === dn.id && m.movement_type === 'dn_dispatch',
      )
      for (const mv of dnDeductMovements) {
        const qtyRestored = Math.abs(Math.min(0, toNum(mv.qty_change)))
        if (qtyRestored > 0) {
          deductedByItemId.set(mv.item_id, (deductedByItemId.get(mv.item_id) || 0) + qtyRestored)
        }
      }
      for (const [itemId, restoreQty] of deductedByItemId.entries()) {
        const item = itemMap.get(itemId)
        if (!item || restoreQty <= 0) continue
        const appliedOnHand = await this.adjustItemStockDirect(item.id, item.stok + restoreQty, true)
        item.stok = appliedOnHand
        const resv = toNum(item.reserved_stock)
        this.pushMovement(state, {
          item_id: item.id,
          kode_barang: item.kode,
          code_jr_care: item.code_jr_care || '',
          nama_barang: item.nama,
          ukuran: item.ukuran,
          movement_type: 'reversal',
          qty_change: restoreQty,
          reserved_change: 0,
          on_hand_after: appliedOnHand,
          reserved_after: resv,
          available_after: appliedOnHand < 0 ? appliedOnHand : Math.max(0, appliedOnHand - resv),
          reference_type: 'delivery_note',
          reference_id: dn.id,
          reference_number: dn.dn_number,
          notes: `Hapus Surat Jalan ${dn.dn_number} — stok fisik dikembalikan`,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      }
      if (dn.source_type === 'po' && dn.po_id && this.sb && deductedByItemId.size > 0) {
        await this.sb.from('stock_out').delete().eq('batch_code', dn.dn_number).eq('po_id', dn.po_id)
      }
      if (dn.source_type === 'stock_out') {
        for (const dnLine of dn.items) {
          if (dnLine.stock_out_id && state.stock_out_meta[dnLine.stock_out_id]) {
            state.stock_out_meta[dnLine.stock_out_id].delivery_note_id = null
            if (deductedByItemId.size > 0) {
              state.stock_out_meta[dnLine.stock_out_id].stock_deducted = false
              state.stock_out_meta[dnLine.stock_out_id].stock_deducted_at = null
            }
          }
        }
      }
    }
    await this.tryMirrorNativeTable('delivery_notes', 'delete', {}, 'id', dn.id)
    return deductedByItemId
  }

  private computeShippedQtyByPOItem(state: V4StateBlob, poId?: string): Map<string, number> {
    const map = new Map<string, number>()
    for (const dn of state.delivery_notes) {
      if (dn.status === 'cancelled') continue
      if (poId && dn.po_id !== poId) continue
      for (const item of dn.items || []) {
        if (!item.po_item_id) continue
        map.set(item.po_item_id, (map.get(item.po_item_id) || 0) + Math.max(0, toNum(item.qty)))
      }
    }
    return map
  }

  private async getStockOutPOIdSet(poIds: string[]): Promise<Set<string>> {
    const out = new Set<string>()
    if (!this.sb || poIds.length === 0) return out
    const { data } = await this.sb.from('stock_out').select('po_id').in('po_id', poIds)
    for (const row of data || []) {
      if (row.po_id) out.add(String(row.po_id))
    }
    return out
  }

  private hasPOStockDeductionEvidence(poId: string, state: V4StateBlob, stockOutPOIds: Set<string>): boolean {
    if (stockOutPOIds.has(poId)) return true
    return state.stock_movements.some(
      (m) =>
        (m.movement_type === 'po_dispatch' && m.reference_id === poId) ||
        (m.movement_type === 'dn_dispatch' &&
          state.delivery_notes.some((dn) => dn.id === m.reference_id && dn.po_id === poId && dn.status !== 'cancelled')),
    )
  }

  private getEffectiveLineStockDeductedQty(
    line: POItemRecord,
    meta: POMetaEntry,
    dnShipped: number,
    poHasStockOut: boolean,
  ): number {
    if (meta.stock_deducted) {
      return poHasStockOut ? line.qty : Math.min(line.qty, dnShipped)
    }
    const lm = meta.item_meta[line.id]
    if (lm && lm.stock_deducted_qty !== undefined) {
      return Math.min(line.qty, Math.max(0, toNum(lm.stock_deducted_qty)))
    }
    return Math.min(line.qty, dnShipped)
  }

  private computePOOperationalStatus(
    lines: POItemRecord[],
    meta: POMetaEntry,
    dnShippedMap: Map<string, number>,
    poHasStockOut = true,
  ): {
    poStatus: POOperationalStatus
    totalOrdered: number
    totalDispatched: number
    totalReserved: number
    totalShortage: number
    effectiveStockDeducted: boolean
  } {
    if (meta.po_status === 'cancelled') {
      return {
        poStatus: 'cancelled',
        totalOrdered: lines.reduce((s, l) => s + l.qty, 0),
        totalDispatched: lines.reduce((s, l) => s + Math.min(l.qty, dnShippedMap.get(l.id) || 0), 0),
        totalReserved: 0,
        totalShortage: 0,
        effectiveStockDeducted: Boolean(meta.stock_deducted && poHasStockOut),
      }
    }

    let totalOrdered = 0
    let totalDispatched = 0
    let totalReserved = 0
    let totalShortage = 0
    let totalDeducted = 0

    for (const line of lines) {
      const lm = meta.item_meta[line.id]
      const dispatched = Math.min(line.qty, Math.max(0, dnShippedMap.get(line.id) || 0))
      const deducted = this.getEffectiveLineStockDeductedQty(line, meta, dispatched, poHasStockOut)
      const remainingNeed = Math.max(0, line.qty - Math.max(dispatched, deducted))
      const reserved = Math.min(remainingNeed, Math.max(0, toNum(lm?.reserved_qty)))
      const shortage = Math.max(0, remainingNeed - reserved)
      totalOrdered += line.qty
      totalDispatched += dispatched
      totalDeducted += deducted
      totalReserved += reserved
      totalShortage += shortage
    }

    let poStatus: POOperationalStatus = 'pending'
    if (totalOrdered > 0 && totalDispatched >= totalOrdered) {
      poStatus = 'shipped'
    } else if (totalDispatched > 0) {
      poStatus = 'partial'
    } else if (totalShortage === 0 && totalOrdered > 0) {
      poStatus = 'ready'
    } else if (totalReserved > 0 && totalShortage > 0) {
      poStatus = 'partial'
    } else if (totalShortage > 0) {
      poStatus = 'waiting_procurement'
    }

    const effectiveStockDeducted = totalOrdered > 0 && totalDeducted >= totalOrdered
    return { poStatus, totalOrdered, totalDispatched, totalReserved, totalShortage, effectiveStockDeducted }
  }

  async reallocateActivePOs(actor?: ActivityActor): Promise<void> {
    const state = await this.loadState(true)
    const [rawItems, pos] = await Promise.all([this.baseStore.listItems(), this.baseStore.listPOs()])
    const onHandMap = new Map<string, number>()
    const itemById = new Map<string, Item>()
    for (const it of rawItems) {
      onHandMap.set(it.id, Math.max(0, toNum(it.stok)))
      itemById.set(it.id, it)
    }

    const activePOs = [...pos]
      .filter((p) => {
        const m = state.po_meta[p.id]
        return m && m.po_status !== 'cancelled'
      })
      .sort((a, b) => a.created_at.localeCompare(b.created_at))

    const activePOIds = activePOs.map((p) => p.id)
    const linesByPo = new Map<string, POItemRecord[]>()
    if (this.sb && activePOIds.length > 0) {
      const { data } = await this.sb.from('po_items').select('*').in('po_id', activePOIds)
      for (const row of (data || []) as POItemRecord[]) {
        const arr = linesByPo.get(row.po_id) || []
        arr.push({ ...row, qty: toNum(row.qty), unit_price: toNum(row.unit_price), subtotal: toNum(row.subtotal) })
        linesByPo.set(row.po_id, arr)
      }
    } else {
      for (const poSum of activePOs) {
        const d = await this.baseStore.getPODetail(poSum.id)
        linesByPo.set(poSum.id, d.items)
      }
    }

    const dnShippedMap = this.computeShippedQtyByPOItem(state)
    const stockOutPOIds = await this.getStockOutPOIdSet(activePOIds)
    const usedReserved = new Map<string, number>()
    let dirty = false

    for (const poSum of activePOs) {
      const meta = state.po_meta[poSum.id]
      if (!meta) continue
      const lines = linesByPo.get(poSum.id) || []
      const poHasStockOut = this.hasPOStockDeductionEvidence(poSum.id, state, stockOutPOIds)

      for (const line of lines) {
        const dispatched = Math.min(line.qty, dnShippedMap.get(line.id) || 0)
        const deducted = this.getEffectiveLineStockDeductedQty(line, meta, dispatched, poHasStockOut)
        const lm = meta.item_meta[line.id] || {
          code_jr_care: state.item_meta[line.item_id]?.code_jr_care || '',
          reserved_qty: 0,
          dispatched_qty: dispatched,
          stock_deducted_qty: deducted,
          shortage_qty: Math.max(0, line.qty - Math.max(dispatched, deducted)),
        }
        const remaining = Math.max(0, line.qty - Math.max(dispatched, deducted))
        const onHand = onHandMap.get(line.item_id) || 0
        const alreadyReserved = usedReserved.get(line.item_id) || 0
        const avail = Math.max(0, onHand - alreadyReserved)
        const nextReserved = Math.min(remaining, avail)
        const nextShortage = Math.max(0, remaining - nextReserved)

        usedReserved.set(line.item_id, alreadyReserved + nextReserved)

        if (
          lm.reserved_qty !== nextReserved ||
          lm.shortage_qty !== nextShortage ||
          lm.dispatched_qty !== dispatched ||
          lm.stock_deducted_qty !== deducted
        ) {
          const deltaResv = nextReserved - toNum(lm.reserved_qty)
          lm.reserved_qty = nextReserved
          lm.shortage_qty = nextShortage
          lm.dispatched_qty = dispatched
          lm.stock_deducted_qty = deducted
          meta.item_meta[line.id] = lm
          dirty = true

          const it = itemById.get(line.item_id)
          if (it && deltaResv !== 0) {
            this.pushMovement(state, {
              item_id: it.id,
              kode_barang: it.kode,
              code_jr_care: state.item_meta[it.id]?.code_jr_care || '',
              nama_barang: it.nama,
              ukuran: it.ukuran,
              movement_type: deltaResv > 0 ? 'po_reserve' : 'po_release',
              qty_change: 0,
              reserved_change: deltaResv,
              on_hand_after: onHand,
              reserved_after: alreadyReserved + nextReserved,
              available_after: Math.max(0, onHand - (alreadyReserved + nextReserved)),
              reference_type: 'po',
              reference_id: poSum.id,
              reference_number: poSum.po_number,
              notes: `Alokasi ulang stok otomatis untuk ${poSum.po_number}`,
              actor_id: actor?.id || null,
              actor_name: actor?.name || 'Sistem',
            })
          }
        }
      }

      const calc = this.computePOOperationalStatus(lines, meta, dnShippedMap, poHasStockOut)
      if (meta.po_status !== calc.poStatus || meta.stock_deducted !== calc.effectiveStockDeducted) {
        meta.po_status = calc.poStatus
        meta.stock_deducted = calc.effectiveStockDeducted
        dirty = true
      }
    }

    if (dirty) {
      await this.saveState(state, ['pos', 'items', 'dashboard'])
    }
  }

  async createJRCarePO(
    input: {
      customer_id?: string | null
      customer_name?: string
      patient_name?: string
      is_jr_care?: boolean
      order_date: string
      delivery_date?: string | null
      notes?: string
      delivery_address?: string
      pph_percent?: number
      stock_deducted?: boolean
      items: Array<{ item_id: string; qty: number; unit_price?: number }>
    },
    actor: ActivityActor,
  ): Promise<PurchaseOrderDetail> {
    const state = await this.loadState(true)
    const items = await this.listEnrichedItems(true)
    const itemMap = new Map(items.map((it) => [it.id, it]))

    let customer: CustomerRecord | null = null
    if (input.customer_id) {
      customer = state.customers.find((c) => c.id === input.customer_id) || null
      if (!customer) throw new AppError('Customer yang dipilih tidak ditemukan di Master Customer.', 404)
    }
    const customerName = (customer?.name || input.customer_name || '').trim()
    if (!customerName) throw new AppError('Nama customer wajib dipilih.', 400)
    const orderDate = (input.order_date || '').trim()
    if (!orderDate) throw new AppError('Tanggal PO wajib diisi.', 400)
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new AppError('Minimal pilih 1 barang untuk pesanan.', 400)
    }

    validateDuplicateLines(input.items, itemMap)

    const parsedLines = input.items.map((l) => {
      const it = itemMap.get(l.item_id)
      if (!it) throw new AppError('Salah satu barang tidak ditemukan di Master Barang.', 404)
      if (it.is_active === false) {
        throw new AppError(`Barang "${it.nama} (${it.ukuran})" sedang nonaktif.`, 400)
      }
      const qty = Math.floor(toNum(l.qty))
      if (qty <= 0) throw new AppError(`Qty "${it.nama}" harus lebih dari 0.`, 400)
      const unitPrice = Math.max(0, toNum(l.unit_price !== undefined ? l.unit_price : it.harga))
      return { item: it, qty, unit_price: unitPrice, subtotal: qty * unitPrice }
    })

    const deductNow = Boolean(input.stock_deducted)
    if (deductNow) {
      for (const pl of parsedLines) {
        const avail = Math.max(0, toNum(pl.item.available_stock, pl.item.stok))
        if (pl.qty > avail) {
          throw new AppError(
            `Stok tersedia "${pl.item.nama} (${pl.item.ukuran})" hanya ${avail} ${pl.item.satuan}, tidak cukup untuk langsung potong stok ${pl.qty} ${pl.item.satuan}. Hapus centang "Potong stok sekarang" untuk menyimpan PO sebagai kebutuhan pengadaan.`,
            400,
          )
        }
      }
    }

    const subtotalAmount = parsedLines.reduce((s, x) => s + x.subtotal, 0)
    const pphPercent = Math.max(0, Math.min(100, toNum(input.pph_percent, 0)))
    const pphAmount = roundMoney((subtotalAmount * pphPercent) / 100)
    const grandTotal = subtotalAmount + pphAmount
    const deliveryAddress = (input.delivery_address || customer?.address || '').trim()

    let poId = ''
    let poNumber = ''
    let insertedLines: POItemRecord[] = []

    if (this.sb) {
      const { data: existingPos } = await this.sb.from('purchase_orders').select('po_number')
      let maxSeq = 0
      for (const row of existingPos || []) {
        const m = String(row.po_number || '').match(/(\d+)$/)
        if (m) {
          const n = Number(m[1])
          if (Number.isFinite(n) && n > maxSeq) maxSeq = n
        }
      }
      poNumber = `PO-${String(maxSeq + 1).padStart(5, '0')}`
      const invoiceNumber = `INV-${poNumber}`

      const { data: poRow, error: poErr } = await this.sb
        .from('purchase_orders')
        .insert({
          po_number: poNumber,
          customer_name: customerName,
          order_date: orderDate,
          notes: (input.notes || '').trim(),
          delivery_address: deliveryAddress,
          delivery_lat: null,
          delivery_lng: null,
          created_by: actor.id,
          created_by_name: actor.name,
          created_by_role: actor.role,
        })
        .select('*')
        .single()
      if (poErr) throw new AppError(`Gagal menyimpan PO: ${poErr.message}`, 500)
      poId = poRow.id

      const { data: invRow, error: invErr } = await this.sb
        .from('po_invoices')
        .insert({
          po_id: poId,
          invoice_number: invoiceNumber,
          sequence_no: 1,
        })
        .select('*')
        .single()
      if (invErr) {
        await this.sb.from('purchase_orders').delete().eq('id', poId)
        throw new AppError(`Gagal membuat referensi PO: ${invErr.message}`, 500)
      }

      const { data: piRows, error: piErr } = await this.sb
        .from('po_items')
        .insert(
          parsedLines.map((pl) => ({
            po_id: poId,
            invoice_id: invRow.id,
            item_id: pl.item.id,
            order_date: orderDate,
            kode_barang: pl.item.kode,
            nama_barang: pl.item.nama,
            ukuran: pl.item.ukuran,
            satuan: pl.item.satuan,
            qty: pl.qty,
            unit_price: pl.unit_price,
            subtotal: pl.subtotal,
          })),
        )
        .select('*')
      if (piErr) {
        await this.sb.from('purchase_orders').delete().eq('id', poId)
        throw new AppError(`Gagal menyimpan baris PO: ${piErr.message}`, 500)
      }

      insertedLines = (piRows || []).map((r) => ({
        ...r,
        invoice_number: invoiceNumber,
        qty: toNum(r.qty),
        unit_price: toNum(r.unit_price),
        subtotal: toNum(r.subtotal),
      }))
    } else {
      throw new AppError('Mode Supabase diperlukan untuk transaksi PO JR Care.', 500)
    }

    const now = new Date().toISOString()
    const itemMetaRecord: Record<string, POItemMetaEntry> = {}

    for (let i = 0; i < parsedLines.length; i += 1) {
      const pl = parsedLines[i]
      const pi = insertedLines[i]
      const onHand = Math.max(0, toNum(pl.item.stok))
      const curReserved = Math.max(0, toNum(pl.item.reserved_stock))
      const curAvail = Math.max(0, onHand - curReserved)

      if (deductNow) {
        const nextOnHand = Math.max(0, onHand - pl.qty)
        await this.adjustItemStockDirect(pl.item.id, nextOnHand)
        itemMetaRecord[pi.id] = {
          code_jr_care: pl.item.code_jr_care || '',
          reserved_qty: 0,
          dispatched_qty: 0,
          stock_deducted_qty: pl.qty,
          shortage_qty: 0,
        }
        this.pushMovement(state, {
          item_id: pl.item.id,
          kode_barang: pl.item.kode,
          code_jr_care: pl.item.code_jr_care || '',
          nama_barang: pl.item.nama,
          ukuran: pl.item.ukuran,
          movement_type: 'po_dispatch',
          qty_change: -pl.qty,
          reserved_change: 0,
          on_hand_after: nextOnHand,
          reserved_after: curReserved,
          available_after: Math.max(0, nextOnHand - curReserved),
          reference_type: 'po',
          reference_id: poId,
          reference_number: poNumber,
          notes: `Pemotongan stok fisik langsung saat pembuatan ${poNumber} — ${customerName}`,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      } else {
        const reservedQty = Math.min(curAvail, pl.qty)
        const shortageQty = Math.max(0, pl.qty - reservedQty)
        itemMetaRecord[pi.id] = {
          code_jr_care: pl.item.code_jr_care || '',
          reserved_qty: reservedQty,
          dispatched_qty: 0,
          stock_deducted_qty: 0,
          shortage_qty: shortageQty,
        }
        if (reservedQty > 0) {
          this.pushMovement(state, {
            item_id: pl.item.id,
            kode_barang: pl.item.kode,
            code_jr_care: pl.item.code_jr_care || '',
            nama_barang: pl.item.nama,
            ukuran: pl.item.ukuran,
            movement_type: 'po_reserve',
            qty_change: 0,
            reserved_change: reservedQty,
            on_hand_after: onHand,
            reserved_after: curReserved + reservedQty,
            available_after: Math.max(0, curAvail - reservedQty),
            reference_type: 'po',
            reference_id: poId,
            reference_number: poNumber,
            notes: `Reservasi stok untuk ${poNumber} (${customerName})${shortageQty > 0 ? ` — kurang ${shortageQty} ${pl.item.satuan}` : ''}`,
            actor_id: actor.id,
            actor_name: actor.name,
          })
        }
      }
    }

    const poMeta: POMetaEntry = {
      customer_id: customer?.id || null,
      patient_name: (input.patient_name || '').trim(),
      is_jr_care: Boolean(input.is_jr_care),
      delivery_date: (input.delivery_date || '').trim() || null,
      subtotal_amount: subtotalAmount,
      pph_percent: pphPercent,
      pph_amount: pphAmount,
      grand_total: grandTotal,
      po_status: 'pending',
      stock_deducted: deductNow,
      stock_deducted_at: deductNow ? now : null,
      stock_deducted_by_name: deductNow ? actor.name : '',
      item_meta: itemMetaRecord,
    }
    const calc = this.computePOOperationalStatus(insertedLines, poMeta, new Map<string, number>(), deductNow)
    poMeta.po_status = calc.poStatus
    state.po_meta[poId] = poMeta
    await this.saveState(state, ['pos', 'items', 'stock-out', 'dashboard'])

    if (deductNow && this.sb) {
      await this.sb.from('stock_out').insert(
        parsedLines.map((pl) => ({
          batch_code: poNumber,
          tanggal: orderDate,
          item_id: pl.item.id,
          kode_barang: pl.item.kode,
          nama_barang: pl.item.nama,
          ukuran: pl.item.ukuran,
          satuan: pl.item.satuan,
          jumlah: pl.qty,
          source: 'po',
          po_id: poId,
          po_number: poNumber,
          customer_name: customerName,
          catatan: `Barang keluar PO ${poNumber} — ${customerName}`,
          created_by: actor.id,
          created_by_name: actor.name,
          created_by_role: actor.role,
        })),
      )
    }

    await this.logActivity(
      actor,
      'PO_CREATE',
      'Pesanan / PO',
      poId,
      poNumber,
      `Membuat ${poNumber} untuk ${customerName} (${parsedLines.length} item, Subtotal Rp${subtotalAmount.toLocaleString('id-ID')}, PPN ${pphPercent}%, Total Rp${grandTotal.toLocaleString('id-ID')})`,
    )

    return this.getEnrichedPODetail(poId)
  }

  async confirmPODispatch(poId: string, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const state = await this.loadState(true)
    const detail = await this.baseStore.getPODetail(poId)
    const meta = state.po_meta[poId]
    if (!meta) throw new AppError('Metadata PO tidak ditemukan.', 404)
    if (meta.po_status === 'cancelled') {
      throw new AppError(`PO ${detail.po_number} sudah dibatalkan.`, 400)
    }
    const dnShippedMap = this.computeShippedQtyByPOItem(state, poId)
    const stockOutPOIds = await this.getStockOutPOIdSet([poId])
    const poHasStockOut = this.hasPOStockDeductionEvidence(poId, state, stockOutPOIds)
    if (meta.stock_deducted && poHasStockOut) {
      throw new AppError(`Stok untuk PO ${detail.po_number} sudah pernah dipotong sebelumnya.`, 400)
    }

    const items = await this.listEnrichedItems(true)
    const itemMap = new Map(items.map((it) => [it.id, it]))

    const pendingLines: Array<{ line: POItemRecord; remainingQty: number; item: Item }> = []
    for (const line of detail.items) {
      const dnShipped = Math.min(line.qty, dnShippedMap.get(line.id) || 0)
      const alreadyDeducted = this.getEffectiveLineStockDeductedQty(line, meta, dnShipped, poHasStockOut)
      const remainingQty = Math.max(0, line.qty - alreadyDeducted)
      if (remainingQty <= 0) continue
      const item = itemMap.get(line.item_id)
      if (!item) throw new AppError(`Barang "${line.nama_barang}" tidak ditemukan.`, 404)
      if (item.stok < remainingQty) {
        throw new AppError(
          `Stok fisik (On Hand) "${item.nama} (${item.ukuran})" hanya ${item.stok} ${item.satuan}, dibutuhkan ${remainingQty} ${item.satuan}.`,
          400,
        )
      }
      pendingLines.push({ line, remainingQty, item })
    }

    if (pendingLines.length === 0) {
      meta.stock_deducted = true
      const calc = this.computePOOperationalStatus(detail.items, meta, dnShippedMap, true)
      meta.po_status = calc.poStatus
      await this.saveState(state, ['pos', 'items', 'dashboard'])
      return this.getEnrichedPODetail(poId)
    }

    const now = new Date().toISOString()
    for (const { line, remainingQty, item } of pendingLines) {
      const dnShipped = Math.min(line.qty, dnShippedMap.get(line.id) || 0)
      const lm = meta.item_meta[line.id] || {
        code_jr_care: item.code_jr_care || '',
        reserved_qty: 0,
        dispatched_qty: dnShipped,
        stock_deducted_qty: 0,
        shortage_qty: 0,
      }
      const prevReserved = toNum(lm.reserved_qty)
      const nextOnHand = Math.max(0, item.stok - remainingQty)
      await this.adjustItemStockDirect(item.id, nextOnHand)
      item.stok = nextOnHand

      lm.dispatched_qty = dnShipped
      lm.stock_deducted_qty = line.qty
      lm.reserved_qty = 0
      lm.shortage_qty = 0
      meta.item_meta[line.id] = lm

      const nextReservedTotal = Math.max(0, toNum(item.reserved_stock) - prevReserved)
      this.pushMovement(state, {
        item_id: item.id,
        kode_barang: item.kode,
        code_jr_care: item.code_jr_care || '',
        nama_barang: item.nama,
        ukuran: item.ukuran,
        movement_type: 'po_dispatch',
        qty_change: -remainingQty,
        reserved_change: -prevReserved,
        on_hand_after: nextOnHand,
        reserved_after: nextReservedTotal,
        available_after: Math.max(0, nextOnHand - nextReservedTotal),
        reference_type: 'po',
        reference_id: poId,
        reference_number: detail.po_number,
        notes: `Konfirmasi pengeluaran stok fisik PO ${detail.po_number} (${detail.customer_name})`,
        actor_id: actor.id,
        actor_name: actor.name,
      })
    }

    meta.stock_deducted = true
    meta.stock_deducted_at = now
    meta.stock_deducted_by_name = actor.name
    const calcAfter = this.computePOOperationalStatus(detail.items, meta, dnShippedMap, true)
    meta.po_status = calcAfter.poStatus
    await this.saveState(state, ['pos', 'items', 'stock-out', 'dashboard'])

    if (this.sb) {
      await this.sb.from('stock_out').insert(
        pendingLines.map(({ line, remainingQty, item }) => ({
          batch_code: detail.po_number,
          tanggal: meta.delivery_date || new Date().toISOString().slice(0, 10),
          item_id: item.id,
          kode_barang: item.kode,
          nama_barang: item.nama,
          ukuran: item.ukuran,
          satuan: item.satuan,
          jumlah: remainingQty,
          source: 'po',
          po_id: poId,
          po_number: detail.po_number,
          customer_name: detail.customer_name,
          catatan: `Konfirmasi kirim & potong stok ${detail.po_number} — ${detail.customer_name}`,
          created_by: actor.id,
          created_by_name: actor.name,
          created_by_role: actor.role,
        })),
      )
    }

    await this.reallocateActivePOs(actor)
    await this.logActivity(
      actor,
      'PO_DISPATCH',
      'Pesanan / PO',
      poId,
      detail.po_number,
      `Konfirmasi pengeluaran fisik stok untuk ${detail.po_number} (${pendingLines.length} item)`,
    )

    return this.getEnrichedPODetail(poId)
  }

  async cancelPO(poId: string, actor: ActivityActor): Promise<PurchaseOrderDetail> {
    const state = await this.loadState(true)
    const detail = await this.baseStore.getPODetail(poId)
    const meta = state.po_meta[poId] || {
      customer_id: null,
      patient_name: '',
      delivery_date: null,
      subtotal_amount: detail.total_amount,
      pph_percent: 0,
      pph_amount: 0,
      grand_total: detail.total_amount,
      po_status: 'pending' as POOperationalStatus,
      stock_deducted: false,
      stock_deducted_at: null,
      stock_deducted_by_name: '',
      item_meta: {},
    }

    if (meta.po_status === 'cancelled') {
      throw new AppError(`PO ${detail.po_number} sudah dibatalkan.`, 400)
    }

    const activeDNs = state.delivery_notes.filter((dn) => dn.po_id === poId && dn.status !== 'cancelled')
    if (activeDNs.length > 0) {
      throw new AppError(
        `PO ${detail.po_number} sudah memiliki ${activeDNs.length} Delivery Note aktif. Batalkan Delivery Note terkait terlebih dahulu.`,
        409,
      )
    }

    const items = await this.listEnrichedItems(true)
    const itemMap = new Map(items.map((it) => [it.id, it]))

    for (const line of detail.items) {
      const lm = meta.item_meta[line.id]
      const released = Math.max(0, toNum(lm?.reserved_qty))
      if (lm) {
        lm.reserved_qty = 0
        lm.shortage_qty = 0
      }
      if (released > 0) {
        const it = itemMap.get(line.item_id)
        if (it) {
          const nextResv = Math.max(0, toNum(it.reserved_stock) - released)
          this.pushMovement(state, {
            item_id: it.id,
            kode_barang: it.kode,
            code_jr_care: it.code_jr_care || '',
            nama_barang: it.nama,
            ukuran: it.ukuran,
            movement_type: 'po_release',
            qty_change: 0,
            reserved_change: -released,
            on_hand_after: it.stok,
            reserved_after: nextResv,
            available_after: Math.max(0, it.stok - nextResv),
            reference_type: 'po',
            reference_id: poId,
            reference_number: detail.po_number,
            notes: `Pembatalan ${detail.po_number} — reservasi stok dilepas`,
            actor_id: actor.id,
            actor_name: actor.name,
          })
        }
      }
    }

    meta.po_status = 'cancelled'
    state.po_meta[poId] = meta
    await this.saveState(state, ['pos', 'items', 'dashboard'])
    await this.reallocateActivePOs(actor)

    await this.logActivity(
      actor,
      'PO_CANCEL',
      'Pesanan / PO',
      poId,
      detail.po_number,
      `Membatalkan ${detail.po_number} (${detail.customer_name}) dan melepas seluruh reservasi stok`,
    )

    return this.getEnrichedPODetail(poId)
  }

  async updateJRCarePO(
    poId: string,
    input: {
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
    actor: ActivityActor,
  ): Promise<PurchaseOrderDetail> {
    const state = await this.loadState(true)
    const detail = await this.baseStore.getPODetail(poId)
    const meta = state.po_meta[poId]
    if (meta?.po_status === 'cancelled') {
      throw new AppError('PO yang sudah dibatalkan tidak dapat diubah.', 400)
    }

    let nextCustomerName = input.customer_name !== undefined ? input.customer_name.trim() : detail.customer_name
    let nextCustomerId = meta?.customer_id ?? null
    if (input.customer_id !== undefined) {
      const cust = state.customers.find((c) => c.id === input.customer_id)
      if (cust) {
        nextCustomerId = cust.id
        nextCustomerName = cust.name
      }
    }

    const dnShippedMap = this.computeShippedQtyByPOItem(state, poId)
    const stockOutPOIds = await this.getStockOutPOIdSet([poId])
    const poHasStockOut = this.hasPOStockDeductionEvidence(poId, state, stockOutPOIds)
    const nextItemMeta: Record<string, POItemMetaEntry> = { ...(meta?.item_meta || {}) }

    const deletedIds = Array.from(
      new Set((input.deleted_item_ids || []).map((x) => String(x || '').trim()).filter(Boolean)),
    ).filter((delId) => detail.items.some((l) => l.id === delId))

    if (deletedIds.length > 0) {
      const remainingCount = detail.items.length - deletedIds.length
      if (remainingCount < 1) {
        throw new AppError(
          'Minimal harus tersisa 1 barang pada PO. Gunakan tombol Hapus PO jika ingin menghapus seluruh pesanan.',
          400,
        )
      }
      for (const delId of deletedIds) {
        const line = detail.items.find((l) => l.id === delId)
        if (!line) continue
        const shipped = dnShippedMap.get(line.id) || 0
        if (shipped > 0) {
          throw new AppError(
            `Barang "${line.nama_barang} (${line.ukuran})" tidak dapat dihapus karena sudah dikirim (${shipped} ${line.satuan}) pada Surat Jalan.`,
            400,
          )
        }
      }

      const allItems = await this.listEnrichedItems(true)
      const itemMap = new Map(allItems.map((it) => [it.id, it]))
      for (const delId of deletedIds) {
        const line = detail.items.find((l) => l.id === delId)
        if (!line) continue
        const deductedQty = meta
          ? this.getEffectiveLineStockDeductedQty(line, meta, 0, poHasStockOut)
          : poHasStockOut
            ? line.qty
            : 0

        if (deductedQty > 0 && line.item_id) {
          const item = itemMap.get(line.item_id)
          if (item) {
            const nextOnHand = item.stok + deductedQty
            await this.adjustItemStockDirect(item.id, nextOnHand)
            item.stok = nextOnHand
            const resv = toNum(item.reserved_stock)
            this.pushMovement(state, {
              item_id: item.id,
              kode_barang: item.kode,
              code_jr_care: item.code_jr_care || '',
              nama_barang: item.nama,
              ukuran: item.ukuran,
              movement_type: 'reversal',
              qty_change: deductedQty,
              reserved_change: 0,
              on_hand_after: nextOnHand,
              reserved_after: resv,
              available_after: Math.max(0, nextOnHand - resv),
              reference_type: 'po',
              reference_id: poId,
              reference_number: detail.po_number,
              notes: `Hapus barang "${line.nama_barang}" dari ${detail.po_number} — stok fisik dikembalikan`,
              actor_id: actor.id,
              actor_name: actor.name,
            })
          }
          if (this.sb) {
            await this.sb.from('stock_out').delete().eq('po_id', poId).eq('item_id', line.item_id)
          }
        }

        if (this.sb) {
          const { error: delLineErr } = await this.sb
            .from('po_items')
            .delete()
            .eq('id', line.id)
            .eq('po_id', poId)
          if (delLineErr) {
            throw new AppError(`Gagal menghapus barang "${line.nama_barang}" dari PO: ${delLineErr.message}`, 500)
          }
        }
        delete nextItemMeta[line.id]
      }
    }

    const deletedSet = new Set(deletedIds)

    if (this.sb) {
      await this.sb
        .from('purchase_orders')
        .update({
          customer_name: nextCustomerName,
          order_date: input.order_date || detail.order_date,
          notes: input.notes !== undefined ? input.notes.trim() : detail.notes,
        })
        .eq('id', poId)

      if (Array.isArray(input.items) && input.items.length > 0) {
        for (const patch of input.items) {
          if (deletedSet.has(patch.id)) continue
          const existing = detail.items.find((l) => l.id === patch.id)
          if (!existing) continue
          const dispatched = Math.max(dnShippedMap.get(patch.id) || 0, toNum(meta?.item_meta[patch.id]?.dispatched_qty))
          const nextQty = Math.floor(toNum(patch.qty))
          const nextPrice = Math.max(0, toNum(patch.unit_price))
          if (nextQty < 1) {
            throw new AppError(`Qty "${existing.nama_barang}" minimal 1.`, 400)
          }
          if (nextQty < dispatched) {
            throw new AppError(
              `Qty "${existing.nama_barang}" tidak boleh lebih kecil dari jumlah yang sudah dikirim (${dispatched} ${existing.satuan}).`,
              400,
            )
          }
          await this.sb
            .from('po_items')
            .update({ qty: nextQty, unit_price: nextPrice, subtotal: nextQty * nextPrice })
            .eq('id', patch.id)
        }
      }
    }

    const updatedDetail = await this.baseStore.getPODetail(poId)
    const subtotalAmount = updatedDetail.items.reduce((s, l) => s + l.subtotal, 0)
    const pphPercent =
      input.pph_percent !== undefined
        ? Math.max(0, Math.min(100, toNum(input.pph_percent, 0)))
        : meta?.pph_percent || 0
    const pphAmount = roundMoney((subtotalAmount * pphPercent) / 100)
    const grandTotal = subtotalAmount + pphAmount

    const nextMeta: POMetaEntry = {
      customer_id: nextCustomerId,
      patient_name: input.patient_name !== undefined ? input.patient_name.trim() : meta?.patient_name || '',
      is_jr_care: input.is_jr_care !== undefined ? Boolean(input.is_jr_care) : Boolean(meta?.is_jr_care),
      delivery_date:
        input.delivery_date !== undefined ? (input.delivery_date || '').trim() || null : meta?.delivery_date || null,
      subtotal_amount: subtotalAmount,
      pph_percent: pphPercent,
      pph_amount: pphAmount,
      grand_total: grandTotal,
      po_status: meta?.po_status || 'pending',
      stock_deducted: Boolean(meta?.stock_deducted),
      stock_deducted_at: meta?.stock_deducted_at || null,
      stock_deducted_by_name: meta?.stock_deducted_by_name || '',
      item_meta: nextItemMeta,
    }
    state.po_meta[poId] = nextMeta

    // Sinkronkan status JR Care & nama pasien ke seluruh Surat Jalan, Faktur Penjualan, dan Retur terkait PO ini
    const syncedDnIds = new Set<string>()
    for (const dn of state.delivery_notes) {
      if (dn.po_id === poId) {
        dn.is_jr_care = Boolean(nextMeta.is_jr_care)
        dn.patient_name = nextMeta.patient_name
        dn.customer_id = nextMeta.customer_id
        dn.customer_name = nextCustomerName
        syncedDnIds.add(dn.id)
      }
    }
    for (const inv of state.sales_invoices) {
      if (inv.po_id === poId || syncedDnIds.has(inv.delivery_note_id)) {
        inv.is_jr_care = Boolean(nextMeta.is_jr_care)
        inv.patient_name = nextMeta.patient_name
        inv.customer_id = nextMeta.customer_id
        inv.customer_name = nextCustomerName
      }
    }
    for (const ret of state.goods_returns) {
      if (syncedDnIds.has(ret.delivery_note_id)) {
        ret.is_jr_care = Boolean(nextMeta.is_jr_care)
        ret.patient_name = nextMeta.patient_name
        ret.customer_id = nextMeta.customer_id
        ret.customer_name = nextCustomerName
      }
    }

    await this.saveState(state, [
      'pos',
      'items',
      'stock-out',
      'delivery-notes',
      'sales-invoices',
      'returns',
      'dashboard',
    ])
    await this.reallocateActivePOs(actor)

    await this.logActivity(
      actor,
      'PO_UPDATE',
      'Pesanan / PO',
      poId,
      detail.po_number,
      `Memperbarui ${detail.po_number} (${nextCustomerName}${deletedIds.length > 0 ? `, hapus ${deletedIds.length} barang` : ''}, Total Rp${grandTotal.toLocaleString('id-ID')})`,
    )

    return this.getEnrichedPODetail(poId)
  }

  async deleteJRCarePO(poId: string, actor: ActivityActor, cascade = false): Promise<void> {
    const state = await this.loadState(true)
    const detail = await this.baseStore.getPODetail(poId)
    const meta = state.po_meta[poId]

    const linkedDNs = state.delivery_notes.filter((dn) => dn.po_id === poId)
    const linkedDNIds = new Set(linkedDNs.map((d) => d.id))
    const linkedInvoices = state.sales_invoices.filter(
      (inv) => inv.po_id === poId || linkedDNIds.has(inv.delivery_note_id),
    )
    const linkedInvoiceIds = new Set(linkedInvoices.map((i) => i.id))
    const linkedReturns = state.goods_returns.filter((r) => linkedDNIds.has(r.delivery_note_id))
    const linkedPayments = state.customer_payments.filter((pay) =>
      pay.allocations.some(
        (a) =>
          (a.sales_invoice_id && linkedInvoiceIds.has(a.sales_invoice_id)) ||
          (a.delivery_note_id && linkedDNIds.has(a.delivery_note_id)),
      ),
    )

    const linkedItems: LinkedDeleteItem[] = [
      ...linkedDNs.map((d) => ({
        type: 'delivery_note' as const,
        type_label: 'Surat Jalan',
        id: d.id,
        number: d.dn_number,
        detail: `${d.customer_name} • Rp${d.grand_total.toLocaleString('id-ID')}`,
      })),
      ...linkedInvoices.map((i) => ({
        type: 'sales_invoice' as const,
        type_label: 'Faktur Penjualan',
        id: i.id,
        number: i.invoice_number,
        detail: `${i.customer_name} • Rp${i.grand_total.toLocaleString('id-ID')}`,
      })),
      ...linkedReturns.map((r) => ({
        type: 'goods_return' as const,
        type_label: 'Retur Barang',
        id: r.id,
        number: r.return_number,
        detail: `${r.customer_name} • ${r.total_qty} unit`,
      })),
      ...linkedPayments.map((p) => ({
        type: 'customer_payment' as const,
        type_label: 'Pembayaran',
        id: p.id,
        number: p.payment_number,
        detail: `${p.customer_name} • Rp${p.amount.toLocaleString('id-ID')}`,
      })),
    ]

    if (linkedItems.length > 0 && !cascade) {
      throw new AppError(
        `PO ${detail.po_number} masih memiliki ${linkedItems.length} data terkait. Hapus semuanya sekaligus?`,
        409,
        {
          code: 'HAS_LINKED_RECORDS',
          can_cascade: true,
          linked_items: linkedItems,
        },
      )
    }

    const allItems = await this.listEnrichedItems(true)
    const itemMap = new Map(allItems.map((it) => [it.id, it]))

    if (linkedItems.length > 0 && cascade) {
      await this.cascadeCleanupPaymentsInState(state, linkedInvoiceIds, linkedDNIds)

      for (const inv of linkedInvoices) {
        await this.tryMirrorNativeTable('sales_invoices', 'delete', {}, 'id', inv.id)
      }
      state.sales_invoices = state.sales_invoices.filter((i) => !linkedInvoiceIds.has(i.id))

      for (const ret of linkedReturns) {
        await this.reverseReturnInState(state, ret, itemMap, actor, `Hapus cascade (${detail.po_number}) Retur`)
      }
      const linkedReturnIds = new Set(linkedReturns.map((r) => r.id))
      state.goods_returns = state.goods_returns.filter((r) => !linkedReturnIds.has(r.id))

      for (const dn of linkedDNs) {
        await this.reverseDNInState(state, dn, itemMap, actor)
      }
      state.delivery_notes = state.delivery_notes.filter((d) => !linkedDNIds.has(d.id))
    }

    // Kembalikan sisa stok fisik yang dipotong langsung oleh PO (di luar DN yang sudah dikembalikan di atas)
    const stockOutPOIds = await this.getStockOutPOIdSet([poId])
    const poHasStockOut = this.hasPOStockDeductionEvidence(poId, state, stockOutPOIds)
    const restoreMap = new Map<string, number>()

    if (this.sb) {
      const { data: poStockOuts } = await this.sb
        .from('stock_out')
        .select('item_id, jumlah')
        .eq('po_id', poId)
      for (const row of poStockOuts || []) {
        const qty = Math.max(0, toNum(row.jumlah))
        if (row.item_id && qty > 0) {
          restoreMap.set(String(row.item_id), (restoreMap.get(String(row.item_id)) || 0) + qty)
        }
      }
    }

    if (restoreMap.size === 0 && poHasStockOut && linkedDNs.length === 0) {
      for (const line of detail.items) {
        const deducted = meta
          ? this.getEffectiveLineStockDeductedQty(line, meta, 0, true)
          : line.qty
        if (line.item_id && deducted > 0) {
          restoreMap.set(line.item_id, (restoreMap.get(line.item_id) || 0) + deducted)
        }
      }
    }

    if (restoreMap.size > 0) {
      for (const [itemId, restoreQty] of restoreMap.entries()) {
        const item = itemMap.get(itemId)
        if (!item || restoreQty <= 0) continue
        const nextOnHand = await this.adjustItemStockDirect(item.id, item.stok + restoreQty, true)
        item.stok = nextOnHand
        const resv = toNum(item.reserved_stock)
        this.pushMovement(state, {
          item_id: item.id,
          kode_barang: item.kode,
          code_jr_care: item.code_jr_care || '',
          nama_barang: item.nama,
          ukuran: item.ukuran,
          movement_type: 'reversal',
          qty_change: restoreQty,
          reserved_change: 0,
          on_hand_after: nextOnHand,
          reserved_after: resv,
          available_after: nextOnHand < 0 ? nextOnHand : Math.max(0, nextOnHand - resv),
          reference_type: 'po',
          reference_id: poId,
          reference_number: detail.po_number,
          notes: `Hapus PO ${detail.po_number} (${detail.customer_name}) — stok fisik dikembalikan`,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      }
    }

    if (this.sb) {
      await this.sb.from('stock_out').delete().eq('po_id', poId)
      const { error: delErr } = await this.sb.from('purchase_orders').delete().eq('id', poId)
      if (delErr) throw new AppError(`Gagal menghapus PO ${detail.po_number}: ${delErr.message}`, 500)
    } else {
      await this.baseStore.deletePO(poId, actor)
    }

    delete state.po_meta[poId]
    await this.saveState(state, [
      'pos',
      'items',
      'stock-in',
      'stock-out',
      'delivery-notes',
      'sales-invoices',
      'customer-payments',
      'returns',
      'dashboard',
    ])
    await this.reallocateActivePOs(actor)

    await this.logActivity(
      actor,
      'PO_DELETE',
      'Pesanan / PO',
      poId,
      detail.po_number,
      `Menghapus ${detail.po_number} (${detail.customer_name})${linkedItems.length > 0 ? ` beserta ${linkedItems.length} data terkait` : ''}`,
    )
  }

  async listEnrichedPOs(): Promise<PurchaseOrderSummary[]> {
    const [rawPOs, state, allItems] = await Promise.all([
      this.baseStore.listPOs(),
      this.loadState(),
      this.listEnrichedItems(true),
    ])
    const poIds = rawPOs.map((p) => p.id)
    const linesByPo = new Map<string, POItemRecord[]>()
    if (this.sb && poIds.length > 0) {
      const { data } = await this.sb.from('po_items').select('*').in('po_id', poIds)
      for (const row of (data || []) as POItemRecord[]) {
        const arr = linesByPo.get(row.po_id) || []
        arr.push({ ...row, qty: toNum(row.qty), unit_price: toNum(row.unit_price), subtotal: toNum(row.subtotal) })
        linesByPo.set(row.po_id, arr)
      }
    }

    const dnShippedMap = this.computeShippedQtyByPOItem(state)
    const stockOutPOIds = await this.getStockOutPOIdSet(poIds)
    const itemMap = new Map(allItems.map((it) => [it.id, it]))
    const invoicePaid = this.computeSalesInvoicesPaidMap(state)

    return rawPOs.map((po) => {
      const meta = state.po_meta[po.id]
      const lines = linesByPo.get(po.id) || []
      const poHasStockOut = this.hasPOStockDeductionEvidence(po.id, state, stockOutPOIds)

      if (!meta) {
        const totalOrdered = lines.reduce((s, l) => s + l.qty, 0)
        const totalDispatched = lines.reduce((s, l) => s + Math.min(l.qty, dnShippedMap.get(l.id) || 0), 0)
        // Hanya anggap sudah dikirim jika memang ada Surat Jalan aktif atau histori stock_out legacy pre-v4
        const isLegacyDispatched = totalDispatched === 0 && poHasStockOut
        const effectiveDispatched = isLegacyDispatched ? totalOrdered : totalDispatched
        let fallbackStatus: POOperationalStatus = 'ready'
        if (totalOrdered > 0 && effectiveDispatched >= totalOrdered) {
          fallbackStatus = 'shipped'
        } else if (effectiveDispatched > 0) {
          fallbackStatus = 'partial'
        } else {
          const anyShortage = lines.some((l) => {
            const it = itemMap.get(l.item_id)
            return (it?.available_stock ?? it?.stok ?? 0) < l.qty
          })
          fallbackStatus = anyShortage ? 'waiting_procurement' : 'ready'
        }
        return {
          ...po,
          subtotal_amount: po.total_amount,
          pph_percent: 0,
          pph_amount: 0,
          grand_total: po.total_amount,
          po_status: fallbackStatus,
          stock_deducted: poHasStockOut,
          total_ordered_qty: totalOrdered,
          total_dispatched_qty: effectiveDispatched,
          total_reserved_qty: 0,
          total_shortage_qty: 0,
        }
      }
      const calc = this.computePOOperationalStatus(lines, meta, dnShippedMap, poHasStockOut)
      const subtotalAmount = lines.length > 0 ? lines.reduce((s, l) => s + l.subtotal, 0) : meta.subtotal_amount
      const pphAmount = roundMoney((subtotalAmount * meta.pph_percent) / 100)
      const grandTotal = subtotalAmount + pphAmount

      const activeInvoices = state.sales_invoices.filter((inv) => inv.po_id === po.id && inv.status !== 'cancelled')
      const paidViaCustomer = activeInvoices.reduce((s, inv) => s + (invoicePaid.get(inv.id) || 0), 0)
      const totalPaid = Math.max(po.paid_amount, paidViaCustomer)
      const remaining = Math.max(0, grandTotal - totalPaid)

      let payStatus = po.status
      if (grandTotal > 0 && remaining <= 0) payStatus = 'Lunas'
      else if (totalPaid > 0) payStatus = 'Sebagian'
      else payStatus = 'Belum bayar'

      return {
        ...po,
        customer_id: meta.customer_id,
        patient_name: meta.patient_name,
        is_jr_care: Boolean(meta.is_jr_care),
        delivery_date: meta.delivery_date,
        subtotal_amount: subtotalAmount,
        pph_percent: meta.pph_percent,
        pph_amount: pphAmount,
        grand_total: grandTotal,
        total_amount: grandTotal,
        paid_amount: totalPaid,
        remaining_amount: remaining,
        status: payStatus,
        po_status: calc.poStatus,
        stock_deducted: calc.effectiveStockDeducted,
        stock_deducted_at: calc.effectiveStockDeducted ? meta.stock_deducted_at : null,
        stock_deducted_by_name: calc.effectiveStockDeducted ? meta.stock_deducted_by_name : '',
        total_ordered_qty: calc.totalOrdered,
        total_dispatched_qty: calc.totalDispatched,
        total_reserved_qty: calc.totalReserved,
        total_shortage_qty: calc.totalShortage,
      }
    })
  }

  async getEnrichedPODetail(poId: string): Promise<PurchaseOrderDetail> {
    const [detail, state, allItems, stockOutPOIds] = await Promise.all([
      this.baseStore.getPODetail(poId),
      this.loadState(),
      this.listEnrichedItems(true),
      this.getStockOutPOIdSet([poId]),
    ])
    const itemMap = new Map(allItems.map((it) => [it.id, it]))
    const meta = state.po_meta[poId]
    const linkedDNs = state.delivery_notes.filter((dn) => dn.po_id === poId)
    const dnShippedMap = this.computeShippedQtyByPOItem(state, poId)
    const poHasStockOut = this.hasPOStockDeductionEvidence(poId, state, stockOutPOIds)

    const enrichedItems: POItemRecord[] = detail.items.map((line) => {
      const it = itemMap.get(line.item_id)
      const lm = meta?.item_meta[line.id]
      const dnShipped = Math.min(line.qty, dnShippedMap.get(line.id) || 0)
      const isLegacyDispatched = !meta && dnShipped === 0 && poHasStockOut
      const dispatched = isLegacyDispatched ? line.qty : dnShipped
      const deducted = meta
        ? this.getEffectiveLineStockDeductedQty(line, meta, dispatched, poHasStockOut)
        : isLegacyDispatched
          ? line.qty
          : 0
      const remainingNeed = Math.max(0, line.qty - Math.max(dispatched, deducted))
      const reserved = meta && meta.po_status !== 'cancelled' ? Math.min(remainingNeed, toNum(lm?.reserved_qty)) : 0
      const shortage = meta && meta.po_status !== 'cancelled' ? Math.max(0, remainingNeed - reserved) : 0
      return {
        ...line,
        code_jr_care: lm?.code_jr_care || it?.code_jr_care || '',
        reserved_qty: reserved,
        dispatched_qty: dispatched,
        shortage_qty: shortage,
        available_at_check: it?.available_stock ?? it?.stok ?? 0,
      }
    })

    const subtotalAmount = enrichedItems.reduce((s, l) => s + l.subtotal, 0)
    const pphPercent = meta?.pph_percent || 0
    const pphAmount = roundMoney((subtotalAmount * pphPercent) / 100)
    const grandTotal = subtotalAmount + pphAmount

    let calc: {
      poStatus: POOperationalStatus
      totalOrdered: number
      totalDispatched: number
      totalReserved: number
      totalShortage: number
      effectiveStockDeducted: boolean
    }
    if (meta) {
      calc = this.computePOOperationalStatus(enrichedItems, meta, dnShippedMap, poHasStockOut)
    } else {
      const totalOrdered = enrichedItems.reduce((s, l) => s + l.qty, 0)
      const totalDispatched = enrichedItems.reduce((s, l) => s + (l.dispatched_qty || 0), 0)
      const fallbackStatus: POOperationalStatus =
        totalOrdered > 0 && totalDispatched >= totalOrdered
          ? 'shipped'
          : totalDispatched > 0
            ? 'partial'
            : 'ready'
      calc = {
        poStatus: fallbackStatus,
        totalOrdered,
        totalDispatched,
        totalReserved: 0,
        totalShortage: 0,
        effectiveStockDeducted: poHasStockOut,
      }
    }

    return {
      ...detail,
      customer_id: meta?.customer_id ?? null,
      patient_name: meta?.patient_name || '',
      is_jr_care: Boolean(meta?.is_jr_care),
      delivery_date: meta?.delivery_date || null,
      subtotal_amount: subtotalAmount,
      pph_percent: pphPercent,
      pph_amount: pphAmount,
      grand_total: grandTotal,
      total_amount: grandTotal,
      remaining_amount: Math.max(0, grandTotal - detail.paid_amount),
      po_status: calc.poStatus,
      stock_deducted: calc.effectiveStockDeducted,
      stock_deducted_at: calc.effectiveStockDeducted ? meta?.stock_deducted_at || null : null,
      stock_deducted_by_name: calc.effectiveStockDeducted ? meta?.stock_deducted_by_name || '' : '',
      total_ordered_qty: calc.totalOrdered,
      total_dispatched_qty: calc.totalDispatched,
      total_reserved_qty: calc.totalReserved,
      total_shortage_qty: calc.totalShortage,
      items: enrichedItems,
      delivery_notes: linkedDNs,
    }
  }

  async listEnrichedStockOut(): Promise<StockOutRecord[]> {
    const [records, state] = await Promise.all([this.baseStore.listStockOut(), this.loadState()])
    return records.map((r) => {
      const meta = state.stock_out_meta[r.id]
      const itemMeta = state.item_meta[r.item_id]
      if (!meta) {
        return {
          ...r,
          code_jr_care: itemMeta?.code_jr_care || r.code_jr_care || '',
          transaction_type: r.source === 'po' ? 'sale' : 'internal',
          stock_deducted: true,
        }
      }
      return {
        ...r,
        customer_id: meta.customer_id,
        customer_name: meta.customer_name || r.customer_name || null,
        code_jr_care: meta.code_jr_care || itemMeta?.code_jr_care || '',
        patient_name: meta.patient_name || null,
        is_jr_care: Boolean(meta.is_jr_care),
        delivery_date: meta.delivery_date || null,
        transaction_type: meta.transaction_type,
        unit_price: meta.unit_price,
        subtotal: meta.subtotal,
        stock_deducted: meta.stock_deducted,
        stock_deducted_at: meta.stock_deducted_at,
        delivery_note_id: meta.delivery_note_id,
      }
    })
  }

  async createNonPOStockOutBatch(
    input: {
      tanggal: string
      source: 'manual' | 'recipe'
      recipe_id?: string
      transaction_type?: StockOutTransactionType
      customer_id?: string | null
      customer_name?: string
      patient_name?: string
      is_jr_care?: boolean
      delivery_date?: string | null
      catatan?: string
      stock_deducted?: boolean
      items?: Array<{ item_id: string; jumlah: number; unit_price?: number }>
    },
    actor: ActivityActor,
  ): Promise<{ records: StockOutRecord[]; batch_code: string }> {
    if (input.source === 'recipe') {
      const result = await this.baseStore.createStockOutBatch(input, actor)
      const state = await this.loadState(true)
      const items = await this.listEnrichedItems(true)
      const itemMap = new Map(items.map((it) => [it.id, it]))
      for (const rec of result.records) {
        const it = itemMap.get(rec.item_id)
        this.pushMovement(state, {
          item_id: rec.item_id,
          kode_barang: rec.kode_barang,
          code_jr_care: it?.code_jr_care || '',
          nama_barang: rec.nama_barang,
          ukuran: rec.ukuran,
          movement_type: 'stock_out',
          qty_change: -rec.jumlah,
          reserved_change: 0,
          on_hand_after: it?.stok ?? 0,
          reserved_after: it?.reserved_stock ?? 0,
          available_after: it?.available_stock ?? 0,
          reference_type: 'recipe',
          reference_id: rec.recipe_id || rec.id,
          reference_number: rec.recipe_code || result.batch_code,
          notes: rec.catatan || `Pengeluaran Resep ${rec.recipe_code || result.batch_code}`,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      }
      await this.saveState(state)
      return { records: await this.listEnrichedStockOut().then((all) => all.filter((x) => result.records.some((r) => r.id === x.id))), batch_code: result.batch_code }
    }

    const tanggal = (input.tanggal || '').trim()
    if (!tanggal) throw new AppError('Tanggal transaksi wajib diisi.', 400)
    const rawItems = input.items || []
    if (rawItems.length === 0) throw new AppError('Minimal pilih 1 barang.', 400)

    const state = await this.loadState(true)
    const items = await this.listEnrichedItems(true)
    const itemMap = new Map(items.map((it) => [it.id, it]))

    validateDuplicateLines(rawItems, itemMap)

    const txType: StockOutTransactionType =
      input.transaction_type === 'internal' || input.transaction_type === 'non_sale' ? input.transaction_type : 'sale'
    const customer = input.customer_id ? state.customers.find((c) => c.id === input.customer_id) || null : null
    const customerName = (customer?.name || input.customer_name || '').trim()
    if (txType === 'sale' && !customerName) {
      throw new AppError('Pilih Customer terlebih dahulu untuk transaksi Penjualan Non-PO.', 400)
    }

    const deductNow = input.stock_deducted !== undefined ? Boolean(input.stock_deducted) : true

    const parsed = rawItems.map((l) => {
      const it = itemMap.get(l.item_id)
      if (!it) throw new AppError('Barang tidak ditemukan di Master Barang.', 404)
      if (it.is_active === false) throw new AppError(`Barang "${it.nama}" sedang nonaktif.`, 400)
      const qty = Math.floor(toNum(l.jumlah))
      if (qty <= 0) throw new AppError(`Jumlah "${it.nama}" harus lebih dari 0.`, 400)
      const avail = Math.max(0, toNum(it.available_stock, it.stok))
      if (deductNow && qty > avail) {
        throw new AppError(
          `Available Stock "${it.nama} (${it.ukuran})" hanya ${avail} ${it.satuan} (On Hand ${it.stok}, Reserved ${it.reserved_stock || 0}).`,
          400,
        )
      }
      const unitPrice = txType === 'sale' ? Math.max(0, toNum(l.unit_price !== undefined ? l.unit_price : it.harga)) : 0
      return { item: it, qty, unit_price: unitPrice, subtotal: qty * unitPrice }
    })

    const existingOut = await this.baseStore.listStockOut()
    let maxBk = 0
    for (const r of existingOut) {
      const m = String(r.batch_code || '').toUpperCase().match(/^BK-(\d+)$/)
      if (m) {
        const n = Number(m[1])
        if (Number.isFinite(n) && n > maxBk) maxBk = n
      }
    }
    const batchCode = `BK-${padSeq(maxBk + 1, 3)}`
    const now = new Date().toISOString()

    if (deductNow) {
      for (const pl of parsed) {
        const nextOnHand = Math.max(0, pl.item.stok - pl.qty)
        await this.adjustItemStockDirect(pl.item.id, nextOnHand)
        pl.item.stok = nextOnHand
      }
    }

    if (!this.sb) throw new AppError('Mode Supabase diperlukan.', 500)

    const { data: inserted, error: insErr } = await this.sb
      .from('stock_out')
      .insert(
        parsed.map((pl) => ({
          batch_code: batchCode,
          tanggal,
          item_id: pl.item.id,
          kode_barang: pl.item.kode,
          nama_barang: pl.item.nama,
          ukuran: pl.item.ukuran,
          satuan: pl.item.satuan,
          jumlah: pl.qty,
          source: 'manual',
          customer_name: customerName || null,
          catatan: (input.catatan || '').trim(),
          created_by: actor.id,
          created_by_name: actor.name,
          created_by_role: actor.role,
        })),
      )
      .select('*')

    if (insErr) throw new AppError(`Gagal menyimpan barang keluar: ${insErr.message}`, 500)

    const insertedRows = (inserted || []) as StockOutRecord[]
    for (let i = 0; i < insertedRows.length; i += 1) {
      const row = insertedRows[i]
      const pl = parsed[i]
      state.stock_out_meta[row.id] = {
        customer_id: customer?.id || null,
        customer_name: customerName,
        code_jr_care: pl.item.code_jr_care || '',
        patient_name: (input.patient_name || '').trim(),
        is_jr_care: Boolean(input.is_jr_care),
        delivery_date: (input.delivery_date || '').trim() || null,
        transaction_type: txType,
        unit_price: pl.unit_price,
        subtotal: pl.subtotal,
        stock_deducted: deductNow,
        stock_deducted_at: deductNow ? now : null,
        delivery_note_id: null,
      }
      if (deductNow) {
        const resv = toNum(pl.item.reserved_stock)
        this.pushMovement(state, {
          item_id: pl.item.id,
          kode_barang: pl.item.kode,
          code_jr_care: pl.item.code_jr_care || '',
          nama_barang: pl.item.nama,
          ukuran: pl.item.ukuran,
          movement_type: 'stock_out',
          qty_change: -pl.qty,
          reserved_change: 0,
          on_hand_after: pl.item.stok,
          reserved_after: resv,
          available_after: Math.max(0, pl.item.stok - resv),
          reference_type: 'stock_out',
          reference_id: row.id,
          reference_number: batchCode,
          notes: `${txType === 'sale' ? 'Penjualan Non-PO' : txType === 'internal' ? 'Pemakaian Internal' : 'Pengeluaran Non-Penjualan'} ${batchCode}${customerName ? ` — ${customerName}` : ''}`,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      }
    }

    await this.saveState(state, ['stock-out', 'items', 'delivery-notes', 'dashboard'])
    await this.logActivity(
      actor,
      'STOCK_OUT',
      'Barang Keluar',
      insertedRows[0]?.id || null,
      batchCode,
      `Mencatat Barang Keluar ${batchCode} (${txType === 'sale' ? 'Penjualan Non-PO' : txType === 'internal' ? 'Internal' : 'Non-Penjualan'}, ${deductNow ? 'stok sudah dipotong' : 'belum potong stok'})`,
    )

    const enriched = await this.listEnrichedStockOut()
    const idSet = new Set(insertedRows.map((x) => x.id))
    return { batch_code: batchCode, records: enriched.filter((r) => idSet.has(r.id)) }
  }

  async confirmStockOutDeduction(recordId: string, actor: ActivityActor): Promise<StockOutRecord> {
    const state = await this.loadState(true)
    const records = await this.listEnrichedStockOut()
    const target = records.find((r) => r.id === recordId)
    if (!target) throw new AppError('Catatan barang keluar tidak ditemukan.', 404)

    const meta = state.stock_out_meta[recordId]
    if (!meta || meta.stock_deducted) {
      throw new AppError('Stok untuk transaksi barang keluar ini sudah pernah dipotong.', 400)
    }

    const items = await this.listEnrichedItems(true)
    const item = items.find((x) => x.id === target.item_id)
    if (!item) throw new AppError('Barang tidak ditemukan.', 404)

    const avail = Math.max(0, toNum(item.available_stock, item.stok))
    if (target.jumlah > avail) {
      throw new AppError(
        `Available Stock "${item.nama} (${item.ukuran})" hanya ${avail} ${item.satuan}, tidak cukup untuk memotong ${target.jumlah} ${item.satuan}.`,
        400,
      )
    }

    const nextOnHand = Math.max(0, item.stok - target.jumlah)
    await this.adjustItemStockDirect(item.id, nextOnHand)

    const now = new Date().toISOString()
    meta.stock_deducted = true
    meta.stock_deducted_at = now
    const resv = toNum(item.reserved_stock)

    this.pushMovement(state, {
      item_id: item.id,
      kode_barang: item.kode,
      code_jr_care: item.code_jr_care || '',
      nama_barang: item.nama,
      ukuran: item.ukuran,
      movement_type: 'stock_out',
      qty_change: -target.jumlah,
      reserved_change: 0,
      on_hand_after: nextOnHand,
      reserved_after: resv,
      available_after: Math.max(0, nextOnHand - resv),
      reference_type: 'stock_out',
      reference_id: recordId,
      reference_number: target.batch_code,
      notes: `Konfirmasi checklist potong stok ${target.batch_code}`,
      actor_id: actor.id,
      actor_name: actor.name,
    })

    await this.saveState(state, ['stock-out', 'items', 'dashboard'])
    await this.logActivity(
      actor,
      'STOCK_OUT_DEDUCT',
      'Barang Keluar',
      recordId,
      target.batch_code,
      `Mengonfirmasi pemotongan stok fisik ${target.nama_barang} (-${target.jumlah} ${target.satuan}) pada ${target.batch_code}`,
    )

    return { ...target, stock_deducted: true, stock_deducted_at: now }
  }

  private computeBilledQtyByDNItem(state: V4StateBlob): Map<string, number> {
    const map = new Map<string, number>()
    for (const inv of state.sales_invoices) {
      if (inv.status === 'cancelled') continue
      for (const line of inv.items) {
        if (!line.delivery_note_item_id) continue
        map.set(line.delivery_note_item_id, (map.get(line.delivery_note_item_id) || 0) + toNum(line.qty))
      }
    }
    return map
  }

  private computeReturnedQtyByDNItem(state: V4StateBlob): Map<string, number> {
    const map = new Map<string, number>()
    for (const ret of state.goods_returns) {
      if (ret.status === 'cancelled') continue
      for (const line of ret.items) {
        if (!line.delivery_note_item_id) continue
        map.set(line.delivery_note_item_id, (map.get(line.delivery_note_item_id) || 0) + toNum(line.qty))
      }
    }
    return map
  }

  async listDeliveryNotes(): Promise<DeliveryNoteRecord[]> {
    const state = await this.loadState()
    const billedMap = this.computeBilledQtyByDNItem(state)
    const returnedMap = this.computeReturnedQtyByDNItem(state)
    return [...state.delivery_notes]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((dn) => {
        const items = dn.items.map((it) => {
          const billed = billedMap.get(it.id) || 0
          const returned = returnedMap.get(it.id) || 0
          return {
            ...it,
            billed_qty: billed,
            remaining_billable_qty: Math.max(0, it.qty - billed),
            returned_qty: returned,
            remaining_returnable_qty: Math.max(0, it.qty - returned),
          }
        })
        const activeInvs = state.sales_invoices.filter(
          (inv) => inv.delivery_note_id === dn.id && inv.status !== 'cancelled',
        )
        const invoicedAmount = activeInvs.reduce((s, inv) => s + inv.grand_total, 0)
        const totalRemainingQty = items.reduce((s, it) => s + (it.remaining_billable_qty || 0), 0)
        const poMeta = dn.po_id ? state.po_meta[dn.po_id] : undefined
        const resolvedIsJrCare = poMeta ? Boolean(poMeta.is_jr_care) : Boolean(dn.is_jr_care)
        const resolvedPatientName = poMeta ? poMeta.patient_name : dn.patient_name
        return {
          ...dn,
          is_jr_care: resolvedIsJrCare,
          patient_name: resolvedPatientName,
          items,
          invoiced_amount: invoicedAmount,
          has_invoice: activeInvs.length > 0,
          fully_invoiced: dn.is_billable && items.length > 0 && totalRemainingQty === 0,
        }
      })
  }

  async createDeliveryNote(
    input: {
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
    },
    actor: ActivityActor,
  ): Promise<DeliveryNoteRecord> {
    const state = await this.loadState(true)
    const deliveryDate = (input.delivery_date || '').trim() || new Date().toISOString().slice(0, 10)
    const ppnPercent = Math.max(
      0,
      Math.min(100, toNum(input.ppn_percent, state.company.default_ppn_percent ?? 11)),
    )
    const deductStock = input.deduct_stock !== undefined ? Boolean(input.deduct_stock) : true
    const now = new Date().toISOString()

    const prefix = normalizePrefix(state.company.dn_prefix, 'DN/GWB/2026/')
    let seq = Math.max(1, Math.floor(toNum(state.company.dn_next_seq, 1)))
    const existingNumbers = new Set(state.delivery_notes.map((d) => d.dn_number.toUpperCase()))
    let dnNumber = `${prefix}${padSeq(seq, 3)}`
    while (existingNumbers.has(dnNumber.toUpperCase())) {
      seq += 1
      dnNumber = `${prefix}${padSeq(seq, 3)}`
    }

    const dnId = crypto.randomUUID()
    const dnItems: DeliveryNoteItemRecord[] = []
    let poId: string | null = null
    let poNumber = ''
    let poDate: string | null = null
    let stockOutBatchCode = ''
    let customerId: string | null = null
    let customerName = ''
    let customerAddress = ''
    let patientName = ''
    let isJrCare = false
    let isBillable = true
    let stockDeductedFlag = false

    const allItems = await this.listEnrichedItems(true)
    const itemMap = new Map(allItems.map((it) => [it.id, it]))

    let linkedPoForCalc: { po: PurchaseOrderDetail; poMeta: POMetaEntry; poHasStockOut: boolean } | null = null

    if (input.source_type === 'po') {
      if (!input.po_id) throw new AppError('Pilih Purchase Order (PO) terlebih dahulu.', 400)
      const po = await this.getEnrichedPODetail(input.po_id)
      let poMeta = state.po_meta[po.id]
      if (!poMeta) {
        poMeta = {
          customer_id: po.customer_id ?? null,
          patient_name: po.patient_name || '',
          delivery_date: po.delivery_date || null,
          subtotal_amount: po.subtotal_amount ?? po.total_amount,
          pph_percent: po.pph_percent || 0,
          pph_amount: po.pph_amount || 0,
          grand_total: po.grand_total ?? po.total_amount,
          po_status: 'ready',
          stock_deducted: Boolean(po.stock_deducted),
          stock_deducted_at: po.stock_deducted_at || null,
          stock_deducted_by_name: po.stock_deducted_by_name || '',
          item_meta: {},
        }
        state.po_meta[po.id] = poMeta
      }
      if (poMeta.po_status === 'cancelled') {
        throw new AppError(`PO ${po.po_number} sudah dibatalkan.`, 400)
      }

      const dnShippedMap = this.computeShippedQtyByPOItem(state, po.id)
      const stockOutPOIds = await this.getStockOutPOIdSet([po.id])
      let poHasStockOut = this.hasPOStockDeductionEvidence(po.id, state, stockOutPOIds)

      poId = po.id
      poNumber = po.po_number
      poDate = po.order_date
      customerId = poMeta.customer_id
      customerName = po.customer_name
      const cust = customerId ? state.customers.find((c) => c.id === customerId) : null
      customerAddress = po.delivery_address || cust?.address || ''
      patientName = poMeta.patient_name || ''
      isJrCare = input.is_jr_care !== undefined ? Boolean(input.is_jr_care) : Boolean(poMeta.is_jr_care)
      isBillable = true

      const requestedByPoItem = new Map<string, number>()
      if (Array.isArray(input.items) && input.items.length > 0) {
        for (const req of input.items) {
          if (!req.po_item_id) continue
          const q = Math.floor(toNum(req.qty))
          if (q > 0) requestedByPoItem.set(req.po_item_id, q)
        }
      } else {
        for (const line of po.items) {
          const alreadySentViaDN = dnShippedMap.get(line.id) || 0
          const rem = Math.max(0, line.qty - alreadySentViaDN)
          if (rem > 0) requestedByPoItem.set(line.id, rem)
        }
      }

      if (requestedByPoItem.size === 0) {
        throw new AppError(`Seluruh barang pada ${po.po_number} sudah dikirim (tidak ada sisa kirim).`, 400)
      }

      const toProcess: Array<{
        poLine: POItemRecord
        shipQty: number
        alreadySentViaDN: number
        alreadyDeducted: number
        needDeduct: number
        item: Item | undefined
      }> = []

      for (const [poItemId, shipQty] of requestedByPoItem.entries()) {
        const poLine = po.items.find((x) => x.id === poItemId)
        if (!poLine) throw new AppError('Baris item PO tidak valid.', 400)
        const alreadySentViaDN = dnShippedMap.get(poLine.id) || 0
        const maxShip = Math.max(0, poLine.qty - alreadySentViaDN)
        if (shipQty > maxShip) {
          throw new AppError(
            `Jumlah kirim "${poLine.nama_barang}" (${shipQty}) melebihi sisa belum dikirim (${maxShip} ${poLine.satuan}).`,
            400,
          )
        }
        const alreadyDeducted = this.getEffectiveLineStockDeductedQty(poLine, poMeta, alreadySentViaDN, poHasStockOut)
        const needDeduct = deductStock
          ? Math.max(0, Math.min(shipQty, poLine.qty - alreadyDeducted))
          : 0
        const item = itemMap.get(poLine.item_id)
        if (needDeduct > 0) {
          if (!item) throw new AppError(`Barang "${poLine.nama_barang}" tidak ditemukan.`, 404)
          if (item.stok < needDeduct) {
            throw new AppError(
              `Stok fisik (On Hand) "${item.nama} (${item.ukuran})" hanya ${item.stok} ${item.satuan}, dibutuhkan ${needDeduct} ${item.satuan}.`,
              400,
            )
          }
        }
        toProcess.push({ poLine, shipQty, alreadySentViaDN, alreadyDeducted, needDeduct, item })
      }

      for (const { poLine, shipQty, alreadySentViaDN, alreadyDeducted, needDeduct, item } of toProcess) {
        const lm = poMeta.item_meta[poLine.id] || {
          code_jr_care: poLine.code_jr_care || item?.code_jr_care || '',
          reserved_qty: 0,
          dispatched_qty: alreadySentViaDN,
          stock_deducted_qty: alreadyDeducted,
          shortage_qty: 0,
        }

        const nextDispatched = alreadySentViaDN + shipQty
        let nextDeducted = alreadyDeducted

        if (needDeduct > 0 && item) {
          const nextOnHand = Math.max(0, item.stok - needDeduct)
          await this.adjustItemStockDirect(item.id, nextOnHand)
          item.stok = nextOnHand

          const releaseResv = Math.min(toNum(lm.reserved_qty), needDeduct)
          lm.reserved_qty = Math.max(0, toNum(lm.reserved_qty) - releaseResv)
          nextDeducted = Math.min(poLine.qty, alreadyDeducted + needDeduct)
          stockDeductedFlag = true
          poHasStockOut = true

          const nextResvTotal = Math.max(0, toNum(item.reserved_stock) - releaseResv)
          this.pushMovement(state, {
            item_id: item.id,
            kode_barang: item.kode,
            code_jr_care: item.code_jr_care || '',
            nama_barang: item.nama,
            ukuran: item.ukuran,
            movement_type: 'dn_dispatch',
            qty_change: -needDeduct,
            reserved_change: -releaseResv,
            on_hand_after: nextOnHand,
            reserved_after: nextResvTotal,
            available_after: Math.max(0, nextOnHand - nextResvTotal),
            reference_type: 'delivery_note',
            reference_id: dnId,
            reference_number: dnNumber,
            notes: `Pengiriman ${dnNumber} untuk ${po.po_number} (${customerName})`,
            actor_id: actor.id,
            actor_name: actor.name,
          })

          if (this.sb) {
            await this.sb.from('stock_out').insert({
              batch_code: dnNumber,
              tanggal: deliveryDate,
              item_id: item.id,
              kode_barang: item.kode,
              nama_barang: item.nama,
              ukuran: item.ukuran,
              satuan: item.satuan,
              jumlah: needDeduct,
              source: 'po',
              po_id: po.id,
              po_number: po.po_number,
              customer_name: customerName,
              catatan: `Delivery Note ${dnNumber} (${po.po_number}) — ${customerName}`,
              created_by: actor.id,
              created_by_name: actor.name,
              created_by_role: actor.role,
            })
          }
        } else if (alreadyDeducted >= nextDispatched) {
          stockDeductedFlag = true
        }

        lm.dispatched_qty = nextDispatched
        lm.stock_deducted_qty = nextDeducted
        lm.shortage_qty = Math.max(0, poLine.qty - Math.max(nextDispatched, nextDeducted) - toNum(lm.reserved_qty))
        poMeta.item_meta[poLine.id] = lm

        dnItems.push({
          id: crypto.randomUUID(),
          delivery_note_id: dnId,
          po_item_id: poLine.id,
          stock_out_id: null,
          item_id: poLine.item_id,
          kode_barang: poLine.kode_barang,
          code_jr_care: poLine.code_jr_care || item?.code_jr_care || '',
          nama_barang: poLine.nama_barang,
          ukuran: poLine.ukuran,
          satuan: poLine.satuan,
          qty: shipQty,
          unit_price: poLine.unit_price,
          subtotal: shipQty * poLine.unit_price,
          created_at: now,
        })
      }

      linkedPoForCalc = { po, poMeta, poHasStockOut }
    } else {
      const batch = (input.stock_out_batch_code || '').trim()
      if (!batch) throw new AppError('Pilih transaksi Barang Keluar terlebih dahulu.', 400)
      const allStockOut = await this.listEnrichedStockOut()
      const batchRows = allStockOut.filter((r) => r.batch_code === batch && r.source !== 'po')
      if (batchRows.length === 0) {
        throw new AppError(`Batch Barang Keluar "${batch}" tidak ditemukan.`, 404)
      }
      const alreadyLinked = batchRows.find((r) => Boolean(r.delivery_note_id))
      if (alreadyLinked) {
        throw new AppError(`Batch "${batch}" sudah memiliki Delivery Note terkait.`, 409)
      }

      const first = batchRows[0]
      stockOutBatchCode = batch
      customerId = first.customer_id || null
      customerName = first.customer_name || 'Umum / Non-PO'
      const cust = customerId ? state.customers.find((c) => c.id === customerId) : null
      customerAddress = cust?.address || ''
      patientName = first.patient_name || ''
      isJrCare = input.is_jr_care !== undefined ? Boolean(input.is_jr_care) : Boolean(first.is_jr_care)
      isBillable = (first.transaction_type || 'sale') === 'sale'

      for (const row of batchRows) {
        const meta = state.stock_out_meta[row.id]
        const item = itemMap.get(row.item_id)
        if (meta && !meta.stock_deducted && deductStock && item) {
          const avail = Math.max(0, toNum(item.available_stock, item.stok))
          if (row.jumlah > avail) {
            throw new AppError(
              `Available Stock "${item.nama} (${item.ukuran})" hanya ${avail} ${item.satuan}, tidak cukup untuk memotong ${row.jumlah} ${item.satuan}.`,
              400,
            )
          }
          const nextOnHand = Math.max(0, item.stok - row.jumlah)
          await this.adjustItemStockDirect(item.id, nextOnHand)
          item.stok = nextOnHand
          meta.stock_deducted = true
          meta.stock_deducted_at = now
          stockDeductedFlag = true

          const resv = toNum(item.reserved_stock)
          this.pushMovement(state, {
            item_id: item.id,
            kode_barang: item.kode,
            code_jr_care: item.code_jr_care || '',
            nama_barang: item.nama,
            ukuran: item.ukuran,
            movement_type: 'dn_dispatch',
            qty_change: -row.jumlah,
            reserved_change: 0,
            on_hand_after: nextOnHand,
            reserved_after: resv,
            available_after: Math.max(0, nextOnHand - resv),
            reference_type: 'delivery_note',
            reference_id: dnId,
            reference_number: dnNumber,
            notes: `Pengiriman Non-PO ${dnNumber} (${batch})`,
            actor_id: actor.id,
            actor_name: actor.name,
          })
        } else if (meta?.stock_deducted) {
          stockDeductedFlag = true
        }
        if (meta) {
          meta.delivery_note_id = dnId
        }
        const unitPrice = toNum(row.unit_price, item?.harga || 0)
        dnItems.push({
          id: crypto.randomUUID(),
          delivery_note_id: dnId,
          po_item_id: null,
          stock_out_id: row.id,
          item_id: row.item_id,
          kode_barang: row.kode_barang,
          code_jr_care: row.code_jr_care || item?.code_jr_care || '',
          nama_barang: row.nama_barang,
          ukuran: row.ukuran,
          satuan: row.satuan,
          qty: row.jumlah,
          unit_price: unitPrice,
          subtotal: row.jumlah * unitPrice,
          created_at: now,
        })
      }
    }

    const subtotal = dnItems.reduce((s, it) => s + it.subtotal, 0)
    const ppnAmount = roundMoney((subtotal * ppnPercent) / 100)
    const grandTotal = subtotal + ppnAmount

    const dn: DeliveryNoteRecord = {
      id: dnId,
      dn_number: dnNumber,
      source_type: input.source_type,
      po_id: poId,
      po_number: poNumber,
      po_date: poDate,
      stock_out_batch_code: stockOutBatchCode,
      customer_id: customerId,
      customer_name: customerName,
      customer_address: customerAddress,
      patient_name: patientName,
      is_jr_care: isJrCare,
      delivery_date: deliveryDate,
      subtotal,
      ppn_percent: ppnPercent,
      ppn_amount: ppnAmount,
      grand_total: grandTotal,
      received_by: (input.received_by || '').trim(),
      prepared_by: (input.prepared_by || actor.name).trim(),
      approved_by: (input.approved_by || '').trim(),
      notes: (input.notes || '').trim(),
      is_billable: isBillable,
      stock_deducted: stockDeductedFlag,
      status: 'issued',
      created_by: actor.id,
      created_by_name: actor.name,
      created_by_role: actor.role,
      created_at: now,
      items: dnItems,
    }

    state.company.dn_next_seq = seq + 1
    state.delivery_notes.unshift(dn)

    if (linkedPoForCalc) {
      const { po, poMeta, poHasStockOut } = linkedPoForCalc
      const nextDnShippedMap = this.computeShippedQtyByPOItem(state, po.id)
      const calc = this.computePOOperationalStatus(po.items, poMeta, nextDnShippedMap, poHasStockOut)
      poMeta.po_status = calc.poStatus
      poMeta.stock_deducted = calc.effectiveStockDeducted
      if (calc.effectiveStockDeducted) {
        poMeta.stock_deducted_at = poMeta.stock_deducted_at || now
        poMeta.stock_deducted_by_name = poMeta.stock_deducted_by_name || actor.name
      }
    }

    await this.saveState(state, ['delivery-notes', 'pos', 'items', 'stock-out', 'dashboard'])
    await this.reallocateActivePOs(actor)

    await this.logActivity(
      actor,
      'DN_CREATE',
      'Delivery Note',
      dn.id,
      dn.dn_number,
      `Menerbitkan Delivery Note ${dn.dn_number} untuk ${customerName} (${poNumber || 'Non-PO'}, Total Rp${grandTotal.toLocaleString('id-ID')})`,
    )

    return (await this.listDeliveryNotes()).find((x) => x.id === dn.id) || dn
  }

  async updateDeliveryNote(
    id: string,
    input: {
      delivery_date?: string
      is_jr_care?: boolean
      received_by?: string
      prepared_by?: string
      approved_by?: string
      notes?: string
      status?: DeliveryNoteStatus
    },
    actor: ActivityActor,
  ): Promise<DeliveryNoteRecord> {
    const state = await this.loadState(true)
    const idx = state.delivery_notes.findIndex((d) => d.id === id)
    if (idx === -1) throw new AppError('Delivery Note tidak ditemukan.', 404)
    const dn = state.delivery_notes[idx]
    if (dn.status === 'cancelled') {
      throw new AppError('Delivery Note yang sudah dibatalkan tidak dapat diubah.', 400)
    }

    const isCancelling = input.status === 'cancelled'
    if (isCancelling) {
      const hasActiveInvoice = state.sales_invoices.some(
        (inv) => inv.delivery_note_id === id && inv.status !== 'cancelled',
      )
      if (hasActiveInvoice) {
        throw new AppError('Delivery Note sudah memiliki Faktur Penjualan aktif. Batalkan Faktur terlebih dahulu.', 409)
      }
    }

    const updated: DeliveryNoteRecord = {
      ...dn,
      delivery_date: input.delivery_date ? input.delivery_date.trim() : dn.delivery_date,
      is_jr_care: input.is_jr_care !== undefined ? Boolean(input.is_jr_care) : Boolean(dn.is_jr_care),
      received_by: input.received_by !== undefined ? input.received_by.trim() : dn.received_by,
      prepared_by: input.prepared_by !== undefined ? input.prepared_by.trim() : dn.prepared_by,
      approved_by: input.approved_by !== undefined ? input.approved_by.trim() : dn.approved_by,
      notes: input.notes !== undefined ? input.notes.trim() : dn.notes,
      status: input.status || dn.status,
    }
    state.delivery_notes[idx] = updated

    if (input.is_jr_care !== undefined) {
      const nextJr = Boolean(input.is_jr_care)
      if (dn.po_id && state.po_meta[dn.po_id]) {
        state.po_meta[dn.po_id].is_jr_care = nextJr
        const siblingDnIds = new Set<string>()
        for (const otherDn of state.delivery_notes) {
          if (otherDn.po_id === dn.po_id) {
            otherDn.is_jr_care = nextJr
            siblingDnIds.add(otherDn.id)
          }
        }
        for (const inv of state.sales_invoices) {
          if (inv.po_id === dn.po_id || siblingDnIds.has(inv.delivery_note_id)) {
            inv.is_jr_care = nextJr
          }
        }
        for (const ret of state.goods_returns) {
          if (siblingDnIds.has(ret.delivery_note_id)) {
            ret.is_jr_care = nextJr
          }
        }
      } else {
        for (const inv of state.sales_invoices) {
          if (inv.delivery_note_id === dn.id) inv.is_jr_care = nextJr
        }
        for (const ret of state.goods_returns) {
          if (ret.delivery_note_id === dn.id) ret.is_jr_care = nextJr
        }
      }
    }

    if (isCancelling) {
      // Cek item mana saja yang stoknya benar-benar dipotong saat DN ini dibuat
      const dnDeductMovements = state.stock_movements.filter(
        (m) => m.reference_type === 'delivery_note' && m.reference_id === dn.id && m.movement_type === 'dn_dispatch',
      )
      const deductedByItemId = new Map<string, number>()
      for (const mv of dnDeductMovements) {
        const qtyRestored = Math.abs(Math.min(0, toNum(mv.qty_change)))
        if (qtyRestored > 0) {
          deductedByItemId.set(mv.item_id, (deductedByItemId.get(mv.item_id) || 0) + qtyRestored)
        }
      }

      if (deductedByItemId.size > 0) {
        const allItems = await this.listEnrichedItems(true)
        const itemMap = new Map(allItems.map((it) => [it.id, it]))
        for (const [itemId, restoreQty] of deductedByItemId.entries()) {
          const item = itemMap.get(itemId)
          if (!item || restoreQty <= 0) continue
          const nextOnHand = item.stok + restoreQty
          await this.adjustItemStockDirect(item.id, nextOnHand)
          item.stok = nextOnHand
          const resv = toNum(item.reserved_stock)
          this.pushMovement(state, {
            item_id: item.id,
            kode_barang: item.kode,
            code_jr_care: item.code_jr_care || '',
            nama_barang: item.nama,
            ukuran: item.ukuran,
            movement_type: 'reversal',
            qty_change: restoreQty,
            reserved_change: 0,
            on_hand_after: nextOnHand,
            reserved_after: resv,
            available_after: Math.max(0, nextOnHand - resv),
            reference_type: 'delivery_note',
            reference_id: dn.id,
            reference_number: dn.dn_number,
            notes: `Pembatalan Delivery Note ${dn.dn_number} — stok fisik dikembalikan`,
            actor_id: actor.id,
            actor_name: actor.name,
          })
        }
      }

      if (dn.source_type === 'po' && dn.po_id) {
        if (this.sb && deductedByItemId.size > 0) {
          await this.sb.from('stock_out').delete().eq('batch_code', dn.dn_number).eq('po_id', dn.po_id)
        }
        const poMeta = state.po_meta[dn.po_id]
        if (poMeta) {
          const poDetail = await this.baseStore.getPODetail(dn.po_id).catch(() => null)
          const nextDnShippedMap = this.computeShippedQtyByPOItem(state, dn.po_id)
          for (const dnLine of dn.items) {
            if (!dnLine.po_item_id) continue
            const lm = poMeta.item_meta[dnLine.po_item_id]
            if (!lm) continue
            const nextDispatched = nextDnShippedMap.get(dnLine.po_item_id) || 0
            lm.dispatched_qty = nextDispatched
            if (deductedByItemId.size > 0 && dnLine.item_id && deductedByItemId.has(dnLine.item_id)) {
              const prevDed = lm.stock_deducted_qty !== undefined ? toNum(lm.stock_deducted_qty) : dnLine.qty
              lm.stock_deducted_qty = Math.max(0, prevDed - dnLine.qty)
            }
          }
          if (poDetail) {
            const stockOutPOIds = await this.getStockOutPOIdSet([dn.po_id])
            const poHasStockOut = this.hasPOStockDeductionEvidence(dn.po_id, state, stockOutPOIds)
            if (deductedByItemId.size > 0) {
              poMeta.stock_deducted = false
            }
            const calc = this.computePOOperationalStatus(poDetail.items, poMeta, nextDnShippedMap, poHasStockOut)
            poMeta.po_status = calc.poStatus
            poMeta.stock_deducted = calc.effectiveStockDeducted
          }
        }
      } else if (dn.source_type === 'stock_out') {
        for (const dnLine of dn.items) {
          if (dnLine.stock_out_id && state.stock_out_meta[dnLine.stock_out_id]) {
            state.stock_out_meta[dnLine.stock_out_id].delivery_note_id = null
            if (deductedByItemId.size > 0) {
              state.stock_out_meta[dnLine.stock_out_id].stock_deducted = false
              state.stock_out_meta[dnLine.stock_out_id].stock_deducted_at = null
            }
          }
        }
      }
    }

    await this.saveState(
      state,
      isCancelling
        ? ['delivery-notes', 'pos', 'items', 'stock-out', 'sales-invoices', 'returns', 'dashboard']
        : input.is_jr_care !== undefined
          ? ['delivery-notes', 'pos', 'sales-invoices', 'returns', 'dashboard']
          : ['delivery-notes', 'dashboard'],
    )
    if (isCancelling) {
      await this.reallocateActivePOs(actor)
    }

    await this.logActivity(
      actor,
      isCancelling ? 'DN_CANCEL' : 'DN_UPDATE',
      'Delivery Note',
      id,
      dn.dn_number,
      `${isCancelling ? 'Membatalkan' : 'Memperbarui'} Delivery Note ${dn.dn_number}`,
    )

    return (await this.listDeliveryNotes()).find((x) => x.id === id) || updated
  }

  async deleteDeliveryNote(id: string, actor: ActivityActor, cascade = false): Promise<void> {
    const state = await this.loadState(true)
    const idx = state.delivery_notes.findIndex((d) => d.id === id)
    if (idx === -1) throw new AppError('Surat Jalan tidak ditemukan.', 404)
    const dn = state.delivery_notes[idx]

    const linkedDNIds = new Set([id])
    const linkedInvoices = state.sales_invoices.filter((inv) => inv.delivery_note_id === id)
    const linkedInvoiceIds = new Set(linkedInvoices.map((i) => i.id))
    const linkedReturns = state.goods_returns.filter((r) => r.delivery_note_id === id)
    const linkedPayments = state.customer_payments.filter((pay) =>
      pay.allocations.some(
        (a) =>
          (a.sales_invoice_id && linkedInvoiceIds.has(a.sales_invoice_id)) ||
          (a.delivery_note_id && linkedDNIds.has(a.delivery_note_id)),
      ),
    )

    const linkedItems: LinkedDeleteItem[] = [
      ...linkedInvoices.map((i) => ({
        type: 'sales_invoice' as const,
        type_label: 'Faktur Penjualan',
        id: i.id,
        number: i.invoice_number,
        detail: `${i.customer_name} • Rp${i.grand_total.toLocaleString('id-ID')}`,
      })),
      ...linkedReturns.map((r) => ({
        type: 'goods_return' as const,
        type_label: 'Retur Barang',
        id: r.id,
        number: r.return_number,
        detail: `${r.customer_name} • ${r.total_qty} unit`,
      })),
      ...linkedPayments.map((p) => ({
        type: 'customer_payment' as const,
        type_label: 'Pembayaran',
        id: p.id,
        number: p.payment_number,
        detail: `${p.customer_name} • Rp${p.amount.toLocaleString('id-ID')}`,
      })),
    ]

    if (linkedItems.length > 0 && !cascade) {
      throw new AppError(
        `Surat Jalan ${dn.dn_number} masih memiliki ${linkedItems.length} data terkait. Hapus semuanya sekaligus?`,
        409,
        {
          code: 'HAS_LINKED_RECORDS',
          can_cascade: true,
          linked_items: linkedItems,
        },
      )
    }

    const wasCancelled = dn.status === 'cancelled'
    const allItems = await this.listEnrichedItems(true)
    const itemMap = new Map(allItems.map((it) => [it.id, it]))

    if (linkedItems.length > 0 && cascade) {
      await this.cascadeCleanupPaymentsInState(state, linkedInvoiceIds, linkedDNIds)

      for (const inv of linkedInvoices) {
        await this.tryMirrorNativeTable('sales_invoices', 'delete', {}, 'id', inv.id)
      }
      state.sales_invoices = state.sales_invoices.filter((i) => !linkedInvoiceIds.has(i.id))

      for (const ret of linkedReturns) {
        await this.reverseReturnInState(state, ret, itemMap, actor, `Hapus cascade (${dn.dn_number}) Retur`)
      }
      const linkedReturnIds = new Set(linkedReturns.map((r) => r.id))
      state.goods_returns = state.goods_returns.filter((r) => !linkedReturnIds.has(r.id))
    }

    const deductedByItemId = await this.reverseDNInState(state, dn, itemMap, actor)
    state.delivery_notes = state.delivery_notes.filter((d) => d.id !== id)

    if (dn.source_type === 'po' && dn.po_id) {
      const poMeta = state.po_meta[dn.po_id]
      if (poMeta) {
        const poDetail = await this.baseStore.getPODetail(dn.po_id).catch(() => null)
        const nextDnShippedMap = this.computeShippedQtyByPOItem(state, dn.po_id)
        for (const dnLine of dn.items) {
          if (!dnLine.po_item_id) continue
          const lm = poMeta.item_meta[dnLine.po_item_id]
          if (!lm) continue
          lm.dispatched_qty = nextDnShippedMap.get(dnLine.po_item_id) || 0
          if (!wasCancelled && deductedByItemId.size > 0 && dnLine.item_id && deductedByItemId.has(dnLine.item_id)) {
            const prevDed = lm.stock_deducted_qty !== undefined ? toNum(lm.stock_deducted_qty) : dnLine.qty
            lm.stock_deducted_qty = Math.max(0, prevDed - dnLine.qty)
          }
        }
        if (poDetail) {
          const stockOutPOIds = await this.getStockOutPOIdSet([dn.po_id])
          const poHasStockOut = this.hasPOStockDeductionEvidence(dn.po_id, state, stockOutPOIds)
          if (!wasCancelled && deductedByItemId.size > 0) {
            poMeta.stock_deducted = false
          }
          const calc = this.computePOOperationalStatus(poDetail.items, poMeta, nextDnShippedMap, poHasStockOut)
          poMeta.po_status = calc.poStatus
          poMeta.stock_deducted = calc.effectiveStockDeducted
        }
      }
    }

    await this.saveState(state, [
      'delivery-notes',
      'pos',
      'items',
      'stock-in',
      'stock-out',
      'sales-invoices',
      'customer-payments',
      'returns',
      'dashboard',
    ])
    await this.reallocateActivePOs(actor)

    await this.logActivity(
      actor,
      'DN_DELETE',
      'Delivery Note',
      id,
      dn.dn_number,
      `Menghapus Surat Jalan ${dn.dn_number} (${dn.customer_name})${linkedItems.length > 0 ? ` beserta ${linkedItems.length} data terkait` : ''}`,
    )
  }

  private computeSalesInvoicesPaidMap(state: V4StateBlob): Map<string, number> {
    const map = new Map<string, number>()
    for (const pay of state.customer_payments) {
      if (pay.status === 'cancelled') continue
      for (const alloc of pay.allocations) {
        if (alloc.sales_invoice_id) {
          map.set(alloc.sales_invoice_id, (map.get(alloc.sales_invoice_id) || 0) + toNum(alloc.allocated_amount))
        }
      }
    }
    return map
  }

  private computeDNDirectPaidMap(state: V4StateBlob): Map<string, number> {
    const map = new Map<string, number>()
    for (const pay of state.customer_payments) {
      if (pay.status === 'cancelled') continue
      for (const alloc of pay.allocations) {
        if (alloc.delivery_note_id && !alloc.sales_invoice_id) {
          map.set(alloc.delivery_note_id, (map.get(alloc.delivery_note_id) || 0) + toNum(alloc.allocated_amount))
        }
      }
    }
    return map
  }

  async listSalesInvoices(): Promise<SalesInvoiceRecord[]> {
    const state = await this.loadState()
    const paidMap = this.computeSalesInvoicesPaidMap(state)
    const dnById = new Map(state.delivery_notes.map((d) => [d.id, d]))
    return [...state.sales_invoices]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((inv) => {
        const linkedDn = dnById.get(inv.delivery_note_id)
        const poId = inv.po_id || linkedDn?.po_id || null
        const poMeta = poId ? state.po_meta[poId] : undefined
        const resolvedIsJrCare = poMeta
          ? Boolean(poMeta.is_jr_care)
          : linkedDn
            ? Boolean(linkedDn.is_jr_care)
            : Boolean(inv.is_jr_care)
        const resolvedPatientName = poMeta ? poMeta.patient_name : linkedDn?.patient_name ?? inv.patient_name
        if (inv.status === 'cancelled') {
          return {
            ...inv,
            is_jr_care: resolvedIsJrCare,
            patient_name: resolvedPatientName,
            paid_amount: 0,
            remaining_amount: 0,
          }
        }
        const paid = Math.min(inv.grand_total, paidMap.get(inv.id) || 0)
        const remaining = Math.max(0, inv.grand_total - paid)
        const status: SalesInvoiceStatus =
          remaining <= 0 && inv.grand_total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid'
        return {
          ...inv,
          is_jr_care: resolvedIsJrCare,
          patient_name: resolvedPatientName,
          paid_amount: paid,
          remaining_amount: remaining,
          status,
        }
      })
  }

  async createSalesInvoiceFromDN(
    input: {
      delivery_note_id: string
      invoice_date?: string
      ppn_percent?: number
      pph_percent?: number
      is_jr_care?: boolean
      notes?: string
      items?: Array<{ delivery_note_item_id: string; qty: number }>
    },
    actor: ActivityActor,
  ): Promise<SalesInvoiceRecord> {
    const state = await this.loadState(true)
    const dn = state.delivery_notes.find((d) => d.id === input.delivery_note_id)
    if (!dn) throw new AppError('Delivery Note tidak ditemukan.', 404)
    if (dn.status === 'cancelled') throw new AppError('Delivery Note sudah dibatalkan.', 400)
    if (!dn.is_billable) {
      throw new AppError('Delivery Note ini merupakan pengeluaran internal/non-penjualan dan tidak dapat ditagihkan.', 400)
    }

    const billedMap = this.computeBilledQtyByDNItem(state)
    const requestedMap = new Map<string, number>()
    if (Array.isArray(input.items) && input.items.length > 0) {
      for (const req of input.items) {
        const q = Math.floor(toNum(req.qty))
        if (q > 0) requestedMap.set(req.delivery_note_item_id, q)
      }
    } else {
      for (const line of dn.items) {
        const rem = Math.max(0, line.qty - (billedMap.get(line.id) || 0))
        if (rem > 0) requestedMap.set(line.id, rem)
      }
    }

    if (requestedMap.size === 0) {
      throw new AppError(`Delivery Note ${dn.dn_number} sudah ditagihkan sepenuhnya.`, 400)
    }

    const now = new Date().toISOString()
    const invId = crypto.randomUUID()
    const invItems: SalesInvoiceItemRecord[] = []

    for (const [dnItemId, qty] of requestedMap.entries()) {
      const dnLine = dn.items.find((x) => x.id === dnItemId)
      if (!dnLine) throw new AppError('Item Delivery Note tidak ditemukan.', 400)
      const alreadyBilled = billedMap.get(dnLine.id) || 0
      const maxBillable = Math.max(0, dnLine.qty - alreadyBilled)
      if (qty > maxBillable) {
        throw new AppError(
          `Qty tagih "${dnLine.nama_barang}" (${qty}) melebihi sisa belum ditagih (${maxBillable} ${dnLine.satuan}).`,
          400,
        )
      }
      invItems.push({
        id: crypto.randomUUID(),
        sales_invoice_id: invId,
        delivery_note_item_id: dnLine.id,
        item_id: dnLine.item_id,
        kode_barang: dnLine.kode_barang,
        code_jr_care: dnLine.code_jr_care,
        nama_barang: dnLine.nama_barang,
        ukuran: dnLine.ukuran,
        satuan: dnLine.satuan,
        qty,
        unit_price: dnLine.unit_price,
        subtotal: qty * dnLine.unit_price,
        created_at: now,
      })
    }

    const prefix = normalizePrefix(state.company.invoice_prefix, 'FP/GWB/2026/')
    let seq = Math.max(1, Math.floor(toNum(state.company.invoice_next_seq, 1)))
    const existingNums = new Set(state.sales_invoices.map((x) => x.invoice_number.toUpperCase()))
    let invoiceNumber = `${prefix}${padSeq(seq, 3)}`
    while (existingNums.has(invoiceNumber.toUpperCase())) {
      seq += 1
      invoiceNumber = `${prefix}${padSeq(seq, 3)}`
    }

    const subtotal = invItems.reduce((s, it) => s + it.subtotal, 0)
    const ppnPercent = Math.max(0, Math.min(100, toNum(input.ppn_percent, dn.ppn_percent)))
    const pphPercent = Math.max(0, Math.min(100, toNum(input.pph_percent, 0)))
    const ppnAmount = roundMoney((subtotal * ppnPercent) / 100)
    const pphAmount = roundMoney((subtotal * pphPercent) / 100)
    const grandTotal = subtotal + ppnAmount + pphAmount

    const invoice: SalesInvoiceRecord = {
      id: invId,
      invoice_number: invoiceNumber,
      delivery_note_id: dn.id,
      dn_number: dn.dn_number,
      po_id: dn.po_id || null,
      po_number: dn.po_number || '',
      customer_id: dn.customer_id || null,
      customer_name: dn.customer_name,
      customer_address: dn.customer_address,
      patient_name: dn.patient_name,
      is_jr_care: input.is_jr_care !== undefined ? Boolean(input.is_jr_care) : Boolean(dn.is_jr_care),
      invoice_date: (input.invoice_date || '').trim() || new Date().toISOString().slice(0, 10),
      subtotal,
      ppn_percent: ppnPercent,
      ppn_amount: ppnAmount,
      pph_percent: pphPercent,
      pph_amount: pphAmount,
      grand_total: grandTotal,
      paid_amount: 0,
      remaining_amount: grandTotal,
      notes: (input.notes || '').trim(),
      status: 'unpaid',
      created_by: actor.id,
      created_by_name: actor.name,
      created_by_role: actor.role,
      created_at: now,
      items: invItems,
    }

    for (const pay of state.customer_payments) {
      if (pay.status === 'cancelled') continue
      for (const alloc of pay.allocations) {
        if (alloc.delivery_note_id === dn.id && !alloc.sales_invoice_id) {
          alloc.sales_invoice_id = invId
          alloc.document_number = invoiceNumber
        }
      }
    }

    state.company.invoice_next_seq = seq + 1
    state.sales_invoices.unshift(invoice)
    await this.saveState(state, ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard'])

    await this.logActivity(
      actor,
      'INVOICE_CREATE',
      'Faktur Penjualan',
      invoice.id,
      invoice.invoice_number,
      `Menerbitkan Faktur Penjualan ${invoice.invoice_number} dari ${dn.dn_number} untuk ${dn.customer_name} (Total Rp${grandTotal.toLocaleString('id-ID')})`,
    )

    return (await this.listSalesInvoices()).find((x) => x.id === invoice.id) || invoice
  }

  async cancelSalesInvoice(id: string, actor: ActivityActor): Promise<SalesInvoiceRecord> {
    const state = await this.loadState(true)
    const idx = state.sales_invoices.findIndex((x) => x.id === id)
    if (idx === -1) throw new AppError('Faktur Penjualan tidak ditemukan.', 404)
    const inv = state.sales_invoices[idx]
    if (inv.status === 'cancelled') throw new AppError('Faktur sudah dibatalkan.', 400)

    const paidMap = this.computeSalesInvoicesPaidMap(state)
    if ((paidMap.get(id) || 0) > 0) {
      throw new AppError('Faktur sudah memiliki alokasi pembayaran aktif. Batalkan pembayaran terkait terlebih dahulu.', 409)
    }

    state.sales_invoices[idx] = { ...inv, status: 'cancelled', remaining_amount: 0 }
    await this.saveState(state, ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard'])

    await this.logActivity(
      actor,
      'INVOICE_CANCEL',
      'Faktur Penjualan',
      id,
      inv.invoice_number,
      `Membatalkan Faktur Penjualan ${inv.invoice_number}`,
    )
    return state.sales_invoices[idx]
  }

  async deleteSalesInvoice(id: string, actor: ActivityActor, cascade = false): Promise<void> {
    const state = await this.loadState(true)
    const idx = state.sales_invoices.findIndex((x) => x.id === id)
    if (idx === -1) throw new AppError('Faktur Penjualan tidak ditemukan.', 404)
    const inv = state.sales_invoices[idx]

    const linkedInvoiceIds = new Set([id])
    const linkedPayments = state.customer_payments.filter((pay) =>
      pay.allocations.some((a) => a.sales_invoice_id === id),
    )

    const linkedItems: LinkedDeleteItem[] = linkedPayments.map((p) => ({
      type: 'customer_payment' as const,
      type_label: 'Pembayaran',
      id: p.id,
      number: p.payment_number,
      detail: `${p.customer_name} • Rp${p.amount.toLocaleString('id-ID')}`,
    }))

    if (linkedItems.length > 0 && !cascade) {
      throw new AppError(
        `Faktur ${inv.invoice_number} masih memiliki ${linkedItems.length} data pembayaran terkait. Hapus semuanya sekaligus?`,
        409,
        {
          code: 'HAS_LINKED_RECORDS',
          can_cascade: true,
          linked_items: linkedItems,
        },
      )
    }

    if (linkedItems.length > 0 && cascade) {
      await this.cascadeCleanupPaymentsInState(state, linkedInvoiceIds, new Set())
    }

    state.sales_invoices = state.sales_invoices.filter((x) => x.id !== id)
    await this.saveState(state, ['sales-invoices', 'delivery-notes', 'customer-payments', 'pos', 'dashboard'])
    await this.tryMirrorNativeTable('sales_invoices', 'delete', {}, 'id', id)

    await this.logActivity(
      actor,
      'INVOICE_DELETE',
      'Faktur Penjualan',
      id,
      inv.invoice_number,
      `Menghapus Faktur Penjualan ${inv.invoice_number} (${inv.customer_name})${linkedItems.length > 0 ? ` beserta ${linkedItems.length} pembayaran terkait` : ''}`,
    )
  }

  private buildCustomerLedgers(state: V4StateBlob): CustomerLedgerSummary[] {
    const invPaidMap = this.computeSalesInvoicesPaidMap(state)
    const dnPaidMap = this.computeDNDirectPaidMap(state)

    const invoicedDNIds = new Set(
      state.sales_invoices.filter((i) => i.status !== 'cancelled').map((i) => i.delivery_note_id),
    )

    const groups = new Map<
      string,
      {
        customer_id: string | null
        customer_name: string
        documents: CustomerReceivableDocument[]
        credit_balance: number
        total_payment_posted: number
      }
    >()

    const getGroup = (customerId: string | null | undefined, customerName: string) => {
      const key = customerId ? `id:${customerId}` : `name:${normKey(customerName)}`
      let g = groups.get(key)
      if (!g) {
        g = {
          customer_id: customerId || null,
          customer_name: customerName,
          documents: [],
          credit_balance: 0,
          total_payment_posted: 0,
        }
        groups.set(key, g)
      }
      return g
    }

    for (const inv of state.sales_invoices) {
      if (inv.status === 'cancelled') continue
      const g = getGroup(inv.customer_id, inv.customer_name)
      const paid = Math.min(inv.grand_total, invPaidMap.get(inv.id) || 0)
      const rem = Math.max(0, inv.grand_total - paid)
      g.documents.push({
        id: inv.id,
        doc_type: 'sales_invoice',
        document_number: inv.invoice_number,
        dn_number: inv.dn_number,
        po_number: inv.po_number,
        date: inv.invoice_date,
        patient_name: inv.patient_name,
        grand_total: inv.grand_total,
        paid_amount: paid,
        remaining_amount: rem,
        status: rem <= 0 && inv.grand_total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      })
    }

    for (const dn of state.delivery_notes) {
      if (dn.status === 'cancelled' || !dn.is_billable || invoicedDNIds.has(dn.id)) continue
      const g = getGroup(dn.customer_id, dn.customer_name)
      const paid = Math.min(dn.grand_total, dnPaidMap.get(dn.id) || 0)
      const rem = Math.max(0, dn.grand_total - paid)
      g.documents.push({
        id: dn.id,
        doc_type: 'delivery_note',
        document_number: dn.dn_number,
        dn_number: dn.dn_number,
        po_number: dn.po_number,
        date: dn.delivery_date,
        patient_name: dn.patient_name,
        grand_total: dn.grand_total,
        paid_amount: paid,
        remaining_amount: rem,
        status: rem <= 0 && dn.grand_total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      })
    }

    for (const pay of state.customer_payments) {
      if (pay.status === 'cancelled') continue
      const g = getGroup(pay.customer_id, pay.customer_name)
      g.credit_balance += toNum(pay.credit_balance)
      g.total_payment_posted += toNum(pay.amount)
    }

    const ledgers: CustomerLedgerSummary[] = []
    for (const g of groups.values()) {
      g.documents.sort((a, b) => a.date.localeCompare(b.date))
      const totalBilled = g.documents.reduce((s, d) => s + d.grand_total, 0)
      const totalAllocated = g.documents.reduce((s, d) => s + d.paid_amount, 0)
      const totalPaid = Math.max(totalAllocated, g.total_payment_posted)
      const remaining = Math.max(0, totalBilled - totalAllocated)
      const unpaidCount = g.documents.filter((d) => d.remaining_amount > 0).length
      let status: CustomerLedgerSummary['status'] = 'Lunas'
      if (remaining > 0 && totalAllocated > 0) status = 'Sebagian'
      else if (remaining > 0) status = 'Belum Lunas'
      else if (g.credit_balance > 0) status = 'Saldo Lebih'

      ledgers.push({
        customer_id: g.customer_id,
        customer_name: g.customer_name,
        total_billed: totalBilled,
        total_paid: totalPaid,
        remaining_receivable: remaining,
        credit_balance: g.credit_balance,
        document_count: g.documents.length,
        unpaid_count: unpaidCount,
        status,
        documents: g.documents,
      })
    }

    return ledgers.sort((a, b) => b.remaining_receivable - a.remaining_receivable || a.customer_name.localeCompare(b.customer_name))
  }

  async listCustomerPaymentsAndLedgers(): Promise<{
    payments: CustomerPaymentRecord[]
    ledgers: CustomerLedgerSummary[]
  }> {
    const state = await this.loadState()
    const payments = [...state.customer_payments].sort((a, b) => b.created_at.localeCompare(a.created_at))
    const ledgers = this.buildCustomerLedgers(state)
    return { payments, ledgers }
  }

  async recordCustomerPayment(
    input: {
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
    },
    actor: ActivityActor,
  ): Promise<CustomerPaymentRecord> {
    const state = await this.loadState(true)
    const amount = roundMoney(toNum(input.amount))
    if (amount <= 0) throw new AppError('Nominal pembayaran harus lebih dari 0.', 400)

    const cust = input.customer_id ? state.customers.find((c) => c.id === input.customer_id) || null : null
    const customerName = (cust?.name || input.customer_name || '').trim()
    if (!customerName) throw new AppError('Customer wajib dipilih.', 400)

    const paymentDate = (input.payment_date || '').trim() || new Date().toISOString().slice(0, 10)
    const ledgers = this.buildCustomerLedgers(state)
    const custLedger = ledgers.find((l) =>
      cust?.id ? l.customer_id === cust.id : normKey(l.customer_name) === normKey(customerName),
    )

    const unpaidDocs = (custLedger?.documents || []).filter((d) => d.remaining_amount > 0)
    const paymentId = crypto.randomUUID()
    const now = new Date().toISOString()
    const allocations: CustomerPaymentAllocationRecord[] = []
    let remainingBudget = amount

    if (Array.isArray(input.allocations) && input.allocations.length > 0) {
      for (const req of input.allocations) {
        const allocAmt = roundMoney(toNum(req.amount))
        if (allocAmt <= 0) continue
        const doc = unpaidDocs.find((d) => d.id === req.doc_id && d.doc_type === req.doc_type)
        if (!doc) {
          throw new AppError('Salah satu dokumen alokasi tidak valid atau sudah lunas.', 400)
        }
        if (allocAmt > doc.remaining_amount) {
          throw new AppError(
            `Alokasi ke ${doc.document_number} (Rp${allocAmt.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp${doc.remaining_amount.toLocaleString('id-ID')}).`,
            400,
          )
        }
        if (allocAmt > remainingBudget) {
          throw new AppError('Total alokasi melebihi nominal pembayaran yang diinput.', 400)
        }
        remainingBudget -= allocAmt
        allocations.push({
          id: crypto.randomUUID(),
          payment_id: paymentId,
          sales_invoice_id: doc.doc_type === 'sales_invoice' ? doc.id : null,
          delivery_note_id: doc.doc_type === 'delivery_note' ? doc.id : null,
          document_number: doc.document_number,
          allocated_amount: allocAmt,
          created_at: now,
        })
      }
    } else {
      for (const doc of unpaidDocs) {
        if (remainingBudget <= 0) break
        const take = Math.min(remainingBudget, doc.remaining_amount)
        if (take <= 0) continue
        remainingBudget -= take
        allocations.push({
          id: crypto.randomUUID(),
          payment_id: paymentId,
          sales_invoice_id: doc.doc_type === 'sales_invoice' ? doc.id : null,
          delivery_note_id: doc.doc_type === 'delivery_note' ? doc.id : null,
          document_number: doc.document_number,
          allocated_amount: take,
          created_at: now,
        })
      }
    }

    const allocatedAmount = allocations.reduce((s, a) => s + a.allocated_amount, 0)
    const creditBalance = Math.max(0, amount - allocatedAmount)

    const seq = Math.max(1, Math.floor(toNum(state.company.payment_next_seq, 1)))
    const paymentNumber = `PAY-${padSeq(seq, 5)}`
    state.company.payment_next_seq = seq + 1

    const payment: CustomerPaymentRecord = {
      id: paymentId,
      payment_number: paymentNumber,
      customer_id: cust?.id || null,
      customer_name: customerName,
      payment_date: paymentDate,
      amount,
      allocated_amount: allocatedAmount,
      credit_balance: creditBalance,
      payment_method: (input.payment_method || 'Transfer Bank').trim(),
      proof_url: (input.proof_url || '').trim(),
      proof_name: (input.proof_name || '').trim(),
      notes: (input.notes || '').trim(),
      status: 'posted',
      created_by: actor.id,
      created_by_name: actor.name,
      created_by_role: actor.role,
      created_at: now,
      allocations,
    }

    state.customer_payments.unshift(payment)
    await this.saveState(state, ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard'])

    await this.logActivity(
      actor,
      'CUSTOMER_PAYMENT',
      'Pembayaran Customer',
      payment.id,
      payment.payment_number,
      `Mencatat pembayaran ${payment.payment_number} dari ${customerName} sebesar Rp${amount.toLocaleString('id-ID')}${creditBalance > 0 ? ` (Saldo Lebih Rp${creditBalance.toLocaleString('id-ID')})` : ''}`,
    )

    return payment
  }

  async cancelCustomerPayment(id: string, actor: ActivityActor): Promise<CustomerPaymentRecord> {
    const state = await this.loadState(true)
    const idx = state.customer_payments.findIndex((p) => p.id === id)
    if (idx === -1) throw new AppError('Data pembayaran tidak ditemukan.', 404)
    const pay = state.customer_payments[idx]
    if (pay.status === 'cancelled') throw new AppError('Pembayaran sudah dibatalkan.', 400)

    state.customer_payments[idx] = { ...pay, status: 'cancelled' }
    await this.saveState(state, ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard'])

    await this.logActivity(
      actor,
      'CUSTOMER_PAYMENT_CANCEL',
      'Pembayaran Customer',
      id,
      pay.payment_number,
      `Membatalkan pembayaran ${pay.payment_number} (${pay.customer_name}, Rp${pay.amount.toLocaleString('id-ID')})`,
    )
    return state.customer_payments[idx]
  }

  async deleteCustomerPayment(id: string, actor: ActivityActor): Promise<void> {
    const state = await this.loadState(true)
    const idx = state.customer_payments.findIndex((p) => p.id === id)
    if (idx === -1) throw new AppError('Data pembayaran tidak ditemukan.', 404)
    const pay = state.customer_payments[idx]

    state.customer_payments.splice(idx, 1)
    await this.saveState(state, ['customer-payments', 'sales-invoices', 'delivery-notes', 'pos', 'dashboard'])
    await this.tryMirrorNativeTable('customer_payments', 'delete', {}, 'id', id)

    await this.logActivity(
      actor,
      'CUSTOMER_PAYMENT_DELETE',
      'Pembayaran Customer',
      id,
      pay.payment_number,
      `Menghapus pembayaran ${pay.payment_number} (${pay.customer_name}, Rp${pay.amount.toLocaleString('id-ID')})`,
    )
  }

  async listStockMovements(itemId?: string, limit = 150): Promise<StockMovementRecord[]> {
    const state = await this.loadState()
    const filtered = itemId ? state.stock_movements.filter((m) => m.item_id === itemId) : state.stock_movements
    return filtered.slice(0, Math.max(1, Math.min(500, limit)))
  }

  async computeUrgentItems(customerFilter?: string): Promise<UrgentItemRecord[]> {
    const [state, allItems, allPOs] = await Promise.all([
      this.loadState(),
      this.listEnrichedItems(true),
      this.baseStore.listPOs(),
    ])
    const itemMap = new Map(allItems.map((it) => [it.id, it]))
    const urgent: UrgentItemRecord[] = []

    const activePOs = allPOs.filter((po) => {
      const m = state.po_meta[po.id]
      if (!m || m.po_status === 'cancelled' || m.po_status === 'shipped') return false
      if (customerFilter) {
        if (m.customer_id !== customerFilter && normKey(po.customer_name) !== normKey(customerFilter)) {
          return false
        }
      }
      return true
    })

    const activePOIds = activePOs.map((p) => p.id)
    const dnShippedMap = this.computeShippedQtyByPOItem(state)
    const stockOutPOIds = await this.getStockOutPOIdSet(activePOIds)
    const linesByPo = new Map<string, POItemRecord[]>()
    if (this.sb && activePOIds.length > 0) {
      const { data } = await this.sb.from('po_items').select('*').in('po_id', activePOIds)
      for (const row of (data || []) as POItemRecord[]) {
        const arr = linesByPo.get(row.po_id) || []
        arr.push({ ...row, qty: toNum(row.qty), unit_price: toNum(row.unit_price), subtotal: toNum(row.subtotal) })
        linesByPo.set(row.po_id, arr)
      }
    } else {
      for (const po of activePOs) {
        const d = await this.baseStore.getPODetail(po.id)
        linesByPo.set(po.id, d.items)
      }
    }

    for (const po of activePOs) {
      const meta = state.po_meta[po.id]
      if (!meta) continue
      const lines = linesByPo.get(po.id) || []
      const poHasStockOut = this.hasPOStockDeductionEvidence(po.id, state, stockOutPOIds)
      for (const line of lines) {
        const lm = meta.item_meta[line.id]
        const dispatched = Math.min(line.qty, dnShippedMap.get(line.id) || 0)
        const deducted = this.getEffectiveLineStockDeductedQty(line, meta, dispatched, poHasStockOut)
        const remaining = Math.max(0, line.qty - Math.max(dispatched, deducted))
        const reserved = Math.min(remaining, toNum(lm?.reserved_qty))
        const shortage = Math.max(0, remaining - reserved)
        if (shortage <= 0) continue
        const it = itemMap.get(line.item_id)
        urgent.push({
          po_id: po.id,
          po_number: po.po_number,
          po_item_id: line.id,
          item_id: line.item_id,
          kode_barang: line.kode_barang,
          code_jr_care: lm?.code_jr_care || it?.code_jr_care || '',
          nama_barang: line.nama_barang,
          ukuran: line.ukuran,
          satuan: line.satuan,
          customer_id: meta.customer_id,
          customer_name: po.customer_name,
          delivery_date: meta.delivery_date,
          qty_ordered: line.qty,
          qty_dispatched: dispatched,
          qty_reserved: reserved,
          on_hand_stock: it?.stok ?? 0,
          available_stock: it?.available_stock ?? 0,
          shortage_qty: shortage,
        })
      }
    }

    return urgent.sort((a, b) => b.shortage_qty - a.shortage_qty || a.po_number.localeCompare(b.po_number))
  }

  async getEnrichedDashboard(filters?: {
    dateFrom?: string
    dateTo?: string
    customerId?: string
  }): Promise<DashboardSummary> {
    const dateFrom = (filters?.dateFrom || '').trim()
    const dateTo = (filters?.dateTo || '').trim()
    const customerId = (filters?.customerId || '').trim()

    const inRange = (d?: string | null) => {
      const clean = (d || '').slice(0, 10)
      if (!clean) return true
      if (dateFrom && clean < dateFrom) return false
      if (dateTo && clean > dateTo) return false
      return true
    }

    const [baseDash, items, pos, state, urgentItems] = await Promise.all([
      this.baseStore.getDashboard(),
      this.listEnrichedItems(false),
      this.listEnrichedPOs(),
      this.loadState(),
      this.computeUrgentItems(customerId || undefined),
    ])

    const filteredPOs = pos.filter((p) => {
      if (!inRange(p.order_date)) return false
      if (customerId && p.customer_id !== customerId && normKey(p.customer_name) !== normKey(customerId)) {
        return false
      }
      return true
    })

    const activePOs = filteredPOs.filter((p) => p.po_status !== 'cancelled')
    const totalOnHand = items.reduce((s, it) => s + Math.max(0, it.stok), 0)
    const totalReserved = items.reduce((s, it) => s + Math.max(0, it.reserved_stock || 0), 0)
    const totalAvailable = items.reduce((s, it) => s + Math.max(0, it.available_stock ?? it.stok), 0)
    const outOfStockCount = items.filter((it) => (it.available_stock ?? it.stok) <= 0).length
    const lowStockItems = items.filter((it) => (it.available_stock ?? it.stok) <= baseDash.low_stock_threshold)

    const ledgers = this.buildCustomerLedgers(state).filter((l) =>
      !customerId ? true : l.customer_id === customerId || normKey(l.customer_name) === normKey(customerId),
    )

    const filteredDNs = state.delivery_notes.filter((dn) => {
      if (dn.status === 'cancelled' || !dn.is_billable) return false
      if (!inRange(dn.delivery_date)) return false
      if (customerId && dn.customer_id !== customerId && normKey(dn.customer_name) !== normKey(customerId)) {
        return false
      }
      return true
    })

    const filteredPayments = state.customer_payments.filter((p) => {
      if (p.status === 'cancelled') return false
      if (!inRange(p.payment_date)) return false
      if (customerId && p.customer_id !== customerId && normKey(p.customer_name) !== normKey(customerId)) {
        return false
      }
      return true
    })

    const totalSalesAmount =
      filteredDNs.reduce((s, d) => s + d.grand_total, 0) ||
      activePOs.reduce((s, p) => s + (p.grand_total ?? p.total_amount), 0)
    const totalBilledAmount = ledgers.reduce((s, l) => s + l.total_billed, 0)
    const totalCustomerPaid = filteredPayments.reduce((s, p) => s + p.amount, 0)
    const totalCustomerReceivable = ledgers.reduce((s, l) => s + l.remaining_receivable, 0)

    return {
      ...baseDash,
      total_item_types: items.length,
      total_stock: totalOnHand,
      total_reserved_stock: totalReserved,
      total_available_stock: totalAvailable,
      out_of_stock_count: outOfStockCount,
      low_stock_count: lowStockItems.length,
      low_stock_items: lowStockItems.slice(0, 8),
      total_po_count: activePOs.length,
      po_pending_count: activePOs.filter((p) => p.po_status === 'pending').length,
      po_partial_count: activePOs.filter((p) => p.po_status === 'partial').length,
      po_waiting_procurement_count: activePOs.filter((p) => p.po_status === 'waiting_procurement').length,
      po_ready_count: activePOs.filter((p) => p.po_status === 'ready').length,
      po_shipped_count: activePOs.filter((p) => p.po_status === 'shipped').length,
      total_sales_amount: totalSalesAmount,
      total_billed_amount: totalBilledAmount,
      total_customer_paid: totalCustomerPaid,
      total_customer_receivable: totalCustomerReceivable,
      urgent_items: urgentItems,
      recent_pos: filteredPOs.slice(0, 8),
      recent_customer_payments: filteredPayments.slice(0, 8),
    }
  }

  async listGoodsReturns(): Promise<GoodsReturnRecord[]> {
    const state = await this.loadState()
    const dnById = new Map(state.delivery_notes.map((d) => [d.id, d]))
    return [...state.goods_returns]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((ret) => {
        const linkedDn = dnById.get(ret.delivery_note_id)
        const poMeta = linkedDn?.po_id ? state.po_meta[linkedDn.po_id] : undefined
        const resolvedIsJrCare = poMeta
          ? Boolean(poMeta.is_jr_care)
          : linkedDn
            ? Boolean(linkedDn.is_jr_care)
            : Boolean(ret.is_jr_care)
        const resolvedPatientName = poMeta ? poMeta.patient_name : linkedDn?.patient_name ?? ret.patient_name
        return {
          ...ret,
          is_jr_care: resolvedIsJrCare,
          patient_name: resolvedPatientName,
        }
      })
  }

  async createGoodsReturn(
    input: {
      delivery_note_id: string
      invoice_id?: string | null
      invoice_number?: string
      return_date?: string
      terms?: string
      notes?: string
      items: Array<{ delivery_note_item_id: string; qty: number; reason?: string }>
    },
    actor: ActivityActor,
  ): Promise<GoodsReturnRecord> {
    const state = await this.loadState(true)
    const dn = state.delivery_notes.find((d) => d.id === input.delivery_note_id)
    if (!dn) throw new AppError('Delivery Note / Surat Jalan tidak ditemukan.', 404)
    if (dn.status === 'cancelled') {
      throw new AppError('Delivery Note yang dibatalkan tidak dapat diretur.', 400)
    }

    const rawLines = (input.items || []).filter((x) => Math.floor(toNum(x.qty)) > 0)
    if (rawLines.length === 0) {
      throw new AppError('Minimal 1 barang memiliki jumlah retur lebih dari 0.', 400)
    }

    const returnedMap = this.computeReturnedQtyByDNItem(state)
    const allItems = await this.listEnrichedItems(true)
    const itemMap = new Map(allItems.map((it) => [it.id, it]))

    const linkedInvoice = input.invoice_id
      ? state.sales_invoices.find((inv) => inv.id === input.invoice_id && inv.status !== 'cancelled') || null
      : state.sales_invoices.find((inv) => inv.delivery_note_id === dn.id && inv.status !== 'cancelled') || null

    const invoiceNumber = (input.invoice_number || linkedInvoice?.invoice_number || dn.dn_number).trim()
    const cust = dn.customer_id
      ? state.customers.find((c) => c.id === dn.customer_id) || null
      : state.customers.find((c) => normKey(c.name) === normKey(dn.customer_name)) || null

    const prefix = normalizePrefix(state.company.return_prefix || 'RTR/GWB/2026/', 'RTR/GWB/2026/')
    let maxExistingSeq = 0
    for (const r of state.goods_returns) {
      if (r.return_number.startsWith(prefix)) {
        const tail = Number(r.return_number.slice(prefix.length))
        if (Number.isFinite(tail) && tail > maxExistingSeq) maxExistingSeq = tail
      }
    }
    let seq = Math.max(state.company.return_next_seq || 1, maxExistingSeq + 1)
    let returnNumber = `${prefix}${padSeq(seq, 3)}`
    const takenNos = new Set(state.goods_returns.map((r) => normKey(r.return_number)))
    while (takenNos.has(normKey(returnNumber))) {
      seq += 1
      returnNumber = `${prefix}${padSeq(seq, 3)}`
    }

    const now = new Date().toISOString()
    const returnDate = (input.return_date || now.slice(0, 10)).trim()
    const returnId = crypto.randomUUID()
    const terms =
      (input.terms || '').trim() ||
      'Barang yang di kembalikan masih dalam keadaan baik dan segel utuh'

    const toApply: Array<{
      dnItem: DeliveryNoteItemRecord
      item: Item | undefined
      qty: number
      reason: string
    }> = []

    for (const reqLine of rawLines) {
      const dnItem = dn.items.find((x) => x.id === reqLine.delivery_note_item_id)
      if (!dnItem) throw new AppError('Baris barang pada Surat Jalan tidak ditemukan.', 404)
      const qty = Math.floor(toNum(reqLine.qty))
      const alreadyReturned = returnedMap.get(dnItem.id) || 0
      const maxReturn = Math.max(0, dnItem.qty - alreadyReturned)
      if (qty > maxReturn) {
        throw new AppError(
          `Jumlah retur "${dnItem.nama_barang}" (${qty}) melebihi sisa yang dapat diretur (${maxReturn} ${dnItem.satuan}).`,
          400,
        )
      }
      const item = dnItem.item_id ? itemMap.get(dnItem.item_id) : undefined
      toApply.push({
        dnItem,
        item,
        qty,
        reason: (reqLine.reason || '').trim() || '-',
      })
    }

    const retItems: GoodsReturnItemRecord[] = []
    for (const entry of toApply) {
      const { dnItem, item, qty, reason } = entry
      if (item) {
        const nextOnHand = item.stok + qty
        await this.adjustItemStockDirect(item.id, nextOnHand)
        item.stok = nextOnHand
        const resv = toNum(item.reserved_stock)

        this.pushMovement(state, {
          item_id: item.id,
          kode_barang: item.kode,
          code_jr_care: item.code_jr_care || dnItem.code_jr_care || '',
          nama_barang: item.nama,
          ukuran: item.ukuran,
          movement_type: 'return_in',
          qty_change: qty,
          reserved_change: 0,
          on_hand_after: nextOnHand,
          reserved_after: resv,
          available_after: Math.max(0, nextOnHand - resv),
          reference_type: 'return',
          reference_id: returnId,
          reference_number: returnNumber,
          notes: `Retur Barang ${returnNumber} dari ${dn.customer_name} (${invoiceNumber}) — Alasan: ${reason}`,
          actor_id: actor.id,
          actor_name: actor.name,
        })

        if (this.sb) {
          await this.sb.from('stock_in').insert({
            batch_code: returnNumber,
            tanggal: returnDate,
            item_id: item.id,
            kode_barang: item.kode,
            nama_barang: item.nama,
            ukuran: item.ukuran,
            satuan: item.satuan,
            jumlah: qty,
            source: 'manual',
            foto: '',
            catatan: `Retur Barang (Balikan) ${returnNumber} • Ref ${invoiceNumber} • ${dn.customer_name}${reason !== '-' ? ' — Alasan: ' + reason : ''}`,
            created_by: actor.id,
            created_by_name: actor.name,
            created_by_role: actor.role,
          })
        }
      }

      retItems.push({
        id: crypto.randomUUID(),
        return_id: returnId,
        delivery_note_item_id: dnItem.id,
        item_id: dnItem.item_id,
        kode_barang: dnItem.kode_barang,
        code_jr_care: dnItem.code_jr_care || '',
        nama_barang: dnItem.nama_barang,
        ukuran: dnItem.ukuran,
        satuan: dnItem.satuan,
        qty,
        reason,
        unit_price: dnItem.unit_price,
        subtotal: qty * dnItem.unit_price,
        created_at: now,
      })
    }

    const totalQty = retItems.reduce((s, x) => s + x.qty, 0)
    const record: GoodsReturnRecord = {
      id: returnId,
      return_number: returnNumber,
      delivery_note_id: dn.id,
      dn_number: dn.dn_number,
      invoice_id: linkedInvoice?.id || null,
      invoice_number: invoiceNumber,
      po_number: dn.po_number || '',
      customer_id: dn.customer_id || cust?.id || null,
      customer_name: dn.customer_name,
      customer_address: dn.customer_address || cust?.address || '',
      customer_phone: cust?.phone || '',
      patient_name: dn.patient_name || '',
      is_jr_care: Boolean(dn.is_jr_care),
      return_date: returnDate,
      terms,
      notes: (input.notes || '').trim(),
      total_qty: totalQty,
      status: 'posted',
      created_by: actor.id,
      created_by_name: actor.name,
      created_by_role: actor.role,
      created_at: now,
      items: retItems,
    }

    state.goods_returns.unshift(record)
    state.company.return_next_seq = seq + 1
    await this.saveState(state, ['returns', 'delivery-notes', 'items', 'stock-in', 'pos', 'dashboard'])
    await this.reallocateActivePOs(actor).catch(() => {})

    await this.logActivity(
      actor,
      'RETURN_CREATE',
      'Retur Barang',
      record.id,
      record.return_number,
      `Mencatat Retur Barang ${record.return_number} dari ${record.customer_name} (${invoiceNumber}): ${retItems.length} barang (+${totalQty} unit dikembalikan ke stok)`,
    )

    return record
  }

  async cancelGoodsReturn(id: string, actor: ActivityActor): Promise<GoodsReturnRecord> {
    const state = await this.loadState(true)
    const ret = state.goods_returns.find((r) => r.id === id)
    if (!ret) throw new AppError('Data Retur Barang tidak ditemukan.', 404)
    if (ret.status === 'cancelled') throw new AppError('Retur ini sudah dibatalkan.', 400)

    const allItems = await this.listEnrichedItems(true)
    const itemMap = new Map(allItems.map((it) => [it.id, it]))

    await this.reverseReturnInState(state, ret, itemMap, actor, 'Pembatalan Retur Barang')

    ret.status = 'cancelled'
    await this.saveState(state, ['returns', 'delivery-notes', 'items', 'stock-in', 'pos', 'dashboard'])
    await this.reallocateActivePOs(actor).catch(() => {})
    await this.logActivity(
      actor,
      'RETURN_CANCEL',
      'Retur Barang',
      ret.id,
      ret.return_number,
      `Membatalkan Retur Barang ${ret.return_number} & memotong kembali stok retur`,
    )
    return ret
  }

  async deleteGoodsReturn(id: string, actor: ActivityActor): Promise<void> {
    const state = await this.loadState(true)
    const idx = state.goods_returns.findIndex((r) => r.id === id)
    if (idx === -1) throw new AppError('Data Retur Barang tidak ditemukan.', 404)
    const ret = state.goods_returns[idx]
    const wasCancelled = ret.status === 'cancelled'

    if (!wasCancelled) {
      const allItems = await this.listEnrichedItems(true)
      const itemMap = new Map(allItems.map((it) => [it.id, it]))
      await this.reverseReturnInState(state, ret, itemMap, actor, 'Hapus Retur Barang')
    }

    state.goods_returns.splice(idx, 1)
    await this.saveState(state, ['returns', 'delivery-notes', 'items', 'stock-in', 'pos', 'dashboard'])
    await this.reallocateActivePOs(actor).catch(() => {})

    await this.logActivity(
      actor,
      'RETURN_DELETE',
      'Retur Barang',
      ret.id,
      ret.return_number,
      `Menghapus Retur Barang ${ret.return_number} (${ret.customer_name})${wasCancelled ? '' : ' & memotong kembali stok retur'}`,
    )
  }
}
