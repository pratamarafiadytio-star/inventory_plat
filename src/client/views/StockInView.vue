<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  ArrowDownToLine,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
} from 'lucide-vue-next'
import type { AppSettings, Item, RecipeRecord, StockInRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateTimeID, formatQtySummary, todayISO } from '@/lib/format'
import { downloadStockInReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'

interface BatchLineDraft {
  item_id: string
  jumlah: number
}

const toast = useToast()

const items = ref<Item[]>([])
const records = ref<StockInRecord[]>([])
const pendingRecipes = ref<RecipeRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const sourceFilter = ref<'all' | 'manual' | 'recipe'>('all')

// Pop-up Modal Catat Barang Masuk (Manual Multi-row / Dari Resep Atasan)
const modalOpen = ref(false)
const saving = ref(false)
const entryMode = ref<'manual' | 'recipe'>('manual')

const manualForm = reactive({
  tanggal: todayISO(),
  catatan: '',
  lines: [{ item_id: '', jumlah: 1 }] as BatchLineDraft[],
})

const recipeForm = reactive({
  recipe_id: '',
  tanggal: todayISO(),
  catatan: '',
})

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))

const selectedRecipe = computed(() => pendingRecipes.value.find((r) => r.id === recipeForm.recipe_id) || null)

const totalManualSummary = computed(() =>
  formatQtySummary(
    manualForm.lines.map((l) => ({
      qty: Math.max(0, Math.floor(Number(l.jumlah) || 0)),
      satuan: itemMap.value.get(l.item_id)?.satuan || 'pcs',
    })),
  ),
)

const filteredRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  return records.value.filter((r) => {
    if (sourceFilter.value !== 'all' && (r.source || 'manual') !== sourceFilter.value) return false
    if (!q) return true
    return (
      r.nama_barang.toLowerCase().includes(q) ||
      r.kode_barang.toLowerCase().includes(q) ||
      r.ukuran.toLowerCase().includes(q) ||
      (r.batch_code || '').toLowerCase().includes(q) ||
      (r.recipe_code || '').toLowerCase().includes(q) ||
      (r.created_by_name || '').toLowerCase().includes(q) ||
      r.catatan.toLowerCase().includes(q)
    )
  })
})

async function loadData() {
  loading.value = true
  try {
    const [itemsRes, recRes, setRes, rspRes] = await Promise.all([
      api.items.list(),
      api.stockIn.list(),
      api.settings.get(),
      api.recipes.list('in'),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    pendingRecipes.value = rspRes.recipes.filter((r) => r.status === 'pending')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat barang masuk.')
  } finally {
    loading.value = false
  }
}

function openCreateModal(defaultMode: 'manual' | 'recipe' = 'manual') {
  entryMode.value = defaultMode
  manualForm.tanggal = todayISO()
  manualForm.catatan = ''
  manualForm.lines = [{ item_id: items.value[0]?.id || '', jumlah: 1 }]

  recipeForm.recipe_id = pendingRecipes.value[0]?.id || ''
  recipeForm.tanggal = todayISO()
  recipeForm.catatan = pendingRecipes.value[0]?.notes || ''
  modalOpen.value = true
}

function addManualLine() {
  manualForm.lines.push({ item_id: items.value[0]?.id || '', jumlah: 1 })
}

function removeManualLine(idx: number) {
  if (manualForm.lines.length <= 1) return
  manualForm.lines.splice(idx, 1)
}

async function handleSubmit() {
  saving.value = true
  try {
    if (entryMode.value === 'manual') {
      const res = await api.stockIn.createBatch({
        tanggal: manualForm.tanggal,
        source: 'manual',
        catatan: manualForm.catatan,
        items: manualForm.lines.map((l) => ({ item_id: l.item_id, jumlah: Number(l.jumlah) })),
      })
      toast.success(
        `${res.records.length} jenis barang masuk berhasil dicatat (${res.batch_code}) dan stok bertambah.`,
      )
    } else {
      if (!recipeForm.recipe_id) {
        toast.error('Pilih Kode Resep Atasan terlebih dahulu.')
        return
      }
      const res = await api.stockIn.createBatch({
        tanggal: recipeForm.tanggal,
        source: 'recipe',
        recipe_id: recipeForm.recipe_id,
        catatan: recipeForm.catatan,
      })
      toast.success(`Resep ${res.batch_code} berhasil diproses dan ditambahkan ke stok!`)
    }
    modalOpen.value = false
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat barang masuk.')
  } finally {
    saving.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div>
    <!-- Banner Resep Menunggu dari Atasan -->
    <div
      v-if="pendingRecipes.length > 0"
      class="alert alert-success"
      style="justify-content: space-between; align-items: center; flex-wrap: wrap"
    >
      <div style="display: flex; align-items: center; gap: 10px">
        <FileSpreadsheet :size="18" />
        <div>
          Terdapat <strong>{{ pendingRecipes.length }} Resep Barang Masuk</strong> dari Atasan yang menunggu diproses ke stok.
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" @click="openCreateModal('recipe')">
        <CheckCircle2 :size="15" />
        Proses Resep Atasan
      </button>
    </div>

    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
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
            placeholder="Cari kode BM, resep, barang, atau PIC..."
          />
        </div>
        <select v-model="sourceFilter" class="select" style="width: auto">
          <option value="all">Semua Sumber</option>
          <option value="manual">Manual (Kode Sistem)</option>
          <option value="recipe">Resep Atasan</option>
        </select>
      </div>

      <div class="toolbar-group">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="filteredRecords.length === 0"
          @click="downloadStockInReportPdf(filteredRecords, settings)"
        >
          <FileDown :size="16" />
          Laporan PDF
        </button>
        <button type="button" class="btn btn-primary" @click="openCreateModal('manual')">
          <Plus :size="16" />
          Catat Barang Masuk
        </button>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Barang Masuk</h2>
          <p class="card-subtitle">{{ filteredRecords.length }} baris penerimaan tercatat</p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredRecords.length > 0" class="table">
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Kode / Sumber</th>
              <th>Barang &amp; Ukuran</th>
              <th class="text-right">Jumlah</th>
              <th>Catatan</th>
              <th>PIC &amp; Jam</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredRecords" :key="rec.id">
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <div style="display: flex; flex-direction: column; gap: 3px; align-items: flex-start">
                  <code class="font-semibold">{{ rec.batch_code || '-' }}</code>
                  <span class="badge" :class="rec.source === 'recipe' ? 'badge-purple' : 'badge-neutral'">
                    {{ rec.source === 'recipe' ? 'Resep Atasan' : 'Manual' }}
                  </span>
                </div>
              </td>
              <td>
                <div class="font-semibold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
              </td>
              <td class="text-right num">
                <span class="badge badge-success">+{{ rec.jumlah }} {{ rec.satuan }}</span>
              </td>
              <td class="text-sm text-muted">{{ rec.catatan || '-' }}</td>
              <td class="text-xs">
                <div class="font-semibold">{{ rec.created_by_name || 'Admin' }}</div>
                <div class="text-muted">{{ formatDateTimeID(rec.created_at) }}</div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat barang masuk...</div>
        <div v-else class="empty-state">Belum ada transaksi barang masuk.</div>
      </div>
    </div>

    <!-- Pop-up Catat Barang Masuk (Multi-Row Manual / Resep Atasan) -->
    <ModalDialog
      :open="modalOpen"
      title="Catat Barang Masuk"
      subtitle="Pilih input manual multi-barang atau proses berdasarkan Kode Resep dari Atasan"
      size="lg"
      :icon="ArrowDownToLine"
      tone="brand"
      @close="modalOpen = false"
    >
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px">
        <div class="segmented-control">
          <button
            type="button"
            class="segmented-btn"
            :class="{ active: entryMode === 'manual' }"
            @click="entryMode = 'manual'"
          >
            <Plus :size="14" />
            Input Manual (Multi-Barang)
          </button>
          <button
            type="button"
            class="segmented-btn"
            :class="{ active: entryMode === 'recipe' }"
            @click="entryMode = 'recipe'"
          >
            <FileSpreadsheet :size="14" />
            Dari Resep Atasan ({{ pendingRecipes.length }})
          </button>
        </div>
      </div>

      <form id="stock-in-batch-form" @submit.prevent="handleSubmit">
        <!-- MODE 1: Manual Multi-Row -->
        <template v-if="entryMode === 'manual'">
          <div class="alert alert-info">
            Kode Barang Masuk (<code>BM-000xx</code>) dibuat otomatis oleh sistem. Anda bisa menambahkan banyak jenis
            barang sekaligus dalam satu kali simpan.
          </div>

          <div class="form-grid" style="margin-bottom: 14px">
            <div class="form-group">
              <label class="form-label">Tanggal Penerimaan *</label>
              <input v-model="manualForm.tanggal" type="date" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Catatan / Nomor Surat Jalan</label>
              <input
                v-model="manualForm.catatan"
                type="text"
                class="input"
                placeholder="Mis. Restock dari supplier utama"
              />
            </div>
          </div>

          <div class="line-items-box">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
              <span class="font-semibold text-sm">Daftar Barang Masuk</span>
              <button type="button" class="btn btn-secondary btn-sm" @click="addManualLine">
                <Plus :size="14" />
                Tambah Baris
              </button>
            </div>

            <div v-for="(line, idx) in manualForm.lines" :key="idx" class="line-item-row no-price">
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Barang &amp; Ukuran *</label>
                <select v-model="line.item_id" class="select select-sm" required>
                  <option value="" disabled>-- Pilih barang --</option>
                  <option v-for="it in items" :key="it.id" :value="it.id">
                    {{ it.kode }} — {{ it.nama }} ({{ it.ukuran }}) • Stok saat ini: {{ it.stok }} {{ it.satuan }}
                  </option>
                </select>
              </div>
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Jumlah Masuk *</label>
                <div class="input-addon-group">
                  <input v-model.number="line.jumlah" type="number" min="1" step="1" class="input input-sm num" required />
                  <span class="input-addon-suffix">{{ itemMap.get(line.item_id)?.satuan || settings?.unit_options?.[0] || 'pcs' }}</span>
                </div>
              </div>
              <div>
                <button
                  type="button"
                  class="btn btn-danger-outline btn-icon"
                  :disabled="manualForm.lines.length <= 1"
                  @click="removeManualLine(idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
            </div>
          </div>

          <div
            style="
              padding: 12px 14px;
              background: var(--brand-soft);
              border: 1px solid var(--brand-border);
              border-radius: 10px;
              display: flex;
              justify-content: space-between;
              font-weight: 700;
              color: #065f46;
            "
          >
            <span>Total Baris: {{ manualForm.lines.length }} jenis barang</span>
            <span class="num">Total Masuk: +{{ totalManualSummary }}</span>
          </div>
        </template>

        <!-- MODE 2: Dari Resep Atasan -->
        <template v-else>
          <div v-if="pendingRecipes.length === 0" class="empty-state">
            Tidak ada resep barang masuk dari Atasan yang berstatus menunggu.
          </div>
          <template v-else>
            <div class="form-grid" style="margin-bottom: 14px">
              <div class="form-group full">
                <label class="form-label">Pilih Kode Resep Atasan *</label>
                <select v-model="recipeForm.recipe_id" class="select" required>
                  <option v-for="r in pendingRecipes" :key="r.id" :value="r.id">
                    {{ r.recipe_code }} — Tgl Pesan {{ formatDateID(r.order_date) }} ({{ r.items.length }} jenis barang){{ r.is_edited ? ` [Diubah oleh ${r.edited_by_name}]` : '' }}
                  </option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Diterima di Gudang *</label>
                <input v-model="recipeForm.tanggal" type="date" class="input" required />
              </div>
              <div class="form-group">
                <label class="form-label">Catatan Penerimaan</label>
                <input v-model="recipeForm.catatan" type="text" class="input" placeholder="Opsional" />
              </div>
            </div>

            <div v-if="selectedRecipe" class="table-wrap" style="border: 1px solid var(--border); border-radius: 10px">
              <table class="table">
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Nama Barang</th>
                    <th>Ukuran</th>
                    <th class="text-right">Qty Masuk</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="it in selectedRecipe.items" :key="it.id">
                    <td><code>{{ it.kode_barang }}</code></td>
                    <td class="font-semibold">{{ it.nama_barang }}</td>
                    <td><span class="badge badge-neutral">{{ it.ukuran }}</span></td>
                    <td class="text-right num font-bold text-success">+{{ it.qty }} {{ it.satuan }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </template>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button
          type="submit"
          form="stock-in-batch-form"
          class="btn btn-primary"
          :disabled="saving || (entryMode === 'recipe' && pendingRecipes.length === 0)"
        >
          <ArrowDownToLine :size="16" />
          {{
            saving
              ? 'Menyimpan...'
              : entryMode === 'manual'
                ? 'Simpan Barang Masuk'
                : 'Terima Resep & Tambah Stok'
          }}
        </button>
      </template>
    </ModalDialog>
  </div>
</template>
