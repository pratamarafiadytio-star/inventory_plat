<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  Boxes,
  CreditCard,
  FileCheck2,
  Package,
  PackagePlus,
  Plus,
  RotateCcw,
  Search,
  Truck,
} from 'lucide-vue-next'
import type { CustomerRecord, DashboardSummary, StockFlowPoint } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateShortID, formatRupiah } from '@/lib/format'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import StockFlowChart from '@/components/StockFlowChart.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import DateInput from '@/components/DateInput.vue'
import { useI18n } from '@/composables/useI18n'

const router = useRouter()
const toast = useToast()
const { dict, isEn } = useI18n()

const loading = ref(true)
const summary = ref<DashboardSummary | null>(null)
const customers = ref<CustomerRecord[]>([])
const allStockIn = ref<StockFlowPoint[]>([])
const allStockOut = ref<StockFlowPoint[]>([])

const filters = reactive({
  date_from: '',
  date_to: '',
  customer_id: '',
})

const customerFilterOptions = computed(() => [
  { value: '', label: dict.value.common.allCustomers },
  ...customers.value.map((c) => ({
    value: c.id,
    label: c.name,
    sublabel: c.address || undefined,
  })),
])

const hasActiveFilter = computed(() => Boolean(filters.date_from || filters.date_to || filters.customer_id))

async function loadDashboard(silent = false) {
  if (!silent && !summary.value) loading.value = true
  try {
    const [dash, custRes] = await Promise.all([
      api.dashboard.get({
        date_from: filters.date_from || undefined,
        date_to: filters.date_to || undefined,
        customer_id: filters.customer_id || undefined,
      }),
      api.customers.list().catch(() => ({ customers: [] as CustomerRecord[] })),
    ])
    summary.value = dash
    customers.value = custRes.customers
    allStockIn.value = dash.flow_stock_in || dash.recent_stock_in
    allStockOut.value = dash.flow_stock_out || dash.recent_stock_out
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat dashboard.')
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.date_from = ''
  filters.date_to = ''
  filters.customer_id = ''
}

watch(
  () => [filters.date_from, filters.date_to, filters.customer_id],
  () => {
    void loadDashboard(true)
  },
)

useSyncOnActivate(() => loadDashboard(true), [
  'dashboard',
  'items',
  'pos',
  'delivery-notes',
  'sales-invoices',
  'customer-payments',
  'stock-in',
  'stock-out',
])

onMounted(() => loadDashboard(false))
</script>

<template>
  <div class="dashboard-page">
    <div class="dash-top-banner">
      <div class="dash-top-copy">
        <div class="dash-top-eyebrow">{{ dict.dashboard.eyebrow }}</div>
        <div class="dash-top-sub">{{ dict.dashboard.subtitle }}</div>
      </div>
      <div class="dash-top-actions">
        <button type="button" class="btn btn-secondary" @click="router.push('/pencarian-cepat')">
          <Search :size="15" />
          <span>{{ dict.dashboard.btnQuickSearch }}</span>
        </button>
        <button type="button" class="btn btn-secondary" @click="router.push('/delivery-note')">
          <FileCheck2 :size="15" />
          <span>{{ dict.dashboard.btnDeliveryNote }}</span>
        </button>
        <button type="button" class="btn btn-primary" @click="router.push('/pesanan')">
          <Plus :size="15" />
          <span>{{ dict.dashboard.btnCreatePo }}</span>
        </button>
      </div>
    </div>

    <div class="card" style="padding: 12px 16px; margin-bottom: 14px">
      <div style="display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap">
        <div class="form-group" style="margin: 0; min-width: 155px">
          <label class="form-label text-xs">{{ dict.common.fromDate }}</label>
          <DateInput v-model="filters.date_from" input-class="input input-sm" />
        </div>
        <div class="form-group" style="margin: 0; min-width: 155px">
          <label class="form-label text-xs">{{ dict.common.toDate }}</label>
          <DateInput v-model="filters.date_to" input-class="input input-sm" />
        </div>
        <div class="form-group" style="margin: 0; min-width: 240px; flex: 1; max-width: 340px">
          <label class="form-label text-xs">{{ dict.common.customer }}</label>
          <SearchableSelect
            v-model="filters.customer_id"
            :options="customerFilterOptions"
            size="sm"
            :placeholder="dict.common.allCustomers"
          />
        </div>
        <button v-if="hasActiveFilter" type="button" class="btn btn-secondary btn-sm" @click="resetFilters">
          <RotateCcw :size="13" />
          {{ dict.common.resetFilter }}
        </button>
      </div>
    </div>

    <div v-if="loading" class="card card-body text-muted">{{ dict.common.loading }}</div>

    <template v-else-if="summary">
      <section
        v-if="summary.urgent_items && summary.urgent_items.length > 0"
        class="card"
        style="margin-bottom: 16px; border: 1.5px solid #fca5a5; background: #fffafa"
      >
        <div class="card-header" style="background: #fef2f2; border-bottom: 1px solid #fecaca">
          <div style="display: flex; align-items: center; gap: 10px">
            <div class="kpi-icon danger" style="width: 36px; height: 36px">
              <AlertTriangle :size="18" />
            </div>
            <div>
              <h2 class="card-title" style="color: #991b1b">
                {{ dict.dashboard.urgentTitle }} ({{ summary.urgent_items.length }})
              </h2>
              <p class="card-subtitle" style="color: #b91c1c">{{ dict.dashboard.urgentSub }}</p>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" @click="router.push('/barang-masuk')">
            <PackagePlus :size="14" />
            {{ dict.dashboard.urgentCta }}
          </button>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th class="col-entity">{{ dict.common.itemName }}</th>
                <th>{{ dict.common.jrCareCode }}</th>
                <th>{{ dict.common.itemCode }}</th>
                <th class="col-entity">{{ dict.common.customer }} &amp; PO</th>
                <th>{{ dict.dashboard.qtyOrdered }}</th>
                <th>{{ dict.dashboard.availStock }}</th>
                <th>{{ dict.common.shortage }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="u in summary.urgent_items" :key="u.po_item_id">
                <td class="col-entity">
                  <div class="font-bold">{{ u.nama_barang }} ({{ u.ukuran }})</div>
                </td>
                <td>
                  <code v-if="u.code_jr_care" style="background: #eef6ff; color: #1d4ed8">{{ u.code_jr_care }}</code>
                  <span v-else class="text-xs text-muted">-</span>
                </td>
                <td><code>{{ u.kode_barang }}</code></td>
                <td class="col-entity">
                  <div class="font-bold">{{ u.customer_name }}</div>
                  <div class="text-xs text-muted">{{ u.po_number }}</div>
                </td>
                <td class="num font-bold">{{ u.qty_ordered }} {{ u.satuan }}</td>
                <td class="num">{{ u.available_stock }} {{ u.satuan }}</td>
                <td class="num">
                  <span class="badge badge-danger" style="font-weight: 800">
                    -{{ u.shortage_qty }} {{ u.satuan }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="dash-kpi-strip" style="margin-bottom: 14px">
        <div class="dash-kpi-cell accent-emerald">
          <div class="kpi-body">
            <div class="kpi-label">{{ dict.dashboard.kpiItemTypes }}</div>
            <div class="kpi-value">{{ summary.total_item_types }}</div>
            <div class="kpi-meta">
              {{ dict.dashboard.kpiEmpty }}: <strong style="color: #dc2626">{{ summary.out_of_stock_count }}</strong> &bull;
              {{ dict.dashboard.kpiLow }}: <strong>{{ summary.low_stock_count }}</strong>
            </div>
          </div>
          <div class="kpi-icon brand"><Package :size="20" /></div>
        </div>

        <div class="dash-kpi-cell accent-sky">
          <div class="kpi-body">
            <div class="kpi-label">{{ dict.common.onHand }}</div>
            <div class="kpi-value">
              {{ summary.total_available_stock }}<span class="kpi-unit">{{ isEn ? 'units' : 'unit' }}</span>
            </div>
            <div class="kpi-meta">
              {{ dict.common.reserved }}: <strong style="color: #b45309">{{ summary.total_reserved_stock }}</strong> &bull;
              {{ dict.common.available }}: <strong style="color: #047857">{{ summary.total_available_stock }}</strong>
            </div>
          </div>
          <div class="kpi-icon info"><Boxes :size="20" /></div>
        </div>

        <div class="dash-kpi-cell accent-amber">
          <div class="kpi-body">
            <div class="kpi-label">{{ dict.dashboard.kpiOrders }}</div>
            <div class="kpi-value">{{ summary.total_po_count }}</div>
            <div class="kpi-meta">
              {{ dict.dashboard.kpiReady }}: <strong>{{ summary.po_ready_count }}</strong> &bull;
              {{ dict.dashboard.kpiPartial }}: <strong>{{ summary.po_partial_count }}</strong> &bull;
              {{ dict.dashboard.kpiProcurement }}: <strong style="color: #dc2626">{{ summary.po_waiting_procurement_count }}</strong>
            </div>
          </div>
          <div class="kpi-icon warning"><Truck :size="20" /></div>
        </div>

        <div class="dash-kpi-cell" :class="summary.total_customer_receivable > 0 ? 'accent-rose' : 'accent-emerald'">
          <div class="kpi-body">
            <div class="kpi-label">{{ dict.dashboard.kpiSalesReceivable }}</div>
            <div class="kpi-value" style="font-size: 20px">{{ formatRupiah(summary.total_sales_amount) }}</div>
            <div class="kpi-meta">
              {{ dict.dashboard.kpiPaid }}: <strong style="color: #047857">{{ formatRupiah(summary.total_customer_paid) }}</strong> &bull;
              {{ dict.dashboard.kpiReceivable }}: <strong style="color: #dc2626">{{ formatRupiah(summary.total_customer_receivable) }}</strong>
            </div>
          </div>
          <div class="kpi-icon" :class="summary.total_customer_receivable > 0 ? 'danger' : 'success'">
            <CreditCard :size="20" />
          </div>
        </div>
      </div>

      <div class="summary-strip" style="grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 16px">
        <div>
          <div class="summary-cell-label">{{ dict.dashboard.totalSales }}</div>
          <div class="summary-cell-val num" style="font-size: 15px">{{ formatRupiah(summary.total_sales_amount) }}</div>
        </div>
        <div>
          <div class="summary-cell-label">{{ dict.dashboard.totalBilled }}</div>
          <div class="summary-cell-val num" style="font-size: 15px">{{ formatRupiah(summary.total_billed_amount) }}</div>
        </div>
        <div>
          <div class="summary-cell-label">{{ dict.dashboard.totalPaid }}</div>
          <div class="summary-cell-val num" style="font-size: 15px; color: #047857">
            {{ formatRupiah(summary.total_customer_paid) }}
          </div>
        </div>
        <div>
          <div class="summary-cell-label">{{ dict.dashboard.totalReceivable }}</div>
          <div
            class="summary-cell-val num"
            style="font-size: 15px"
            :style="summary.total_customer_receivable > 0 ? 'color: #dc2626' : 'color: #047857'"
          >
            {{ formatRupiah(summary.total_customer_receivable) }}
          </div>
        </div>
      </div>

      <div class="card" style="margin-bottom: 16px; padding: 16px 18px">
        <StockFlowChart :stock-in="allStockIn" :stock-out="allStockOut" />
      </div>

      <div class="grid-2" style="gap: 16px">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">{{ dict.dashboard.recentPo }}</h2>
              <p class="card-subtitle">{{ dict.dashboard.recentPoSub }}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" @click="router.push('/pesanan')">
              {{ dict.common.viewAll }}
            </button>
          </div>
          <div class="table-wrap">
            <table v-if="summary.recent_pos.length > 0" class="table">
              <thead>
                <tr>
                  <th>{{ dict.po.poNumber }}</th>
                  <th class="col-entity">{{ dict.common.customer }}</th>
                  <th>{{ dict.common.total }}</th>
                  <th>{{ dict.common.status }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="po in summary.recent_pos" :key="po.id">
                  <td><code>{{ po.po_number }}</code></td>
                  <td class="col-entity">
                    <div class="font-bold">{{ po.customer_name }}</div>
                    <div class="text-xs text-muted">{{ formatDateShortID(po.order_date) }}</div>
                  </td>
                  <td class="num font-bold">{{ formatRupiah(po.grand_total ?? po.total_amount) }}</td>
                  <td>
                    <span
                      class="badge"
                      :class="
                        po.po_status === 'shipped'
                          ? 'badge-success'
                          : po.po_status === 'waiting_procurement'
                            ? 'badge-danger'
                            : po.po_status === 'ready'
                              ? 'badge-info'
                              : 'badge-warning'
                      "
                    >
                      {{
                        po.po_status === 'shipped'
                          ? dict.po.statusShipped
                          : po.po_status === 'waiting_procurement'
                            ? dict.po.statusWaiting
                            : po.po_status === 'ready'
                              ? dict.po.statusReady
                              : po.po_status === 'cancelled'
                                ? dict.po.statusCancelled
                                : dict.po.statusPartial
                      }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">{{ dict.dashboard.emptyPo }}</div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">{{ dict.dashboard.recentPay }}</h2>
              <p class="card-subtitle">{{ dict.dashboard.recentPaySub }}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" @click="router.push('/pembayaran')">
              {{ dict.common.viewAll }}
            </button>
          </div>
          <div class="table-wrap">
            <table v-if="summary.recent_customer_payments && summary.recent_customer_payments.length > 0" class="table">
              <thead>
                <tr>
                  <th>{{ isEn ? 'Payment No.' : 'No. Bayar' }}</th>
                  <th class="col-entity">{{ dict.common.customer }}</th>
                  <th>{{ dict.common.date }}</th>
                  <th>{{ isEn ? 'Amount' : 'Nominal' }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="pay in summary.recent_customer_payments" :key="pay.id">
                  <td><code>{{ pay.payment_number }}</code></td>
                  <td class="col-entity">
                    <div class="font-bold">{{ pay.customer_name }}</div>
                    <div class="text-xs text-muted">{{ pay.payment_method }}</div>
                  </td>
                  <td class="text-xs num">{{ formatDateID(pay.payment_date) }}</td>
                  <td class="num font-bold" style="color: #047857">{{ formatRupiah(pay.amount) }}</td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">{{ dict.dashboard.emptyPay }}</div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
