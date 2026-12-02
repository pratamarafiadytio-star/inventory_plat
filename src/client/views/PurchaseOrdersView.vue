<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  ClipboardList,
  CreditCard,
  Eye,
  FileDown,
  Image as ImageIcon,
  Info,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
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
import { formatDateID, formatDateTimeID, formatRupiah, todayISO } from '@/lib/format'
import { downloadInvoicePdf, downloadReceiptPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'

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

// Create PO modal
const createModalOpen = ref(false)
const createSaving = ref(false)
const createForm = reactive({
  customer_name: '',
  order_date: todayISO(),
  notes: '',
  initial_payment_amount: 0,
  initial_payment_date: todayISO(),
  initial_payment_notes: 'Pembayaran awal',
  lines: [{ item_id: '', qty: 1, unit_price: 0 }] as OrderLineDraft[],
})

// Add Order modal
const addModalOpen = ref(false)
const addSaving = ref(false)
const addTargetPo = ref<PurchaseOrderDetail | null>(null)
const addForm = reactive({
  order_date: todayISO(),
  invoice_id: 'new' as string,
  lines: [{ item_id: '', qty: 1, unit_price: 0 }] as OrderLineDraft[],
})

// Detail PO modal
const detailModalOpen = ref(false)
const detailLoading = ref(false)
const activePo = ref<PurchaseOrderDetail | null>(null)
const detailSectionFilter = ref<'all' | 'orders' | 'payments'>('all')

// Payment modal
const paymentModalOpen = ref(false)
const paymentSaving = ref(false)
const paymentForm = reactive({
  invoice_id: '',
  payment_date: todayISO(),
  amount: 0,
  notes: '',
})

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))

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

async function loadAll() {
  loading.value = true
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

/* ---------- Create PO ---------- */
function openCreateModal() {
  const first = items.value[0]
  createForm.customer_name = ''
  createForm.order_date = todayISO()
  createForm.notes = ''
  createForm.initial_payment_amount = 0
  createForm.initial_payment_date = todayISO()
  createForm.initial_payment_notes = 'Pembayaran awal'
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
    toast.success(`PO ${res.po.po_number} berhasil dibuat (${res.po.invoices[0]?.invoice_number}).`)
    await loadAll()
    activePo.value = res.po
    detailSectionFilter.value = 'all'
    detailModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat PO.')
  } finally {
    createSaving.value = false
  }
}

/* ---------- Detail PO ---------- */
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

/* ---------- Add Order to Existing PO ---------- */
async function openAddOrderModal(poId: string) {
  if (!poId) {
    toast.error('Pilih PO terlebih dahulu.')
    return
  }
  try {
    const [poRes, itemsRes] = await Promise.all([api.pos.get(poId), api.items.list()])
    items.value = itemsRes.items
    const first = items.value[0]
    addTargetPo.value = poRes.po
    addForm.order_date = todayISO()
    addForm.invoice_id = poRes.po.invoices[0]?.id || 'new'
    addForm.lines = [{ item_id: first?.id || '', qty: 1, unit_price: first?.harga ?? 0 }]
    addModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuka form tambah pesanan.')
  }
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
    addModalOpen.value = false
    toast.success(`Tambahan pesanan berhasil disimpan ke ${res.po.po_number}.`)
    await loadAll()
    if (activePo.value?.id === res.po.id) {
      activePo.value = res.po
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menambah pesanan.')
  } finally {
    addSaving.value = false
  }
}

/* ---------- Record Payment ---------- */
function openPaymentModal(invoice: POInvoiceSummary) {
  paymentForm.invoice_id = invoice.id
  paymentForm.payment_date = todayISO()
  paymentForm.amount = invoice.remaining_amount
  paymentForm.notes = ''
  paymentModalOpen.value = true
}

async function submitPayment() {
  if (!activePo.value) return
  paymentSaving.value = true
  try {
    const res = await api.pos.recordPayment(activePo.value.id, {
      invoice_id: paymentForm.invoice_id,
      payment_date: paymentForm.payment_date,
      amount: Number(paymentForm.amount),
      notes: paymentForm.notes,
    })
    activePo.value = res.po
    paymentModalOpen.value = false
    toast.success(`Pembayaran dicatat — Kwitansi ${res.payment.receipt_number} siap diunduh.`)
    await loadAll()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.')
  } finally {
    paymentSaving.value = false
  }
}

function printInvoice(invoice: POInvoiceSummary) {
  if (!activePo.value) return
  downloadInvoicePdf(activePo.value, invoice, settings.value)
}

function printReceipt(payment: POPaymentRecord) {
  if (!activePo.value) return
  downloadReceiptPdf(activePo.value, payment, settings.value)
}

onMounted(loadAll)
</script>

<template>
  <div>
    <!-- Toolbar -->
    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 300px">
          <Search :size="16" class="input-icon-left" />
          <input v-model="search" type="text" class="input input-with-icon" placeholder="Cari nomor PO atau pemesan..." />
        </div>
        <select v-model="statusFilter" class="select select-sm" style="width: auto">
          <option value="all">Semua Status</option>
          <option value="Belum bayar">Belum bayar</option>
          <option value="Sebagian">Sebagian</option>
          <option value="Lunas">Lunas</option>
        </select>
      </div>

      <div class="toolbar-group">
        <template v-if="pos.length > 0">
          <select v-model="quickSelectedPoId" class="select select-sm" style="width: auto; max-width: 220px">
            <option v-for="p in pos" :key="p.id" :value="p.id">{{ p.po_number }} — {{ p.customer_name }}</option>
          </select>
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

    <!-- Table PO -->
    <div class="card">
      <div class="table-wrap">
        <table v-if="!loading && filteredPos.length > 0" class="table">
          <thead>
            <tr>
              <th>Nomor PO</th>
              <th>Pemesan &amp; Tanggal</th>
              <th class="text-center">Invoice</th>
              <th class="text-right">Total Tagihan</th>
              <th class="text-right">Dibayar</th>
              <th class="text-right">Sisa Tagihan</th>
              <th>Status</th>
              <th>PIC</th>
              <th class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="po in filteredPos" :key="po.id">
              <td><code>{{ po.po_number }}</code></td>
              <td>
                <div class="font-bold">{{ po.customer_name }}</div>
                <div class="text-xs text-muted">{{ formatDateID(po.order_date) }}</div>
              </td>
              <td class="text-center">
                <span class="badge badge-neutral">{{ po.invoice_count }} inv</span>
              </td>
              <td class="text-right num font-bold">{{ formatRupiah(po.total_amount) }}</td>
              <td class="text-right num font-semibold text-success">{{ formatRupiah(po.paid_amount) }}</td>
              <td class="text-right num font-bold" :class="po.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                {{ formatRupiah(po.remaining_amount) }}
              </td>
              <td>
                <span class="badge" :class="statusBadge(po.status)">{{ po.status }}</span>
              </td>
              <td>
                <div class="pic-cell">
                  <span class="pic-name">{{ po.created_by_name || '-' }}</span>
                  <span class="pic-time">{{ formatDateTimeID(po.created_at) }}</span>
                </div>
              </td>
              <td class="text-right">
                <div style="display: inline-flex; gap: 6px">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    title="Lihat rincian PO & pembayaran"
                    @click="openDetailModal(po.id)"
                  >
                    <Eye :size="15" />
                    Rincian
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm"
                    title="Tambah pesanan ke PO ini"
                    @click="openAddOrderModal(po.id)"
                  >
                    <Plus :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat daftar pesanan / PO...</div>
        <div v-else class="empty-state">Belum ada pesanan / PO tercatat. Klik "Buat Pesanan Baru (PO)".</div>
      </div>
    </div>

    <!-- MODAL 1: BUAT PESANAN BARU (PO) — Matching Image 2 with Clear Order vs Payment Separation -->
    <ModalDialog
      :open="createModalOpen"
      title="Buat Pesanan Baru (PO)"
      subtitle="Dipisahkan jelas antara Pencatatan Pesanan dan Pembayaran Awal agar mudah dibaca"
      size="lg"
      accent="emerald"
      @close="createModalOpen = false"
    >
      <template #icon>
        <ShoppingBag :size="20" />
      </template>

      <form id="create-po-form" @submit.prevent="submitCreatePO">
        <div class="alert alert-info">
          <Info :size="16" style="flex-shrink: 0; margin-top: 2px" />
          <span>Nomor PO dan invoice pertama dibuat otomatis oleh sistem saat pesanan disimpan.</span>
        </div>

        <!-- BAGIAN 1: PENCATATAN PESANAN (Emerald Theme) -->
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

            <!-- Barang Dipesan (Dengan Gambar per Baris & Harga Bisa Di-Adjust Tanpa Ubah Master) -->
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
              <span class="font-bold" style="font-size: 13.5px; color: var(--brand-deep)">Barang Dipesan</span>
              <button type="button" class="btn btn-outline-brand btn-sm" @click="addCreateLine">
                <Plus :size="14" />
                Tambah Baris
              </button>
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
                      <div class="item-select-thumb">
                        <img
                          v-if="getLineItem(line.item_id)?.foto"
                          :src="getLineItem(line.item_id)?.foto"
                          :alt="getLineItem(line.item_id)?.nama"
                        />
                        <ImageIcon v-else :size="16" />
                      </div>
                      <div style="flex: 1; min-width: 0">
                        <select v-model="line.item_id" class="select select-sm" required @change="onLineItemChange(line)">
                          <option value="" disabled>-- Pilih barang --</option>
                          <option v-for="it in items" :key="it.id" :value="it.id">
                            {{ it.kode }} • {{ it.nama }} ({{ it.ukuran }})
                          </option>
                        </select>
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
                      <input
                        v-model.number="line.unit_price"
                        type="number"
                        min="0"
                        step="1"
                        class="input input-sm num"
                        required
                      />
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <input
                        v-model.number="line.qty"
                        type="number"
                        min="1"
                        :max="getLineItem(line.item_id)?.stok ?? undefined"
                        step="1"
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

        <!-- BAGIAN 2: PEMBAYARAN AWAL (Amber/Gold Theme — Clear Visual Separator!) -->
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
                  <input
                    v-model.number="createForm.initial_payment_amount"
                    type="number"
                    min="0"
                    :max="createEstimatedTotal"
                    step="1"
                    class="num"
                  />
                </div>
                <span class="form-hint">Isi 0 jika pelanggan membayar kemudian (Belum bayar).</span>
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Bayar Awal</label>
                <input v-model="createForm.initial_payment_date" type="date" class="input" />
              </div>
              <div v-if="createForm.initial_payment_amount > 0" class="form-group full">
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

    <!-- MODAL 2: RINCIAN PO (Upgraded Image 3 — Crystal-clear separation of Pencatatan Pesanan vs Pembayaran) -->
    <ModalDialog
      :open="detailModalOpen"
      :title="activePo ? `Rincian ${activePo.po_number} — ${activePo.customer_name}` : 'Rincian PO'"
      :subtitle="activePo ? `Dibuat ${formatDateID(activePo.order_date)} oleh ${activePo.created_by_name || 'Petugas'}` : ''"
      size="xl"
      accent="emerald"
      @close="detailModalOpen = false"
    >
      <template #icon>
        <ShoppingBag :size="20" />
      </template>

      <div v-if="detailLoading" class="empty-state">Memuat rincian PO...</div>

      <template v-else-if="activePo">
        <!-- Top Header & Payment Progress -->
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
            <button type="button" class="btn btn-primary btn-sm" @click="openAddOrderModal(activePo.id)">
              <Plus :size="15" />
              Tambah Pesanan
            </button>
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

        <!-- Filter Tabs: All / Pencatatan Pesanan / Pembayaran -->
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

        <!-- PANEL 1: PENCATATAN PESANAN (Emerald Theme) -->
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
                    <span class="font-bold">{{ line.nama_barang }}</span> ({{ line.ukuran }})
                    <span class="text-xs text-muted">[{{ line.kode_barang }}]</span>
                  </td>
                  <td class="text-right num font-semibold">{{ line.qty }} {{ line.satuan }}</td>
                  <td class="text-right num">{{ formatRupiah(line.unit_price) }}</td>
                  <td class="text-right num font-bold">{{ formatRupiah(line.subtotal) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- PANEL 2: TAGIHAN INVOICE & PEMBAYARAN / KWITANSI (Amber/Gold Theme) -->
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
            <!-- Daftar Invoice Cards -->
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
                  <div class="text-sm" style="margin-top: 5px; display: flex; gap: 12px; flex-wrap: wrap">
                    <span>Total: <strong class="num">{{ formatRupiah(inv.total_amount) }}</strong></span>
                    <span class="text-success">Dibayar: <strong class="num">{{ formatRupiah(inv.paid_amount) }}</strong></span>
                    <span :class="inv.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                      Sisa: <strong class="num">{{ formatRupiah(inv.remaining_amount) }}</strong>
                    </span>
                  </div>
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <button type="button" class="btn btn-secondary btn-sm" @click="printInvoice(inv)">
                    <FileDown :size="14" />
                    Unduh Invoice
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

            <!-- Riwayat Pembayaran & Kwitansi -->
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
                      <th class="text-right">Kwitansi</th>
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
                        <button type="button" class="btn btn-secondary btn-sm" @click="printReceipt(pay)">
                          <Receipt :size="14" />
                          PDF
                        </button>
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

    <!-- MODAL 3: TAMBAH PESANAN KE PO EXISTING -->
    <ModalDialog
      :open="addModalOpen"
      :title="addTargetPo ? `Tambah Pesanan ke ${addTargetPo.po_number}` : 'Tambah Pesanan'"
      :subtitle="addTargetPo ? `Pemesan: ${addTargetPo.customer_name}` : ''"
      size="lg"
      accent="emerald"
      @close="addModalOpen = false"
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
            <select v-model="addForm.invoice_id" class="select" required>
              <option v-for="inv in addTargetPo?.invoices || []" :key="inv.id" :value="inv.id">
                Gabung ke {{ inv.invoice_number }} ({{ inv.status }})
              </option>
              <option value="new">+ Buat Invoice Baru Terpisah</option>
            </select>
          </div>
        </div>

        <div class="section-card order-theme" style="margin-bottom: 0">
          <div class="section-card-head">
            <h4 class="section-card-title">Daftar Barang Tambahan</h4>
            <button type="button" class="btn btn-secondary btn-sm" @click="addExtraLine">
              <Plus :size="14" />
              Tambah Baris
            </button>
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
                      <div class="item-select-thumb">
                        <img
                          v-if="getLineItem(line.item_id)?.foto"
                          :src="getLineItem(line.item_id)?.foto"
                          :alt="getLineItem(line.item_id)?.nama"
                        />
                        <ImageIcon v-else :size="16" />
                      </div>
                      <select v-model="line.item_id" class="select select-sm" required @change="onLineItemChange(line)">
                        <option v-for="it in items" :key="it.id" :value="it.id">
                          {{ it.kode }} • {{ it.nama }} ({{ it.ukuran }}) — Stok: {{ it.stok }}
                        </option>
                      </select>
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <span class="input-addon left" style="padding: 0 8px; font-size: 11.5px">Rp.</span>
                      <input v-model.number="line.unit_price" type="number" min="0" step="1" class="input input-sm num" required />
                    </div>
                  </td>
                  <td>
                    <div class="input-addon-group">
                      <input
                        v-model.number="line.qty"
                        type="number"
                        min="1"
                        :max="getLineItem(line.item_id)?.stok ?? undefined"
                        step="1"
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

            <div class="summary-total-bar">
              <span class="font-bold text-brand">Estimasi Tambahan Tagihan</span>
              <span class="font-bold num text-brand" style="font-size: 16px">{{ formatRupiah(addEstimatedTotal) }}</span>
            </div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="addModalOpen = false">Batal</button>
        <button type="submit" form="add-po-items-form" class="btn btn-primary" :disabled="addSaving">
          {{ addSaving ? 'Menyimpan...' : 'Simpan Tambahan Pesanan' }}
        </button>
      </template>
    </ModalDialog>

    <!-- MODAL 4: CATAT PEMBAYARAN -->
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
              <input
                v-model.number="paymentForm.amount"
                type="number"
                min="1"
                :max="selectedPaymentInvoice?.remaining_amount ?? undefined"
                step="1"
                class="num"
                required
              />
            </div>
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
  </div>
</template>
