<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileDown,
  History,
  Image as ImageIcon,
  Pencil,
  Save,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-vue-next'
import type { AppSettings, Item, StockOpnameRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateTimeID, todayISO } from '@/lib/format'
import { downloadStockOpnameReportPdf } from '@/lib/pdf'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ModalDialog from '@/components/ModalDialog.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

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
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}
const archiveFilterOptions = [
  { value: 'all', label: 'Semua Selisih & Catatan' },
  { value: 'surplus', label: 'Hanya Surplus (+)' },
  { value: 'kurang', label: 'Hanya Kurang / Hilang (-)' },
]

const archiveFilter = ref<'all' | 'surplus' | 'kurang'>('all')
const drafts = reactive<Record<string, OpnameDraftRow>>({})

const detailRecord = ref<StockOpnameRecord | null>(null)
const editTarget = ref<StockOpnameRecord | null>(null)
const returnToDetail = ref(false)
const editSaving = ref(false)
const editForm = reactive({
  tanggal: todayISO(),
  stok_fisik: 0,
  catatan: '',
})
const deleteTarget = ref<StockOpnameRecord | null>(null)
const deleting = ref(false)
const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))

function getItemPhoto(itemId: string): string {
  return itemMap.value.get(itemId)?.foto || ''
}

function openPhoto(src: string, title: string, subtitle = '') {
  if (!src) return
  lightbox.value = { src, title, subtitle }
}

const editPreviewSelisih = computed(() => {
  if (!editTarget.value) return 0
  return Math.max(0, Math.floor(Number(editForm.stok_fisik) || 0)) - editTarget.value.stok_sistem
})

function openEditRecord(rec: StockOpnameRecord, fromDetail = false) {
  returnToDetail.value = fromDetail
  if (fromDetail) detailRecord.value = null
  editTarget.value = rec
  editForm.tanggal = rec.tanggal
  editForm.stok_fisik = rec.stok_fisik
  editForm.catatan = rec.catatan || ''
}

function closeEditRecordModal() {
  const prev = editTarget.value
  editTarget.value = null
  if (returnToDetail.value && prev) {
    detailRecord.value = records.value.find((r) => r.id === prev.id) || prev
  }
  returnToDetail.value = false
}

async function submitEditRecord() {
  if (!editTarget.value) return
  editSaving.value = true
  try {
    const res = await api.stockOpnames.update(editTarget.value.id, {
      tanggal: editForm.tanggal,
      stok_fisik: Math.max(0, Math.floor(Number(editForm.stok_fisik) || 0)),
      catatan: editForm.catatan,
    })
    const shouldReopen = returnToDetail.value
    records.value = records.value.map((r) => (r.id === res.record.id ? res.record : r))
    editTarget.value = null
    returnToDetail.value = false
    if (shouldReopen) {
      detailRecord.value = res.record
    }
    toast.success(`Catatan Stock Opname ${res.record.nama_barang} diperbarui & stok otomatis disesuaikan.`)
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memperbarui catatan stock opname.')
  } finally {
    editSaving.value = false
  }
}

async function confirmDeleteRecord() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    const targetId = deleteTarget.value.id
    const targetName = deleteTarget.value.nama_barang
    await api.stockOpnames.delete(targetId)
    records.value = records.value.filter((r) => r.id !== targetId)
    toast.success(`Riwayat Stock Opname "${targetName}" dihapus & penyesuaian stok dikembalikan.`)
    deleteTarget.value = null
    if (detailRecord.value?.id === targetId) {
      detailRecord.value = null
    }
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus catatan stock opname.')
  } finally {
    deleting.value = false
  }
}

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

const archiveRecords = computed(() => {
  const q = historySearch.value.trim().toLowerCase()
  const list = records.value.filter((r) => {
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
  return [...list].sort((a, b) => {
    const cmp = (a.tanggal || '').localeCompare(b.tanggal || '') || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const filteredAllRecords = computed(() => {
  const q = historySearch.value.trim().toLowerCase()
  const list = records.value.filter((r) => {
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
  return [...list].sort((a, b) => {
    const cmp = (a.tanggal || '').localeCompare(b.tanggal || '') || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const inputPage = ref(1)
const inputPageSize = ref(20)
const archivePage = ref(1)
const archivePageSize = ref(10)
const historyPage = ref(1)
const historyPageSize = ref(10)

const paginatedInputItems = computed(() => {
  const start = (inputPage.value - 1) * inputPageSize.value
  return filteredInputItems.value.slice(start, start + inputPageSize.value)
})
const paginatedArchiveRecords = computed(() => {
  const start = (archivePage.value - 1) * archivePageSize.value
  return archiveRecords.value.slice(start, start + archivePageSize.value)
})
const paginatedAllRecords = computed(() => {
  const start = (historyPage.value - 1) * historyPageSize.value
  return filteredAllRecords.value.slice(start, start + historyPageSize.value)
})

watch(inputSearch, () => {
  inputPage.value = 1
})
watch([historySearch, historyDateFrom, historyDateTo, archiveFilter, dateSortDir], () => {
  archivePage.value = 1
  historyPage.value = 1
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

async function loadData(silent = false) {
  if (!silent && items.value.length === 0) loading.value = true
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

const { markSynced } = useSyncOnActivate(() => loadData(true), ['stock-opnames', 'items', 'settings'])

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
    records.value = [...res.records, ...records.value]
    toast.success(
      `Stock Opname ${res.batch_code} tersimpan untuk ${res.records.length} barang! Stok sistem otomatis disesuaikan.`,
    )
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan stock opname.')
  } finally {
    saving.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div class="desktop-table-page">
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

    <template v-if="activeTab === 'input'">
      <div class="card" style="margin-bottom: 18px">
        <div class="card-body" style="padding: 16px 20px">
          <div style="display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; flex-wrap: wrap">
            <div style="display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap">
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Tanggal Stock Opname <span class="req">*</span></label>
                <DateInput v-model="opnameDate" style="width: 185px" required />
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

      <section class="card table-scroll-card">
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
                <th class="text-left">Barang &amp; Ukuran</th>
                <th class="text-center">No. JR Care</th>
                <th class="text-center">Kode Barang</th>
                <th class="text-center">Stok Sistem</th>
                <th class="text-center" style="width: 170px">Stok Aktual (Fisik)</th>
                <th style="width: 140px" class="text-center">Selisih</th>
                <th class="text-left" style="min-width: 220px">Catatan (Arsip Surplus / Hilang)</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in paginatedInputItems"
                :key="item.id"
                :style="
                  rowDiff(item) > 0
                    ? 'background: #f0fdf4'
                    : rowDiff(item) < 0
                      ? 'background: #fef2f2'
                      : ''
                "
              >
                <td>
                  <div class="item-cell">
                    <button
                      v-if="item.foto"
                      type="button"
                      class="thumb-btn thumb-sm"
                      title="Klik untuk perbesar foto"
                      @click="openPhoto(item.foto, `${item.nama} (${item.ukuran})`, `${item.kode} • Stok: ${item.stok} ${item.satuan}`)"
                    >
                      <img :src="item.foto" :alt="item.nama" loading="lazy" decoding="async" />
                    </button>
                    <div v-else class="thumb-empty thumb-sm">
                      <ImageIcon :size="15" />
                    </div>
                    <div>
                      <div class="font-bold">{{ item.nama }} ({{ item.ukuran }})</div>
                      <div class="text-xs text-muted">Satuan: {{ item.satuan }}</div>
                    </div>
                  </div>
                </td>
                <td class="text-center col-nowrap">
                  <code v-if="item.code_jr_care" class="code-chip" style="background: #eef6ff; color: #1d4ed8">
                    {{ item.code_jr_care }}
                  </code>
                  <span v-else class="text-xs text-muted">-</span>
                </td>
                <td class="text-center col-nowrap"><code>{{ item.kode }}</code></td>
                <td class="text-center num font-bold">{{ item.stok }} {{ item.satuan }}</td>
                <td>
                  <div class="input-addon-wrap">
                    <FormattedNumberInput
                      v-model="drafts[item.id].stok_fisik"
                      :min="0"
                      plain
                      placeholder="Isi stok fisik"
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
        <PaginationBar
          v-if="!loading && filteredInputItems.length > 0"
          v-model:page="inputPage"
          v-model:page-size="inputPageSize"
          :total="filteredInputItems.length"
          item-label="barang"
        />
      </section>
    </template>

    <section v-else-if="activeTab === 'archive'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Arsip Barang Surplus &amp; Kurang (Hilang)</h2>
          <p class="card-subtitle">Periode: <strong>{{ historyPeriodLabel }}</strong> • {{ archiveRecords.length }} baris arsip</p>
        </div>
        <div class="toolbar-group">
          <DateInput v-model="historyDateFrom" input-class="input input-sm" style="width: 145px" title="Dari Tanggal" />
          <span class="text-xs text-muted">s/d</span>
          <DateInput v-model="historyDateTo" input-class="input input-sm" style="width: 145px" title="Sampai Tanggal" />
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('month')">Bulan Ini</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="setHistoryPreset('all')">Semua</button>
          <div style="min-width: 200px">
            <SearchableSelect
              v-model="archiveFilter"
              :options="archiveFilterOptions"
              size="sm"
              search-placeholder="Filter selisih..."
            />
          </div>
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
              <th class="text-center">Batch SO</th>
              <th
                class="text-center sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  Tanggal
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th class="text-left">Barang &amp; Ukuran</th>
              <th class="text-center">Sistem</th>
              <th class="text-center">Aktual</th>
              <th class="text-center">Selisih &amp; Status</th>
              <th class="text-center">Catatan Arsip</th>
              <th class="text-center">PIC &amp; Jam</th>
              <th class="text-center">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in paginatedArchiveRecords" :key="rec.id">
              <td><code>{{ rec.batch_code || '-' }}</code></td>
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div class="item-cell">
                  <button
                    v-if="getItemPhoto(rec.item_id)"
                    type="button"
                    class="thumb-btn thumb-sm"
                    title="Klik untuk perbesar foto"
                    @click="openPhoto(getItemPhoto(rec.item_id), `${rec.nama_barang} (${rec.ukuran})`, `${rec.batch_code || 'SO'} • ${rec.kode_barang}`)"
                  >
                    <img :src="getItemPhoto(rec.item_id)" :alt="rec.nama_barang" loading="lazy" decoding="async" />
                  </button>
                  <div v-else class="thumb-empty thumb-sm">
                    <ImageIcon :size="14" />
                  </div>
                  <div>
                    <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                    <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                  </div>
                </div>
              </td>
              <td class="text-center num">{{ rec.stok_sistem }} {{ rec.satuan }}</td>
              <td class="text-center num font-bold">{{ rec.stok_fisik }} {{ rec.satuan }}</td>
              <td class="text-center num">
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
              <td class="text-center">
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-icon"
                    title="Lihat detail SO"
                    @click="detailRecord = rec"
                  >
                    <Eye :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-icon"
                    title="Edit hasil SO"
                    @click="openEditRecord(rec, false)"
                  >
                    <Pencil :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-icon"
                    title="Hapus & kembalikan penyesuaian stok"
                    @click="deleteTarget = rec"
                  >
                    <Trash2 :size="15" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada arsip barang surplus, kurang, atau catatan stock opname.</div>
      </div>
      <PaginationBar
        v-if="!loading && archiveRecords.length > 0"
        v-model:page="archivePage"
        v-model:page-size="archivePageSize"
        :total="archiveRecords.length"
        item-label="baris arsip"
      />
    </section>

    <section v-else class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Seluruh Riwayat Stock Opname</h2>
          <p class="card-subtitle">Periode: <strong>{{ historyPeriodLabel }}</strong> • {{ filteredAllRecords.length }} baris opname</p>
        </div>
        <div class="toolbar-group">
          <DateInput v-model="historyDateFrom" input-class="input input-sm" style="width: 145px" title="Dari Tanggal" />
          <span class="text-xs text-muted">s/d</span>
          <DateInput v-model="historyDateTo" input-class="input input-sm" style="width: 145px" title="Sampai Tanggal" />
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
              <th class="text-center">Batch</th>
              <th
                class="text-center sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  Tanggal
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th class="text-left">Barang &amp; Ukuran</th>
              <th class="text-center">Stok Sistem</th>
              <th class="text-center">Stok Aktual</th>
              <th class="text-center">Selisih</th>
              <th class="text-center">Catatan</th>
              <th class="text-center">PIC &amp; Jam</th>
              <th class="text-center">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in paginatedAllRecords" :key="rec.id">
              <td><code>{{ rec.batch_code || '-' }}</code></td>
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div class="item-cell">
                  <button
                    v-if="getItemPhoto(rec.item_id)"
                    type="button"
                    class="thumb-btn thumb-sm"
                    title="Klik untuk perbesar foto"
                    @click="openPhoto(getItemPhoto(rec.item_id), `${rec.nama_barang} (${rec.ukuran})`, `${rec.batch_code || 'SO'} • ${rec.kode_barang}`)"
                  >
                    <img :src="getItemPhoto(rec.item_id)" :alt="rec.nama_barang" loading="lazy" decoding="async" />
                  </button>
                  <div v-else class="thumb-empty thumb-sm">
                    <ImageIcon :size="14" />
                  </div>
                  <div>
                    <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                    <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                  </div>
                </div>
              </td>
              <td class="text-center num">{{ rec.stok_sistem }} {{ rec.satuan }}</td>
              <td class="text-center num font-bold">{{ rec.stok_fisik }} {{ rec.satuan }}</td>
              <td class="text-center num">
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
              <td class="text-center">
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-icon"
                    title="Lihat detail SO"
                    @click="detailRecord = rec"
                  >
                    <Eye :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-icon"
                    title="Edit hasil SO"
                    @click="openEditRecord(rec, false)"
                  >
                    <Pencil :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-icon"
                    title="Hapus & kembalikan penyesuaian stok"
                    @click="deleteTarget = rec"
                  >
                    <Trash2 :size="15" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada riwayat stock opname.</div>
      </div>
      <PaginationBar
        v-if="!loading && filteredAllRecords.length > 0"
        v-model:page="historyPage"
        v-model:page-size="historyPageSize"
        :total="filteredAllRecords.length"
        item-label="riwayat SO"
      />
    </section>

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

    <ModalDialog
      :open="Boolean(detailRecord)"
      :title="detailRecord ? `Detail Stock Opname — ${detailRecord.batch_code || 'SO'}` : 'Detail Stock Opname'"
      :subtitle="detailRecord ? `Dicatat ${formatDateTimeID(detailRecord.created_at)}` : ''"
      size="md"
      accent="emerald"
      @close="detailRecord = null"
    >
      <template #icon>
        <ClipboardCheck :size="20" />
      </template>

      <template v-if="detailRecord">
        <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 16px">
          <button
            v-if="getItemPhoto(detailRecord.item_id)"
            type="button"
            class="thumb-btn thumb-lg"
            title="Klik untuk perbesar foto"
            @click="
              openPhoto(
                getItemPhoto(detailRecord.item_id),
                `${detailRecord.nama_barang} (${detailRecord.ukuran})`,
                `${detailRecord.batch_code || 'SO'} • ${detailRecord.kode_barang}`,
              )
            "
          >
            <img :src="getItemPhoto(detailRecord.item_id)" :alt="detailRecord.nama_barang" />
          </button>
          <div v-else class="thumb-empty thumb-lg">
            <ImageIcon :size="24" />
          </div>
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <code>{{ detailRecord.batch_code || '-' }}</code>
              <span
                class="badge"
                :class="
                  detailRecord.selisih === 0
                    ? 'badge-neutral'
                    : detailRecord.selisih > 0
                      ? 'badge-success'
                      : 'badge-danger'
                "
              >
                {{
                  detailRecord.selisih > 0
                    ? `+${detailRecord.selisih} ${detailRecord.satuan} (Surplus)`
                    : detailRecord.selisih < 0
                      ? `${detailRecord.selisih} ${detailRecord.satuan} (Kurang)`
                      : 'Sesuai (0)'
                }}
              </span>
            </div>
            <div class="font-bold" style="font-size: 16px; margin-top: 4px">
              {{ detailRecord.nama_barang }} ({{ detailRecord.ukuran }})
            </div>
            <div class="text-xs text-muted">Kode Barang: {{ detailRecord.kode_barang }}</div>
          </div>
        </div>

        <div class="detail-kv-grid">
          <div class="detail-kv-box">
            <div class="detail-kv-label">Tanggal Opname</div>
            <div class="detail-kv-value">{{ formatDateID(detailRecord.tanggal) }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">PIC Petugas</div>
            <div class="detail-kv-value">{{ detailRecord.created_by_name || '-' }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">Stok Sistem Saat SO</div>
            <div class="detail-kv-value num">{{ detailRecord.stok_sistem }} {{ detailRecord.satuan }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">Stok Aktual (Fisik)</div>
            <div class="detail-kv-value num">{{ detailRecord.stok_fisik }} {{ detailRecord.satuan }}</div>
          </div>
          <div class="detail-kv-box" style="grid-column: 1 / -1">
            <div class="detail-kv-label">Catatan / Keterangan Arsip</div>
            <div class="detail-kv-value">{{ detailRecord.catatan || 'Tidak ada catatan.' }}</div>
          </div>
        </div>
      </template>

      <template #footer>
        <button
          v-if="detailRecord"
          type="button"
          class="btn btn-danger-outline"
          style="margin-right: auto"
          @click="deleteTarget = detailRecord"
        >
          <Trash2 :size="15" />
          Hapus
        </button>
        <button type="button" class="btn btn-secondary" @click="detailRecord = null">Tutup</button>
        <button
          v-if="detailRecord"
          type="button"
          class="btn btn-primary"
          @click="openEditRecord(detailRecord, true)"
        >
          <Pencil :size="15" />
          Edit SO
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="Boolean(editTarget)"
      :title="editTarget ? `Edit Stock Opname — ${editTarget.nama_barang}` : 'Edit Stock Opname'"
      subtitle="Perubahan stok aktual otomatis menyesuaikan selisih dan stok gudang saat ini"
      size="md"
      accent="emerald"
      @close="closeEditRecordModal"
    >
      <template #icon>
        <Pencil :size="20" />
      </template>

      <form v-if="editTarget" id="edit-so-form" @submit.prevent="submitEditRecord">
        <div class="summary-strip" style="margin-bottom: 14px">
          <div>
            <div class="summary-cell-label">Barang</div>
            <div class="summary-cell-val" style="font-size: 14px">{{ editTarget.nama_barang }} ({{ editTarget.ukuran }})</div>
          </div>
          <div>
            <div class="summary-cell-label">Stok Sistem Saat SO</div>
            <div class="summary-cell-val num" style="font-size: 15px">{{ editTarget.stok_sistem }} {{ editTarget.satuan }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Selisih Baru</div>
            <div
              class="summary-cell-val num"
              style="font-size: 15px"
              :class="editPreviewSelisih > 0 ? 'text-success' : editPreviewSelisih < 0 ? 'text-danger' : ''"
            >
              {{ editPreviewSelisih > 0 ? '+' : '' }}{{ editPreviewSelisih }} {{ editTarget.satuan }}
            </div>
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Tanggal Stock Opname <span class="req">*</span></label>
            <DateInput v-model="editForm.tanggal" required />
          </div>
          <div class="form-group">
            <label class="form-label">Stok Aktual (Fisik)</label>
            <div class="input-addon-wrap">
              <FormattedNumberInput v-model="editForm.stok_fisik" :min="0" plain placeholder="Isi stok fisik" class="num font-bold" />
              <span class="input-addon">{{ editTarget.satuan }}</span>
            </div>
          </div>
          <div class="form-group full">
            <label class="form-label">Catatan Arsip</label>
            <input v-model="editForm.catatan" type="text" class="input" placeholder="Keterangan surplus / hilang..." />
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeEditRecordModal">Batal</button>
        <button type="submit" form="edit-so-form" class="btn btn-primary" :disabled="editSaving">
          {{ editSaving ? 'Menyimpan...' : 'Simpan Perubahan' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(deleteTarget)"
      title="Hapus Riwayat Stock Opname"
      :message="
        deleteTarget
          ? `Yakin ingin menghapus catatan SO ${deleteTarget.nama_barang} (${deleteTarget.ukuran}) pada ${formatDateID(deleteTarget.tanggal)}? Penyesuaian stok sebesar ${deleteTarget.selisih > 0 ? '+' : ''}${deleteTarget.selisih} ${deleteTarget.satuan} akan dikembalikan ke stok gudang.`
          : ''
      "
      confirm-text="Ya, Hapus & Kembalikan Stok"
      variant="danger"
      :loading="deleting"
      @confirm="confirmDeleteRecord"
      @close="deleteTarget = null"
    />

    <PhotoLightbox
      :open="Boolean(lightbox)"
      :src="lightbox?.src || ''"
      :title="lightbox?.title || ''"
      :subtitle="lightbox?.subtitle || ''"
      @close="lightbox = null"
    />
  </div>
</template>
