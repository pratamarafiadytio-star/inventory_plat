<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowUpFromLine,
  Ban,
  CheckCircle2,
  Crown,
  FileDown,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Info,
  PackageMinus,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-vue-next'
import type { AppSettings, Item, RecipeRecord, StockOutRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateID, formatDateTimeID, formatQtySummary, todayISO } from '@/lib/format'
import { downloadStockOutReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'

interface StockOutLineDraft {
  item_id: string
  jumlah: number
}

const route = useRoute()
const router = useRouter()
const toast = useToast()

const items = ref<Item[]>([])
const records = ref<StockOutRecord[]>([])
const pendingRecipes = ref<RecipeRecord[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const sourceFilter = ref<'all' | 'manual' | 'recipe' | 'po'>('all')

// Modal Catat Barang Keluar (Manual Non-PO / ACC Resep Atasan — TANPA upload foto)
const modalOpen = ref(false)
const entryMode = ref<'manual' | 'recipe'>('manual')
const saving = ref(false)

const manualForm = reactive({
  tanggal: todayISO(),
  catatan: '',
  lines: [{ item_id: '', jumlah: 1 }] as StockOutLineDraft[],
})

const recipeForm = reactive({
  recipe_id: '',
  tanggal: todayISO(),
  catatan: '',
})

// Modal Edit Resep Pending sebelum ACC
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

const hasInsufficientManual = computed(() => {
  const agg = new Map<string, number>()
  for (const l of manualForm.lines) {
    if (!l.item_id) continue
    agg.set(l.item_id, (agg.get(l.item_id) ?? 0) + Math.max(0, Number(l.jumlah) || 0))
  }
  for (const [id, qty] of agg.entries()) {
    const it = itemMap.value.get(id)
    if (it && qty > it.stok) return true
  }
  return false
})

const hasInsufficientRecipe = computed(() => {
  if (!selectedRecipe.value) return false
  for (const ri of selectedRecipe.value.items) {
    const it = ri.item_id ? itemMap.value.get(ri.item_id) : undefined
    if (!it || ri.qty > it.stok) return true
  }
  return false
})

const filteredRecords = computed(() => {
  const q = search.value.trim().toLowerCase()
  return records.value.filter((r) => {
    if (sourceFilter.value !== 'all' && r.source !== sourceFilter.value) return false
    if (!q) return true
    return (
      r.nama_barang.toLowerCase().includes(q) ||
      r.kode_barang.toLowerCase().includes(q) ||
      r.ukuran.toLowerCase().includes(q) ||
      (r.batch_code || '').toLowerCase().includes(q) ||
      (r.po_number || '').toLowerCase().includes(q) ||
      (r.recipe_code || '').toLowerCase().includes(q) ||
      (r.customer_name || '').toLowerCase().includes(q) ||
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
      api.stockOut.list(),
      api.settings.get(),
      api.recipes.list('out').catch(() => ({ recipes: [] as RecipeRecord[] })),
    ])
    items.value = itemsRes.items
    records.value = recRes.records
    settings.value = setRes.settings
    pendingRecipes.value = recipeRes.recipes.filter((r) => r.status === 'pending')

    const recipeQuery = String(route.query.recipe || '')
    if (recipeQuery && pendingRecipes.value.some((r) => r.id === recipeQuery)) {
      openModal('recipe', recipeQuery)
      router.replace({ path: '/barang-keluar' })
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat barang keluar.')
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
    toast.error('Pilih Nomor Resep Atasan terlebih dahulu.')
    return
  }
  saving.value = true
  try {
    const res =
      entryMode.value === 'manual'
        ? await api.stockOut.createBatch({
            tanggal: manualForm.tanggal,
            source: 'manual',
            catatan: manualForm.catatan,
            items: manualForm.lines.map((l) => ({ item_id: l.item_id, jumlah: Number(l.jumlah) })),
          })
        : await api.stockOut.createBatch({
            tanggal: recipeForm.tanggal,
            source: 'recipe',
            recipe_id: recipeForm.recipe_id,
            catatan: recipeForm.catatan,
          })
    modalOpen.value = false
    toast.success(`Barang keluar ${res.batch_code} (${res.records.length} baris) berhasil diproses & memotong stok!`)
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mencatat barang keluar.')
  } finally {
    saving.value = false
  }
}

/* ---------- Edit Pending Recipe before ACC ---------- */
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
    toast.success(`Resep ${res.recipe.recipe_code} diubah & ter-tracking di Atasan. Silakan ACC untuk memotong stok.`)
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
    toast.success(`Resep ${rejectTarget.value.recipe_code} ditolak (tidak di-ACC). Stok tetap aman tidak terpotong.`)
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
    <!-- Antrean Resep Barang Keluar dari Atasan (Stok belum terpotong sebelum ACC!) -->
    <section v-if="pendingRecipes.length > 0" class="section-card out-theme" style="margin-bottom: 18px">
      <div class="section-card-head">
        <h3 class="section-card-title">
          <Crown :size="17" />
          Resep Barang Keluar dari Atasan — Menunggu ACC ({{ pendingRecipes.length }})
        </h3>
        <span class="badge badge-danger">Stok belum terpotong — pilih ACC, Edit, atau Tolak</span>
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
                  <button type="button" class="btn btn-danger btn-sm" @click="openModal('recipe', r.id)">
                    <CheckCircle2 :size="14" />
                    ACC Keluar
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
            placeholder="Cari kode keluar, PO, resep, barang, PIC..."
          />
        </div>
        <select v-model="sourceFilter" class="select select-sm" style="width: auto">
          <option value="all">Semua Sumber</option>
          <option value="manual">Manual (Di Luar PO)</option>
          <option value="recipe">Resep Atasan</option>
          <option value="po">Otomatis PO</option>
        </select>
      </div>

      <div class="toolbar-group">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="filteredRecords.length === 0"
          @click="downloadStockOutReportPdf(filteredRecords, settings)"
        >
          <FileDown :size="16" />
          Laporan PDF
        </button>
        <button type="button" class="btn btn-danger" :disabled="items.length === 0" @click="openModal('manual')">
          <Plus :size="16" />
          Catat Barang Keluar
        </button>
      </div>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Riwayat Barang Keluar</h2>
          <p class="card-subtitle">Mencakup pengeluaran manual di luar PO, ACC Resep Atasan, dan otomatis dari PO</p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredRecords.length > 0" class="table">
          <thead>
            <tr>
              <th>Kode / Ref</th>
              <th>Tanggal</th>
              <th>Sumber</th>
              <th>Barang &amp; Ukuran</th>
              <th class="text-right">Jumlah Keluar</th>
              <th>Keterangan / Referensi</th>
              <th>PIC &amp; Jam</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rec in filteredRecords" :key="rec.id">
              <td><code>{{ rec.batch_code || rec.po_number || '-' }}</code></td>
              <td class="text-sm">{{ formatDateID(rec.tanggal) }}</td>
              <td>
                <span
                  class="badge"
                  :class="
                    rec.source === 'po'
                      ? 'badge-info'
                      : rec.source === 'recipe'
                        ? 'badge-indigo'
                        : 'badge-neutral'
                  "
                >
                  <ShoppingBag v-if="rec.source === 'po'" :size="11" />
                  <Crown v-else-if="rec.source === 'recipe'" :size="11" />
                  {{
                    rec.source === 'po'
                      ? 'Otomatis PO'
                      : rec.source === 'recipe'
                        ? 'Resep Atasan'
                        : 'Manual (Non-PO)'
                  }}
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
                <span class="badge badge-danger">-{{ rec.jumlah }} {{ rec.satuan }}</span>
              </td>
              <td class="text-sm">
                <template v-if="rec.source === 'po'">
                  <div class="font-semibold">{{ rec.po_number }} &bull; {{ rec.invoice_number }}</div>
                  <div class="text-xs text-muted">Pemesan: {{ rec.customer_name }}</div>
                </template>
                <span v-else class="text-muted">{{ rec.catatan || '-' }}</span>
              </td>
              <td>
                <div class="pic-cell">
                  <span class="pic-name">{{ rec.created_by_name || '-' }}</span>
                  <span class="pic-time">{{ formatDateTimeID(rec.created_at) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat barang keluar...</div>
        <div v-else class="empty-state">Belum ada catatan barang keluar.</div>
      </div>
    </section>

    <!-- Modal 1: Catat Barang Keluar (Manual Non-PO / ACC Resep Atasan — TANPA Upload Foto) -->
    <ModalDialog
      :open="modalOpen"
      title="Catat Barang Keluar"
      subtitle="Pengeluaran banyak barang sekaligus (Manual langsung potong stok, atau ACC Resep Atasan)"
      size="lg"
      :icon="ArrowUpFromLine"
      accent="rose"
      @close="modalOpen = false"
    >
      <form id="stock-out-form" @submit.prevent="handleSubmit">
        <div class="segmented-control">
          <button type="button" :class="{ active: entryMode === 'manual' }" @click="entryMode = 'manual'">
            <PackageMinus :size="15" />
            Manual di Luar PO (Kode Sistem)
          </button>
          <button type="button" :class="{ active: entryMode === 'recipe' }" @click="entryMode = 'recipe'">
            <FileSpreadsheet :size="15" />
            ACC Resep Atasan ({{ pendingRecipes.length }})
          </button>
        </div>

        <!-- MODE 1: MANUAL NON-PO -->
        <template v-if="entryMode === 'manual'">
          <div class="form-grid" style="margin-bottom: 14px">
            <div class="form-group">
              <label class="form-label">Tanggal Keluar <span class="req">*</span></label>
              <input v-model="manualForm.tanggal" type="date" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Catatan Pengeluaran (opsional)</label>
              <input
                v-model="manualForm.catatan"
                type="text"
                class="input"
                placeholder="Mis. Sample display / pemakaian proyek / barang rusak"
              />
            </div>
          </div>

          <div class="line-items-box">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
              <span class="font-bold text-sm">Barang Keluar (Multi-Barang)</span>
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
                <label v-if="idx === 0" class="form-label">Jumlah Keluar *</label>
                <div class="input-addon-group">
                  <input
                    v-model.number="line.jumlah"
                    type="number"
                    min="1"
                    :max="itemMap.get(line.item_id)?.stok ?? undefined"
                    step="1"
                    class="input input-sm num"
                    required
                  />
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

            <div v-if="hasInsufficientManual" class="alert alert-danger" style="margin-top: 10px; margin-bottom: 0">
              <AlertTriangle :size="16" style="flex-shrink: 0" />
              <span>Salah satu barang melebihi stok tersedia. Kurangi jumlah sebelum menyimpan.</span>
            </div>
          </div>

          <div class="summary-total-bar rose">
            <span class="font-bold text-danger">Total Baris: {{ manualForm.lines.length }} jenis barang</span>
            <span class="font-bold num text-danger">Total Keluar: -{{ totalManualSummary }}</span>
          </div>
        </template>

        <!-- MODE 2: ACC / EDIT / TOLAK RESEP ATASAN -->
        <template v-else>
          <div v-if="pendingRecipes.length === 0" class="alert alert-info" style="margin-bottom: 0">
            <Info :size="16" style="flex-shrink: 0" />
            <span>Tidak ada Resep Barang Keluar dari Atasan yang berstatus menunggu ACC.</span>
          </div>
          <template v-else>
            <div class="form-grid" style="margin-bottom: 14px">
              <div class="form-group full">
                <label class="form-label">Pilih Nomor Resep Atasan <span class="req">*</span></label>
                <select v-model="recipeForm.recipe_id" class="select" required>
                  <option v-for="r in pendingRecipes" :key="r.id" :value="r.id">
                    {{ r.recipe_code }} — Tgl Pesan {{ formatDateID(r.order_date) }} ({{ r.items.length }} jenis barang){{
                      r.is_edited ? ` [Diubah oleh ${r.edited_by_name}]` : ''
                    }}
                  </option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Tanggal Pengeluaran <span class="req">*</span></label>
                <input v-model="recipeForm.tanggal" type="date" class="input" required />
              </div>
              <div class="form-group">
                <label class="form-label">Catatan Pengeluaran</label>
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
                      <th class="text-right">Qty Keluar</th>
                      <th class="text-right">Stok Tersedia &rarr; Sisa</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="ri in selectedRecipe.items" :key="ri.id">
                      <td>
                        <div class="item-cell">
                          <div class="item-thumb" style="width: 34px; height: 34px">
                            <img
                              v-if="ri.item_id && itemMap.get(ri.item_id)?.foto"
                              :src="itemMap.get(ri.item_id)?.foto"
                              :alt="ri.nama_barang"
                            />
                            <ImageIcon v-else :size="14" />
                          </div>
                          <div>
                            <div class="font-bold">{{ ri.nama_barang }} ({{ ri.ukuran }})</div>
                            <div class="text-xs text-muted">{{ ri.kode_barang }}</div>
                          </div>
                        </div>
                      </td>
                      <td class="text-right num font-bold text-danger">-{{ ri.qty }} {{ ri.satuan }}</td>
                      <td class="text-right num text-sm">
                        <template v-if="ri.item_id && itemMap.get(ri.item_id)">
                          <span :class="itemMap.get(ri.item_id)!.stok < ri.qty ? 'text-danger font-bold' : ''">
                            {{ itemMap.get(ri.item_id)!.stok }} &rarr;
                            {{ itemMap.get(ri.item_id)!.stok - ri.qty }} {{ ri.satuan }}
                          </span>
                        </template>
                        <span v-else class="text-danger">Barang tidak ditemukan</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div v-if="hasInsufficientRecipe" class="alert alert-danger" style="margin-top: 10px; margin-bottom: 0">
                <AlertTriangle :size="16" style="flex-shrink: 0" />
                <span>Stok tidak mencukupi. Anda bisa klik "Edit Sebelum ACC" untuk menyesuaikan qty atau "Tolak Resep".</span>
              </div>
            </div>
          </template>
        </template>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button
          type="submit"
          form="stock-out-form"
          class="btn btn-danger"
          :disabled="
            saving ||
            (entryMode === 'manual' && hasInsufficientManual) ||
            (entryMode === 'recipe' && (pendingRecipes.length === 0 || hasInsufficientRecipe))
          "
        >
          <CheckCircle2 v-if="entryMode === 'recipe'" :size="16" />
          <ArrowUpFromLine v-else :size="16" />
          {{
            saving
              ? 'Memproses...'
              : entryMode === 'recipe'
                ? 'ACC & Potong Stok'
                : 'Simpan Barang Keluar'
          }}
        </button>
      </template>
    </ModalDialog>

    <!-- Modal 2: Edit Resep Keluar sebelum ACC -->
    <ModalDialog
      :open="editModalOpen"
      :title="editTarget ? `Edit Resep Keluar ${editTarget.recipe_code}` : 'Edit Resep'"
      subtitle="Perubahan barang atau jumlah sebelum ACC otomatis ter-tracking di akun Atasan"
      size="lg"
      :icon="Pencil"
      accent="amber"
      @close="editModalOpen = false"
    >
      <form id="stockout-edit-recipe-form" @submit.prevent="submitEditRecipe">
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
              placeholder="Mis. Stok gudang tersisa 4 lembar / penyesuaian kebutuhan lapangan"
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
                    {{ it.kode }} — {{ it.nama }} ({{ it.ukuran }}) • Stok: {{ it.stok }}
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
        <button type="submit" form="stockout-edit-recipe-form" class="btn btn-amber" :disabled="editSaving">
          {{ editSaving ? 'Menyimpan...' : 'Simpan Perubahan' }}
        </button>
      </template>
    </ModalDialog>

    <!-- Modal 3: Tolak (Tidak ACC) Resep Keluar -->
    <ModalDialog
      :open="rejectModalOpen"
      :title="rejectTarget ? `Tolak Resep ${rejectTarget.recipe_code}` : 'Tolak Resep'"
      subtitle="Stok gudang tidak akan terpotong dan penolakan tercatat di tracking Atasan"
      size="sm"
      :icon="Ban"
      accent="rose"
      @close="rejectModalOpen = false"
    >
      <form id="stockout-reject-form" @submit.prevent="submitRejectRecipe">
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Alasan Penolakan (opsional)</label>
          <textarea
            v-model="rejectReason"
            class="textarea"
            placeholder="Mis. Stok tidak cukup / pengeluaran dibatalkan"
          />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="rejectModalOpen = false">Batal</button>
        <button type="submit" form="stockout-reject-form" class="btn btn-danger" :disabled="rejectSaving">
          {{ rejectSaving ? 'Memproses...' : 'Ya, Tolak Resep' }}
        </button>
      </template>
    </ModalDialog>
  </div>
</template>
