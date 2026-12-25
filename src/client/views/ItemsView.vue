<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Eye,
  FileDown,
  FileSpreadsheet,
  Filter,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  Upload,
} from 'lucide-vue-next'
import type { AppSettings, Item, StockInRecord, StockOutRecord } from '@shared/types'
import { api } from '@/lib/api'
import { normalizeCodeKey, suggestNextCode } from '@/lib/codeSuggest'
import { resolveMediaUrl } from '@/lib/media'
import { formatDateTimeID, formatQtySummary, formatRupiah, todayISO } from '@/lib/format'
import { downloadStockMovementReportPdf } from '@/lib/pdf'
import { exportStockMovementCsv } from '@/lib/export'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useI18n } from '@/composables/useI18n'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect, { type SelectOption } from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'

const toast = useToast()
const { dict, isEn } = useI18n()

const items = ref<Item[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const onlyLowStock = ref(false)
const viewMode = ref<'table' | 'gallery'>('table')

const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const uploadingPhoto = ref(false)
const nameInputMode = ref<'select' | 'manual'>('manual')

const addingSize = ref(false)
const newInlineSize = ref('')
const addingUnit = ref(false)
const newInlineUnit = ref('')
const savingQuickOption = ref(false)

const form = reactive({
  kode: '',
  code_jr_care: '',
  nama: '',
  spesifikasi: '',
  ukuran: '',
  satuan: 'pcs',
  harga: 0,
  foto: '',
  stok_awal: 0,
})

const deleteTarget = ref<Item | null>(null)
const deleting = ref(false)

const detailItem = ref<Item | null>(null)
const returnToDetailAfterEdit = ref(false)
const previewItem = ref<Item | null>(null)
const brokenImgIds = reactive<Record<string, boolean>>({})

function hasValidPhoto(item: Item): boolean {
  return Boolean(item.foto) && !brokenImgIds[item.id]
}

const pdfModalOpen = ref(false)
const pdfLoading = ref(false)
const allStockIn = ref<StockInRecord[]>([])
const allStockOut = ref<StockOutRecord[]>([])
const pdfFilter = reactive({
  selectedNames: [] as string[],
  dateFrom: '',
  dateTo: todayISO(),
  includeDetails: true,
})

const uniqueItemNames = computed(() => {
  const seen = new Map<string, string>()
  for (const it of items.value) {
    const key = it.nama.trim().toLowerCase()
    if (key && !seen.has(key)) seen.set(key, it.nama.trim())
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
})

const pdfMatchedItems = computed(() => {
  if (pdfFilter.selectedNames.length === 0) return items.value
  const allowed = new Set(pdfFilter.selectedNames.map((n) => n.toLowerCase()))
  return items.value.filter((it) => allowed.has(it.nama.trim().toLowerCase()))
})

const pdfMatchedItemIds = computed(() => new Set(pdfMatchedItems.value.map((i) => i.id)))

function inDateRange(dateStr: string, from: string, to: string): boolean {
  const d = (dateStr || '').slice(0, 10)
  if (!d) return false
  if (from && d < from) return false
  if (to && d > to) return false
  return true
}

const pdfMatchedStockIn = computed(() =>
  allStockIn.value.filter(
    (r) => pdfMatchedItemIds.value.has(r.item_id) && inDateRange(r.tanggal, pdfFilter.dateFrom, pdfFilter.dateTo),
  ),
)

const pdfMatchedStockOut = computed(() =>
  allStockOut.value.filter(
    (r) => pdfMatchedItemIds.value.has(r.item_id) && inDateRange(r.tanggal, pdfFilter.dateFrom, pdfFilter.dateTo),
  ),
)

const pdfMasukSummary = computed(() =>
  formatQtySummary(pdfMatchedStockIn.value.map((r) => ({ qty: r.jumlah, satuan: r.satuan }))),
)

const pdfKeluarSummary = computed(() =>
  formatQtySummary(pdfMatchedStockOut.value.map((r) => ({ qty: r.jumlah, satuan: r.satuan }))),
)

const pdfStokNowSummary = computed(() =>
  formatQtySummary(pdfMatchedItems.value.map((it) => ({ qty: it.stok, satuan: it.satuan }))),
)

const lowStockThreshold = computed(() => settings.value?.low_stock_threshold ?? 5)

const sizeOptions = computed(() => {
  const opts = settings.value?.size_options?.length ? settings.value.size_options : ['S', 'M', 'L', 'XL', 'All Size']
  if (form.ukuran && !opts.includes(form.ukuran)) return [form.ukuran, ...opts]
  return opts
})

const unitOptions = computed(() => {
  const opts = settings.value?.unit_options?.length ? settings.value.unit_options : ['pcs', 'lembar', 'batang', 'dus', 'kg']
  if (form.satuan && !opts.includes(form.satuan)) return [form.satuan, ...opts]
  return opts
})

const itemNameOptions = computed(() => settings.value?.item_name_options || [])

const itemNameSelectOptions = computed<SelectOption[]>(() =>
  itemNameOptions.value.map((n) => ({ value: n, label: n })),
)

const sizeSelectOptions = computed<SelectOption[]>(() => {
  const out: SelectOption[] = []
  const seen = new Set<string>()
  const cats = settings.value?.size_categories || []
  if (cats.length > 0) {
    for (const cat of cats) {
      for (const sz of cat.sizes || []) {
        if (!sz || seen.has(sz)) continue
        seen.add(sz)
        out.push({ value: sz, label: sz, group: cat.name })
      }
    }
  }
  for (const sz of sizeOptions.value) {
    if (!sz || seen.has(sz)) continue
    seen.add(sz)
    out.push({ value: sz, label: sz, group: cats.length > 0 ? 'Lainnya' : undefined })
  }
  out.push({ value: '__ADD_NEW__', label: '+ Tambah ukuran baru...', isAction: true })
  return out
})

const unitSelectOptions = computed<SelectOption[]>(() => [
  ...unitOptions.value.map((u) => ({ value: u, label: u })),
  { value: '__ADD_NEW__', label: '+ Tambah satuan baru...', isAction: true },
])

const activeUnit = computed(() => (form.satuan || unitOptions.value[0] || 'pcs').trim())

const estimatedStockValue = computed(
  () => Math.max(0, Number(form.harga) || 0) * Math.max(0, Number(form.stok_awal) || 0),
)

const existingItemCodes = computed(() =>
  items.value.filter((it) => it.id !== editingId.value).map((it) => it.kode),
)

const duplicateCodeItem = computed<Item | null>(() => {
  const key = normalizeCodeKey(form.kode)
  if (!key) return null
  return (
    items.value.find((it) => it.id !== editingId.value && normalizeCodeKey(it.kode) === key) || null
  )
})

const duplicateSpecItem = computed<Item | null>(() => {
  const n = form.nama.trim().toLowerCase()
  const u = form.ukuran.trim().toLowerCase()
  const s = activeUnit.value.toLowerCase()
  const sp = form.spesifikasi.trim().toLowerCase()
  if (!n || !u) return null
  return (
    items.value.find(
      (it) =>
        it.id !== editingId.value &&
        it.nama.trim().toLowerCase() === n &&
        (it.spesifikasi || '').trim().toLowerCase() === sp &&
        it.ukuran.trim().toLowerCase() === u &&
        it.satuan.trim().toLowerCase() === s,
    ) || null
  )
})

const recommendedItemCode = computed(() =>
  suggestNextCode(existingItemCodes.value, form.kode, 'BRG-', 3),
)

const isUsingRecommendedCode = computed(
  () =>
    !duplicateCodeItem.value &&
    Boolean(form.kode.trim()) &&
    normalizeCodeKey(form.kode) === normalizeCodeKey(recommendedItemCode.value),
)

function applyRecommendedItemCode() {
  form.kode = recommendedItemCode.value
}

watch(
  () => form.nama,
  (newName) => {
    if (editingId.value || !newName.trim()) return
    const existing = items.value.find((it) => it.nama.trim().toLowerCase() === newName.trim().toLowerCase())
    if (existing && existing.satuan && unitOptions.value.includes(existing.satuan)) {
      form.satuan = existing.satuan
    }
  },
)

const filteredItems = computed(() => {
  const q = search.value.trim().toLowerCase()
  return items.value.filter((it) => {
    const avail = it.available_stock ?? it.stok
    if (onlyLowStock.value && avail > lowStockThreshold.value) return false
    if (!q) return true
    return (
      it.kode.toLowerCase().includes(q) ||
      (it.code_jr_care || '').toLowerCase().includes(q) ||
      it.nama.toLowerCase().includes(q) ||
      (it.spesifikasi || '').toLowerCase().includes(q) ||
      it.ukuran.toLowerCase().includes(q) ||
      it.satuan.toLowerCase().includes(q)
    )
  })
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedItems = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredItems.value.slice(start, start + pageSize.value)
})
watch([search, onlyLowStock], () => {
  currentPage.value = 1
})

async function loadData(silent = false) {
  if (!silent && items.value.length === 0) loading.value = true
  try {
    const [itemsRes, settingsRes] = await Promise.all([api.items.list(), api.settings.get()])
    items.value = itemsRes.items
    settings.value = settingsRes.settings
    for (const key of Object.keys(brokenImgIds)) delete brokenImgIds[key]
    if (detailItem.value) {
      const updatedDetail = items.value.find((x) => x.id === detailItem.value?.id)
      if (updatedDetail) detailItem.value = updatedDetail
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data barang.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(
  () => loadData(true),
  ['items', 'pos', 'stock-in', 'stock-out', 'delivery-notes', 'returns', 'stock-opnames', 'settings'],
)

function openCreate() {
  editingId.value = null
  nameInputMode.value = 'manual'
  form.kode = ''
  form.code_jr_care = ''
  form.nama = ''
  form.spesifikasi = ''
  form.ukuran = sizeOptions.value[0] || ''
  form.satuan = unitOptions.value[0] || 'pcs'
  form.harga = 0
  form.foto = ''
  form.stok_awal = 0
  modalOpen.value = true
}

function openEdit(item: Item, fromDetail = false) {
  editingId.value = item.id
  returnToDetailAfterEdit.value = fromDetail
  if (fromDetail) detailItem.value = null
  const inMaster = itemNameOptions.value.some((n) => n.toLowerCase() === item.nama.toLowerCase())
  nameInputMode.value = inMaster ? 'select' : 'manual'
  form.kode = item.kode
  form.code_jr_care = item.code_jr_care || ''
  form.nama = item.nama
  form.spesifikasi = item.spesifikasi || ''
  form.ukuran = item.ukuran
  form.satuan = item.satuan || unitOptions.value[0] || 'pcs'
  form.harga = item.harga
  form.foto = item.foto || ''
  form.stok_awal = item.stok_awal
  modalOpen.value = true
}

function closeItemModal() {
  const prevId = editingId.value
  const shouldReturn = returnToDetailAfterEdit.value
  modalOpen.value = false
  returnToDetailAfterEdit.value = false
  if (shouldReturn && prevId) {
    const found = items.value.find((x) => x.id === prevId)
    if (found) detailItem.value = found
  }
}

function switchNameMode(mode: 'select' | 'manual') {
  nameInputMode.value = mode
  if (mode === 'select' && itemNameOptions.value.length > 0 && !itemNameOptions.value.includes(form.nama)) {
    form.nama = itemNameOptions.value[0]
  }
}

async function saveInlineOption(kind: 'size' | 'unit') {
  const raw = (kind === 'size' ? newInlineSize.value : newInlineUnit.value).trim()
  if (!raw || !settings.value) return
  savingQuickOption.value = true
  try {
    const nextSizes = [...(settings.value.size_options || [])]
    const nextUnits = [...(settings.value.unit_options || [])]
    if (kind === 'size') {
      if (!nextSizes.some((x) => x.toLowerCase() === raw.toLowerCase())) nextSizes.push(raw)
    } else {
      if (!nextUnits.some((x) => x.toLowerCase() === raw.toLowerCase())) nextUnits.push(raw)
    }
    const res = await api.settings.update({
      store_name: settings.value.store_name,
      store_address: settings.value.store_address,
      store_phone: settings.value.store_phone,
      low_stock_threshold: settings.value.low_stock_threshold,
      latitude: settings.value.latitude,
      longitude: settings.value.longitude,
      size_options: nextSizes,
      unit_options: nextUnits,
      item_name_options: settings.value.item_name_options || [],
    })
    settings.value = res.settings
    if (kind === 'size') {
      form.ukuran = raw
      newInlineSize.value = ''
      addingSize.value = false
      toast.success(`Ukuran "${raw}" ditambahkan ke Pengaturan & langsung dipilih!`)
    } else {
      form.satuan = raw
      newInlineUnit.value = ''
      addingUnit.value = false
      toast.success(`Satuan "${raw}" ditambahkan ke Pengaturan & langsung dipilih!`)
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menambah pilihan baru.')
  } finally {
    savingQuickOption.value = false
  }
}

function onSizeSelectChange(val: string | number) {
  if (String(val) === '__ADD_NEW__') {
    addingSize.value = true
    newInlineSize.value = ''
    form.ukuran = sizeOptions.value[0] || ''
  }
}

function onUnitSelectChange(val: string | number) {
  if (String(val) === '__ADD_NEW__') {
    addingUnit.value = true
    newInlineUnit.value = ''
    form.satuan = unitOptions.value[0] || 'pcs'
  }
}

async function handleFileUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploadingPhoto.value = true
  try {
    const res = await api.media.upload(file)
    form.foto = res.url
    toast.success('Foto barang berhasil diunggah.')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunggah foto.')
  } finally {
    uploadingPhoto.value = false
    input.value = ''
  }
}

async function handleSave() {
  if (!form.nama.trim()) {
    toast.error('Nama barang wajib diisi.')
    return
  }
  if (!form.kode.trim()) {
    toast.error('Kode barang wajib diisi.')
    return
  }
  if (duplicateCodeItem.value) {
    toast.error(
      `Kode barang "${form.kode.trim()}" sudah dipakai oleh ${duplicateCodeItem.value.nama}. Gunakan rekomendasi "${recommendedItemCode.value}".`,
    )
    return
  }
  if (duplicateSpecItem.value) {
    toast.error(
      `Barang "${form.nama.trim()}" ukuran "${form.ukuran.trim()}" (${activeUnit.value}) sudah terdaftar dengan kode "${duplicateSpecItem.value.kode}".`,
    )
    return
  }
  if (!form.ukuran.trim()) {
    toast.error('Ukuran wajib dipilih.')
    return
  }
  saving.value = true
  try {
    if (editingId.value) {
      const res = await api.items.update(editingId.value, {
        kode: form.kode,
        code_jr_care: form.code_jr_care,
        nama: form.nama,
        spesifikasi: form.spesifikasi,
        ukuran: form.ukuran,
        satuan: activeUnit.value,
        harga: Number(form.harga),
        foto: form.foto,
      })
      items.value = items.value.map((x) => (x.id === res.item.id ? res.item : x))
      delete brokenImgIds[res.item.id]
      if (detailItem.value?.id === res.item.id) detailItem.value = res.item
      toast.success(`Data barang "${form.nama}" berhasil diperbarui.`)
    } else {
      const res = await api.items.create({
        kode: form.kode,
        code_jr_care: form.code_jr_care,
        nama: form.nama,
        spesifikasi: form.spesifikasi,
        ukuran: form.ukuran,
        satuan: activeUnit.value,
        harga: Number(form.harga),
        foto: form.foto,
        stok_awal: Number(form.stok_awal),
      })
      items.value = [res.item, ...items.value]
      toast.success(`Barang baru "${form.nama}" (${form.stok_awal} ${activeUnit.value}) berhasil ditambahkan.`)
    }

    const cleanName = form.nama.trim()
    const currentSettings = settings.value
    modalOpen.value = false
    markSynced()

    if (
      currentSettings &&
      cleanName &&
      !(currentSettings.item_name_options || []).some((n) => n.toLowerCase() === cleanName.toLowerCase())
    ) {
      const nextNames = [...(currentSettings.item_name_options || []), cleanName]
      settings.value = { ...currentSettings, item_name_options: nextNames }
      void api.settings
        .update({
          store_name: currentSettings.store_name,
          store_address: currentSettings.store_address,
          store_phone: currentSettings.store_phone,
          low_stock_threshold: currentSettings.low_stock_threshold,
          latitude: currentSettings.latitude,
          longitude: currentSettings.longitude,
          size_options: currentSettings.size_options || [],
          unit_options: currentSettings.unit_options || [],
          item_name_options: nextNames,
        })
        .then((sRes) => {
          settings.value = sRes.settings
          markSynced()
        })
        .catch(() => {})
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data barang.')
  } finally {
    saving.value = false
  }
}

async function toggleItemActive(item: Item) {
  try {
    const nextActive = item.is_active === false
    const res = await api.items.toggleStatus(item.id, nextActive)
    items.value = items.value.map((x) => (x.id === res.item.id ? res.item : x))
    markSynced()
    toast.success(`Barang "${item.nama}" ${nextActive ? 'diaktifkan kembali' : 'dinonaktifkan'}.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah status barang.')
  }
}

async function confirmDelete() {
  if (!deleteTarget.value) return
  const target = deleteTarget.value
  deleting.value = true
  try {
    await api.items.delete(target.id)
    items.value = items.value.filter((x) => x.id !== target.id)
    if (detailItem.value?.id === target.id) detailItem.value = null
    toast.success(`Barang "${target.nama}" berhasil dihapus.`)
    deleteTarget.value = null
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus barang.')
  } finally {
    deleting.value = false
  }
}

async function openPdfModal() {
  pdfModalOpen.value = true
  pdfLoading.value = true

  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  pdfFilter.dateFrom = `${y}-${m}-01`
  pdfFilter.dateTo = todayISO()
  pdfFilter.selectedNames = []
  pdfFilter.includeDetails = true
  try {
    const [inRes, outRes] = await Promise.all([api.stockIn.list(), api.stockOut.list()])
    allStockIn.value = inRes.records
    allStockOut.value = outRes.records
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat riwayat mutasi barang.')
  } finally {
    pdfLoading.value = false
  }
}

function togglePdfName(name: string) {
  const idx = pdfFilter.selectedNames.indexOf(name)
  if (idx >= 0) pdfFilter.selectedNames.splice(idx, 1)
  else pdfFilter.selectedNames.push(name)
}

function setPdfDatePreset(preset: 'today' | '7d' | 'month' | 'all') {
  const today = todayISO()
  if (preset === 'all') {
    pdfFilter.dateFrom = ''
    pdfFilter.dateTo = ''
    return
  }
  if (preset === 'today') {
    pdfFilter.dateFrom = today
    pdfFilter.dateTo = today
    return
  }
  if (preset === '7d') {
    const d = new Date()
    d.setDate(d.getDate() - 6)
    pdfFilter.dateFrom = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    pdfFilter.dateTo = today
    return
  }
  const now = new Date()
  pdfFilter.dateFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  pdfFilter.dateTo = today
}

function handleDownloadPdf() {
  if (pdfMatchedItems.value.length === 0) {
    toast.error('Tidak ada barang yang cocok dengan filter.')
    return
  }
  downloadStockMovementReportPdf({
    items: pdfMatchedItems.value,
    stockIn: pdfMatchedStockIn.value,
    stockOut: pdfMatchedStockOut.value,
    settings: settings.value,
    dateFrom: pdfFilter.dateFrom,
    dateTo: pdfFilter.dateTo,
    selectedNames: [...pdfFilter.selectedNames],
    includeDetails: pdfFilter.includeDetails,
  })
  toast.success('Laporan Stok & Mutasi (PDF) berhasil diunduh.')
}

function handleDownloadCsv() {
  if (pdfMatchedItems.value.length === 0) return
  const inMap = new Map<string, number>()
  for (const r of pdfMatchedStockIn.value) inMap.set(r.item_id, (inMap.get(r.item_id) ?? 0) + r.jumlah)
  const outMap = new Map<string, number>()
  for (const r of pdfMatchedStockOut.value) outMap.set(r.item_id, (outMap.get(r.item_id) ?? 0) + r.jumlah)
  exportStockMovementCsv(
    pdfMatchedItems.value.map((item) => ({
      item,
      masukPeriode: inMap.get(item.id) ?? 0,
      keluarPeriode: outMap.get(item.id) ?? 0,
    })),
    pdfFilter.dateFrom,
    pdfFilter.dateTo,
  )
  toast.success('Laporan Stok & Mutasi (Excel/CSV) berhasil diunduh.')
}

onMounted(loadData)
</script>

<template>
  <div class="desktop-table-page">
    <div class="precision-toolbar">
      <div class="precision-toolbar-left">
        <div class="input-icon-wrap precision-search-box">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            :placeholder="isEn ? 'Search code, JR Care code, item name, size...' : 'Cari kode, Kode JR Care, nama barang, atau ukuran...'"
          />
        </div>
        <label class="precision-check-pill" :class="{ active: onlyLowStock }">
          <input v-model="onlyLowStock" type="checkbox" />
          <span>{{ isEn ? 'Low stock' : 'Stok menipis' }} (&le; {{ lowStockThreshold }})</span>
        </label>
      </div>

      <div class="precision-toolbar-right">
        <div class="precision-tabs-inline">
          <button type="button" class="tab-btn" :class="{ active: viewMode === 'table' }" @click="viewMode = 'table'">
            <List :size="15" />
            {{ isEn ? 'Table' : 'Tabel' }}
          </button>
          <button type="button" class="tab-btn" :class="{ active: viewMode === 'gallery' }" @click="viewMode = 'gallery'">
            <LayoutGrid :size="15" />
            {{ isEn ? 'Photo Gallery' : 'Galeri Foto' }}
          </button>
        </div>
        <button type="button" class="btn btn-secondary" :disabled="items.length === 0" @click="openPdfModal">
          <FileDown :size="16" />
          {{ isEn ? 'PDF Report' : 'Laporan PDF' }}
        </button>
        <button type="button" class="btn btn-primary" @click="openCreate">
          <Plus :size="16" />
          {{ dict.settings.addItemBtn }}
        </button>
      </div>
    </div>

    <div v-if="viewMode === 'table'" class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredItems.length > 0" class="table precision-table">
          <thead>
            <tr>
              <th class="text-left" style="min-width: 210px">{{ isEn ? 'Photo & Item Name' : 'Foto & Nama Barang' }}</th>
              <th class="text-center">{{ dict.common.jrCareCode }}</th>
              <th class="text-center">{{ dict.common.itemCode }}</th>
              <th class="text-center">{{ dict.common.size }}</th>
              <th class="text-center">{{ dict.common.unit }}</th>
              <th class="text-center">{{ dict.common.unitPrice }}</th>
              <th class="text-center">{{ dict.common.onHand }}</th>
              <th class="text-center">{{ dict.common.reserved }}</th>
              <th class="text-center">{{ dict.common.available }}</th>
              <th class="text-center" style="min-width: 164px">{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in paginatedItems" :key="item.id" :style="item.is_active === false ? 'opacity: 0.62' : ''">
              <td class="text-left">
                <div class="item-cell">
                  <div
                    class="item-thumb"
                    :class="{ clickable: hasValidPhoto(item) }"
                    @click="hasValidPhoto(item) ? (previewItem = item) : undefined"
                  >
                    <img
                      v-if="hasValidPhoto(item)"
                      :src="resolveMediaUrl(item.foto)"
                      :alt="item.nama"
                      decoding="async"
                      @error="brokenImgIds[item.id] = true"
                    />
                    <ImageIcon v-else :size="18" />
                  </div>
                  <div>
                    <div class="font-bold cell-ellipsis" :title="item.nama">
                      {{ item.nama }}
                      <span v-if="item.is_active === false" class="badge badge-danger" style="margin-left: 5px; font-size: 10px">
                        {{ dict.common.inactive }}
                      </span>
                    </div>
                    <div class="text-xs text-muted">
                      {{ item.spesifikasi || (hasValidPhoto(item) ? (isEn ? 'Click photo to enlarge' : 'Klik foto untuk perbesar') : (isEn ? 'No specification' : 'Belum ada spesifikasi')) }}
                    </div>
                  </div>
                </div>
              </td>
              <td class="text-center col-nowrap">
                <code v-if="item.code_jr_care" class="code-chip" style="background: #eef6ff; color: #1d4ed8">
                  {{ item.code_jr_care }}
                </code>
                <span v-else class="text-xs text-muted">-</span>
              </td>
              <td class="text-center col-nowrap"><code class="code-chip">{{ item.kode }}</code></td>
              <td class="text-center col-nowrap"><span class="badge badge-neutral">{{ item.ukuran }}</span></td>
              <td class="text-center font-semibold col-nowrap">{{ item.satuan }}</td>
              <td class="text-center num font-bold col-nowrap">
                {{ formatRupiah(item.harga) }}<span class="text-xs text-muted font-semibold">/{{ item.satuan }}</span>
              </td>
              <td class="text-center num col-nowrap">
                <span class="font-bold">{{ item.available_stock ?? item.stok }} {{ item.satuan }}</span>
              </td>
              <td class="text-center num col-nowrap">
                <span v-if="(item.reserved_stock || 0) > 0" class="badge badge-warning">
                  {{ item.reserved_stock || 0 }} {{ item.satuan }}
                </span>
                <span v-else class="text-muted">0 {{ item.satuan }}</span>
              </td>
              <td class="text-center num col-nowrap">
                <span
                  class="badge"
                  :class="(item.available_stock ?? item.stok) <= lowStockThreshold ? 'badge-danger' : 'badge-success'"
                >
                  {{ item.available_stock ?? item.stok }} {{ item.satuan }}
                </span>
              </td>
              <td class="text-center col-nowrap">
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    title="Lihat detail barang"
                    @click="detailItem = item"
                  >
                    <Eye :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Edit barang"
                    @click="openEdit(item)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-icon"
                    :class="item.is_active === false ? 'btn-outline-brand' : 'btn-warning-outline'"
                    :title="item.is_active === false ? 'Aktifkan barang' : 'Nonaktifkan barang'"
                    @click="toggleItemActive(item)"
                  >
                    <Power :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus barang"
                    @click="deleteTarget = item"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat data barang...</div>
        <div v-else class="empty-state">Belum ada barang ditemukan. Klik "Tambah Barang" untuk memulai.</div>
      </div>
      <PaginationBar
        v-if="!loading && filteredItems.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredItems.length"
        item-label="barang"
      />
    </div>

    <div v-else class="gallery-scroll-wrap">
      <div v-if="loading" class="card card-body text-muted">Memuat katalog barang...</div>
      <div v-else-if="filteredItems.length === 0" class="card empty-state">Tidak ada barang ditemukan.</div>
      <template v-else>
        <div class="gallery-scroll-area">
          <div class="items-gallery-grid">
            <article v-for="item in paginatedItems" :key="item.id" class="item-product-card">
          <div class="item-product-media" @click="hasValidPhoto(item) ? (previewItem = item) : openEdit(item)">
            <img
              v-if="hasValidPhoto(item)"
              :src="resolveMediaUrl(item.foto)"
              :alt="item.nama"
              loading="lazy"
              decoding="async"
              @error="brokenImgIds[item.id] = true"
            />
            <div v-else style="display: flex; flex-direction: column; align-items: center; gap: 6px">
              <ImageIcon :size="30" />
              <span class="text-xs">Belum ada foto</span>
            </div>
            <span
              class="badge"
              :class="(item.available_stock ?? item.stok) <= lowStockThreshold ? 'badge-danger' : 'badge-success'"
              style="position: absolute; top: 10px; right: 10px"
            >
              Available: {{ item.available_stock ?? item.stok }} {{ item.satuan }}
            </span>
          </div>
          <div class="item-product-body">
            <div>
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
                <span class="font-bold" style="font-size: 15px">{{ item.nama }}</span>
                <code v-if="item.code_jr_care" class="code-chip" style="background: #eef6ff; color: #1d4ed8; font-size: 11px">
                  {{ item.code_jr_care }}
                </code>
              </div>
              <div class="text-xs text-muted" style="margin-top: 3px">
                <code>{{ item.kode }}</code> &bull; {{ dict.common.size }} <strong>{{ item.ukuran }}</strong>
              </div>
            </div>
            <div class="font-bold num text-brand" style="font-size: 16px; margin-top: 4px">
              {{ formatRupiah(item.harga) }} <span class="text-xs text-muted font-semibold">/ {{ item.satuan }}</span>
            </div>
            <div style="display: flex; gap: 6px; margin-top: auto; padding-top: 10px; border-top: 1px solid #f0f1ed">
              <button
                type="button"
                class="btn btn-secondary btn-sm btn-icon"
                title="Lihat detail"
                @click="detailItem = item"
              >
                <Eye :size="14" />
              </button>
              <button type="button" class="btn btn-outline-brand btn-sm" style="flex: 1" @click="openEdit(item)">
                <Pencil :size="14" />
                Ubah
              </button>
              <button
                type="button"
                class="btn btn-danger-outline btn-sm btn-icon"
                title="Hapus"
                @click="deleteTarget = item"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>
        </article>
          </div>
        </div>
        <PaginationBar
          v-model:page="currentPage"
          v-model:page-size="pageSize"
          :total="filteredItems.length"
          item-label="barang"
          class="pagination-bar-standalone"
        />
      </template>
    </div>

    <ModalDialog
      :open="modalOpen"
      :title="editingId ? 'Ubah Data Barang' : 'Tambah Barang Baru'"
      :subtitle="
        editingId
          ? 'Perbarui identitas, ukuran, satuan, harga, atau foto barang'
          : 'Isi identitas, satuan dari pengaturan, harga, stok awal, dan foto barang'
      "
      size="md"
      accent="emerald"
      @close="closeItemModal"
    >
      <template #icon>
        <Package :size="20" />
      </template>

      <form id="item-form" @submit.prevent="handleSave">

        <div class="photo-upload-card">
          <div class="photo-upload-preview">
            <img v-if="form.foto" :src="resolveMediaUrl(form.foto)" :alt="form.nama || 'Preview'" />
            <ImageIcon v-else :size="26" />
          </div>

          <div class="photo-upload-meta">
            <div class="photo-upload-title">Foto Barang (Unggah File)</div>
            <div class="photo-upload-desc">
              {{ form.foto ? 'Foto tersimpan dan akan tampil di halaman Data Barang.' : 'Format JPG, PNG, WebP (maks. 5 MB). Opsional.' }}
            </div>
          </div>

          <div class="photo-upload-actions">
            <label class="btn btn-outline-brand btn-sm" style="cursor: pointer">
              <Upload :size="14" />
              {{ uploadingPhoto ? 'Mengunggah...' : form.foto ? 'Ganti Foto' : 'Unggah Foto' }}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                style="display: none"
                :disabled="uploadingPhoto"
                @change="handleFileUpload"
              />
            </label>
            <button
              v-if="form.foto"
              type="button"
              class="btn btn-danger-outline btn-sm btn-icon"
              title="Hapus foto"
              @click="form.foto = ''"
            >
              <Trash2 :size="14" />
            </button>
          </div>
        </div>

        <h4 class="modal-section-heading">Identitas Barang</h4>

        <div class="form-grid" style="margin-bottom: 8px">
          <div class="form-group">
            <label class="form-label">{{ dict.common.itemName }} <span class="req">*</span></label>
            <input
              v-model="form.nama"
              type="text"
              class="input"
              placeholder="Mis. K. Wire 1,6 mm / Plat Hitam"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label">{{ dict.common.jrCareCode }}</label>
            <input
              v-model="form.code_jr_care"
              type="text"
              class="input"
              placeholder="Mis. JRC-KW-16 / 12345"
            />
          </div>

          <div class="form-group">
            <label class="form-label">{{ dict.common.itemCode }} <span class="req">*</span></label>
            <input
              v-model="form.kode"
              type="text"
              class="input"
              :class="{ 'input-code-conflict': Boolean(duplicateCodeItem) }"
              :placeholder="`Mis. ${recommendedItemCode}`"
              required
            />
            <div v-if="duplicateCodeItem" class="code-feedback-box danger">
              <div class="code-feedback-head">
                <AlertTriangle :size="14" style="flex-shrink: 0; margin-top: 1px" />
                <span>
                  Kode <strong>{{ form.kode.trim() }}</strong> sudah digunakan oleh
                  <strong>{{ duplicateCodeItem.nama }} ({{ duplicateCodeItem.ukuran }})</strong>.
                </span>
              </div>
              <div class="code-suggest-row">
                <span>Rekomendasi kode tersedia:</span>
                <button type="button" class="code-suggest-btn" @click="applyRecommendedItemCode">
                  <CheckCircle2 :size="13" />
                  Pakai {{ recommendedItemCode }}
                </button>
              </div>
            </div>
            <div v-else-if="!editingId || !form.kode.trim()" class="code-feedback-box suggest">
              <span>
                {{ isEn ? 'Recommended code:' : 'Rekomendasi kode:' }}
                <strong>{{ recommendedItemCode }}</strong>
              </span>
              <span
                v-if="isUsingRecommendedCode"
                class="badge badge-success"
                style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px"
              >
                <CheckCircle2 :size="12" />
                {{ isEn ? 'Selected' : 'Dipakai' }}
              </span>
              <button v-else type="button" class="code-suggest-btn" @click="applyRecommendedItemCode">
                {{ isEn ? 'Use' : 'Pakai' }} {{ recommendedItemCode }}
              </button>
            </div>
          </div>

          <div class="form-group">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px">
              <label class="form-label">{{ dict.common.size }} <span class="req">*</span></label>
              <button
                type="button"
                class="text-xs text-brand font-bold"
                style="background: none; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; padding: 0"
                @click="addingSize = !addingSize"
              >
                <Plus :size="12" />
                {{ addingSize ? dict.common.close : (isEn ? 'Add New' : 'Tambah Baru') }}
              </button>
            </div>
            <SearchableSelect
              v-model="form.ukuran"
              :options="sizeSelectOptions"
              placeholder="-- Pilih ukuran --"
              search-placeholder="Cari ukuran..."
              required
              @change="onSizeSelectChange"
            />
            <div v-if="addingSize" class="inline-add-box">
              <input
                v-model="newInlineSize"
                type="text"
                class="input input-sm"
                placeholder="Ketik ukuran baru (mis. 4mm)"
                @keydown.enter.prevent="saveInlineOption('size')"
              />
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="savingQuickOption || !newInlineSize.trim()"
                @click="saveInlineOption('size')"
              >
                {{ dict.common.save }}
              </button>
            </div>
          </div>

          <div class="form-group full">
            <label class="form-label">{{ dict.common.spec }} ({{ isEn ? 'Optional' : 'Opsional' }})</label>
            <input
              v-model="form.spesifikasi"
              type="text"
              class="input"
              placeholder="Mis. Stainless Steel 316L / Steril"
            />
          </div>
        </div>

        <div v-if="duplicateSpecItem" class="alert alert-danger" style="margin-bottom: 12px">
          <AlertTriangle :size="15" style="flex-shrink: 0" />
          <span>
            Duplikasi terdeteksi: <strong>{{ form.nama }}</strong> ukuran <strong>{{ form.ukuran }}</strong> ({{ activeUnit }})
            dengan spesifikasi yang sama sudah terdaftar dengan kode <code>{{ duplicateSpecItem.kode }}</code>.
          </span>
        </div>

        <div class="form-hint" style="margin-bottom: 18px">
          <Info :size="13" />
          Kombinasi kode dan ukuran harus unik. Ukuran/satuan baru yang ditambahkan langsung tersimpan ke Pengaturan.
        </div>

        <h4 class="modal-section-heading">Satuan, Harga &amp; Stok</h4>

        <div :class="editingId ? 'form-grid' : 'form-grid-3'">
          <div class="form-group">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px">
              <label class="form-label">Satuan <span class="req">*</span></label>
              <button
                type="button"
                class="text-xs text-brand font-bold"
                style="background: none; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; padding: 0"
                @click="addingUnit = !addingUnit"
              >
                <Plus :size="12" />
                {{ addingUnit ? 'Tutup' : 'Tambah Baru' }}
              </button>
            </div>
            <SearchableSelect
              v-model="form.satuan"
              :options="unitSelectOptions"
              placeholder="-- Pilih satuan --"
              search-placeholder="Cari satuan..."
              required
              @change="onUnitSelectChange"
            />
            <div v-if="addingUnit" class="inline-add-box">
              <input
                v-model="newInlineUnit"
                type="text"
                class="input input-sm"
                placeholder="Mis. pc, roll, ikat"
                @keydown.enter.prevent="saveInlineOption('unit')"
              />
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="savingQuickOption || !newInlineUnit.trim()"
                @click="saveInlineOption('unit')"
              >
                Simpan
              </button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Harga Satuan <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <span class="input-addon left">Rp.</span>
              <FormattedNumberInput v-model="form.harga" :min="0" class="num" required />
              <span class="input-addon">/{{ activeUnit }}</span>
            </div>
          </div>

          <div v-if="!editingId" class="form-group">
            <label class="form-label">Stok Awal <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <FormattedNumberInput v-model="form.stok_awal" :min="0" plain class="num" required />
              <span class="input-addon">{{ activeUnit }}</span>
            </div>
          </div>
        </div>

        <div class="unit-live-preview">
          <div>
            <strong>{{ form.nama || 'Barang Baru' }}</strong>
            <span v-if="form.ukuran"> ({{ form.ukuran }})</span>
            <span v-if="!editingId"> &bull; Stok awal: <strong class="num">{{ Number(form.stok_awal) || 0 }} {{ activeUnit }}</strong></span>
          </div>
          <div class="num font-bold">
            {{ formatRupiah(Number(form.harga) || 0) }} / {{ activeUnit }}
            <span v-if="!editingId && estimatedStockValue > 0" class="text-xs" style="opacity: 0.85">
              (Total {{ formatRupiah(estimatedStockValue) }})
            </span>
          </div>
        </div>

        <div class="alert alert-info" style="margin-top: 12px; margin-bottom: 0">
          <Info :size="15" style="flex-shrink: 0; margin-top: 2px" />
          <span>Perubahan harga hanya berlaku untuk pesanan / PO baru. Penyesuaian stok berikutnya lewat Barang Masuk, Keluar, atau SO.</span>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeItemModal">Batal</button>
        <button
          type="submit"
          form="item-form"
          class="btn btn-primary"
          :disabled="saving || uploadingPhoto || Boolean(duplicateCodeItem) || Boolean(duplicateSpecItem)"
        >
          {{ saving ? 'Menyimpan...' : 'Simpan Barang' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="Boolean(detailItem)"
      :title="detailItem ? `${detailItem.nama} (${detailItem.ukuran})` : 'Detail Barang'"
      :subtitle="detailItem ? `Kode: ${detailItem.kode} • Satuan: ${detailItem.satuan}` : ''"
      size="md"
      accent="emerald"
      @close="detailItem = null"
    >
      <template #icon>
        <Eye :size="18" />
      </template>

      <div v-if="detailItem" style="display: flex; flex-direction: column; gap: 16px">
        <div style="display: flex; align-items: center; gap: 16px; flex-wrap: wrap">
          <button
            v-if="detailItem.foto"
            type="button"
            class="thumb-btn thumb-lg"
            title="Klik untuk perbesar foto"
            @click="previewItem = detailItem"
          >
            <img :src="detailItem.foto" :alt="detailItem.nama" />
          </button>
          <div v-else class="thumb-empty thumb-lg">
            <ImageIcon :size="28" />
          </div>
          <div style="flex: 1; min-width: 180px">
            <div style="font-size: 18px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <span>{{ detailItem.nama }}</span>
              <code v-if="detailItem.code_jr_care" class="code-chip" style="background: #eef6ff; color: #1d4ed8; font-size: 12px">
                {{ dict.common.jrCareCode }}: {{ detailItem.code_jr_care }}
              </code>
            </div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px">
              <code>{{ detailItem.kode }}</code>
              <span class="badge badge-neutral">{{ dict.common.size }} {{ detailItem.ukuran }}</span>
              <span
                class="badge"
                :class="detailItem.stok <= lowStockThreshold ? 'badge-danger' : 'badge-success'"
              >
                {{ detailItem.stok <= lowStockThreshold ? 'Stok Menipis' : 'Stok Aman' }}
              </span>
            </div>
            <div v-if="detailItem.foto" class="text-xs text-muted" style="margin-top: 6px">
              Klik foto di kiri untuk melihat ukuran penuh.
            </div>
          </div>
        </div>

        <div class="detail-kv-grid">
          <div class="detail-kv-box">
            <div class="detail-kv-label">{{ dict.common.onHand }}</div>
            <div class="detail-kv-value num">{{ detailItem.available_stock ?? detailItem.stok }} {{ detailItem.satuan }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">{{ dict.common.reserved }}</div>
            <div class="detail-kv-value num" style="color: #b45309">{{ detailItem.reserved_stock || 0 }} {{ detailItem.satuan }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">{{ dict.common.available }}</div>
            <div class="detail-kv-value num text-brand">{{ detailItem.available_stock ?? detailItem.stok }} {{ detailItem.satuan }}</div>
          </div>
          <div class="detail-kv-box">
            <div class="detail-kv-label">{{ dict.common.unitPrice }}</div>
            <div class="detail-kv-value num">{{ formatRupiah(detailItem.harga) }} / {{ detailItem.satuan }}</div>
          </div>
        </div>

        <div class="text-xs text-muted">
          Terakhir diperbarui: <strong>{{ formatDateTimeID(detailItem.updated_at || detailItem.created_at) }}</strong>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailItem = null">Tutup</button>
        <button
          v-if="detailItem"
          type="button"
          class="btn btn-outline-brand"
          @click="openEdit(detailItem, true)"
        >
          <Pencil :size="14" />
          Edit Barang
        </button>
      </template>
    </ModalDialog>

    <PhotoLightbox
      :open="Boolean(previewItem?.foto)"
      :src="previewItem?.foto || ''"
      :title="previewItem ? `${previewItem.nama} (${previewItem.ukuran})` : ''"
      :subtitle="previewItem ? `Kode: ${previewItem.kode} • ${formatRupiah(previewItem.harga)} / ${previewItem.satuan}` : ''"
      @close="previewItem = null"
    />

    <ModalDialog
      :open="pdfModalOpen"
      title="Unduh Laporan Stok & Mutasi Barang"
      subtitle="Filter berdasarkan Nama Barang dan Rentang Tanggal — menarik Barang Masuk, Barang Keluar, serta Stok Saat Ini"
      size="lg"
      :icon="FileDown"
      accent="emerald"
      @close="pdfModalOpen = false"
    >
      <div v-if="pdfLoading" class="empty-state">Menyiapkan data mutasi barang masuk &amp; keluar...</div>
      <template v-else>

        <div class="section-card order-theme">
          <div class="section-card-head">
            <h4 class="section-card-title">
              <Filter :size="15" />
              1. Filter Nama Barang
            </h4>
            <button
              v-if="pdfFilter.selectedNames.length > 0"
              type="button"
              class="btn btn-ghost btn-sm"
              @click="pdfFilter.selectedNames = []"
            >
              Reset (Semua Barang)
            </button>
          </div>
          <div class="section-card-body">
            <div class="chip-list" style="margin-top: 0">
              <button
                type="button"
                class="btn btn-sm"
                :class="pdfFilter.selectedNames.length === 0 ? 'btn-primary' : 'btn-secondary'"
                @click="pdfFilter.selectedNames = []"
              >
                Semua Nama Barang ({{ uniqueItemNames.length }})
              </button>
              <button
                v-for="nm in uniqueItemNames"
                :key="nm"
                type="button"
                class="btn btn-sm"
                :class="pdfFilter.selectedNames.includes(nm) ? 'btn-primary' : 'btn-secondary'"
                @click="togglePdfName(nm)"
              >
                {{ nm }}
              </button>
            </div>
          </div>
        </div>

        <div class="section-card recipe-theme">
          <div class="section-card-head">
            <h4 class="section-card-title">
              <Calendar :size="15" />
              2. Rentang Tanggal Barang Masuk &amp; Keluar
            </h4>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <button type="button" class="btn btn-secondary btn-sm" @click="setPdfDatePreset('today')">Hari Ini</button>
              <button type="button" class="btn btn-secondary btn-sm" @click="setPdfDatePreset('7d')">7 Hari</button>
              <button type="button" class="btn btn-secondary btn-sm" @click="setPdfDatePreset('month')">Bulan Ini</button>
              <button type="button" class="btn btn-secondary btn-sm" @click="setPdfDatePreset('all')">Semua Tanggal</button>
            </div>
          </div>
          <div class="section-card-body">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Dari Tanggal</label>
                <input v-model="pdfFilter.dateFrom" type="date" class="input" />
              </div>
              <div class="form-group">
                <label class="form-label">Sampai Tanggal</label>
                <input v-model="pdfFilter.dateTo" type="date" class="input" />
              </div>
            </div>
            <label
              style="
                display: inline-flex;
                align-items: center;
                gap: 8px;
                margin-top: 12px;
                font-size: 13px;
                font-weight: 600;
                cursor: pointer;
              "
            >
              <input v-model="pdfFilter.includeDetails" type="checkbox" />
              Sertakan tabel rincian transaksi Barang Masuk &amp; Barang Keluar pada periode terpilih
            </label>
          </div>
        </div>

        <div class="summary-strip" style="background: #ffffff">
          <div>
            <div class="summary-cell-label">Barang Terpilih</div>
            <div class="summary-cell-val">{{ pdfMatchedItems.length }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Masuk (Periode)</div>
            <div class="summary-cell-val text-success" style="font-size: 15px">+{{ pdfMasukSummary }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Keluar (Periode)</div>
            <div class="summary-cell-val text-danger" style="font-size: 15px">-{{ pdfKeluarSummary }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Stok Sampai Saat Ini</div>
            <div class="summary-cell-val text-brand" style="font-size: 15px">{{ pdfStokNowSummary }}</div>
          </div>
        </div>
      </template>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="pdfModalOpen = false">Tutup</button>
        <button
          type="button"
          class="btn btn-outline-brand"
          :disabled="pdfLoading || pdfMatchedItems.length === 0"
          @click="handleDownloadCsv"
        >
          <FileSpreadsheet :size="15" />
          Unduh Excel (CSV)
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="pdfLoading || pdfMatchedItems.length === 0"
          @click="handleDownloadPdf"
        >
          <FileDown :size="16" />
          Unduh Laporan PDF
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(deleteTarget)"
      title="Hapus Data Barang"
      :message="
        deleteTarget
          ? `Anda yakin ingin menghapus barang '${deleteTarget.nama} (${deleteTarget.ukuran})' [${deleteTarget.kode}]? Tindakan ini tidak dapat dibatalkan.`
          : ''
      "
      confirm-text="Ya, Hapus Barang"
      variant="danger"
      :loading="deleting"
      @confirm="confirmDelete"
      @close="deleteTarget = null"
    />
  </div>
</template>
