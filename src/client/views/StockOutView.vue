<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Eye,
  FileCheck2,
  FileDown,
  History,
  Image as ImageIcon,
  Info,
  PackageMinus,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  UserCog,
} from 'lucide-vue-next'
import type {
  AppSettings,
  CustomerRecord,
  Item,
  RecipeRecord,
  StockOutRecord,
  StockOutTransactionType,
} from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateTimeID, formatQtySummary, formatRupiah, todayISO } from '@/lib/format'
import { downloadStockOutReportPdf } from '@/lib/pdf'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useI18n } from '@/composables/useI18n'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

interface StockOutLineDraft {
  item_id: string
  jumlah: number | ''
  unit_price: number
}

const route = useRoute()
const router = useRouter()
const { dict, isEn } = useI18n()
const toast = useToast()

const items = ref<Item[]>([])
const customers = ref<CustomerRecord[]>([])
const records = ref<StockOutRecord[]>([])
const pendingRecipes = ref<RecipeRecord[]>([])
const duplicateAlert = ref('')
const highlightedLineIdx = ref<number | null>(null)
const confirmingDeductId = ref<string | null>(null)
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const activeTab = ref<'manual' | 'atasan'>('manual')
const manualSubFilter = ref<'all' | 'manual' | 'po'>('all')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const modalOpen = ref(false)
const entryMode = ref<'manual' | 'recipe'>('manual')
const saving = ref(false)

const manualSubFilterOptions = [
  { value: 'all', label: 'Manual & PO' },
  { value: 'manual', label: 'Manual (Di Luar PO)' },
  { value: 'po', label: 'Otomatis PO' },
]

const itemSelectOptions = computed(() =>
  items.value
    .filter((it) => it.is_active !== false)
    .map((it) => ({
      value: it.id,
      label: `${it.kode}${it.code_jr_care ? ' / ' + it.code_jr_care : ''} — ${it.nama} (${it.ukuran})`,
      sublabel: `${formatRupiah(it.harga)}/${it.satuan}`,
      badge: `${isEn.value ? 'Avail' : 'Tersedia'} ${it.available_stock ?? it.stok} ${it.satuan}`,
    })),
)

const customerSelectOptions = computed(() =>
  customers.value
    .filter((c) => c.is_active !== false)
    .map((c) => ({
      value: c.id,
      label: c.name,
      sublabel: c.address || c.phone || (isEn.value ? 'Registered customer' : 'Pelanggan terdaftar'),
    })),
)

const txTypeOptions = computed(() => [
  { value: 'sale', label: dict.value.stockOut.saleNonPo },
  { value: 'internal', label: dict.value.stockOut.internalUse },
  { value: 'non_sale', label: dict.value.stockOut.nonSale },
])

const pendingRecipeOptions = computed(() =>
  pendingRecipes.value.map((r) => ({
    value: r.id,
    label: `${r.recipe_code} — Tgl ${formatDateID(r.order_date)}`,
    sublabel: `${r.items.length} jenis barang${r.is_edited ? ` • Diubah oleh ${r.edited_by_name}` : ''}`,
    badge: r.is_edited ? 'Diedit' : 'Pending',
  })),
)

const manualForm = reactive({
  tanggal: todayISO(),
  delivery_date: todayISO(),
  transaction_type: 'sale' as StockOutTransactionType,
  customer_id: '',
  customer_name: '',
  patient_name: '',
  is_jr_care: false,
  catatan: '',
  stock_deducted: true,
  lines: [{ item_id: '', jumlah: '', unit_price: 0 }] as StockOutLineDraft[],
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

const detailRecord = ref<StockOutRecord | null>(null)
const editRecordTarget = ref<StockOutRecord | null>(null)
const returnToDetailRecord = ref(false)
const editRecordSaving = ref(false)
const editRecordForm = reactive({
  tanggal: todayISO(),
  jumlah: 1,
  catatan: '',
})
const deleteRecordTarget = ref<StockOutRecord | null>(null)
const deletingRecord = ref(false)

const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))
const selectedRecipe = computed(() => pendingRecipes.value.find((r) => r.id === recipeForm.recipe_id) || null)

function getItemPhoto(itemId?: string | null): string {
  if (!itemId) return ''
  return itemMap.value.get(itemId)?.foto || ''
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

const hasInsufficientManual = computed(() => {
  if (!manualForm.stock_deducted) return false
  const agg = new Map<string, number>()
  for (const l of manualForm.lines) {
    if (!l.item_id) continue
    agg.set(l.item_id, (agg.get(l.item_id) ?? 0) + Math.max(0, Number(l.jumlah) || 0))
  }
  for (const [id, qty] of agg.entries()) {
    const it = itemMap.value.get(id)
    if (it && qty > (it.available_stock ?? it.stok)) return true
  }
  return false
})

function itemComboKey(it: Item): string {
  return `${it.nama.trim().toLowerCase()}::${(it.spesifikasi || '').trim().toLowerCase()}::${it.ukuran.trim().toLowerCase()}`
}

function handleManualLineItemChange(idx: number, nextId: string | number) {
  const newId = String(nextId || '')
  duplicateAlert.value = ''
  highlightedLineIdx.value = null
  if (!newId) return
  const picked = itemMap.value.get(newId)
  if (!picked) return
  const key = itemComboKey(picked)
  const existingIdx = manualForm.lines.findIndex((l, i) => {
    if (i === idx || !l.item_id) return false
    if (l.item_id === newId) return true
    const other = itemMap.value.get(l.item_id)
    return Boolean(other && itemComboKey(other) === key)
  })
  if (existingIdx !== -1) {
    manualForm.lines[idx].item_id = ''
    manualForm.lines[idx].unit_price = 0
    highlightedLineIdx.value = existingIdx
    duplicateAlert.value = `Barang ${picked.nama} ukuran ${picked.ukuran} sudah ditambahkan pada urutan ke-${existingIdx + 1}. Silakan ubah jumlah pada item tersebut.`
    return
  }
  manualForm.lines[idx].unit_price = picked.harga
}

const hasInsufficientRecipe = computed(() => {
  if (!selectedRecipe.value) return false
  for (const ri of selectedRecipe.value.items) {
    const it = ri.item_id ? itemMap.value.get(ri.item_id) : undefined
    if (!it || ri.qty > it.stok) return true
  }
  return false
})

const manualAndPoRecords = computed(() => records.value.filter((r) => r.source !== 'recipe'))
const atasanRecords = computed(() => records.value.filter((r) => r.source === 'recipe'))

function matchesSearch(r: StockOutRecord, q: string): boolean {
  if (!q) return true
  return (
    r.nama_barang.toLowerCase().includes(q) ||
    r.kode_barang.toLowerCase().includes(q) ||
    r.ukuran.toLowerCase().includes(q) ||
    (r.batch_code || '').toLowerCase().includes(q) ||
    (r.po_number || '').toLowerCase().includes(q) ||
    (r.recipe_code || '').toLowerCase().includes(q) ||
    (r.customer_name || '').toLowerCase().includes(q) ||
    (r.created_by_name || '').toLowerCase().includes(q) ||
    (r.catatan || '').toLowerCase().includes(q)
  )
}

const filteredManualRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = manualAndPoRecords.value.filter((r) => {
    if (manualSubFilter.value !== 'all' && r.source !== manualSubFilter.value) return false
    return matchesSearch(r, q)
  })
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

watch([search, manualSubFilter, dateSortDir], () => {
  manualPage.value = 1
  atasanPage.value = 1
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

function checkRecipeRouteQuery() {
  const recipeQuery = String(route.query.recipe || '')
  if (recipeQuery && pendingRecipes.value.some((r) => r.id === recipeQuery)) {
    activeTab.value = 'atasan'
    openModal('recipe', recipeQuery)
    router.replace({ path: '/barang-keluar' })
  }
}

async function loadData(silent = false) {
  if (!silent && records.value.length === 0 && items.value.length === 0) loading.value = true
  try {
    const [itemsRes, recRes, setRes, recipeRes, custRes] = await Promise.all([
      api.items.list(),
      api.stockOut.list(),
      api.settings.get(),
      api.recipes.list('out').catch(() => ({ recipes: [] as RecipeRecord[] })),
      api.customers.list().catch(() => ({ customers: [] as CustomerRecord[] })),
    ])
    items.value = itemsRes.items
    customers.value = custRes.customers
    records.value = recRes.records
    settings.value = setRes.settings
    pendingRecipes.value = recipeRes.recipes.filter((r) => r.status === 'pending')
    checkRecipeRouteQuery()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat barang keluar.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(
  () => loadData(true),
  ['stock-out', 'items', 'delivery-notes', 'pos', 'customers', 'recipes'],
)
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
  duplicateAlert.value = ''
  highlightedLineIdx.value = null
  manualForm.tanggal = todayISO()
  manualForm.delivery_date = todayISO()
  manualForm.transaction_type = 'sale'
  manualForm.customer_id = customers.value.find((c) => c.is_active !== false)?.id || ''
  manualForm.customer_name = ''
  manualForm.patient_name = ''
  manualForm.is_jr_care = false
  manualForm.catatan = ''
  manualForm.stock_deducted = true
  manualForm.lines = [{ item_id: '', jumlah: '', unit_price: 0 }]
  recipeForm.catatan = ''
  recipeForm.recipe_id = recipeId || pendingRecipes.value[0]?.id || ''
  modalOpen.value = true
}

function addManualLine() {
  duplicateAlert.value = ''
  manualForm.lines.push({ item_id: '', jumlah: '', unit_price: 0 })
}

async function handleConfirmDeduct(rec: StockOutRecord) {
  confirmingDeductId.value = rec.id
  try {
    await api.stockOut.confirmDeduct(rec.id)
    toast.success(`Stok fisik untuk ${rec.nama_barang} (-${rec.jumlah} ${rec.satuan}) telah dipotong.`)
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memotong stok.')
  } finally {
    confirmingDeductId.value = null
  }
}

function goCreateDeliveryNote(batchCode: string) {
  router.push({ path: '/delivery-note', query: { batch: batchCode } })
}

function removeManualLine(idx: number) {
  if (manualForm.lines.length <= 1) return
  manualForm.lines.splice(idx, 1)
}

async function handleSubmit() {
  if (entryMode.value === 'recipe' && !recipeForm.recipe_id) {
    toast.error('Pilih Nomor Resep Atasan terlebih dahulu.')
    return
  }
  if (entryMode.value === 'manual') {
    const picked = manualForm.lines.filter((l) => Boolean(l.item_id))
    if (picked.length === 0) {
      toast.error('Minimal pilih 1 barang.')
      return
    }
    const invalidQty = picked.find((l) => !Number(l.jumlah) || Number(l.jumlah) < 1)
    if (invalidQty) {
      toast.error('Isi jumlah barang keluar minimal 1 pada setiap baris.')
      return
    }
  }
  saving.value = true
  try {
    const res =
      entryMode.value === 'manual'
        ? await api.stockOut.createBatch({
            tanggal: manualForm.tanggal,
            source: 'manual',
            transaction_type: manualForm.transaction_type,
            customer_id: manualForm.transaction_type === 'sale' ? manualForm.customer_id || null : null,
            customer_name:
              manualForm.transaction_type === 'sale'
                ? customers.value.find((c) => c.id === manualForm.customer_id)?.name || ''
                : manualForm.customer_name,
            patient_name: manualForm.patient_name,
            is_jr_care: manualForm.is_jr_care,
            delivery_date: manualForm.delivery_date || null,
            stock_deducted: manualForm.stock_deducted,
            catatan: manualForm.catatan,
            items: manualForm.lines
              .filter((l) => Boolean(l.item_id))
              .map((l) => ({
                item_id: l.item_id,
                jumlah: Number(l.jumlah),
                unit_price: manualForm.transaction_type === 'sale' ? Math.max(0, Number(l.unit_price) || 0) : 0,
              })),
          })
        : await api.stockOut.createBatch({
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
    toast.success(`Barang keluar ${res.batch_code} (${res.records.length} baris) berhasil diproses & memotong stok!`)
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat barang keluar.')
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
    toast.success(`Resep ${res.recipe.recipe_code} diubah & ter-tracking di Atasan. Silakan ACC untuk memotong stok.`)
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
    toast.success(`Resep ${target.recipe_code} ditolak (tidak di-ACC). Stok tetap aman tidak terpotong.`)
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

function openEditRecord(rec: StockOutRecord, fromDetail = false) {
  if (rec.source === 'po' || rec.po_id) {
    toast.info('Barang keluar dari Pesanan / PO diubah melalui menu Pesanan / PO.')
    return
  }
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
    const res = await api.stockOut.update(editRecordTarget.value.id, {
      tanggal: editRecordForm.tanggal,
      jumlah: Number(editRecordForm.jumlah),
      catatan: editRecordForm.catatan,
    })
    const shouldReturn = returnToDetailRecord.value
    records.value = records.value.map((r) => (r.id === res.record.id ? res.record : r))
    editRecordTarget.value = null
    returnToDetailRecord.value = false
    toast.success('Catatan barang keluar berhasil diperbarui dan stok disesuaikan.')
    if (shouldReturn) detailRecord.value = res.record
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memperbarui catatan barang keluar.')
  } finally {
    editRecordSaving.value = false
  }
}

function requestDeleteRecord(rec: StockOutRecord) {
  if (rec.source === 'po' || rec.po_id) {
    toast.info('Barang keluar dari Pesanan / PO dihapus melalui menu Pesanan / PO.')
    return
  }
  deleteRecordTarget.value = rec
}

async function confirmDeleteRecord() {
  if (!deleteRecordTarget.value) return
  const targetId = deleteRecordTarget.value.id
  deletingRecord.value = true
  try {
    await api.stockOut.delete(targetId)
    records.value = records.value.filter((r) => r.id !== targetId)
    if (detailRecord.value?.id === targetId) detailRecord.value = null
    toast.success('Catatan barang keluar dihapus & stok barang dikembalikan.')
    deleteRecordTarget.value = null
    await loadData(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus catatan barang keluar.')
  } finally {
    deletingRecord.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div :class="{ 'desktop-table-page': activeTab === 'manual' }">

    <div class="toolbar">
      <div class="tabs" style="margin-bottom: 0">
        <button type="button" class="tab-btn" :class="{ active: activeTab === 'manual' }" @click="activeTab = 'manual'">
          <PackageMinus :size="15" />
          Barang Keluar Manual &amp; PO ({{ manualAndPoRecords.length }})
        </button>
        <button type="button" class="tab-btn" :class="{ active: activeTab === 'atasan' }" @click="activeTab = 'atasan'">
          <UserCog :size="15" />
          Barang Keluar dari Atasan
          <span v-if="pendingRecipes.length > 0" class="tab-count-pill">{{ pendingRecipes.length }}</span>
        </button>
      </div>

      <div class="toolbar-group">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="currentTabRecords.length === 0"
          @click="downloadStockOutReportPdf(currentTabRecords, settings)"
        >
          <FileDown :size="16" />
          Laporan PDF
        </button>
        <button
          type="button"
          class="btn btn-danger"
          :disabled="items.length === 0"
          @click="openModal(activeTab === 'atasan' && pendingRecipes.length > 0 ? 'recipe' : 'manual')"
        >
          <Plus :size="16" />
          Catat Barang Keluar
        </button>
      </div>
    </div>

    <div class="toolbar" style="margin-top: -6px">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 360px">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            placeholder="Cari kode keluar, PO, resep, barang, atau PIC..."
          />
        </div>
        <div v-if="activeTab === 'manual'" style="min-width: 190px">
          <SearchableSelect
            v-model="manualSubFilter"
            :options="manualSubFilterOptions"
            size="sm"
            search-placeholder="Filter sumber..."
          />
        </div>
      </div>
    </div>

    <section v-if="activeTab === 'manual'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Barang Keluar Manual &amp; PO</h2>
          <p class="card-subtitle">{{ filteredManualRecords.length }} baris pengeluaran (Manual di luar PO &amp; Otomatis PO)</p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredManualRecords.length > 0" class="table precision-table">
          <thead>
            <tr>
              <th class="text-center">Kode / Ref</th>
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
              <th class="text-center">Sumber</th>
              <th class="text-left" style="min-width: 200px">Barang &amp; Ukuran</th>
              <th class="text-center">{{ dict.common.jrCareCode }}</th>
              <th class="text-center">Jumlah Keluar</th>
              <th class="text-center">Keterangan / Referensi</th>
              <th class="text-center">PIC &amp; Jam</th>
              <th class="text-center" style="min-width: 136px">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in paginatedManualRecords" :key="rec.id">
              <td class="text-center col-nowrap"><code class="code-chip">{{ rec.batch_code || rec.po_number || '-' }}</code></td>
              <td class="text-center text-sm col-nowrap">{{ formatDateID(rec.tanggal) }}</td>
              <td class="text-center col-nowrap">
                <span class="badge" :class="rec.source === 'po' ? 'badge-info' : rec.transaction_type === 'sale' ? 'badge-success' : 'badge-neutral'">
                  <Truck v-if="rec.source === 'po'" :size="11" />
                  {{
                    rec.source === 'po'
                      ? 'Dari PO'
                      : rec.transaction_type === 'sale'
                        ? 'Penjualan Non-PO'
                        : rec.transaction_type === 'internal'
                          ? 'Pemakaian Internal'
                          : 'Non-Penjualan'
                  }}
                </span>
                <div v-if="rec.stock_deducted === false" class="text-xs" style="color: #b45309; font-weight: 700; margin-top: 2px">
                  {{ dict.stockOut.notDeducted }}
                </div>
              </td>
              <td class="text-left">
                <div class="item-cell">
                  <button
                    v-if="getItemPhoto(rec.item_id)"
                    type="button"
                    class="thumb-btn thumb-sm"
                    title="Klik perbesar foto"
                    @click="openPhoto(rec.item_id, rec.nama_barang, rec.kode_barang, rec.ukuran)"
                  >
                    <img :src="getItemPhoto(rec.item_id)" :alt="rec.nama_barang" loading="lazy" decoding="async" />
                  </button>
                  <div v-else class="thumb-empty thumb-sm">
                    <ImageIcon :size="15" />
                  </div>
                  <div>
                    <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                    <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                  </div>
                </div>
              </td>
              <td class="text-center col-nowrap">
                <code
                  v-if="rec.code_jr_care || itemMap.get(rec.item_id)?.code_jr_care"
                  class="code-chip"
                  style="background: #eef6ff; color: #1d4ed8"
                >
                  {{ rec.code_jr_care || itemMap.get(rec.item_id)?.code_jr_care }}
                </code>
                <span v-else class="text-xs text-muted">-</span>
              </td>
              <td class="text-center num col-nowrap">
                <span class="badge" :class="rec.stock_deducted === false ? 'badge-warning' : 'badge-danger'">
                  -{{ rec.jumlah }} {{ rec.satuan }}
                </span>
                <div v-if="(rec.subtotal || 0) > 0" class="text-xs text-muted" style="margin-top: 2px">
                  {{ formatRupiah(rec.subtotal || 0) }}
                </div>
              </td>
              <td class="text-center text-sm">
                <template v-if="rec.source === 'po'">
                  <div class="font-semibold">{{ rec.po_number }}</div>
                  <div class="text-xs text-muted">{{ rec.customer_name }}</div>
                </template>
                <template v-else>
                  <div v-if="rec.customer_name" class="font-semibold">{{ rec.customer_name }}</div>
                  <div v-if="rec.patient_name" class="text-xs text-muted">Pasien: {{ rec.patient_name }}</div>
                  <div class="text-xs text-muted">{{ rec.catatan || '-' }}</div>
                </template>
              </td>
              <td class="text-center">
                <div class="pic-cell">
                  <span class="pic-name">{{ rec.created_by_name || '-' }}</span>
                  <span class="pic-time col-nowrap">{{ formatDateTimeID(rec.created_at) }}</span>
                </div>
              </td>
              <td class="text-center col-nowrap">
                <div class="precision-actions">
                  <button
                    v-if="rec.source === 'manual' && rec.stock_deducted === false"
                    type="button"
                    class="btn btn-amber btn-sm"
                    :title="dict.po.confirmDispatchBtn"
                    :disabled="confirmingDeductId === rec.id"
                    @click="handleConfirmDeduct(rec)"
                  >
                    <ClipboardCheck :size="13" />
                    {{ dict.stockOut.deductBtn }}
                  </button>
                  <button
                    v-if="rec.source === 'manual' && rec.transaction_type === 'sale' && !rec.delivery_note_id"
                    type="button"
                    class="btn btn-primary btn-sm"
                    :title="dict.po.createDnBtn"
                    @click="goCreateDeliveryNote(rec.batch_code)"
                  >
                    <FileCheck2 :size="13" />
                    {{ dict.stockOut.dnShortBtn }}
                  </button>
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
                    :title="rec.source === 'po' ? 'Ubah lewat menu Pesanan / PO' : 'Edit barang keluar'"
                    @click="openEditRecord(rec)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    :title="rec.source === 'po' ? 'Hapus lewat menu Pesanan / PO' : 'Hapus barang keluar'"
                    @click="requestDeleteRecord(rec)"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat barang keluar...</div>
        <div v-else class="empty-state">Belum ada catatan barang keluar manual / PO.</div>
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
      <section class="section-card out-theme" style="margin-bottom: 18px">
        <div class="section-card-head">
          <h3 class="section-card-title">
            <UserCog :size="17" />
            Resep Barang Keluar dari Atasan — Menunggu ACC ({{ filteredPendingRecipes.length }})
          </h3>
          <span class="badge badge-danger">Stok belum terpotong — pilih ACC, Edit, atau Tolak</span>
        </div>
        <div class="table-wrap">
          <table v-if="filteredPendingRecipes.length > 0" class="table">
            <thead>
              <tr>
                <th>Kode Resep</th>
                <th
                  class="sortable-th"
                  :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                  @click="toggleDateSort"
                >
                  <span class="sortable-th-inner">
                    Tanggal Pesan
                    <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                    <ArrowDown v-else :size="13" />
                  </span>
                </th>
                <th>Rincian Barang</th>
                <th>Diajukan Oleh</th>
                <th class="text-right">Aksi Admin</th>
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
                    <button type="button" class="btn btn-danger btn-sm" @click="openModal('recipe', r.id)">
                      <CheckCircle2 :size="14" />
                      ACC Keluar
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
          <div v-else class="empty-state">Tidak ada Resep Barang Keluar dari Atasan yang menunggu ACC.</div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Riwayat Barang Keluar dari Resep Atasan</h2>
            <p class="card-subtitle">{{ filteredAtasanRecords.length }} baris resep keluar yang sudah di-ACC &amp; memotong stok</p>
          </div>
        </div>

        <div class="table-wrap">
          <table v-if="!loading && filteredAtasanRecords.length > 0" class="table">
            <thead>
              <tr>
                <th>Kode Resep</th>
                <th
                  class="sortable-th"
                  :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                  @click="toggleDateSort"
                >
                  <span class="sortable-th-inner">
                    Tanggal ACC
                    <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                    <ArrowDown v-else :size="13" />
                  </span>
                </th>
                <th>Barang &amp; Ukuran</th>
                <th class="text-right">Jumlah Keluar</th>
                <th>Catatan</th>
                <th>PIC &amp; Jam</th>
                <th class="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rec in paginatedAtasanRecords" :key="rec.id">
                <td><code>{{ rec.recipe_code || rec.batch_code || '-' }}</code></td>
                <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
                <td>
                  <div class="item-cell">
                    <button
                      v-if="getItemPhoto(rec.item_id)"
                      type="button"
                      class="thumb-btn thumb-sm"
                      title="Klik perbesar foto"
                      @click="openPhoto(rec.item_id, rec.nama_barang, rec.kode_barang, rec.ukuran)"
                    >
                      <img :src="getItemPhoto(rec.item_id)" :alt="rec.nama_barang" loading="lazy" decoding="async" />
                    </button>
                    <div v-else class="thumb-empty thumb-sm">
                      <ImageIcon :size="15" />
                    </div>
                    <div>
                      <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                      <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                    </div>
                  </div>
                </td>
                <td class="text-right num">
                  <span class="badge badge-danger">-{{ rec.jumlah }} {{ rec.satuan }}</span>
                </td>
                <td class="text-sm text-muted">{{ rec.catatan || '-' }}</td>
                <td>
                  <div class="pic-cell">
                    <span class="pic-name">{{ rec.created_by_name || '-' }}</span>
                    <span class="pic-time">{{ formatDateTimeID(rec.created_at) }}</span>
                  </div>
                </td>
                <td class="text-right">
                  <div style="display: inline-flex; gap: 6px">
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
                      title="Edit barang keluar"
                      @click="openEditRecord(rec)"
                    >
                      <Pencil :size="14" />
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger-outline btn-sm btn-icon"
                      title="Hapus barang keluar"
                      @click="requestDeleteRecord(rec)"
                    >
                      <Trash2 :size="14" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-else-if="loading" class="empty-state">Memuat riwayat resep keluar...</div>
          <div v-else class="empty-state">Belum ada resep barang keluar dari Atasan yang diproses.</div>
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
      title="Catat Barang Keluar"
      subtitle="Pengeluaran banyak barang sekaligus (Manual langsung potong stok, atau ACC Resep Atasan)"
      size="lg"
      :icon="PackageMinus"
      accent="rose"
      @close="modalOpen = false"
    >
      <form id="stock-out-form" @submit.prevent="handleSubmit">
        <div class="segmented-control">
          <button type="button" :class="{ active: entryMode === 'manual' }" @click="entryMode = 'manual'">
            <PackageMinus :size="15" />
            Manual di Luar PO (Kode Sistem)
          </button>
          <button type="button" :class="{ active: entryMode === 'recipe' }" @click="entryMode = 'recipe'">
            <ClipboardList :size="15" />
            ACC Resep Atasan ({{ pendingRecipes.length }})
          </button>
        </div>

        <template v-if="entryMode === 'manual'">
          <div v-if="duplicateAlert" class="alert alert-danger" style="margin-bottom: 12px">
            <AlertTriangle :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span><strong>Duplikasi Barang Ditolak:</strong> {{ duplicateAlert }}</span>
          </div>

          <div class="form-grid" style="margin-bottom: 14px">
            <div class="form-group">
              <label class="form-label">{{ dict.stockOut.txTypeLabel }} <span class="req">*</span></label>
              <SearchableSelect v-model="manualForm.transaction_type" :options="txTypeOptions" required />
            </div>
            <div class="form-group">
              <label class="form-label">
                {{
                  manualForm.transaction_type === 'sale'
                    ? dict.common.customer
                    : isEn
                      ? 'Destination / Internal Unit'
                      : 'Tujuan / Unit Internal'
                }}
              </label>
              <SearchableSelect
                v-if="manualForm.transaction_type === 'sale'"
                v-model="manualForm.customer_id"
                :options="customerSelectOptions"
                :placeholder="isEn ? '-- Select customer --' : '-- Pilih pelanggan --'"
                :search-placeholder="isEn ? 'Search hospital / customer...' : 'Cari rumah sakit / pelanggan...'"
                required
              />
              <input
                v-else
                v-model="manualForm.customer_name"
                type="text"
                class="input"
                placeholder="Mis. Divisi Gudang / Sample Marketing"
              />
            </div>
            <div class="form-group">
              <label class="form-label">Tanggal Transaksi <span class="req">*</span></label>
              <DateInput v-model="manualForm.tanggal" required />
            </div>
            <div class="form-group">
              <label class="form-label">Tanggal Kirim</label>
              <DateInput v-model="manualForm.delivery_date" />
            </div>
            <div class="form-group">
              <label class="form-label">Nama Pasien (opsional)</label>
              <input v-model="manualForm.patient_name" type="text" class="input" placeholder="Mis. Tn. Parjito" />
              <label
                style="display: inline-flex; align-items: center; gap: 7px; margin-top: 7px; font-size: 12.5px; font-weight: 600; color: var(--text-primary); cursor: pointer"
              >
                <input v-model="manualForm.is_jr_care" type="checkbox" style="width: 15px; height: 15px" />
                <span>{{ isEn ? 'JR Care Patient (show JR Care code)' : 'JR Care (tampilkan Kode JR Care)' }}</span>
              </label>
            </div>
            <div class="form-group">
              <label class="form-label">Keterangan</label>
              <input
                v-model="manualForm.catatan"
                type="text"
                class="input"
                placeholder="Catatan pengiriman / pemakaian"
              />
            </div>
          </div>

          <div class="line-items-box">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
              <span class="font-bold text-sm">Barang Keluar Non-PO (Multi-Barang)</span>
              <span class="text-xs text-muted">{{ manualForm.lines.length }} baris barang</span>
            </div>

            <div
              v-for="(line, idx) in manualForm.lines"
              :key="idx"
              class="line-item-row"
              :class="{ 'no-price': manualForm.transaction_type !== 'sale' }"
              :style="highlightedLineIdx === idx ? 'background: #fffbeb; border-radius: 9px; padding: 6px' : ''"
            >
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
                    search-placeholder="Cari kode, JR Care, nama, ukuran..."
                    required
                    @change="(val) => handleManualLineItemChange(idx, val)"
                  />
                </div>
              </div>
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Jumlah *</label>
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
              <div v-if="manualForm.transaction_type === 'sale'" class="form-group">
                <label v-if="idx === 0" class="form-label">Harga (Rp.)</label>
                <FormattedNumberInput v-model="line.unit_price" :min="0" placeholder="Isi harga satuan" class="input input-sm num" />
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

            <label class="alert alert-info" style="cursor: pointer; margin-top: 12px; margin-bottom: 0; align-items: flex-start">
              <input v-model="manualForm.stock_deducted" type="checkbox" style="margin-top: 3px; width: 16px; height: 16px" />
              <div>
                <strong>Checklist Pemotongan Stok Fisik:</strong> Centang jika barang sudah benar-benar dikeluarkan dari gudang sekarang.
                <div class="text-xs" style="margin-top: 2px">
                  Jika belum dicentang, stok fisik belum berkurang sampai Anda klik tombol <strong>Potong</strong> atau menerbitkan Delivery Note.
                </div>
              </div>
            </label>

            <div v-if="hasInsufficientManual" class="alert alert-danger" style="margin-top: 10px; margin-bottom: 0">
              <AlertTriangle :size="16" style="flex-shrink: 0" />
              <span>Salah satu barang melebihi Available Stock. Kurangi jumlah atau hapus centang pemotongan stok dulu.</span>
            </div>
          </div>

          <div class="summary-total-bar rose">
            <span class="font-bold text-danger">Total Baris: {{ manualForm.lines.length }} jenis barang</span>
            <span class="font-bold num text-danger">Total Keluar: -{{ totalManualSummary }}</span>
          </div>
        </template>

        <template v-else>
          <div v-if="pendingRecipes.length === 0" class="alert alert-info" style="margin-bottom: 0">
            <Info :size="16" style="flex-shrink: 0" />
            <span>Tidak ada Resep Barang Keluar dari Atasan yang berstatus menunggu ACC.</span>
          </div>
          <template v-else>
            <div class="form-grid" style="margin-bottom: 14px">
              <div class="form-group full">
                <label class="form-label">Pilih Nomor Resep Atasan <span class="req">*</span></label>
                <SearchableSelect
                  v-model="recipeForm.recipe_id"
                  :options="pendingRecipeOptions"
                  placeholder="-- Pilih resep keluar --"
                  search-placeholder="Cari kode resep..."
                  required
                />
              </div>
              <div class="form-group full">
                <label class="form-label">Catatan Pengeluaran (opsional)</label>
                <input
                  v-model="recipeForm.catatan"
                  type="text"
                  class="input"
                  placeholder="Opsional — tanggal keluar otomatis mengikuti waktu input ACC"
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
                      <th class="text-right">Qty Keluar</th>
                      <th class="text-right">Stok Tersedia &rarr; Sisa</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="ri in selectedRecipe.items" :key="ri.id">
                      <td>
                        <div class="item-cell">
                          <button
                            v-if="getItemPhoto(ri.item_id)"
                            type="button"
                            class="thumb-btn thumb-sm"
                            title="Klik perbesar foto"
                            @click="openPhoto(ri.item_id, ri.nama_barang, ri.kode_barang, ri.ukuran)"
                          >
                            <img :src="getItemPhoto(ri.item_id)" :alt="ri.nama_barang" />
                          </button>
                          <div v-else class="thumb-empty thumb-sm">
                            <ImageIcon :size="14" />
                          </div>
                          <div>
                            <div class="font-bold">{{ ri.nama_barang }} ({{ ri.ukuran }})</div>
                            <div class="text-xs text-muted">{{ ri.kode_barang }}</div>
                          </div>
                        </div>
                      </td>
                      <td class="text-right num font-bold text-danger">-{{ ri.qty }} {{ ri.satuan }}</td>
                      <td class="text-right num text-sm">
                        <template v-if="ri.item_id && itemMap.get(ri.item_id)">
                          {{ itemMap.get(ri.item_id)!.stok }} &rarr;
                          <strong :class="itemMap.get(ri.item_id)!.stok - ri.qty < 0 ? 'text-danger' : 'text-brand'">
                            {{ itemMap.get(ri.item_id)!.stok - ri.qty }} {{ ri.satuan }}
                          </strong>
                        </template>
                        <span v-else class="text-danger">Barang tidak ada</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div v-if="hasInsufficientRecipe" class="alert alert-danger" style="margin-top: 10px; margin-bottom: 0">
                <AlertTriangle :size="16" style="flex-shrink: 0" />
                <span>Stok tidak mencukupi untuk memproses resep ini. Edit jumlah barang atau tambah stok dulu.</span>
              </div>
            </div>
          </template>
        </template>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button
          type="submit"
          form="stock-out-form"
          class="btn btn-danger"
          :disabled="
            saving ||
            (entryMode === 'manual' && hasInsufficientManual) ||
            (entryMode === 'recipe' && (pendingRecipes.length === 0 || hasInsufficientRecipe))
          "
        >
          <CheckCircle2 v-if="entryMode === 'recipe'" :size="16" />
          <PackageMinus v-else :size="16" />
          {{
            saving
              ? 'Memproses...'
              : entryMode === 'recipe'
                ? 'ACC & Kurangi Stok'
                : 'Simpan Barang Keluar'
          }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editRecipeModalOpen"
      :title="editRecipeTarget ? `Edit Resep Keluar ${editRecipeTarget.recipe_code}` : 'Edit Resep'"
      subtitle="Perubahan barang atau jumlah sebelum ACC akan otomatis ter-tracking di akun Atasan"
      size="lg"
      :icon="Pencil"
      accent="amber"
      @close="closeEditRecipeModal"
    >
      <form id="stockout-edit-recipe-form" @submit.prevent="submitEditRecipe">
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
              placeholder="Mis. Penyesuaian jumlah stok keluar di lapangan"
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
        <button type="submit" form="stockout-edit-recipe-form" class="btn btn-amber" :disabled="editRecipeSaving">
          <Pencil :size="14" />
          {{ editRecipeSaving ? 'Menyimpan...' : 'Simpan Perubahan Resep' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="rejectModalOpen"
      :title="rejectTarget ? `Tolak Resep Keluar ${rejectTarget.recipe_code}` : 'Tolak Resep'"
      subtitle="Resep yang ditolak tidak akan memotong stok gudang dan statusnya terlihat oleh Atasan"
      size="sm"
      :icon="Ban"
      accent="rose"
      @close="closeRejectModal"
    >
      <form id="stockout-reject-form" @submit.prevent="submitRejectRecipe">
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Alasan Penolakan (opsional)</label>
          <input
            v-model="rejectReason"
            type="text"
            class="input"
            placeholder="Mis. Permintaan dibatalkan / stok tidak sesuai"
          />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeRejectModal">Batal</button>
        <button type="submit" form="stockout-reject-form" class="btn btn-danger" :disabled="rejectSaving">
          <Ban :size="14" />
          {{ rejectSaving ? 'Memproses...' : 'Ya, Tolak Resep' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="Boolean(detailRecord)"
      :title="detailRecord ? `Detail Barang Keluar ${detailRecord.batch_code || detailRecord.po_number || ''}` : 'Detail Barang Keluar'"
      :subtitle="
        detailRecord
          ? detailRecord.source === 'po'
            ? 'Sumber: Otomatis Pesanan / PO'
            : detailRecord.source === 'recipe'
              ? 'Sumber: Resep Atasan'
              : 'Sumber: Manual (Di Luar PO)'
          : ''
      "
      size="md"
      :icon="Eye"
      accent="rose"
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
            <span class="badge badge-danger" style="margin-top: 8px">-{{ detailRecord.jumlah }} {{ detailRecord.satuan }}</span>
          </div>
        </div>

        <div class="detail-kv-grid">
          <div class="detail-kv-box">
            <div class="detail-kv-label">Kode / Referensi</div>
            <div class="detail-kv-value">{{ detailRecord.batch_code || detailRecord.po_number || detailRecord.recipe_code || '-' }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">Tanggal Keluar</div>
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
          <div class="detail-kv-label">Keterangan</div>
          <div style="font-size: 13.5px; color: var(--text-primary)">
            {{
              detailRecord.source === 'po'
                ? `${detailRecord.po_number} • ${detailRecord.invoice_number} — Pemesan: ${detailRecord.customer_name}`
                : detailRecord.catatan || 'Tidak ada catatan.'
            }}
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailRecord = null">Tutup</button>
        <button
          v-if="detailRecord && detailRecord.source !== 'po' && !detailRecord.po_id"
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
      :title="editRecordTarget ? `Edit Barang Keluar ${editRecordTarget.batch_code || ''}` : 'Edit Barang Keluar'"
      subtitle="Perubahan jumlah otomatis menyesuaikan stok gudang saat ini"
      size="sm"
      :icon="Pencil"
      accent="amber"
      @close="closeEditRecordModal"
    >
      <form v-if="editRecordTarget" id="stockout-edit-record-form" @submit.prevent="submitEditRecord">
        <div class="alert alert-info" style="margin-bottom: 14px">
          <span>
            Barang: <strong>{{ editRecordTarget.nama_barang }} ({{ editRecordTarget.ukuran }})</strong>
          </span>
        </div>
        <div class="form-group">
          <label class="form-label">Tanggal Keluar <span class="req">*</span></label>
          <DateInput v-model="editRecordForm.tanggal" required />
        </div>
        <div class="form-group">
          <label class="form-label">Jumlah Keluar <span class="req">*</span></label>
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
        <button type="submit" form="stockout-edit-record-form" class="btn btn-amber" :disabled="editRecordSaving">
          {{ editRecordSaving ? 'Menyimpan...' : 'Simpan Perubahan' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(deleteRecordTarget)"
      title="Hapus Catatan Barang Keluar"
      :message="
        deleteRecordTarget
          ? `Hapus barang keluar '${deleteRecordTarget.nama_barang} (${deleteRecordTarget.ukuran})' sebanyak -${deleteRecordTarget.jumlah} ${deleteRecordTarget.satuan}? Stok gudang akan otomatis dikembalikan.`
          : ''
      "
      confirm-text="Ya, Hapus & Kembalikan Stok"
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
