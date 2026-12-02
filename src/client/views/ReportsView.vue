<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Calendar,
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
const filter = reactive({
  dateFrom: `${nowInit.getFullYear()}-${String(nowInit.getMonth() + 1).padStart(2, '0')}-01`,
  dateTo: todayISO(),
  selectedNames: [] as string[],
})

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
function dlAllPdf() {
  downloadAllDataReportPdf({
    settings: settings.value,
    dateFrom: filter.dateFrom,
    dateTo: filter.dateTo,
    selectedNames: [...filter.selectedNames],
    items: filteredItems.value,
    stockIn: filteredStockIn.value,
    stockOut: filteredStockOut.value,
    pos: filteredPOs.value,
    opnames: filteredOpnames.value,
    recipes: filteredRecipes.value,
    activities: filteredActivities.value,
  })
  toast.success('Laporan Lengkap Semua Data (PDF) berhasil diunduh.')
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
    <!-- Top Filter & All-in-One Download Card -->
    <section class="card" style="margin-bottom: 20px">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <FileText :size="18" class="text-brand" />
            Pusat Unduh Laporan Sistem
          </h2>
          <p class="card-subtitle">
            Atur rentang tanggal dan filter nama barang — unduh seluruh data sistem dalam format PDF maupun Excel (CSV)
          </p>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="loadAll">
            <RefreshCw :size="14" />
            Segarkan Data
          </button>
          <button type="button" class="btn btn-primary" :disabled="loading" @click="dlAllPdf">
            <Layers :size="16" />
            Unduh Laporan Lengkap (All-in-One PDF)
          </button>
        </div>
      </div>

      <div class="card-body">
        <div class="grid-2" style="margin-bottom: 14px">
          <div>
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; gap: 8px; flex-wrap: wrap">
              <span class="form-label" style="display: inline-flex; align-items: center; gap: 6px">
                <Calendar :size="14" class="text-brand" />
                Rentang Tanggal Laporan
              </span>
              <div style="display: flex; gap: 5px; flex-wrap: wrap">
                <button type="button" class="btn btn-ghost btn-sm" @click="setPreset('today')">Hari Ini</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="setPreset('7d')">7 Hari</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="setPreset('30d')">30 Hari</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="setPreset('month')">Bulan Ini</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="setPreset('all')">Semua Data</button>
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Dari Tanggal</label>
                <input v-model="filter.dateFrom" type="date" class="input" />
              </div>
              <div class="form-group">
                <label class="form-label">Sampai Tanggal</label>
                <input v-model="filter.dateTo" type="date" class="input" />
              </div>
            </div>
          </div>

          <div>
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
              <span class="form-label" style="display: inline-flex; align-items: center; gap: 6px">
                <Filter :size="14" class="text-brand" />
                Filter Nama Barang (Opsional)
              </span>
              <button
                v-if="filter.selectedNames.length > 0"
                type="button"
                class="btn btn-ghost btn-sm"
                @click="filter.selectedNames = []"
              >
                Reset
              </button>
            </div>
            <div class="chip-list" style="margin-top: 0">
              <button
                type="button"
                class="btn btn-sm"
                :class="filter.selectedNames.length === 0 ? 'btn-primary' : 'btn-secondary'"
                @click="filter.selectedNames = []"
              >
                Semua Nama Barang ({{ uniqueItemNames.length }})
              </button>
              <button
                v-for="nm in uniqueItemNames"
                :key="nm"
                type="button"
                class="btn btn-sm"
                :class="filter.selectedNames.includes(nm) ? 'btn-primary' : 'btn-secondary'"
                @click="toggleName(nm)"
              >
                {{ nm }}
              </button>
            </div>
          </div>
        </div>

        <div class="summary-strip">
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
              <span class="text-success">+{{ totalInText }}</span> /
              <span class="text-danger">-{{ totalOutText }}</span>
            </div>
          </div>
          <div>
            <div class="summary-cell-label">Nilai PO (Periode)</div>
            <div class="summary-cell-val" style="font-size: 15px">{{ formatRupiah(totalPOValue) }}</div>
          </div>
        </div>
      </div>
    </section>

    <div v-if="loading" class="card card-body text-muted">Menyiapkan seluruh data laporan sistem...</div>

    <!-- Grid Kartu Laporan Per Modul -->
    <div v-else class="grid-2">
      <!-- 1. Stok & Mutasi Barang -->
      <article class="card">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div style="display: flex; align-items: flex-start; gap: 12px">
            <div class="kpi-icon brand"><Package :size="20" /></div>
            <div style="flex: 1">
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
          <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 8px; border-top: 1px solid #f0f1ed">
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
      <article class="card">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div style="display: flex; align-items: flex-start; gap: 12px">
            <div class="kpi-icon success"><ArrowDownToLine :size="20" /></div>
            <div style="flex: 1">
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
          <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 8px; border-top: 1px solid #f0f1ed">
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
      <article class="card">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div style="display: flex; align-items: flex-start; gap: 12px">
            <div class="kpi-icon danger"><ArrowUpFromLine :size="20" /></div>
            <div style="flex: 1">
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
          <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 8px; border-top: 1px solid #f0f1ed">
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
      <article class="card">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div style="display: flex; align-items: flex-start; gap: 12px">
            <div class="kpi-icon warning"><ShoppingBag :size="20" /></div>
            <div style="flex: 1">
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
          <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 8px; border-top: 1px solid #f0f1ed">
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
      <article class="card">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div style="display: flex; align-items: flex-start; gap: 12px">
            <div class="kpi-icon info"><ClipboardCheck :size="20" /></div>
            <div style="flex: 1">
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
          <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 8px; border-top: 1px solid #f0f1ed">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              style="flex: 1"
              :disabled="filteredOpnames.length === 0"
              @click="downloadStockOpnameReportPdf(filteredOpnames, settings); toast.success('Laporan Stock Opname (PDF) diunduh.')"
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
      <article class="card">
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px; height: 100%">
          <div style="display: flex; align-items: flex-start; gap: 12px">
            <div class="kpi-icon indigo"><FileSpreadsheet :size="20" /></div>
            <div style="flex: 1">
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
          <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 8px; border-top: 1px solid #f0f1ed">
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
      <article class="card" style="grid-column: 1 / -1">
        <div class="card-body" style="display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap">
          <div style="display: flex; align-items: center; gap: 12px">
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
