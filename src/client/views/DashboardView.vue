<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Package,
  Plus,
  ShoppingBag,
} from 'lucide-vue-next'
import type { DashboardSummary } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatRupiah } from '@/lib/format'
import { useToast } from '@/composables/useToast'

const router = useRouter()
const toast = useToast()

const loading = ref(true)
const summary = ref<DashboardSummary | null>(null)

async function loadDashboard() {
  loading.value = true
  try {
    summary.value = await api.dashboard.get()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat dashboard.')
  } finally {
    loading.value = false
  }
}

function statusBadge(status: string) {
  if (status === 'Lunas') return 'badge-success'
  if (status === 'Sebagian') return 'badge-warning'
  return 'badge-danger'
}

onMounted(loadDashboard)
</script>

<template>
  <div>
    <div v-if="summary && summary.storage_mode === 'local-demo'" class="alert alert-info">
      <div>
        <strong>Mode Demo Lokal aktif.</strong> Data contoh (termasuk <code>PO-00001</code> milik Rina dengan dua
        invoice) siap diuji langsung. Untuk persistensi PostgreSQL Supabase, isi <code>SUPABASE_URL</code> dan
        <code>SUPABASE_SERVICE_ROLE_KEY</code> pada file <code>.dev.vars</code> dan jalankan migrasi di
        <code>supabase/migrations/0001_init_stokruang.sql</code>.
      </div>
    </div>

    <div class="toolbar">
      <div>
        <div class="text-muted text-sm">Ringkasan stok gudang, peringatan stok menipis, dan status pesanan pelanggan</div>
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-secondary" @click="router.push('/barang-masuk')">
          <ArrowDownToLine :size="16" />
          Catat Barang Masuk
        </button>
        <button type="button" class="btn btn-primary" @click="router.push('/pesanan')">
          <Plus :size="16" />
          Buat Pesanan / PO
        </button>
      </div>
    </div>

    <div v-if="loading" class="card card-body text-muted">Memuat ringkasan dashboard...</div>

    <template v-else-if="summary">
      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">Jumlah Jenis Barang</div>
            <div class="kpi-value">{{ summary.total_item_types }}</div>
            <div class="kpi-meta">Kombinasi kode &amp; ukuran unik</div>
          </div>
          <div class="kpi-icon brand"><Package :size="20" /></div>
        </div>

        <div class="kpi-card">
          <div>
            <div class="kpi-label">Total Stok Gudang</div>
            <div class="kpi-value">{{ summary.total_stock.toLocaleString('id-ID') }}</div>
            <div class="kpi-meta">Akumulasi seluruh barang aktif</div>
          </div>
          <div class="kpi-icon info"><Boxes :size="20" /></div>
        </div>

        <div class="kpi-card">
          <div>
            <div class="kpi-label">Stok Menipis</div>
            <div class="kpi-value" :class="{ 'text-danger': summary.low_stock_count > 0 }">
              {{ summary.low_stock_count }}
            </div>
            <div class="kpi-meta">Stok &le; {{ summary.low_stock_threshold }} unit</div>
          </div>
          <div class="kpi-icon" :class="summary.low_stock_count > 0 ? 'danger' : 'success'">
            <AlertTriangle :size="20" />
          </div>
        </div>

        <div class="kpi-card">
          <div>
            <div class="kpi-label">Jumlah PO</div>
            <div class="kpi-value">{{ summary.total_po_count }}</div>
            <div class="kpi-meta">
              {{ summary.po_paid_count }} Lunas • {{ summary.po_partial_count }} Sebagian •
              {{ summary.po_unpaid_count }} Belum bayar
            </div>
          </div>
          <div class="kpi-icon warning"><ShoppingBag :size="20" /></div>
        </div>
      </div>

      <div class="summary-strip" style="margin-bottom: 20px; background: var(--bg-surface)">
        <div>
          <div class="summary-cell-label">Total Nilai Pesanan (PO)</div>
          <div class="summary-cell-val">{{ formatRupiah(summary.total_po_amount) }}</div>
        </div>
        <div>
          <div class="summary-cell-label">Total Pembayaran Diterima</div>
          <div class="summary-cell-val text-success">{{ formatRupiah(summary.total_po_paid) }}</div>
        </div>
        <div>
          <div class="summary-cell-label">Sisa Piutang PO</div>
          <div class="summary-cell-val" :class="summary.total_po_remaining > 0 ? 'text-danger' : 'text-success'">
            {{ formatRupiah(summary.total_po_remaining) }}
          </div>
        </div>
        <div>
          <div class="summary-cell-label">Aksi Cepat</div>
          <div style="margin-top: 4px; display: flex; gap: 8px">
            <RouterLink to="/stock-opname" class="btn btn-secondary btn-sm">Stock Opname</RouterLink>
            <RouterLink to="/barang" class="btn btn-secondary btn-sm">Kelola Barang</RouterLink>
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom: 20px">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Peringatan Stok Menipis</h2>
              <p class="card-subtitle">Barang dengan stok &le; {{ summary.low_stock_threshold }}</p>
            </div>
            <RouterLink to="/barang" class="btn btn-ghost btn-sm">Lihat Semua</RouterLink>
          </div>
          <div class="table-wrap">
            <table v-if="summary.low_stock_items.length > 0" class="table">
              <thead>
                <tr>
                  <th>Barang &amp; Ukuran</th>
                  <th>Kode</th>
                  <th class="text-right">Stok</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in summary.low_stock_items" :key="item.id">
                  <td class="font-semibold">{{ item.nama }} ({{ item.ukuran }})</td>
                  <td class="text-muted">{{ item.kode }}</td>
                  <td class="text-right">
                    <span class="badge badge-danger num">{{ item.stok }} {{ item.satuan }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">Semua stok berada di atas ambang batas aman.</div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Pesanan / PO Terbaru</h2>
              <p class="card-subtitle">Status gabungan seluruh invoice per PO</p>
            </div>
            <RouterLink to="/pesanan" class="btn btn-ghost btn-sm">Buka PO</RouterLink>
          </div>
          <div class="table-wrap">
            <table v-if="summary.recent_pos.length > 0" class="table">
              <thead>
                <tr>
                  <th>PO / Pemesan</th>
                  <th class="text-right">Total</th>
                  <th class="text-right">Sisa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="po in summary.recent_pos" :key="po.id">
                  <td>
                    <div class="font-semibold">{{ po.po_number }} — {{ po.customer_name }}</div>
                    <div class="text-xs text-muted">
                      {{ formatDateID(po.order_date) }} • {{ po.invoice_count }} invoice
                    </div>
                  </td>
                  <td class="text-right num">{{ formatRupiah(po.total_amount) }}</td>
                  <td class="text-right num font-semibold">{{ formatRupiah(po.remaining_amount) }}</td>
                  <td>
                    <span class="badge" :class="statusBadge(po.status)">{{ po.status }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">Belum ada pesanan / PO tercatat.</div>
          </div>
        </section>
      </div>

      <div class="grid-2">
        <section class="card">
          <div class="card-header">
            <h2 class="card-title" style="display: flex; align-items: center; gap: 7px">
              <ArrowDownToLine :size="16" class="text-brand" />
              Barang Masuk Terakhir
            </h2>
            <RouterLink to="/barang-masuk" class="btn btn-ghost btn-sm">Selengkapnya</RouterLink>
          </div>
          <div class="table-wrap">
            <table v-if="summary.recent_stock_in.length > 0" class="table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Barang</th>
                  <th class="text-right">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in summary.recent_stock_in" :key="r.id">
                  <td class="text-sm">{{ formatDateID(r.tanggal) }}</td>
                  <td>{{ r.nama_barang }} ({{ r.ukuran }})</td>
                  <td class="text-right num font-semibold text-success">+{{ r.jumlah }} {{ r.satuan }}</td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">Belum ada catatan barang masuk.</div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title" style="display: flex; align-items: center; gap: 7px">
              <ArrowUpFromLine :size="16" class="text-danger" />
              Barang Keluar Terakhir
            </h2>
            <RouterLink to="/barang-keluar" class="btn btn-ghost btn-sm">Selengkapnya</RouterLink>
          </div>
          <div class="table-wrap">
            <table v-if="summary.recent_stock_out.length > 0" class="table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Barang</th>
                  <th>Sumber</th>
                  <th class="text-right">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in summary.recent_stock_out" :key="r.id">
                  <td class="text-sm">{{ formatDateID(r.tanggal) }}</td>
                  <td>{{ r.nama_barang }} ({{ r.ukuran }})</td>
                  <td>
                    <span class="badge" :class="r.source === 'po' ? 'badge-info' : 'badge-neutral'">
                      {{ r.source === 'po' ? r.po_number || 'PO' : 'Manual' }}
                    </span>
                  </td>
                  <td class="text-right num font-semibold text-danger">-{{ r.jumlah }} {{ r.satuan }}</td>
                </tr>
              </tbody>
            </table>
            <div v-else class="empty-state">Belum ada catatan barang keluar.</div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
