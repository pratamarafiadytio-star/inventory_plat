<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowUpFromLine, FileDown, Search } from 'lucide-vue-next'
import type { AppSettings, Item, StockOutRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, todayISO } from '@/lib/format'
import { downloadStockOutReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'

const toast = useToast()

const items = ref<Item[]>([])
const records = ref<StockOutRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const saving = ref(false)
const search = ref('')
const sourceFilter = ref<'all' | 'manual' | 'po'>('all')

const form = reactive({
  tanggal: todayISO(),
  item_id: '',
  jumlah: 1,
  catatan: '',
})

const selectedItem = computed(() => items.value.find((i) => i.id === form.item_id) || null)

const filteredRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  return records.value.filter((r) => {
    if (sourceFilter.value !== 'all' && r.source !== sourceFilter.value) return false
    if (!q) return true
    return (
      r.nama_barang.toLowerCase().includes(q) ||
      r.kode_barang.toLowerCase().includes(q) ||
      r.ukuran.toLowerCase().includes(q) ||
      (r.po_number || '').toLowerCase().includes(q) ||
      (r.invoice_number || '').toLowerCase().includes(q) ||
      (r.customer_name || '').toLowerCase().includes(q) ||
      r.catatan.toLowerCase().includes(q)
    )
  })
})

async function loadData() {
  loading.value = true
  try {
    const [itemsRes, recRes, setRes] = await Promise.all([
      api.items.list(),
      api.stockOut.list(),
      api.settings.get(),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    if (!form.item_id && items.value.length > 0) {
      form.item_id = items.value[0].id
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat barang keluar.')
  } finally {
    loading.value = false
  }
}

async function handleSubmit() {
  if (!form.item_id) {
    toast.error('Pilih barang terlebih dahulu.')
    return
  }
  saving.value = true
  try {
    await api.stockOut.create({
      tanggal: form.tanggal,
      item_id: form.item_id,
      jumlah: Number(form.jumlah),
      catatan: form.catatan,
    })
    toast.success('Pengeluaran manual berhasil dicatat.')
    form.jumlah = 1
    form.catatan = ''
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat pengeluaran.')
  } finally {
    saving.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div class="split-layout">
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Catat Pengeluaran Manual</h2>
          <p class="card-subtitle">Untuk pengeluaran di luar pesanan / PO</p>
        </div>
      </div>
      <div class="card-body">
        <form @submit.prevent="handleSubmit">
          <div class="form-group">
            <label class="form-label">Tanggal Keluar *</label>
            <input v-model="form.tanggal" type="date" class="input" required />
          </div>

          <div class="form-group">
            <label class="form-label">Barang &amp; Ukuran *</label>
            <select v-model="form.item_id" class="select" required>
              <option value="" disabled>-- Pilih barang --</option>
              <option v-for="it in items" :key="it.id" :value="it.id">
                {{ it.kode }} — {{ it.nama }} ({{ it.ukuran }}) • Stok: {{ it.stok }} {{ it.satuan }}
              </option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Jumlah Keluar ({{ selectedItem?.satuan || 'unit' }}) *</label>
            <input
              v-model.number="form.jumlah"
              type="number"
              min="1"
              :max="selectedItem?.stok ?? undefined"
              step="1"
              class="input"
              required
            />
            <span v-if="selectedItem" class="form-hint">
              Stok tersedia: <strong>{{ selectedItem.stok }} {{ selectedItem.satuan }}</strong>
            </span>
          </div>

          <div class="form-group">
            <label class="form-label">Catatan Pengeluaran</label>
            <textarea
              v-model="form.catatan"
              class="textarea"
              placeholder="Contoh: Sample display / barang rusak / pemakaian internal"
            />
          </div>

          <button type="submit" class="btn btn-primary" style="width: 100%" :disabled="saving || items.length === 0">
            <ArrowUpFromLine :size="16" />
            {{ saving ? 'Menyimpan...' : 'Simpan Pengeluaran Manual' }}
          </button>
        </form>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Barang Keluar</h2>
          <p class="card-subtitle">Mencakup pengeluaran manual dan pengeluaran otomatis dari PO</p>
        </div>
        <div class="toolbar-group">
          <select v-model="sourceFilter" class="select select-sm" style="width: auto">
            <option value="all">Semua Sumber</option>
            <option value="po">Otomatis PO</option>
            <option value="manual">Manual</option>
          </select>
          <div style="position: relative; width: 200px">
            <Search
              :size="15"
              style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--text-muted)"
            />
            <input v-model="search" type="text" class="input input-sm" style="padding-left: 30px" placeholder="Cari..." />
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="filteredRecords.length === 0"
            @click="downloadStockOutReportPdf(filteredRecords, settings)"
          >
            <FileDown :size="15" />
            PDF
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredRecords.length > 0" class="table">
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Barang &amp; Ukuran</th>
              <th>Sumber</th>
              <th class="text-right">Jumlah</th>
              <th>Referensi / Catatan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredRecords" :key="rec.id">
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div class="font-semibold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
              </td>
              <td>
                <span class="badge" :class="rec.source === 'po' ? 'badge-info' : 'badge-neutral'">
                  {{ rec.source === 'po' ? 'Otomatis PO' : 'Manual' }}
                </span>
              </td>
              <td class="text-right num">
                <span class="badge badge-danger">-{{ rec.jumlah }} {{ rec.satuan }}</span>
              </td>
              <td class="text-sm">
                <template v-if="rec.source === 'po'">
                  <div class="font-semibold">{{ rec.po_number }} • {{ rec.invoice_number }}</div>
                  <div class="text-xs text-muted">Pemesan: {{ rec.customer_name }}</div>
                </template>
                <span v-else class="text-muted">{{ rec.catatan || '-' }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat barang keluar...</div>
        <div v-else class="empty-state">Belum ada catatan barang keluar.</div>
      </div>
    </section>
  </div>
</template>
