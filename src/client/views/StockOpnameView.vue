<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  Archive,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  History,
  Image as ImageIcon,
  Save,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-vue-next'
import type { AppSettings, Item, StockOpnameRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateTimeID, todayISO } from '@/lib/format'
import { downloadStockOpnameReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ConfirmModal from '@/components/ConfirmModal.vue'

interface OpnameDraftRow {
  stok_fisik: number
  catatan: string
}

const toast = useToast()

const activeTab = ref<'input' | 'archive' | 'history'>('input')
const items = ref<Item[]>([])
const records = ref<StockOpnameRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const saving = ref(false)
const confirmOpen = ref(false)

const opnameDate = ref(todayISO())
const inputSearch = ref('')
const historySearch = ref('')
const historyDateFrom = ref('')
const historyDateTo = ref('')
const archiveFilter = ref<'all' | 'surplus' | 'kurang'>('all')
const drafts = reactive<Record<string, OpnameDraftRow>>({})

function inDateRange(dateStr: string): boolean {
  const d = (dateStr || '').slice(0, 10)
  if (!d) return false
  if (historyDateFrom.value && d < historyDateFrom.value) return false
  if (historyDateTo.value && d > historyDateTo.value) return false
  return true
}

const historyPeriodLabel = computed(() => {
  if (historyDateFrom.value && historyDateTo.value) {
    return `${formatDateID(historyDateFrom.value)} s/d ${formatDateID(historyDateTo.value)}`
  }
  if (historyDateFrom.value) return `Mulai ${formatDateID(historyDateFrom.value)}`
  if (historyDateTo.value) return `Sampai ${formatDateID(historyDateTo.value)}`
  return 'Semua Tanggal'
})

function setHistoryPreset(preset: 'today' | '7d' | 'month' | 'all') {
  const today = todayISO()
  if (preset === 'all') {
    historyDateFrom.value = ''
    historyDateTo.value = ''
    return
  }
  if (preset === 'today') {
    historyDateFrom.value = today
    historyDateTo.value = today
    return
  }
  if (preset === '7d') {
    const d = new Date()
    d.setDate(d.getDate() - 6)
    historyDateFrom.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    historyDateTo.value = today
    return
  }
  const now = new Date()
  historyDateFrom.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  historyDateTo.value = today
}

const filteredInputItems = computed(() => {
  const q = inputSearch.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter(
    (it) =>
      it.nama.toLowerCase().includes(q) ||
      it.kode.toLowerCase().includes(q) ||
      it.ukuran.toLowerCase().includes(q),
  )
})

const diffSummary = computed(() => {
  let changed = 0
  let surplus = 0
  let kurang = 0
  let withNotes = 0
  for (const it of items.value) {
    const d = drafts[it.id]
    if (!d) continue
    const diff = (Number(d.stok_fisik) || 0) - it.stok
    if (diff !== 0) changed += 1
    if (diff > 0) surplus += 1
    if (diff < 0) kurang += 1
    if (d.catatan.trim()) withNotes += 1
  }
  return { total: items.value.length, changed, surplus, kurang, withNotes }
})

// Arsip Barang Surplus / Kurang (atau yang memiliki catatan) + filter rentang tanggal
const archiveRecords = computed(() => {
  const q = historySearch.value.trim().toLowerCase()
  return records.value.filter((r) => {
    if (!inDateRange(r.tanggal)) return false
    const isArchived = r.selisih !== 0 || Boolean(r.catatan.trim())
    if (!isArchived) return false
    if (archiveFilter.value === 'surplus' && r.selisih <= 0) return false
    if (archiveFilter.value === 'kurang' && r.selisih >= 0) return false
    if (!q) return true
    return (
      r.nama_barang.toLowerCase().includes(q) ||
      r.kode_barang.toLowerCase().includes(q) ||
      r.ukuran.toLowerCase().includes(q) ||
      (r.batch_code || '').toLowerCase().includes(q) ||
      r.catatan.toLowerCase().includes(q)
    )
  })
})

const filteredAllRecords = computed(() => {
  const q = historySearch.value.trim().toLowerCase()
  return records.value.filter((r) => {
    if (!inDateRange(r.tanggal)) return false
    if (!q) return true
    return (
      r.nama_barang.toLowerCase().includes(q) ||
      r.kode_barang.toLowerCase().includes(q) ||
      r.ukuran.toLowerCase().includes(q) ||
      (r.batch_code || '').toLowerCase().includes(q) ||
      (r.created_by_name || '').toLowerCase().includes(q) ||
      r.catatan.toLowerCase().includes(q)
    )
  })
})

function rowDiff(item: Item): number {
  const d = drafts[item.id]
  if (!d) return 0
  return (Number(d.stok_fisik) || 0) - item.stok
}

function resetDrafts() {
  for (const it of items.value) {
    drafts[it.id] = {
      stok_fisik: it.stok,
      catatan: '',
    }
  }
}

async function loadData() {
  loading.value = true
  try {
    const [itemsRes, recRes, setRes] = await Promise.all([
      api.items.list(),
      api.stockOpnames.list(),
      api.settings.get(),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    resetDrafts()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data stock opname.')
  } finally {
    loading.value = false
  }
}

async function submitBatchOpname() {
  if (items.value.length === 0) return
  saving.value = true
  try {
    const payloadItems = items.value.map((it) => ({
      item_id: it.id,
      stok_fisik: Math.max(0, Math.floor(Number(drafts[it.id]?.stok_fisik ?? it.stok))),
      catatan: drafts[it.id]?.catatan || '',
    }))
    const res = await api.stockOpnames.createBatch({
      tanggal: opnameDate.value,
      items: payloadItems,
    })
    confirmOpen.value = false
    toast.success(
      `Stock Opname ${res.batch_code} tersimpan untuk ${res.records.length} barang! Stok sistem otomatis disesuaikan.`,
    )
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan stock opname.')
  } finally {
    saving.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div>
    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'input' }" @click="activeTab = 'input'">
        <ClipboardCheck :size="15" />
        Lembar Stock Opname ({{ items.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'archive' }" @click="activeTab = 'archive'">
        <Archive :size="15" />
        Arsip Surplus &amp; Kurang ({{ records.filter((r) => r.selisih !== 0 || r.catatan).length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'history' }" @click="activeTab = 'history'">
        <History :size="15" />
        Semua Riwayat SO ({{ records.length }})
      </button>
    </div>

    <!-- TAB 1: INPUT SO SEMUA BARANG SEKALIGUS -->
    <template v-if="activeTab === 'input'">
      <div class="card" style="margin-bottom: 18px">
        <div class="card-body" style="padding: 16px 20px">
          <div style="display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; flex-wrap: wrap">
            <div style="display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap">
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Tanggal Stock Opname <span class="req">*</span></label>
                <input v-model="opnameDate" type="date" class="input" style="width: 185px" required />
              </div>
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Filter Barang</label>
                <div class="input-icon-wrap" style="width: 240px">
                  <Search :size="15" class="input-icon-left" />
                  <input v-model="inputSearch" type="text" class="input input-with-icon" placeholder="Cari kode / nama..." />
                </div>
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
              <span class="badge badge-success">
                <TrendingUp :size="12" />
                Surplus (+): {{ diffSummary.surplus }}
              </span>
              <span class="badge badge-danger">
                <TrendingDown :size="12" />
                Kurang (-): {{ diffSummary.kurang }}
              </span>
              <button type="button" class="btn btn-secondary btn-sm" @click="resetDrafts">Reset Angka</button>
              <button
                type="button"
                class="btn btn-primary"
                :disabled="items.length === 0 || saving"
                @click="confirmOpen = true"
              >
                <Save :size="16" />
                Simpan Stock Opname
              </button>
            </div>
          </div>
        </div>
      </div>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Daftar Seluruh Barang di Sistem</h2>
            <p class="card-subtitle">
              Input jumlah stok aktual (fisik) di kolom kanan. Selisih <strong>minus (-)</strong> memotong stok, selisih
              <strong>plus (+)</strong> menambah stok, dan barang berselisih/bercatatan otomatis masuk Arsip Surplus &amp; Kurang.
            </p>
          </div>
        </div>

        <div class="table-wrap">
          <table v-if="!loading && filteredInputItems.length > 0" class="table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Barang &amp; Ukuran</th>
                <th class="text-right">Stok Sistem</th>
                <th style="width: 170px">Stok Aktual (Fisik)</th>
                <th style="width: 140px" class="text-center">Selisih</th>
                <th style="min-width: 220px">Catatan (Arsip Surplus / Hilang)</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in filteredInputItems"
                :key="item.id"
                :style="
                  rowDiff(item) > 0
                    ? 'background: #f0fdf4'
                    : rowDiff(item) < 0
                      ? 'background: #fef2f2'
                      : ''
                "
              >
                <td><code>{{ item.kode }}</code></td>
                <td>
                  <div class="item-cell">
                    <div class="item-thumb" style="width: 38px; height: 38px">
                      <img v-if="item.foto" :src="item.foto" :alt="item.nama" />
                      <ImageIcon v-else :size="16" />
                    </div>
                    <div>
                      <div class="font-bold">{{ item.nama }} ({{ item.ukuran }})</div>
                      <div class="text-xs text-muted">Satuan: {{ item.satuan }}</div>
                    </div>
                  </div>
                </td>
                <td class="text-right num font-bold">{{ item.stok }} {{ item.satuan }}</td>
                <td>
                  <div class="input-addon-wrap">
                    <input
                      v-model.number="drafts[item.id].stok_fisik"
                      type="number"
                      min="0"
                      step="1"
                      class="num font-bold"
                    />
                    <span class="input-addon">{{ item.satuan }}</span>
                  </div>
                </td>
                <td class="text-center">
                  <span
                    class="badge num"
                    :class="rowDiff(item) === 0 ? 'badge-neutral' : rowDiff(item) > 0 ? 'badge-success' : 'badge-danger'"
                  >
                    <CheckCircle2 v-if="rowDiff(item) === 0" :size="12" />
                    <TrendingUp v-else-if="rowDiff(item) > 0" :size="12" />
                    <TrendingDown v-else :size="12" />
                    {{
                      rowDiff(item) === 0
                        ? 'Sesuai (0)'
                        : rowDiff(item) > 0
                          ? `+${rowDiff(item)} Surplus`
                          : `${rowDiff(item)} Kurang`
                    }}
                  </span>
                </td>
                <td>
                  <input
                    v-model="drafts[item.id].catatan"
                    type="text"
                    class="input input-sm"
                    placeholder="Mis. Barang hilang / lebih di rak B..."
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <div v-else-if="loading" class="empty-state">Memuat daftar barang...</div>
          <div v-else class="empty-state">Belum ada barang di sistem. Tambahkan barang di menu Data Barang terlebih dahulu.</div>
        </div>
      </section>
    </template>

    <!-- TAB 2: ARSIP SURPLUS & KURANG -->
    <section v-else-if="activeTab === 'archive'" class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Arsip Barang Surplus &amp; Kurang (Hilang)</h2>
          <p class="card-subtitle">Periode: <strong>{{ historyPeriodLabel }}</strong> • {{ archiveRecords.length }} baris arsip</p>
        </div>
        <div class="toolbar-group">
          <input v-model="historyDateFrom" type="date" class="input input-sm" style="width: 145px" title="Dari Tanggal" />
          <span class="text-xs text-muted">s/d</span>
          <input v-model="historyDateTo" type="date" class="input input-sm" style="width: 145px" title="Sampai Tanggal" />
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('month')">Bulan Ini</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('all')">Semua</button>
          <select v-model="archiveFilter" class="select select-sm" style="width: auto">
            <option value="all">Semua Selisih &amp; Catatan</option>
            <option value="surplus">Hanya Surplus (+)</option>
            <option value="kurang">Hanya Kurang / Hilang (-)</option>
          </select>
          <div class="input-icon-wrap" style="width: 190px">
            <Search :size="15" class="input-icon-left" />
            <input v-model="historySearch" type="text" class="input input-sm input-with-icon" placeholder="Cari barang..." />
          </div>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="archiveRecords.length === 0"
            @click="downloadStockOpnameReportPdf(archiveRecords, settings, historyPeriodLabel)"
          >
            <FileDown :size="15" />
            PDF Arsip
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && archiveRecords.length > 0" class="table">
          <thead>
            <tr>
              <th>Batch SO</th>
              <th>Tanggal</th>
              <th>Barang &amp; Ukuran</th>
              <th class="text-right">Sistem</th>
              <th class="text-right">Aktual</th>
              <th class="text-right">Selisih &amp; Status</th>
              <th>Catatan Arsip</th>
              <th>PIC &amp; Jam</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in archiveRecords" :key="rec.id">
              <td><code>{{ rec.batch_code || '-' }}</code></td>
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
              </td>
              <td class="text-right num">{{ rec.stok_sistem }} {{ rec.satuan }}</td>
              <td class="text-right num font-bold">{{ rec.stok_fisik }} {{ rec.satuan }}</td>
              <td class="text-right num">
                <span
                  class="badge"
                  :class="rec.selisih > 0 ? 'badge-success' : rec.selisih < 0 ? 'badge-danger' : 'badge-neutral'"
                >
                  {{ rec.selisih > 0 ? `+${rec.selisih} (Surplus)` : rec.selisih < 0 ? `${rec.selisih} (Kurang)` : '0 (Catatan)' }}
                </span>
              </td>
              <td class="text-sm">{{ rec.catatan || '-' }}</td>
              <td>
                <div class="pic-cell">
                  <span class="pic-name">{{ rec.created_by_name || '-' }}</span>
                  <span class="pic-time">{{ formatDateTimeID(rec.created_at) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada arsip barang surplus, kurang, atau catatan stock opname.</div>
      </div>
    </section>

    <!-- TAB 3: SEMUA RIWAYAT SO -->
    <section v-else class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Seluruh Riwayat Stock Opname</h2>
          <p class="card-subtitle">Periode: <strong>{{ historyPeriodLabel }}</strong> • {{ filteredAllRecords.length }} baris opname</p>
        </div>
        <div class="toolbar-group">
          <input v-model="historyDateFrom" type="date" class="input input-sm" style="width: 145px" title="Dari Tanggal" />
          <span class="text-xs text-muted">s/d</span>
          <input v-model="historyDateTo" type="date" class="input input-sm" style="width: 145px" title="Sampai Tanggal" />
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('7d')">7 Hari</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('month')">Bulan Ini</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('all')">Semua</button>
          <div class="input-icon-wrap" style="width: 190px">
            <Search :size="15" class="input-icon-left" />
            <input v-model="historySearch" type="text" class="input input-sm input-with-icon" placeholder="Cari..." />
          </div>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="filteredAllRecords.length === 0"
            @click="downloadStockOpnameReportPdf(filteredAllRecords, settings, historyPeriodLabel)"
          >
            <FileDown :size="15" />
            PDF SO
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredAllRecords.length > 0" class="table">
          <thead>
            <tr>
              <th>Batch</th>
              <th>Tanggal</th>
              <th>Barang &amp; Ukuran</th>
              <th class="text-right">Stok Sistem</th>
              <th class="text-right">Stok Aktual</th>
              <th class="text-right">Selisih</th>
              <th>Catatan</th>
              <th>PIC &amp; Jam</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredAllRecords" :key="rec.id">
              <td><code>{{ rec.batch_code || '-' }}</code></td>
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
              </td>
              <td class="text-right num">{{ rec.stok_sistem }} {{ rec.satuan }}</td>
              <td class="text-right num font-bold">{{ rec.stok_fisik }} {{ rec.satuan }}</td>
              <td class="text-right num">
                <span
                  class="badge"
                  :class="rec.selisih === 0 ? 'badge-neutral' : rec.selisih > 0 ? 'badge-success' : 'badge-danger'"
                >
                  {{ rec.selisih > 0 ? '+' : '' }}{{ rec.selisih }} {{ rec.satuan }}
                </span>
              </td>
              <td class="text-sm text-muted">{{ rec.catatan || '-' }}</td>
              <td>
                <div class="pic-cell">
                  <span class="pic-name">{{ rec.created_by_name || '-' }}</span>
                  <span class="pic-time">{{ formatDateTimeID(rec.created_at) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada riwayat stock opname.</div>
      </div>
    </section>

    <!-- Konfirmasi Simpan Batch SO -->
    <ConfirmModal
      :open="confirmOpen"
      title="Simpan Hasil Stock Opname"
      :message="`Simpan Stock Opname tanggal ${formatDateID(opnameDate)} untuk ${diffSummary.total} barang? Terdeteksi ${diffSummary.surplus} barang surplus (menambah stok) dan ${diffSummary.kurang} barang kurang/hilang (memotong stok). Stok sistem akan langsung diperbarui.`"
      confirm-text="Ya, Simpan & Sesuaikan Stok"
      variant="brand"
      :loading="saving"
      @confirm="submitBatchOpname"
      @close="confirmOpen = false"
    />
  </div>
</template>
