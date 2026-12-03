<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  Boxes,
  ClipboardList,
  Package,
  PackageMinus,
  PackagePlus,
  Plus,
  ScanBarcode,
  Truck,
} from 'lucide-vue-next'
import type { DashboardSummary, StockInRecord, StockOutRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateShortID, formatRupiah, formatTimeID } from '@/lib/format'
import { useAuth } from '@/composables/useAuth'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import StockFlowChart from '@/components/StockFlowChart.vue'

const router = useRouter()
const { isMaster } = useAuth()
const toast = useToast()

const loading = ref(true)
const summary = ref<DashboardSummary | null>(null)
const allStockIn = ref<StockInRecord[]>([])
const allStockOut = ref<StockOutRecord[]>([])

interface UnifiedMovement {
  id: string
  type: 'in' | 'out'
  tanggal: string
  created_at: string
  barang: string
  kode: string
  sumber: string
  pic: string
  jumlah: number
  satuan: string
}

const unifiedMovements = computed<UnifiedMovement[]>(() => {
  if (!summary.value) return []
  const ins: UnifiedMovement[] = summary.value.recent_stock_in.map((r) => ({
    id: `in-${r.id}`,
    type: 'in',
    tanggal: r.tanggal,
    created_at: r.created_at,
    barang: `${r.nama_barang} (${r.ukuran})`,
    kode: r.kode_barang,
    sumber: r.source === 'recipe' ? r.recipe_code || 'Resep Atasan' : r.batch_code || 'Manual',
    pic: r.created_by_name || '-',
    jumlah: r.jumlah,
    satuan: r.satuan,
  }))
  const outs: UnifiedMovement[] = summary.value.recent_stock_out.map((r) => ({
    id: `out-${r.id}`,
    type: 'out',
    tanggal: r.tanggal,
    created_at: r.created_at,
    barang: `${r.nama_barang} (${r.ukuran})`,
    kode: r.kode_barang,
    sumber:
      r.source === 'po'
        ? r.po_number || 'PO'
        : r.source === 'recipe'
          ? r.recipe_code || 'Resep Atasan'
          : r.batch_code || 'Manual',
    pic: r.created_by_name || '-',
    jumlah: r.jumlah,
    satuan: r.satuan,
  }))
  return [...ins, ...outs]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 8)
})

async function loadDashboard(silent = false) {
  if (!silent && !summary.value) loading.value = true
  try {
    const [dash, inRes, outRes] = await Promise.all([
      api.dashboard.get(),
      api.stockIn.list().catch(() => ({ records: [] as StockInRecord[] })),
      api.stockOut.list().catch(() => ({ records: [] as StockOutRecord[] })),
    ])
    summary.value = dash
    allStockIn.value = inRes.records
    allStockOut.value = outRes.records
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat dashboard.')
  } finally {
    loading.value = false
  }
}

useSyncOnActivate(() => loadDashboard(true))

const paymentProgressPct = computed(() => {
  if (!summary.value || summary.value.total_po_amount <= 0) return 0
  return Math.min(100, Math.round((summary.value.total_po_paid / summary.value.total_po_amount) * 100))
})

function statusBadge(status: string) {
  if (status === 'Lunas') return 'badge-success'
  if (status === 'Sebagian') return 'badge-warning'
  return 'badge-warning'
}

onMounted(loadDashboard)
</script>

<template>
  <div class="dashboard-page">
    <div class="dash-top-banner">
      <div class="dash-top-copy">
        <div class="dash-top-eyebrow">Ringkasan Operasional Gudang</div>
        <div class="dash-top-sub">
          Pantau stok aktif, resep atasan, pesanan pelanggan, dan arus keluar-masuk barang secara real-time.
        </div>
      </div>
      <div class="dash-top-actions">
        <template v-if="isMaster">
          <button type="button" class="btn btn-secondary" @click="router.push('/laporan')">
            <FileSpreadsheet :size="16" />
            <span>Unduh Laporan</span>
          </button>
          <button type="button" class="btn btn-primary" @click="router.push('/resep-atasan')">
            <Plus :size="16" />
            <span>Kelola Resep</span>
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-secondary" @click="router.push('/barang-masuk')">
            <Plus :size="16" />
            <span>Barang Masuk</span>
          </button>
          <button type="button" class="btn btn-primary" @click="router.push('/pesanan')">
            <Truck :size="16" />
            <span>Buat PO</span>
          </button>
        </template>
      </div>
    </div>

    <div
      v-if="
        summary &&
        (summary.pending_recipe_in_count > 0 ||
          summary.pending_recipe_out_count > 0 ||
          (summary.edited_recipes_count || 0) > 0)
      "
      class="recipe-alert-strip"
    >
      <div style="display: flex; align-items: center; gap: 10px">
        <div class="kpi-icon warning" style="width: 36px; height: 36px">
          <ClipboardList :size="18" />
        </div>
        <div>
          <div class="font-bold" style="color: #78350f; font-size: 13.5px">Informasi Resep Atasan</div>
          <div class="text-xs" style="color: #92400e">
            <strong v-if="summary.pending_recipe_in_count > 0">
              {{ summary.pending_recipe_in_count }} Resep Masuk Menunggu
            </strong>
            <span v-if="summary.pending_recipe_in_count > 0 && summary.pending_recipe_out_count > 0"> &bull; </span>
            <strong v-if="summary.pending_recipe_out_count > 0">
              {{ summary.pending_recipe_out_count }} Resep Keluar Menunggu
            </strong>
            <span
              v-if="
                (summary.pending_recipe_in_count > 0 || summary.pending_recipe_out_count > 0) &&
                (summary.edited_recipes_count || 0) > 0
              "
            >
              &bull;
            </span>
            <strong v-if="(summary.edited_recipes_count || 0) > 0" style="color: #b45309">
              {{ summary.edited_recipes_count }} Resep Mengalami Perubahan (Tracking)
            </strong>
          </div>
        </div>
      </div>
      <div class="toolbar-group">
        <button
          v-if="(summary.edited_recipes_count || 0) > 0 || isMaster"
          type="button"
          class="btn btn-amber btn-sm"
          @click="router.push('/resep-atasan')"
        >
          <ClipboardList :size="14" />
          {{ (summary.edited_recipes_count || 0) > 0 ? 'Cek Perubahan Resep' : 'Buka Resep Atasan' }}
        </button>
        <button
          v-if="!isMaster && summary.pending_recipe_in_count > 0"
          type="button"
          class="btn btn-secondary btn-sm"
          @click="router.push('/barang-masuk')"
        >
          <PackagePlus :size="14" />
          Proses Masuk
        </button>
        <button
          v-if="!isMaster && summary.pending_recipe_out_count > 0"
          type="button"
          class="btn btn-secondary btn-sm"
          @click="router.push('/barang-keluar')"
        >
          <PackageMinus :size="14" />
          Proses Keluar
        </button>
      </div>
    </div>

    <div v-if="loading" class="card card-body text-muted">Memuat ringkasan dashboard...</div>

    <template v-else-if="summary">

      <div class="dash-kpi-strip">
        <div class="dash-kpi-cell accent-emerald">
          <div class="kpi-body">
            <div class="kpi-label">Jenis barang</div>
            <div class="kpi-value">{{ summary.total_item_types }}</div>
            <div class="kpi-meta">Kombinasi kode &amp; ukuran</div>
          </div>
          <div class="kpi-icon brand"><Package :size="20" /></div>
        </div>

        <div class="dash-kpi-cell accent-sky">
          <div class="kpi-body">
            <div class="kpi-label">Stok gudang</div>
            <div class="kpi-value">
              {{ summary.total_stock.toLocaleString('id-ID') }}<span class="kpi-unit">unit</span>
            </div>
            <div class="kpi-meta">Total stok aktif saat ini</div>
          </div>
          <div class="kpi-icon info"><Boxes :size="20" /></div>
        </div>

        <div class="dash-kpi-cell" :class="summary.low_stock_count > 0 ? 'accent-rose' : 'accent-emerald'">
          <div class="kpi-body">
            <div class="kpi-label">Stok menipis</div>
            <div class="kpi-value" :class="{ 'text-danger': summary.low_stock_count > 0 }">
              {{ summary.low_stock_count }}
            </div>
            <div class="kpi-meta">Stok &le; {{ summary.low_stock_threshold }} unit</div>
          </div>
          <div class="kpi-icon" :class="summary.low_stock_count > 0 ? 'danger' : 'success'">
            <AlertTriangle :size="20" />
          </div>
        </div>

        <div class="dash-kpi-cell accent-amber">
          <div class="kpi-body">
            <div class="kpi-label">Pesanan / PO</div>
            <div class="kpi-value">{{ summary.total_po_count }}</div>
            <div class="kpi-meta">{{ summary.po_paid_count }} lunas &bull; {{ summary.po_unpaid_count + summary.po_partial_count }} berjalan</div>
          </div>
          <div class="kpi-icon warning"><Truck :size="20" /></div>
        </div>
      </div>

      <StockFlowChart :stock-in="allStockIn" :stock-out="allStockOut" style="margin-bottom: 18px" />

      <div class="dash-main-grid">
        <div class="dash-col-stack">

          <section class="low-stock-panel">
            <div class="low-stock-panel-head">
              <h2 class="low-stock-title">
                <AlertTriangle :size="18" />
                Peringatan stok menipis
              </h2>
              <RouterLink to="/barang" class="btn btn-ghost btn-sm" style="color: #8c2d19">Lihat semua</RouterLink>
            </div>

            <div v-if="summary.low_stock_items.length > 0">
              <div v-for="item in summary.low_stock_items" :key="item.id" class="low-stock-row">
                <div>
                  <div class="font-bold">{{ item.nama }} ({{ item.ukuran }})</div>
                  <div class="text-xs text-muted">{{ item.kode }}</div>
                </div>
                <span class="badge badge-danger num">{{ item.stok }} {{ item.satuan }}</span>
              </div>
            </div>
            <div v-else class="low-stock-row" style="justify-content: center; color: var(--success); font-weight: 600">
              Semua stok barang berada di atas ambang batas aman.
            </div>
          </section>

          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Pesanan terbaru</h2>
                <p class="card-subtitle">Status pembayaran gabungan setiap PO</p>
              </div>
              <RouterLink v-if="!isMaster" to="/pesanan" class="btn btn-ghost btn-sm">Buka PO</RouterLink>
            </div>
            <div class="table-wrap">
              <table v-if="summary.recent_pos.length > 0" class="table">
                <thead>
                  <tr>
                    <th class="text-center">No. PO</th>
                    <th class="text-center">Pelanggan</th>
                    <th class="text-center">Total</th>
                    <th class="text-center">Status Pembayaran</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="po in summary.recent_pos" :key="po.id">
                    <td class="text-center font-semibold"><code>{{ po.po_number }}</code></td>
                    <td class="text-center">
                      <div class="font-semibold">{{ po.customer_name }}</div>
                      <div class="text-xs text-muted">{{ formatDateShortID(po.order_date) }}</div>
                    </td>
                    <td class="text-center num font-bold">{{ formatRupiah(po.total_amount) }}</td>
                    <td class="text-center">
                      <span
                        class="badge"
                        :class="
                          po.status === 'Lunas'
                            ? 'badge-success'
                            : po.status === 'Sebagian'
                              ? 'badge-info'
                              : statusBadge(po.status)
                        "
                      >
                        {{ po.status }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-else class="empty-state">Belum ada pesanan / PO tercatat.</div>
            </div>
          </section>
        </div>

        <div class="dash-col-stack">

          <section class="payment-hero-card">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px">
              <h2 class="payment-hero-title" style="margin: 0">Ringkasan pembayaran</h2>
              <span class="payment-pct-pill num">{{ paymentProgressPct }}% Lunas</span>
            </div>
            <div class="payment-hero-bar">
              <div class="payment-hero-bar-fill" :style="{ width: `${paymentProgressPct}%` }" />
            </div>
            <div class="payment-hero-row">
              <span class="payment-hero-label">Total nilai PO</span>
              <span class="payment-hero-val">{{ formatRupiah(summary.total_po_amount) }}</span>
            </div>
            <div class="payment-hero-row">
              <span class="payment-hero-label">Pembayaran diterima</span>
              <span class="payment-hero-val" style="color: #86efac">{{ formatRupiah(summary.total_po_paid) }}</span>
            </div>
            <div class="payment-hero-row">
              <span class="payment-hero-label">Sisa piutang</span>
              <span class="payment-hero-val" style="color: #fde68a">{{ formatRupiah(summary.total_po_remaining) }}</span>
            </div>
          </section>

          <div class="quick-actions-grid">
            <RouterLink to="/stock-opname" class="quick-action-tile">
              <ScanBarcode :size="19" class="text-brand" />
              <span>Stock Opname</span>
            </RouterLink>
            <RouterLink to="/barang" class="quick-action-tile">
              <Package :size="19" class="text-brand" />
              <span>Kelola Barang</span>
            </RouterLink>
          </div>

          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Aktivitas terbaru (PIC)</h2>
                <p class="card-subtitle">Jejak perubahan terakhir oleh akun</p>
              </div>
              <RouterLink to="/riwayat-aktivitas" class="btn btn-ghost btn-sm">Semua</RouterLink>
            </div>
            <div class="card-body" style="padding: 12px 16px">
              <div v-if="summary.recent_activities.length > 0" style="display: flex; flex-direction: column; gap: 10px">
                <div
                  v-for="act in summary.recent_activities.slice(0, 4)"
                  :key="act.id"
                  style="padding-bottom: 10px; border-bottom: 1px solid #f0f1ed; display: flex; justify-content: space-between; gap: 10px"
                >
                  <div style="min-width: 0">
                    <div class="text-sm font-semibold" style="color: var(--text-primary)">{{ act.description }}</div>
                    <div class="text-xs text-muted" style="margin-top: 2px">
                      PIC: <strong>{{ act.actor_name }}</strong> ({{ act.actor_role === 'master' ? 'Master' : 'Admin' }})
                    </div>
                  </div>
                  <span class="text-xs text-muted num" style="white-space: nowrap">{{ formatTimeID(act.created_at) }}</span>
                </div>
              </div>
              <div v-else class="text-sm text-muted text-center" style="padding: 16px 0">
                Belum ada riwayat aktivitas tercatat.
              </div>
            </div>
          </section>
        </div>
      </div>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Riwayat barang</h2>
            <p class="card-subtitle">Gabungan pergerakan barang masuk dan keluar terbaru</p>
          </div>
          <div v-if="!isMaster" class="toolbar-group">
            <RouterLink to="/barang-masuk" class="btn btn-ghost btn-sm">Barang Masuk</RouterLink>
            <RouterLink to="/barang-keluar" class="btn btn-ghost btn-sm">Barang Keluar</RouterLink>
          </div>
          <RouterLink v-else to="/laporan" class="btn btn-ghost btn-sm">Lihat Laporan</RouterLink>
        </div>
        <div class="table-wrap">
          <table v-if="unifiedMovements.length > 0" class="table">
            <thead>
              <tr>
                <th class="text-center">Tanggal</th>
                <th class="text-center">Aktivitas</th>
                <th class="text-center">Barang</th>
                <th class="text-center">Sumber / Kode</th>
                <th class="text-center">PIC</th>
                <th class="text-center">Jumlah</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in unifiedMovements" :key="m.id">
                <td class="text-center text-sm">{{ formatDateShortID(m.tanggal) }}</td>
                <td class="text-center">
                  <span class="badge" :class="m.type === 'in' ? 'badge-success' : 'badge-danger'">
                    {{ m.type === 'in' ? 'Barang masuk' : 'Barang keluar' }}
                  </span>
                </td>
                <td class="text-center">
                  <div class="font-semibold">{{ m.barang }}</div>
                  <div class="text-xs text-muted">{{ m.kode }}</div>
                </td>
                <td class="text-center"><code>{{ m.sumber }}</code></td>
                <td class="text-center">
                  <div class="pic-cell">
                    <span class="pic-name">{{ m.pic }}</span>
                    <span class="pic-time">{{ formatTimeID(m.created_at) }}</span>
                  </div>
                </td>
                <td
                  class="text-center num font-bold"
                  :class="m.type === 'in' ? 'text-success' : 'text-danger'"
                >
                  {{ m.type === 'in' ? '+' : '-' }}{{ m.jumlah }} {{ m.satuan }}
                </td>
              </tr>
            </tbody>
          </table>
          <div v-else class="empty-state">Belum ada pergerakan barang masuk atau keluar.</div>
        </div>
      </section>
    </template>
  </div>
</template>
