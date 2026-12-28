<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileDown,
  History,
  Image as ImageIcon,
  Info,
  PackageCheck,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCog,
} from 'lucide-vue-next'
import type { AppSettings, Item, RecipeRecord, StockInRecord } from '@shared/types'
import { api } from '@/lib/api'
import { resolveMediaUrl } from '@/lib/media'
import { formatDateID, formatDateTimeID, formatQtySummary, todayISO } from '@/lib/format'
import { downloadStockInReportPdf } from '@/lib/pdf'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

interface StockInLineDraft {
  item_id: string
  jumlah: number | ''
}

const route = useRoute()
const router = useRouter()
const toast = useToast()

const items = ref<Item[]>([])
const records = ref<StockInRecord[]>([])
const pendingRecipes = ref<RecipeRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const activeTab = ref<'manual' | 'atasan'>('manual')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const modalOpen = ref(false)
const entryMode = ref<'manual' | 'recipe'>('manual')
const saving = ref(false)

const manualForm = reactive({
  tanggal: todayISO(),
  catatan: '',
  lines: [{ item_id: '', jumlah: '' }] as StockInLineDraft[],
})

const recipeForm = reactive({
  recipe_id: '',
  catatan: '',
})

const editRecipeModalOpen = ref(false)
const editRecipeSaving = ref(false)
const editRecipeTarget = ref<RecipeRecord | null>(null)
const returnToCatatModal = ref(false)
const editRecipeForm = reactive({
  order_date: todayISO(),
  notes: '',
  reason: '',
  lines: [{ item_id: '', qty: 1 }] as Array<{ item_id: string; qty: number }>,
})

const rejectModalOpen = ref(false)
const rejectSaving = ref(false)
const rejectTarget = ref<RecipeRecord | null>(null)
const rejectReason = ref('')

const detailRecord = ref<StockInRecord | null>(null)
const editRecordTarget = ref<StockInRecord | null>(null)
const returnToDetailRecord = ref(false)
const editRecordSaving = ref(false)
const editRecordForm = reactive({
  tanggal: todayISO(),
  jumlah: 1,
  catatan: '',
})
const deleteRecordTarget = ref<StockInRecord | null>(null)
const deletingRecord = ref(false)

const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))
const selectedRecipe = computed(() => pendingRecipes.value.find((r) => r.id === recipeForm.recipe_id) || null)

const itemSelectOptions = computed(() =>
  items.value.map((it) => ({
    value: it.id,
    label: `${it.nama} (${it.ukuran})${it.code_jr_care ? ' • JR: ' + it.code_jr_care : ''} — ${it.kode}`,
    sublabel: `Satuan: ${it.satuan}`,
    badge: `Stok ${it.stok} ${it.satuan}`,
  })),
)

const pendingRecipeOptions = computed(() =>
  pendingRecipes.value.map((r) => ({
    value: r.id,
    label: `${r.recipe_code} — Tgl ${formatDateID(r.order_date)}`,
    sublabel: `${r.items.length} jenis barang${r.is_edited ? ` • Diubah oleh ${r.edited_by_name}` : ''}`,
    badge: r.is_edited ? 'Diedit' : 'Pending',
  })),
)

function getItemPhoto(itemId?: string | null): string {
  if (!itemId) return ''
  return resolveMediaUrl(itemMap.value.get(itemId)?.foto || '')
}

function openPhoto(itemId: string | null | undefined, nama: string, kode: string, ukuran: string) {
  const src = getItemPhoto(itemId)
  if (!src) return
  lightbox.value = { src, title: `${nama} (${ukuran})`, subtitle: `Kode: ${kode}` }
}

const totalManualSummary = computed(() =>
  formatQtySummary(
    manualForm.lines.map((l) => ({
      qty: Math.max(0, Math.floor(Number(l.jumlah) || 0)),
      satuan: itemMap.value.get(l.item_id)?.satuan || settings.value?.unit_options?.[0] || 'pcs',
    })),
  ),
)

const manualRecords = computed(() => records.value.filter((r) => (r.source || 'manual') !== 'recipe'))
const atasanRecords = computed(() => records.value.filter((r) => r.source === 'recipe'))

function matchesSearch(r: StockInRecord, q: string): boolean {
  if (!q) return true
  return (
    r.nama_barang.toLowerCase().includes(q) ||
    r.kode_barang.toLowerCase().includes(q) ||
    r.ukuran.toLowerCase().includes(q) ||
    (r.batch_code || '').toLowerCase().includes(q) ||
    (r.recipe_code || '').toLowerCase().includes(q) ||
    (r.created_by_name || '').toLowerCase().includes(q) ||
    (r.catatan || '').toLowerCase().includes(q)
  )
}

const filteredManualRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = manualRecords.value.filter((r) => matchesSearch(r, q))
  return [...list].sort((a, b) => {
    const cmp = (a.tanggal || '').localeCompare(b.tanggal || '') || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const filteredAtasanRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = atasanRecords.value.filter((r) => matchesSearch(r, q))
  return [...list].sort((a, b) => {
    const cmp = (a.tanggal || '').localeCompare(b.tanggal || '') || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const filteredPendingRecipes = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = !q
    ? pendingRecipes.value
    : pendingRecipes.value.filter(
        (r) =>
          r.recipe_code.toLowerCase().includes(q) ||
          (r.notes || '').toLowerCase().includes(q) ||
          (r.created_by_name || '').toLowerCase().includes(q) ||
          r.items.some((it) => it.nama_barang.toLowerCase().includes(q) || it.kode_barang.toLowerCase().includes(q)),
      )
  return [...list].sort((a, b) => {
    const cmp = (a.order_date || '').localeCompare(b.order_date || '') || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const currentTabRecords = computed(() =>
  activeTab.value === 'manual' ? filteredManualRecords.value : filteredAtasanRecords.value,
)

const manualPage = ref(1)
const manualPageSize = ref(10)
const atasanPage = ref(1)
const atasanPageSize = ref(10)

const paginatedManualRecords = computed(() => {
  const start = (manualPage.value - 1) * manualPageSize.value
  return filteredManualRecords.value.slice(start, start + manualPageSize.value)
})

const paginatedAtasanRecords = computed(() => {
  const start = (atasanPage.value - 1) * atasanPageSize.value
  return filteredAtasanRecords.value.slice(start, start + atasanPageSize.value)
})

watch([search, dateSortDir], () => {
  manualPage.value = 1
  atasanPage.value = 1
})

function checkRecipeRouteQuery() {
  const recipeQuery = String(route.query.recipe || '')
  if (recipeQuery && pendingRecipes.value.some((r) => r.id === recipeQuery)) {
    activeTab.value = 'atasan'
    openModal('recipe', recipeQuery)
    router.replace({ path: '/barang-masuk' })
  }
}

async function loadData(silent = false) {
  if (!silent && records.value.length === 0 && items.value.length === 0) loading.value = true
  try {
    const [itemsRes, recRes, setRes, recipeRes] = await Promise.all([
      api.items.list(),
      api.stockIn.list(),
      api.settings.get(),
      api.recipes.list('in').catch(() => ({ recipes: [] as RecipeRecord[] })),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    pendingRecipes.value = recipeRes.recipes.filter((r) => r.status === 'pending')
    checkRecipeRouteQuery()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat barang masuk.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadData(true), ['stock-in', 'items', 'recipes'])
onActivated(checkRecipeRouteQuery)

function getAvailableEditRecipeOptions(rowIdx: number) {
  const takenIds = new Set<string>()
  for (let i = 0; i < editRecipeForm.lines.length; i += 1) {
    if (i === rowIdx) continue
    const id = editRecipeForm.lines[i]?.item_id
    if (id) takenIds.add(id)
  }
  return itemSelectOptions.value.filter((opt) => !takenIds.has(String(opt.value)))
}

const canAddEditRecipeLine = computed(
  () => items.value.length > 0 && editRecipeForm.lines.length < items.value.length,
)

function openModal(mode: 'manual' | 'recipe' = 'manual', recipeId = '') {
  entryMode.value = mode
  manualForm.tanggal = todayISO()
  manualForm.catatan = ''
  manualForm.lines = [{ item_id: items.value[0]?.id || '', jumlah: '' }]
  recipeForm.catatan = ''
  recipeForm.recipe_id = recipeId || pendingRecipes.value[0]?.id || ''
  modalOpen.value = true
}

function addManualLine() {
  manualForm.lines.push({ item_id: items.value[0]?.id || '', jumlah: '' })
}

function removeManualLine(idx: number) {
  if (manualForm.lines.length <= 1) return
  manualForm.lines.splice(idx, 1)
}

async function handleSubmit() {
  if (entryMode.value === 'recipe' && !recipeForm.recipe_id) {
    toast.error('Pilih Kode Resep Atasan terlebih dahulu.')
    return
  }
  if (entryMode.value === 'manual') {
    const invalidLine = manualForm.lines.find((l) => !l.item_id || !Number(l.jumlah) || Number(l.jumlah) < 1)
    if (invalidLine) {
      toast.error('Isi barang dan jumlah masuk minimal 1 pada setiap baris.')
      return
    }
  }
  saving.value = true
  try {
    const res =
      entryMode.value === 'manual'
        ? await api.stockIn.createBatch({
            tanggal: manualForm.tanggal,
            source: 'manual',
            catatan: manualForm.catatan,
            items: manualForm.lines.map((l) => ({ item_id: l.item_id, jumlah: Number(l.jumlah) })),
          })
        : await api.stockIn.createBatch({
            tanggal: todayISO(),
            source: 'recipe',
            recipe_id: recipeForm.recipe_id,
            catatan: recipeForm.catatan,
          })
    modalOpen.value = false
    records.value = [...res.records, ...records.value]
    if (entryMode.value === 'recipe' && recipeForm.recipe_id) {
      pendingRecipes.value = pendingRecipes.value.filter((r) => r.id !== recipeForm.recipe_id)
    }
    toast.success(`Barang masuk ${res.batch_code} (${res.records.length} baris) berhasil dicatat & masuk ke stok!`)
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan barang masuk.')
  } finally {
    saving.value = false
  }
}

function openEditRecipe(rec: RecipeRecord, fromCatat = false) {
  returnToCatatModal.value = fromCatat
  editRecipeTarget.value = rec
  editRecipeForm.order_date = rec.order_date
  editRecipeForm.notes = rec.notes || ''
  editRecipeForm.reason = ''
  editRecipeForm.lines =
    rec.items.length > 0
      ? rec.items.map((it) => ({ item_id: it.item_id || items.value[0]?.id || '', qty: it.qty }))
      : [{ item_id: items.value[0]?.id || '', qty: 1 }]
  if (fromCatat) modalOpen.value = false
  editRecipeModalOpen.value = true
}

function closeEditRecipeModal() {
  editRecipeModalOpen.value = false
  if (returnToCatatModal.value) {
    modalOpen.value = true
  }
  returnToCatatModal.value = false
}

function addEditLine() {
  if (!canAddEditRecipeLine.value) return
  const takenIds = new Set(editRecipeForm.lines.map((l) => l.item_id).filter(Boolean))
  const nextId = items.value.find((it) => !takenIds.has(it.id))?.id || ''
  editRecipeForm.lines.push({ item_id: nextId, qty: 1 })
}

function removeEditLine(idx: number) {
  if (editRecipeForm.lines.length <= 1) return
  editRecipeForm.lines.splice(idx, 1)
}

async function submitEditRecipe() {
  if (!editRecipeTarget.value) return
  const selectedIds = editRecipeForm.lines.map((l) => l.item_id).filter(Boolean)
  if (new Set(selectedIds).size !== selectedIds.length) {
    toast.error('Barang yang sama tidak boleh diinput lebih dari satu baris dalam satu resep.')
    return
  }
  editRecipeSaving.value = true
  try {
    const res = await api.recipes.update(editRecipeTarget.value.id, {
      order_date: editRecipeForm.order_date,
      notes: editRecipeForm.notes,
      reason: editRecipeForm.reason,
      items: editRecipeForm.lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
    })
    const shouldReopen = returnToCatatModal.value
    pendingRecipes.value = pendingRecipes.value.map((r) => (r.id === res.recipe.id ? res.recipe : r))
    editRecipeModalOpen.value = false
    returnToCatatModal.value = false
    markSynced()
    toast.success(`Resep ${res.recipe.recipe_code} diubah & ter-tracking di Atasan. Silakan ACC jika sudah sesuai.`)
    if (shouldReopen) {
      recipeForm.recipe_id = res.recipe.id
      entryMode.value = 'recipe'
      modalOpen.value = true
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah resep.')
  } finally {
    editRecipeSaving.value = false
  }
}

function openRejectRecipe(rec: RecipeRecord, fromCatat = false) {
  returnToCatatModal.value = fromCatat
  rejectTarget.value = rec
  rejectReason.value = ''
  if (fromCatat) modalOpen.value = false
  rejectModalOpen.value = true
}

function closeRejectModal() {
  rejectModalOpen.value = false
  if (returnToCatatModal.value) {
    modalOpen.value = true
  }
  returnToCatatModal.value = false
}

async function submitRejectRecipe() {
  if (!rejectTarget.value) return
  const target = rejectTarget.value
  rejectSaving.value = true
  try {
    await api.recipes.cancel(target.id, rejectReason.value)
    pendingRecipes.value = pendingRecipes.value.filter((r) => r.id !== target.id)
    toast.success(`Resep ${target.recipe_code} ditolak (tidak di-ACC) dan tercatat untuk Atasan.`)
    rejectModalOpen.value = false
    returnToCatatModal.value = false
    rejectTarget.value = null
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menolak resep.')
  } finally {
    rejectSaving.value = false
  }
}

function openEditRecord(rec: StockInRecord, fromDetail = false) {
  returnToDetailRecord.value = fromDetail
  if (fromDetail) detailRecord.value = null
  editRecordTarget.value = rec
  editRecordForm.tanggal = rec.tanggal
  editRecordForm.jumlah = rec.jumlah
  editRecordForm.catatan = rec.catatan || ''
}

function closeEditRecordModal() {
  const prev = editRecordTarget.value
  const shouldReturn = returnToDetailRecord.value
  editRecordTarget.value = null
  returnToDetailRecord.value = false
  if (shouldReturn && prev) {
    detailRecord.value = records.value.find((r) => r.id === prev.id) || prev
  }
}

async function submitEditRecord() {
  if (!editRecordTarget.value) return
  editRecordSaving.value = true
  try {
    const res = await api.stockIn.update(editRecordTarget.value.id, {
      tanggal: editRecordForm.tanggal,
      jumlah: Number(editRecordForm.jumlah),
      catatan: editRecordForm.catatan,
    })
    const shouldReturn = returnToDetailRecord.value
    records.value = records.value.map((r) => (r.id === res.record.id ? res.record : r))
    editRecordTarget.value = null
    returnToDetailRecord.value = false
    toast.success('Catatan barang masuk berhasil diperbarui dan stok disesuaikan.')
    if (shouldReturn) detailRecord.value = res.record
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memperbarui catatan barang masuk.')
  } finally {
    editRecordSaving.value = false
  }
}

async function confirmDeleteRecord() {
  if (!deleteRecordTarget.value) return
  const targetId = deleteRecordTarget.value.id
  deletingRecord.value = true
  try {
    await api.stockIn.delete(targetId)
    records.value = records.value.filter((r) => r.id !== targetId)
    if (detailRecord.value?.id === targetId) detailRecord.value = null
    toast.success('Catatan barang masuk dihapus & stok barang disesuaikan.')
    deleteRecordTarget.value = null
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus catatan barang masuk.')
  } finally {
    deletingRecord.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div :class="{ 'desktop-table-page': activeTab === 'manual' }">
    <div class="precision-toolbar">
      <div class="precision-toolbar-left">
        <div class="precision-tabs-inline">
          <button type="button" class="tab-btn" :class="{ active: activeTab === 'manual' }" @click="activeTab = 'manual'">
            <PackageCheck :size="15" />
            Barang Masuk Manual ({{ manualRecords.length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: activeTab === 'atasan' }" @click="activeTab = 'atasan'">
            <UserCog :size="15" />
            Barang Masuk dari Atasan
            <span v-if="pendingRecipes.length > 0" class="tab-count-pill">{{ pendingRecipes.length }}</span>
          </button>
        </div>

        <div class="input-icon-wrap precision-search-box">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            placeholder="Cari kode transaksi, resep, nama barang, atau PIC..."
          />
        </div>
      </div>

      <div class="precision-toolbar-right">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="currentTabRecords.length === 0"
          @click="downloadStockInReportPdf(currentTabRecords, settings)"
        >
          <FileDown :size="16" />
          Laporan PDF
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="items.length === 0"
          @click="openModal(activeTab === 'atasan' && pendingRecipes.length > 0 ? 'recipe' : 'manual')"
        >
          <Plus :size="16" />
          Catat Barang Masuk
        </button>
      </div>
    </div>

    <section v-if="activeTab === 'manual'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Barang Masuk Manual</h2>
          <p class="card-subtitle">{{ filteredManualRecords.length }} baris penerimaan manual dengan kode otomatis sistem</p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredManualRecords.length > 0" class="table precision-table">
          <thead>
            <tr>
              <th class="text-center">Kode</th>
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
              <th class="text-left" style="min-width: 210px">Barang &amp; Ukuran</th>
              <th class="text-center">No. JR Care</th>
              <th class="text-center">Jumlah Masuk</th>
              <th class="text-center">Catatan</th>
              <th class="text-center">PIC &amp; Jam</th>
              <th class="text-center" style="min-width: 136px">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in paginatedManualRecords" :key="rec.id">
              <td class="text-center col-nowrap"><code class="code-chip">{{ rec.batch_code || '-' }}</code></td>
              <td class="text-center text-sm col-nowrap">{{ formatDateID(rec.tanggal) }}</td>
              <td class="text-left">
                <div class="item-cell">
                  <button
                    v-if="getItemPhoto(rec.item_id)"
                    type="button"
                    class="thumb-btn thumb-sm"
                    title="Klik perbesar foto"
                    @click="openPhoto(rec.item_id, rec.nama_barang, rec.kode_barang, rec.ukuran)"
                  >
                    <img :src="getItemPhoto(rec.item_id)" :alt="rec.nama_barang" decoding="async" />
                  </button>
                  <div v-else class="thumb-empty thumb-sm">
                    <ImageIcon :size="15" />
                  </div>
                  <div>
                    <div class="font-bold cell-ellipsis" :title="`${rec.nama_barang} (${rec.ukuran})`">
                      {{ rec.nama_barang }} ({{ rec.ukuran }})
                    </div>
                    <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                  </div>
                </div>
              </td>
              <td class="text-center col-nowrap">
                <code
                  v-if="itemMap.get(rec.item_id)?.code_jr_care"
                  class="code-chip"
                  style="background: #eef6ff; color: #1d4ed8"
                >
                  {{ itemMap.get(rec.item_id)?.code_jr_care }}
                </code>
                <span v-else class="text-xs text-muted">-</span>
              </td>
              <td class="text-center num col-nowrap">
                <span class="badge badge-success">+{{ rec.jumlah }} {{ rec.satuan }}</span>
              </td>
              <td class="text-center text-sm text-muted">
                <span class="cell-clamp-2" :title="rec.catatan || '-'">{{ rec.catatan || '-' }}</span>
              </td>
              <td class="text-center">
                <div class="pic-cell">
                  <span class="pic-name cell-ellipsis">{{ rec.created_by_name || '-' }}</span>
                  <span class="pic-time col-nowrap">{{ formatDateTimeID(rec.created_at) }}</span>
                </div>
              </td>
              <td class="text-center col-nowrap">
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    title="Lihat detail"
                    @click="detailRecord = rec"
                  >
                    <Eye :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Edit barang masuk"
                    @click="openEditRecord(rec)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus barang masuk"
                    @click="deleteRecordTarget = rec"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat barang masuk manual...</div>
        <div v-else class="empty-state">Belum ada catatan barang masuk manual.</div>
      </div>
      <PaginationBar
        v-if="!loading && filteredManualRecords.length > 0"
        v-model:page="manualPage"
        v-model:page-size="manualPageSize"
        :total="filteredManualRecords.length"
        item-label="transaksi"
      />
    </section>

    <template v-else>
      <section class="section-card recipe-theme" style="margin-bottom: 18px">
        <div class="section-card-head">
          <h3 class="section-card-title">
            <UserCog :size="17" />
            Resep Barang Masuk dari Atasan — Menunggu ACC ({{ filteredPendingRecipes.length }})
          </h3>
          <span class="badge badge-indigo">Belum ada action — bisa ACC, Edit, atau Tolak</span>
        </div>
        <div class="table-wrap">
          <table v-if="filteredPendingRecipes.length > 0" class="table precision-table">
            <thead>
              <tr>
                <th class="text-center">Kode Resep</th>
                <th
                  class="text-center sortable-th"
                  :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                  @click="toggleDateSort"
                >
                  <span class="sortable-th-inner">
                    Tanggal Pesan
                    <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                    <ArrowDown v-else :size="13" />
                  </span>
                </th>
                <th class="text-left">Rincian Barang</th>
                <th class="text-center">Diajukan Oleh</th>
                <th class="text-center">Aksi Admin</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in filteredPendingRecipes" :key="r.id">
                <td>
                  <code class="font-bold">{{ r.recipe_code }}</code>
                  <div v-if="r.is_edited" style="margin-top: 4px">
                    <span class="badge badge-master" style="font-size: 10.5px">
                      <History :size="10" />
                      Diedit {{ r.edit_count }}x
                    </span>
                  </div>
                </td>
                <td class="text-sm">{{ formatDateID(r.order_date) }}</td>
                <td>
                  <div style="display: flex; align-items: center; gap: 10px">
                    <div class="thumb-stack">
                      <template v-for="it in r.items.slice(0, 2)" :key="it.id">
                        <button
                          v-if="getItemPhoto(it.item_id)"
                          type="button"
                          class="thumb-btn thumb-sm"
                          title="Klik perbesar foto"
                          @click="openPhoto(it.item_id, it.nama_barang, it.kode_barang, it.ukuran)"
                        >
                          <img :src="getItemPhoto(it.item_id)" :alt="it.nama_barang" />
                        </button>
                      </template>
                    </div>
                    <div>
                      <div class="font-semibold text-sm">{{ r.items.length }} jenis barang</div>
                      <div class="text-xs text-muted">
                        {{ r.items.slice(0, 2).map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', ') }}
                        <span v-if="r.items.length > 2"> +{{ r.items.length - 2 }} lainnya</span>
                      </div>
                    </div>
                  </div>
                </td>
                <td class="text-xs">
                  <div class="font-bold">{{ r.created_by_name }}</div>
                  <div class="text-muted">{{ formatDateTimeID(r.created_at) }}</div>
                </td>
                <td class="text-right">
                  <div style="display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end">
                    <button type="button" class="btn btn-primary btn-sm" @click="openModal('recipe', r.id)">
                      <CheckCircle2 :size="14" />
                      ACC Masuk
                    </button>
                    <button type="button" class="btn btn-amber btn-sm" @click="openEditRecipe(r)">
                      <Pencil :size="14" />
                      Edit
                    </button>
                    <button type="button" class="btn btn-danger-outline btn-sm" @click="openRejectRecipe(r)">
                      <Ban :size="14" />
                      Tolak
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-else class="empty-state">Tidak ada Resep Barang Masuk dari Atasan yang menunggu ACC.</div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Riwayat Barang Masuk dari Resep Atasan</h2>
            <p class="card-subtitle">{{ filteredAtasanRecords.length }} baris resep yang sudah di-ACC &amp; masuk ke stok</p>
          </div>
        </div>

        <div class="table-wrap">
          <table v-if="!loading && filteredAtasanRecords.length > 0" class="table precision-table">
            <thead>
              <tr>
                <th class="text-center">Kode Resep</th>
                <th
                  class="text-center sortable-th"
                  :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                  @click="toggleDateSort"
                >
                  <span class="sortable-th-inner">
                    Tanggal ACC
                    <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                    <ArrowDown v-else :size="13" />
                  </span>
                </th>
                <th class="text-left" style="min-width: 210px">Barang &amp; Ukuran</th>
                <th class="text-center">Jumlah Masuk</th>
                <th class="text-center">Catatan</th>
                <th class="text-center">PIC &amp; Jam</th>
                <th class="text-center" style="min-width: 136px">Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rec in paginatedAtasanRecords" :key="rec.id">
                <td class="text-center col-nowrap"><code class="code-chip">{{ rec.recipe_code || rec.batch_code || '-' }}</code></td>
                <td class="text-center text-sm col-nowrap">{{ formatDateID(rec.tanggal) }}</td>
                <td class="text-left">
                  <div class="item-cell">
                    <button
                      v-if="getItemPhoto(rec.item_id)"
                      type="button"
                      class="thumb-btn thumb-sm"
                      title="Klik perbesar foto"
                      @click="openPhoto(rec.item_id, rec.nama_barang, rec.kode_barang, rec.ukuran)"
                    >
                      <img :src="getItemPhoto(rec.item_id)" :alt="rec.nama_barang" decoding="async" />
                    </button>
                    <div v-else class="thumb-empty thumb-sm">
                      <ImageIcon :size="15" />
                    </div>
                    <div>
                      <div class="font-bold cell-ellipsis" :title="`${rec.nama_barang} (${rec.ukuran})`">
                        {{ rec.nama_barang }} ({{ rec.ukuran }})
                      </div>
                      <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                    </div>
                  </div>
                </td>
                <td class="text-center num col-nowrap">
                  <span class="badge badge-success">+{{ rec.jumlah }} {{ rec.satuan }}</span>
                </td>
                <td class="text-center text-sm text-muted">
                  <span class="cell-clamp-2" :title="rec.catatan || '-'">{{ rec.catatan || '-' }}</span>
                </td>
                <td class="text-center">
                  <div class="pic-cell">
                    <span class="pic-name cell-ellipsis">{{ rec.created_by_name || '-' }}</span>
                    <span class="pic-time col-nowrap">{{ formatDateTimeID(rec.created_at) }}</span>
                  </div>
                </td>
                <td class="text-center col-nowrap">
                  <div class="precision-actions">
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm btn-icon"
                      title="Lihat detail"
                      @click="detailRecord = rec"
                    >
                      <Eye :size="14" />
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline-brand btn-sm btn-icon"
                      title="Edit barang masuk"
                      @click="openEditRecord(rec)"
                    >
                      <Pencil :size="14" />
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger-outline btn-sm btn-icon"
                      title="Hapus barang masuk"
                      @click="deleteRecordTarget = rec"
                    >
                      <Trash2 :size="14" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-else-if="loading" class="empty-state">Memuat riwayat resep masuk...</div>
          <div v-else class="empty-state">Belum ada resep barang masuk dari Atasan yang diproses.</div>
        </div>
        <PaginationBar
          v-if="!loading && filteredAtasanRecords.length > 0"
          v-model:page="atasanPage"
          v-model:page-size="atasanPageSize"
          :total="filteredAtasanRecords.length"
          item-label="transaksi resep"
        />
      </section>
    </template>

    <ModalDialog
      :open="modalOpen"
      title="Catat Barang Masuk"
      subtitle="Input banyak barang sekaligus (kode otomatis sistem) atau ACC & edit Resep Atasan"
      size="lg"
      :icon="PackagePlus"
      accent="emerald"
      @close="modalOpen = false"
    >
      <form id="stock-in-form" @submit.prevent="handleSubmit">
        <div class="segmented-control">
          <button type="button" :class="{ active: entryMode === 'manual' }" @click="entryMode = 'manual'">
            <PackageCheck :size="15" />
            Input Manual (Kode Sistem)
          </button>
          <button type="button" :class="{ active: entryMode === 'recipe' }" @click="entryMode = 'recipe'">
            <ClipboardList :size="15" />
            ACC Resep Atasan ({{ pendingRecipes.length }})
          </button>
        </div>

        <template v-if="entryMode === 'manual'">
          <div class="form-grid" style="margin-bottom: 14px">
            <div class="form-group">
              <label class="form-label">Tanggal Penerimaan <span class="req">*</span></label>
              <DateInput v-model="manualForm.tanggal" required />
            </div>
            <div class="form-group">
              <label class="form-label">Catatan Penerimaan (opsional)</label>
              <input v-model="manualForm.catatan" type="text" class="input" placeholder="Mis. Surat jalan / supplier" />
            </div>
          </div>

          <div class="line-items-box">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
              <span class="font-bold text-sm">Daftar Barang Masuk (Multi-Barang)</span>
              <span class="text-xs text-muted">{{ manualForm.lines.length }} baris barang</span>
            </div>

            <div v-for="(line, idx) in manualForm.lines" :key="idx" class="line-item-row no-price">
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Barang &amp; Ukuran *</label>
                <div class="item-select-wrap">
                  <div class="item-select-thumb">
                    <img
                      v-if="itemMap.get(line.item_id)?.foto"
                      :src="itemMap.get(line.item_id)?.foto"
                      :alt="itemMap.get(line.item_id)?.nama"
                    />
                    <ImageIcon v-else :size="16" />
                  </div>
                  <SearchableSelect
                    v-model="line.item_id"
                    :options="itemSelectOptions"
                    size="sm"
                    placeholder="-- Pilih barang --"
                    search-placeholder="Cari kode, nama, atau ukuran..."
                    required
                  />
                </div>
              </div>
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Jumlah Masuk *</label>
                <div class="input-addon-group">
                  <FormattedNumberInput
                    v-model="line.jumlah"
                    :min="1"
                    allow-empty
                    plain
                    placeholder="Isi jumlah"
                    class="input input-sm num"
                    required
                  />
                  <span class="input-addon-suffix">
                    {{ itemMap.get(line.item_id)?.satuan || settings?.unit_options?.[0] || 'pcs' }}
                  </span>
                </div>
              </div>
              <div>
                <button
                  type="button"
                  class="btn btn-danger-outline btn-icon"
                  :disabled="manualForm.lines.length <= 1"
                  @click="removeManualLine(idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
            </div>

            <div class="add-line-footer-wrap">
              <button type="button" class="add-line-footer-btn" @click="addManualLine">
                <Plus :size="15" />
                Tambah Baris
              </button>
            </div>
          </div>

          <div class="summary-total-bar">
            <span class="font-bold text-brand">Total Baris: {{ manualForm.lines.length }} jenis barang</span>
            <span class="font-bold num text-brand">Total Masuk: +{{ totalManualSummary }}</span>
          </div>
        </template>

        <template v-else>
          <div v-if="pendingRecipes.length === 0" class="alert alert-info" style="margin-bottom: 0">
            <Info :size="16" style="flex-shrink: 0" />
            <span>Tidak ada Resep Barang Masuk dari Atasan yang berstatus menunggu ACC.</span>
          </div>
          <template v-else>
            <div class="form-grid" style="margin-bottom: 14px">
              <div class="form-group full">
                <label class="form-label">Pilih Kode Resep Atasan <span class="req">*</span></label>
                <SearchableSelect
                  v-model="recipeForm.recipe_id"
                  :options="pendingRecipeOptions"
                  placeholder="-- Pilih resep barang masuk --"
                  search-placeholder="Cari kode resep..."
                  required
                />
              </div>
              <div class="form-group full">
                <label class="form-label">Catatan Penerimaan (opsional)</label>
                <input
                  v-model="recipeForm.catatan"
                  type="text"
                  class="input"
                  placeholder="Opsional — tanggal masuk otomatis mengikuti waktu input ACC"
                />
              </div>
            </div>

            <div v-if="selectedRecipe">
              <div
                style="
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  margin-bottom: 8px;
                  flex-wrap: wrap;
                  gap: 8px;
                "
              >
                <span class="text-sm font-bold">Rincian Resep {{ selectedRecipe.recipe_code }}</span>
                <div style="display: flex; gap: 6px">
                  <button type="button" class="btn btn-amber btn-sm" @click="openEditRecipe(selectedRecipe, true)">
                    <Pencil :size="13" />
                    Edit Sebelum ACC
                  </button>
                  <button type="button" class="btn btn-danger-outline btn-sm" @click="openRejectRecipe(selectedRecipe, true)">
                    <Ban :size="13" />
                    Tolak Resep
                  </button>
                </div>
              </div>

              <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 12px">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Barang &amp; Ukuran</th>
                      <th class="text-right">Qty Masuk</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="it in selectedRecipe.items" :key="it.id">
                      <td>
                        <div class="item-cell">
                          <button
                            v-if="getItemPhoto(it.item_id)"
                            type="button"
                            class="thumb-btn thumb-sm"
                            title="Klik perbesar foto"
                            @click="openPhoto(it.item_id, it.nama_barang, it.kode_barang, it.ukuran)"
                          >
                            <img :src="getItemPhoto(it.item_id)" :alt="it.nama_barang" />
                          </button>
                          <div v-else class="thumb-empty thumb-sm">
                            <ImageIcon :size="14" />
                          </div>
                          <div>
                            <div class="font-bold">{{ it.nama_barang }} ({{ it.ukuran }})</div>
                            <div class="text-xs text-muted">{{ it.kode_barang }}</div>
                          </div>
                        </div>
                      </td>
                      <td class="text-right num font-bold text-success">+{{ it.qty }} {{ it.satuan }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>
        </template>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button
          type="submit"
          form="stock-in-form"
          class="btn btn-primary"
          :disabled="saving || (entryMode === 'recipe' && pendingRecipes.length === 0)"
        >
          <CheckCircle2 v-if="entryMode === 'recipe'" :size="16" />
          <PackagePlus v-else :size="16" />
          {{
            saving
              ? 'Menyimpan...'
              : entryMode === 'recipe'
                ? 'ACC & Masukkan ke Stok'
                : 'Simpan Barang Masuk'
          }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editRecipeModalOpen"
      :title="editRecipeTarget ? `Edit Resep Masuk ${editRecipeTarget.recipe_code}` : 'Edit Resep'"
      subtitle="Perubahan barang atau jumlah sebelum ACC akan otomatis ter-tracking di akun Atasan"
      size="lg"
      :icon="Pencil"
      accent="amber"
      @close="closeEditRecipeModal"
    >
      <form id="stockin-edit-recipe-form" @submit.prevent="submitEditRecipe">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">Tanggal Pesan <span class="req">*</span></label>
            <DateInput v-model="editRecipeForm.order_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan Resep</label>
            <input v-model="editRecipeForm.notes" type="text" class="input" />
          </div>
          <div class="form-group full">
            <label class="form-label">Alasan Perubahan (terlihat di Atasan)</label>
            <input
              v-model="editRecipeForm.reason"
              type="text"
              class="input"
              placeholder="Mis. Barang datang aktual berbeda dengan resep awal"
            />
          </div>
        </div>

        <div class="line-items-box">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
            <span class="font-bold text-sm">Rincian Barang Resep</span>
            <span class="text-xs text-muted">{{ editRecipeForm.lines.length }} baris barang</span>
          </div>

          <div v-for="(line, idx) in editRecipeForm.lines" :key="idx" class="line-item-row no-price">
            <div class="form-group">
              <label v-if="idx === 0" class="form-label">Barang &amp; Ukuran *</label>
              <div class="item-select-wrap">
                <div class="item-select-thumb">
                  <img
                    v-if="itemMap.get(line.item_id)?.foto"
                    :src="itemMap.get(line.item_id)?.foto"
                    :alt="itemMap.get(line.item_id)?.nama"
                  />
                  <ImageIcon v-else :size="16" />
                </div>
                <SearchableSelect
                  v-model="line.item_id"
                  :options="getAvailableEditRecipeOptions(idx)"
                  size="sm"
                  placeholder="-- Pilih barang --"
                  search-placeholder="Cari kode, nama, atau ukuran..."
                  required
                />
              </div>
            </div>
            <div class="form-group">
              <label v-if="idx === 0" class="form-label">Jumlah *</label>
              <div class="input-addon-group">
                <FormattedNumberInput v-model="line.qty" :min="1" plain placeholder="Isi jumlah" class="input input-sm num" required />
                <span class="input-addon-suffix">{{ itemMap.get(line.item_id)?.satuan || 'pcs' }}</span>
              </div>
            </div>
            <div>
              <button
                type="button"
                class="btn btn-danger-outline btn-icon"
                :disabled="editRecipeForm.lines.length <= 1"
                @click="removeEditLine(idx)"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>

          <div class="add-line-footer-wrap">
            <button
              type="button"
              class="add-line-footer-btn"
              :disabled="!canAddEditRecipeLine"
              @click="addEditLine"
            >
              <Plus :size="15" />
              {{ canAddEditRecipeLine ? 'Tambah Baris' : 'Semua barang sudah dipilih' }}
            </button>
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeEditRecipeModal">Batal</button>
        <button type="submit" form="stockin-edit-recipe-form" class="btn btn-amber" :disabled="editRecipeSaving">
          <Pencil :size="14" />
          {{ editRecipeSaving ? 'Menyimpan...' : 'Simpan Perubahan Resep' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="rejectModalOpen"
      :title="rejectTarget ? `Tolak Resep ${rejectTarget.recipe_code}` : 'Tolak Resep'"
      subtitle="Resep yang ditolak tidak akan menambah stok dan statusnya terlihat oleh Atasan"
      size="sm"
      :icon="Ban"
      accent="rose"
      @close="closeRejectModal"
    >
      <form id="stockin-reject-form" @submit.prevent="submitRejectRecipe">
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Alasan Penolakan (opsional)</label>
          <input
            v-model="rejectReason"
            type="text"
            class="input"
            placeholder="Mis. Barang belum tiba / dokumen tidak cocok"
          />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeRejectModal">Batal</button>
        <button type="submit" form="stockin-reject-form" class="btn btn-danger" :disabled="rejectSaving">
          <Ban :size="14" />
          {{ rejectSaving ? 'Memproses...' : 'Ya, Tolak Resep' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="Boolean(detailRecord)"
      :title="detailRecord ? `Detail Barang Masuk ${detailRecord.batch_code || ''}` : 'Detail Barang Masuk'"
      :subtitle="detailRecord ? (detailRecord.source === 'recipe' ? 'Sumber: Resep Atasan' : 'Sumber: Input Manual') : ''"
      size="md"
      :icon="Eye"
      accent="emerald"
      @close="detailRecord = null"
    >
      <div v-if="detailRecord" style="display: flex; flex-direction: column; gap: 14px">
        <div style="display: flex; align-items: center; gap: 14px">
          <button
            v-if="getItemPhoto(detailRecord.item_id)"
            type="button"
            class="thumb-btn thumb-lg"
            title="Klik perbesar foto"
            @click="openPhoto(detailRecord.item_id, detailRecord.nama_barang, detailRecord.kode_barang, detailRecord.ukuran)"
          >
            <img :src="getItemPhoto(detailRecord.item_id)" :alt="detailRecord.nama_barang" />
          </button>
          <div v-else class="thumb-empty thumb-lg">
            <ImageIcon :size="26" />
          </div>
          <div>
            <div style="font-size: 17px; font-weight: 800">{{ detailRecord.nama_barang }} ({{ detailRecord.ukuran }})</div>
            <div class="text-xs text-muted" style="margin-top: 4px">Kode Barang: <code>{{ detailRecord.kode_barang }}</code></div>
            <span class="badge badge-success" style="margin-top: 8px">+{{ detailRecord.jumlah }} {{ detailRecord.satuan }}</span>
          </div>
        </div>

        <div class="detail-kv-grid">
          <div class="detail-kv-box">
            <div class="detail-kv-label">Kode Transaksi / Resep</div>
            <div class="detail-kv-value">{{ detailRecord.batch_code || detailRecord.recipe_code || '-' }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">Tanggal Masuk</div>
            <div class="detail-kv-value">{{ formatDateID(detailRecord.tanggal) }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">Dicatat Oleh (PIC)</div>
            <div class="detail-kv-value">{{ detailRecord.created_by_name || '-' }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">Waktu Input</div>
            <div class="detail-kv-value" style="font-size: 13px">{{ formatDateTimeID(detailRecord.created_at) }}</div>
          </div>
        </div>

        <div class="detail-kv-box">
          <div class="detail-kv-label">Catatan</div>
          <div style="font-size: 13.5px; color: var(--text-primary)">{{ detailRecord.catatan || 'Tidak ada catatan.' }}</div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailRecord = null">Tutup</button>
        <button
          v-if="detailRecord"
          type="button"
          class="btn btn-outline-brand"
          @click="openEditRecord(detailRecord, true)"
        >
          <Pencil :size="14" />
          Edit Data
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="Boolean(editRecordTarget)"
      :title="editRecordTarget ? `Edit Barang Masuk ${editRecordTarget.batch_code || ''}` : 'Edit Barang Masuk'"
      subtitle="Perubahan jumlah otomatis menyesuaikan stok gudang saat ini"
      size="sm"
      :icon="Pencil"
      accent="amber"
      @close="closeEditRecordModal"
    >
      <form v-if="editRecordTarget" id="stockin-edit-record-form" @submit.prevent="submitEditRecord">
        <div class="alert alert-info" style="margin-bottom: 14px">
          <span>
            Barang: <strong>{{ editRecordTarget.nama_barang }} ({{ editRecordTarget.ukuran }})</strong>
          </span>
        </div>
        <div class="form-group">
          <label class="form-label">Tanggal Masuk <span class="req">*</span></label>
          <DateInput v-model="editRecordForm.tanggal" required />
        </div>
        <div class="form-group">
          <label class="form-label">Jumlah Masuk <span class="req">*</span></label>
          <div class="input-addon-group">
            <FormattedNumberInput v-model="editRecordForm.jumlah" :min="1" plain placeholder="Isi jumlah" class="input num" required />
            <span class="input-addon-suffix">{{ editRecordTarget.satuan }}</span>
          </div>
        </div>
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Catatan</label>
          <input v-model="editRecordForm.catatan" type="text" class="input" placeholder="Opsional" />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeEditRecordModal">Batal</button>
        <button type="submit" form="stockin-edit-record-form" class="btn btn-amber" :disabled="editRecordSaving">
          {{ editRecordSaving ? 'Menyimpan...' : 'Simpan Perubahan' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(deleteRecordTarget)"
      title="Hapus Catatan Barang Masuk"
      :message="
        deleteRecordTarget
          ? `Hapus barang masuk '${deleteRecordTarget.nama_barang} (${deleteRecordTarget.ukuran})' sebanyak +${deleteRecordTarget.jumlah} ${deleteRecordTarget.satuan}? Stok gudang akan otomatis dikurangi kembali.`
          : ''
      "
      confirm-text="Ya, Hapus & Kurangi Stok"
      variant="danger"
      :loading="deletingRecord"
      @confirm="confirmDeleteRecord"
      @close="deleteRecordTarget = null"
    />

    <PhotoLightbox
      :open="Boolean(lightbox)"
      :src="lightbox?.src || ''"
      :title="lightbox?.title"
      :subtitle="lightbox?.subtitle"
      @close="lightbox = null"
    />
  </div>
</template>
