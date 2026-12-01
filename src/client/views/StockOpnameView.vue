<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ClipboardCheck, FileDown, Search } from 'lucide-vue-next'
import type { AppSettings, Item, StockOpnameRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, todayISO } from '@/lib/format'
import { downloadStockOpnameReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'

const toast = useToast()

const items = ref<Item[]>([])
const records = ref<StockOpnameRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const saving = ref(false)
const search = ref('')

const form = reactive({
  tanggal: todayISO(),
  item_id: '',
  stok_fisik: 0,
  catatan: '',
})

const selectedItem = computed(() => items.value.find((i) => i.id === form.item_id) || null)

const previewDiff = computed(() => {
  if (!selectedItem.value) return 0
  return (Number(form.stok_fisik) || 0) - selectedItem.value.stok
})

const filteredRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return records.value
  return records.value.filter(
    (r) =>
      r.nama_barang.toLowerCase().includes(q) ||
      r.kode_barang.toLowerCase().includes(q) ||
      r.ukuran.toLowerCase().includes(q) ||
      r.catatan.toLowerCase().includes(q),
  )
})

function onItemChange() {
  if (selectedItem.value) {
    form.stok_fisik = selectedItem.value.stok
  }
}

async function loadData() {
  loading.value = true
  try {
    const [itemsRes, recRes, setRes] = await Promise.all([
      api.items.list(),
      api.stockOpnames.list(),
      api.settings.get(),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    if (!form.item_id && items.value.length > 0) {
      form.item_id = items.value[0].id
      form.stok_fisik = items.value[0].stok
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data stock opname.')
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
    const res = await api.stockOpnames.create({
      tanggal: form.tanggal,
      item_id: form.item_id,
      stok_fisik: Number(form.stok_fisik),
      catatan: form.catatan,
    })
    toast.success(
      `Stock opname disimpan (selisih ${res.record.selisih > 0 ? '+' : ''}${res.record.selisih} ${res.record.satuan}) dan stok disesuaikan.`,
    )
    form.catatan = ''
    await loadData()
    onItemChange()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan stock opname.')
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
          <h2 class="card-title">Input Stock Opname</h2>
          <p class="card-subtitle">Hitung fisik per barang dan ukuran; sistem mencatat selisih &amp; menyesuaikan stok</p>
        </div>
      </div>
      <div class="card-body">
        <form @submit.prevent="handleSubmit">
          <div class="form-group">
            <label class="form-label">Tanggal Opname *</label>
            <input v-model="form.tanggal" type="date" class="input" required />
          </div>

          <div class="form-group">
            <label class="form-label">Barang &amp; Ukuran *</label>
            <select v-model="form.item_id" class="select" required @change="onItemChange">
              <option value="" disabled>-- Pilih barang --</option>
              <option v-for="it in items" :key="it.id" :value="it.id">
                {{ it.kode }} — {{ it.nama }} ({{ it.ukuran }}) • Stok sistem: {{ it.stok }} {{ it.satuan }}
              </option>
            </select>
          </div>

          <div v-if="selectedItem" class="form-grid" style="margin-bottom: 14px">
            <div class="form-group">
              <label class="form-label">Stok Sistem</label>
              <input :value="`${selectedItem.stok} ${selectedItem.satuan}`" type="text" class="input" disabled />
            </div>
            <div class="form-group">
              <label class="form-label">Hasil Hitung Fisik *</label>
              <input v-model.number="form.stok_fisik" type="number" min="0" step="1" class="input" required />
            </div>
          </div>

          <div
            v-if="selectedItem"
            class="alert"
            :class="previewDiff === 0 ? 'alert-info' : previewDiff > 0 ? 'alert-success' : 'alert-warning'"
          >
            <div>
              Selisih terdeteksi:
              <strong class="num">
                {{ previewDiff > 0 ? '+' : '' }}{{ previewDiff }} {{ selectedItem.satuan }}
              </strong>
              — Stok akan disesuaikan dari <strong>{{ selectedItem.stok }}</strong> menjadi
              <strong>{{ form.stok_fisik }}</strong>.
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Catatan Opname</label>
            <textarea
              v-model="form.catatan"
              class="textarea"
              placeholder="Contoh: Opname rutin akhir bulan / selisih rak B"
            />
          </div>

          <button type="submit" class="btn btn-primary" style="width: 100%" :disabled="saving || items.length === 0">
            <ClipboardCheck :size="16" />
            {{ saving ? 'Menyimpan...' : 'Simpan & Sesuaikan Stok' }}
          </button>
        </form>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Stock Opname</h2>
          <p class="card-subtitle">{{ filteredRecords.length }} penyesuaian tercatat</p>
        </div>
        <div class="toolbar-group">
          <div style="position: relative; width: 210px">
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
            @click="downloadStockOpnameReportPdf(filteredRecords, settings)"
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
              <th class="text-right">Stok Sistem</th>
              <th class="text-right">Hitung Fisik</th>
              <th class="text-right">Selisih</th>
              <th>Catatan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredRecords" :key="rec.id">
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div class="font-semibold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
              </td>
              <td class="text-right num">{{ rec.stok_sistem }} {{ rec.satuan }}</td>
              <td class="text-right num font-semibold">{{ rec.stok_fisik }} {{ rec.satuan }}</td>
              <td class="text-right num">
                <span
                  class="badge"
                  :class="rec.selisih === 0 ? 'badge-neutral' : rec.selisih > 0 ? 'badge-success' : 'badge-danger'"
                >
                  {{ rec.selisih > 0 ? '+' : '' }}{{ rec.selisih }} {{ rec.satuan }}
                </span>
              </td>
              <td class="text-sm text-muted">{{ rec.catatan || '-' }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat stock opname...</div>
        <div v-else class="empty-state">Belum ada riwayat stock opname.</div>
      </div>
    </section>
  </div>
</template>
