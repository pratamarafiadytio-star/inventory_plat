<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  ClipboardList,
  CreditCard,
  Eye,
  FileDown,
  Image as ImageIcon,
  Info,
  Pencil,
  Plus,
  Receipt,
  Search,
  Truck,
  Trash2,
  Wallet,
} from 'lucide-vue-next'
import type {
  AppSettings,
  Item,
  POInvoiceSummary,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
} from '@shared/types'
import { api } from '@/lib/api'
import { resolveMediaUrl } from '@/lib/media'
import { formatDateID, formatDateTimeID, formatRupiah, todayISO } from '@/lib/format'
import { downloadInvoicePdf, downloadReceiptPdf } from '@/lib/pdf'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'

interface OrderLineDraft {
  item_id: string
  qty: number
  unit_price: number
}

const toast = useToast()

const pos = ref<PurchaseOrderSummary[]>([])
const items = ref<Item[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const statusFilter = ref<'all' | 'Belum bayar' | 'Sebagian' | 'Lunas'>('all')
const quickSelectedPoId = ref('')

const createModalOpen = ref(false)
const createSaving = ref(false)
const createForm = reactive({
  customer_name: '',
  order_date: todayISO(),
  notes: '',
  initial_payment_amount: '' as number | '',
  initial_payment_date: todayISO(),
  initial_payment_notes: '',
  lines: [{ item_id: '', qty: 1, unit_price: 0 }] as OrderLineDraft[],
})

const addModalOpen = ref(false)
const addSaving = ref(false)
const addTargetPo = ref<PurchaseOrderDetail | null>(null)
const addForm = reactive({
  order_date: todayISO(),
  invoice_id: 'new' as string,
  lines: [{ item_id: '', qty: 1, unit_price: 0 }] as OrderLineDraft[],
})

const detailModalOpen = ref(false)
const detailLoading = ref(false)
const activePo = ref<PurchaseOrderDetail | null>(null)
const detailSectionFilter = ref<'all' | 'orders' | 'payments'>('all')

const paymentModalOpen = ref(false)
const paymentSaving = ref(false)
const paymentForm = reactive({
  invoice_id: '',
  payment_date: todayISO(),
  amount: '' as number | '',
  notes: '',
})

const editPaymentModalOpen = ref(false)
const editPaymentSaving = ref(false)
const editPaymentTarget = ref<POPaymentRecord | null>(null)
const editPaymentForm = reactive({
  payment_date: todayISO(),
  amount: '' as number | '',
  notes: '',
})

const editModalOpen = ref(false)
const editSaving = ref(false)
const editTargetPo = ref<PurchaseOrderDetail | null>(null)
const returnToDetailAfterSub = ref(false)
const editForm = reactive({
  customer_name: '',
  order_date: todayISO(),
  notes: '',
  items: [] as Array<{
    id: string
    item_id: string
    invoice_number: string
    kode_barang: string
    nama_barang: string
    ukuran: string
    satuan: string
    qty: number
    unit_price: number
  }>,
})

const deletePoTarget = ref<PurchaseOrderSummary | PurchaseOrderDetail | null>(null)
const deletingPo = ref(false)

const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)
const downloadingInvoiceId = ref<string | null>(null)
const brokenPhotoUrls = reactive<Record<string, boolean>>({})

function markBrokenPhoto(url: string) {
  if (url) brokenPhotoUrls[url] = true
}

function isUsablePhoto(url: string): boolean {
  return Boolean(url) && !brokenPhotoUrls[url]
}

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))
const itemByCodeSizeMap = computed(
  () => new Map(items.value.map((i) => [`${i.kode.toLowerCase()}::${i.ukuran.toLowerCase()}`, i])),
)

function getItemPhoto(itemId?: string | null, kode?: string, ukuran?: string): string {
  if (itemId) {
    const found = itemMap.value.get(itemId)
    if (found?.foto) return resolveMediaUrl(found.foto)
  }
  if (kode && ukuran) {
    const found = itemByCodeSizeMap.value.get(`${kode.toLowerCase()}::${ukuran.toLowerCase()}`)?.foto || ''
    return resolveMediaUrl(found)
  }
  return ''
}

const statusFilterOptions = [
  { value: 'all', label: 'Semua Status' },
  { value: 'Belum bayar', label: 'Belum bayar' },
  { value: 'Sebagian', label: 'Sebagian' },
  { value: 'Lunas', label: 'Lunas' },
]

const quickPoOptions = computed(() =>
  pos.value.map((p) => ({
    value: p.id,
    label: `${p.po_number} — ${p.customer_name}`,
    sublabel: formatDateID(p.order_date),
    badge: p.status,
  })),
)

const itemSelectOptions = computed(() =>
  items.value.map((it) => ({
    value: it.id,
    label: `${it.kode} • ${it.nama} (${it.ukuran})`,
    sublabel: `${formatRupiah(it.harga)} / ${it.satuan}`,
    badge: `Stok ${it.stok}`,
  })),
)

const addInvoiceOptions = computed(() => [
  ...(addTargetPo.value?.invoices || []).map((inv) => ({
    value: inv.id,
    label: `Gabung ke ${inv.invoice_number}`,
    sublabel: `Total ${formatRupiah(inv.total_amount)}`,
    badge: inv.status,
  })),
  { value: 'new', label: '+ Buat Invoice Baru Terpisah', isAction: true },
])

const editPaymentInvoice = computed<POInvoiceSummary | null>(() => {
  if (!activePo.value || !editPaymentTarget.value) return null
  return activePo.value.invoices.find((inv) => inv.id === editPaymentTarget.value?.invoice_id) || null
})

const editPaymentMaxAllowed = computed(() => {
  const inv = editPaymentInvoice.value
  const target = editPaymentTarget.value
  if (!inv || !target) return 0
  const otherPaid = inv.payments.filter((p) => p.id !== target.id).reduce((s, p) => s + p.amount, 0)
  return Math.max(0, inv.total_amount - otherPaid)
})

function openPhotoLightbox(src: string, title: string, subtitle = '') {
  if (!src) return
  lightbox.value = { src, title, subtitle }
}

function getPoPreviewItems(po: PurchaseOrderSummary): Item[] {
  const ids = po.item_ids || []
  const out: Item[] = []
  for (const id of ids) {
    const it = itemMap.value.get(id)
    if (it) out.push(it)
  }
  return out
}

const editEstimatedTotal = computed(() =>
  editForm.items.reduce((s, l) => s + Math.max(0, Number(l.unit_price) || 0) * Math.max(0, Number(l.qty) || 0), 0),
)

const filteredPos = computed(() => {
  const q = search.value.trim().toLowerCase()
  return pos.value.filter((p) => {
    if (statusFilter.value !== 'all' && p.status !== statusFilter.value) return false
    if (!q) return true
    return (
      p.po_number.toLowerCase().includes(q) ||
      p.customer_name.toLowerCase().includes(q) ||
      p.notes.toLowerCase().includes(q)
    )
  })
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedPos = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredPos.value.slice(start, start + pageSize.value)
})
watch([search, statusFilter], () => {
  currentPage.value = 1
})

const createEstimatedTotal = computed(() =>
  createForm.lines.reduce((sum, line) => {
    const price = Math.max(0, Number(line.unit_price) || 0)
    return sum + price * Math.max(0, Number(line.qty) || 0)
  }, 0),
)

const createEstimatedRemaining = computed(() =>
  Math.max(0, createEstimatedTotal.value - Math.max(0, Number(createForm.initial_payment_amount) || 0)),
)

const createEstimatedStatus = computed(() => {
  const total = createEstimatedTotal.value
  const paid = Math.max(0, Number(createForm.initial_payment_amount) || 0)
  if (total <= 0) return 'Belum bayar'
  if (paid <= 0) return 'Belum bayar'
  if (paid >= total) return 'Lunas'
  return 'Sebagian'
})

const addEstimatedTotal = computed(() =>
  addForm.lines.reduce((sum, line) => {
    const price = Math.max(0, Number(line.unit_price) || 0)
    return sum + price * Math.max(0, Number(line.qty) || 0)
  }, 0),
)

const selectedPaymentInvoice = computed<POInvoiceSummary | null>(() => {
  if (!activePo.value) return null
  return activePo.value.invoices.find((inv) => inv.id === paymentForm.invoice_id) || null
})

const activePoProgress = computed(() => {
  if (!activePo.value || activePo.value.total_amount <= 0) return 0
  return Math.min(100, Math.round((activePo.value.paid_amount / activePo.value.total_amount) * 100))
})

function statusBadge(status: string) {
  if (status === 'Lunas') return 'badge-success'
  if (status === 'Sebagian') return 'badge-warning'
  return 'badge-danger'
}

function getLineItem(itemId: string): Item | undefined {
  return itemMap.value.get(itemId)
}

function lineSubtotal(line: OrderLineDraft): number {
  return Math.max(0, Number(line.unit_price) || 0) * Math.max(0, Number(line.qty) || 0)
}

function onLineItemChange(line: OrderLineDraft) {
  const it = itemMap.value.get(line.item_id)
  if (it) {
    line.unit_price = it.harga
  }
}

async function loadAll(silent = false) {
  if (!silent && pos.value.length === 0 && items.value.length === 0) loading.value = true
  try {
    const [posRes, itemsRes, settingsRes] = await Promise.all([
      api.pos.list(),
      api.items.list(),
      api.settings.get(),
    ])
    pos.value = posRes.pos
    items.value = itemsRes.items
    settings.value = settingsRes.settings
    if (pos.value.length > 0 && !pos.value.some((p) => p.id === quickSelectedPoId.value)) {
      quickSelectedPoId.value = pos.value[0].id
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data PO.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['pos', 'items', 'settings'])

function openCreateModal() {
  const first = items.value[0]
  createForm.customer_name = ''
  createForm.order_date = todayISO()
  createForm.notes = ''
  createForm.initial_payment_amount = ''
  createForm.initial_payment_date = todayISO()
  createForm.initial_payment_notes = ''
  createForm.lines = [{ item_id: first?.id || '', qty: 1, unit_price: first?.harga ?? 0 }]
  createModalOpen.value = true
}

function addCreateLine() {
  const first = items.value[0]
  createForm.lines.push({ item_id: first?.id || '', qty: 1, unit_price: first?.harga ?? 0 })
}

function removeCreateLine(idx: number) {
  if (createForm.lines.length <= 1) return
  createForm.lines.splice(idx, 1)
}

async function submitCreatePO() {
  createSaving.value = true
  try {
    const res = await api.pos.create({
      customer_name: createForm.customer_name,
      order_date: createForm.order_date,
      notes: createForm.notes,
      items: createForm.lines.map((l) => ({
        item_id: l.item_id,
        qty: Number(l.qty),
        unit_price: Math.max(0, Number(l.unit_price) || 0),
      })),
      initial_payment_amount: Number(createForm.initial_payment_amount) || 0,
      initial_payment_date: createForm.initial_payment_date || createForm.order_date,
      initial_payment_notes: createForm.initial_payment_notes,
    })
    createModalOpen.value = false
    activePo.value = res.po
    detailSectionFilter.value = 'all'
    detailModalOpen.value = true
    toast.success(`PO ${res.po.po_number} berhasil dibuat (${res.po.invoices[0]?.invoice_number}).`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat PO.')
  } finally {
    createSaving.value = false
  }
}

async function openDetailModal(poId: string) {
  detailModalOpen.value = true
  detailLoading.value = true
  detailSectionFilter.value = 'all'
  try {
    const res = await api.pos.get(poId)
    activePo.value = res.po
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat rincian PO.')
    detailModalOpen.value = false
  } finally {
    detailLoading.value = false
  }
}

async function openEditModal(poId: string, fromDetail = false) {
  try {
    const res = await api.pos.get(poId)
    const po = res.po
    returnToDetailAfterSub.value = fromDetail
    if (fromDetail) detailModalOpen.value = false
    editTargetPo.value = po
    editForm.customer_name = po.customer_name
    editForm.order_date = po.order_date
    editForm.notes = po.notes || ''
    editForm.items = po.items.map((l) => ({
      id: l.id,
      item_id: l.item_id,
      invoice_number: l.invoice_number,
      kode_barang: l.kode_barang,
      nama_barang: l.nama_barang,
      ukuran: l.ukuran,
      satuan: l.satuan,
      qty: l.qty,
      unit_price: l.unit_price,
    }))
    editModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuka form edit PO.')
  }
}

function closeEditModal() {
  editModalOpen.value = false
  if (returnToDetailAfterSub.value && activePo.value) {
    detailModalOpen.value = true
  }
  returnToDetailAfterSub.value = false
}

async function submitEditPO() {
  if (!editTargetPo.value) return
  editSaving.value = true
  try {
    const res = await api.pos.update(editTargetPo.value.id, {
      customer_name: editForm.customer_name,
      order_date: editForm.order_date,
      notes: editForm.notes,
      items: editForm.items.map((l) => ({
        id: l.id,
        qty: Number(l.qty),
        unit_price: Math.max(0, Number(l.unit_price) || 0),
      })),
    })
    const shouldReopen = returnToDetailAfterSub.value
    editModalOpen.value = false
    returnToDetailAfterSub.value = false
    if (shouldReopen || activePo.value?.id === res.po.id) {
      activePo.value = res.po
      if (shouldReopen) detailModalOpen.value = true
    }
    toast.success(`PO ${res.po.po_number} berhasil diperbarui & stok otomatis disesuaikan.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan PO.')
  } finally {
    editSaving.value = false
  }
}

async function confirmDeletePO() {
  if (!deletePoTarget.value) return
  deletingPo.value = true
  try {
    const targetId = deletePoTarget.value.id
    const targetNo = deletePoTarget.value.po_number
    await api.pos.delete(targetId)
    pos.value = pos.value.filter((p) => p.id !== targetId)
    toast.success(`PO ${targetNo} berhasil dihapus & stok barang dikembalikan.`)
    deletePoTarget.value = null
    if (activePo.value?.id === targetId) {
      detailModalOpen.value = false
      activePo.value = null
    }
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus PO.')
  } finally {
    deletingPo.value = false
  }
}

async function openAddOrderModal(poId: string, fromDetail = false) {
  if (!poId) {
    toast.error('Pilih PO terlebih dahulu.')
    return
  }
  try {
    const [poRes, itemsRes] = await Promise.all([api.pos.get(poId), api.items.list()])
    items.value = itemsRes.items
    const first = items.value[0]
    returnToDetailAfterSub.value = fromDetail
    if (fromDetail) detailModalOpen.value = false
    addTargetPo.value = poRes.po
    addForm.order_date = todayISO()
    addForm.invoice_id = poRes.po.invoices[0]?.id || 'new'
    addForm.lines = [{ item_id: first?.id || '', qty: 1, unit_price: first?.harga ?? 0 }]
    addModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuka form tambah pesanan.')
  }
}

function closeAddOrderModal() {
  addModalOpen.value = false
  if (returnToDetailAfterSub.value && activePo.value) {
    detailModalOpen.value = true
  }
  returnToDetailAfterSub.value = false
}

function addExtraLine() {
  const first = items.value[0]
  addForm.lines.push({ item_id: first?.id || '', qty: 1, unit_price: first?.harga ?? 0 })
}

function removeExtraLine(idx: number) {
  if (addForm.lines.length <= 1) return
  addForm.lines.splice(idx, 1)
}

async function submitAddOrder() {
  if (!addTargetPo.value) return
  addSaving.value = true
  try {
    const res = await api.pos.addItems(addTargetPo.value.id, {
      order_date: addForm.order_date,
      invoice_id: addForm.invoice_id,
      items: addForm.lines.map((l) => ({
        item_id: l.item_id,
        qty: Number(l.qty),
        unit_price: Math.max(0, Number(l.unit_price) || 0),
      })),
    })
    const shouldReopen = returnToDetailAfterSub.value
    addModalOpen.value = false
    returnToDetailAfterSub.value = false
    if (activePo.value?.id === res.po.id || shouldReopen) {
      activePo.value = res.po
      if (shouldReopen) detailModalOpen.value = true
    }
    toast.success(`Tambahan pesanan berhasil disimpan ke ${res.po.po_number}.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menambah pesanan.')
  } finally {
    addSaving.value = false
  }
}

function openPaymentModal(invoice: POInvoiceSummary) {
  paymentForm.invoice_id = invoice.id
  paymentForm.payment_date = todayISO()
  paymentForm.amount = ''
  paymentForm.notes = ''
  paymentModalOpen.value = true
}

async function submitPayment() {
  if (!activePo.value) return
  const amt = Number(paymentForm.amount)
  if (paymentForm.amount === '' || !Number.isFinite(amt) || amt <= 0) {
    toast.error('Nominal pembayaran wajib diisi lebih dari 0.')
    return
  }
  paymentSaving.value = true
  try {
    const res = await api.pos.recordPayment(activePo.value.id, {
      invoice_id: paymentForm.invoice_id,
      payment_date: paymentForm.payment_date,
      amount: amt,
      notes: paymentForm.notes,
    })
    activePo.value = res.po
    paymentModalOpen.value = false
    toast.success(`Pembayaran dicatat — Kwitansi ${res.payment.receipt_number} siap diunduh.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.')
  } finally {
    paymentSaving.value = false
  }
}

function openEditPaymentModal(payment: POPaymentRecord) {
  editPaymentTarget.value = payment
  editPaymentForm.payment_date = payment.payment_date
  editPaymentForm.amount = payment.amount
  editPaymentForm.notes = payment.notes || ''
  editPaymentModalOpen.value = true
}

async function submitEditPayment() {
  if (!activePo.value || !editPaymentTarget.value) return
  const amt = Number(editPaymentForm.amount)
  if (editPaymentForm.amount === '' || !Number.isFinite(amt) || amt <= 0) {
    toast.error('Nominal pembayaran wajib diisi lebih dari 0.')
    return
  }
  editPaymentSaving.value = true
  try {
    const res = await api.pos.updatePayment(activePo.value.id, editPaymentTarget.value.id, {
      payment_date: editPaymentForm.payment_date,
      amount: amt,
      notes: editPaymentForm.notes,
    })
    activePo.value = res.po
    editPaymentModalOpen.value = false
    editPaymentTarget.value = null
    toast.success(`Pembayaran ${res.payment.receipt_number} berhasil diperbarui.`)
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memperbarui pembayaran.')
  } finally {
    editPaymentSaving.value = false
  }
}

async function printInvoice(invoice: POInvoiceSummary) {
  if (!activePo.value) return
  downloadingInvoiceId.value = invoice.id
  try {
    await downloadInvoicePdf(activePo.value, invoice, settings.value, items.value)
    toast.success(`Invoice ${invoice.invoice_number} (dengan foto barang) berhasil diunduh.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunduh invoice PDF.')
  } finally {
    downloadingInvoiceId.value = null
  }
}

function printReceipt(payment: POPaymentRecord) {
  if (!activePo.value) return
  downloadReceiptPdf(activePo.value, payment, settings.value)
}

onMounted(loadAll)
</script>

<template>
  <div class="desktop-table-page">

    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 300px">
          <Search :size="16" class="input-icon-left" />
          <input v-model="search" type="text" class="input input-with-icon" placeholder="Cari nomor PO atau pemesan..." />
        </div>
        <div style="min-width: 155px">
          <SearchableSelect
            v-model="statusFilter"
            :options="statusFilterOptions"
            size="sm"
            search-placeholder="Cari status PO..."
          />
        </div>
      </div>

      <div class="toolbar-group">
        <template v-if="pos.length > 0">
          <div style="width: 225px">
            <SearchableSelect
              v-model="quickSelectedPoId"
              :options="quickPoOptions"
              size="sm"
              placeholder="-- Pilih PO --"
              search-placeholder="Cari nomor PO atau pemesan..."
            />
          </div>
          <button
            type="button"
            class="btn btn-outline-brand btn-sm"
            :disabled="!quickSelectedPoId || items.length === 0"
            @click="openAddOrderModal(quickSelectedPoId)"
          >
            <Plus :size="15" />
            Tambah Pesanan
          </button>
        </template>
        <button type="button" class="btn btn-primary" :disabled="items.length === 0" @click="openCreateModal">
          <Plus :size="16" />
          Buat Pesanan Baru (PO)
        </button>
      </div>
    </div>

    <div class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredPos.length > 0" class="table precision-table">
          <thead>
            <tr>
              <th class="text-center">Nomor PO</th>
              <th class="text-center">Foto Barang</th>
              <th class="text-center">Pemesan &amp; Tanggal</th>
              <th class="text-center">Invoice</th>
              <th class="text-center">Total Tagihan</th>
              <th class="text-center">Dibayar</th>
              <th class="text-center">Sisa Tagihan</th>
              <th class="text-center">Status</th>
              <th class="text-center">PIC</th>
              <th class="text-center" style="min-width: 158px">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="po in paginatedPos" :key="po.id">
              <td class="text-center col-nowrap"><code class="code-chip">{{ po.po_number }}</code></td>
              <td class="text-center">
                <div v-if="getPoPreviewItems(po).length > 0" class="thumb-stack">
                  <template v-for="it in getPoPreviewItems(po).slice(0, 3)" :key="it.id">
                    <button
                      v-if="isUsablePhoto(it.foto)"
                      type="button"
                      class="thumb-btn thumb-sm"
                      :title="`Lihat foto ${it.nama} (${it.ukuran})`"
                      @click="openPhotoLightbox(it.foto, `${it.nama} (${it.ukuran})`, `${po.po_number} • ${it.kode}`)"
                    >
                      <img :src="resolveMediaUrl(it.foto)" :alt="it.nama" decoding="async" @error="markBrokenPhoto(it.foto)" />
                    </button>
                    <div v-else class="thumb-empty thumb-sm" :title="`${it.nama} (${it.ukuran}) — belum ada foto`">
                      <ImageIcon :size="14" />
                    </div>
                  </template>
                  <span v-if="getPoPreviewItems(po).length > 3" class="thumb-more">
                    +{{ getPoPreviewItems(po).length - 3 }}
                  </span>
                </div>
                <div v-else class="thumb-empty thumb-sm" title="Belum ada foto">
                  <ImageIcon :size="14" />
                </div>
              </td>
              <td class="text-center">
                <div class="font-bold">{{ po.customer_name }}</div>
                <div class="text-xs text-muted">{{ formatDateID(po.order_date) }}</div>
              </td>
              <td class="text-center col-nowrap">
                <span class="badge badge-neutral">{{ po.invoice_count }} inv</span>
              </td>
              <td class="text-center num font-bold col-nowrap">{{ formatRupiah(po.total_amount) }}</td>
              <td class="text-center num font-semibold text-success col-nowrap">{{ formatRupiah(po.paid_amount) }}</td>
              <td class="text-center num font-bold col-nowrap" :class="po.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                {{ formatRupiah(po.remaining_amount) }}
              </td>
              <td class="text-center col-nowrap">
                <span class="badge" :class="statusBadge(po.status)">{{ po.status }}</span>
              </td>
              <td class="text-center">
                <div class="pic-cell">
                  <span class="pic-name">{{ po.created_by_name || '-' }}</span>
                  <span class="pic-time col-nowrap">{{ formatDateTimeID(po.created_at) }}</span>
                </div>
              </td>
              <td class="text-center col-nowrap">
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-icon"
                    title="Lihat rincian PO & pembayaran"
                    @click="openDetailModal(po.id)"
                  >
                    <Eye :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-icon"
                    title="Edit PO & rincian pesanan"
                    @click="openEditModal(po.id, false)"
                  >
                    <Pencil :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-icon"
                    title="Tambah pesanan ke PO ini"
                    @click="openAddOrderModal(po.id, false)"
                  >
                    <Plus :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-icon"
                    title="Hapus PO & kembalikan stok"
                    @click="deletePoTarget = po"
                  >
                    <Trash2 :size="15" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat daftar pesanan / PO...</div>
        <div v-else class="empty-state">Belum ada pesanan / PO tercatat. Klik "Buat Pesanan Baru (PO)".</div>
      </div>
      <PaginationBar
        v-if="!loading && filteredPos.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredPos.length"
        item-label="pesanan PO"
      />
    </div>

    <ModalDialog
      :open="createModalOpen"
      title="Buat Pesanan Baru (PO)"
      subtitle="Dipisahkan jelas antara Pencatatan Pesanan dan Pembayaran Awal agar mudah dibaca"
      size="lg"
      accent="emerald"
      @close="createModalOpen = false"
    >
      <template #icon>
        <Truck :size="20" />
      </template>

      <form id="create-po-form" @submit.prevent="submitCreatePO">
        <div class="alert alert-info">
          <Info :size="16" style="flex-shrink: 0; margin-top: 2px" />
          <span>Nomor PO dan invoice pertama dibuat otomatis oleh sistem saat pesanan disimpan.</span>
        </div>

        <div class="section-card order-theme">
          <div class="section-card-head">
            <h4 class="section-card-title">
              <ClipboardList :size="16" />
              1. Pencatatan Pesanan
            </h4>
            <span class="badge badge-success">Data Pesanan &amp; Barang</span>
          </div>

          <div class="section-card-body">
            <div class="form-grid" style="margin-bottom: 12px">
              <div class="form-group">
                <label class="form-label">Nama Pemesan <span class="req">*</span></label>
                <input v-model="createForm.customer_name" type="text" class="input" placeholder="Mis. Rina / PT Maju Jaya" required />
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Pesan <span class="req">*</span></label>
                <input v-model="createForm.order_date" type="date" class="input" required />
              </div>
              <div class="form-group full">
                <label class="form-label">Catatan PO (opsional)</label>
                <input v-model="createForm.notes" type="text" class="input" placeholder="Keterangan tambahan pesanan" />
              </div>
            </div>

            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
              <span class="font-bold" style="font-size: 13.5px; color: var(--brand-deep)">Barang Dipesan</span>
              <span class="text-xs text-muted">{{ createForm.lines.length }} baris barang</span>
            </div>

            <table class="line-items-table">
              <thead>
                <tr>
                  <th>Barang &amp; Ukuran</th>
                  <th style="width: 155px">Harga (Rp.)</th>
                  <th style="width: 120px">Jumlah</th>
                  <th style="width: 125px" class="text-right">Subtotal</th>
                  <th style="width: 42px"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, idx) in createForm.lines" :key="idx">
                  <td>
                    <div class="item-select-wrap">
                      <button
                        v-if="getLineItem(line.item_id)?.foto"
                        type="button"
                        class="thumb-btn thumb-sm"
                        title="Klik untuk perbesar foto"
                        @click="
                          openPhotoLightbox(
                            getLineItem(line.item_id)!.foto,
                            `${getLineItem(line.item_id)!.nama} (${getLineItem(line.item_id)!.ukuran})`,
                            getLineItem(line.item_id)!.kode,
                          )
                        "
                      >
                        <img
                          :src="getLineItem(line.item_id)?.foto"
                          :alt="getLineItem(line.item_id)?.nama"
                        />
                      </button>
                      <div v-else class="thumb-empty thumb-sm">
                        <ImageIcon :size="15" />
                      </div>
                      <div style="flex: 1; min-width: 0">
                        <SearchableSelect
                          v-model="line.item_id"
                          :options="itemSelectOptions"
                          size="sm"
                          placeholder="-- Pilih barang --"
                          search-placeholder="Cari kode, nama, atau ukuran..."
                          required
                          @change="onLineItemChange(line)"
                        />
                        <div v-if="getLineItem(line.item_id)" class="text-xs text-muted" style="margin-top: 3px">
                          Default: {{ formatRupiah(getLineItem(line.item_id)!.harga) }}/{{ getLineItem(line.item_id)!.satuan }} &bull;
                          Stok: <strong>{{ getLineItem(line.item_id)!.stok }}</strong>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <span class="input-addon left" style="padding: 0 8px; font-size: 11.5px">Rp.</span>
                      <FormattedNumberInput
                        v-model="line.unit_price"
                        :min="0"
                        class="input input-sm num"
                        required
                      />
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <FormattedNumberInput
                        v-model="line.qty"
                        :min="1"
                        :max="getLineItem(line.item_id)?.stok ?? undefined"
                        class="input input-sm num"
                        required
                      />
                      <span class="input-addon-suffix">{{ getLineItem(line.item_id)?.satuan || 'pcs' }}</span>
                    </div>
                  </td>
                  <td class="text-right num font-bold" style="padding-top: 10px">
                    {{ formatRupiah(lineSubtotal(line)) }}
                  </td>
                  <td>
                    <button
                      type="button"
                      class="btn btn-danger-outline btn-icon"
                      :disabled="createForm.lines.length <= 1"
                      @click="removeCreateLine(idx)"
                    >
                      <Trash2 :size="15" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>

            <div class="add-line-footer-wrap">
              <button type="button" class="add-line-footer-btn" @click="addCreateLine">
                <Plus :size="15" />
                Tambah Baris
              </button>
            </div>

            <div class="form-hint" style="margin-top: 6px">
              <Info :size="13" />
              Harga dapat disesuaikan langsung di kolom Harga khusus PO ini tanpa mengubah harga satuan di Data Barang / Pengaturan.
            </div>

            <div class="summary-total-bar">
              <span class="font-bold text-brand">Total Pesanan (Invoice Pertama)</span>
              <span class="font-bold num text-brand" style="font-size: 18px">{{ formatRupiah(createEstimatedTotal) }}</span>
            </div>
          </div>
        </div>

        <div class="section-card payment-theme" style="margin-bottom: 0">
          <div class="section-card-head">
            <h4 class="section-card-title">
              <Wallet :size="16" />
              2. Pembayaran Awal (DP / Tunai)
            </h4>
            <span class="badge badge-warning">Pencatatan Pembayaran</span>
          </div>

          <div class="section-card-body">
            <div class="form-grid" style="margin-bottom: 10px">
              <div class="form-group">
                <label class="form-label">Nominal Pembayaran Awal (Rp.)</label>
                <div class="input-addon-wrap">
                  <span class="input-addon left">Rp.</span>
                  <FormattedNumberInput
                    v-model="createForm.initial_payment_amount"
                    :min="0"
                    :max="createEstimatedTotal"
                    allow-empty
                    class="num"
                    placeholder="Kosongkan jika belum bayar"
                  />
                </div>
                <span class="form-hint">Kosongkan jika pelanggan membayar kemudian (Belum bayar).</span>
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Bayar Awal</label>
                <input v-model="createForm.initial_payment_date" type="date" class="input" />
              </div>
              <div v-if="(Number(createForm.initial_payment_amount) || 0) > 0" class="form-group full">
                <label class="form-label">Catatan Pembayaran Awal</label>
                <input
                  v-model="createForm.initial_payment_notes"
                  type="text"
                  class="input"
                  placeholder="Mis. DP Transfer BCA / Tunai"
                />
              </div>
            </div>

            <div class="summary-total-bar amber" style="margin-top: 6px">
              <div>
                <div class="text-xs font-bold" style="color: #92400e">STATUS &amp; SISA TAGIHAN SETELAH SIMPAN</div>
                <div style="margin-top: 4px">
                  <span class="badge" :class="statusBadge(createEstimatedStatus)">{{ createEstimatedStatus }}</span>
                </div>
              </div>
              <div class="text-right">
                <div class="text-xs text-muted">Sisa Tagihan</div>
                <div class="font-bold num" style="font-size: 16px; color: #92400e">
                  {{ formatRupiah(createEstimatedRemaining) }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">Batal</button>
        <button type="submit" form="create-po-form" class="btn btn-primary" :disabled="createSaving">
          {{ createSaving ? 'Menyimpan PO...' : 'Simpan PO' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="detailModalOpen"
      :title="activePo ? `Rincian ${activePo.po_number} — ${activePo.customer_name}` : 'Rincian PO'"
      :subtitle="activePo ? `Dibuat ${formatDateID(activePo.order_date)} oleh ${activePo.created_by_name || 'Petugas'}` : ''"
      size="xl"
      accent="emerald"
      @close="detailModalOpen = false"
    >
      <template #icon>
        <Truck :size="20" />
      </template>

      <div v-if="detailLoading" class="empty-state">Memuat rincian PO...</div>

      <template v-else-if="activePo">

        <div
          style="
            background: linear-gradient(135deg, #f3fbf7 0%, #ffffff 100%);
            border: 1px solid var(--brand-border);
            border-radius: 14px;
            padding: 16px 18px;
            margin-bottom: 16px;
          "
        >
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px">
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
              <span class="font-bold" style="font-size: 18px">{{ activePo.po_number }}</span>
              <span class="badge" :class="statusBadge(activePo.status)">{{ activePo.status }}</span>
              <span class="text-sm text-muted">Pemesan: <strong style="color: var(--text-primary)">{{ activePo.customer_name }}</strong></span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <button type="button" class="btn btn-secondary btn-sm" @click="openEditModal(activePo.id, true)">
                <Pencil :size="14" />
                Edit PO
              </button>
              <button type="button" class="btn btn-primary btn-sm" @click="openAddOrderModal(activePo.id, true)">
                <Plus :size="15" />
                Tambah Pesanan
              </button>
              <button
                type="button"
                class="btn btn-danger-outline btn-icon"
                title="Hapus PO"
                @click="deletePoTarget = activePo"
              >
                <Trash2 :size="15" />
              </button>
            </div>
          </div>

          <div class="summary-strip" style="background: #ffffff; margin-bottom: 12px">
            <div>
              <div class="summary-cell-label">Jumlah Invoice</div>
              <div class="summary-cell-val">{{ activePo.invoice_count }}</div>
            </div>
            <div>
              <div class="summary-cell-label">Total Tagihan PO</div>
              <div class="summary-cell-val">{{ formatRupiah(activePo.total_amount) }}</div>
            </div>
            <div>
              <div class="summary-cell-label">Total Dibayar</div>
              <div class="summary-cell-val text-success">{{ formatRupiah(activePo.paid_amount) }}</div>
            </div>
            <div>
              <div class="summary-cell-label">Sisa Tagihan</div>
              <div class="summary-cell-val" :class="activePo.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                {{ formatRupiah(activePo.remaining_amount) }}
              </div>
            </div>
          </div>

          <div>
            <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 5px">
              <span class="text-muted font-semibold">Progres Pelunasan PO</span>
              <span class="font-bold text-brand num">{{ activePoProgress }}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" :style="{ width: `${activePoProgress}%` }" />
            </div>
          </div>
        </div>

        <div class="tabs">
          <button
            type="button"
            class="tab-btn"
            :class="{ active: detailSectionFilter === 'all' }"
            @click="detailSectionFilter = 'all'"
          >
            Tampilkan Semua
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: detailSectionFilter === 'orders' }"
            @click="detailSectionFilter = 'orders'"
          >
            <ClipboardList :size="14" />
            Pencatatan Pesanan ({{ activePo.items.length }})
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ active: detailSectionFilter === 'payments' }"
            @click="detailSectionFilter = 'payments'"
          >
            <Wallet :size="14" />
            Tagihan &amp; Pembayaran ({{ activePo.payments.length }})
          </button>
        </div>

        <div v-if="detailSectionFilter === 'all' || detailSectionFilter === 'orders'" class="section-card order-theme">
          <div class="section-card-head">
            <h4 class="section-card-title">
              <ClipboardList :size="16" />
              Pencatatan Pesanan Barang (Terlama ke Terbaru)
            </h4>
            <span class="badge badge-success">{{ activePo.items.length }} baris barang</span>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Tanggal Pesan</th>
                  <th>Invoice</th>
                  <th>Barang &amp; Ukuran</th>
                  <th class="text-right">Jumlah</th>
                  <th class="text-right">Harga Satuan</th>
                  <th class="text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="line in activePo.items" :key="line.id">
                  <td class="text-sm">{{ formatDateID(line.order_date) }}</td>
                  <td><code>{{ line.invoice_number }}</code></td>
                  <td>
                    <div class="item-cell">
                      <button
                        v-if="getItemPhoto(line.item_id, line.kode_barang, line.ukuran)"
                        type="button"
                        class="thumb-btn thumb-sm"
                        title="Klik untuk perbesar foto"
                        @click="
                          openPhotoLightbox(
                            getItemPhoto(line.item_id, line.kode_barang, line.ukuran),
                            `${line.nama_barang} (${line.ukuran})`,
                            `${line.invoice_number} • ${line.kode_barang}`,
                          )
                        "
                      >
                        <img :src="getItemPhoto(line.item_id, line.kode_barang, line.ukuran)" :alt="line.nama_barang" />
                      </button>
                      <div v-else class="thumb-empty thumb-sm">
                        <ImageIcon :size="14" />
                      </div>
                      <div>
                        <div class="font-bold">{{ line.nama_barang }} ({{ line.ukuran }})</div>
                        <div class="text-xs text-muted">{{ line.kode_barang }}</div>
                      </div>
                    </div>
                  </td>
                  <td class="text-right num font-semibold">{{ line.qty }} {{ line.satuan }}</td>
                  <td class="text-right num">{{ formatRupiah(line.unit_price) }}</td>
                  <td class="text-right num font-bold">{{ formatRupiah(line.subtotal) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div
          v-if="detailSectionFilter === 'all' || detailSectionFilter === 'payments'"
          class="section-card payment-theme"
          style="margin-bottom: 0"
        >
          <div class="section-card-head">
            <h4 class="section-card-title">
              <Wallet :size="16" />
              Tagihan Invoice &amp; Pencatatan Pembayaran (Kwitansi)
            </h4>
            <span class="badge badge-warning">{{ activePo.invoices.length }} Invoice &bull; {{ activePo.payments.length }} Pembayaran</span>
          </div>

          <div class="section-card-body">

            <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px">
              <div
                v-for="inv in activePo.invoices"
                :key="inv.id"
                style="
                  background: #ffffff;
                  border: 1px solid #f2dca6;
                  border-radius: 12px;
                  padding: 13px 16px;
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  gap: 12px;
                  flex-wrap: wrap;
                "
              >
                <div>
                  <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                    <span class="font-bold" style="font-size: 14.5px">{{ inv.invoice_number }}</span>
                    <span class="badge" :class="statusBadge(inv.status)">{{ inv.status }}</span>
                    <span class="text-xs text-muted">{{ inv.items.length }} baris barang</span>
                  </div>
                  <div v-if="inv.items.length > 0" class="thumb-stack" style="margin-top: 8px">
                    <template v-for="line in inv.items.slice(0, 4)" :key="line.id">
                      <button
                        v-if="getItemPhoto(line.item_id, line.kode_barang, line.ukuran)"
                        type="button"
                        class="thumb-btn thumb-sm"
                        :title="`${line.nama_barang} (${line.ukuran}) × ${line.qty} ${line.satuan}`"
                        @click="
                          openPhotoLightbox(
                            getItemPhoto(line.item_id, line.kode_barang, line.ukuran),
                            `${line.nama_barang} (${line.ukuran})`,
                            `${inv.invoice_number} • ${line.qty} ${line.satuan} • ${formatRupiah(line.unit_price)}`,
                          )
                        "
                      >
                        <img :src="getItemPhoto(line.item_id, line.kode_barang, line.ukuran)" :alt="line.nama_barang" />
                      </button>
                      <div
                        v-else
                        class="thumb-empty thumb-sm"
                        :title="`${line.nama_barang} (${line.ukuran}) — belum ada foto`"
                      >
                        <ImageIcon :size="14" />
                      </div>
                    </template>
                    <span v-if="inv.items.length > 4" class="thumb-more">+{{ inv.items.length - 4 }}</span>
                  </div>
                  <div class="text-sm" style="margin-top: 7px; display: flex; gap: 12px; flex-wrap: wrap">
                    <span>Total: <strong class="num">{{ formatRupiah(inv.total_amount) }}</strong></span>
                    <span class="text-success">Dibayar: <strong class="num">{{ formatRupiah(inv.paid_amount) }}</strong></span>
                    <span :class="inv.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                      Sisa: <strong class="num">{{ formatRupiah(inv.remaining_amount) }}</strong>
                    </span>
                  </div>
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="downloadingInvoiceId === inv.id"
                    @click="printInvoice(inv)"
                  >
                    <FileDown :size="14" />
                    {{ downloadingInvoiceId === inv.id ? 'Membuat PDF...' : 'Unduh Invoice' }}
                  </button>
                  <button
                    v-if="inv.remaining_amount > 0"
                    type="button"
                    class="btn btn-amber btn-sm"
                    @click="openPaymentModal(inv)"
                  >
                    <CreditCard :size="14" />
                    Catat Pembayaran
                  </button>
                </div>
              </div>
            </div>

            <div class="font-bold text-sm" style="color: #92400e; margin-bottom: 8px">
              Riwayat Pembayaran &amp; Kwitansi ({{ activePo.payments.length }})
            </div>
            <div class="card">
              <div class="table-wrap">
                <table v-if="activePo.payments.length > 0" class="table">
                  <thead>
                    <tr>
                      <th>No. Kwitansi</th>
                      <th>Tanggal Bayar</th>
                      <th>Invoice</th>
                      <th class="text-right">Nominal Bayar</th>
                      <th class="text-right">Sisa Setelahnya</th>
                      <th>PIC &amp; Jam</th>
                      <th class="text-right">Aksi &amp; Kwitansi</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="pay in activePo.payments" :key="pay.id">
                      <td><code>{{ pay.receipt_number }}</code></td>
                      <td class="text-sm">{{ formatDateID(pay.payment_date) }}</td>
                      <td><code>{{ pay.invoice_number }}</code></td>
                      <td class="text-right num font-bold text-success">{{ formatRupiah(pay.amount) }}</td>
                      <td class="text-right num">{{ formatRupiah(pay.remaining_after) }}</td>
                      <td>
                        <div class="pic-cell">
                          <span class="pic-name">{{ pay.created_by_name || '-' }}</span>
                          <span class="pic-time">{{ formatDateTimeID(pay.created_at) }}</span>
                        </div>
                      </td>
                      <td class="text-right">
                        <div class="precision-actions">
                          <button
                            type="button"
                            class="btn btn-outline-brand btn-sm btn-icon"
                            title="Edit pembayaran"
                            @click="openEditPaymentModal(pay)"
                          >
                            <Pencil :size="14" />
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm" @click="printReceipt(pay)">
                            <Receipt :size="14" />
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div v-else class="empty-state" style="padding: 22px">
                  Belum ada pembayaran tercatat untuk PO ini. Klik "Catat Pembayaran" pada invoice di atas.
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailModalOpen = false">Tutup</button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="addModalOpen"
      :title="addTargetPo ? `Tambah Pesanan ke ${addTargetPo.po_number}` : 'Tambah Pesanan'"
      :subtitle="addTargetPo ? `Pemesan: ${addTargetPo.customer_name}` : ''"
      size="lg"
      accent="emerald"
      @close="closeAddOrderModal"
    >
      <template #icon>
        <ClipboardList :size="20" />
      </template>

      <form id="add-po-items-form" @submit.prevent="submitAddOrder">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">Tanggal Pesan Tambahan <span class="req">*</span></label>
            <input v-model="addForm.order_date" type="date" class="input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Masukkan ke Invoice <span class="req">*</span></label>
            <SearchableSelect
              v-model="addForm.invoice_id"
              :options="addInvoiceOptions"
              placeholder="-- Pilih invoice --"
              search-placeholder="Cari nomor invoice..."
              required
            />
          </div>
        </div>

        <div class="section-card order-theme" style="margin-bottom: 0">
          <div class="section-card-head">
            <h4 class="section-card-title">Daftar Barang Tambahan</h4>
            <span class="text-xs text-muted">{{ addForm.lines.length }} baris barang</span>
          </div>
          <div class="section-card-body">
            <table class="line-items-table">
              <thead>
                <tr>
                  <th>Barang &amp; Ukuran</th>
                  <th style="width: 155px">Harga (Rp.)</th>
                  <th style="width: 120px">Jumlah</th>
                  <th style="width: 120px" class="text-right">Subtotal</th>
                  <th style="width: 42px"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, idx) in addForm.lines" :key="idx">
                  <td>
                    <div class="item-select-wrap">
                      <button
                        v-if="getLineItem(line.item_id)?.foto"
                        type="button"
                        class="thumb-btn thumb-sm"
                        title="Klik untuk perbesar foto"
                        @click="
                          openPhotoLightbox(
                            getLineItem(line.item_id)!.foto,
                            `${getLineItem(line.item_id)!.nama} (${getLineItem(line.item_id)!.ukuran})`,
                            getLineItem(line.item_id)!.kode,
                          )
                        "
                      >
                        <img
                          :src="getLineItem(line.item_id)?.foto"
                          :alt="getLineItem(line.item_id)?.nama"
                        />
                      </button>
                      <div v-else class="thumb-empty thumb-sm">
                        <ImageIcon :size="15" />
                      </div>
                      <SearchableSelect
                        v-model="line.item_id"
                        :options="itemSelectOptions"
                        size="sm"
                        placeholder="-- Pilih barang --"
                        search-placeholder="Cari kode, nama, atau ukuran..."
                        required
                        @change="onLineItemChange(line)"
                      />
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <span class="input-addon left" style="padding: 0 8px; font-size: 11.5px">Rp.</span>
                      <FormattedNumberInput v-model="line.unit_price" :min="0" class="input input-sm num" required />
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <FormattedNumberInput
                        v-model="line.qty"
                        :min="1"
                        :max="getLineItem(line.item_id)?.stok ?? undefined"
                        class="input input-sm num"
                        required
                      />
                      <span class="input-addon-suffix">{{ getLineItem(line.item_id)?.satuan || 'pcs' }}</span>
                    </div>
                  </td>
                  <td class="text-right num font-bold" style="padding-top: 10px">
                    {{ formatRupiah(lineSubtotal(line)) }}
                  </td>
                  <td>
                    <button
                      type="button"
                      class="btn btn-danger-outline btn-icon"
                      :disabled="addForm.lines.length <= 1"
                      @click="removeExtraLine(idx)"
                    >
                      <Trash2 :size="15" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>

            <div class="add-line-footer-wrap">
              <button type="button" class="add-line-footer-btn" @click="addExtraLine">
                <Plus :size="15" />
                Tambah Baris
              </button>
            </div>

            <div class="summary-total-bar">
              <span class="font-bold text-brand">Estimasi Tambahan Tagihan</span>
              <span class="font-bold num text-brand" style="font-size: 16px">{{ formatRupiah(addEstimatedTotal) }}</span>
            </div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeAddOrderModal">Batal</button>
        <button type="submit" form="add-po-items-form" class="btn btn-primary" :disabled="addSaving">
          {{ addSaving ? 'Menyimpan...' : 'Simpan Tambahan Pesanan' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="paymentModalOpen"
      title="Catat Pembayaran Invoice"
      :subtitle="selectedPaymentInvoice ? `${selectedPaymentInvoice.invoice_number} — Sisa ${formatRupiah(selectedPaymentInvoice.remaining_amount)}` : ''"
      size="md"
      accent="amber"
      @close="paymentModalOpen = false"
    >
      <template #icon>
        <Wallet :size="20" />
      </template>

      <form id="payment-form" @submit.prevent="submitPayment">
        <div v-if="selectedPaymentInvoice" class="alert alert-warning">
          <div>
            Tagihan <strong>{{ selectedPaymentInvoice.invoice_number }}</strong> tersisa
            <strong class="num">{{ formatRupiah(selectedPaymentInvoice.remaining_amount) }}</strong>. Nomor kwitansi
            dibuat otomatis setelah disimpan.
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Tanggal Pembayaran <span class="req">*</span></label>
            <input v-model="paymentForm.payment_date" type="date" class="input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Pembayaran <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <span class="input-addon left">Rp.</span>
              <FormattedNumberInput
                v-model="paymentForm.amount"
                :min="1"
                :max="selectedPaymentInvoice?.remaining_amount ?? undefined"
                allow-empty
                class="num"
                placeholder="Masukkan nominal bayar..."
                required
              />
            </div>
            <span v-if="selectedPaymentInvoice" class="form-hint">
              Maksimal pelunasan: <strong class="num">{{ formatRupiah(selectedPaymentInvoice.remaining_amount) }}</strong>
            </span>
          </div>
          <div class="form-group full">
            <label class="form-label">Catatan Pembayaran</label>
            <input v-model="paymentForm.notes" type="text" class="input" placeholder="Mis. Pelunasan transfer BCA / Tunai" />
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="paymentModalOpen = false">Batal</button>
        <button type="submit" form="payment-form" class="btn btn-amber" :disabled="paymentSaving">
          <CreditCard :size="16" />
          {{ paymentSaving ? 'Menyimpan...' : 'Simpan Pembayaran & Buat Kwitansi' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editPaymentModalOpen"
      :title="editPaymentTarget ? `Edit Pembayaran ${editPaymentTarget.receipt_number}` : 'Edit Pembayaran'"
      :subtitle="
        editPaymentTarget
          ? `${editPaymentTarget.invoice_number} — Perbaiki nominal, tanggal, atau catatan jika salah ketik`
          : ''
      "
      size="md"
      accent="amber"
      @close="editPaymentModalOpen = false"
    >
      <template #icon>
        <Pencil :size="20" />
      </template>

      <form v-if="editPaymentTarget" id="edit-payment-form" @submit.prevent="submitEditPayment">
        <div class="alert alert-info">
          <div>
            Perubahan nominal pembayaran akan otomatis menyinkronkan <strong>sisa tagihan</strong>,
            <strong>status pelunasan PO</strong>, dan <strong>data kwitansi PDF</strong>.
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Tanggal Pembayaran <span class="req">*</span></label>
            <input v-model="editPaymentForm.payment_date" type="date" class="input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Pembayaran <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <span class="input-addon left">Rp.</span>
              <FormattedNumberInput
                v-model="editPaymentForm.amount"
                :min="1"
                :max="editPaymentMaxAllowed || undefined"
                allow-empty
                class="num"
                placeholder="Masukkan nominal bayar..."
                required
              />
            </div>
            <span class="form-hint">
              Batas maksimal tagihan invoice: <strong class="num">{{ formatRupiah(editPaymentMaxAllowed) }}</strong>
            </span>
          </div>
          <div class="form-group full">
            <label class="form-label">Catatan Pembayaran</label>
            <input
              v-model="editPaymentForm.notes"
              type="text"
              class="input"
              placeholder="Mis. Koreksi nominal transfer / tunai"
            />
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="editPaymentModalOpen = false">Batal</button>
        <button type="submit" form="edit-payment-form" class="btn btn-amber" :disabled="editPaymentSaving">
          <Pencil :size="15" />
          {{ editPaymentSaving ? 'Menyimpan...' : 'Simpan Koreksi Pembayaran' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editModalOpen"
      :title="editTargetPo ? `Edit Pesanan ${editTargetPo.po_number}` : 'Edit PO'"
      subtitle="Perubahan jumlah barang otomatis menyesuaikan stok gudang & total tagihan invoice"
      size="lg"
      accent="emerald"
      @close="closeEditModal"
    >
      <template #icon>
        <Pencil :size="20" />
      </template>

      <form id="edit-po-form" @submit.prevent="submitEditPO">
        <div class="section-card order-theme">
          <div class="section-card-head">
            <h4 class="section-card-title">
              <ClipboardList :size="16" />
              Informasi Pemesan
            </h4>
            <span v-if="editTargetPo" class="badge badge-success">{{ editTargetPo.po_number }}</span>
          </div>
          <div class="section-card-body">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Nama Pemesan <span class="req">*</span></label>
                <input v-model="editForm.customer_name" type="text" class="input" required />
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Pesan <span class="req">*</span></label>
                <input v-model="editForm.order_date" type="date" class="input" required />
              </div>
              <div class="form-group full">
                <label class="form-label">Catatan PO</label>
                <input v-model="editForm.notes" type="text" class="input" placeholder="Keterangan tambahan pesanan" />
              </div>
            </div>
          </div>
        </div>

        <div class="section-card order-theme" style="margin-bottom: 0">
          <div class="section-card-head">
            <h4 class="section-card-title">Rincian Barang Dipesan ({{ editForm.items.length }})</h4>
            <span class="badge badge-neutral">Stok &amp; Tagihan Auto-Sync</span>
          </div>
          <div class="section-card-body">
            <table class="line-items-table">
              <thead>
                <tr>
                  <th>Barang &amp; Invoice</th>
                  <th style="width: 155px">Harga (Rp.)</th>
                  <th style="width: 125px">Jumlah</th>
                  <th style="width: 130px" class="text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="line in editForm.items" :key="line.id">
                  <td>
                    <div class="item-cell">
                      <button
                        v-if="getItemPhoto(line.item_id, line.kode_barang, line.ukuran)"
                        type="button"
                        class="thumb-btn thumb-sm"
                        title="Klik untuk perbesar foto"
                        @click="
                          openPhotoLightbox(
                            getItemPhoto(line.item_id, line.kode_barang, line.ukuran),
                            `${line.nama_barang} (${line.ukuran})`,
                            `${line.invoice_number} • ${line.kode_barang}`,
                          )
                        "
                      >
                        <img :src="getItemPhoto(line.item_id, line.kode_barang, line.ukuran)" :alt="line.nama_barang" />
                      </button>
                      <div v-else class="thumb-empty thumb-sm">
                        <ImageIcon :size="14" />
                      </div>
                      <div>
                        <div class="font-bold">{{ line.nama_barang }} ({{ line.ukuran }})</div>
                        <div class="text-xs text-muted">
                          <code>{{ line.invoice_number }}</code> &bull; {{ line.kode_barang }}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <span class="input-addon left" style="padding: 0 8px; font-size: 11.5px">Rp.</span>
                      <FormattedNumberInput
                        v-model="line.unit_price"
                        :min="0"
                        class="input input-sm num"
                        required
                      />
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <FormattedNumberInput
                        v-model="line.qty"
                        :min="1"
                        class="input input-sm num"
                        required
                      />
                      <span class="input-addon-suffix">{{ line.satuan }}</span>
                    </div>
                  </td>
                  <td class="text-right num font-bold" style="padding-top: 10px">
                    {{ formatRupiah(Math.max(0, Number(line.unit_price) || 0) * Math.max(0, Number(line.qty) || 0)) }}
                  </td>
                </tr>
              </tbody>
            </table>

            <div class="summary-total-bar">
              <span class="font-bold text-brand">Total Tagihan PO Setelah Edit</span>
              <span class="font-bold num text-brand" style="font-size: 17px">{{ formatRupiah(editEstimatedTotal) }}</span>
            </div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeEditModal">Batal</button>
        <button type="submit" form="edit-po-form" class="btn btn-primary" :disabled="editSaving">
          {{ editSaving ? 'Menyimpan...' : 'Simpan Perubahan PO' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(deletePoTarget)"
      title="Hapus Pesanan / PO"
      :message="
        deletePoTarget
          ? `Yakin ingin menghapus ${deletePoTarget.po_number} (${deletePoTarget.customer_name})? Seluruh invoice, kwitansi pembayaran terkait akan dihapus, dan stok barang pesanan akan dikembalikan ke gudang.`
          : ''
      "
      confirm-text="Ya, Hapus PO & Kembalikan Stok"
      variant="danger"
      :loading="deletingPo"
      @confirm="confirmDeletePO"
      @close="deletePoTarget = null"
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
