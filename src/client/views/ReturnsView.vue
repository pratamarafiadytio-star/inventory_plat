<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Eye,
  FileDown,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-vue-next'
import type {
  AppSettings,
  DeliveryNoteRecord,
  GoodsReturnRecord,
  SalesInvoiceRecord,
} from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, todayISO } from '@/lib/format'
import { downloadGoodsReturnPdf, downloadGoodsReturnReportPdf } from '@/lib/pdf'
import { useI18n } from '@/composables/useI18n'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

const route = useRoute()
const router = useRouter()
const { dict, isEn } = useI18n()
const toast = useToast()

const returns = ref<GoodsReturnRecord[]>([])
const deliveryNotes = ref<DeliveryNoteRecord[]>([])
const invoices = ref<SalesInvoiceRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const createModalOpen = ref(false)
const createSaving = ref(false)
const createForm = reactive({
  delivery_note_id: '',
  invoice_id: '',
  invoice_number: '',
  return_date: todayISO(),
  terms: 'Barang yang di kembalikan masih dalam keadaan baik dan segel utuh',
  notes: '',
  lines: [] as Array<{
    delivery_note_item_id: string
    kode_barang: string
    code_jr_care: string
    nama_barang: string
    ukuran: string
    satuan: string
    sent_qty: number
    max_return_qty: number
    qty: number | ''
    reason: string
  }>,
})

const detailModalOpen = ref(false)
const activeReturn = ref<GoodsReturnRecord | null>(null)
const cancelTarget = ref<GoodsReturnRecord | null>(null)
const cancelling = ref(false)
const deleteTarget = ref<GoodsReturnRecord | null>(null)
const deleting = ref(false)
const downloadingId = ref<string | null>(null)

const returnableDNs = computed(() =>
  deliveryNotes.value.filter(
    (d) =>
      d.status !== 'cancelled' &&
      d.items.some((it) => (it.remaining_returnable_qty ?? it.qty) > 0),
  ),
)

const dnSelectOptions = computed(() =>
  returnableDNs.value.map((d) => {
    const inv = invoices.value.find((i) => i.delivery_note_id === d.id && i.status !== 'cancelled')
    const subParts: string[] = []
    if (inv) subParts.push(`Faktur: ${inv.invoice_number}`)
    if (d.patient_name) subParts.push(`Pasien: ${d.patient_name}`)
    subParts.push(`Tgl ${formatDateID(d.delivery_date)}`)
    return {
      value: d.id,
      label: `${d.dn_number} — ${d.customer_name}`,
      sublabel: subParts.join(' • '),
      badge: `${d.items.reduce((s, it) => s + (it.remaining_returnable_qty ?? it.qty), 0)} unit`,
    }
  }),
)

const selectedDN = computed(() => deliveryNotes.value.find((d) => d.id === createForm.delivery_note_id) || null)

function syncLinesFromDN(dnId: string, preferredInvId = '') {
  const dn = deliveryNotes.value.find((d) => d.id === dnId)
  if (!dn) {
    createForm.lines = []
    createForm.invoice_id = ''
    createForm.invoice_number = ''
    return
  }
  const linkedInv =
    (preferredInvId
      ? invoices.value.find((i) => i.id === preferredInvId && i.status !== 'cancelled')
      : null) || invoices.value.find((i) => i.delivery_note_id === dn.id && i.status !== 'cancelled')

  createForm.invoice_id = linkedInv?.id || ''
  createForm.invoice_number = linkedInv?.invoice_number || dn.dn_number
  createForm.lines = dn.items
    .map((it) => {
      const maxRet = it.remaining_returnable_qty ?? it.qty
      return {
        delivery_note_item_id: it.id,
        kode_barang: it.kode_barang,
        code_jr_care: it.code_jr_care || '',
        nama_barang: it.nama_barang,
        ukuran: it.ukuran,
        satuan: it.satuan,
        sent_qty: it.qty,
        max_return_qty: maxRet,
        qty: '' as number | '',
        reason: '',
      }
    })
    .filter((l) => l.max_return_qty > 0)
}

watch(
  () => createForm.delivery_note_id,
  (id) => {
    if (createModalOpen.value) syncLinesFromDN(id)
  },
)

watch(deliveryNotes, () => {
  if (createModalOpen.value && createForm.delivery_note_id && createForm.lines.length === 0) {
    syncLinesFromDN(createForm.delivery_note_id, createForm.invoice_id)
  }
})

const totalCreateReturnQty = computed(() =>
  createForm.lines.reduce((s, l) => s + Math.max(0, Math.floor(Number(l.qty) || 0)), 0),
)

const overLimitLines = computed(() =>
  createForm.lines.filter((l) => Math.floor(Number(l.qty) || 0) > l.max_return_qty),
)

const filteredReturns = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = !q
    ? returns.value
    : returns.value.filter(
        (r) =>
          r.return_number.toLowerCase().includes(q) ||
          r.dn_number.toLowerCase().includes(q) ||
          r.invoice_number.toLowerCase().includes(q) ||
          r.customer_name.toLowerCase().includes(q) ||
          r.patient_name.toLowerCase().includes(q) ||
          r.items.some(
            (it) =>
              it.nama_barang.toLowerCase().includes(q) ||
              it.kode_barang.toLowerCase().includes(q) ||
              it.reason.toLowerCase().includes(q),
          ),
      )
  return [...list].sort((a, b) => {
    const da = a.return_date || ''
    const db = b.return_date || ''
    const cmp = da.localeCompare(db) || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const stats = computed(() => {
  const posted = returns.value.filter((r) => r.status !== 'cancelled')
  return {
    totalDocs: returns.value.length,
    activeDocs: posted.length,
    totalReturnedUnits: posted.reduce((s, r) => s + (r.total_qty || 0), 0),
    cancelledDocs: returns.value.filter((r) => r.status === 'cancelled').length,
  }
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedReturns = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredReturns.value.slice(start, start + pageSize.value)
})
watch([search, dateSortDir], () => {
  currentPage.value = 1
})

function checkRoutePrefill() {
  const dnQuery = String(route.query.dn || '')
  const invQuery = String(route.query.inv || '')
  if (dnQuery) {
    router.replace({ path: '/retur-barang' })
    void openCreateModal(dnQuery, invQuery)
  }
}

async function loadAll(silent = false) {
  if (!silent && returns.value.length === 0) loading.value = true
  try {
    const [retRes, dnRes, invRes, setRes] = await Promise.all([
      api.returns.list(),
      api.deliveryNotes.list(),
      api.salesInvoices.list(),
      api.settings.get(),
    ])
    returns.value = retRes.returns
    deliveryNotes.value = dnRes.delivery_notes
    invoices.value = invRes.invoices
    settings.value = setRes.settings
    if (createModalOpen.value && createForm.delivery_note_id && createForm.lines.length === 0) {
      syncLinesFromDN(createForm.delivery_note_id, createForm.invoice_id)
    }
    checkRoutePrefill()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data retur barang.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), [
  'returns',
  'delivery-notes',
  'sales-invoices',
  'items',
  'settings',
])
onActivated(checkRoutePrefill)

async function openCreateModal(dnId = '', invId = '') {
  if (dnId && !deliveryNotes.value.some((d) => d.id === dnId)) {
    await loadAll(true)
  }
  const targetDnId = dnId || ''
  createForm.delivery_note_id = targetDnId
  createForm.return_date = todayISO()
  createForm.terms = 'Barang yang di kembalikan masih dalam keadaan baik dan segel utuh'
  createForm.notes = ''
  createModalOpen.value = true
  syncLinesFromDN(targetDnId, invId)
}

async function submitCreateReturn() {
  if (!createForm.delivery_note_id) {
    toast.error(isEn.value ? 'Select a Delivery Note first.' : 'Pilih Surat Jalan terlebih dahulu.')
    return
  }
  const overLimit = createForm.lines.find((l) => Math.floor(Number(l.qty) || 0) > l.max_return_qty)
  if (overLimit) {
    toast.error(
      isEn.value
        ? `Return quantity for "${overLimit.nama_barang}" cannot exceed ${overLimit.max_return_qty} ${overLimit.satuan}.`
        : `Jumlah retur "${overLimit.nama_barang}" tidak boleh melebihi batas bisa diretur (${overLimit.max_return_qty} ${overLimit.satuan}).`,
    )
    return
  }

  const payloadItems = createForm.lines
    .filter((l) => Math.floor(Number(l.qty) || 0) > 0)
    .map((l) => ({
      delivery_note_item_id: l.delivery_note_item_id,
      qty: Math.floor(Number(l.qty) || 0),
      reason: l.reason.trim() || '-',
    }))
  if (payloadItems.length === 0) {
    toast.error(
      isEn.value
        ? 'Enter return quantity (> 0) for at least 1 item.'
        : 'Masukkan jumlah retur (> 0) pada minimal 1 barang.',
    )
    return
  }

  createSaving.value = true
  try {
    const res = await api.returns.create({
      delivery_note_id: createForm.delivery_note_id,
      invoice_id: createForm.invoice_id || null,
      invoice_number: createForm.invoice_number,
      return_date: createForm.return_date,
      terms: createForm.terms,
      notes: createForm.notes,
      items: payloadItems,
    })
    createModalOpen.value = false
    activeReturn.value = res.record
    detailModalOpen.value = true
    toast.success(
      isEn.value
        ? `Goods Return ${res.record.return_number} saved (+${res.record.total_qty} restored to stock).`
        : `Retur Barang ${res.record.return_number} berhasil dicatat (+${res.record.total_qty} unit masuk kembali ke stok).`,
    )
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan retur barang.')
  } finally {
    createSaving.value = false
  }
}

async function runCancelReturn() {
  if (!cancelTarget.value) return
  cancelling.value = true
  try {
    await api.returns.cancel(cancelTarget.value.id)
    toast.success(`Retur ${cancelTarget.value.return_number} dibatalkan & stok disesuaikan kembali.`)
    cancelTarget.value = null
    detailModalOpen.value = false
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membatalkan retur barang.')
  } finally {
    cancelling.value = false
  }
}

async function runDeleteReturn() {
  if (!deleteTarget.value) return
  deleting.value = true
  const target = deleteTarget.value
  try {
    await api.returns.delete(target.id)
    toast.success(`Retur ${target.return_number} berhasil dihapus.`)
    deleteTarget.value = null
    if (activeReturn.value?.id === target.id) {
      activeReturn.value = null
      detailModalOpen.value = false
    }
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus retur barang.')
  } finally {
    deleting.value = false
  }
}

async function handleDownloadPdf(ret: GoodsReturnRecord) {
  downloadingId.value = ret.id
  try {
    await downloadGoodsReturnPdf(ret, settings.value)
    toast.success(`PDF Nota Retur ${ret.return_number} berhasil diunduh.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat PDF Nota Retur.')
  } finally {
    downloadingId.value = null
  }
}

onMounted(() => loadAll(false))
</script>

<template>
  <div class="desktop-table-page">
    <div class="summary-strip" style="grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 14px">
      <div>
        <div class="summary-cell-label">{{ isEn ? 'Total Return Notes' : 'Total Nota Retur' }}</div>
        <div class="summary-cell-val num">{{ stats.totalDocs }}</div>
      </div>
      <div>
        <div class="summary-cell-label">{{ isEn ? 'Active Returns' : 'Retur Aktif' }}</div>
        <div class="summary-cell-val num" style="color: #047857">{{ stats.activeDocs }}</div>
      </div>
      <div>
        <div class="summary-cell-label">{{ isEn ? 'Returned Units (Back to Stock)' : 'Total Barang Balikan (Masuk Stok)' }}</div>
        <div class="summary-cell-val num" style="color: #047857">+{{ stats.totalReturnedUnits }}</div>
      </div>
      <div>
        <div class="summary-cell-label">{{ isEn ? 'Cancelled' : 'Dibatalkan' }}</div>
        <div class="summary-cell-val num text-muted">{{ stats.cancelledDocs }}</div>
      </div>
    </div>

    <div class="precision-toolbar">
      <div class="precision-toolbar-left">
        <div class="input-icon-wrap precision-search-box">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            :placeholder="isEn ? 'Search return no., invoice, DN, customer, reason...' : 'Cari No. Retur, No. Invoice, DN, pelanggan, alasan...'"
          />
        </div>
      </div>

      <div class="precision-toolbar-right">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="filteredReturns.length === 0"
          @click="downloadGoodsReturnReportPdf(filteredReturns, settings)"
        >
          <FileDown :size="16" />
          {{ isEn ? 'PDF Report' : 'Laporan PDF' }}
        </button>
        <button type="button" class="btn btn-primary" :disabled="returnableDNs.length === 0" @click="openCreateModal()">
          <Plus :size="16" />
          {{ isEn ? 'New Goods Return' : 'Buat Retur Barang' }} ({{ returnableDNs.length }})
        </button>
      </div>
    </div>

    <div class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredReturns.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ isEn ? 'Return No.' : 'No. Retur' }}</th>
              <th>{{ isEn ? 'Invoice / DN Ref.' : 'Ref. Invoice / DN' }}</th>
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
              <th class="col-entity">{{ isEn ? 'Items & Return Reason' : 'Barang & Alasan Retur' }}</th>
              <th>{{ isEn ? 'Returned Qty' : 'Qty Balikan' }}</th>
              <th>{{ dict.common.status }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in paginatedReturns"
              :key="r.id"
              :style="r.status === 'cancelled' ? 'opacity: 0.6' : ''"
            >
              <td><code class="code-chip">{{ r.return_number }}</code></td>
              <td>
                <span class="badge badge-info">{{ r.invoice_number }}</span>
                <div class="text-xs text-muted" style="margin-top: 2px">{{ r.dn_number }}</div>
              </td>
              <td class="col-entity">
                <div class="font-bold">{{ r.customer_name }}</div>
                <div class="text-xs text-muted">{{ r.patient_name ? `Pasien: ${r.patient_name}` : '-' }}</div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(r.return_date) }}</td>
              <td class="col-entity">
                <div class="text-sm font-semibold">
                  {{ r.items.map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', ') }}
                </div>
                <div class="text-xs text-muted">
                  {{ isEn ? 'Reason:' : 'Alasan:' }}
                  {{ r.items.map((x) => x.reason).filter((x) => x && x !== '-').join('; ') || '-' }}
                </div>
              </td>
              <td class="num">
                <span class="badge badge-success font-bold">+{{ r.total_qty }}</span>
              </td>
              <td>
                <span class="badge" :class="r.status === 'cancelled' ? 'badge-neutral' : 'badge-success'">
                  {{ r.status === 'cancelled' ? (isEn ? 'Cancelled' : 'Dibatalkan') : (isEn ? 'Restored to Stock' : 'Masuk Stok') }}
                </span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    :title="dict.common.detail"
                    @click="activeReturn = r; detailModalOpen = true"
                  >
                    <Eye :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    :title="isEn ? 'Download Return Note PDF' : 'Unduh PDF Nota Retur Barang'"
                    :disabled="downloadingId === r.id"
                    @click="handleDownloadPdf(r)"
                  >
                    <FileDown :size="14" />
                  </button>
                  <button
                    v-if="r.status !== 'cancelled'"
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    :title="isEn ? 'Cancel return' : 'Batalkan retur'"
                    @click="cancelTarget = r"
                  >
                    <Ban :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    :title="isEn ? 'Delete return' : 'Hapus retur barang'"
                    @click="deleteTarget = r"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">
          {{ isEn ? 'No goods returns recorded yet.' : 'Belum ada riwayat retur barang. Klik "Buat Retur Barang" dari pengiriman yang sudah terkirim.' }}
        </div>
      </div>
      <PaginationBar
        v-if="!loading && filteredReturns.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredReturns.length"
        :item-label="isEn ? 'returns' : 'retur'"
      />
    </div>

    <ModalDialog
      :open="createModalOpen"
      :title="isEn ? 'Create Goods Return Note' : 'Buat Retur Barang (Barang Balikan)'"
      :subtitle="
        isEn
          ? 'Returned units are automatically restored to warehouse stock and recorded in return & stock movement history.'
          : 'Barang yang diretur otomatis masuk kembali ke stok gudang dan tercatat sebagai barang balikan di riwayat stok.'
      "
      size="lg"
      accent="emerald"
      @close="createModalOpen = false"
    >
      <template #icon><RotateCcw :size="19" /></template>

      <form id="goods-return-form" @submit.prevent="submitCreateReturn">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group full">
            <label class="form-label">{{ isEn ? 'Select Shipped Delivery Note' : 'Pilih Surat Jalan / Pengiriman' }} <span class="req">*</span></label>
            <SearchableSelect
              v-model="createForm.delivery_note_id"
              :options="dnSelectOptions"
              :placeholder="isEn ? '-- Select Delivery Note --' : '-- Pilih Surat Jalan yang akan diretur --'"
              search-placeholder="Cari No. DN, No. Faktur, pelanggan..."
              required
            />
          </div>
          <div class="form-group">
            <label class="form-label">{{ isEn ? 'Invoice / Reference No. (Auto-Locked)' : 'No. Invoice / Referensi (Terkunci dari Surat Jalan)' }}</label>
            <input
              v-model="createForm.invoice_number"
              type="text"
              class="input"
              style="background: #f3f6f4; color: #374151; cursor: not-allowed"
              placeholder="Otomatis terisi setelah memilih Surat Jalan"
              readonly
              disabled
            />
          </div>
          <div class="form-group">
            <label class="form-label">{{ isEn ? 'Return Date' : 'Tanggal Retur' }} <span class="req">*</span></label>
            <DateInput v-model="createForm.return_date" required />
          </div>
          <div class="form-group full">
            <label class="form-label">{{ isEn ? 'Return Terms' : 'Ketentuan Retur (Tampil di PDF Nota Retur)' }}</label>
            <input v-model="createForm.terms" type="text" class="input" />
          </div>
        </div>

        <div v-if="selectedDN" class="card" style="padding: 10px 14px; background: #f9fbfa; margin-bottom: 12px; font-size: 13px">
          <strong>{{ isEn ? 'Sender:' : 'Pengirim:' }}</strong> {{ selectedDN.customer_name }}
          <span v-if="selectedDN.patient_name"> &bull; {{ dict.common.patientName }}: <strong>{{ selectedDN.patient_name }}</strong></span>
        </div>

        <div v-if="createForm.lines.length > 0" class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px; margin-bottom: 14px">
          <table class="table">
            <thead>
              <tr>
                <th class="col-entity">{{ dict.common.itemName }}</th>
                <th>{{ dict.common.jrCareCode }}</th>
                <th>{{ isEn ? 'Returnable' : 'Bisa Diretur' }}</th>
                <th style="width: 115px">{{ isEn ? 'Return Qty' : 'Qty Retur' }}</th>
                <th style="min-width: 185px">{{ isEn ? 'Return Reason' : 'Alasan Retur' }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in createForm.lines" :key="l.delivery_note_item_id">
                <td class="col-entity">
                  <div class="font-bold">{{ l.nama_barang }} {{ l.ukuran ? `(${l.ukuran})` : '' }}</div>
                  <div class="text-xs text-muted">{{ l.kode_barang }}</div>
                </td>
                <td>
                  <code v-if="l.code_jr_care" style="background: #eef6ff; color: #1d4ed8">{{ l.code_jr_care }}</code>
                  <span v-else class="text-xs text-muted">-</span>
                </td>
                <td class="num font-semibold">{{ l.max_return_qty }} {{ l.satuan }}</td>
                <td>
                  <FormattedNumberInput
                    v-model="l.qty"
                    :min="0"
                    allow-empty
                    plain
                    :placeholder="isEn ? 'Enter qty' : 'Isi qty'"
                    class="input input-sm num"
                    :style="Math.floor(Number(l.qty) || 0) > l.max_return_qty ? 'border-color: #dc2626; background: #fef2f2; color: #b91c1c' : ''"
                  />
                  <div
                    v-if="Math.floor(Number(l.qty) || 0) > l.max_return_qty"
                    class="text-xs"
                    style="color: #dc2626; font-weight: 700; margin-top: 3px"
                  >
                    {{ isEn ? `Max ${l.max_return_qty}` : `Maks. ${l.max_return_qty}` }}
                  </div>
                </td>
                <td>
                  <input
                    v-model="l.reason"
                    type="text"
                    class="input input-sm"
                    :placeholder="isEn ? 'e.g. Excess / Wrong size' : 'Mis. Kelebihan kirim / Batal pakai'"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="overLimitLines.length > 0" class="alert alert-danger" style="margin-bottom: 12px">
          <AlertTriangle :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <div>
            <strong>{{ isEn ? 'Return quantity exceeds limit!' : 'Jumlah retur melebihi batas yang bisa dikembalikan!' }}</strong>
            <div v-for="ov in overLimitLines" :key="ov.delivery_note_item_id" class="text-xs" style="margin-top: 2px">
              {{
                isEn
                  ? `${ov.nama_barang}: entered ${Number(ov.qty)} ${ov.satuan}, max returnable is ${ov.max_return_qty} ${ov.satuan}.`
                  : `${ov.nama_barang}: Anda mengisi ${Number(ov.qty)} ${ov.satuan}, maksimal yang bisa diretur hanya ${ov.max_return_qty} ${ov.satuan}.`
              }}
            </div>
          </div>
        </div>

        <div class="summary-total-bar">
          <span class="font-bold text-brand">
            {{ isEn ? 'Total Units Restored to Stock:' : 'Total Barang Balikan Masuk Stok:' }}
          </span>
          <span class="font-bold num text-brand">+{{ totalCreateReturnQty }} unit</span>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">{{ dict.common.cancel }}</button>
        <button
          type="submit"
          form="goods-return-form"
          class="btn btn-primary"
          :disabled="createSaving || totalCreateReturnQty <= 0 || overLimitLines.length > 0"
        >
          {{ createSaving ? dict.common.saving : (isEn ? 'Save Return & Restore Stock' : 'Simpan Retur & Kembalikan ke Stok') }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="detailModalOpen"
      :title="activeReturn ? `Nota Retur ${activeReturn.return_number}` : dict.common.detail"
      :subtitle="
        activeReturn
          ? `${activeReturn.customer_name} • Ref ${activeReturn.invoice_number} • ${formatDateID(activeReturn.return_date)}`
          : ''
      "
      size="lg"
      accent="emerald"
      @close="detailModalOpen = false"
    >
      <template #icon><RotateCcw :size="19" /></template>

      <div v-if="activeReturn" style="display: flex; flex-direction: column; gap: 14px">
        <div class="card" style="padding: 12px 14px; background: #f9fbfa">
          <div class="form-grid" style="gap: 8px">
            <div class="text-sm"><strong>{{ isEn ? 'Sender:' : 'Pengirim:' }}</strong> {{ activeReturn.customer_name }}</div>
            <div class="text-sm"><strong>{{ dict.common.patientName }}:</strong> {{ activeReturn.patient_name || '-' }}</div>
            <div class="text-sm"><strong>{{ isEn ? 'Invoice / DN:' : 'No. Invoice / DN:' }}</strong> {{ activeReturn.invoice_number }} ({{ activeReturn.dn_number }})</div>
            <div class="text-sm"><strong>{{ isEn ? 'Total Returned:' : 'Total Balikan:' }}</strong> +{{ activeReturn.total_qty }} unit</div>
          </div>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px">
          <table class="table">
            <thead>
              <tr>
                <th>No. Invoice</th>
                <th>{{ dict.common.patientName }}</th>
                <th class="col-entity">{{ isEn ? 'Item Description' : 'Deskripsi Barang' }}</th>
                <th>{{ dict.common.qty }}</th>
                <th class="col-entity">{{ isEn ? 'Return Reason' : 'Alasan Retur' }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="it in activeReturn.items" :key="it.id">
                <td><code>{{ activeReturn.invoice_number }}</code></td>
                <td>{{ activeReturn.patient_name || '-' }}</td>
                <td class="col-entity font-bold">
                  {{ it.nama_barang }} {{ it.ukuran ? `(${it.ukuran})` : '' }}
                  <span v-if="activeReturn.is_jr_care && it.code_jr_care" class="text-xs text-muted"> • JR: {{ it.code_jr_care }}</span>
                </td>
                <td class="num font-bold text-success">+{{ it.qty }} {{ it.satuan }}</td>
                <td class="col-entity">{{ it.reason || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="text-xs text-muted">
          <strong>{{ isEn ? 'Return Terms:' : 'Ketentuan Retur:' }}</strong> {{ activeReturn.terms }}
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailModalOpen = false">{{ dict.common.close }}</button>
        <button
          v-if="activeReturn"
          type="button"
          class="btn btn-danger-outline"
          @click="deleteTarget = activeReturn"
        >
          <Trash2 :size="14" />
          {{ isEn ? 'Delete Return' : 'Hapus Retur' }}
        </button>
        <button
          v-if="activeReturn && activeReturn.status !== 'cancelled'"
          type="button"
          class="btn btn-danger-outline"
          @click="cancelTarget = activeReturn"
        >
          <Ban :size="14" />
          {{ isEn ? 'Cancel Return' : 'Batalkan Retur' }}
        </button>
        <button
          v-if="activeReturn"
          type="button"
          class="btn btn-primary"
          :disabled="downloadingId === activeReturn.id"
          @click="handleDownloadPdf(activeReturn)"
        >
          <FileDown :size="15" />
          {{ isEn ? 'Download Return Note PDF' : 'Unduh PDF Nota Retur Barang' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(cancelTarget)"
      :title="isEn ? 'Cancel Goods Return' : 'Batalkan Retur Barang'"
      :message="
        cancelTarget
          ? `Batalkan Nota Retur '${cancelTarget.return_number}'? Stok sejumlah ${cancelTarget.total_qty} unit akan dikurangi kembali.`
          : ''
      "
      :confirm-text="isEn ? 'Yes, Cancel Return' : 'Ya, Batalkan Retur'"
      variant="danger"
      :loading="cancelling"
      @confirm="runCancelReturn"
      @close="cancelTarget = null"
    />

    <ConfirmModal
      :open="Boolean(deleteTarget)"
      :title="isEn ? 'Delete Goods Return' : 'Hapus Retur Barang'"
      :message="
        deleteTarget
          ? `Anda yakin ingin menghapus permanen Nota Retur '${deleteTarget.return_number}' (${deleteTarget.customer_name})?${deleteTarget.status !== 'cancelled' ? ` Stok sejumlah ${deleteTarget.total_qty} unit akan dikurangi kembali.` : ''}`
          : ''
      "
      :confirm-text="isEn ? 'Yes, Delete Return' : 'Ya, Hapus Retur'"
      variant="danger"
      :loading="deleting"
      @confirm="runDeleteReturn"
      @close="deleteTarget = null"
    />
  </div>
</template>
