<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileCheck2,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
} from 'lucide-vue-next'
import type {
  AppSettings,
  CustomerRecord,
  Item,
  LinkedDeleteItem,
  POOperationalStatus,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
} from '@shared/types'
import { api, extractCascadeDeleteItems } from '@/lib/api'
import { formatDateID, formatRupiah, todayISO } from '@/lib/format'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useI18n } from '@/composables/useI18n'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import CascadeDeleteModal from '@/components/CascadeDeleteModal.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

interface POLineDraft {
  item_id: string
  qty: number | ''
  unit_price: number
}

const router = useRouter()
const toast = useToast()
const { dict, isEn } = useI18n()

const pos = ref<PurchaseOrderSummary[]>([])
const items = ref<Item[]>([])
const customers = ref<CustomerRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const statusFilter = ref<'all' | POOperationalStatus>('all')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const createModalOpen = ref(false)
const createSaving = ref(false)
const duplicateAlert = ref('')
const highlightedLineIdx = ref<number | null>(null)
const createForm = reactive({
  customer_id: '',
  patient_name: '',
  is_jr_care: false,
  order_date: todayISO(),
  delivery_date: todayISO(),
  delivery_address: '',
  pph_percent: 2,
  notes: '',
  stock_deducted: false,
  lines: [{ item_id: '', qty: '', unit_price: 0 }] as POLineDraft[],
})

const detailModalOpen = ref(false)
const detailLoading = ref(false)
const activePo = ref<PurchaseOrderDetail | null>(null)
const actionBusy = ref(false)

const editModalOpen = ref(false)
const editSaving = ref(false)
const editTargetPo = ref<PurchaseOrderDetail | null>(null)
const editForm = reactive({
  customer_id: '',
  patient_name: '',
  is_jr_care: false,
  order_date: todayISO(),
  delivery_date: '',
  pph_percent: 2,
  notes: '',
  deleted_item_ids: [] as string[],
  items: [] as Array<{
    id: string
    item_id: string
    kode_barang: string
    code_jr_care?: string
    nama_barang: string
    ukuran: string
    satuan: string
    qty: number
    dispatched_qty: number
    unit_price: number
  }>,
})

const editSubtotal = computed(() =>
  editForm.items.reduce((s, l) => s + Math.max(0, Number(l.qty) || 0) * Math.max(0, Number(l.unit_price) || 0), 0),
)
const editPphAmount = computed(() =>
  Math.round((editSubtotal.value * Math.max(0, Number(editForm.pph_percent) || 0)) / 100),
)
const editGrandTotal = computed(() => editSubtotal.value + editPphAmount.value)

const cancelTargetPo = ref<PurchaseOrderSummary | PurchaseOrderDetail | null>(null)
const cancellingPo = ref(false)
const deleteTargetPo = ref<PurchaseOrderSummary | PurchaseOrderDetail | null>(null)
const deletingPo = ref(false)
const cascadeDeleteState = ref<{
  target: PurchaseOrderSummary | PurchaseOrderDetail
  linkedItems: LinkedDeleteItem[]
} | null>(null)
const confirmDispatchPo = ref<PurchaseOrderDetail | null>(null)
const dispatchingPo = ref(false)

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))
const activeItems = computed(() => items.value.filter((i) => i.is_active !== false))
const activeCustomers = computed(() => customers.value.filter((c) => c.is_active !== false))

const customerSelectOptions = computed(() =>
  activeCustomers.value.map((c) => ({
    value: c.id,
    label: c.name,
    sublabel: c.address || c.phone || 'Customer terdaftar',
  })),
)

const itemSelectOptions = computed(() =>
  activeItems.value.map((it) => ({
    value: it.id,
    label: `${it.kode}${it.code_jr_care ? ' / ' + it.code_jr_care : ''} — ${it.nama} (${it.ukuran})`,
    sublabel: `${formatRupiah(it.harga)}/${it.satuan}${it.spesifikasi ? ' • ' + it.spesifikasi : ''}`,
    badge: `${isEn.value ? 'Avail' : 'Tersedia'} ${it.available_stock ?? it.stok} ${it.satuan}`,
  })),
)

const statusFilterOptions = computed(() => [
  { value: 'all', label: dict.value.po.allStatus },
  { value: 'waiting_procurement', label: dict.value.po.statusWaiting },
  { value: 'partial', label: dict.value.po.statusPartial },
  { value: 'ready', label: dict.value.po.statusReady },
  { value: 'shipped', label: dict.value.po.statusShipped },
  { value: 'cancelled', label: dict.value.po.statusCancelled },
])

function itemComboKey(item: Item): string {
  return `${item.nama.trim().toLowerCase()}::${(item.spesifikasi || '').trim().toLowerCase()}::${item.ukuran.trim().toLowerCase()}`
}

function getAvailablePOItemOptions(rowIdx: number) {
  const takenIds = new Set<string>()
  const takenCombos = new Set<string>()
  for (let i = 0; i < createForm.lines.length; i += 1) {
    if (i === rowIdx) continue
    const id = createForm.lines[i]?.item_id
    if (!id) continue
    takenIds.add(id)
    const picked = itemMap.value.get(id)
    if (picked) takenCombos.add(itemComboKey(picked))
  }
  return itemSelectOptions.value.filter((opt) => {
    const id = String(opt.value)
    if (takenIds.has(id)) return false
    const it = itemMap.value.get(id)
    if (it && takenCombos.has(itemComboKey(it))) return false
    return true
  })
}

const canAddCreateLine = computed(
  () => activeItems.value.length > 0 && createForm.lines.length < activeItems.value.length,
)

function handleLineItemChange(idx: number, nextItemId: string | number) {
  const newId = String(nextItemId || '')
  duplicateAlert.value = ''
  highlightedLineIdx.value = null
  if (!newId) return

  const picked = itemMap.value.get(newId)
  if (!picked) return

  const pickedKey = itemComboKey(picked)
  const existingIdx = createForm.lines.findIndex((l, i) => {
    if (i === idx || !l.item_id) return false
    if (l.item_id === newId) return true
    const other = itemMap.value.get(l.item_id)
    return Boolean(other && itemComboKey(other) === pickedKey)
  })

  if (existingIdx !== -1) {
    createForm.lines[idx].item_id = ''
    createForm.lines[idx].unit_price = 0
    highlightedLineIdx.value = existingIdx
    duplicateAlert.value = `Barang ${picked.nama} ukuran ${picked.ukuran} sudah ditambahkan pada urutan ke-${existingIdx + 1}. Silakan ubah jumlah pada item tersebut.`
    return
  }

  createForm.lines[idx].unit_price = picked.harga
}

function getLineAvailability(line: POLineDraft) {
  const it = itemMap.value.get(line.item_id)
  if (!it) return null
  const qty = Math.max(0, Number(line.qty) || 0)
  const avail = Math.max(0, it.available_stock ?? it.stok ?? 0)
  const shortage = Math.max(0, qty - avail)
  const status =
    shortage === 0 ? 'Tersedia' : avail > 0 ? 'Sebagian Belum Tersedia' : 'Stok Kosong (Pengadaan)'
  return { onHand: it.stok, reserved: it.reserved_stock || 0, avail, shortage, status, satuan: it.satuan }
}

const createSubtotal = computed(() =>
  createForm.lines.reduce((s, l) => s + Math.max(0, Number(l.qty) || 0) * Math.max(0, Number(l.unit_price) || 0), 0),
)
const createPphAmount = computed(() =>
  Math.round((createSubtotal.value * Math.max(0, Number(createForm.pph_percent) || 0)) / 100),
)
const createGrandTotal = computed(() => createSubtotal.value + createPphAmount.value)
const createHasShortage = computed(() =>
  createForm.lines.some((l) => {
    const av = getLineAvailability(l)
    return Boolean(av && av.shortage > 0)
  }),
)

watch(
  () => createForm.customer_id,
  (cid) => {
    const cust = customers.value.find((c) => c.id === cid)
    if (cust) createForm.delivery_address = cust.address || ''
  },
)

const filteredPOs = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = pos.value.filter((po) => {
    if (statusFilter.value !== 'all' && (po.po_status || 'pending') !== statusFilter.value) return false
    if (!q) return true
    return (
      po.po_number.toLowerCase().includes(q) ||
      po.customer_name.toLowerCase().includes(q) ||
      (po.patient_name || '').toLowerCase().includes(q) ||
      (po.notes || '').toLowerCase().includes(q)
    )
  })
  return [...list].sort((a, b) => {
    const da = a.order_date || ''
    const db = b.order_date || ''
    const cmp = da.localeCompare(db) || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedPOs = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredPOs.value.slice(start, start + pageSize.value)
})
watch([search, statusFilter, dateSortDir], () => {
  currentPage.value = 1
})

async function loadAll(silent = false) {
  if (!silent && pos.value.length === 0) loading.value = true
  try {
    const [posRes, itemsRes, custRes, setRes] = await Promise.all([
      api.pos.list(),
      api.items.list(),
      api.customers.list(),
      api.settings.get(),
    ])
    pos.value = posRes.pos
    items.value = itemsRes.items
    customers.value = custRes.customers
    settings.value = setRes.settings
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data PO.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['pos', 'items', 'customers', 'delivery-notes', 'settings'])

function openCreateModal() {
  if (activeCustomers.value.length === 0) {
    toast.error('Tambahkan minimal 1 Customer di menu Pengaturan → Master Customer terlebih dahulu.')
    return
  }
  duplicateAlert.value = ''
  highlightedLineIdx.value = null
  const firstCust = activeCustomers.value[0]
  createForm.customer_id = firstCust?.id || ''
  createForm.delivery_address = firstCust?.address || ''
  createForm.patient_name = ''
  createForm.is_jr_care = false
  createForm.order_date = todayISO()
  createForm.delivery_date = todayISO()
  createForm.pph_percent = settings.value?.default_pph_percent ?? 2
  createForm.notes = ''
  createForm.stock_deducted = false
  createForm.lines = [{ item_id: '', qty: '', unit_price: 0 }]
  createModalOpen.value = true
}

function addCreateLine() {
  duplicateAlert.value = ''
  createForm.lines.push({ item_id: '', qty: '', unit_price: 0 })
}

function removeCreateLine(idx: number) {
  if (createForm.lines.length <= 1) return
  createForm.lines.splice(idx, 1)
  if (highlightedLineIdx.value === idx) highlightedLineIdx.value = null
}

async function submitCreatePO() {
  duplicateAlert.value = ''
  if (!createForm.customer_id) {
    toast.error('Pilih Customer terlebih dahulu.')
    return
  }
  const validLines = createForm.lines.filter((l) => Boolean(l.item_id))
  if (validLines.length === 0) {
    toast.error('Minimal pilih 1 barang.')
    return
  }
  const invalidQtyLine = validLines.find((l) => !Number(l.qty) || Number(l.qty) < 1)
  if (invalidQtyLine) {
    toast.error('Isi jumlah pesanan (Qty) minimal 1 pada setiap baris barang.')
    return
  }
  if (createForm.stock_deducted && createHasShortage.value) {
    toast.error('Stok belum mencukupi untuk pemotongan fisik langsung. Hapus centang potong stok agar PO tetap tersimpan sebagai kebutuhan pengadaan.')
    return
  }

  const cust = customers.value.find((c) => c.id === createForm.customer_id)
  createSaving.value = true
  try {
    const res = await api.pos.create({
      customer_id: createForm.customer_id,
      customer_name: cust?.name || '',
      patient_name: createForm.patient_name,
      is_jr_care: createForm.is_jr_care,
      order_date: createForm.order_date,
      delivery_date: createForm.delivery_date || null,
      delivery_address: createForm.delivery_address,
      pph_percent: Number(createForm.pph_percent) || 0,
      notes: createForm.notes,
      stock_deducted: createForm.stock_deducted,
      items: validLines.map((l) => ({
        item_id: l.item_id,
        qty: Math.max(1, Math.floor(Number(l.qty) || 1)),
        unit_price: Math.max(0, Number(l.unit_price) || 0),
      })),
    })
    createModalOpen.value = false
    activePo.value = res.po
    detailModalOpen.value = true
    toast.success(`PO ${res.po.po_number} berhasil dibuat.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menyimpan PO.'
    if (msg.includes('sudah ditambahkan pada urutan ke-')) {
      duplicateAlert.value = msg
    } else {
      toast.error(msg)
    }
  } finally {
    createSaving.value = false
  }
}

async function openDetailModal(poId: string) {
  detailModalOpen.value = true
  detailLoading.value = true
  try {
    const res = await api.pos.get(poId)
    activePo.value = res.po
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat detail PO.')
    detailModalOpen.value = false
  } finally {
    detailLoading.value = false
  }
}

async function openEditModal(poId: string) {
  try {
    const res = await api.pos.get(poId)
    const po = res.po
    if (po.po_status === 'cancelled') {
      toast.error('PO yang sudah dibatalkan tidak dapat diedit.')
      return
    }
    editTargetPo.value = po
    editForm.customer_id = po.customer_id || ''
    editForm.patient_name = po.patient_name || ''
    editForm.is_jr_care = Boolean(po.is_jr_care)
    editForm.order_date = po.order_date
    editForm.delivery_date = po.delivery_date || ''
    editForm.pph_percent = po.pph_percent ?? 0
    editForm.notes = po.notes || ''
    editForm.deleted_item_ids = []
    editForm.items = po.items.map((l) => ({
      id: l.id,
      item_id: l.item_id,
      kode_barang: l.kode_barang,
      code_jr_care: l.code_jr_care,
      nama_barang: l.nama_barang,
      ukuran: l.ukuran,
      satuan: l.satuan,
      qty: l.qty,
      dispatched_qty: l.dispatched_qty || 0,
      unit_price: l.unit_price,
    }))
    detailModalOpen.value = false
    editModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuka form edit PO.')
  }
}

function removeEditItem(idx: number) {
  const line = editForm.items[idx]
  if (!line) return
  if (editForm.items.length <= 1) {
    toast.error('Minimal harus tersisa 1 barang dalam PO. Gunakan tombol Hapus PO jika ingin menghapus seluruh pesanan.')
    return
  }
  if ((line.dispatched_qty || 0) > 0) {
    toast.error(`Barang "${line.nama_barang}" sudah dikirim melalui Surat Jalan sehingga tidak dapat dihapus.`)
    return
  }
  editForm.deleted_item_ids.push(line.id)
  editForm.items.splice(idx, 1)
}

async function submitEditPO() {
  if (!editTargetPo.value) return
  if (editForm.items.length === 0) {
    toast.error('Minimal harus tersisa 1 barang dalam PO.')
    return
  }
  editSaving.value = true
  try {
    const res = await api.pos.update(editTargetPo.value.id, {
      customer_id: editForm.customer_id || null,
      patient_name: editForm.patient_name,
      is_jr_care: editForm.is_jr_care,
      order_date: editForm.order_date,
      delivery_date: editForm.delivery_date || null,
      pph_percent: Number(editForm.pph_percent) || 0,
      notes: editForm.notes,
      items: editForm.items.map((l) => ({
        id: l.id,
        qty: Math.max(1, Math.floor(Number(l.qty) || 1)),
        unit_price: Math.max(0, Number(l.unit_price) || 0),
      })),
      deleted_item_ids: editForm.deleted_item_ids,
    })
    editModalOpen.value = false
    activePo.value = res.po
    detailModalOpen.value = true
    toast.success(`PO ${res.po.po_number} diperbarui & reservasi stok disesuaikan.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan PO.')
  } finally {
    editSaving.value = false
  }
}

async function runConfirmDispatch() {
  if (!confirmDispatchPo.value) return
  dispatchingPo.value = true
  try {
    const res = await api.pos.confirmDispatch(confirmDispatchPo.value.id)
    activePo.value = res.po
    confirmDispatchPo.value = null
    toast.success(`Stok fisik untuk ${res.po.po_number} berhasil dipotong & dicatat ke Stock Movement.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memotong stok PO.')
  } finally {
    dispatchingPo.value = false
  }
}

async function runCancelPO() {
  if (!cancelTargetPo.value) return
  cancellingPo.value = true
  try {
    const res = await api.pos.cancel(cancelTargetPo.value.id)
    if (activePo.value?.id === res.po.id) activePo.value = res.po
    cancelTargetPo.value = null
    toast.success(`PO ${res.po.po_number} dibatalkan & seluruh reservasi stok dilepas.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membatalkan PO.')
  } finally {
    cancellingPo.value = false
  }
}

async function runDeletePO(cascade = false) {
  const target = cascade ? cascadeDeleteState.value?.target : deleteTargetPo.value
  if (!target) return
  deletingPo.value = true
  try {
    await api.pos.delete(target.id, cascade)
    if (activePo.value?.id === target.id) {
      activePo.value = null
      detailModalOpen.value = false
    }
    deleteTargetPo.value = null
    cascadeDeleteState.value = null
    toast.success(
      cascade
        ? `PO ${target.po_number} beserta seluruh data terkait berhasil dihapus.`
        : `PO ${target.po_number} berhasil dihapus.`,
    )
    await loadAll(true)
    markSynced()
  } catch (err) {
    const linked = !cascade ? extractCascadeDeleteItems(err) : null
    if (linked && linked.length > 0) {
      deleteTargetPo.value = null
      cascadeDeleteState.value = { target, linkedItems: linked }
    } else {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus PO.')
    }
  } finally {
    deletingPo.value = false
  }
}

function goCreateDeliveryNote(poId: string) {
  detailModalOpen.value = false
  router.push({ path: '/delivery-note', query: { po: poId } })
}

function poStatusBadge(st?: POOperationalStatus) {
  if (st === 'shipped') return 'badge-success'
  if (st === 'ready') return 'badge-info'
  if (st === 'partial') return 'badge-warning'
  if (st === 'waiting_procurement') return 'badge-danger'
  if (st === 'cancelled') return 'badge-neutral'
  return 'badge-warning'
}

function poStatusLabel(st?: POOperationalStatus) {
  const p = dict.value.po
  if (st === 'shipped') return p.statusShipped
  if (st === 'ready') return p.statusReady
  if (st === 'partial') return p.statusPartial
  if (st === 'waiting_procurement') return p.statusWaiting
  if (st === 'cancelled') return p.statusCancelled
  return p.statusPending
}

onMounted(() => loadAll(false))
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
            :placeholder="dict.po.searchPlaceholder"
          />
        </div>
        <div style="min-width: 195px">
          <SearchableSelect v-model="statusFilter" :options="statusFilterOptions" size="sm" />
        </div>
      </div>

      <div class="precision-toolbar-right">
        <button type="button" class="btn btn-secondary" @click="router.push('/delivery-note')">
          <FileCheck2 :size="16" />
          {{ dict.dn.title }}
        </button>
        <button type="button" class="btn btn-primary" @click="openCreateModal">
          <Plus :size="16" />
          {{ dict.po.createBtn }}
        </button>
      </div>
    </div>

    <div class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredPOs.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ dict.po.poNumber }}</th>
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ dict.common.patientName }}</th>
              <th
                class="sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  {{ isEn ? 'PO / Delivery Date' : 'Tgl PO / Kirim' }}
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th>{{ isEn ? 'Stock & Dispatch' : 'Stok & Pengiriman' }}</th>
              <th>{{ dict.common.subtotal }} / PPN</th>
              <th>{{ isEn ? 'PO Total' : 'Total PO' }}</th>
              <th>{{ dict.common.status }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="po in paginatedPOs"
              :key="po.id"
              :style="po.po_status === 'cancelled' ? 'opacity: 0.62' : ''"
            >
              <td>
                <code class="code-chip">{{ po.po_number }}</code>
                <div class="text-xs text-muted" style="margin-top: 3px">{{ po.item_line_count }} item</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ po.customer_name }}</div>
                <div class="text-xs text-muted">
                  <span v-if="po.patient_name">Pasien: <strong>{{ po.patient_name }}</strong></span>
                  <span v-else>{{ po.delivery_address || '-' }}</span>
                  <span
                    v-if="po.is_jr_care"
                    class="badge badge-info"
                    style="margin-left: 6px; padding: 1px 6px; font-size: 10px"
                  >
                    JR Care
                  </span>
                </div>
              </td>
              <td class="text-xs num">
                <div>PO: <strong>{{ formatDateID(po.order_date) }}</strong></div>
                <div class="text-muted">Kirim: {{ po.delivery_date ? formatDateID(po.delivery_date) : '-' }}</div>
              </td>
              <td class="text-xs num">
                <div>
                  {{ isEn ? 'Ord' : 'Pesan' }} <strong>{{ po.total_ordered_qty || 0 }}</strong> &bull;
                  {{ isEn ? 'Sent' : 'Kirim' }} <strong style="color: #047857">{{ po.total_dispatched_qty || 0 }}</strong>
                </div>
                <div v-if="(po.total_shortage_qty || 0) > 0" style="color: #dc2626; font-weight: 700">
                  {{ isEn ? 'Short' : 'Kurang' }} {{ po.total_shortage_qty }} {{ isEn ? 'units (Urgent)' : 'unit (Mendesak)' }}
                </div>
                <div v-else-if="(po.total_reserved_qty || 0) > 0" style="color: #b45309">
                  {{ dict.common.reserved }} {{ po.total_reserved_qty }} {{ isEn ? 'units' : 'unit' }}
                </div>
                <div
                  v-else-if="po.stock_deducted && po.po_status !== 'shipped' && po.po_status !== 'cancelled'"
                  style="color: #0369a1; font-weight: 600"
                >
                  {{ isEn ? 'Stock deducted • Pending DN' : 'Stok sudah dipotong • Belum buat SJ' }}
                </div>
              </td>
              <td class="text-xs num">
                <div>{{ formatRupiah(po.subtotal_amount ?? po.total_amount) }}</div>
                <div v-if="(po.pph_percent || 0) > 0" class="text-muted">
                  PPN {{ po.pph_percent }}%: {{ formatRupiah(po.pph_amount || 0) }}
                </div>
              </td>
              <td class="num font-bold">{{ formatRupiah(po.grand_total ?? po.total_amount) }}</td>
              <td>
                <span class="badge" :class="poStatusBadge(po.po_status)">
                  {{ poStatusLabel(po.po_status) }}
                </span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    title="Lihat detail PO"
                    @click="openDetailModal(po.id)"
                  >
                    <Eye :size="14" />
                  </button>
                  <button
                    v-if="po.po_status !== 'cancelled' && po.po_status !== 'shipped'"
                    type="button"
                    class="btn btn-primary btn-sm"
                    :title="dict.po.createDnBtn"
                    @click="goCreateDeliveryNote(po.id)"
                  >
                    <FileCheck2 :size="13" />
                    {{ isEn ? 'DN' : 'SJ' }}
                  </button>
                  <button
                    v-if="po.po_status !== 'cancelled'"
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Edit PO"
                    @click="openEditModal(po.id)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    v-if="po.po_status !== 'cancelled' && po.po_status !== 'shipped'"
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Batalkan PO & lepas reservasi"
                    @click="cancelTargetPo = po"
                  >
                    <Ban :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus PO"
                    @click="deleteTargetPo = po"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">{{ dict.common.noData }}</div>
      </div>
      <PaginationBar
        v-if="!loading && filteredPOs.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredPOs.length"
        item-label="PO"
      />
    </div>

    <ModalDialog
      :open="createModalOpen"
      :title="dict.po.createModalTitle"
      :subtitle="dict.po.createModalSub"
      size="lg"
      accent="emerald"
      @close="createModalOpen = false"
    >
      <template #icon><Truck :size="19" /></template>

      <form id="po-create-form" @submit.prevent="submitCreatePO">
        <div v-if="duplicateAlert" class="alert alert-danger" style="margin-bottom: 14px">
          <AlertTriangle :size="17" style="flex-shrink: 0; margin-top: 1px" />
          <span><strong>Duplikasi Barang Ditolak:</strong> {{ duplicateAlert }}</span>
        </div>

        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">{{ dict.common.customer }} <span class="req">*</span></label>
            <SearchableSelect
              v-model="createForm.customer_id"
              :options="customerSelectOptions"
              :placeholder="isEn ? '-- Select customer --' : '-- Pilih pelanggan dari Master --'"
              :search-placeholder="isEn ? 'Search hospital / customer...' : 'Cari nama rumah sakit / pelanggan...'"
              required
            />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.common.patientName }}</label>
            <input v-model="createForm.patient_name" type="text" class="input" :placeholder="isEn ? 'e.g. Mr. Parjito' : 'Mis. Tn. Parjito'" />
            <label
              style="display: inline-flex; align-items: center; gap: 7px; margin-top: 7px; font-size: 12.5px; font-weight: 600; color: var(--text-primary); cursor: pointer"
            >
              <input v-model="createForm.is_jr_care" type="checkbox" style="width: 15px; height: 15px" />
              <span>{{ isEn ? 'JR Care Patient (show JR Care code)' : 'JR Care (tampilkan Kode JR Care)' }}</span>
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.po.poDate }} <span class="req">*</span></label>
            <DateInput v-model="createForm.order_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.po.deliveryDate }}</label>
            <DateInput v-model="createForm.delivery_date" />
            <div class="text-xs text-muted" style="margin-top: 3px">{{ dict.po.deliveryDateHint }}</div>
          </div>
        </div>

        <div class="line-items-box" style="margin-bottom: 14px">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px">
            <span class="font-bold text-sm">{{ dict.po.itemsSection }}</span>
            <span class="text-xs text-muted">{{ createForm.lines.length }} {{ isEn ? 'line(s)' : 'baris barang' }}</span>
          </div>

          <div
            v-for="(line, idx) in createForm.lines"
            :key="idx"
            style="margin-bottom: 10px; padding: 10px; border-radius: 10px; border: 1px solid var(--border); background: #fff"
            :style="highlightedLineIdx === idx ? 'border-color: #d97706; background: #fffbeb' : ''"
          >
            <div class="line-item-row">
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Barang #{{ idx + 1 }} <span class="req">*</span></label>
                <SearchableSelect
                  v-model="line.item_id"
                  :options="getAvailablePOItemOptions(idx)"
                  size="sm"
                  placeholder="-- Pilih barang --"
                  search-placeholder="Cari kode, JR Care, nama, ukuran..."
                  required
                  @change="(val) => handleLineItemChange(idx, val)"
                />
              </div>
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Qty *</label>
                <FormattedNumberInput
                  v-model="line.qty"
                  :min="1"
                  allow-empty
                  plain
                  placeholder="Isi qty"
                  class="input input-sm num"
                  required
                />
              </div>
              <div class="form-group" style="margin-bottom: 0">
                <label class="form-label">Harga Satuan (Rp.)</label>
                <FormattedNumberInput
                  v-model="line.unit_price"
                  :min="0"
                  placeholder="Isi harga satuan"
                  class="input input-sm num"
                />
              </div>
              <div style="padding-top: 22px">
                <button
                  type="button"
                  class="btn btn-danger-outline btn-icon"
                  :disabled="createForm.lines.length <= 1"
                  @click="removeCreateLine(idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
            </div>

            <div
              v-if="getLineAvailability(line)"
              style="
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                flex-wrap: wrap;
                margin-top: 8px;
                padding-top: 8px;
                border-top: 1px dashed #e6ece9;
                font-size: 12px;
              "
            >
              <div style="display: flex; gap: 10px; flex-wrap: wrap">
                <span>{{ isEn ? 'Ordered:' : 'Jumlah Pesan:' }} <strong>{{ line.qty }}</strong></span>
                <span>{{ dict.common.available }}: <strong>{{ getLineAvailability(line)!.avail }}</strong></span>
                <span
                  v-if="getLineAvailability(line)!.shortage > 0"
                  style="color: #dc2626; font-weight: 700"
                >
                  {{ dict.common.shortage }}: {{ getLineAvailability(line)!.shortage }} {{ getLineAvailability(line)!.satuan }}
                </span>
              </div>
              <div style="display: flex; align-items: center; gap: 8px">
                <span
                  class="badge"
                  :class="
                    getLineAvailability(line)!.shortage === 0
                      ? 'badge-success'
                      : getLineAvailability(line)!.avail > 0
                        ? 'badge-warning'
                        : 'badge-danger'
                  "
                >
                  {{ getLineAvailability(line)!.status }}
                </span>
                <strong class="num">{{ formatRupiah((Number(line.qty) || 0) * (Number(line.unit_price) || 0)) }}</strong>
              </div>
            </div>
          </div>

          <div class="add-line-footer-wrap">
            <button
              type="button"
              class="add-line-footer-btn"
              :disabled="!canAddCreateLine"
              @click="addCreateLine"
            >
              <Plus :size="15" />
              {{ canAddCreateLine ? dict.common.addRow : (isEn ? 'All items already selected' : 'Semua kode barang sudah dipilih') }}
            </button>
          </div>
        </div>

        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">{{ dict.po.pphLabel }}</label>
            <div class="input-addon-wrap">
              <FormattedNumberInput v-model="createForm.pph_percent" :min="0" :max="100" plain placeholder="Isi PPN" class="input num" />
              <span class="input-addon">%</span>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.common.notes }}</label>
            <input v-model="createForm.notes" type="text" class="input" :placeholder="isEn ? 'Optional' : 'Opsional'" />
          </div>
        </div>

        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 14px">
          <div>
            <div class="summary-cell-label">{{ dict.common.subtotal }}</div>
            <div class="summary-cell-val num">{{ formatRupiah(createSubtotal) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.po.pphValue }} ({{ createForm.pph_percent }}%)</div>
            <div class="summary-cell-val num">{{ formatRupiah(createPphAmount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.po.totalPay }}</div>
            <div class="summary-cell-val num" style="color: var(--brand)">{{ formatRupiah(createGrandTotal) }}</div>
          </div>
        </div>

        <label
          class="alert"
          :class="createForm.stock_deducted ? 'alert-warning' : 'alert-info'"
          style="cursor: pointer; margin-bottom: 0; align-items: flex-start"
        >
          <input
            v-model="createForm.stock_deducted"
            type="checkbox"
            :disabled="createHasShortage"
            style="margin-top: 3px; width: 16px; height: 16px; flex-shrink: 0"
          />
          <div>
            <strong>{{ dict.po.checklistTitle }}</strong> {{ dict.po.checklistDesc }}
            <div class="text-xs" style="margin-top: 2px">
              {{
                createHasShortage
                  ? 'Terkunci karena ada kekurangan stok — simpan PO tanpa centang agar masuk Reserved & Dashboard Urgent.'
                  : 'Jika tidak dicentang, stok hanya di-Reserve dan dipotong otomatis saat Surat Jalan diterbitkan. Jika dicentang, stok dipotong sekarang dan status PO tetap Siap Dikirim sampai Surat Jalan dibuat.'
              }}
            </div>
          </div>
        </label>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">Batal</button>
        <button type="submit" form="po-create-form" class="btn btn-primary" :disabled="createSaving">
          {{ createSaving ? 'Menyimpan...' : 'Simpan Purchase Order' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="detailModalOpen"
      :title="activePo ? `Detail ${activePo.po_number}` : 'Detail Purchase Order'"
      :subtitle="
        activePo
          ? `${activePo.customer_name}${activePo.patient_name ? ' • Pasien: ' + activePo.patient_name : ''}`
          : ''
      "
      size="lg"
      accent="emerald"
      @close="detailModalOpen = false"
    >
      <template #icon><Truck :size="19" /></template>

      <div v-if="detailLoading" class="text-muted">Memuat detail PO...</div>
      <div v-else-if="activePo" style="display: flex; flex-direction: column; gap: 14px">
        <div class="summary-strip" style="grid-template-columns: repeat(4, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">Status PO</div>
            <div style="margin-top: 4px">
              <span class="badge" :class="poStatusBadge(activePo.po_status)">
                {{ poStatusLabel(activePo.po_status) }}
              </span>
            </div>
          </div>
          <div>
            <div class="summary-cell-label">Subtotal</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(activePo.subtotal_amount ?? activePo.total_amount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">PPN ({{ activePo.pph_percent || 0 }}%)</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(activePo.pph_amount || 0) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Total Pembayaran</div>
            <div class="summary-cell-val num" style="font-size: 15px; color: var(--brand)">
              {{ formatRupiah(activePo.grand_total ?? activePo.total_amount) }}
            </div>
          </div>
        </div>

        <div class="card" style="padding: 12px 14px; background: #f9fbfa">
          <div class="form-grid" style="gap: 8px">
            <div class="text-sm"><strong>Tanggal PO:</strong> {{ formatDateID(activePo.order_date) }}</div>
            <div class="text-sm"><strong>Jadwal Kirim:</strong> {{ activePo.delivery_date ? formatDateID(activePo.delivery_date) : '-' }}</div>
            <div class="text-sm">
              <strong>Pasien:</strong> {{ activePo.patient_name || '-' }}
              <span
                v-if="activePo.is_jr_care"
                class="badge badge-info"
                style="margin-left: 6px; padding: 1px 6px; font-size: 10.5px"
              >
                JR Care
              </span>
            </div>
            <div class="text-sm">
              <strong>Pemotongan Stok:</strong>
              <span class="badge" :class="activePo.stock_deducted ? 'badge-success' : 'badge-warning'" style="margin-left: 5px">
                {{ activePo.stock_deducted ? 'Sudah Dipotong Fisik' : 'Belum Dipotong (Reserved)' }}
              </span>
            </div>
          </div>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px">
          <table class="table">
            <thead>
              <tr>
                <th class="col-entity">{{ dict.common.itemName }}</th>
                <th v-if="activePo.is_jr_care">{{ dict.common.jrCareCode }}</th>
                <th>{{ dict.common.itemCode }}</th>
                <th>{{ isEn ? 'Ordered' : 'Pesan' }}</th>
                <th>{{ dict.common.reserved }}</th>
                <th>{{ isEn ? 'Shipped' : 'Dikirim' }}</th>
                <th>{{ dict.common.shortage }}</th>
                <th>{{ dict.common.price }}</th>
                <th>{{ dict.common.subtotal }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in activePo.items" :key="l.id">
                <td class="col-entity">
                  <div class="font-bold">{{ l.nama_barang }}</div>
                  <div class="text-xs text-muted">{{ l.ukuran }} &bull; {{ l.satuan }}</div>
                </td>
                <td v-if="activePo.is_jr_care">
                  <code v-if="l.code_jr_care" style="background: #eef6ff; color: #1d4ed8">{{ l.code_jr_care }}</code>
                  <span v-else class="text-xs text-muted">-</span>
                </td>
                <td><code>{{ l.kode_barang }}</code></td>
                <td class="num font-bold">{{ l.qty }}</td>
                <td class="num" style="color: #b45309">{{ l.reserved_qty || 0 }}</td>
                <td class="num" style="color: #047857">{{ l.dispatched_qty || 0 }}</td>
                <td class="num">
                  <span v-if="(l.shortage_qty || 0) > 0" class="badge badge-danger">{{ l.shortage_qty }}</span>
                  <span v-else class="text-muted">0</span>
                </td>
                <td class="num text-xs">{{ formatRupiah(l.unit_price) }}/{{ l.satuan }}</td>
                <td class="num font-bold">{{ formatRupiah(l.subtotal) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="activePo.delivery_notes && activePo.delivery_notes.length > 0">
          <div class="font-bold text-sm" style="margin-bottom: 6px">Delivery Note Terkait</div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap">
            <span
              v-for="dn in activePo.delivery_notes"
              :key="dn.id"
              class="badge badge-info"
              style="cursor: pointer"
              @click="router.push('/delivery-note')"
            >
              <FileCheck2 :size="12" />
              {{ dn.dn_number }} ({{ formatRupiah(dn.grand_total) }})
            </span>
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailModalOpen = false">Tutup</button>
        <button
          v-if="activePo"
          type="button"
          class="btn btn-danger-outline"
          @click="deleteTargetPo = activePo"
        >
          <Trash2 :size="14" />
          Hapus PO
        </button>
        <button
          v-if="activePo && !activePo.stock_deducted && activePo.po_status !== 'cancelled'"
          type="button"
          class="btn btn-amber"
          :disabled="actionBusy"
          @click="confirmDispatchPo = activePo"
        >
          <ClipboardCheck :size="15" />
          Checklist Potong Stok
        </button>
        <button
          v-if="activePo && activePo.po_status !== 'cancelled' && activePo.po_status !== 'shipped'"
          type="button"
          class="btn btn-primary"
          @click="goCreateDeliveryNote(activePo.id)"
        >
          <FileCheck2 :size="15" />
          Buat Delivery Note
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editModalOpen"
      :title="editTargetPo ? `Edit ${editTargetPo.po_number}` : 'Edit PO'"
      subtitle="Perubahan qty dan PPN otomatis menghitung ulang reservasi dan total pembayaran"
      size="lg"
      accent="amber"
      @close="editModalOpen = false"
    >
      <template #icon><Pencil :size="18" /></template>
      <form id="po-edit-form" @submit.prevent="submitEditPO">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">Customer</label>
            <SearchableSelect v-model="editForm.customer_id" :options="customerSelectOptions" />
          </div>
          <div class="form-group">
            <label class="form-label">Nama Pasien</label>
            <input v-model="editForm.patient_name" type="text" class="input" />
            <label
              style="display: inline-flex; align-items: center; gap: 7px; margin-top: 7px; font-size: 12.5px; font-weight: 600; color: var(--text-primary); cursor: pointer"
            >
              <input v-model="editForm.is_jr_care" type="checkbox" style="width: 15px; height: 15px" />
              <span>{{ isEn ? 'JR Care Patient (show JR Care code)' : 'JR Care (tampilkan Kode JR Care)' }}</span>
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal PO</label>
            <DateInput v-model="editForm.order_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Kirim</label>
            <DateInput v-model="editForm.delivery_date" />
          </div>
          <div class="form-group">
            <label class="form-label">PPN (%)</label>
            <FormattedNumberInput v-model="editForm.pph_percent" :min="0" :max="100" plain placeholder="Isi PPN" class="input num" />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan</label>
            <input v-model="editForm.notes" type="text" class="input" />
          </div>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px; margin-bottom: 14px">
          <table class="table">
            <thead>
              <tr>
                <th class="col-entity">Barang</th>
                <th style="width: 115px">Qty</th>
                <th style="width: 165px">Harga Satuan</th>
                <th>Subtotal</th>
                <th style="width: 64px">Hapus</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(l, idx) in editForm.items" :key="l.id">
                <td class="col-entity">
                  <div class="font-bold">{{ l.nama_barang }} ({{ l.ukuran }})</div>
                  <div class="text-xs text-muted">
                    <code>{{ l.kode_barang }}</code> &bull; Sudah dikirim: {{ l.dispatched_qty }} {{ l.satuan }}
                  </div>
                </td>
                <td>
                  <FormattedNumberInput v-model="l.qty" :min="Math.max(1, l.dispatched_qty)" plain placeholder="Isi qty" class="input input-sm num" />
                </td>
                <td>
                  <FormattedNumberInput v-model="l.unit_price" :min="0" placeholder="Isi harga satuan" class="input input-sm num" />
                </td>
                <td class="num font-bold">{{ formatRupiah((Number(l.qty) || 0) * (Number(l.unit_price) || 0)) }}</td>
                <td style="text-align: center">
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    :disabled="editForm.items.length <= 1 || l.dispatched_qty > 0"
                    :title="
                      l.dispatched_qty > 0
                        ? 'Tidak dapat dihapus karena sudah dikirim via Surat Jalan'
                        : editForm.items.length <= 1
                          ? 'Minimal harus tersisa 1 barang dalam PO'
                          : 'Hapus barang dari PO'
                    "
                    @click="removeEditItem(idx)"
                  >
                    <Trash2 :size="14" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">{{ dict.common.subtotal }}</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(editSubtotal) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.po.pphValue }} ({{ editForm.pph_percent }}%)</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(editPphAmount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.po.totalPay }}</div>
            <div class="summary-cell-val num" style="color: var(--brand)">{{ formatRupiah(editGrandTotal) }}</div>
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="editModalOpen = false">Batal</button>
        <button type="submit" form="po-edit-form" class="btn btn-amber" :disabled="editSaving">
          {{ editSaving ? 'Menyimpan...' : 'Simpan Perubahan PO' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(confirmDispatchPo)"
      title="Konfirmasi Checklist Pemotongan Stok"
      :message="
        confirmDispatchPo
          ? `Konfirmasi bahwa seluruh barang pada ${confirmDispatchPo.po_number} (${confirmDispatchPo.customer_name}) sudah benar-benar dikeluarkan dari gudang? Stok fisik (On Hand) akan dipotong SATU KALI dan dicatat ke Stock Movement History.`
          : ''
      "
      confirm-text="Ya, Potong Stok Fisik"
      variant="brand"
      :loading="dispatchingPo"
      @confirm="runConfirmDispatch"
      @close="confirmDispatchPo = null"
    />

    <ConfirmModal
      :open="Boolean(cancelTargetPo)"
      title="Batalkan Purchase Order (PO)"
      :message="
        cancelTargetPo
          ? `Batalkan ${cancelTargetPo.po_number} (${cancelTargetPo.customer_name})? Seluruh Reserved Stock akan dilepas dan PO dihapus dari daftar Urgent.`
          : ''
      "
      confirm-text="Ya, Batalkan PO"
      variant="danger"
      :loading="cancellingPo"
      @confirm="runCancelPO"
      @close="cancelTargetPo = null"
    />

    <ConfirmModal
      :open="Boolean(deleteTargetPo)"
      title="Hapus Data PO"
      :message="
        deleteTargetPo
          ? `Anda yakin ingin menghapus permanen ${deleteTargetPo.po_number} (${deleteTargetPo.customer_name})? Reservasi stok akan dilepas dan stok fisik yang sudah terpotong (jika ada) akan dikembalikan.`
          : ''
      "
      confirm-text="Ya, Hapus PO"
      variant="danger"
      :loading="deletingPo"
      @confirm="runDeletePO(false)"
      @close="deleteTargetPo = null"
    />

    <CascadeDeleteModal
      :open="Boolean(cascadeDeleteState)"
      title="Hapus PO & Data Terkait?"
      :target-label="cascadeDeleteState ? `${cascadeDeleteState.target.po_number} (${cascadeDeleteState.target.customer_name})` : ''"
      :linked-items="cascadeDeleteState?.linkedItems || []"
      :loading="deletingPo"
      @confirm="runDeletePO(true)"
      @close="cascadeDeleteState = null"
    />
  </div>
</template>
