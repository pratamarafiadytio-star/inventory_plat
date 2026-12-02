<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Calendar,
  Check,
  CheckSquare,
  ClipboardCheck,
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Layers,
  Package,
  RefreshCw,
  ShoppingBag,
  Square,
} from 'lucide-vue-next'
import type {
  ActivityLogRecord,
  AppSettings,
  Item,
  PurchaseOrderSummary,
  RecipeRecord,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
} from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatQtySummary, formatRupiah, todayISO } from '@/lib/format'
import {
  downloadActivityLogReportPdf,
  downloadAllDataReportPdf,
  downloadPOReportPdf,
  downloadRecipesReportPdf,
  downloadStockInReportPdf,
  downloadStockMovementReportPdf,
  downloadStockOpnameReportPdf,
  downloadStockOutReportPdf,
  type ReportSectionKey,
} from '@/lib/pdf'
import {
  exportActivitiesCsv,
  exportPOsCsv,
  exportRecipesCsv,
  exportStockInCsv,
  exportStockMovementCsv,
  exportStockOpnamesCsv,
  exportStockOutCsv,
} from '@/lib/export'
import { useToast } from '@/composables/useToast'

const toast = useToast()

const loading = ref(true)
const settings = ref<AppSettings | null>(null)
const items = ref<Item[]>([])
const stockIn = ref<StockInRecord[]>([])
const stockOut = ref<StockOutRecord[]>([])
const pos = ref<PurchaseOrderSummary[]>([])
const opnames = ref<StockOpnameRecord[]>([])
const recipes = ref<RecipeRecord[]>([])
const activities = ref<ActivityLogRecord[]>([])

const nowInit = new Date()
const activePreset = ref<'today' | '7d' | '30d' | 'month' | 'all' | 'custom'>('month')
const filter = reactive({
  dateFrom: `${nowInit.getFullYear()}-${String(nowInit.getMonth() + 1).padStart(2, '0')}-01`,
  dateTo: todayISO(),
  selectedNames: [] as string[],
})

const ALL_SECTION_KEYS: ReportSectionKey[] = [
  'stock',
  'stock_in',
  'stock_out',
  'pos',
  'opnames',
  'recipes',
  'activities',
]

const selectedSections = reactive<Record<ReportSectionKey, boolean>>({
  stock: true,
  stock_in: true,
  stock_out: true,
  pos: true,
  opnames: true,
  recipes: true,
  activities: true,
})

const checkedSectionKeys = computed<ReportSectionKey[]>(() =>
  ALL_SECTION_KEYS.filter((k) => selectedSections[k]),
)
const allSectionsSelected = computed(() => checkedSectionKeys.value.length === ALL_SECTION_KEYS.length)

function toggleSection(key: ReportSectionKey) {
  selectedSections[key] = !selectedSections[key]
}

function selectAllSections() {
  for (const k of ALL_SECTION_KEYS) selectedSections[k] = true
}

function clearAllSections() {
  for (const k of ALL_SECTION_KEYS) selectedSections[k] = false
}

const uniqueItemNames = computed(() => {
  const map = new Map<string, string>()
  for (const it of items.value) {
    const k = it.nama.trim().toLowerCase()
    if (k && !map.has(k)) map.set(k, it.nama.trim())
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b))
})

function inRange(dateStr: string): boolean {
  const d = (dateStr || '').slice(0, 10)
  if (!d) return false
  if (filter.dateFrom && d < filter.dateFrom) return false
  if (filter.dateTo && d > filter.dateTo) return false
  return true
}

const allowedNamesSet = computed(() => new Set(filter.selectedNames.map((n) => n.toLowerCase())))

function matchItemName(nama: string): boolean {
  if (filter.selectedNames.length === 0) return true
  return allowedNamesSet.value.has((nama || '').trim().toLowerCase())
}

const periodLabel = computed(() => {
  if (filter.dateFrom && filter.dateTo) return `${formatDateID(filter.dateFrom)} s/d ${formatDateID(filter.dateTo)}`
  if (filter.dateFrom) return `Mulai ${formatDateID(filter.dateFrom)}`
  if (filter.dateTo) return `Sampai ${formatDateID(filter.dateTo)}`
  return 'Semua Tanggal'
})

// Filtered datasets
const filteredItems = computed(() => items.value.filter((it) => matchItemName(it.nama)))
const filteredStockIn = computed(() =>
  stockIn.value.filter((r) => inRange(r.tanggal) && matchItemName(r.nama_barang)),
)
const filteredStockOut = computed(() =>
  stockOut.value.filter((r) => inRange(r.tanggal) && matchItemName(r.nama_barang)),
)
const filteredPOs = computed(() => pos.value.filter((p) => inRange(p.order_date)))
const filteredOpnames = computed(() =>
  opnames.value.filter((o) => inRange(o.tanggal) && matchItemName(o.nama_barang)),
)
const filteredRecipes = computed(() =>
  recipes.value.filter(
    (r) =>
      inRange(r.order_date) &&
      (filter.selectedNames.length === 0 || r.items.some((x) => matchItemName(x.nama_barang))),
  ),
)
const filteredActivities = computed(() =>
  activities.value.filter((a) => inRange(a.created_at.slice(0, 10))),
)

const totalStockNowText = computed(() =>
  formatQtySummary(filteredItems.value.map((it) => ({ qty: it.stok, satuan: it.satuan }))),
)
const totalInText = computed(() =>
  formatQtySummary(filteredStockIn.value.map((r) => ({ qty: r.jumlah, satuan: r.satuan }))),
)
const totalOutText = computed(() =>
  formatQtySummary(filteredStockOut.value.map((r) => ({ qty: r.jumlah, satuan: r.satuan }))),
)
const totalPOValue = computed(() => filteredPOs.value.reduce((s, p) => s + p.total_amount, 0))
const totalPORemaining = computed(() => filteredPOs.value.reduce((s, p) => s + p.remaining_amount, 0))

function toggleName(name: string) {
  const idx = filter.selectedNames.indexOf(name)
  if (idx >= 0) filter.selectedNames.splice(idx, 1)
  else filter.selectedNames.push(name)
}

function setPreset(preset: 'today' | '7d' | '30d' | 'month' | 'all') {
  activePreset.value = preset
  const today = todayISO()
  if (preset === 'all') {
    filter.dateFrom = ''
    filter.dateTo = ''
    return
  }
  if (preset === 'today') {
    filter.dateFrom = today
    filter.dateTo = today
    return
  }
  if (preset === '7d' || preset === '30d') {
    const d = new Date()
    d.setDate(d.getDate() - (preset === '7d' ? 6 : 29))
    filter.dateFrom = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    filter.dateTo = today
    return
  }
  const now = new Date()
  filter.dateFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  filter.dateTo = today
}

async function loadAll() {
  loading.value = true
  try {
    const [setRes, itRes, inRes, outRes, poRes, soRes, recRes, actRes] = await Promise.all([
      api.settings.get(),
      api.items.list(),
      api.stockIn.list(),
      api.stockOut.list(),
      api.pos.list(),
      api.stockOpnames.list(),
      api.recipes.list().catch(() => ({ recipes: [] as RecipeRecord[] })),
      api.activities.list(500).catch(() => ({ logs: [] as ActivityLogRecord[] })),
    ])
    settings.value = setRes.settings
    items.value = itRes.items
    stockIn.value = inRes.records
    stockOut.value = outRes.records
    pos.value = poRes.pos
    opnames.value = soRes.records
    recipes.value = recRes.recipes
    activities.value = actRes.logs
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data laporan.')
  } finally {
    loading.value = false
  }
}

/* ---------- Download Handlers ---------- */
function dlSelectedPdf() {
  const keys = checkedSectionKeys.value
  if (keys.length === 0) {
    toast.error('Ceklis minimal 1 jenis laporan terlebih dahulu.')
    return
  }
  downloadAllDataReportPdf({
    settings: settings.value,
    dateFrom: filter.dateFrom,
    dateTo: filter.dateTo,
    selectedNames: [...filter.selectedNames],
    sections: keys,
    items: filteredItems.value,
    stockIn: filteredStockIn.value,
    stockOut: filteredStockOut.value,
    pos: filteredPOs.value,
    opnames: filteredOpnames.value,
    recipes: filteredRecipes.value,
    activities: filteredActivities.value,
  })
  toast.success(
    allSectionsSelected.value
      ? 'Laporan Lengkap Semua Data (7 modul PDF) berhasil diunduh.'
      : `Laporan PDF gabungan (${keys.length} modul terpilih) berhasil diunduh.`,
  )
}

function dlStockMovementPdf() {
  downloadStockMovementReportPdf({
    items: filteredItems.value,
    stockIn: filteredStockIn.value,
    stockOut: filteredStockOut.value,
    settings: settings.value,
    dateFrom: filter.dateFrom,
    dateTo: filter.dateTo,
    selectedNames: [...filter.selectedNames],
    includeDetails: true,
  })
  toast.success('Laporan Stok & Mutasi (PDF) berhasil diunduh.')
}

function dlStockMovementCsv() {
  const inMap = new Map<string, number>()
  for (const r of filteredStockIn.value) inMap.set(r.item_id, (inMap.get(r.item_id) ?? 0) + r.jumlah)
  const outMap = new Map<string, number>()
  for (const r of filteredStockOut.value) outMap.set(r.item_id, (outMap.get(r.item_id) ?? 0) + r.jumlah)
  exportStockMovementCsv(
    filteredItems.value.map((item) => ({
      item,
      masukPeriode: inMap.get(item.id) ?? 0,
      keluarPeriode: outMap.get(item.id) ?? 0,
    })),
    filter.dateFrom,
    filter.dateTo,
  )
  toast.success('Laporan Stok & Mutasi (Excel/CSV) berhasil diunduh.')
}

onMounted(loadAll)
</script>

<template>
  <div>
    <!-- Top Filter & Multi-Select Download Center -->
    <section class="card report-hero-card" style="margin-bottom: 20px">
      <div class="card-header report-hero-head">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 9px; font-size: 16px">
            <span class="kpi-icon brand" style="width: 34px; height: 34px; border-radius: 10px">
              <FileText :size="17" />
            </span>
            Pusat Unduh Laporan Sistem
          </h2>
          <p class="card-subtitle" style="margin-top: 4px">
            Atur rentang tanggal, filter barang, lalu ceklis laporan yang ingin digabung ke dalam 1 file PDF atau unduh satuan.
          </p>
        </div>

        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadAll">
            <RefreshCw :size="14" />
            Segarkan
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="loading || checkedSectionKeys.length === 0"
            @click="dlSelectedPdf"
          >
            <Layers :size="16" />
            {{
              allSectionsSelected
                ? 'Unduh Semua Terpilih (7 PDF)'
                : checkedSectionKeys.length > 0
                  ? `Unduh ${checkedSectionKeys.length} Laporan Terpilih (PDF)`
                  : 'Pilih Laporan Dulu'
            }}
          </button>
        </div>
      </div>

      <div class="card-body report-hero-body">
        <!-- 2 Clean Tinted Filter Boxes -->
        <div class="report-filter-grid">
          <!-- Box 1: Rentang Tanggal -->
          <div class="report-filter-box">
            <div class="report-filter-box-head">
              <span class="report-filter-label">
                <Calendar :size="14" class="text-brand" />
                Rentang Tanggal Laporan
              </span>
              <div class="preset-seg">
                <button
                  type="button"
                  class="preset-pill"
                  :class="{ active: activePreset === 'today' }"
                  @click="setPreset('today')"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  :class="{ active: activePreset === '7d' }"
                  @click="setPreset('7d')"
                >
                  7 Hari
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  :class="{ active: activePreset === '30d' }"
                  @click="setPreset('30d')"
                >
                  30 Hari
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  :class="{ active: activePreset === 'month' }"
                  @click="setPreset('month')"
                >
                  Bulan Ini
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  :class="{ active: activePreset === 'all' }"
                  @click="setPreset('all')"
                >
                  Semua
                </button>
              </div>
            </div>

            <div class="form-grid" style="gap: 10px">
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Dari Tanggal</label>
                <input
                  v-model="filter.dateFrom"
                  type="date"
                  class="input input-sm"
                  @change="activePreset = 'custom'"
                />
              </div>
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Sampai Tanggal</label>
                <input
                  v-model="filter.dateTo"
                  type="date"
                  class="input input-sm"
                  @change="activePreset = 'custom'"
                />
              </div>
            </div>
          </div>

          <!-- Box 2: Filter Nama Barang -->
          <div class="report-filter-box">
            <div class="report-filter-box-head">
              <span class="report-filter-label">
                <Filter :size="14" class="text-brand" />
                Filter Nama Barang
                <span class="badge badge-neutral" style="font-size: 11px; padding: 2px 7px">
                  {{ filter.selectedNames.length === 0 ? 'Semua' : `${filter.selectedNames.length} dipilih` }}
                </span>
              </span>
              <button
                v-if="filter.selectedNames.length > 0"
                type="button"
                class="btn btn-ghost btn-sm"
                style="padding: 3px 8px; font-size: 11.5px"
                @click="filter.selectedNames = []"
              >
                Reset
              </button>
            </div>

            <div class="report-name-pills">
              <button
                type="button"
                class="name-filter-pill"
                :class="{ active: filter.selectedNames.length === 0 }"
                @click="filter.selectedNames = []"
              >
                <Check v-if="filter.selectedNames.length === 0" :size="12" />
                Semua Barang ({{ uniqueItemNames.length }})
              </button>
              <button
                v-for="nm in uniqueItemNames"
                :key="nm"
                type="button"
                class="name-filter-pill"
                :class="{ active: filter.selectedNames.includes(nm) }"
                @click="toggleName(nm)"
              >
                <Check v-if="filter.selectedNames.includes(nm)" :size="12" />
                {{ nm }}
              </button>
            </div>
          </div>
        </div>

        <!-- Clean Summary KPI Bar -->
        <div class="summary-strip report-summary-bar">
          <div>
            <div class="summary-cell-label">Periode Aktif</div>
            <div class="summary-cell-val" style="font-size: 13.5px">{{ periodLabel }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Stok Sampai Saat Ini</div>
            <div class="summary-cell-val text-brand" style="font-size: 15px">{{ totalStockNowText }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Mutasi Periode (Masuk / Keluar)</div>
            <div class="summary-cell-val" style="font-size: 14px">
              <span class="text-success">+{{ totalInText }}</span>
              <span class="text-muted"> / </span>
              <span class="text-danger">-{{ totalOutText }}</span>
            </div>
          </div>
          <div>
            <div class="summary-cell-label">Nilai PO (Periode)</div>
            <div class="summary-cell-val" style="font-size: 15px">{{ formatRupiah(totalPOValue) }}</div>
          </div>
        </div>

        <!-- Checklist Control Strip -->
        <div class="report-checklist-bar">
          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
            <span class="badge badge-success" style="font-size: 12px; padding: 4px 10px">
              <CheckSquare :size="13" />
              {{ checkedSectionKeys.length }} / {{ ALL_SECTION_KEYS.length }} Laporan Diceklis
            </span>
            <span class="text-xs text-muted">
              Ceklis kartu laporan di bawah untuk memilih modul yang ikut digabung saat klik tombol <strong>Unduh Laporan Terpilih (PDF)</strong>.
            </span>
          </div>
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <button
              type="button"
              class="btn btn-outline-brand btn-sm"
              :disabled="allSectionsSelected"
              @click="selectAllSections"
            >
              <CheckSquare :size="13" />
              Pilih Semua
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="checkedSectionKeys.length === 0"
              @click="clearAllSections"
            >
              <Square :size="13" />
              Batal Semua
            </button>
          </div>
        </div>
      </div>
    </section>

    <div v-if="loading" class="card card-body text-muted">Menyiapkan seluruh data laporan sistem...</div>

    <!-- Grid Kartu Laporan Per Modul (Dengan Ceklis Pilihan) -->
    <div v-else class="grid-2">
      <!-- 1. Stok & Mutasi Barang -->
      <article class="card report-module-card" :class="{ selected: selectedSections.stock }">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div class="report-card-top" @click="toggleSection('stock')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.stock }"
              :aria-pressed="selectedSections.stock"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('stock')"
            >
              <Check v-if="selectedSections.stock" :size="13" />
            </button>
            <div class="kpi-icon brand"><Package :size="20" /></div>
            <div style="flex: 1; min-width: 0">
              <h3 class="card-title">Laporan Stok &amp; Mutasi Barang</h3>
              <p class="card-subtitle">
                Menampilkan Stok Awal, Masuk &amp; Keluar pada periode terpilih, <strong>Stok Saat Ini</strong>, serta rincian mutasi.
              </p>
            </div>
            <span class="badge badge-success">{{ filteredItems.length }} barang</span>
          </div>
          <div class="text-xs text-muted">
            Stok saat ini: <strong class="text-brand">{{ totalStockNowText }}</strong> &bull;
            Masuk: <strong class="text-success">+{{ totalInText }}</strong> &bull;
            Keluar: <strong class="text-danger">-{{ totalOutText }}</strong>
          </div>
          <div class="report-card-actions">
            <button type="button" class="btn btn-primary btn-sm" style="flex: 1" :disabled="filteredItems.length === 0" @click="dlStockMovementPdf">
              <FileDown :size="14" />
              Unduh PDF
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="flex: 1" :disabled="filteredItems.length === 0" @click="dlStockMovementCsv">
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>

      <!-- 2. Barang Masuk -->
      <article class="card report-module-card" :class="{ selected: selectedSections.stock_in }">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div class="report-card-top" @click="toggleSection('stock_in')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.stock_in }"
              :aria-pressed="selectedSections.stock_in"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('stock_in')"
            >
              <Check v-if="selectedSections.stock_in" :size="13" />
            </button>
            <div class="kpi-icon success"><ArrowDownToLine :size="20" /></div>
            <div style="flex: 1; min-width: 0">
              <h3 class="card-title">Laporan Barang Masuk</h3>
              <p class="card-subtitle">
                Rekap penerimaan Manual (kode sistem) dan Resep Atasan lengkap dengan PIC &amp; waktu input.
              </p>
            </div>
            <span class="badge badge-success">{{ filteredStockIn.length }} baris</span>
          </div>
          <div class="text-xs text-muted">
            Total masuk pada periode: <strong class="text-success">+{{ totalInText }}</strong>
          </div>
          <div class="report-card-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              style="flex: 1"
              :disabled="filteredStockIn.length === 0"
              @click="downloadStockInReportPdf(filteredStockIn, settings); toast.success('Laporan Barang Masuk (PDF) diunduh.')"
            >
              <FileDown :size="14" />
              Unduh PDF
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style="flex: 1"
              :disabled="filteredStockIn.length === 0"
              @click="exportStockInCsv(filteredStockIn); toast.success('Laporan Barang Masuk (CSV) diunduh.')"
            >
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>

      <!-- 3. Barang Keluar -->
      <article class="card report-module-card" :class="{ selected: selectedSections.stock_out }">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div class="report-card-top" @click="toggleSection('stock_out')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.stock_out }"
              :aria-pressed="selectedSections.stock_out"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('stock_out')"
            >
              <Check v-if="selectedSections.stock_out" :size="13" />
            </button>
            <div class="kpi-icon danger"><ArrowUpFromLine :size="20" /></div>
            <div style="flex: 1; min-width: 0">
              <h3 class="card-title">Laporan Barang Keluar</h3>
              <p class="card-subtitle">
                Mencakup pengeluaran Manual (di luar PO), Resep Atasan, dan pengeluaran otomatis dari Pesanan / PO.
              </p>
            </div>
            <span class="badge badge-danger">{{ filteredStockOut.length }} baris</span>
          </div>
          <div class="text-xs text-muted">
            Total keluar pada periode: <strong class="text-danger">-{{ totalOutText }}</strong>
          </div>
          <div class="report-card-actions">
            <button
              type="button"
              class="btn btn-danger btn-sm"
              style="flex: 1"
              :disabled="filteredStockOut.length === 0"
              @click="downloadStockOutReportPdf(filteredStockOut, settings); toast.success('Laporan Barang Keluar (PDF) diunduh.')"
            >
              <FileDown :size="14" />
              Unduh PDF
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style="flex: 1"
              :disabled="filteredStockOut.length === 0"
              @click="exportStockOutCsv(filteredStockOut); toast.success('Laporan Barang Keluar (CSV) diunduh.')"
            >
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>

      <!-- 4. Pesanan / PO & Pembayaran -->
      <article class="card report-module-card" :class="{ selected: selectedSections.pos }">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div class="report-card-top" @click="toggleSection('pos')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.pos }"
              :aria-pressed="selectedSections.pos"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('pos')"
            >
              <Check v-if="selectedSections.pos" :size="13" />
            </button>
            <div class="kpi-icon warning"><ShoppingBag :size="20" /></div>
            <div style="flex: 1; min-width: 0">
              <h3 class="card-title">Laporan Pesanan (PO) &amp; Pembayaran</h3>
              <p class="card-subtitle">
                Rekap seluruh PO pelanggan, jumlah invoice, total tagihan, pembayaran diterima, dan sisa piutang.
              </p>
            </div>
            <span class="badge badge-warning">{{ filteredPOs.length }} PO</span>
          </div>
          <div class="text-xs text-muted">
            Total: <strong class="num">{{ formatRupiah(totalPOValue) }}</strong> &bull;
            Sisa piutang: <strong class="num text-danger">{{ formatRupiah(totalPORemaining) }}</strong>
          </div>
          <div class="report-card-actions">
            <button
              type="button"
              class="btn btn-amber btn-sm"
              style="flex: 1"
              :disabled="filteredPOs.length === 0"
              @click="downloadPOReportPdf(filteredPOs, settings, periodLabel); toast.success('Laporan PO (PDF) diunduh.')"
            >
              <FileDown :size="14" />
              Unduh PDF
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style="flex: 1"
              :disabled="filteredPOs.length === 0"
              @click="exportPOsCsv(filteredPOs); toast.success('Laporan PO (CSV) diunduh.')"
            >
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>

      <!-- 5. Stock Opname & Arsip Surplus/Kurang -->
      <article class="card report-module-card" :class="{ selected: selectedSections.opnames }">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div class="report-card-top" @click="toggleSection('opnames')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.opnames }"
              :aria-pressed="selectedSections.opnames"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('opnames')"
            >
              <Check v-if="selectedSections.opnames" :size="13" />
            </button>
            <div class="kpi-icon info"><ClipboardCheck :size="20" /></div>
            <div style="flex: 1; min-width: 0">
              <h3 class="card-title">Laporan Stock Opname &amp; Arsip Selisih</h3>
              <p class="card-subtitle">
                Data stok sistem vs stok aktual, selisih surplus (+) maupun kurang/hilang (-), beserta catatan arsip.
              </p>
            </div>
            <span class="badge badge-info">{{ filteredOpnames.length }} baris</span>
          </div>
          <div class="text-xs text-muted">
            Surplus: <strong class="text-success">{{ filteredOpnames.filter((o) => o.selisih > 0).length }}</strong> &bull;
            Kurang/Hilang: <strong class="text-danger">{{ filteredOpnames.filter((o) => o.selisih < 0).length }}</strong>
          </div>
          <div class="report-card-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              style="flex: 1"
              :disabled="filteredOpnames.length === 0"
              @click="downloadStockOpnameReportPdf(filteredOpnames, settings, periodLabel); toast.success('Laporan Stock Opname (PDF) diunduh.')"
            >
              <FileDown :size="14" />
              Unduh PDF
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style="flex: 1"
              :disabled="filteredOpnames.length === 0"
              @click="exportStockOpnamesCsv(filteredOpnames); toast.success('Laporan Stock Opname (CSV) diunduh.')"
            >
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>

      <!-- 6. Resep Atasan & Tracking Perubahan -->
      <article class="card report-module-card" :class="{ selected: selectedSections.recipes }">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div class="report-card-top" @click="toggleSection('recipes')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.recipes }"
              :aria-pressed="selectedSections.recipes"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('recipes')"
            >
              <Check v-if="selectedSections.recipes" :size="13" />
            </button>
            <div class="kpi-icon indigo"><FileSpreadsheet :size="20" /></div>
            <div style="flex: 1; min-width: 0">
              <h3 class="card-title">Laporan Resep Atasan &amp; Tracking</h3>
              <p class="card-subtitle">
                Rekap semua Kode Resep Masuk &amp; Keluar, rincian barang, status proses, serta jejak edit Admin.
              </p>
            </div>
            <span class="badge badge-indigo">{{ filteredRecipes.length }} resep</span>
          </div>
          <div class="text-xs text-muted">
            Diubah/Diedit: <strong class="text-warning">{{ filteredRecipes.filter((r) => r.is_edited).length }} resep</strong>
          </div>
          <div class="report-card-actions">
            <button
              type="button"
              class="btn btn-indigo btn-sm"
              style="flex: 1"
              :disabled="filteredRecipes.length === 0"
              @click="downloadRecipesReportPdf(filteredRecipes, settings, periodLabel); toast.success('Laporan Resep Atasan (PDF) diunduh.')"
            >
              <FileDown :size="14" />
              Unduh PDF
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style="flex: 1"
              :disabled="filteredRecipes.length === 0"
              @click="exportRecipesCsv(filteredRecipes); toast.success('Laporan Resep Atasan (CSV) diunduh.')"
            >
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>

      <!-- 7. Riwayat Aktivitas (Audit Log PIC & Jam) -->
      <article class="card report-module-card" :class="{ selected: selectedSections.activities }" style="grid-column: 1 / -1">
        <div class="card-body" style="display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap">
          <div class="report-card-top" style="flex: 1; min-width: 280px" @click="toggleSection('activities')">
            <button
              type="button"
              class="report-checkbox"
              :class="{ checked: selectedSections.activities }"
              :aria-pressed="selectedSections.activities"
              title="Ceklis untuk ikut gabung ke PDF"
              @click.stop="toggleSection('activities')"
            >
              <Check v-if="selectedSections.activities" :size="13" />
            </button>
            <div class="kpi-icon brand"><History :size="20" /></div>
            <div>
              <h3 class="card-title">Laporan Riwayat Aktivitas &amp; Audit PIC ({{ filteredActivities.length }} catatan)</h3>
              <p class="card-subtitle">
                Seluruh jejak pergerakan sistem lengkap dengan akun PIC, peran (Master/Administrator), modul, dan tanggal + jam.
              </p>
            </div>
          </div>
          <div class="toolbar-group">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="filteredActivities.length === 0"
              @click="downloadActivityLogReportPdf(filteredActivities, settings, periodLabel); toast.success('Laporan Riwayat Aktivitas (PDF) diunduh.')"
            >
              <FileDown :size="14" />
              Unduh Audit PDF
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="filteredActivities.length === 0"
              @click="exportActivitiesCsv(filteredActivities); toast.success('Laporan Riwayat Aktivitas (CSV) diunduh.')"
            >
              <FileSpreadsheet :size="14" />
              Excel (CSV)
            </button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
