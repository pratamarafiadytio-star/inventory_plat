<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  CreditCard,
  Eye,
  FileDown,
  MapPin,
  Plus,
  Receipt,
  Search,
  Trash2,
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
import { formatDateID, formatRupiah, todayISO } from '@/lib/format'
import { downloadInvoicePdf, downloadReceiptPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import LocationPicker from '@/components/LocationPicker.vue'

interface OrderLineDraft {
  item_id: string
  qty: number
}

const toast = useToast()

const pos = ref<PurchaseOrderSummary[]>([])
const items = ref<Item[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const statusFilter = ref<'all' | 'Belum bayar' | 'Sebagian' | 'Lunas'>('all')

// Quick selector at top of PO list ("pilih PO yang sama di atas daftar, lalu klik ＋ Tambah Pesanan")
const quickSelectedPoId = ref('')

// Create PO modal
const createModalOpen = ref(false)
const createSaving = ref(false)
const showDeliveryMap = ref(false)
const createForm = reactive({
  customer_name: '',
  order_date: todayISO(),
  notes: '',
  delivery_address: '',
  delivery_lat: null as number | null,
  delivery_lng: null as number | null,
  initial_payment_amount: 0,
  initial_payment_date: todayISO(),
  initial_payment_notes: 'Pembayaran awal',
  lines: [{ item_id: '', qty: 1 }] as OrderLineDraft[],
})

// Add Order modal (Tambah Pesanan ke PO yang sudah ada)
const addModalOpen = ref(false)
const addSaving = ref(false)
const addTargetPo = ref<PurchaseOrderDetail | null>(null)
const addForm = reactive({
  order_date: todayISO(),
  invoice_id: 'new' as string,
  lines: [{ item_id: '', qty: 1 }] as OrderLineDraft[],
})

// Detail PO modal (ikon mata)
const detailModalOpen = ref(false)
const detailLoading = ref(false)
const activePo = ref<PurchaseOrderDetail | null>(null)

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
    const it = itemMap.value.get(line.item_id)
    if (!it) return sum
    return sum + it.harga * Math.max(0, Number(line.qty) || 0)
  }, 0),
)

const addEstimatedTotal = computed(() =>
  addForm.lines.reduce((sum, line) => {
    const it = itemMap.value.get(line.item_id)
    if (!it) return sum
    return sum + it.harga * Math.max(0, Number(line.qty) || 0)
  }, 0),
)

const selectedPaymentInvoice = computed<POInvoiceSummary | null>(() => {
  if (!activePo.value) return null
  return activePo.value.invoices.find((inv) => inv.id === paymentForm.invoice_id) || null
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
  const it = itemMap.value.get(line.item_id)
  return it ? it.harga * Math.max(0, Number(line.qty) || 0) : 0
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
  createForm.customer_name = ''
  createForm.order_date = todayISO()
  createForm.notes = ''
  createForm.delivery_address = ''
  createForm.delivery_lat = null
  createForm.delivery_lng = null
  createForm.initial_payment_amount = 0
  createForm.initial_payment_date = todayISO()
  createForm.initial_payment_notes = 'Pembayaran awal'
  createForm.lines = [{ item_id: items.value[0]?.id || '', qty: 1 }]
  showDeliveryMap.value = false
  createModalOpen.value = true
}

function addCreateLine() {
  createForm.lines.push({ item_id: items.value[0]?.id || '', qty: 1 })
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
      delivery_address: createForm.delivery_address,
      delivery_lat: createForm.delivery_lat,
      delivery_lng: createForm.delivery_lng,
      items: createForm.lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
      initial_payment_amount: Number(createForm.initial_payment_amount) || 0,
      initial_payment_date: createForm.initial_payment_date || createForm.order_date,
      initial_payment_notes: createForm.initial_payment_notes,
    })
    createModalOpen.value = false
    toast.success(`PO ${res.po.po_number} berhasil dibuat (${res.po.invoices[0]?.invoice_number}).`)
    await loadAll()
    activePo.value = res.po
    detailModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat PO.')
  } finally {
    createSaving.value = false
  }
}

/* ---------- Detail PO (Ikon Mata) ---------- */
async function openDetailModal(poId: string) {
  detailModalOpen.value = true
  detailLoading.value = true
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

/* ---------- Add Order to Existing PO (＋ Tambah Pesanan) ---------- */
async function openAddOrderModal(poId: string) {
  if (!poId) {
    toast.error('Pilih PO terlebih dahulu.')
    return
  }
  try {
    const [poRes, itemsRes] = await Promise.all([api.pos.get(poId), api.items.list()])
    items.value = itemsRes.items
    addTargetPo.value = poRes.po
    addForm.order_date = todayISO()
    // Default ke invoice pertama jika ada, user bisa pilih invoice lain atau 'new'
    addForm.invoice_id = poRes.po.invoices[0]?.id || 'new'
    addForm.lines = [{ item_id: items.value[0]?.id || '', qty: 1 }]
    addModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuka form tambah pesanan.')
  }
}

function addExtraLine() {
  addForm.lines.push({ item_id: items.value[0]?.id || '', qty: 1 })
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
      items: addForm.lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
    })
    addModalOpen.value = false
    toast.success(`Tambahan pesanan berhasil disimpan ke ${res.po.po_number}.`)
    await loadAll()
    activePo.value = res.po
    detailModalOpen.value = true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menambahkan pesanan.')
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
    toast.success(`Pembayaran dicatat. Kwitansi ${res.payment.receipt_number} siap diunduh.`)
    await loadAll()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.')
  } finally {
    paymentSaving.value = false
  }
}

/* ---------- PDF Downloads ---------- */
function handleDownloadInvoice(invoice: POInvoiceSummary) {
  if (!activePo.value) return
  downloadInvoicePdf(activePo.value, invoice, settings.value)
}

function handleDownloadReceipt(payment: POPaymentRecord) {
  if (!activePo.value) return
  downloadReceiptPdf(activePo.value, payment, settings.value)
}

onMounted(loadAll)
</script>

<template>
  <div>
    <!-- Quick Add Order Bar at top of PO list -->
    <div class="po-quick-bar">
      <div class="po-quick-left">
        <span class="font-semibold text-sm">Pelanggan pesan lagi?</span>
        <select v-model="quickSelectedPoId" class="select select-sm po-quick-select" :disabled="pos.length === 0">
          <option v-if="pos.length === 0" value="">Belum ada PO</option>
          <option v-for="po in pos" :key="po.id" :value="po.id">
            {{ po.po_number }} — {{ po.customer_name }} ({{ po.status }} • {{ po.invoice_count }} inv)
          </option>
        </select>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="!quickSelectedPoId"
          @click="openAddOrderModal(quickSelectedPoId)"
        >
          <Plus :size="15" />
          Tambah Pesanan
        </button>
      </div>

      <button type="button" class="btn btn-primary" @click="openCreateModal">
        <Plus :size="16" />
        Buat Pesanan
      </button>
    </div>

    <!-- Filter Toolbar -->
    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1">
        <div style="position: relative; flex: 1; max-width: 340px">
          <Search
            :size="16"
            style="position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--text-muted)"
          />
          <input
            v-model="search"
            type="text"
            class="input"
            style="padding-left: 34px"
            placeholder="Cari nomor PO atau nama pemesan..."
          />
        </div>
        <select v-model="statusFilter" class="select" style="width: auto">
          <option value="all">Semua Status</option>
          <option value="Belum bayar">Belum bayar</option>
          <option value="Sebagian">Sebagian</option>
          <option value="Lunas">Lunas</option>
        </select>
      </div>
      <div class="text-sm text-muted">Menampilkan {{ filteredPos.length }} dari {{ pos.length }} PO</div>
    </div>

    <!-- PO Table -->
    <div class="card">
      <div class="table-wrap">
        <table v-if="!loading && filteredPos.length > 0" class="table">
          <thead>
            <tr>
              <th>Nomor PO</th>
              <th>Pemesan</th>
              <th>Tanggal Awal</th>
              <th class="text-center">Invoice</th>
              <th class="text-right">Total Tagihan</th>
              <th class="text-right">Dibayar</th>
              <th class="text-right">Sisa Tagihan</th>
              <th>Status</th>
              <th class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="po in filteredPos" :key="po.id">
              <td class="font-bold"><code>{{ po.po_number }}</code></td>
              <td>
                <div class="font-semibold">{{ po.customer_name }}</div>
                <div v-if="po.notes" class="text-xs text-muted">{{ po.notes }}</div>
              </td>
              <td class="text-sm">{{ formatDateID(po.order_date) }}</td>
              <td class="text-center">
                <span class="badge badge-neutral">{{ po.invoice_count }} inv</span>
              </td>
              <td class="text-right num font-semibold">{{ formatRupiah(po.total_amount) }}</td>
              <td class="text-right num text-success">{{ formatRupiah(po.paid_amount) }}</td>
              <td class="text-right num font-semibold" :class="po.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                {{ formatRupiah(po.remaining_amount) }}
              </td>
              <td>
                <span class="badge" :class="statusBadge(po.status)">{{ po.status }}</span>
              </td>
              <td class="text-right">
                <div style="display: inline-flex; gap: 6px">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    title="Lihat Rincian & Riwayat PO"
                    @click="openDetailModal(po.id)"
                  >
                    <Eye :size="15" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    title="Tambah Pesanan ke PO ini"
                    @click="openAddOrderModal(po.id)"
                  >
                    <Plus :size="14" />
                    Tambah Pesanan
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat daftar PO...</div>
        <div v-else class="empty-state">Belum ada pesanan / PO yang sesuai filter.</div>
      </div>
    </div>

    <!-- MODAL 1: Buat Pesanan (PO Baru) -->
    <ModalDialog :open="createModalOpen" title="Buat Pesanan Baru (PO)" size="lg" @close="createModalOpen = false">
      <form id="create-po-form" @submit.prevent="submitCreatePO">
        <div class="alert alert-info">
          Nomor PO dan invoice pertama dibuat otomatis. Jika stok salah satu barang kurang, transaksi ditolak secara
          keseluruhan.
        </div>

        <div class="form-grid" style="margin-bottom: 16px">
          <div class="form-group">
            <label class="form-label">Nama Pemesan *</label>
            <input v-model="createForm.customer_name" type="text" class="input" placeholder="Mis. Rina" required />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Pesan *</label>
            <input v-model="createForm.order_date" type="date" class="input" required />
          </div>
          <div class="form-group full">
            <label class="form-label">Catatan PO (Opsional)</label>
            <input v-model="createForm.notes" type="text" class="input" placeholder="Keterangan tambahan pesanan" />
          </div>
        </div>

        <div class="line-items-box">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px">
            <span class="font-semibold">Daftar Barang Dipesan</span>
            <button type="button" class="btn btn-secondary btn-sm" @click="addCreateLine">
              <Plus :size="14" />
              Tambah Baris
            </button>
          </div>

          <div v-for="(line, idx) in createForm.lines" :key="idx" class="line-item-row">
            <div>
              <label class="form-label">Barang &amp; Ukuran</label>
              <select v-model="line.item_id" class="select select-sm" required>
                <option value="" disabled>-- Pilih barang --</option>
                <option v-for="it in items" :key="it.id" :value="it.id">
                  {{ it.kode }} • {{ it.nama }} ({{ it.ukuran }}) — {{ formatRupiah(it.harga) }}/{{ it.satuan }} [Stok:
                  {{ it.stok }}]
                </option>
              </select>
            </div>
            <div>
              <label class="form-label">Jumlah ({{ getLineItem(line.item_id)?.satuan || 'unit' }})</label>
              <input v-model.number="line.qty" type="number" min="1" step="1" class="input input-sm" required />
            </div>
            <div class="line-item-subtotal text-right">
              <div class="form-label">Subtotal</div>
              <div class="font-bold num" style="padding: 7px 0">{{ formatRupiah(lineSubtotal(line)) }}</div>
            </div>
            <div>
              <button
                type="button"
                class="btn btn-danger-outline btn-icon"
                :disabled="createForm.lines.length <= 1"
                title="Hapus baris"
                @click="removeCreateLine(idx)"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>

          <div
            style="
              margin-top: 12px;
              padding-top: 10px;
              border-top: 1px solid var(--border);
              display: flex;
              justify-content: space-between;
              align-items: center;
            "
          >
            <span class="font-semibold">Total Pesanan (Invoice Pertama)</span>
            <span class="font-bold num" style="font-size: 17px">{{ formatRupiah(createEstimatedTotal) }}</span>
          </div>
        </div>

        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">Pembayaran Awal (Rp)</label>
            <input
              v-model.number="createForm.initial_payment_amount"
              type="number"
              min="0"
              :max="createEstimatedTotal"
              step="1"
              class="input"
            />
            <span class="form-hint">Isi 0 jika pelanggan membayar kemudian.</span>
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Bayar Awal</label>
            <input v-model="createForm.initial_payment_date" type="date" class="input" />
          </div>
          <div class="form-group full">
            <label class="form-label">Alamat Pengiriman (Opsional)</label>
            <div style="display: flex; gap: 8px">
              <input
                v-model="createForm.delivery_address"
                type="text"
                class="input"
                placeholder="Alamat tujuan pengiriman pelanggan"
              />
              <button type="button" class="btn btn-secondary" @click="showDeliveryMap = !showDeliveryMap">
                <MapPin :size="15" />
                {{ showDeliveryMap ? 'Sembunyikan Peta' : 'Pin Peta' }}
              </button>
            </div>
          </div>
          <div v-if="showDeliveryMap" class="form-group full">
            <LocationPicker
              v-model:latitude="createForm.delivery_lat"
              v-model:longitude="createForm.delivery_lng"
              height="210px"
            />
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">Batal</button>
        <button type="submit" form="create-po-form" class="btn btn-primary" :disabled="createSaving">
          {{ createSaving ? 'Menyimpan...' : 'Simpan PO' }}
        </button>
      </template>
    </ModalDialog>

    <!-- MODAL 2: ＋ Tambah Pesanan ke PO yang Sudah Ada -->
    <ModalDialog
      :open="addModalOpen"
      :title="`Tambah Pesanan — ${addTargetPo?.po_number || ''} (${addTargetPo?.customer_name || ''})`"
      size="lg"
      @close="addModalOpen = false"
    >
      <form v-if="addTargetPo" id="add-order-form" @submit.prevent="submitAddOrder">
        <div class="alert alert-info">
          Semua baris pada penambahan ini akan memakai tanggal pesan dan invoice tujuan yang dipilih. Menambahkan barang
          ke invoice yang sudah dibayar akan membuka sisa tagihan baru tanpa mengubah kwitansi lama.
        </div>

        <div class="form-grid" style="margin-bottom: 16px">
          <div class="form-group">
            <label class="form-label">Tanggal Pesan Tambahan *</label>
            <input v-model="addForm.order_date" type="date" class="input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Invoice Tujuan *</label>
            <select v-model="addForm.invoice_id" class="select" required>
              <option v-for="inv in addTargetPo.invoices" :key="inv.id" :value="inv.id">
                {{ inv.invoice_number }} (Total {{ formatRupiah(inv.total_amount) }} • Sisa
                {{ formatRupiah(inv.remaining_amount) }})
              </option>
              <option value="new">＋ Buat invoice baru</option>
            </select>
          </div>
        </div>

        <div class="line-items-box">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px">
            <span class="font-semibold">Barang Tambahan</span>
            <button type="button" class="btn btn-secondary btn-sm" @click="addExtraLine">
              <Plus :size="14" />
              Tambah Baris
            </button>
          </div>

          <div v-for="(line, idx) in addForm.lines" :key="idx" class="line-item-row">
            <div>
              <label class="form-label">Barang &amp; Ukuran</label>
              <select v-model="line.item_id" class="select select-sm" required>
                <option value="" disabled>-- Pilih barang --</option>
                <option v-for="it in items" :key="it.id" :value="it.id">
                  {{ it.kode }} • {{ it.nama }} ({{ it.ukuran }}) — {{ formatRupiah(it.harga) }}/{{ it.satuan }} [Stok:
                  {{ it.stok }}]
                </option>
              </select>
            </div>
            <div>
              <label class="form-label">Jumlah ({{ getLineItem(line.item_id)?.satuan || 'unit' }})</label>
              <input v-model.number="line.qty" type="number" min="1" step="1" class="input input-sm" required />
            </div>
            <div class="line-item-subtotal text-right">
              <div class="form-label">Subtotal</div>
              <div class="font-bold num" style="padding: 7px 0">{{ formatRupiah(lineSubtotal(line)) }}</div>
            </div>
            <div>
              <button
                type="button"
                class="btn btn-danger-outline btn-icon"
                :disabled="addForm.lines.length <= 1"
                title="Hapus baris"
                @click="removeExtraLine(idx)"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>

          <div
            style="
              margin-top: 12px;
              padding-top: 10px;
              border-top: 1px solid var(--border);
              display: flex;
              justify-content: space-between;
              align-items: center;
            "
          >
            <span class="font-semibold">Subtotal Tambahan</span>
            <span class="font-bold num" style="font-size: 17px">{{ formatRupiah(addEstimatedTotal) }}</span>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="addModalOpen = false">Batal</button>
        <button type="submit" form="add-order-form" class="btn btn-primary" :disabled="addSaving">
          {{ addSaving ? 'Menyimpan...' : 'Simpan Tambahan Pesanan' }}
        </button>
      </template>
    </ModalDialog>

    <!-- MODAL 3: Rincian PO (Ikon Mata) -->
    <ModalDialog
      :open="detailModalOpen"
      :title="activePo ? `Rincian ${activePo.po_number} — ${activePo.customer_name}` : 'Rincian PO'"
      size="xl"
      @close="detailModalOpen = false"
    >
      <div v-if="detailLoading" class="empty-state">Memuat rincian PO...</div>

      <template v-else-if="activePo">
        <div
          style="
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
            margin-bottom: 14px;
          "
        >
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <strong style="font-size: 16px">{{ activePo.po_number }}</strong>
              <span class="badge" :class="statusBadge(activePo.status)">{{ activePo.status }}</span>
              <span class="text-sm text-muted">Pemesan: <strong>{{ activePo.customer_name }}</strong></span>
            </div>
            <div v-if="activePo.delivery_address" class="text-xs text-muted" style="margin-top: 3px">
              Alamat: {{ activePo.delivery_address }}
              <span v-if="activePo.delivery_lat !== null && activePo.delivery_lng !== null">
                ({{ activePo.delivery_lat.toFixed(5) }}, {{ activePo.delivery_lng.toFixed(5) }})
              </span>
            </div>
          </div>

          <button type="button" class="btn btn-primary btn-sm" @click="openAddOrderModal(activePo.id)">
            <Plus :size="14" />
            Tambah Pesanan
          </button>
        </div>

        <!-- Combined Summary -->
        <div class="summary-strip">
          <div>
            <div class="summary-cell-label">Jumlah Invoice</div>
            <div class="summary-cell-val">{{ activePo.invoices.length }}</div>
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
            <div class="summary-cell-label">Sisa Tagihan PO</div>
            <div class="summary-cell-val" :class="activePo.remaining_amount > 0 ? 'text-danger' : 'text-success'">
              {{ formatRupiah(activePo.remaining_amount) }}
            </div>
          </div>
        </div>

        <!-- Invoices List -->
        <h4 style="margin: 0 0 10px; font-size: 14px">Daftar Invoice ({{ activePo.invoices.length }})</h4>
        <div class="invoice-grid">
          <div v-for="inv in activePo.invoices" :key="inv.id" class="invoice-card">
            <div>
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                <strong class="num">{{ inv.invoice_number }}</strong>
                <span class="badge" :class="statusBadge(inv.status)">{{ inv.status }}</span>
                <span class="text-xs text-muted">{{ inv.items.length }} baris barang</span>
              </div>
              <div class="text-sm text-muted" style="margin-top: 4px">
                Total: <strong class="num" style="color: var(--text-primary)">{{ formatRupiah(inv.total_amount) }}</strong>
                &bull; Dibayar: <strong class="num text-success">{{ formatRupiah(inv.paid_amount) }}</strong>
                &bull; Sisa:
                <strong class="num" :class="inv.remaining_amount > 0 ? 'text-danger' : 'text-success'">
                  {{ formatRupiah(inv.remaining_amount) }}
                </strong>
              </div>
            </div>

            <div style="display: flex; gap: 8px; flex-wrap: wrap">
              <button type="button" class="btn btn-secondary btn-sm" @click="handleDownloadInvoice(inv)">
                <FileDown :size="14" />
                Unduh Invoice
              </button>
              <button
                v-if="inv.remaining_amount > 0"
                type="button"
                class="btn btn-primary btn-sm"
                @click="openPaymentModal(inv)"
              >
                <CreditCard :size="14" />
                Catat Pembayaran
              </button>
            </div>
          </div>
        </div>

        <!-- Chronological Order History (Oldest -> Newest) -->
        <h4 style="margin: 18px 0 8px; font-size: 14px">
          Riwayat Pesanan (Tanggal Paling Lama ke Terbaru)
        </h4>
        <div class="card" style="margin-bottom: 20px">
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Invoice</th>
                  <th>Barang &amp; Ukuran</th>
                  <th class="text-right">Jumlah</th>
                  <th>Satuan</th>
                  <th class="text-right">Harga</th>
                  <th class="text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="it in activePo.items" :key="it.id">
                  <td class="text-sm">{{ formatDateID(it.order_date) }}</td>
                  <td><code class="text-xs">{{ it.invoice_number }}</code></td>
                  <td>
                    <span class="font-semibold">{{ it.nama_barang }}</span>, {{ it.ukuran }}
                    <span class="text-xs text-muted">({{ it.kode_barang }})</span>
                  </td>
                  <td class="text-right num font-semibold">{{ it.qty }}</td>
                  <td>{{ it.satuan }}</td>
                  <td class="text-right num">{{ formatRupiah(it.unit_price) }}</td>
                  <td class="text-right num font-semibold">{{ formatRupiah(it.subtotal) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Payments & Receipts History -->
        <h4 style="margin: 0 0 8px; font-size: 14px">
          Riwayat Pembayaran &amp; Kwitansi ({{ activePo.payments.length }})
        </h4>
        <div class="card">
          <div class="table-wrap">
            <table v-if="activePo.payments.length > 0" class="table">
              <thead>
                <tr>
                  <th>No. Kwitansi</th>
                  <th>Invoice Tujuan</th>
                  <th>Tanggal Bayar</th>
                  <th class="text-right">Nominal Diterima</th>
                  <th class="text-right">Sisa Saat Pembayaran</th>
                  <th>Catatan</th>
                  <th class="text-right">Dokumen</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="pay in activePo.payments" :key="pay.id">
                  <td class="font-bold"><code>{{ pay.receipt_number }}</code></td>
                  <td><code class="text-xs">{{ pay.invoice_number }}</code></td>
                  <td class="text-sm">{{ formatDateID(pay.payment_date) }}</td>
                  <td class="text-right num font-semibold text-success">{{ formatRupiah(pay.amount) }}</td>
                  <td class="text-right num">{{ formatRupiah(pay.remaining_after) }}</td>
                  <td class="text-sm text-muted">{{ pay.notes || '-' }}</td>
                  <td class="text-right">
                    <button type="button" class="btn btn-secondary btn-sm" @click="handleDownloadReceipt(pay)">
                      <Receipt :size="14" />
                      Unduh Kwitansi
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">Belum ada pembayaran tercatat untuk PO ini.</div>
          </div>
        </div>
      </template>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailModalOpen = false">Tutup</button>
      </template>
    </ModalDialog>

    <!-- MODAL 4: Catat Pembayaran Invoice -->
    <ModalDialog
      :open="paymentModalOpen"
      :title="`Catat Pembayaran — ${selectedPaymentInvoice?.invoice_number || ''}`"
      @close="paymentModalOpen = false"
    >
      <form v-if="selectedPaymentInvoice" id="payment-form" @submit.prevent="submitPayment">
        <div class="alert alert-info">
          Sisa tagihan <strong>{{ selectedPaymentInvoice.invoice_number }}</strong> saat ini:
          <strong>{{ formatRupiah(selectedPaymentInvoice.remaining_amount) }}</strong>. Pembayaran dapat dilakukan
          bertahap dan setiap pembayaran menghasilkan kwitansi PDF bernomor tersendiri.
        </div>

        <div class="form-group">
          <label class="form-label">Tanggal Bayar *</label>
          <input v-model="paymentForm.payment_date" type="date" class="input" required />
        </div>

        <div class="form-group">
          <label class="form-label">Nominal Pembayaran (Rp) *</label>
          <div style="display: flex; gap: 8px">
            <input
              v-model.number="paymentForm.amount"
              type="number"
              min="1"
              :max="selectedPaymentInvoice.remaining_amount"
              step="1"
              class="input"
              required
            />
            <button
              type="button"
              class="btn btn-secondary"
              @click="paymentForm.amount = selectedPaymentInvoice.remaining_amount"
            >
              Lunasi
            </button>
          </div>
          <span class="form-hint">
            Sisa setelah pembayaran ini:
            <strong>
              {{ formatRupiah(Math.max(0, selectedPaymentInvoice.remaining_amount - (Number(paymentForm.amount) || 0))) }}
            </strong>
          </span>
        </div>

        <div class="form-group">
          <label class="form-label">Catatan Pembayaran</label>
          <input
            v-model="paymentForm.notes"
            type="text"
            class="input"
            placeholder="Mis. Transfer BCA / Tunai / Pelunasan"
          />
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="paymentModalOpen = false">Batal</button>
        <button type="submit" form="payment-form" class="btn btn-primary" :disabled="paymentSaving">
          {{ paymentSaving ? 'Menyimpan...' : 'Simpan Pembayaran' }}
        </button>
      </template>
    </ModalDialog>
  </div>
</template>
