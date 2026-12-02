<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDownToLine,
  Ban,
  CheckCircle2,
  Crown,
  FileDown,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Info,
  PackageCheck,
  Pencil,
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

interface StockInLineDraft {
  item_id: string
  jumlah: number
}

const route = useRoute()
const router = useRouter()
const toast = useToast()

const items = ref<Item[]>([])
const records = ref<StockInRecord[]>([])
const pendingRecipes = ref<RecipeRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const sourceFilter = ref<'all' | 'manual' | 'recipe'>('all')

// Modal Catat Barang Masuk (Manual / ACC Resep Atasan)
const modalOpen = ref(false)
const entryMode = ref<'manual' | 'recipe'>('manual')
const saving = ref(false)

const manualForm = reactive({
  tanggal: todayISO(),
  catatan: '',
  lines: [{ item_id: '', jumlah: 1 }] as StockInLineDraft[],
})

const recipeForm = reactive({
  recipe_id: '',
  tanggal: todayISO(),
  catatan: '',
})

// Modal Edit Resep Pending sebelum ACC (Ter-tracking di Atasan!)
const editModalOpen = ref(false)
const editSaving = ref(false)
const editTarget = ref<RecipeRecord | null>(null)
const editForm = reactive({
  order_date: todayISO(),
  notes: '',
  reason: '',
  lines: [{ item_id: '', qty: 1 }] as Array<{ item_id: string; qty: number }>,
})

// Modal Tolak (Tidak ACC) Resep Pending
const rejectModalOpen = ref(false)
const rejectSaving = ref(false)
const rejectTarget = ref<RecipeRecord | null>(null)
const rejectReason = ref('')

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))
const selectedRecipe = computed(() => pendingRecipes.value.find((r) => r.id === recipeForm.recipe_id) || null)

const totalManualSummary = computed(() =>
  formatQtySummary(
    manualForm.lines.map((l) => ({
      qty: Math.max(0, Math.floor(Number(l.jumlah) || 0)),
      satuan: itemMap.value.get(l.item_id)?.satuan || settings.value?.unit_options?.[0] || 'pcs',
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
    const [itemsRes, recRes, setRes, recipeRes] = await Promise.all([
      api.items.list(),
      api.stockIn.list(),
      api.settings.get(),
      api.recipes.list('in').catch(() => ({ recipes: [] as RecipeRecord[] })),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    pendingRecipes.value = recipeRes.recipes.filter((r) => r.status === 'pending')

    const recipeQuery = String(route.query.recipe || '')
    if (recipeQuery && pendingRecipes.value.some((r) => r.id === recipeQuery)) {
      openModal('recipe', recipeQuery)
      router.replace({ path: '/barang-masuk' })
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat barang masuk.')
  } finally {
    loading.value = false
  }
}

function openModal(mode: 'manual' | 'recipe' = 'manual', recipeId = '') {
  entryMode.value = mode
  manualForm.tanggal = todayISO()
  manualForm.catatan = ''
  manualForm.lines = [{ item_id: items.value[0]?.id || '', jumlah: 1 }]
  recipeForm.tanggal = todayISO()
  recipeForm.catatan = ''
  recipeForm.recipe_id = recipeId || pendingRecipes.value[0]?.id || ''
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
  if (entryMode.value === 'recipe' && !recipeForm.recipe_id) {
    toast.error('Pilih Kode Resep Atasan terlebih dahulu.')
    return
  }
  saving.value = true
  try {
    const res =
      entryMode.value === 'manual'
        ? await api.stockIn.createBatch({
            tanggal: manualForm.tanggal,
            source: 'manual',
            catatan: manualForm.catatan,
            items: manualForm.lines.map((l) => ({ item_id: l.item_id, jumlah: Number(l.jumlah) })),
          })
        : await api.stockIn.createBatch({
            tanggal: recipeForm.tanggal,
            source: 'recipe',
            recipe_id: recipeForm.recipe_id,
            catatan: recipeForm.catatan,
          })
    modalOpen.value = false
    toast.success(`Barang masuk ${res.batch_code} (${res.records.length} baris) berhasil di-ACC & masuk ke stok!`)
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan barang masuk.')
  } finally {
    saving.value = false
  }
}

/* ---------- Edit Pending Recipe before ACC (Tracked for Atasan!) ---------- */
function openEditRecipe(rec: RecipeRecord) {
  editTarget.value = rec
  editForm.order_date = rec.order_date
  editForm.notes = rec.notes || ''
  editForm.reason = ''
  editForm.lines =
    rec.items.length > 0
      ? rec.items.map((it) => ({ item_id: it.item_id || items.value[0]?.id || '', qty: it.qty }))
      : [{ item_id: items.value[0]?.id || '', qty: 1 }]
  modalOpen.value = false
  editModalOpen.value = true
}

function addEditLine() {
  editForm.lines.push({ item_id: items.value[0]?.id || '', qty: 1 })
}

function removeEditLine(idx: number) {
  if (editForm.lines.length <= 1) return
  editForm.lines.splice(idx, 1)
}

async function submitEditRecipe() {
  if (!editTarget.value) return
  editSaving.value = true
  try {
    const res = await api.recipes.update(editTarget.value.id, {
      order_date: editForm.order_date,
      notes: editForm.notes,
      reason: editForm.reason,
      items: editForm.lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
    })
    editModalOpen.value = false
    toast.success(`Resep ${res.recipe.recipe_code} diubah & ter-tracking di Atasan. Silakan ACC jika sudah sesuai.`)
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah resep.')
  } finally {
    editSaving.value = false
  }
}

/* ---------- Reject (Tidak ACC) Pending Recipe ---------- */
function openRejectRecipe(rec: RecipeRecord) {
  rejectTarget.value = rec
  rejectReason.value = ''
  modalOpen.value = false
  rejectModalOpen.value = true
}

async function submitRejectRecipe() {
  if (!rejectTarget.value) return
  rejectSaving.value = true
  try {
    await api.recipes.cancel(rejectTarget.value.id, rejectReason.value)
    toast.success(`Resep ${rejectTarget.value.recipe_code} ditolak (tidak di-ACC) dan tercatat untuk Atasan.`)
    rejectModalOpen.value = false
    rejectTarget.value = null
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menolak resep.')
  } finally {
    rejectSaving.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div>
    <!-- Antrean Resep Masuk dari Atasan (Belum Di-ACC -> Bisa ACC, Edit, atau Tolak) -->
    <section v-if="pendingRecipes.length > 0" class="section-card recipe-theme" style="margin-bottom: 18px">
      <div class="section-card-head">
        <h3 class="section-card-title">
          <Crown :size="17" />
          Resep Barang Masuk dari Atasan — Menunggu ACC ({{ pendingRecipes.length }})
        </h3>
        <span class="badge badge-indigo">Belum ada action — bisa ACC, Edit, atau Tolak</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Kode Resep</th>
              <th>Tanggal Pesan</th>
              <th>Rincian Barang</th>
              <th>Diajukan Oleh</th>
              <th class="text-right">Aksi Admin</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in pendingRecipes" :key="r.id">
              <td>
                <code class="font-bold">{{ r.recipe_code }}</code>
                <div v-if="r.is_edited" style="margin-top: 4px">
                  <span class="badge badge-master" style="font-size: 10.5px">
                    <History :size="10" />
                    Diedit {{ r.edit_count }}x
                  </span>
                </div>
              </td>
              <td class="text-sm">{{ formatDateID(r.order_date) }}</td>
              <td>
                <div class="font-semibold text-sm">{{ r.items.length }} jenis barang</div>
                <div class="text-xs text-muted">
                  {{ r.items.slice(0, 2).map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', ') }}
                  <span v-if="r.items.length > 2"> +{{ r.items.length - 2 }} lainnya</span>
                </div>
              </td>
              <td class="text-xs">
                <div class="font-bold">{{ r.created_by_name }}</div>
                <div class="text-muted">{{ formatDateTimeID(r.created_at) }}</div>
              </td>
              <td class="text-right">
                <div style="display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end">
                  <button type="button" class="btn btn-primary btn-sm" @click="openModal('recipe', r.id)">
                    <CheckCircle2 :size="14" />
                    ACC Masuk
                  </button>
                  <button type="button" class="btn btn-amber btn-sm" @click="openEditRecipe(r)">
                    <Pencil :size="14" />
                    Edit
                  </button>
                  <button type="button" class="btn btn-danger-outline btn-sm" @click="openRejectRecipe(r)">
                    <Ban :size="14" />
                    Tolak
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 320px">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            placeholder="Cari kode transaksi, resep, barang, PIC..."
          />
        </div>
        <select v-model="sourceFilter" class="select select-sm" style="width: auto">
          <option value="all">Semua Sumber</option>
          <option value="recipe">Dari Resep Atasan</option>
          <option value="manual">Manual (Kode Sistem)</option>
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
        <button type="button" class="btn btn-primary" :disabled="items.length === 0" @click="openModal('manual')">
          <Plus :size="16" />
          Catat Barang Masuk
        </button>
      </div>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Barang Masuk</h2>
          <p class="card-subtitle">{{ filteredRecords.length }} baris penerimaan tercatat (Manual &amp; ACC Resep Atasan)</p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredRecords.length > 0" class="table">
          <thead>
            <tr>
              <th>Kode / Resep</th>
              <th>Tanggal</th>
              <th>Sumber</th>
              <th>Barang &amp; Ukuran</th>
              <th class="text-right">Jumlah Masuk</th>
              <th>Catatan</th>
              <th>PIC &amp; Jam</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredRecords" :key="rec.id">
              <td><code>{{ rec.batch_code || '-' }}</code></td>
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <span class="badge" :class="rec.source === 'recipe' ? 'badge-indigo' : 'badge-neutral'">
                  <Crown v-if="rec.source === 'recipe'" :size="11" />
                  {{ rec.source === 'recipe' ? 'Resep Atasan' : 'Manual' }}
                </span>
              </td>
              <td>
                <div class="item-cell">
                  <div class="item-thumb" style="width: 36px; height: 36px">
                    <img
                      v-if="itemMap.get(rec.item_id)?.foto"
                      :src="itemMap.get(rec.item_id)?.foto"
                      :alt="rec.nama_barang"
                    />
                    <ImageIcon v-else :size="15" />
                  </div>
                  <div>
                    <div class="font-bold">{{ rec.nama_barang }} ({{ rec.ukuran }})</div>
                    <div class="text-xs text-muted">{{ rec.kode_barang }}</div>
                  </div>
                </div>
              </td>
              <td class="text-right num">
                <span class="badge badge-success">+{{ rec.jumlah }} {{ rec.satuan }}</span>
              </td>
              <td class="text-sm text-muted">{{ rec.catatan || '-' }}</td>
              <td>
                <div class="pic-cell">
                  <span class="pic-name">{{ rec.created_by_name || '-' }}</span>
                  <span class="pic-time">{{ formatDateTimeID(rec.created_at) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat barang masuk...</div>
        <div v-else class="empty-state">Belum ada catatan barang masuk.</div>
      </div>
    </section>

    <!-- Modal 1: Catat Barang Masuk (Manual Multi-Barang / ACC Resep Atasan) -->
    <ModalDialog
      :open="modalOpen"
      title="Catat Barang Masuk"
      subtitle="Input banyak barang sekaligus (kode otomatis sistem) atau ACC & edit Resep Atasan"
      size="lg"
      :icon="ArrowDownToLine"
      accent="emerald"
      @close="modalOpen = false"
    >
      <form id="stock-in-form" @submit.prevent="handleSubmit">
        <div class="segmented-control">
          <button type="button" :class="{ active: entryMode === 'manual' }" @click="entryMode = 'manual'">
            <PackageCheck :size="15" />
            Input Manual (Kode Sistem)
          </button>
          <button type="button" :class="{ active: entryMode === 'recipe' }" @click="entryMode = 'recipe'">
            <FileSpreadsheet :size="15" />
            ACC Resep Atasan ({{ pendingRecipes.length }})
          </button>
        </div>

        <!-- MODE 1: MANUAL -->
        <template v-if="entryMode === 'manual'">
          <div class="form-grid" style="margin-bottom: 14px">
            <div class="form-group">
              <label class="form-label">Tanggal Penerimaan <span class="req">*</span></label>
              <input v-model="manualForm.tanggal" type="date" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Catatan Penerimaan (opsional)</label>
              <input v-model="manualForm.catatan" type="text" class="input" placeholder="Mis. Surat jalan / supplier" />
            </div>
          </div>

          <div class="line-items-box">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
              <span class="font-bold text-sm">Daftar Barang Masuk (Multi-Barang)</span>
              <button type="button" class="btn btn-outline-brand btn-sm" @click="addManualLine">
                <Plus :size="14" />
                Tambah Baris
              </button>
            </div>

            <div v-for="(line, idx) in manualForm.lines" :key="idx" class="line-item-row no-price">
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Barang &amp; Ukuran *</label>
                <div class="item-select-wrap">
                  <div class="item-select-thumb">
                    <img
                      v-if="itemMap.get(line.item_id)?.foto"
                      :src="itemMap.get(line.item_id)?.foto"
                      :alt="itemMap.get(line.item_id)?.nama"
                    />
                    <ImageIcon v-else :size="16" />
                  </div>
                  <select v-model="line.item_id" class="select select-sm" required>
                    <option value="" disabled>-- Pilih barang --</option>
                    <option v-for="it in items" :key="it.id" :value="it.id">
                      {{ it.kode }} — {{ it.nama }} ({{ it.ukuran }}) • Stok: {{ it.stok }} {{ it.satuan }}
                    </option>
                  </select>
                </div>
              </div>
              <div class="form-group">
                <label v-if="idx === 0" class="form-label">Jumlah Masuk *</label>
                <div class="input-addon-group">
                  <input v-model.number="line.jumlah" type="number" min="1" step="1" class="input input-sm num" required />
                  <span class="input-addon-suffix">
                    {{ itemMap.get(line.item_id)?.satuan || settings?.unit_options?.[0] || 'pcs' }}
                  </span>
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

          <div class="summary-total-bar">
            <span class="font-bold text-brand">Total Baris: {{ manualForm.lines.length }} jenis barang</span>
            <span class="font-bold num text-brand">Total Masuk: +{{ totalManualSummary }}</span>
          </div>
        </template>

        <!-- MODE 2: ACC / EDIT / TOLAK RESEP ATASAN -->
        <template v-else>
          <div v-if="pendingRecipes.length === 0" class="alert alert-info" style="margin-bottom: 0">
            <Info :size="16" style="flex-shrink: 0" />
            <span>Tidak ada Resep Barang Masuk dari Atasan yang berstatus menunggu ACC.</span>
          </div>
          <template v-else>
            <div class="form-grid" style="margin-bottom: 14px">
              <div class="form-group full">
                <label class="form-label">Pilih Kode Resep Atasan <span class="req">*</span></label>
                <select v-model="recipeForm.recipe_id" class="select" required>
                  <option v-for="r in pendingRecipes" :key="r.id" :value="r.id">
                    {{ r.recipe_code }} — Tgl Pesan {{ formatDateID(r.order_date) }} ({{ r.items.length }} jenis barang){{
                      r.is_edited ? ` [Diubah oleh ${r.edited_by_name}]` : ''
                    }}
                  </option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Diterima di Gudang <span class="req">*</span></label>
                <input v-model="recipeForm.tanggal" type="date" class="input" required />
              </div>
              <div class="form-group">
                <label class="form-label">Catatan Penerimaan</label>
                <input v-model="recipeForm.catatan" type="text" class="input" placeholder="Opsional" />
              </div>
            </div>

            <div v-if="selectedRecipe">
              <div
                style="
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  margin-bottom: 8px;
                  flex-wrap: wrap;
                  gap: 8px;
                "
              >
                <span class="text-sm font-bold">Rincian Resep {{ selectedRecipe.recipe_code }}</span>
                <div style="display: flex; gap: 6px">
                  <button type="button" class="btn btn-amber btn-sm" @click="openEditRecipe(selectedRecipe)">
                    <Pencil :size="13" />
                    Edit Sebelum ACC
                  </button>
                  <button type="button" class="btn btn-danger-outline btn-sm" @click="openRejectRecipe(selectedRecipe)">
                    <Ban :size="13" />
                    Tolak Resep
                  </button>
                </div>
              </div>

              <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 12px">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Barang &amp; Ukuran</th>
                      <th class="text-right">Qty Masuk</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="it in selectedRecipe.items" :key="it.id">
                      <td>
                        <div class="item-cell">
                          <div class="item-thumb" style="width: 34px; height: 34px">
                            <img
                              v-if="it.item_id && itemMap.get(it.item_id)?.foto"
                              :src="itemMap.get(it.item_id)?.foto"
                              :alt="it.nama_barang"
                            />
                            <ImageIcon v-else :size="14" />
                          </div>
                          <div>
                            <div class="font-bold">{{ it.nama_barang }} ({{ it.ukuran }})</div>
                            <div class="text-xs text-muted">{{ it.kode_barang }}</div>
                          </div>
                        </div>
                      </td>
                      <td class="text-right num font-bold text-success">+{{ it.qty }} {{ it.satuan }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>
        </template>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button
          type="submit"
          form="stock-in-form"
          class="btn btn-primary"
          :disabled="saving || (entryMode === 'recipe' && pendingRecipes.length === 0)"
        >
          <CheckCircle2 v-if="entryMode === 'recipe'" :size="16" />
          <ArrowDownToLine v-else :size="16" />
          {{
            saving
              ? 'Menyimpan...'
              : entryMode === 'recipe'
                ? 'ACC & Masukkan ke Stok'
                : 'Simpan Barang Masuk'
          }}
        </button>
      </template>
    </ModalDialog>

    <!-- Modal 2: Edit Resep Pending sebelum ACC -->
    <ModalDialog
      :open="editModalOpen"
      :title="editTarget ? `Edit Resep Masuk ${editTarget.recipe_code}` : 'Edit Resep'"
      subtitle="Perubahan barang atau jumlah sebelum ACC akan otomatis ter-tracking di akun Atasan"
      size="lg"
      :icon="Pencil"
      accent="amber"
      @close="editModalOpen = false"
    >
      <form id="stockin-edit-recipe-form" @submit.prevent="submitEditRecipe">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">Tanggal Pesan <span class="req">*</span></label>
            <input v-model="editForm.order_date" type="date" class="input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan Resep</label>
            <input v-model="editForm.notes" type="text" class="input" />
          </div>
          <div class="form-group full">
            <label class="form-label">Alasan Perubahan (terlihat di Atasan)</label>
            <input
              v-model="editForm.reason"
              type="text"
              class="input"
              placeholder="Mis. Barang datang aktual berbeda dengan resep awal"
            />
          </div>
        </div>

        <div class="line-items-box">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px">
            <span class="font-bold text-sm">Rincian Barang</span>
            <button type="button" class="btn btn-outline-brand btn-sm" @click="addEditLine">
              <Plus :size="14" />
              Tambah Baris
            </button>
          </div>
          <div v-for="(line, idx) in editForm.lines" :key="idx" class="line-item-row no-price">
            <div class="form-group">
              <div class="item-select-wrap">
                <div class="item-select-thumb">
                  <img
                    v-if="itemMap.get(line.item_id)?.foto"
                    :src="itemMap.get(line.item_id)?.foto"
                    :alt="itemMap.get(line.item_id)?.nama"
                  />
                  <ImageIcon v-else :size="16" />
                </div>
                <select v-model="line.item_id" class="select select-sm" required>
                  <option v-for="it in items" :key="it.id" :value="it.id">
                    {{ it.kode }} — {{ it.nama }} ({{ it.ukuran }})
                  </option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <div class="input-addon-group">
                <input v-model.number="line.qty" type="number" min="1" step="1" class="input input-sm num" required />
                <span class="input-addon-suffix">{{ itemMap.get(line.item_id)?.satuan || 'pcs' }}</span>
              </div>
            </div>
            <div>
              <button
                type="button"
                class="btn btn-danger-outline btn-icon"
                :disabled="editForm.lines.length <= 1"
                @click="removeEditLine(idx)"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="editModalOpen = false">Batal</button>
        <button type="submit" form="stockin-edit-recipe-form" class="btn btn-amber" :disabled="editSaving">
          {{ editSaving ? 'Menyimpan...' : 'Simpan Perubahan' }}
        </button>
      </template>
    </ModalDialog>

    <!-- Modal 3: Tolak (Tidak ACC) Resep Masuk -->
    <ModalDialog
      :open="rejectModalOpen"
      :title="rejectTarget ? `Tolak Resep ${rejectTarget.recipe_code}` : 'Tolak Resep'"
      subtitle="Resep yang ditolak tidak akan masuk ke stok dan tercatat di tracking Atasan"
      size="sm"
      :icon="Ban"
      accent="rose"
      @close="rejectModalOpen = false"
    >
      <form id="stockin-reject-form" @submit.prevent="submitRejectRecipe">
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Alasan Penolakan (opsional)</label>
          <textarea
            v-model="rejectReason"
            class="textarea"
            placeholder="Mis. Pengiriman dibatalkan supplier / salah kode barang"
          />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="rejectModalOpen = false">Batal</button>
        <button type="submit" form="stockin-reject-form" class="btn btn-danger" :disabled="rejectSaving">
          {{ rejectSaving ? 'Memproses...' : 'Ya, Tolak Resep' }}
        </button>
      </template>
    </ModalDialog>
  </div>
</template>
