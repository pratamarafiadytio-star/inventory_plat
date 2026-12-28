<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  Eye,
  FileCheck2,
  FileDown,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Truck,
} from 'lucide-vue-next'
import type {
  AppSettings,
  DeliveryNoteRecord,
  DeliveryNoteStatus,
  Item,
  LinkedDeleteItem,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  StockOutRecord,
} from '@shared/types'
import { api, extractCascadeDeleteItems } from '@/lib/api'
import { formatDateID, formatRupiah, todayISO } from '@/lib/format'
import { downloadDeliveryNotePdf, downloadDeliveryNoteReportPdf } from '@/lib/pdf'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/composables/useI18n'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import CascadeDeleteModal from '@/components/CascadeDeleteModal.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

const route = useRoute()
const router = useRouter()
const { state: authState } = useAuth()
const { dict, isEn } = useI18n()
const toast = useToast()

const deliveryNotes = ref<DeliveryNoteRecord[]>([])
const pos = ref<PurchaseOrderSummary[]>([])
const stockOuts = ref<StockOutRecord[]>([])
const items = ref<Item[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const sourceFilter = ref<'all' | 'po' | 'stock_out' | 'unbilled'>('all')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const createModalOpen = ref(false)
const createSaving = ref(false)
const createError = ref('')
const selectedPoDetail = ref<PurchaseOrderDetail | null>(null)
const createForm = reactive({
  source_type: 'po' as 'po' | 'stock_out',
  po_id: '',
  stock_out_batch_code: '',
  delivery_date: todayISO(),
  ppn_percent: 11,
  is_jr_care: false,
  prepared_by: '',
  approved_by: '',
  received_by: '',
  notes: '',
  deduct_stock: true,
  poLines: [] as Array<{
    po_item_id: string
    item_id: string
    kode_barang: string
    code_jr_care: string
    nama_barang: string
    ukuran: string
    satuan: string
    ordered_qty: number
    on_hand_stock: number
    max_ship_qty: number
    ship_qty: number
    unit_price: number
  }>,
})

const itemMap = computed(() => new Map(items.value.map((it) => [it.id, it])))
const hasStockCapWarning = computed(() => {
  if (createForm.source_type !== 'po' || !createForm.deduct_stock || selectedPoDetail.value?.stock_deducted) {
    return false
  }
  return createForm.poLines.some((l) => l.max_ship_qty > l.on_hand_stock)
})

const detailModalOpen = ref(false)
const activeDn = ref<DeliveryNoteRecord | null>(null)
const editMetaModalOpen = ref(false)
const editMetaSaving = ref(false)
const editMetaForm = reactive({
  delivery_date: todayISO(),
  is_jr_care: false,
  prepared_by: '',
  approved_by: '',
  received_by: '',
  notes: '',
  status: 'issued' as DeliveryNoteStatus,
})
const cancelTarget = ref<DeliveryNoteRecord | null>(null)
const cancelling = ref(false)
const deleteTarget = ref<DeliveryNoteRecord | null>(null)
const deleting = ref(false)
const cascadeDeleteState = ref<{
  target: DeliveryNoteRecord
  linkedItems: LinkedDeleteItem[]
} | null>(null)
const downloadingId = ref<string | null>(null)

const eligiblePOs = computed(() =>
  pos.value.filter((p) => p.po_status !== 'cancelled' && p.po_status !== 'shipped'),
)

const poSelectOptions = computed(() =>
  eligiblePOs.value.map((p) => ({
    value: p.id,
    label: `${p.po_number} — ${p.customer_name}`,
    sublabel: `${p.patient_name ? 'Pasien: ' + p.patient_name + ' • ' : ''}Tgl ${formatDateID(p.order_date)}`,
    badge: `Sisa ${Math.max(0, (p.total_ordered_qty || 0) - (p.total_dispatched_qty || 0))} unit`,
  })),
)

const eligibleNonPOBatches = computed(() => {
  const byBatch = new Map<string, StockOutRecord[]>()
  for (const r of stockOuts.value) {
    if (r.source === 'po' || r.delivery_note_id) continue
    const key = r.batch_code || r.id
    const arr = byBatch.get(key) || []
    arr.push(r)
    byBatch.set(key, arr)
  }
  return [...byBatch.entries()].map(([batch, rows]) => ({
    batch,
    customer_name: rows[0]?.customer_name || 'Non-PO',
    patient_name: rows[0]?.patient_name || '',
    is_jr_care: Boolean(rows[0]?.is_jr_care),
    transaction_type: rows[0]?.transaction_type || 'sale',
    rows,
    total: rows.reduce((s, x) => s + (x.subtotal || x.jumlah * (x.unit_price || 0)), 0),
  }))
})

const nonPOBatchOptions = computed(() =>
  eligibleNonPOBatches.value.map((b) => ({
    value: b.batch,
    label: `${b.batch} — ${b.customer_name}`,
    sublabel: `${b.rows.length} item • ${b.transaction_type === 'sale' ? 'Penjualan Non-PO' : 'Internal/Non-Penjualan'}`,
    badge: formatRupiah(b.total),
  })),
)

const selectedNonPOBatch = computed(() =>
  eligibleNonPOBatches.value.find((b) => b.batch === createForm.stock_out_batch_code) || null,
)

const createSubtotal = computed(() => {
  if (createForm.source_type === 'po') {
    return createForm.poLines.reduce((s, l) => s + Math.max(0, Number(l.ship_qty) || 0) * l.unit_price, 0)
  }
  return selectedNonPOBatch.value?.total || 0
})
const createPpnAmount = computed(() =>
  Math.round((createSubtotal.value * Math.max(0, Number(createForm.ppn_percent) || 0)) / 100),
)
const createGrandTotal = computed(() => createSubtotal.value + createPpnAmount.value)

const filteredDNs = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = deliveryNotes.value.filter((dn) => {
    if (sourceFilter.value === 'po' && dn.source_type !== 'po') return false
    if (sourceFilter.value === 'stock_out' && dn.source_type !== 'stock_out') return false
    if (sourceFilter.value === 'unbilled' && (dn.status === 'cancelled' || !dn.is_billable || dn.fully_invoiced)) {
      return false
    }
    if (!q) return true
    return (
      dn.dn_number.toLowerCase().includes(q) ||
      dn.po_number.toLowerCase().includes(q) ||
      dn.customer_name.toLowerCase().includes(q) ||
      dn.patient_name.toLowerCase().includes(q) ||
      dn.items.some((i) => i.nama_barang.toLowerCase().includes(q) || i.kode_barang.toLowerCase().includes(q))
    )
  })
  return [...list].sort((a, b) => {
    const da = a.po_date || a.delivery_date || ''
    const db = b.po_date || b.delivery_date || ''
    const cmp = da.localeCompare(db) || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedDNs = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredDNs.value.slice(start, start + pageSize.value)
})
watch([search, sourceFilter, dateSortDir], () => {
  currentPage.value = 1
})

async function loadPOIntoForm(poId: string) {
  selectedPoDetail.value = null
  createForm.poLines = []
  createError.value = ''
  if (!poId) return
  try {
    const [res, itemsRes] = await Promise.all([
      api.pos.get(poId),
      api.items.list(),
    ])
    items.value = itemsRes.items
    const freshMap = new Map(items.value.map((it) => [it.id, it]))
    selectedPoDetail.value = res.po
    createForm.delivery_date = res.po.delivery_date || todayISO()
    createForm.is_jr_care = Boolean(res.po.is_jr_care)
    createForm.poLines = res.po.items
      .map((l) => {
        const rem = Math.max(0, l.qty - (l.dispatched_qty || 0))
        const onHand = freshMap.get(l.item_id)?.stok ?? rem
        const defaultShip =
          !res.po.stock_deducted && createForm.deduct_stock ? Math.min(rem, onHand) : rem
        return {
          po_item_id: l.id,
          item_id: l.item_id,
          kode_barang: l.kode_barang,
          code_jr_care: l.code_jr_care || '',
          nama_barang: l.nama_barang,
          ukuran: l.ukuran,
          satuan: l.satuan,
          ordered_qty: l.qty,
          on_hand_stock: onHand,
          max_ship_qty: rem,
          ship_qty: defaultShip,
          unit_price: l.unit_price,
        }
      })
      .filter((x) => x.max_ship_qty > 0)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat item PO.')
  }
}

watch(
  () => createForm.deduct_stock,
  (deduct) => {
    if (createForm.source_type !== 'po' || selectedPoDetail.value?.stock_deducted) return
    for (const l of createForm.poLines) {
      if (deduct && l.ship_qty > l.on_hand_stock) {
        l.ship_qty = l.on_hand_stock
      } else if (!deduct && l.ship_qty < l.max_ship_qty) {
        l.ship_qty = l.max_ship_qty
      }
    }
  },
)

watch(
  () => createForm.po_id,
  (id) => {
    if (createModalOpen.value && createForm.source_type === 'po') {
      void loadPOIntoForm(id)
    }
  },
)

watch(
  () => createForm.stock_out_batch_code,
  () => {
    if (createModalOpen.value && createForm.source_type === 'stock_out') {
      createForm.is_jr_care = Boolean(selectedNonPOBatch.value?.is_jr_care)
    }
  },
)

function checkRoutePrefill() {
  const poQuery = String(route.query.po || '')
  const batchQuery = String(route.query.batch || '')
  if (poQuery) {
    void openCreateModal('po', poQuery)
    router.replace({ path: '/delivery-note' })
  } else if (batchQuery) {
    void openCreateModal('stock_out', batchQuery)
    router.replace({ path: '/delivery-note' })
  }
}

async function loadAll(silent = false) {
  if (!silent && deliveryNotes.value.length === 0) loading.value = true
  try {
    const [dnRes, poRes, soRes, itemsRes, setRes] = await Promise.all([
      api.deliveryNotes.list(),
      api.pos.list(),
      api.stockOut.list(),
      api.items.list(),
      api.settings.get(),
    ])
    deliveryNotes.value = dnRes.delivery_notes
    pos.value = poRes.pos
    stockOuts.value = soRes.records
    items.value = itemsRes.items
    settings.value = setRes.settings
    checkRoutePrefill()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat Delivery Note.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['delivery-notes', 'pos', 'stock-out', 'items', 'sales-invoices', 'settings'])
onActivated(checkRoutePrefill)

async function openCreateModal(source: 'po' | 'stock_out' = 'po', refId = '') {
  createForm.source_type = source
  createForm.delivery_date = todayISO()
  createForm.ppn_percent = settings.value?.default_ppn_percent ?? 11
  createForm.is_jr_care = false
  createForm.prepared_by = authState.user?.name || ''
  createForm.approved_by = ''
  createForm.received_by = ''
  createForm.notes = ''
  createForm.deduct_stock = true
  createForm.po_id = source === 'po' ? refId || eligiblePOs.value[0]?.id || '' : ''
  createForm.stock_out_batch_code = source === 'stock_out' ? refId || eligibleNonPOBatches.value[0]?.batch || '' : ''
  createModalOpen.value = true
  if (source === 'po' && createForm.po_id) {
    await loadPOIntoForm(createForm.po_id)
  } else if (source === 'stock_out') {
    createForm.is_jr_care = Boolean(selectedNonPOBatch.value?.is_jr_care)
  }
}

async function submitCreateDN() {
  if (createForm.source_type === 'po' && !createForm.po_id) {
    toast.error('Pilih PO terlebih dahulu.')
    return
  }
  if (createForm.source_type === 'stock_out' && !createForm.stock_out_batch_code) {
    toast.error('Pilih transaksi Barang Keluar Non-PO terlebih dahulu.')
    return
  }
  const poItemsPayload =
    createForm.source_type === 'po'
      ? createForm.poLines
          .filter((l) => Number(l.ship_qty) > 0)
          .map((l) => ({ po_item_id: l.po_item_id, qty: Math.floor(Number(l.ship_qty)) }))
      : undefined
  if (createForm.source_type === 'po' && (!poItemsPayload || poItemsPayload.length === 0)) {
    toast.error('Minimal 1 barang memiliki jumlah kirim > 0.')
    return
  }

  createError.value = ''
  createSaving.value = true
  try {
    const res = await api.deliveryNotes.create({
      source_type: createForm.source_type,
      po_id: createForm.source_type === 'po' ? createForm.po_id : undefined,
      stock_out_batch_code: createForm.source_type === 'stock_out' ? createForm.stock_out_batch_code : undefined,
      delivery_date: createForm.delivery_date,
      ppn_percent: Number(createForm.ppn_percent) || 0,
      is_jr_care: createForm.is_jr_care,
      prepared_by: createForm.prepared_by,
      approved_by: createForm.approved_by,
      received_by: createForm.received_by,
      notes: createForm.notes,
      deduct_stock: createForm.deduct_stock,
      items: poItemsPayload,
    })
    createModalOpen.value = false
    activeDn.value = res.delivery_note
    detailModalOpen.value = true
    toast.success(`Delivery Note ${res.delivery_note.dn_number} berhasil diterbitkan.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat Delivery Note.'
    createError.value = msg
    toast.error(msg)
  } finally {
    createSaving.value = false
  }
}

function openDetail(dn: DeliveryNoteRecord) {
  activeDn.value = dn
  detailModalOpen.value = true
}

function openEditMeta(dn: DeliveryNoteRecord) {
  activeDn.value = dn
  editMetaForm.delivery_date = dn.delivery_date
  editMetaForm.is_jr_care = Boolean(dn.is_jr_care)
  editMetaForm.prepared_by = dn.prepared_by
  editMetaForm.approved_by = dn.approved_by
  editMetaForm.received_by = dn.received_by
  editMetaForm.notes = dn.notes
  editMetaForm.status = dn.status
  editMetaModalOpen.value = true
}

async function submitEditMeta() {
  if (!activeDn.value) return
  editMetaSaving.value = true
  try {
    const res = await api.deliveryNotes.update(activeDn.value.id, { ...editMetaForm })
    activeDn.value = res.delivery_note
    editMetaModalOpen.value = false
    toast.success(`Delivery Note ${res.delivery_note.dn_number} berhasil diperbarui.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memperbarui Delivery Note.')
  } finally {
    editMetaSaving.value = false
  }
}

async function runCancelDN() {
  if (!cancelTarget.value) return
  cancelling.value = true
  try {
    await api.deliveryNotes.update(cancelTarget.value.id, { status: 'cancelled' })
    toast.success(`Delivery Note ${cancelTarget.value.dn_number} dibatalkan.`)
    cancelTarget.value = null
    detailModalOpen.value = false
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membatalkan Delivery Note.')
  } finally {
    cancelling.value = false
  }
}

async function runDeleteDN(cascade = false) {
  const target = cascade ? cascadeDeleteState.value?.target : deleteTarget.value
  if (!target) return
  deleting.value = true
  try {
    await api.deliveryNotes.delete(target.id, cascade)
    toast.success(
      cascade
        ? `Surat Jalan ${target.dn_number} beserta seluruh data terkait berhasil dihapus.`
        : `Surat Jalan ${target.dn_number} berhasil dihapus.`,
    )
    deleteTarget.value = null
    cascadeDeleteState.value = null
    if (activeDn.value?.id === target.id) {
      activeDn.value = null
      detailModalOpen.value = false
    }
    await loadAll(true)
    markSynced()
  } catch (err) {
    const linked = !cascade ? extractCascadeDeleteItems(err) : null
    if (linked && linked.length > 0) {
      deleteTarget.value = null
      cascadeDeleteState.value = { target, linkedItems: linked }
    } else {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus Surat Jalan.')
    }
  } finally {
    deleting.value = false
  }
}

async function handlePrintPdf(dn: DeliveryNoteRecord) {
  downloadingId.value = dn.id
  try {
    await downloadDeliveryNotePdf(dn, settings.value)
    toast.success(`PDF Delivery Note ${dn.dn_number} berhasil diunduh.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat PDF Delivery Note.')
  } finally {
    downloadingId.value = null
  }
}

function goCreateSalesInvoice(dnId: string) {
  detailModalOpen.value = false
  router.push({ path: '/faktur-penjualan', query: { dn: dnId } })
}

function dnStatusBadge(st: DeliveryNoteStatus) {
  if (st === 'delivered') return 'badge-success'
  if (st === 'cancelled') return 'badge-danger'
  return 'badge-info'
}

function dnStatusLabel(st: DeliveryNoteStatus) {
  if (st === 'delivered') return dict.value.dn.statusDelivered
  if (st === 'cancelled') return dict.value.dn.statusCancelled
  return dict.value.dn.statusIssued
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
            :placeholder="dict.dn.searchPlaceholder"
          />
        </div>
        <div class="precision-tabs-inline">
          <button type="button" class="tab-btn" :class="{ active: sourceFilter === 'all' }" @click="sourceFilter = 'all'">
            {{ dict.dn.filterAll }} ({{ deliveryNotes.length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: sourceFilter === 'po' }" @click="sourceFilter = 'po'">
            {{ dict.dn.filterPo }}
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: sourceFilter === 'stock_out' }"
            @click="sourceFilter = 'stock_out'"
          >
            {{ dict.dn.filterNonPo }}
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: sourceFilter === 'unbilled' }"
            @click="sourceFilter = 'unbilled'"
          >
            {{ dict.dn.filterUnbilled }}
          </button>
        </div>
      </div>

      <div class="precision-toolbar-right">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="filteredDNs.length === 0"
          @click="downloadDeliveryNoteReportPdf(filteredDNs, settings)"
        >
          <FileDown :size="16" />
          {{ isEn ? 'PDF Report' : 'Laporan PDF' }}
        </button>
        <button type="button" class="btn btn-secondary" @click="router.push('/faktur-penjualan')">
          <FileText :size="16" />
          {{ dict.invoice.title }}
        </button>
        <button type="button" class="btn btn-primary" @click="openCreateModal('po')">
          <Plus :size="16" />
          {{ dict.dn.createBtn }}
        </button>
      </div>
    </div>

    <div class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredDNs.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ dict.dn.numberCol }}</th>
              <th>{{ dict.dn.sourceCol }}</th>
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ dict.common.patientName }}</th>
              <th
                class="sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  {{ dict.dn.deliveryDateCol }}
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th>{{ dict.common.subtotal }} / PPN</th>
              <th>{{ dict.common.grandTotal }}</th>
              <th>{{ dict.common.status }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="dn in paginatedDNs"
              :key="dn.id"
              :style="dn.status === 'cancelled' ? 'opacity: 0.6' : ''"
            >
              <td>
                <code class="code-chip">{{ dn.dn_number }}</code>
                <div class="text-xs text-muted" style="margin-top: 3px">{{ dn.items.length }} item</div>
              </td>
              <td>
                <span v-if="dn.source_type === 'po'" class="badge badge-info">{{ dn.po_number }}</span>
                <span v-else class="badge badge-neutral">Non-PO ({{ dn.stock_out_batch_code }})</span>
                <div v-if="!dn.is_billable" class="text-xs text-muted" style="margin-top: 2px">Non-Tagihan</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ dn.customer_name }}</div>
                <div class="text-xs text-muted">
                  {{ dn.patient_name ? `Pasien: ${dn.patient_name}` : dn.customer_address || '-' }}
                  <span
                    v-if="dn.is_jr_care"
                    class="badge badge-info"
                    style="margin-left: 6px; padding: 1px 6px; font-size: 10px"
                  >
                    JR Care
                  </span>
                </div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(dn.delivery_date) }}</td>
              <td class="text-xs num">
                <div>{{ formatRupiah(dn.subtotal) }}</div>
                <div class="text-muted">PPN {{ dn.ppn_percent }}%: {{ formatRupiah(dn.ppn_amount) }}</div>
              </td>
              <td class="num font-bold">{{ formatRupiah(dn.grand_total) }}</td>
              <td>
                <span class="badge" :class="dnStatusBadge(dn.status)">{{ dnStatusLabel(dn.status) }}</span>
                <div v-if="dn.fully_invoiced" class="text-xs" style="color: #047857; font-weight: 700; margin-top: 2px">
                  {{ dict.dn.billedBadge }}
                </div>
              </td>
              <td>
                <div class="precision-actions">
                  <button type="button" class="btn btn-secondary btn-sm btn-icon" :title="dict.common.detail" @click="openDetail(dn)">
                    <Eye :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    :title="dict.dn.downloadBtn"
                    :disabled="downloadingId === dn.id"
                    @click="handlePrintPdf(dn)"
                  >
                    <FileDown :size="14" />
                  </button>
                  <button
                    v-if="dn.status !== 'cancelled' && dn.is_billable && !dn.fully_invoiced"
                    type="button"
                    class="btn btn-primary btn-sm"
                    :title="dict.dn.makeInvoiceBtn"
                    @click="goCreateSalesInvoice(dn.id)"
                  >
                    <FileText :size="13" />
                    {{ isEn ? 'Invoice' : 'Faktur' }}
                  </button>
                  <button
                    v-if="dn.status !== 'cancelled'"
                    type="button"
                    class="btn btn-amber btn-sm btn-icon"
                    :title="isEn ? 'Return Goods' : 'Retur Barang'"
                    @click="router.push({ path: '/retur-barang', query: { dn: dn.id } })"
                  >
                    <RotateCcw :size="14" />
                  </button>
                  <button
                    v-if="dn.status !== 'cancelled'"
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    title="Update penerima & status"
                    @click="openEditMeta(dn)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus Surat Jalan"
                    @click="deleteTarget = dn"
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
        v-if="!loading && filteredDNs.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredDNs.length"
        :item-label="isEn ? 'delivery notes' : 'surat jalan'"
      />
    </div>

    <ModalDialog
      :open="createModalOpen"
      :title="dict.dn.createModalTitle"
      :subtitle="dict.dn.createModalSub"
      size="lg"
      accent="emerald"
      @close="createModalOpen = false"
    >
      <template #icon><FileCheck2 :size="19" /></template>

      <form id="dn-create-form" @submit.prevent="submitCreateDN">
        <div v-if="createError" class="alert alert-danger" style="margin-bottom: 12px">
          <AlertTriangle :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ createError }}</span>
        </div>
        <div v-if="hasStockCapWarning" class="alert alert-warning" style="margin-bottom: 12px">
          <AlertTriangle :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>
            Sebagian stok gudang lebih kecil dari sisa PO — <strong>Qty Kirim</strong> otomatis disesuaikan dengan stok tersedia di gudang untuk pengiriman bertahap (atau hapus centang potong stok jika ingin menerbitkan Surat Jalan sebelum stok datang).
          </span>
        </div>
        <div class="tabs" style="margin-bottom: 14px">
          <button
            type="button"
            class="tab-btn"
            :class="{ active: createForm.source_type === 'po' }"
            @click="createForm.source_type = 'po'"
          >
            <Truck :size="14" />
            Dari Purchase Order ({{ eligiblePOs.length }})
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: createForm.source_type === 'stock_out' }"
            @click="createForm.source_type = 'stock_out'"
          >
            <FileCheck2 :size="14" />
            Dari Barang Keluar Non-PO ({{ eligibleNonPOBatches.length }})
          </button>
        </div>

        <div class="form-grid" style="margin-bottom: 14px">
          <div v-if="createForm.source_type === 'po'" class="form-group full">
            <label class="form-label">Pilih Purchase Order (PO) <span class="req">*</span></label>
            <SearchableSelect
              v-model="createForm.po_id"
              :options="poSelectOptions"
              placeholder="-- Pilih PO aktif --"
              search-placeholder="Cari nomor PO atau customer..."
              required
            />
          </div>
          <div v-else class="form-group full">
            <label class="form-label">Pilih Batch Barang Keluar Non-PO <span class="req">*</span></label>
            <SearchableSelect
              v-model="createForm.stock_out_batch_code"
              :options="nonPOBatchOptions"
              placeholder="-- Pilih batch barang keluar --"
              search-placeholder="Cari nomor batch atau customer..."
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label">Tanggal Pengiriman <span class="req">*</span></label>
            <DateInput v-model="createForm.delivery_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">PPN (%)</label>
            <div class="input-addon-wrap">
              <FormattedNumberInput v-model="createForm.ppn_percent" :min="0" :max="100" plain placeholder="Isi PPN" class="input num" />
              <span class="input-addon">%</span>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.dn.preparedBy }}</label>
            <input v-model="createForm.prepared_by" type="text" class="input" />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.dn.approvedBy }}</label>
            <input v-model="createForm.approved_by" type="text" class="input" />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.dn.receivedBy }}</label>
            <input v-model="createForm.received_by" type="text" class="input" />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.common.notes }}</label>
            <input v-model="createForm.notes" type="text" class="input" />
          </div>
          <div class="form-group full">
            <label
              style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--text-primary); cursor: pointer"
            >
              <input v-model="createForm.is_jr_care" type="checkbox" style="width: 16px; height: 16px" />
              <span>{{ isEn ? 'JR Care Patient — show JR Care code on Delivery Note & PDF' : 'Pasien JR Care — tampilkan Kode JR Care di Surat Jalan & PDF' }}</span>
            </label>
          </div>
        </div>

        <div v-if="createForm.source_type === 'po' && createForm.poLines.length > 0" class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px; margin-bottom: 14px">
          <table class="table">
            <thead>
              <tr>
                <th>{{ createForm.is_jr_care ? 'Kode / JR Care' : 'Kode Barang' }}</th>
                <th class="col-entity">Nama Barang</th>
                <th>Sisa PO</th>
                <th>Stok Gudang</th>
                <th style="width: 110px">Qty Kirim</th>
                <th>Harga</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in createForm.poLines" :key="l.po_item_id">
                <td>
                  <code>{{ l.kode_barang }}</code>
                  <div v-if="createForm.is_jr_care && l.code_jr_care" class="text-xs text-muted">{{ l.code_jr_care }}</div>
                </td>
                <td class="col-entity">
                  <div class="font-bold">{{ l.nama_barang }} ({{ l.ukuran }})</div>
                </td>
                <td class="num">{{ l.max_ship_qty }} {{ l.satuan }}</td>
                <td class="num">
                  <span
                    class="badge"
                    :class="l.on_hand_stock < l.max_ship_qty ? 'badge-warning' : 'badge-success'"
                  >
                    {{ l.on_hand_stock }} {{ l.satuan }}
                  </span>
                </td>
                <td>
                  <FormattedNumberInput
                    v-model="l.ship_qty"
                    :min="0"
                    :max="
                      !selectedPoDetail?.stock_deducted && createForm.deduct_stock
                        ? Math.min(l.max_ship_qty, l.on_hand_stock)
                        : l.max_ship_qty
                    "
                    plain
                    placeholder="Isi qty"
                    class="input input-sm num"
                  />
                </td>
                <td class="num text-xs">{{ formatRupiah(l.unit_price) }}/{{ l.satuan }}</td>
                <td class="num font-bold">{{ formatRupiah((Number(l.ship_qty) || 0) * l.unit_price) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="createForm.source_type === 'stock_out' && selectedNonPOBatch" class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px; margin-bottom: 14px">
          <table class="table">
            <thead>
              <tr>
                <th>{{ createForm.is_jr_care ? 'Kode / JR Care' : 'Kode Barang' }}</th>
                <th class="col-entity">Nama Barang</th>
                <th>Qty</th>
                <th>Harga</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in selectedNonPOBatch.rows" :key="r.id">
                <td>
                  <code>{{ r.kode_barang }}</code>
                  <div v-if="createForm.is_jr_care && r.code_jr_care" class="text-xs text-muted">{{ r.code_jr_care }}</div>
                </td>
                <td class="col-entity font-bold">{{ r.nama_barang }} ({{ r.ukuran }})</td>
                <td class="num">{{ r.jumlah }} {{ r.satuan }}</td>
                <td class="num text-xs">{{ formatRupiah(r.unit_price || 0) }}/{{ r.satuan }}</td>
                <td class="num font-bold">{{ formatRupiah(r.subtotal || r.jumlah * (r.unit_price || 0)) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 12px">
          <div>
            <div class="summary-cell-label">Subtotal</div>
            <div class="summary-cell-val num">{{ formatRupiah(createSubtotal) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">PPN ({{ createForm.ppn_percent }}%)</div>
            <div class="summary-cell-val num">{{ formatRupiah(createPpnAmount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Grand Total DN</div>
            <div class="summary-cell-val num" style="color: var(--brand)">{{ formatRupiah(createGrandTotal) }}</div>
          </div>
        </div>

        <label class="alert alert-info" style="cursor: pointer; margin-bottom: 0; align-items: flex-start">
          <input v-model="createForm.deduct_stock" type="checkbox" style="margin-top: 3px; width: 16px; height: 16px" />
          <div>
            <strong>Potong Stok Fisik (On Hand) &amp; Lepas Reserved Stock saat Delivery Note diterbitkan.</strong>
            <div class="text-xs" style="margin-top: 2px">
              Jika PO/Barang Keluar sudah dipotong stok sebelumnya, sistem otomatis tidak memotong ulang (anti double-deduct).
            </div>
          </div>
        </label>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">{{ dict.common.cancel }}</button>
        <button type="submit" form="dn-create-form" class="btn btn-primary" :disabled="createSaving">
          {{ createSaving ? dict.common.saving : dict.dn.submitBtn }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="detailModalOpen"
      :title="activeDn ? `${dict.dn.title} ${activeDn.dn_number}` : dict.common.detail"
      :subtitle="
        activeDn
          ? `${activeDn.customer_name} • ${activeDn.po_number || dict.common.nonPo} • ${formatDateID(activeDn.delivery_date)}`
          : ''
      "
      size="lg"
      accent="emerald"
      @close="detailModalOpen = false"
    >
      <template #icon><FileCheck2 :size="19" /></template>

      <div v-if="activeDn" style="display: flex; flex-direction: column; gap: 14px">
        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">{{ dict.common.subtotal }}</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(activeDn.subtotal) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">PPN ({{ activeDn.ppn_percent }}%)</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(activeDn.ppn_amount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.common.grandTotal }}</div>
            <div class="summary-cell-val num" style="color: var(--brand)">{{ formatRupiah(activeDn.grand_total) }}</div>
          </div>
        </div>

        <div class="card" style="padding: 12px 14px; background: #f9fbfa">
          <div class="form-grid" style="gap: 8px">
            <div class="text-sm"><strong>{{ dict.common.customer }}:</strong> {{ activeDn.customer_name }}</div>
            <div class="text-sm">
              <strong>{{ dict.common.patientName }}:</strong> {{ activeDn.patient_name || '-' }}
              <span
                v-if="activeDn.is_jr_care"
                class="badge badge-info"
                style="margin-left: 6px; padding: 1px 6px; font-size: 10.5px"
              >
                JR Care
              </span>
            </div>
            <div class="text-sm"><strong>{{ dict.po.poNumber }}:</strong> {{ activeDn.po_number || dict.common.nonPo }}</div>
            <div class="text-sm"><strong>{{ dict.dn.receivedBy }}:</strong> {{ activeDn.received_by || '-' }}</div>
            <div class="text-sm full"><strong>{{ dict.po.deliveryAddress }}:</strong> {{ activeDn.customer_address || '-' }}</div>
          </div>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px">
          <table class="table">
            <thead>
              <tr>
                <th>No</th>
                <th>{{ dict.common.itemCode }}</th>
                <th v-if="activeDn.is_jr_care">{{ dict.common.jrCareCode }}</th>
                <th class="col-entity">{{ dict.common.itemName }}</th>
                <th>{{ dict.common.qty }}</th>
                <th>{{ dict.common.price }}</th>
                <th>{{ dict.common.total }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(it, idx) in activeDn.items" :key="it.id">
                <td class="num">{{ idx + 1 }}</td>
                <td><code>{{ it.kode_barang }}</code></td>
                <td v-if="activeDn.is_jr_care"><code>{{ it.code_jr_care || '-' }}</code></td>
                <td class="col-entity font-bold">{{ it.nama_barang }} {{ it.ukuran ? `(${it.ukuran})` : '' }}</td>
                <td class="num font-bold">{{ it.qty }} {{ it.satuan }}</td>
                <td class="num text-xs">{{ formatRupiah(it.unit_price) }}/{{ it.satuan }}</td>
                <td class="num font-bold">{{ formatRupiah(it.subtotal) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailModalOpen = false">Tutup</button>
        <button
          v-if="activeDn"
          type="button"
          class="btn btn-danger-outline"
          @click="deleteTarget = activeDn"
        >
          <Trash2 :size="14" />
          Hapus SJ
        </button>
        <button
          v-if="activeDn && activeDn.status !== 'cancelled'"
          type="button"
          class="btn btn-danger-outline"
          @click="cancelTarget = activeDn"
        >
          <Ban :size="14" />
          Batalkan DN
        </button>
        <button
          v-if="activeDn"
          type="button"
          class="btn btn-outline-brand"
          :disabled="downloadingId === activeDn.id"
          @click="handlePrintPdf(activeDn)"
        >
          <FileDown :size="15" />
          Unduh PDF Delivery Note
        </button>
        <button
          v-if="activeDn && activeDn.status !== 'cancelled' && activeDn.is_billable && !activeDn.fully_invoiced"
          type="button"
          class="btn btn-primary"
          @click="goCreateSalesInvoice(activeDn.id)"
        >
          <FileText :size="15" />
          Buat Faktur Penjualan
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editMetaModalOpen"
      :title="activeDn ? `Update Delivery Note ${activeDn.dn_number}` : 'Update Delivery Note'"
      subtitle="Nomor Delivery Note tetap terkunci permanen; perbarui penerima atau status pengiriman"
      size="md"
      accent="amber"
      @close="editMetaModalOpen = false"
    >
      <template #icon><Pencil :size="18" /></template>
      <form id="dn-edit-meta-form" @submit.prevent="submitEditMeta">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Tanggal Pengiriman</label>
            <DateInput v-model="editMetaForm.delivery_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">Status Pengiriman</label>
            <SearchableSelect
              v-model="editMetaForm.status"
              :options="[
                { value: 'issued', label: 'Terbit / Dalam Pengiriman' },
                { value: 'delivered', label: 'Sudah Diterima Customer' },
              ]"
            />
          </div>
          <div class="form-group">
            <label class="form-label">Prepared By</label>
            <input v-model="editMetaForm.prepared_by" type="text" class="input" />
          </div>
          <div class="form-group">
            <label class="form-label">Approved By</label>
            <input v-model="editMetaForm.approved_by" type="text" class="input" />
          </div>
          <div class="form-group full">
            <label class="form-label">Received By / Nama Penerima</label>
            <input v-model="editMetaForm.received_by" type="text" class="input" placeholder="Nama penerima di RS / Customer" />
          </div>
          <div class="form-group full">
            <label class="form-label">Keterangan</label>
            <input v-model="editMetaForm.notes" type="text" class="input" />
          </div>
          <div class="form-group full" style="margin-bottom: 0">
            <label
              style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--text-primary); cursor: pointer"
            >
              <input v-model="editMetaForm.is_jr_care" type="checkbox" style="width: 16px; height: 16px" />
              <span>{{ isEn ? 'JR Care Patient — show JR Care code on Delivery Note & PDF' : 'Pasien JR Care — tampilkan Kode JR Care di Surat Jalan & PDF' }}</span>
            </label>
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="editMetaModalOpen = false">Batal</button>
        <button type="submit" form="dn-edit-meta-form" class="btn btn-amber" :disabled="editMetaSaving">
          {{ editMetaSaving ? 'Menyimpan...' : 'Simpan Perubahan' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(cancelTarget)"
      title="Batalkan Delivery Note"
      :message="
        cancelTarget
          ? `Batalkan Delivery Note '${cancelTarget.dn_number}'? Delivery Note yang sudah memiliki Faktur Penjualan aktif tidak dapat dibatalkan.`
          : ''
      "
      confirm-text="Ya, Batalkan DN"
      variant="danger"
      :loading="cancelling"
      @confirm="runCancelDN"
      @close="cancelTarget = null"
    />

    <ConfirmModal
      :open="Boolean(deleteTarget)"
      title="Hapus Surat Jalan"
      :message="
        deleteTarget
          ? `Anda yakin ingin menghapus permanen Surat Jalan '${deleteTarget.dn_number}' (${deleteTarget.customer_name})? Stok fisik yang dipotong oleh Surat Jalan ini akan dikembalikan dan status PO terkait diperbarui.`
          : ''
      "
      confirm-text="Ya, Hapus Surat Jalan"
      variant="danger"
      :loading="deleting"
      @confirm="runDeleteDN(false)"
      @close="deleteTarget = null"
    />

    <CascadeDeleteModal
      :open="Boolean(cascadeDeleteState)"
      title="Hapus Surat Jalan & Data Terkait?"
      :target-label="cascadeDeleteState ? `${cascadeDeleteState.target.dn_number} (${cascadeDeleteState.target.customer_name})` : ''"
      :linked-items="cascadeDeleteState?.linkedItems || []"
      :loading="deleting"
      @confirm="runDeleteDN(true)"
      @close="cascadeDeleteState = null"
    />
  </div>
</template>
