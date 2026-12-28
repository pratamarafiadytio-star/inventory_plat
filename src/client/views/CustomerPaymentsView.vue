<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Building2,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  History,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-vue-next'
import type {
  CustomerLedgerSummary,
  CustomerPaymentRecord,
  CustomerRecord,
} from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatRupiah, todayISO } from '@/lib/format'
import { resolveMediaUrl } from '@/lib/media'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useI18n } from '@/composables/useI18n'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

const route = useRoute()
const router = useRouter()
const { dict, isEn } = useI18n()
const toast = useToast()

const activeTab = ref<'ledgers' | 'history'>('ledgers')
const loading = ref(true)
const payments = ref<CustomerPaymentRecord[]>([])
const ledgers = ref<CustomerLedgerSummary[]>([])
const customers = ref<CustomerRecord[]>([])
const search = ref('')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const payModalOpen = ref(false)
const paySaving = ref(false)
const uploadingProof = ref(false)
const allocationMode = ref<'auto' | 'manual'>('auto')
const payForm = reactive({
  customer_key: '',
  payment_date: todayISO(),
  amount: '' as number | '',
  payment_method: 'Transfer Bank',
  proof_url: '',
  proof_name: '',
  notes: '',
  manualAllocations: {} as Record<string, number>,
})

const detailLedger = ref<CustomerLedgerSummary | null>(null)
const cancelTarget = ref<CustomerPaymentRecord | null>(null)
const cancelling = ref(false)
const deleteTarget = ref<CustomerPaymentRecord | null>(null)
const deleting = ref(false)
const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const methodOptions = [
  { value: 'Transfer Bank', label: 'Transfer Bank' },
  { value: 'Tunai', label: 'Tunai / Cash' },
  { value: 'Giro / Cek', label: 'Giro / Cek' },
  { value: 'QRIS / Virtual Account', label: 'QRIS / Virtual Account' },
]

const customerChoices = computed(() => {
  const seen = new Map<string, { value: string; label: string; sublabel: string; badge?: string }>()
  for (const l of ledgers.value) {
    const key = l.customer_id || `name::${l.customer_name}`
    seen.set(key, {
      value: key,
      label: l.customer_name,
      sublabel: `Total Tagihan ${formatRupiah(l.total_billed)} • Sisa Piutang ${formatRupiah(l.remaining_receivable)}`,
      badge: l.remaining_receivable > 0 ? formatRupiah(l.remaining_receivable) : 'Lunas',
    })
  }
  for (const c of customers.value) {
    if (c.is_active === false || seen.has(c.id)) continue
    seen.set(c.id, {
      value: c.id,
      label: c.name,
      sublabel: c.address || 'Belum ada tagihan',
    })
  }
  return [...seen.values()]
})

const selectedLedger = computed<CustomerLedgerSummary | null>(() => {
  if (!payForm.customer_key) return null
  if (payForm.customer_key.startsWith('name::')) {
    const name = payForm.customer_key.slice(6)
    return ledgers.value.find((l) => l.customer_name === name) || null
  }
  return ledgers.value.find((l) => l.customer_id === payForm.customer_key) || null
})

const selectedUnpaidDocs = computed(() =>
  (selectedLedger.value?.documents || []).filter((d) => d.remaining_amount > 0),
)

const payAmountNum = computed(() => Math.max(0, Number(payForm.amount) || 0))
const totalManualAlloc = computed(() =>
  selectedUnpaidDocs.value.reduce((s, d) => s + Math.max(0, Number(payForm.manualAllocations[d.id]) || 0), 0),
)
const projectedCreditBalance = computed(() => {
  if (payAmountNum.value <= 0) return 0
  if (allocationMode.value === 'manual') {
    return Math.max(0, payAmountNum.value - totalManualAlloc.value)
  }
  const totalRem = selectedLedger.value?.remaining_receivable || 0
  return Math.max(0, payAmountNum.value - totalRem)
})

watch(
  () => payForm.customer_key,
  () => {
    payForm.manualAllocations = {}
  },
)

const filteredLedgers = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return ledgers.value
  return ledgers.value.filter(
    (l) =>
      l.customer_name.toLowerCase().includes(q) ||
      l.documents.some((d) => d.document_number.toLowerCase().includes(q) || d.dn_number.toLowerCase().includes(q)),
  )
})

const filteredPayments = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = !q
    ? payments.value
    : payments.value.filter(
        (p) =>
          p.payment_number.toLowerCase().includes(q) ||
          p.customer_name.toLowerCase().includes(q) ||
          p.payment_method.toLowerCase().includes(q) ||
          p.notes.toLowerCase().includes(q),
      )
  return [...list].sort((a, b) => {
    const da = a.payment_date || ''
    const db = b.payment_date || ''
    const cmp = da.localeCompare(db) || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const grandStats = computed(() => ({
  billed: ledgers.value.reduce((s, l) => s + l.total_billed, 0),
  paid: payments.value.filter((p) => p.status !== 'cancelled').reduce((s, p) => s + p.amount, 0),
  receivable: ledgers.value.reduce((s, l) => s + l.remaining_receivable, 0),
  credit: ledgers.value.reduce((s, l) => s + l.credit_balance, 0),
}))

function checkRoutePrefill() {
  const qCust = String(route.query.customer || '')
  if (qCust) {
    const matchLedger = ledgers.value.find((l) => l.customer_id === qCust || l.customer_name === qCust)
    openPayModal(matchLedger ? matchLedger.customer_id || `name::${matchLedger.customer_name}` : qCust)
    router.replace({ path: '/pembayaran' })
  }
}

async function loadAll(silent = false) {
  if (!silent && ledgers.value.length === 0 && payments.value.length === 0) loading.value = true
  try {
    const [payRes, custRes] = await Promise.all([api.customerPayments.list(), api.customers.list()])
    payments.value = payRes.payments
    ledgers.value = payRes.ledgers
    customers.value = custRes.customers
    if (detailLedger.value) {
      detailLedger.value =
        ledgers.value.find((l) => l.customer_name === detailLedger.value?.customer_name) || detailLedger.value
    }
    checkRoutePrefill()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat pembayaran customer.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['customer-payments', 'sales-invoices', 'delivery-notes', 'customers'])
onActivated(checkRoutePrefill)

function openPayModal(customerKey = '') {
  payForm.customer_key = customerKey || customerChoices.value[0]?.value || ''
  payForm.payment_date = todayISO()
  payForm.amount = ''
  payForm.payment_method = 'Transfer Bank'
  payForm.proof_url = ''
  payForm.proof_name = ''
  payForm.notes = ''
  payForm.manualAllocations = {}
  allocationMode.value = 'auto'
  payModalOpen.value = true
}

async function handleProofUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploadingProof.value = true
  try {
    const res = await api.media.upload(file)
    payForm.proof_url = res.url
    payForm.proof_name = file.name
    toast.success(`Bukti transfer "${file.name}" berhasil diunggah.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunggah bukti transfer.')
  } finally {
    uploadingProof.value = false
    input.value = ''
  }
}

async function submitPayment() {
  if (!payForm.customer_key) {
    toast.error('Pilih customer terlebih dahulu.')
    return
  }
  const amount = Number(payForm.amount)
  if (payForm.amount === '' || !Number.isFinite(amount) || amount <= 0) {
    toast.error('Nominal pembayaran wajib diisi lebih dari 0.')
    return
  }
  if (allocationMode.value === 'manual' && totalManualAlloc.value > amount) {
    toast.error('Total alokasi manual melebihi nominal pembayaran.')
    return
  }

  let customerId: string | null = null
  let customerName = ''
  if (payForm.customer_key.startsWith('name::')) {
    customerName = payForm.customer_key.slice(6)
  } else {
    customerId = payForm.customer_key
    customerName =
      customers.value.find((c) => c.id === customerId)?.name ||
      ledgers.value.find((l) => l.customer_id === customerId)?.customer_name ||
      ''
  }

  const manualAllocList =
    allocationMode.value === 'manual'
      ? selectedUnpaidDocs.value
          .map((d) => ({
            doc_type: d.doc_type,
            doc_id: d.id,
            amount: Math.max(0, Number(payForm.manualAllocations[d.id]) || 0),
          }))
          .filter((a) => a.amount > 0)
      : undefined

  paySaving.value = true
  try {
    const res = await api.customerPayments.create({
      customer_id: customerId,
      customer_name: customerName,
      payment_date: payForm.payment_date,
      amount,
      payment_method: payForm.payment_method,
      proof_url: payForm.proof_url,
      proof_name: payForm.proof_name,
      notes: payForm.notes,
      allocations: manualAllocList,
    })
    payModalOpen.value = false
    toast.success(
      `Pembayaran ${res.payment.payment_number} (${formatRupiah(res.payment.amount)}) berhasil dicatat!`,
    )
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran.')
  } finally {
    paySaving.value = false
  }
}

async function runCancelPayment() {
  if (!cancelTarget.value) return
  cancelling.value = true
  try {
    await api.customerPayments.cancel(cancelTarget.value.id)
    toast.success(`Pembayaran ${cancelTarget.value.payment_number} dibatalkan & alokasi piutang dikembalikan.`)
    cancelTarget.value = null
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membatalkan pembayaran.')
  } finally {
    cancelling.value = false
  }
}

async function runDeletePayment() {
  if (!deleteTarget.value) return
  deleting.value = true
  const target = deleteTarget.value
  try {
    await api.customerPayments.delete(target.id)
    toast.success(`Pembayaran ${target.payment_number} berhasil dihapus & alokasi piutang dikembalikan.`)
    deleteTarget.value = null
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus pembayaran.')
  } finally {
    deleting.value = false
  }
}

function openProof(pay: CustomerPaymentRecord) {
  if (!pay.proof_url) return
  if (pay.proof_url.toLowerCase().endsWith('.pdf')) {
    window.open(resolveMediaUrl(pay.proof_url), '_blank', 'noopener')
    return
  }
  lightbox.value = {
    src: resolveMediaUrl(pay.proof_url),
    title: `Bukti Transfer ${pay.payment_number}`,
    subtitle: `${pay.customer_name} • ${formatRupiah(pay.amount)} (${formatDateID(pay.payment_date)})`,
  }
}

function ledgerBadge(st: CustomerLedgerSummary['status']) {
  if (st === 'Lunas') return 'badge-success'
  if (st === 'Saldo Lebih') return 'badge-info'
  if (st === 'Sebagian') return 'badge-warning'
  return 'badge-danger'
}

function ledgerStatusLabel(st: CustomerLedgerSummary['status']) {
  const p = dict.value.payments
  if (st === 'Lunas') return p.statusPaid
  if (st === 'Saldo Lebih') return p.statusCredit
  if (st === 'Sebagian') return p.statusPartial
  return p.statusUnpaid
}

onMounted(() => loadAll(false))
</script>

<template>
  <div class="desktop-table-page">
    <div class="summary-strip" style="grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 14px">
      <div>
        <div class="summary-cell-label">{{ dict.payments.totalBilled }}</div>
        <div class="summary-cell-val num">{{ formatRupiah(grandStats.billed) }}</div>
      </div>
      <div>
        <div class="summary-cell-label">{{ dict.payments.totalPaid }}</div>
        <div class="summary-cell-val num" style="color: #047857">{{ formatRupiah(grandStats.paid) }}</div>
      </div>
      <div>
        <div class="summary-cell-label">{{ dict.payments.totalReceivable }}</div>
        <div class="summary-cell-val num" :style="grandStats.receivable > 0 ? 'color: #dc2626' : 'color: #047857'">
          {{ formatRupiah(grandStats.receivable) }}
        </div>
      </div>
      <div>
        <div class="summary-cell-label">{{ dict.payments.creditBalance }}</div>
        <div class="summary-cell-val num" style="color: #1d4ed8">{{ formatRupiah(grandStats.credit) }}</div>
      </div>
    </div>

    <div class="precision-toolbar">
      <div class="precision-toolbar-left">
        <div class="precision-tabs-inline">
          <button type="button" class="tab-btn" :class="{ active: activeTab === 'ledgers' }" @click="activeTab = 'ledgers'">
            <Building2 :size="15" />
            {{ dict.payments.tabLedgers }} ({{ ledgers.length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: activeTab === 'history' }" @click="activeTab = 'history'">
            <History :size="15" />
            {{ dict.payments.tabHistory }} ({{ payments.length }})
          </button>
        </div>
        <div class="input-icon-wrap precision-search-box">
          <Search :size="16" class="input-icon-left" />
          <input v-model="search" type="text" class="input input-with-icon" :placeholder="dict.payments.searchPlaceholder" />
        </div>
      </div>

      <div class="precision-toolbar-right">
        <button type="button" class="btn btn-primary" @click="openPayModal()">
          <Plus :size="16" />
          {{ dict.payments.createBtn }}
        </button>
      </div>
    </div>

    <div v-if="activeTab === 'ledgers'" class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredLedgers.length > 0" class="table">
          <thead>
            <tr>
              <th class="col-entity">{{ dict.common.customer }}</th>
              <th>{{ isEn ? 'Documents' : 'Jumlah Dokumen' }}</th>
              <th>{{ dict.payments.totalBilled }}</th>
              <th>{{ dict.payments.totalPaid }}</th>
              <th>{{ dict.payments.totalReceivable }}</th>
              <th>{{ dict.payments.creditBalance }}</th>
              <th>{{ dict.common.status }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="l in filteredLedgers" :key="l.customer_id || l.customer_name">
              <td class="col-entity">
                <div class="font-bold">{{ l.customer_name }}</div>
                <div class="text-xs text-muted">{{ l.unpaid_count }} dokumen belum lunas</div>
              </td>
              <td class="num">{{ l.document_count }} dok</td>
              <td class="num font-bold">{{ formatRupiah(l.total_billed) }}</td>
              <td class="num font-bold" style="color: #047857">{{ formatRupiah(l.total_paid) }}</td>
              <td class="num font-bold" :style="l.remaining_receivable > 0 ? 'color: #dc2626' : 'color: #6b7280'">
                {{ formatRupiah(l.remaining_receivable) }}
              </td>
              <td class="num" style="color: #1d4ed8">
                {{ l.credit_balance > 0 ? formatRupiah(l.credit_balance) : '-' }}
              </td>
              <td>
                <span class="badge" :class="ledgerBadge(l.status)">{{ ledgerStatusLabel(l.status) }}</span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    :title="dict.common.detail"
                    @click="detailLedger = l"
                  >
                    <Eye :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    @click="openPayModal(l.customer_id || `name::${l.customer_name}`)"
                  >
                    <CreditCard :size="13" />
                    {{ dict.invoice.payBtn }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">{{ dict.common.loading }}</div>
        <div v-else class="empty-state">{{ dict.common.noData }}</div>
      </div>
    </div>

    <div v-else class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredPayments.length > 0" class="table">
          <thead>
            <tr>
              <th>{{ isEn ? 'Payment No.' : 'No. Bayar' }}</th>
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
              <th class="col-entity">{{ dict.common.customer }} &amp; {{ isEn ? 'Allocation' : 'Alokasi' }}</th>
              <th>{{ dict.payments.method }}</th>
              <th>{{ isEn ? 'Amount' : 'Nominal' }}</th>
              <th>{{ dict.payments.creditBalance }}</th>
              <th>{{ isEn ? 'Proof' : 'Bukti' }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="p in filteredPayments"
              :key="p.id"
              :style="p.status === 'cancelled' ? 'opacity: 0.58' : ''"
            >
              <td>
                <code class="code-chip">{{ p.payment_number }}</code>
                <div v-if="p.status === 'cancelled'" class="badge badge-danger" style="font-size: 10px; margin-top: 3px">
                  Dibatalkan
                </div>
              </td>
              <td class="text-xs num font-semibold">{{ formatDateID(p.payment_date) }}</td>
              <td class="col-entity">
                <div class="font-bold">{{ p.customer_name }}</div>
                <div v-if="p.allocations.length > 0" class="text-xs text-muted">
                  Alokasi:
                  <span v-for="(a, i) in p.allocations" :key="a.id">
                    {{ a.document_number }} ({{ formatRupiah(a.allocated_amount) }})<template v-if="i < p.allocations.length - 1">, </template>
                  </span>
                </div>
                <div v-if="p.notes" class="text-xs text-muted">{{ p.notes }}</div>
              </td>
              <td><span class="badge badge-neutral">{{ p.payment_method }}</span></td>
              <td class="num font-bold" style="color: #047857">{{ formatRupiah(p.amount) }}</td>
              <td class="num" style="color: #1d4ed8">
                {{ p.credit_balance > 0 ? formatRupiah(p.credit_balance) : '-' }}
              </td>
              <td>
                <button
                  v-if="p.proof_url"
                  type="button"
                  class="btn btn-outline-brand btn-sm"
                  @click="openProof(p)"
                >
                  <ExternalLink :size="13" />
                  Lihat
                </button>
                <span v-else class="text-xs text-muted">-</span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    v-if="p.status !== 'cancelled'"
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Batalkan pembayaran & reversal alokasi"
                    @click="cancelTarget = p"
                  >
                    <Ban :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus pembayaran"
                    @click="deleteTarget = p"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat pembayaran...</div>
        <div v-else class="empty-state">Belum ada pembayaran customer tercatat.</div>
      </div>
    </div>

    <ModalDialog
      :open="payModalOpen"
      :title="dict.payments.payModalTitle"
      :subtitle="dict.payments.payModalSub"
      size="lg"
      accent="emerald"
      @close="payModalOpen = false"
    >
      <template #icon><CreditCard :size="19" /></template>

      <form id="customer-payment-form" @submit.prevent="submitPayment">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group full">
            <label class="form-label">{{ dict.payments.selectCustomer }} <span class="req">*</span></label>
            <SearchableSelect
              v-model="payForm.customer_key"
              :options="customerChoices"
              :placeholder="isEn ? '-- Select customer --' : '-- Pilih pelanggan --'"
              :search-placeholder="isEn ? 'Search customer / hospital...' : 'Cari nama pelanggan / rumah sakit...'"
              required
            />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.payments.payDate }} <span class="req">*</span></label>
            <DateInput v-model="payForm.payment_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.payments.method }} <span class="req">*</span></label>
            <SearchableSelect v-model="payForm.payment_method" :options="methodOptions" required />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.payments.nominal }} <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <span class="input-addon left">Rp.</span>
              <FormattedNumberInput
                v-model="payForm.amount"
                :min="1"
                allow-empty
                :placeholder="isEn ? 'Enter payment amount...' : 'Ketik nominal transfer...'"
                class="input num font-bold"
                required
              />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.payments.proof }}</label>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <label class="btn btn-outline-brand btn-sm" style="cursor: pointer">
                <Upload :size="14" />
                {{ uploadingProof ? dict.common.saving : dict.payments.uploadProof }}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                  style="display: none"
                  @change="handleProofUpload"
                />
              </label>
              <span v-if="payForm.proof_name" class="text-xs font-semibold text-brand">{{ payForm.proof_name }}</span>
            </div>
          </div>
          <div class="form-group full">
            <label class="form-label">{{ dict.common.notes }}</label>
            <input v-model="payForm.notes" type="text" class="input" />
          </div>
        </div>

        <div v-if="selectedLedger" class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 14px">
          <div>
            <div class="summary-cell-label">Total Tagihan Customer</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(selectedLedger.total_billed) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Sisa Piutang Saat Ini</div>
            <div class="summary-cell-val num" style="font-size: 14px; color: #dc2626">
              {{ formatRupiah(selectedLedger.remaining_receivable) }}
            </div>
          </div>
          <div>
            <div class="summary-cell-label">Estimasi Saldo Lebih</div>
            <div class="summary-cell-val num" style="font-size: 14px; color: #1d4ed8">
              {{ formatRupiah(projectedCreditBalance) }}
            </div>
          </div>
        </div>

        <div v-if="selectedUnpaidDocs.length > 0" style="margin-bottom: 12px">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; flex-wrap: wrap; gap: 8px">
            <span class="font-bold text-sm">Alokasi ke Dokumen Tagihan ({{ selectedUnpaidDocs.length }} belum lunas)</span>
            <div class="precision-tabs-inline">
              <button
                type="button"
                class="tab-btn"
                :class="{ active: allocationMode === 'auto' }"
                @click="allocationMode = 'auto'"
              >
                {{ dict.payments.allocAuto }}
              </button>
              <button
                type="button"
                class="tab-btn"
                :class="{ active: allocationMode === 'manual' }"
                @click="allocationMode = 'manual'"
              >
                {{ dict.payments.allocManual }}
              </button>
            </div>
          </div>

          <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px">
            <table class="table">
              <thead>
                <tr>
                  <th>Dokumen</th>
                  <th>Tanggal</th>
                  <th>Total</th>
                  <th>Sisa Tagihan</th>
                  <th v-if="allocationMode === 'manual'" style="width: 170px">Alokasi (Rp.)</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="doc in selectedUnpaidDocs" :key="doc.id">
                  <td>
                    <code>{{ doc.document_number }}</code>
                    <div class="text-xs text-muted">{{ doc.doc_type === 'sales_invoice' ? 'Faktur' : 'Delivery Note' }}</div>
                  </td>
                  <td class="text-xs num">{{ formatDateID(doc.date) }}</td>
                  <td class="num">{{ formatRupiah(doc.grand_total) }}</td>
                  <td class="num font-bold" style="color: #dc2626">{{ formatRupiah(doc.remaining_amount) }}</td>
                  <td v-if="allocationMode === 'manual'">
                    <FormattedNumberInput
                      v-model="payForm.manualAllocations[doc.id]"
                      :min="0"
                      :max="doc.remaining_amount"
                      :placeholder="isEn ? 'Enter amount' : 'Isi nominal'"
                      class="input input-sm num"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="payModalOpen = false">{{ dict.common.cancel }}</button>
        <button type="submit" form="customer-payment-form" class="btn btn-primary" :disabled="paySaving || uploadingProof">
          {{ paySaving ? dict.common.saving : dict.payments.submitBtn }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="Boolean(detailLedger)"
      :title="detailLedger ? `Rekap Tagihan — ${detailLedger.customer_name}` : 'Rekap Tagihan'"
      subtitle="Seluruh Faktur Penjualan dan Delivery Note tertagih beserta status pembayaran"
      size="lg"
      accent="emerald"
      @close="detailLedger = null"
    >
      <template #icon><FileText :size="19" /></template>
      <div v-if="detailLedger" style="display: flex; flex-direction: column; gap: 14px">
        <div class="summary-strip" style="grid-template-columns: repeat(4, minmax(0, 1fr))">
          <div>
            <div class="summary-cell-label">Total Tagihan</div>
            <div class="summary-cell-val num" style="font-size: 14px">{{ formatRupiah(detailLedger.total_billed) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Total Dibayar</div>
            <div class="summary-cell-val num" style="font-size: 14px; color: #047857">{{ formatRupiah(detailLedger.total_paid) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Sisa Piutang</div>
            <div class="summary-cell-val num" style="font-size: 14px; color: #dc2626">{{ formatRupiah(detailLedger.remaining_receivable) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Saldo Lebih</div>
            <div class="summary-cell-val num" style="font-size: 14px; color: #1d4ed8">{{ formatRupiah(detailLedger.credit_balance) }}</div>
          </div>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 11px">
          <table class="table">
            <thead>
              <tr>
                <th>No. Dokumen</th>
                <th>Ref DN / PO</th>
                <th>Tanggal</th>
                <th>Pasien</th>
                <th>Tagihan</th>
                <th>Dibayar</th>
                <th>Sisa</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="doc in detailLedger.documents" :key="doc.id">
                <td><code>{{ doc.document_number }}</code></td>
                <td class="text-xs">{{ doc.dn_number }} {{ doc.po_number ? `/ ${doc.po_number}` : '' }}</td>
                <td class="text-xs num">{{ formatDateID(doc.date) }}</td>
                <td class="text-xs">{{ doc.patient_name || '-' }}</td>
                <td class="num font-bold">{{ formatRupiah(doc.grand_total) }}</td>
                <td class="num" style="color: #047857">{{ formatRupiah(doc.paid_amount) }}</td>
                <td class="num font-bold" :style="doc.remaining_amount > 0 ? 'color: #dc2626' : 'color: #6b7280'">
                  {{ formatRupiah(doc.remaining_amount) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailLedger = null">Tutup</button>
        <button
          v-if="detailLedger"
          type="button"
          class="btn btn-primary"
          @click="openPayModal(detailLedger.customer_id || `name::${detailLedger.customer_name}`); detailLedger = null"
        >
          <CreditCard :size="15" />
          Catat Pembayaran
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(cancelTarget)"
      title="Batalkan Pembayaran Customer"
      :message="
        cancelTarget
          ? `Batalkan pembayaran '${cancelTarget.payment_number}' dari ${cancelTarget.customer_name} sebesar ${formatRupiah(cancelTarget.amount)}? Alokasi ke Faktur/DN akan dikembalikan.`
          : ''
      "
      confirm-text="Ya, Batalkan Pembayaran"
      variant="danger"
      :loading="cancelling"
      @confirm="runCancelPayment"
      @close="cancelTarget = null"
    />

    <ConfirmModal
      :open="Boolean(deleteTarget)"
      title="Hapus Pembayaran Pelanggan"
      :message="
        deleteTarget
          ? `Anda yakin ingin menghapus permanen pembayaran '${deleteTarget.payment_number}' dari ${deleteTarget.customer_name} sebesar ${formatRupiah(deleteTarget.amount)}? Alokasi ke Faktur/Surat Jalan akan dikembalikan.`
          : ''
      "
      confirm-text="Ya, Hapus Pembayaran"
      variant="danger"
      :loading="deleting"
      @confirm="runDeletePayment"
      @close="deleteTarget = null"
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
