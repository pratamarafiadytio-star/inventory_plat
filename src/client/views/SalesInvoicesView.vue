<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CreditCard,
  Eye,
  FileCheck2,
  FileDown,
  FileText,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-vue-next'
import type { AppSettings, DeliveryNoteRecord, LinkedDeleteItem, SalesInvoiceRecord, SalesInvoiceStatus } from '@shared/types'
import { api, extractCascadeDeleteItems } from '@/lib/api'
import { formatDateID, formatRupiah, todayISO } from '@/lib/format'
import { downloadSalesInvoicePdf, downloadSalesInvoiceReportPdf } from '@/lib/pdf'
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

const route = useRoute()
const router = useRouter()
const { dict, isEn } = useI18n()
const toast = useToast()

const invoices = ref<SalesInvoiceRecord[]>([])
const deliveryNotes = ref<DeliveryNoteRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const statusFilter = ref<'all' | SalesInvoiceStatus>('all')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const createModalOpen = ref(false)
const createSaving = ref(false)
const createForm = reactive({
  delivery_note_id: '',
  invoice_date: todayISO(),
  ppn_percent: 11,
  pph_percent: 0,
  is_jr_care: false,
  notes: '',
  lines: [] as Array<{
    delivery_note_item_id: string
    kode_barang: string
    code_jr_care: string
    nama_barang: string
    ukuran: string
    satuan: string
    max_qty: number
    qty: number
    unit_price: number
  }>,
})

const detailModalOpen = ref(false)
const activeInvoice = ref<SalesInvoiceRecord | null>(null)
const cancelTarget = ref<SalesInvoiceRecord | null>(null)
const cancelling = ref(false)
const deleteTarget = ref<SalesInvoiceRecord | null>(null)
const deleting = ref(false)
const cascadeDeleteState = ref<{
  target: SalesInvoiceRecord
  linkedItems: LinkedDeleteItem[]
} | null>(null)
const downloadingId = ref<string | null>(null)

const billableDNs = computed(() =>
  deliveryNotes.value.filter((d) => d.status !== 'cancelled' && d.is_billable && !d.fully_invoiced),
)

const dnSelectOptions = computed(() =>
  billableDNs.value.map((d) => ({
    value: d.id,
    label: `${d.dn_number} — ${d.customer_name}`,
    sublabel: `${d.po_number || 'Non-PO'}${d.patient_name ? ' • Pasien: ' + d.patient_name : ''}`,
    badge: formatRupiah(d.grand_total),
  })),
)

const selectedDN = computed(() => deliveryNotes.value.find((d) => d.id === createForm.delivery_note_id) || null)

function syncLinesFromDN(dnId: string) {
  const dn = deliveryNotes.value.find((d) => d.id === dnId)
  if (!dn) {
    createForm.lines = []
    return
  }
  createForm.ppn_percent = dn.ppn_percent ?? settings.value?.default_ppn_percent ?? 11
  createForm.is_jr_care = Boolean(dn.is_jr_care)
  createForm.lines = dn.items
    .map((it) => {
      const rem = it.remaining_billable_qty ?? it.qty
      return {
        delivery_note_item_id: it.id,
        kode_barang: it.kode_barang,
        code_jr_care: it.code_jr_care || '',
        nama_barang: it.nama_barang,
        ukuran: it.ukuran,
        satuan: it.satuan,
        max_qty: rem,
        qty: rem,
        unit_price: it.unit_price,
      }
    })
    .filter((l) => l.max_qty > 0)
}

watch(
  () => createForm.delivery_note_id,
  (id) => {
    if (createModalOpen.value) syncLinesFromDN(id)
  },
)

watch(
  deliveryNotes,
  () => {
    if (createModalOpen.value && createForm.delivery_note_id && createForm.lines.length === 0) {
      syncLinesFromDN(createForm.delivery_note_id)
    }
  },
)

const createSubtotal = computed(() =>
  createForm.lines.reduce((s, l) => s + Math.max(0, Number(l.qty) || 0) * l.unit_price, 0),
)
const createPpnAmount = computed(() =>
  Math.round((createSubtotal.value * Math.max(0, Number(createForm.ppn_percent) || 0)) / 100),
)
const createPphAmount = computed(() =>
  Math.round((createSubtotal.value * Math.max(0, Number(createForm.pph_percent) || 0)) / 100),
)
const createGrandTotal = computed(() => createSubtotal.value + createPpnAmount.value + createPphAmount.value)

const filteredInvoices = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = invoices.value.filter((inv) => {
    if (statusFilter.value !== 'all' && inv.status !== statusFilter.value) return false
    if (!q) return true
    return (
      inv.invoice_number.toLowerCase().includes(q) ||
      inv.dn_number.toLowerCase().includes(q) ||
      inv.po_number.toLowerCase().includes(q) ||
      inv.customer_name.toLowerCase().includes(q) ||
      inv.patient_name.toLowerCase().includes(q)
    )
  })
  return [...list].sort((a, b) => {
    const da = a.invoice_date || ''
    const db = b.invoice_date || ''
    const cmp = da.localeCompare(db) || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedInvoices = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredInvoices.value.slice(start, start + pageSize.value)
})
watch([search, statusFilter, dateSortDir], () => {
  currentPage.value = 1
})

function checkRoutePrefill() {
  const dnQuery = String(route.query.dn || '')
  if (dnQuery) {
    router.replace({ path: '/faktur-penjualan' })
    void openCreateModal(dnQuery)
  }
}

async function loadAll(silent = false) {
  if (!silent && invoices.value.length === 0) loading.value = true
  try {
    const [invRes, dnRes, setRes] = await Promise.all([
      api.salesInvoices.list(),
      api.deliveryNotes.list(),
      api.settings.get(),
    ])
    invoices.value = invRes.invoices
    deliveryNotes.value = dnRes.delivery_notes
    settings.value = setRes.settings
    if (createModalOpen.value && createForm.delivery_note_id && createForm.lines.length === 0) {
      syncLinesFromDN(createForm.delivery_note_id)
    }
    checkRoutePrefill()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat Faktur Penjualan.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['sales-invoices', 'delivery-notes', 'customer-payments', 'settings'])
onActivated(checkRoutePrefill)

async function openCreateModal(dnId = '') {
  if (dnId && !deliveryNotes.value.some((d) => d.id === dnId)) {
    await loadAll(true)
  }
  const targetId = dnId || billableDNs.value[0]?.id || ''
  createForm.delivery_note_id = targetId
  createForm.invoice_date = todayISO()
  createForm.pph_percent = 0
  createForm.notes = ''
  createModalOpen.value = true
  syncLinesFromDN(targetId)
}

async function submitCreateInvoice() {
  if (!createForm.delivery_note_id) {
    toast.error('Pilih Delivery Note terlebih dahulu.')
    return
  }
  if (createForm.lines.length === 0) {
    syncLinesFromDN(createForm.delivery_note_id)
  }
  const itemsPayload = createForm.lines
    .filter((l) => Number(l.qty) > 0)
    .map((l) => ({ delivery_note_item_id: l.delivery_note_item_id, qty: Math.floor(Number(l.qty)) }))
  if (itemsPayload.length === 0) {
    toast.error('Minimal 1 barang memiliki jumlah ditagihkan > 0.')
    return
  }

  createSaving.value = true
  try {
    const res = await api.salesInvoices.create({
      delivery_note_id: createForm.delivery_note_id,
      invoice_date: createForm.invoice_date,
      ppn_percent: Number(createForm.ppn_percent) || 0,
      pph_percent: Number(createForm.pph_percent) || 0,
      is_jr_care: createForm.is_jr_care,
      notes: createForm.notes,
      items: itemsPayload,
    })
    createModalOpen.value = false
    activeInvoice.value = res.invoice
    detailModalOpen.value = true
    toast.success(`Faktur Penjualan ${res.invoice.invoice_number} berhasil diterbitkan dari ${res.invoice.dn_number}.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menerbitkan Faktur Penjualan.')
  } finally {
    createSaving.value = false
  }
}

async function runCancelInvoice() {
  if (!cancelTarget.value) return
  cancelling.value = true
  try {
    await api.salesInvoices.cancel(cancelTarget.value.id)
    toast.success(`Faktur Penjualan ${cancelTarget.value.invoice_number} dibatalkan.`)
    cancelTarget.value = null
    detailModalOpen.value = false
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membatalkan Faktur Penjualan.')
  } finally {
    cancelling.value = false
  }
}

async function runDeleteInvoice(cascade = false) {
  const target = cascade ? cascadeDeleteState.value?.target : deleteTarget.value
  if (!target) return
  deleting.value = true
  try {
    await api.salesInvoices.delete(target.id, cascade)
    toast.success(
      cascade
        ? `Faktur Penjualan ${target.invoice_number} beserta pembayaran terkait berhasil dihapus.`
        : `Faktur Penjualan ${target.invoice_number} berhasil dihapus.`,
    )
    deleteTarget.value = null
    cascadeDeleteState.value = null
    if (activeInvoice.value?.id === target.id) {
      activeInvoice.value = null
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
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus Faktur Penjualan.')
    }
  } finally {
    deleting.value = false
  }
}

async function handlePrintPdf(inv: SalesInvoiceRecord) {
  downloadingId.value = inv.id
  try {
    await downloadSalesInvoicePdf(inv, settings.value)
    toast.success(`PDF Faktur Penjualan ${inv.invoice_number} berhasil diunduh.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat PDF Faktur Penjualan.')
  } finally {
    downloadingId.value = null
  }
}

function statusBadge(st: SalesInvoiceStatus) {
  if (st === 'paid') return 'badge-success'
  if (st === 'partial') return 'badge-warning'
  if (st === 'cancelled') return 'badge-neutral'
  return 'badge-danger'
}

function statusLabel(st: SalesInvoiceStatus) {
  const i = dict.value.invoice
  if (st === 'paid') return i.statusPaid
  if (st === 'partial') return i.statusPartial
  if (st === 'cancelled') return i.statusCancelled
  return i.statusUnpaid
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
            :placeholder="dict.invoice.searchPlaceholder"
          />
        </div>
        <div class="precision-tabs-inline">
          <button type="button" class="tab-btn" :class="{ active: statusFilter === 'all' }" @click="statusFilter = 'all'">
            {{ dict.common.all }} ({{ invoices.length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: statusFilter === 'unpaid' }" @click="statusFilter = 'unpaid'">
            {{ dict.invoice.statusUnpaid }}
          </button>
          <button type="button" class="tab-btn" :class="{ active: statusFilter === 'partial' }" @click="statusFilter = 'partial'">
            {{ dict.invoice.statusPartial }}
          </button>
          <button type="button" class="tab-btn" :class="{ active: statusFilter === 'paid' }" @click="statusFilter = 'paid'">
            {{ dict.invoice.statusPaid }}
          </button>
        </div>
      </div>

      <div class="precision-toolbar-right">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="filteredInvoices.length === 0"
          @click="downloadSalesInvoiceReportPdf(filteredInvoices, settings)"
        >
          <FileDown :size="16" />
          {{ isEn ? 'PDF Report' : 'Laporan PDF' }}
        </button>
        <button type="button" class="btn btn-secondary" @click="router.push('/pembayaran')">
          <CreditCard :size="16" />
          {{ dict.payments.title }}
        </button>
        <button type="button" class="btn btn-primary" :disabled="billableDNs.length === 0" @click="openCreateModal()">
          <Plus :size="16" />
          {{ dict.invoice.createBtn }} ({{ billableDNs.length }})
        </button>
      </div>
    </div>

    <div class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredInvoices.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ dict.invoice.numberCol }}</th>
              <th>{{ dict.invoice.refCol }}</th>
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ dict.common.patientName }}</th>
              <th
                class="sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  {{ dict.common.date }}
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th>{{ dict.invoice.totalCol }}</th>
              <th>{{ dict.invoice.paidRemCol }}</th>
              <th>{{ dict.common.status }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="inv in paginatedInvoices"
              :key="inv.id"
              :style="inv.status === 'cancelled' ? 'opacity: 0.6' : ''"
            >
              <td><code class="code-chip">{{ inv.invoice_number }}</code></td>
              <td>
                <span class="badge badge-info">{{ inv.dn_number }}</span>
                <div class="text-xs text-muted" style="margin-top: 2px">{{ inv.po_number || 'Non-PO' }}</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ inv.customer_name }}</div>
                <div class="text-xs text-muted">
                  {{ inv.patient_name ? `Pasien: ${inv.patient_name}` : '-' }}
                  <span
                    v-if="inv.is_jr_care"
                    class="badge badge-info"
                    style="margin-left: 6px; padding: 1px 6px; font-size: 10px"
                  >
                    JR Care
                  </span>
                </div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(inv.invoice_date) }}</td>
              <td class="num font-bold">
                {{ formatRupiah(inv.grand_total) }}
                <div class="text-xs text-muted">
                  <span v-if="inv.ppn_percent > 0">PPN {{ inv.ppn_percent }}%</span>
                </div>
              </td>
              <td class="text-xs num">
                <div style="color: #047857; font-weight: 700">Bayar: {{ formatRupiah(inv.paid_amount) }}</div>
                <div :style="inv.remaining_amount > 0 ? 'color: #dc2626; font-weight: 700' : 'color: #6b7280'">
                  Sisa: {{ formatRupiah(inv.remaining_amount) }}
                </div>
              </td>
              <td>
                <span class="badge" :class="statusBadge(inv.status)">{{ statusLabel(inv.status) }}</span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    title="Lihat detail faktur"
                    @click="activeInvoice = inv; detailModalOpen = true"
                  >
                    <Eye :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Unduh PDF Faktur Penjualan"
                    :disabled="downloadingId === inv.id"
                    @click="handlePrintPdf(inv)"
                  >
                    <FileDown :size="14" />
                  </button>
                  <button
                    v-if="inv.status !== 'cancelled' && inv.remaining_amount > 0"
                    type="button"
                    class="btn btn-primary btn-sm"
                    @click="router.push({ path: '/pembayaran', query: { customer: inv.customer_id || inv.customer_name } })"
                  >
                    <CreditCard :size="13" />
                    {{ dict.invoice.payBtn }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus Faktur Penjualan"
                    @click="deleteTarget = inv"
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
        v-if="!loading && filteredInvoices.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredInvoices.length"
        :item-label="isEn ? 'invoices' : 'faktur'"
      />
    </div>

    <ModalDialog
      :open="createModalOpen"
      :title="dict.invoice.createModalTitle"
      :subtitle="dict.invoice.createModalSub"
      size="lg"
      accent="emerald"
      @close="createModalOpen = false"
    >
      <template #icon><FileText :size="19" /></template>

      <form id="sales-invoice-create-form" @submit.prevent="submitCreateInvoice">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group full">
            <label class="form-label">Pilih Delivery Note <span class="req">*</span></label>
            <SearchableSelect
              v-model="createForm.delivery_note_id"
              :options="dnSelectOptions"
              placeholder="-- Pilih Delivery Note belum ditagih --"
              search-placeholder="Cari nomor DN atau customer..."
              required
            />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Faktur <span class="req">*</span></label>
            <DateInput v-model="createForm.invoice_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">Keterangan</label>
            <input v-model="createForm.notes" type="text" class="input" placeholder="Opsional" />
          </div>
          <div class="form-group">
            <label class="form-label">PPN (%)</label>
            <div class="input-addon-wrap">
              <FormattedNumberInput v-model="createForm.ppn_percent" :min="0" :max="100" plain placeholder="Isi PPN" class="input num" />
              <span class="input-addon">%</span>
            </div>
          </div>
          <div class="form-group full">
            <label
              style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--text-primary); cursor: pointer"
            >
              <input v-model="createForm.is_jr_care" type="checkbox" style="width: 16px; height: 16px" />
              <span>{{ isEn ? 'JR Care Patient — show JR Care code on Invoice & PDF' : 'Pasien JR Care — tampilkan Kode JR Care di Faktur & PDF' }}</span>
            </label>
          </div>
        </div>

        <div v-if="selectedDN" class="card" style="padding: 10px 14px; background: #f9fbfa; margin-bottom: 12px; font-size: 13px">
          <strong>{{ selectedDN.customer_name }}</strong>
          <span v-if="selectedDN.patient_name"> &bull; Pasien: <strong>{{ selectedDN.patient_name }}</strong></span>
          <span> &bull; Referensi: <code>{{ selectedDN.po_number || 'Non-PO' }}</code></span>
        </div>

        <div v-if="createForm.lines.length > 0" class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px; margin-bottom: 14px">
          <table class="table">
            <thead>
              <tr>
                <th>{{ createForm.is_jr_care ? 'Kode / JR Care' : 'Kode Barang' }}</th>
                <th class="col-entity">Nama Barang</th>
                <th>Sisa Belum Ditagih</th>
                <th style="width: 110px">Qty Tagih</th>
                <th>Harga</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in createForm.lines" :key="l.delivery_note_item_id">
                <td>
                  <code>{{ l.kode_barang }}</code>
                  <div v-if="createForm.is_jr_care && l.code_jr_care" class="text-xs text-muted">{{ l.code_jr_care }}</div>
                </td>
                <td class="col-entity font-bold">{{ l.nama_barang }} ({{ l.ukuran }})</td>
                <td class="num">{{ l.max_qty }} {{ l.satuan }}</td>
                <td>
                  <FormattedNumberInput v-model="l.qty" :min="0" :max="l.max_qty" plain placeholder="Isi qty" class="input input-sm num" />
                </td>
                <td class="num text-xs">{{ formatRupiah(l.unit_price) }}/{{ l.satuan }}</td>
                <td class="num font-bold">{{ formatRupiah((Number(l.qty) || 0) * l.unit_price) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">Subtotal</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(createSubtotal) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">PPN ({{ createForm.ppn_percent }}%)</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(createPpnAmount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Total Tagihan</div>
            <div class="summary-cell-val num" style="color: var(--brand)">{{ formatRupiah(createGrandTotal) }}</div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">Batal</button>
        <button type="submit" form="sales-invoice-create-form" class="btn btn-primary" :disabled="createSaving">
          {{ createSaving ? 'Menerbitkan...' : 'Terbitkan Faktur Penjualan' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="detailModalOpen"
      :title="activeInvoice ? `Faktur Penjualan ${activeInvoice.invoice_number}` : 'Detail Faktur'"
      :subtitle="
        activeInvoice
          ? `${activeInvoice.customer_name} • Ref DN: ${activeInvoice.dn_number} • ${formatDateID(activeInvoice.invoice_date)}`
          : ''
      "
      size="lg"
      accent="emerald"
      @close="detailModalOpen = false"
    >
      <template #icon><FileText :size="19" /></template>

      <div v-if="activeInvoice" style="display: flex; flex-direction: column; gap: 14px">
        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">Subtotal</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(activeInvoice.subtotal) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">PPN ({{ activeInvoice.ppn_percent }}%)</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(activeInvoice.ppn_amount) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Grand Total</div>
            <div class="summary-cell-val num" style="color: var(--brand)">{{ formatRupiah(activeInvoice.grand_total) }}</div>
          </div>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px">
          <table class="table">
            <thead>
              <tr>
                <th>No</th>
                <th>{{ dict.common.itemCode }}</th>
                <th v-if="activeInvoice.is_jr_care">{{ dict.common.jrCareCode }}</th>
                <th class="col-entity">{{ dict.common.itemName }}</th>
                <th>{{ dict.common.qty }}</th>
                <th>{{ dict.common.price }}</th>
                <th>{{ dict.common.total }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(it, idx) in activeInvoice.items" :key="it.id">
                <td class="num">{{ idx + 1 }}</td>
                <td><code>{{ it.kode_barang }}</code></td>
                <td v-if="activeInvoice.is_jr_care"><code>{{ it.code_jr_care || '-' }}</code></td>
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
          v-if="activeInvoice"
          type="button"
          class="btn btn-danger-outline"
          @click="deleteTarget = activeInvoice"
        >
          <Trash2 :size="14" />
          Hapus Faktur
        </button>
        <button
          v-if="activeInvoice && activeInvoice.status !== 'cancelled' && activeInvoice.paid_amount === 0"
          type="button"
          class="btn btn-danger-outline"
          @click="cancelTarget = activeInvoice"
        >
          <Ban :size="14" />
          Batalkan Faktur
        </button>
        <button
          v-if="activeInvoice && activeInvoice.status !== 'cancelled'"
          type="button"
          class="btn btn-amber"
          @click="detailModalOpen = false; router.push({ path: '/retur-barang', query: { dn: activeInvoice.delivery_note_id, inv: activeInvoice.id } })"
        >
          <RotateCcw :size="15" />
          {{ isEn ? 'Return Goods' : 'Retur Barang' }}
        </button>
        <button
          v-if="activeInvoice"
          type="button"
          class="btn btn-outline-brand"
          :disabled="downloadingId === activeInvoice.id"
          @click="handlePrintPdf(activeInvoice)"
        >
          <FileDown :size="15" />
          Unduh PDF Faktur
        </button>
        <button
          v-if="activeInvoice && activeInvoice.status !== 'cancelled' && activeInvoice.remaining_amount > 0"
          type="button"
          class="btn btn-primary"
          @click="detailModalOpen = false; router.push({ path: '/pembayaran', query: { customer: activeInvoice.customer_id || activeInvoice.customer_name } })"
        >
          <CreditCard :size="15" />
          Catat Pembayaran
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(cancelTarget)"
      title="Batalkan Faktur Penjualan"
      :message="
        cancelTarget
          ? `Batalkan Faktur '${cancelTarget.invoice_number}'? Faktur yang sudah memiliki pembayaran tidak dapat dibatalkan.`
          : ''
      "
      confirm-text="Ya, Batalkan Faktur"
      variant="danger"
      :loading="cancelling"
      @confirm="runCancelInvoice"
      @close="cancelTarget = null"
    />

    <ConfirmModal
      :open="Boolean(deleteTarget)"
      title="Hapus Faktur Penjualan"
      :message="
        deleteTarget
          ? `Anda yakin ingin menghapus permanen Faktur '${deleteTarget.invoice_number}' (${deleteTarget.customer_name})? Surat Jalan terkait akan kembali tersedia untuk difakturkan ulang.`
          : ''
      "
      confirm-text="Ya, Hapus Faktur"
      variant="danger"
      :loading="deleting"
      @confirm="runDeleteInvoice(false)"
      @close="deleteTarget = null"
    />

    <CascadeDeleteModal
      :open="Boolean(cascadeDeleteState)"
      title="Hapus Faktur & Pembayaran Terkait?"
      :target-label="cascadeDeleteState ? `${cascadeDeleteState.target.invoice_number} (${cascadeDeleteState.target.customer_name})` : ''"
      :linked-items="cascadeDeleteState?.linkedItems || []"
      :loading="deleting"
      @confirm="runDeleteInvoice(true)"
      @close="cascadeDeleteState = null"
    />
  </div>
</template>
