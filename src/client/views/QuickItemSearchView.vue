<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowDown,
  ArrowUp,
  Boxes,
  Building2,
  Eye,
  FileCheck2,
  FileDown,
  FileText,
  History,
  Image as ImageIcon,
  Package,
  RotateCcw,
  Search,
  X,
} from 'lucide-vue-next'
import type {
  AppSettings,
  DeliveryNoteRecord,
  GoodsReturnRecord,
  Item,
  SalesInvoiceRecord,
  StockMovementRecord,
} from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateTimeID, formatRupiah } from '@/lib/format'
import { resolveMediaUrl } from '@/lib/media'
import { downloadDeliveryNotePdf, downloadGoodsReturnPdf, downloadSalesInvoicePdf } from '@/lib/pdf'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useI18n } from '@/composables/useI18n'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'

type SearchCategory = 'items' | 'dn' | 'invoice' | 'return'

const router = useRouter()
const toast = useToast()
const { dict, isEn } = useI18n()

const activeCategory = ref<SearchCategory>('items')
const items = ref<Item[]>([])
const deliveryNotes = ref<DeliveryNoteRecord[]>([])
const salesInvoices = ref<SalesInvoiceRecord[]>([])
const goodsReturns = ref<GoodsReturnRecord[]>([])
const settings = ref<AppSettings | null>(null)

const loading = ref(true)
const docsLoaded = ref(false)
const docsLoading = ref(false)
const query = ref('')
const selectedCustomer = ref('')
const statusFilter = ref<'all' | 'available' | 'reserved' | 'empty'>('all')
const dateSortDir = ref<'desc' | 'asc'>('desc')

const activeItem = ref<Item | null>(null)
const movements = ref<StockMovementRecord[]>([])
const movementsLoading = ref(false)
const downloadingId = ref<string | null>(null)

function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

function compareDate(a: string, b: string): number {
  const va = (a || '').slice(0, 10)
  const vb = (b || '').slice(0, 10)
  return dateSortDir.value === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
}

async function loadItems(silent = false) {
  if (!silent && items.value.length === 0) loading.value = true
  try {
    const res = await api.items.list()
    items.value = res.items
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat daftar barang.')
  } finally {
    loading.value = false
  }
}

async function loadDocuments(silent = false) {
  if (!silent && !docsLoaded.value) docsLoading.value = true
  try {
    const [dnRes, invRes, retRes, setRes] = await Promise.all([
      api.deliveryNotes.list(),
      api.salesInvoices.list(),
      api.returns.list(),
      api.settings.get(),
    ])
    deliveryNotes.value = dnRes.delivery_notes
    salesInvoices.value = invRes.invoices
    goodsReturns.value = retRes.returns
    settings.value = setRes.settings
    docsLoaded.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data dokumen.')
  } finally {
    docsLoading.value = false
  }
}

watch(activeCategory, (cat) => {
  selectedCustomer.value = ''
  if (cat !== 'items' && !docsLoaded.value) {
    void loadDocuments(false)
  }
})

useSyncOnActivate(
  () => {
    void loadItems(true)
    if (docsLoaded.value || activeCategory.value !== 'items') {
      void loadDocuments(true)
    }
  },
  ['items', 'pos', 'stock-in', 'stock-out', 'delivery-notes', 'sales-invoices', 'returns'],
)

const matchedItems = computed(() => {
  const q = query.value.trim().toLowerCase()
  return items.value.filter((it) => {
    const onHand = it.stok ?? 0
    const reserved = it.reserved_stock ?? 0
    const avail = it.available_stock ?? onHand
    if (statusFilter.value === 'available' && avail <= 0) return false
    if (statusFilter.value === 'reserved' && reserved <= 0) return false
    if (statusFilter.value === 'empty' && avail > 0) return false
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

const matchedDeliveryNotes = computed(() => {
  const q = query.value.trim().toLowerCase()
  const cust = selectedCustomer.value.trim().toLowerCase()
  return deliveryNotes.value
    .filter((dn) => {
      if (cust && dn.customer_name.trim().toLowerCase() !== cust) return false
      if (!q) return true
      return (
        dn.dn_number.toLowerCase().includes(q) ||
        dn.po_number.toLowerCase().includes(q) ||
        dn.customer_name.toLowerCase().includes(q) ||
        dn.patient_name.toLowerCase().includes(q) ||
        dn.items.some(
          (i) =>
            i.nama_barang.toLowerCase().includes(q) ||
            i.kode_barang.toLowerCase().includes(q) ||
            (i.code_jr_care || '').toLowerCase().includes(q),
        )
      )
    })
    .sort((a, b) => compareDate(a.po_date || a.delivery_date, b.po_date || b.delivery_date))
})

const matchedSalesInvoices = computed(() => {
  const q = query.value.trim().toLowerCase()
  const cust = selectedCustomer.value.trim().toLowerCase()
  return salesInvoices.value
    .filter((inv) => {
      if (cust && inv.customer_name.trim().toLowerCase() !== cust) return false
      if (!q) return true
      return (
        inv.invoice_number.toLowerCase().includes(q) ||
        inv.dn_number.toLowerCase().includes(q) ||
        inv.po_number.toLowerCase().includes(q) ||
        inv.customer_name.toLowerCase().includes(q) ||
        inv.patient_name.toLowerCase().includes(q) ||
        inv.items.some(
          (i) =>
            i.nama_barang.toLowerCase().includes(q) ||
            i.kode_barang.toLowerCase().includes(q) ||
            (i.code_jr_care || '').toLowerCase().includes(q),
        )
      )
    })
    .sort((a, b) => compareDate(a.invoice_date, b.invoice_date))
})

const matchedReturns = computed(() => {
  const q = query.value.trim().toLowerCase()
  const cust = selectedCustomer.value.trim().toLowerCase()
  return goodsReturns.value
    .filter((r) => {
      if (cust && r.customer_name.trim().toLowerCase() !== cust) return false
      if (!q) return true
      return (
        r.return_number.toLowerCase().includes(q) ||
        r.invoice_number.toLowerCase().includes(q) ||
        r.dn_number.toLowerCase().includes(q) ||
        r.customer_name.toLowerCase().includes(q) ||
        r.patient_name.toLowerCase().includes(q) ||
        r.items.some(
          (i) =>
            i.nama_barang.toLowerCase().includes(q) ||
            i.kode_barang.toLowerCase().includes(q) ||
            (i.code_jr_care || '').toLowerCase().includes(q) ||
            i.reason.toLowerCase().includes(q),
        )
      )
    })
    .sort((a, b) => compareDate(a.return_date, b.return_date))
})

const customerListForActiveTab = computed(() => {
  const counts = new Map<string, number>()
  const source =
    activeCategory.value === 'dn'
      ? deliveryNotes.value
      : activeCategory.value === 'invoice'
        ? salesInvoices.value
        : activeCategory.value === 'return'
          ? goodsReturns.value
          : []
  for (const row of source) {
    const name = (row.customer_name || '').trim()
    if (!name) continue
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name))
})

const summaryStats = computed(() => {
  const list = matchedItems.value
  return {
    count: list.length,
    onHand: list.reduce((s, it) => s + (it.available_stock ?? it.stok ?? 0), 0),
    reserved: list.reduce((s, it) => s + (it.reserved_stock || 0), 0),
    available: list.reduce((s, it) => s + (it.available_stock ?? it.stok ?? 0), 0),
  }
})

const dynamicPlaceholder = computed(() => {
  if (activeCategory.value === 'dn') {
    return isEn.value
      ? 'Type Delivery Note No. (DN/...), PO No., Customer, or Patient...'
      : 'Ketik No. Surat Jalan (DN/...), No. PO, Nama Pelanggan, atau Pasien...'
  }
  if (activeCategory.value === 'invoice') {
    return isEn.value
      ? 'Type Sales Invoice No. (FP/...), DN No., Customer, or Patient...'
      : 'Ketik No. Faktur Penjualan (FP/...), No. DN, Nama Pelanggan, atau Pasien...'
  }
  if (activeCategory.value === 'return') {
    return isEn.value
      ? 'Type Return No. (RTR/...), Invoice No., Customer, or Reason...'
      : 'Ketik No. Retur (RTR/...), No. Invoice, Nama Pelanggan, atau Alasan...'
  }
  return isEn.value
    ? 'Type Item Code, JR Care No., Item Name, or Specification...'
    : 'Ketik Kode Barang, No. JR Care, Nama Barang, atau Spesifikasi...'
})

async function openDetail(item: Item) {
  activeItem.value = item
  movements.value = []
  movementsLoading.value = true
  try {
    const res = await api.stockMovements.list(item.id, 40)
    movements.value = res.movements
  } catch {
    movements.value = []
  } finally {
    movementsLoading.value = false
  }
}

async function handleDownloadDn(dn: DeliveryNoteRecord) {
  downloadingId.value = dn.id
  try {
    await downloadDeliveryNotePdf(dn, settings.value)
  } finally {
    downloadingId.value = null
  }
}

async function handleDownloadInvoice(inv: SalesInvoiceRecord) {
  downloadingId.value = inv.id
  try {
    await downloadSalesInvoicePdf(inv, settings.value)
  } finally {
    downloadingId.value = null
  }
}

async function handleDownloadReturn(ret: GoodsReturnRecord) {
  downloadingId.value = ret.id
  try {
    await downloadGoodsReturnPdf(ret, settings.value)
  } finally {
    downloadingId.value = null
  }
}

function movementLabel(type: StockMovementRecord['movement_type']): string {
  const mapId: Record<StockMovementRecord['movement_type'], string> = {
    stock_in: 'Barang Masuk',
    stock_out: 'Barang Keluar',
    return_in: 'Retur Barang (Balikan)',
    po_reserve: 'Reservasi PO',
    po_release: 'Lepas Reservasi',
    po_dispatch: 'Kirim PO',
    dn_dispatch: 'Surat Jalan',
    opname_adjust: 'Stok Opname',
    reversal: 'Pembatalan',
  }
  const mapEn: Record<StockMovementRecord['movement_type'], string> = {
    stock_in: 'Stock In',
    stock_out: 'Stock Out',
    return_in: 'Goods Return',
    po_reserve: 'PO Reserve',
    po_release: 'Release Reserve',
    po_dispatch: 'PO Dispatch',
    dn_dispatch: 'Delivery Note',
    opname_adjust: 'Stock Count',
    reversal: 'Reversal',
  }
  return (isEn.value ? mapEn : mapId)[type] || type
}

onMounted(() => {
  void loadItems(false)
})
</script>

<template>
  <div class="desktop-table-page">
    <div class="card" style="margin-bottom: 14px; padding: 18px 20px">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px">
            <Search :size="18" style="color: var(--brand)" />
            {{ dict.quickSearch.title }}
          </h2>
          <p class="card-subtitle" style="margin: 0">{{ dict.quickSearch.subtitle }}</p>
        </div>

        <div v-if="activeCategory === 'items'" style="display: flex; gap: 8px; flex-wrap: wrap">
          <span class="badge badge-neutral">{{ summaryStats.count }} {{ isEn ? 'items' : 'barang' }}</span>
          <span class="badge badge-info">{{ dict.common.onHand }}: {{ summaryStats.onHand }}</span>
          <span class="badge badge-warning">{{ dict.common.reserved }}: {{ summaryStats.reserved }}</span>
          <span class="badge badge-success">{{ dict.common.available }}: {{ summaryStats.available }}</span>
        </div>
        <div v-else style="display: flex; gap: 8px; flex-wrap: wrap">
          <span class="badge badge-info">
            {{
              activeCategory === 'dn'
                ? `${matchedDeliveryNotes.length} ${isEn ? 'Delivery Notes' : 'Surat Jalan'}`
                : activeCategory === 'invoice'
                  ? `${matchedSalesInvoices.length} ${isEn ? 'Sales Invoices' : 'Faktur Penjualan'}`
                  : `${matchedReturns.length} ${isEn ? 'Returns' : 'Retur Barang'}`
            }}
          </span>
        </div>
      </div>

      <div class="tabs" style="margin-top: 14px; margin-bottom: 12px">
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeCategory === 'items' }"
          @click="activeCategory = 'items'"
        >
          <Boxes :size="15" />
          {{ isEn ? 'Items' : 'Barang' }} ({{ items.length }})
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeCategory === 'dn' }"
          @click="activeCategory = 'dn'"
        >
          <FileCheck2 :size="15" />
          {{ isEn ? 'Delivery Note No.' : 'Nomor Surat Jalan (DN)' }}
          <span v-if="docsLoaded" class="tab-count-pill">{{ deliveryNotes.length }}</span>
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeCategory === 'invoice' }"
          @click="activeCategory = 'invoice'"
        >
          <FileText :size="15" />
          {{ isEn ? 'Sales Invoice No.' : 'Nomor Faktur Penjualan' }}
          <span v-if="docsLoaded" class="tab-count-pill">{{ salesInvoices.length }}</span>
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeCategory === 'return' }"
          @click="activeCategory = 'return'"
        >
          <RotateCcw :size="15" />
          {{ isEn ? 'Return No.' : 'Nomor Retur Barang' }}
          <span v-if="docsLoaded" class="tab-count-pill">{{ goodsReturns.length }}</span>
        </button>
      </div>

      <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center">
        <div class="input-icon-wrap" style="flex: 1; min-width: 260px">
          <Search :size="17" class="input-icon-left" />
          <input
            v-model="query"
            type="text"
            class="input input-with-icon"
            style="height: 44px; font-size: 14px; padding-right: 38px"
            :placeholder="dynamicPlaceholder"
            autofocus
          />
          <button
            v-if="query"
            type="button"
            class="input-eye-btn"
            :title="isEn ? 'Clear search' : 'Bersihkan pencarian'"
            @click="query = ''"
          >
            <X :size="16" />
          </button>
        </div>

        <div v-if="activeCategory === 'items'" class="precision-tabs-inline">
          <button type="button" class="tab-btn" :class="{ active: statusFilter === 'all' }" @click="statusFilter = 'all'">
            {{ dict.quickSearch.filterAll }}
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: statusFilter === 'available' }"
            @click="statusFilter = 'available'"
          >
            {{ dict.quickSearch.filterAvailable }}
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: statusFilter === 'reserved' }"
            @click="statusFilter = 'reserved'"
          >
            {{ dict.quickSearch.filterReserved }}
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: statusFilter === 'empty' }"
            @click="statusFilter = 'empty'"
          >
            {{ dict.quickSearch.filterEmpty }}
          </button>
        </div>
      </div>

      <div
        v-if="activeCategory !== 'items' && customerListForActiveTab.length > 0"
        style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 12px"
      >
        <span class="text-xs font-bold text-muted" style="display: inline-flex; align-items: center; gap: 4px; margin-right: 4px">
          <Building2 :size="13" />
          {{ isEn ? 'Customers:' : 'Daftar Pelanggan:' }}
        </span>
        <button
          type="button"
          class="preset-pill"
          :class="{ active: selectedCustomer === '' }"
          @click="selectedCustomer = ''"
        >
          {{ dict.common.all }}
        </button>
        <button
          v-for="c in customerListForActiveTab"
          :key="c.name"
          type="button"
          class="preset-pill"
          :class="{ active: selectedCustomer === c.name }"
          @click="selectedCustomer = selectedCustomer === c.name ? '' : c.name"
        >
          {{ c.name }} ({{ c.count }})
        </button>
      </div>
    </div>

    <div v-if="activeCategory === 'items'" class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && matchedItems.length > 0" class="table">
          <thead>
            <tr>
              <th class="col-entity">{{ dict.common.itemName }} &amp; {{ dict.common.spec }}</th>
              <th>{{ dict.common.jrCareCode }}</th>
              <th>{{ dict.common.itemCode }}</th>
              <th>{{ dict.common.size }}</th>
              <th>{{ dict.common.unit }}</th>
              <th>{{ dict.common.onHand }}</th>
              <th>{{ dict.common.reserved }}</th>
              <th>{{ dict.common.available }}</th>
              <th>{{ dict.common.detail }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in matchedItems" :key="item.id" :style="item.is_active === false ? 'opacity: 0.62' : ''">
              <td class="col-entity">
                <div class="item-cell">
                  <div v-if="item.foto" class="thumb-btn thumb-sm" style="cursor: default">
                    <img :src="resolveMediaUrl(item.foto)" :alt="item.nama" loading="lazy" />
                  </div>
                  <div v-else class="thumb-empty thumb-sm">
                    <ImageIcon :size="14" />
                  </div>
                  <div>
                    <div class="font-bold">
                      {{ item.nama }}
                      <span v-if="item.is_active === false" class="badge badge-danger" style="margin-left: 5px; font-size: 10px">
                        {{ dict.common.inactive }}
                      </span>
                    </div>
                    <div class="text-xs text-muted">
                      {{ item.spesifikasi || formatRupiah(item.harga) + '/' + item.satuan }}
                    </div>
                  </div>
                </div>
              </td>
              <td>
                <code v-if="item.code_jr_care" style="background: #eef6ff; color: #1d4ed8">
                  {{ item.code_jr_care }}
                </code>
                <span v-else class="text-xs text-muted">-</span>
              </td>
              <td><code>{{ item.kode }}</code></td>
              <td><span class="badge badge-neutral">{{ item.ukuran }}</span></td>
              <td>{{ item.satuan }}</td>
              <td class="num font-bold">{{ item.available_stock ?? item.stok ?? 0 }}</td>
              <td class="num">
                <span v-if="(item.reserved_stock || 0) > 0" class="badge badge-warning">
                  {{ item.reserved_stock || 0 }}
                </span>
                <span v-else class="text-muted">0</span>
              </td>
              <td class="num">
                <span
                  class="badge"
                  :class="(item.available_stock ?? item.stok) <= 0 ? 'badge-danger' : 'badge-success'"
                >
                  {{ item.available_stock ?? item.stok }} {{ item.satuan }}
                </span>
              </td>
              <td>
                <button type="button" class="btn btn-secondary btn-sm" @click="openDetail(item)">
                  <Eye :size="14" />
                  {{ dict.common.detail }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">{{ dict.quickSearch.notFound }}</div>
      </div>
    </div>

    <div v-else-if="activeCategory === 'dn'" class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!docsLoading && matchedDeliveryNotes.length > 0" class="table">
          <thead>
            <tr>
              <th>DN no.</th>
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ dict.common.patientName }}</th>
              <th class="sortable-th" style="cursor: pointer; user-select: none" @click="toggleDateSort">
                <span style="display: inline-flex; align-items: center; gap: 4px">
                  {{ dict.common.date }}
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th class="col-entity">{{ isEn ? 'Items' : 'Rincian Barang' }}</th>
              <th>{{ dict.common.grandTotal }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="dn in matchedDeliveryNotes" :key="dn.id">
              <td>
                <code class="code-chip">{{ dn.dn_number }}</code>
                <div class="text-xs text-muted" style="margin-top: 2px">{{ dn.po_number || 'Non-PO' }}</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ dn.customer_name }}</div>
                <div class="text-xs text-muted">{{ dn.patient_name ? `Pasien: ${dn.patient_name}` : '-' }}</div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(dn.po_date || dn.delivery_date) }}</td>
              <td class="col-entity text-xs">
                {{ dn.items.map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', ') }}
              </td>
              <td class="num font-bold">{{ formatRupiah(dn.grand_total) }}</td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Unduh PDF"
                    :disabled="downloadingId === dn.id"
                    @click="handleDownloadDn(dn)"
                  >
                    <FileDown :size="14" />
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" @click="router.push('/delivery-note')">
                    {{ isEn ? 'Open' : 'Buka' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="docsLoading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">{{ dict.common.noData }}</div>
      </div>
    </div>

    <div v-else-if="activeCategory === 'invoice'" class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!docsLoading && matchedSalesInvoices.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ dict.invoice.numberCol }}</th>
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ dict.common.patientName }}</th>
              <th class="sortable-th" style="cursor: pointer; user-select: none" @click="toggleDateSort">
                <span style="display: inline-flex; align-items: center; gap: 4px">
                  {{ dict.common.date }}
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th>{{ dict.invoice.totalCol }}</th>
              <th>{{ dict.invoice.paidRemCol }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="inv in matchedSalesInvoices" :key="inv.id">
              <td>
                <code class="code-chip">{{ inv.invoice_number }}</code>
                <div class="text-xs text-muted" style="margin-top: 2px">{{ inv.dn_number }}</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ inv.customer_name }}</div>
                <div class="text-xs text-muted">{{ inv.patient_name ? `Pasien: ${inv.patient_name}` : '-' }}</div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(inv.invoice_date) }}</td>
              <td class="num font-bold">{{ formatRupiah(inv.grand_total) }}</td>
              <td class="text-xs num">
                <div style="color: #047857; font-weight: 700">{{ formatRupiah(inv.paid_amount) }}</div>
                <div :style="inv.remaining_amount > 0 ? 'color: #dc2626; font-weight: 700' : 'color: #6b7280'">
                  {{ formatRupiah(inv.remaining_amount) }}
                </div>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Unduh PDF"
                    :disabled="downloadingId === inv.id"
                    @click="handleDownloadInvoice(inv)"
                  >
                    <FileDown :size="14" />
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" @click="router.push('/faktur-penjualan')">
                    {{ isEn ? 'Open' : 'Buka' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="docsLoading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">{{ dict.common.noData }}</div>
      </div>
    </div>

    <div v-else class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!docsLoading && matchedReturns.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ isEn ? 'Return No.' : 'No. Retur' }}</th>
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ dict.common.patientName }}</th>
              <th class="sortable-th" style="cursor: pointer; user-select: none" @click="toggleDateSort">
                <span style="display: inline-flex; align-items: center; gap: 4px">
                  {{ dict.common.date }}
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th class="col-entity">{{ isEn ? 'Items & Reason' : 'Barang & Alasan Retur' }}</th>
              <th>{{ isEn ? 'Returned Qty' : 'Qty Balikan' }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ret in matchedReturns" :key="ret.id">
              <td>
                <code class="code-chip">{{ ret.return_number }}</code>
                <div class="text-xs text-muted" style="margin-top: 2px">{{ ret.invoice_number }}</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ ret.customer_name }}</div>
                <div class="text-xs text-muted">{{ ret.patient_name ? `Pasien: ${ret.patient_name}` : '-' }}</div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(ret.return_date) }}</td>
              <td class="col-entity text-xs">
                <div class="font-semibold">{{ ret.items.map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', ') }}</div>
                <div class="text-muted">{{ ret.items.map((x) => x.reason).filter((x) => x && x !== '-').join('; ') || '-' }}</div>
              </td>
              <td class="num"><span class="badge badge-success font-bold">+{{ ret.total_qty }}</span></td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Unduh PDF Nota Retur"
                    :disabled="downloadingId === ret.id"
                    @click="handleDownloadReturn(ret)"
                  >
                    <FileDown :size="14" />
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" @click="router.push('/retur-barang')">
                    {{ isEn ? 'Open' : 'Buka' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="docsLoading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">{{ dict.common.noData }}</div>
      </div>
    </div>

    <ModalDialog
      :open="Boolean(activeItem)"
      :title="activeItem ? `${activeItem.nama} (${activeItem.ukuran})` : dict.common.detail"
      :subtitle="
        activeItem
          ? `${dict.common.itemCode}: ${activeItem.kode}${activeItem.code_jr_care ? ' • ' + dict.common.jrCareCode + ': ' + activeItem.code_jr_care : ''}`
          : ''
      "
      size="lg"
      accent="emerald"
      @close="activeItem = null"
    >
      <template #icon>
        <Package :size="19" />
      </template>

      <div v-if="activeItem" style="display: flex; flex-direction: column; gap: 16px">
        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">{{ dict.common.onHand }}</div>
            <div class="summary-cell-val num">{{ activeItem.available_stock ?? activeItem.stok }} {{ activeItem.satuan }}</div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.common.reserved }}</div>
            <div class="summary-cell-val num" style="color: #b45309">
              {{ activeItem.reserved_stock || 0 }} {{ activeItem.satuan }}
            </div>
          </div>
          <div>
            <div class="summary-cell-label">{{ dict.common.available }}</div>
            <div
              class="summary-cell-val num"
              :style="(activeItem.available_stock ?? activeItem.stok) <= 0 ? 'color: #dc2626' : 'color: #047857'"
            >
              {{ activeItem.available_stock ?? activeItem.stok }} {{ activeItem.satuan }}
            </div>
          </div>
        </div>

        <div class="card" style="padding: 14px 16px; background: #f9fbfa">
          <div class="form-grid">
            <div>
              <div class="text-xs text-muted">{{ dict.common.itemCode }}</div>
              <div class="font-bold"><code>{{ activeItem.kode }}</code></div>
            </div>
            <div>
              <div class="text-xs text-muted">{{ dict.common.jrCareCode }}</div>
              <div class="font-bold"><code>{{ activeItem.code_jr_care || '-' }}</code></div>
            </div>
            <div>
              <div class="text-xs text-muted">{{ dict.common.size }} / {{ dict.common.unit }}</div>
              <div class="font-bold">{{ activeItem.ukuran }} / {{ activeItem.satuan }}</div>
            </div>
            <div>
              <div class="text-xs text-muted">{{ dict.common.unitPrice }}</div>
              <div class="font-bold num">{{ formatRupiah(activeItem.harga) }}/{{ activeItem.satuan }}</div>
            </div>
            <div class="full">
              <div class="text-xs text-muted">{{ dict.common.spec }}</div>
              <div class="font-semibold">{{ activeItem.spesifikasi || '-' }}</div>
            </div>
          </div>
        </div>

        <div>
          <div style="display: flex; align-items: center; gap: 7px; margin-bottom: 10px">
            <History :size="15" style="color: var(--brand)" />
            <span class="font-bold text-sm">{{ dict.quickSearch.movementHistory }}</span>
          </div>
          <div v-if="movementsLoading" class="text-sm text-muted">{{ dict.common.loading }}</div>
          <div v-else-if="movements.length === 0" class="alert alert-info" style="margin-bottom: 0">
            <Boxes :size="15" />
            <span>{{ dict.quickSearch.noMovement }}</span>
          </div>
          <div v-else class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px; max-height: 260px; overflow-y: auto">
            <table class="table">
              <thead>
                <tr>
                  <th>{{ isEn ? 'Time' : 'Waktu' }}</th>
                  <th>{{ isEn ? 'Type' : 'Jenis' }}</th>
                  <th>Ref</th>
                  <th>{{ dict.common.onHand }}</th>
                  <th>{{ dict.common.reserved }}</th>
                  <th>{{ dict.common.available }}</th>
                  <th class="col-entity">{{ dict.common.notes }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="mv in movements" :key="mv.id">
                  <td class="text-xs num">{{ formatDateTimeID(mv.created_at) }}</td>
                  <td><span class="badge badge-neutral">{{ movementLabel(mv.movement_type) }}</span></td>
                  <td><code>{{ mv.reference_number || '-' }}</code></td>
                  <td class="num font-bold">
                    {{ mv.available_after }}
                    <span
                      v-if="mv.qty_change !== 0"
                      class="text-xs"
                      :style="mv.qty_change > 0 ? 'color: #059669' : 'color: #dc2626'"
                    >
                      ({{ mv.qty_change > 0 ? '+' : '' }}{{ mv.qty_change }})
                    </span>
                  </td>
                  <td class="num">
                    {{ mv.reserved_after }}
                    <span v-if="mv.reserved_change !== 0" class="text-xs text-muted">
                      ({{ mv.reserved_change > 0 ? '+' : '' }}{{ mv.reserved_change }})
                    </span>
                  </td>
                  <td class="num font-bold text-brand">{{ mv.available_after }}</td>
                  <td class="col-entity text-xs">{{ mv.notes }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="activeItem = null">{{ dict.common.close }}</button>
      </template>
    </ModalDialog>
  </div>
</template>
