<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  ClipboardList,
  Eye,
  History,
  Image as ImageIcon,
  PackageMinus,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
} from 'lucide-vue-next'
import type { Item, RecipeRecord, RecipeType } from '@shared/types'
import { api } from '@/lib/api'
import { normalizeCodeKey, suggestNextCode } from '@/lib/codeSuggest'
import { formatDateID, formatDateTimeID, formatQtySummary, roleLabel, todayISO } from '@/lib/format'
import { useAuth } from '@/composables/useAuth'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'
import DateInput from '@/components/DateInput.vue'

interface RecipeLineDraft {
  item_id: string
  qty: number | ''
}

const toast = useToast()
const { isMaster } = useAuth()

const recipes = ref<RecipeRecord[]>([])
const items = ref<Item[]>([])
const loading = ref(true)
const search = ref('')
const typeFilter = ref<'all' | RecipeType>('all')
const statusFilter = ref<'all' | 'pending' | 'processed' | 'cancelled'>('all')
const onlyEdited = ref(false)
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const typeFilterOptions = [
  { value: 'all', label: 'Semua Tipe' },
  { value: 'in', label: 'Resep Barang Masuk' },
  { value: 'out', label: 'Resep Barang Keluar' },
]

const statusFilterOptions = [
  { value: 'all', label: 'Semua Status' },
  { value: 'pending', label: 'Menunggu Proses' },
  { value: 'processed', label: 'Sudah Diproses' },
  { value: 'cancelled', label: 'Dibatalkan' },
]

const createRecipeTypeOptions = [
  { value: 'in', label: 'Resep Barang Masuk (Menambah Stok)' },
  { value: 'out', label: 'Resep Barang Keluar (Mengurangi Stok)' },
]

const editRecipeTypeOptions = [
  { value: 'in', label: 'Resep Barang Masuk' },
  { value: 'out', label: 'Resep Barang Keluar' },
]

const itemSelectOptions = computed(() =>
  items.value.map((it) => ({
    value: it.id,
    label: `${it.kode} — ${it.nama} (${it.ukuran})`,
    sublabel: `Satuan: ${it.satuan}`,
    badge: `Stok ${it.stok} ${it.satuan}`,
  })),
)

function getAvailableRecipeLineOptions(lines: RecipeLineDraft[], rowIdx: number) {
  const takenIds = new Set<string>()
  for (let i = 0; i < lines.length; i += 1) {
    if (i === rowIdx) continue
    const id = lines[i]?.item_id
    if (id) takenIds.add(id)
  }
  return itemSelectOptions.value.filter((opt) => !takenIds.has(String(opt.value)))
}

function getNextUnusedItemId(lines: RecipeLineDraft[]): string {
  const takenIds = new Set(lines.map((l) => l.item_id).filter(Boolean))
  return items.value.find((it) => !takenIds.has(it.id))?.id || ''
}

const canAddCreateLine = computed(
  () => items.value.length > 0 && createForm.lines.length < items.value.length,
)

const canAddEditLine = computed(
  () => items.value.length > 0 && editForm.lines.length < items.value.length,
)

const createCodeConflict = computed<RecipeRecord | null>(() => {
  const key = normalizeCodeKey(createForm.recipe_code)
  if (!key) return null
  return recipes.value.find((r) => normalizeCodeKey(r.recipe_code) === key) || null
})

const createRecommendedCode = computed(() =>
  suggestNextCode(
    recipes.value.map((r) => r.recipe_code),
    createForm.recipe_code,
    createForm.recipe_type === 'out' ? 'RSP-OUT-' : 'RSP-IN-',
    3,
  ),
)

const editCodeConflict = computed<RecipeRecord | null>(() => {
  const key = normalizeCodeKey(editForm.recipe_code)
  if (!key) return null
  return (
    recipes.value.find((r) => r.id !== editTarget.value?.id && normalizeCodeKey(r.recipe_code) === key) ||
    null
  )
})

const editRecommendedCode = computed(() =>
  suggestNextCode(
    recipes.value.filter((r) => r.id !== editTarget.value?.id).map((r) => r.recipe_code),
    editForm.recipe_code,
    editForm.recipe_type === 'out' ? 'RSP-OUT-' : 'RSP-IN-',
    3,
  ),
)

const createModalOpen = ref(false)
const createSaving = ref(false)
const nextAutoOutCode = ref('RSP-OUT-001')
const createForm = reactive({
  recipe_type: 'in' as RecipeType,
  recipe_code: '',
  order_date: todayISO(),
  notes: '',
  lines: [{ item_id: '', qty: '' }] as RecipeLineDraft[],
})

const editModalOpen = ref(false)
const editSaving = ref(false)
const editTarget = ref<RecipeRecord | null>(null)
const editForm = reactive({
  recipe_code: '',
  recipe_type: 'in' as RecipeType,
  order_date: todayISO(),
  notes: '',
  reason: '',
  lines: [{ item_id: '', qty: 1 }] as RecipeLineDraft[],
})

const detailModalOpen = ref(false)
const activeRecipe = ref<RecipeRecord | null>(null)
const processNotes = ref('')
const processing = ref(false)
const returnToDetailOnCancel = ref(false)

const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const confirmAction = ref<{ type: 'cancel' | 'delete'; recipe: RecipeRecord } | null>(null)
const actionLoading = ref(false)

const itemMap = computed(() => new Map(items.value.map((i) => [i.id, i])))
const itemByCodeSizeMap = computed(
  () => new Map(items.value.map((i) => [`${i.kode.toLowerCase()}::${i.ukuran.toLowerCase()}`, i])),
)

function getRecipeItemPhoto(it: { item_id?: string | null; kode_barang: string; ukuran: string }): string {
  if (it.item_id) {
    const byId = itemMap.value.get(it.item_id)
    if (byId?.foto) return byId.foto
  }
  return itemByCodeSizeMap.value.get(`${it.kode_barang.toLowerCase()}::${it.ukuran.toLowerCase()}`)?.foto || ''
}

function openPhotoLightbox(it: { item_id?: string | null; kode_barang: string; nama_barang: string; ukuran: string; satuan: string }) {
  const src = getRecipeItemPhoto(it)
  if (!src) return
  lightbox.value = {
    src,
    title: `${it.nama_barang} (${it.ukuran})`,
    subtitle: `Kode: ${it.kode_barang} • Satuan: ${it.satuan}`,
  }
}

const editedCount = computed(() => recipes.value.filter((r) => r.is_edited).length)

const createTotalSummary = computed(() =>
  formatQtySummary(
    createForm.lines.map((l) => ({
      qty: Number(l.qty) || 0,
      satuan: itemMap.value.get(l.item_id)?.satuan || 'pcs',
    })),
  ),
)

const editTotalSummary = computed(() =>
  formatQtySummary(
    editForm.lines.map((l) => ({
      qty: Number(l.qty) || 0,
      satuan: itemMap.value.get(l.item_id)?.satuan || 'pcs',
    })),
  ),
)

const filteredRecipes = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = recipes.value.filter((r) => {
    if (typeFilter.value !== 'all' && r.recipe_type !== typeFilter.value) return false
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false
    if (onlyEdited.value && !r.is_edited) return false
    if (!q) return true
    return (
      r.recipe_code.toLowerCase().includes(q) ||
      r.notes.toLowerCase().includes(q) ||
      r.created_by_name.toLowerCase().includes(q) ||
      (r.edited_by_name || '').toLowerCase().includes(q) ||
      r.items.some((it) => it.nama_barang.toLowerCase().includes(q) || it.kode_barang.toLowerCase().includes(q))
    )
  })
  return [...list].sort((a, b) => {
    const cmp = (a.order_date || '').localeCompare(b.order_date || '') || (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const currentPage = ref(1)
const pageSize = ref(10)
const paginatedRecipes = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredRecipes.value.slice(start, start + pageSize.value)
})
watch([search, typeFilter, statusFilter, onlyEdited, dateSortDir], () => {
  currentPage.value = 1
})

async function loadAll(silent = false) {
  if (!silent && recipes.value.length === 0) loading.value = true
  try {
    const [recRes, itRes] = await Promise.all([api.recipes.list(), api.items.list()])
    recipes.value = recRes.recipes
    items.value = itRes.items
    if (activeRecipe.value) {
      activeRecipe.value = recipes.value.find((r) => r.id === activeRecipe.value?.id) || null
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat daftar resep.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['recipes', 'items'])

async function openCreateModal(dir: RecipeType = 'in') {
  createForm.recipe_type = dir
  createForm.recipe_code = ''
  createForm.order_date = todayISO()
  createForm.notes = ''
  createForm.lines = [{ item_id: items.value[0]?.id || '', qty: '' }]
  createModalOpen.value = true
  if (dir === 'out') {
    const res = await api.recipes.nextOutCode().catch(() => ({ next_code: 'RSP-OUT-001' }))
    nextAutoOutCode.value = res.next_code
  }
}

watch(
  () => createForm.recipe_type,
  async (val) => {
    if (val === 'out') {
      createForm.recipe_code = ''
      const res = await api.recipes.nextOutCode().catch(() => ({ next_code: 'RSP-OUT-001' }))
      nextAutoOutCode.value = res.next_code
    }
  },
)

function addCreateLine() {
  if (!canAddCreateLine.value) return
  const nextId = getNextUnusedItemId(createForm.lines)
  createForm.lines.push({ item_id: nextId, qty: '' })
}

function removeCreateLine(idx: number) {
  if (createForm.lines.length <= 1) return
  createForm.lines.splice(idx, 1)
}

async function submitCreateRecipe() {
  if (createCodeConflict.value) {
    toast.error(
      `Kode resep "${createForm.recipe_code.trim()}" sudah dipakai. Gunakan rekomendasi "${createRecommendedCode.value}".`,
    )
    return
  }
  const selectedIds = createForm.lines.map((l) => l.item_id).filter(Boolean)
  if (new Set(selectedIds).size !== selectedIds.length) {
    toast.error('Barang yang sama tidak boleh diinput lebih dari satu baris dalam satu resep.')
    return
  }
  const invalidQty = createForm.lines.find((l) => !l.item_id || !Number(l.qty) || Number(l.qty) < 1)
  if (invalidQty) {
    toast.error('Isi jumlah minimal 1 pada setiap baris barang.')
    return
  }
  createSaving.value = true
  try {
    const res = await api.recipes.create({
      recipe_type: createForm.recipe_type,
      recipe_code: createForm.recipe_code.trim() || undefined,
      order_date: createForm.order_date,
      notes: createForm.notes,
      items: createForm.lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
    })
    recipes.value = [res.recipe, ...recipes.value.filter((r) => r.id !== res.recipe.id)]
    createModalOpen.value = false
    markSynced()
    toast.success(`Resep ${res.recipe.recipe_code} berhasil dibuat.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat resep.')
  } finally {
    createSaving.value = false
  }
}

function openEditModal(recipe: RecipeRecord, fromDetail = false) {
  if (recipe.status !== 'pending') {
    toast.error('Hanya resep berstatus Menunggu ACC yang dapat diubah.')
    return
  }
  returnToDetailOnCancel.value = fromDetail
  editTarget.value = recipe
  editForm.recipe_code = recipe.recipe_code
  editForm.recipe_type = recipe.recipe_type
  editForm.order_date = recipe.order_date
  editForm.notes = recipe.notes || ''
  editForm.reason = ''
  editForm.lines =
    recipe.items.length > 0
      ? recipe.items.map((it) => ({
          item_id: it.item_id || items.value[0]?.id || '',
          qty: it.qty,
        }))
      : [{ item_id: items.value[0]?.id || '', qty: 1 }]
  detailModalOpen.value = false
  editModalOpen.value = true
}

function closeEditModal() {
  editModalOpen.value = false
  if (returnToDetailOnCancel.value && activeRecipe.value) {
    detailModalOpen.value = true
  }
  returnToDetailOnCancel.value = false
}

function addEditLine() {
  if (!canAddEditLine.value) return
  const nextId = getNextUnusedItemId(editForm.lines)
  editForm.lines.push({ item_id: nextId, qty: 1 })
}

function removeEditLine(idx: number) {
  if (editForm.lines.length <= 1) return
  editForm.lines.splice(idx, 1)
}

async function submitEditRecipe() {
  if (!editTarget.value) return
  if (isMaster.value && editCodeConflict.value) {
    toast.error(
      `Kode resep "${editForm.recipe_code.trim()}" sudah dipakai. Gunakan rekomendasi "${editRecommendedCode.value}".`,
    )
    return
  }
  const selectedIds = editForm.lines.map((l) => l.item_id).filter(Boolean)
  if (new Set(selectedIds).size !== selectedIds.length) {
    toast.error('Barang yang sama tidak boleh diinput lebih dari satu baris dalam satu resep.')
    return
  }
  editSaving.value = true
  try {
    const res = await api.recipes.update(editTarget.value.id, {
      recipe_code: isMaster.value ? editForm.recipe_code.trim() || undefined : undefined,
      recipe_type: isMaster.value ? editForm.recipe_type : undefined,
      order_date: editForm.order_date,
      notes: editForm.notes,
      reason: editForm.reason,
      items: editForm.lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
    })
    recipes.value = recipes.value.map((r) => (r.id === res.recipe.id ? res.recipe : r))
    editModalOpen.value = false
    activeRecipe.value = res.recipe
    detailModalOpen.value = true
    markSynced()
    toast.success(`Resep ${res.recipe.recipe_code} berhasil diperbarui dan tercatat di riwayat perubahan.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan resep.')
  } finally {
    editSaving.value = false
  }
}

function openDetailModal(recipe: RecipeRecord) {
  activeRecipe.value = recipe
  processNotes.value = recipe.notes || ''
  detailModalOpen.value = true
}

async function handleProcessRecipe() {
  if (!activeRecipe.value) return
  processing.value = true
  try {
    const tanggal = todayISO()
    if (activeRecipe.value.recipe_type === 'in') {
      await api.stockIn.createBatch({
        tanggal,
        source: 'recipe',
        recipe_id: activeRecipe.value.id,
        catatan: processNotes.value,
      })
      toast.success(`Resep ${activeRecipe.value.recipe_code} diterima dan ditambahkan ke stok.`)
    } else {
      await api.stockOut.createBatch({
        tanggal,
        source: 'recipe',
        recipe_id: activeRecipe.value.id,
        catatan: processNotes.value,
      })
      toast.success(`Resep ${activeRecipe.value.recipe_code} diproses dan mengurangi stok.`)
    }
    detailModalOpen.value = false
    await loadAll(true)
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memproses resep.')
  } finally {
    processing.value = false
  }
}

async function runConfirmAction() {
  if (!confirmAction.value) return
  const target = confirmAction.value
  actionLoading.value = true
  try {
    if (target.type === 'cancel') {
      const res = await api.recipes.cancel(target.recipe.id)
      recipes.value = recipes.value.map((r) => (r.id === res.recipe.id ? res.recipe : r))
      if (activeRecipe.value?.id === res.recipe.id) activeRecipe.value = res.recipe
      toast.success(`Resep ${target.recipe.recipe_code} dibatalkan.`)
    } else {
      await api.recipes.delete(target.recipe.id)
      recipes.value = recipes.value.filter((r) => r.id !== target.recipe.id)
      if (activeRecipe.value?.id === target.recipe.id) activeRecipe.value = null
      toast.success(`Resep ${target.recipe.recipe_code} dihapus.`)
    }
    confirmAction.value = null
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memproses aksi resep.')
  } finally {
    actionLoading.value = false
  }
}

function statusBadge(status: string) {
  if (status === 'processed') return 'badge-success'
  if (status === 'cancelled') return 'badge-danger'
  return 'badge-warning'
}

function statusText(status: string) {
  if (status === 'processed') return 'Sudah Di-ACC'
  if (status === 'cancelled') return 'Dibatalkan / Ditolak'
  return 'Menunggu ACC Admin'
}

onMounted(loadAll)
</script>

<template>
  <div class="desktop-table-page">

    <div v-if="editedCount > 0" class="recipe-alert-strip">
      <div style="display: flex; align-items: center; gap: 10px">
        <div class="kpi-icon warning" style="width: 38px; height: 38px">
          <AlertCircle :size="19" />
        </div>
        <div>
          <div class="font-bold" style="color: #78350f; font-size: 14px">
            Tracking Perubahan Resep: {{ editedCount }} Resep Mengalami Perubahan Data
          </div>
          <div class="text-xs" style="color: #92400e">
            {{
              isMaster
                ? 'Klik "Rincian" pada resep bertanda "Ada Perubahan" untuk melihat detail siapa yang mengubah, jam, dan item apa yang diubah.'
                : 'Setiap perubahan yang dilakukan Administrator pada resep akan otomatis ter-tracking dan terlihat oleh Atasan (Master).'
            }}
          </div>
        </div>
      </div>
      <button
        type="button"
        class="btn btn-sm"
        :class="onlyEdited ? 'btn-amber' : 'btn-secondary'"
        @click="onlyEdited = !onlyEdited"
      >
        <History :size="14" />
        {{ onlyEdited ? 'Tampilkan Semua Resep' : `Lihat ${editedCount} Resep Yang Diubah` }}
      </button>
    </div>

    <div v-if="!isMaster" class="alert alert-info">
      <ClipboardList :size="18" style="flex-shrink: 0; margin-top: 1px" />
      <div>
        Daftar resep dikirim oleh <strong>Master (Atasan)</strong>. Sebagai Administrator, Anda dapat
        <strong>mengedit data resep</strong> (jika ada penyesuaian lapangan) sebelum diproses ke stok — seluruh
        perubahan akan otomatis ter-tracking di akun Atasan.
      </div>
    </div>

    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 320px">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            placeholder="Cari kode resep, barang, atau PIC..."
          />
        </div>
        <div style="min-width: 175px">
          <SearchableSelect
            v-model="typeFilter"
            :options="typeFilterOptions"
            size="sm"
            search-placeholder="Cari tipe resep..."
          />
        </div>
        <div style="min-width: 175px">
          <SearchableSelect
            v-model="statusFilter"
            :options="statusFilterOptions"
            size="sm"
            search-placeholder="Cari status..."
          />
        </div>
      </div>

      <div v-if="isMaster" class="toolbar-group">
        <button type="button" class="btn btn-danger-outline" :disabled="items.length === 0" @click="openCreateModal('out')">
          <PackageMinus :size="16" />
          Buat Resep Keluar
        </button>
        <button type="button" class="btn btn-primary" :disabled="items.length === 0" @click="openCreateModal('in')">
          <Plus :size="16" />
          Buat Resep Masuk
        </button>
      </div>
    </div>

    <div class="card table-scroll-card">
      <div class="table-wrap">
        <table v-if="!loading && filteredRecipes.length > 0" class="table precision-table">
          <thead>
            <tr>
              <th class="text-center">Kode Resep</th>
              <th class="text-center">Tipe</th>
              <th
                class="text-center sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan tanggal terbaru' : 'Urutkan tanggal terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  Tanggal Pesan
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th class="text-left">Rincian Barang</th>
              <th class="text-center">Status &amp; Tracking</th>
              <th class="text-center">Pembuat / PIC</th>
              <th class="text-center">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in paginatedRecipes"
              :key="r.id"
              :style="r.is_edited ? 'background: #fffdf5' : ''"
            >
              <td class="text-center">
                <code class="code-chip font-bold">{{ r.recipe_code }}</code>
                <div v-if="r.notes" class="text-xs text-muted" style="margin-top: 3px">{{ r.notes }}</div>
              </td>
              <td class="text-center col-nowrap">
                <span class="badge" :class="r.recipe_type === 'in' ? 'badge-success' : 'badge-danger'">
                  <PackagePlus v-if="r.recipe_type === 'in'" :size="12" />
                  <PackageMinus v-else :size="12" />
                  {{ r.recipe_type === 'in' ? 'Barang Masuk' : 'Barang Keluar' }}
                </span>
              </td>
              <td class="text-center text-sm col-nowrap">{{ formatDateID(r.order_date) }}</td>
              <td class="text-left">
                <div class="font-bold text-sm">{{ r.items.length }} jenis barang</div>
                <div class="text-xs text-muted">
                  {{ r.items.slice(0, 2).map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', ') }}
                  <span v-if="r.items.length > 2"> +{{ r.items.length - 2 }} lainnya</span>
                </div>
              </td>
              <td class="text-center">
                <div style="display: flex; flex-direction: column; align-items: center; gap: 5px">
                  <span class="badge" :class="statusBadge(r.status)">
                    {{ statusText(r.status) }}
                  </span>
                  <span v-if="r.is_edited" class="badge badge-master" style="font-size: 11px">
                    <History :size="11" />
                    Ada Perubahan ({{ r.edit_count }}x)
                  </span>
                  <div v-if="r.is_edited && r.edited_by_name" class="text-xs" style="color: #92400e">
                    Diubah: <strong>{{ r.edited_by_name }}</strong>
                    <span v-if="r.edited_at"> • {{ formatDateTimeID(r.edited_at) }}</span>
                  </div>
                </div>
              </td>
              <td class="text-center text-xs">
                <div class="font-bold">Dibuat: {{ r.created_by_name }}</div>
                <div class="text-muted">{{ formatDateTimeID(r.created_at) }}</div>
                <div v-if="r.processed_by_name" class="text-brand font-semibold" style="margin-top: 3px">
                  Diproses: {{ r.processed_by_name }}
                </div>
              </td>
              <td class="text-center col-nowrap">
                <div class="precision-actions">
                  <button type="button" class="btn btn-secondary btn-sm" @click="openDetailModal(r)">
                    <Eye :size="14" />
                    {{ !isMaster && r.status === 'pending' ? 'Rincian / ACC' : 'Lihat' }}
                  </button>
                  <button
                    v-if="r.status === 'pending'"
                    type="button"
                    class="btn btn-outline-brand btn-sm"
                    title="Edit data resep (ter-tracking di Atasan)"
                    @click="openEditModal(r)"
                  >
                    <Pencil :size="14" />
                    Edit
                  </button>
                  <button
                    v-if="isMaster && r.status === 'pending'"
                    type="button"
                    class="btn btn-warning-outline btn-sm btn-icon"
                    title="Batalkan Resep"
                    @click="confirmAction = { type: 'cancel', recipe: r }"
                  >
                    <Ban :size="14" />
                  </button>
                  <button
                    v-if="isMaster && r.status !== 'processed'"
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus Resep"
                    @click="confirmAction = { type: 'delete', recipe: r }"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat daftar resep...</div>
        <div v-else class="empty-state">
          {{ onlyEdited ? 'Belum ada resep yang mengalami perubahan.' : 'Belum ada resep atasan ditemukan.' }}
        </div>
      </div>
      <PaginationBar
        v-if="!loading && filteredRecipes.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :total="filteredRecipes.length"
        item-label="resep"
      />
    </div>

    <ModalDialog
      :open="createModalOpen"
      :title="createForm.recipe_type === 'in' ? 'Buat Resep Barang Masuk' : 'Buat Resep Barang Keluar'"
      subtitle="Bungkus beberapa barang dan jumlahnya ke dalam satu Kode Resep untuk diproses gudang"
      size="lg"
      :icon="ClipboardList"
      :tone="createForm.recipe_type === 'in' ? 'brand' : 'warning'"
      @close="createModalOpen = false"
    >
      <form id="recipe-create-form" @submit.prevent="submitCreateRecipe">
        <div class="form-grid" style="margin-bottom: 14px">
          <div class="form-group">
            <label class="form-label">Tipe Resep <span class="req">*</span></label>
            <SearchableSelect
              v-model="createForm.recipe_type"
              :options="createRecipeTypeOptions"
              search-placeholder="Cari tipe resep..."
            />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Pesan / Instruksi <span class="req">*</span></label>
            <DateInput v-model="createForm.order_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">
              {{ createForm.recipe_type === 'out' ? 'Kode Resep Keluar (Otomatis)' : 'Kode Resep (opsional)' }}
            </label>
            <template v-if="createForm.recipe_type === 'out'">
              <div
                class="input"
                style="
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  background: #f0faf5;
                  border-color: #b7e4cf;
                  color: #065f46;
                  font-weight: 700;
                "
              >
                <code>{{ nextAutoOutCode }}</code>
                <span class="badge badge-success" style="font-size: 10.5px">Otomatis Sistem</span>
              </div>
              <div class="text-xs text-muted" style="margin-top: 5px">
                Nomor bertambah otomatis, unik, dan tidak pernah digunakan ulang.
              </div>
            </template>
            <template v-else>
              <input
                v-model="createForm.recipe_code"
                type="text"
                class="input"
                :class="{ 'input-code-conflict': Boolean(createCodeConflict) }"
                :placeholder="`Kosongkan untuk otomatis (${createRecommendedCode})`"
              />
              <div v-if="createCodeConflict" class="code-feedback-box danger">
                <div class="code-feedback-head">
                  <AlertCircle :size="14" style="flex-shrink: 0; margin-top: 1px" />
                  <span>
                    Kode resep <strong>{{ createForm.recipe_code.trim() }}</strong> sudah ada ({{
                      createCodeConflict.recipe_type === 'in' ? 'Barang Masuk' : 'Barang Keluar'
                    }}, {{ formatDateID(createCodeConflict.order_date) }}).
                  </span>
                </div>
                <div class="code-suggest-row">
                  <span>Rekomendasi kode tersedia:</span>
                  <button
                    type="button"
                    class="code-suggest-btn"
                    @click="createForm.recipe_code = createRecommendedCode"
                  >
                    <CheckCircle2 :size="13" />
                    Pakai {{ createRecommendedCode }}
                  </button>
                </div>
              </div>
              <div v-else class="code-feedback-box suggest">
                <span>Rekomendasi kode: <strong>{{ createRecommendedCode }}</strong></span>
                <span
                  v-if="
                    Boolean(createForm.recipe_code.trim()) &&
                    normalizeCodeKey(createForm.recipe_code) === normalizeCodeKey(createRecommendedCode)
                  "
                  class="badge badge-success"
                  style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px"
                >
                  <CheckCircle2 :size="12" />
                  Dipakai
                </span>
                <button
                  v-else
                  type="button"
                  class="code-suggest-btn"
                  @click="createForm.recipe_code = createRecommendedCode"
                >
                  Pakai {{ createRecommendedCode }}
                </button>
              </div>
            </template>
          </div>
          <div class="form-group">
            <label class="form-label">Catatan Atasan</label>
            <input
              v-model="createForm.notes"
              type="text"
              class="input"
              placeholder="Mis. Restock dari supplier / kebutuhan proyek"
            />
          </div>
        </div>

        <div class="line-items-box">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
            <span class="font-bold text-sm">Rincian Barang dalam Resep</span>
            <span class="text-xs text-muted">{{ createForm.lines.length }} baris barang</span>
          </div>

          <div v-for="(line, idx) in createForm.lines" :key="idx" class="line-item-row no-price">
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
                <SearchableSelect
                  v-model="line.item_id"
                  :options="getAvailableRecipeLineOptions(createForm.lines, idx)"
                  size="sm"
                  placeholder="-- Pilih barang --"
                  search-placeholder="Cari kode, nama, atau ukuran..."
                  required
                />
              </div>
            </div>
            <div class="form-group">
              <label v-if="idx === 0" class="form-label">Jumlah *</label>
              <div class="input-addon-group">
                <FormattedNumberInput
                  v-model="line.qty"
                  :min="1"
                  allow-empty
                  plain
                  placeholder="Isi jumlah"
                  class="input input-sm num"
                  required
                />
                <span class="input-addon-suffix">{{ itemMap.get(line.item_id)?.satuan || 'pcs' }}</span>
              </div>
            </div>
            <div>
              <button
                type="button"
                class="btn btn-danger-outline btn-icon"
                :disabled="createForm.lines.length <= 1"
                @click="removeCreateLine(idx)"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>

          <div class="add-line-footer-wrap">
            <button
              type="button"
              class="add-line-footer-btn"
              :disabled="!canAddCreateLine"
              @click="addCreateLine"
            >
              <Plus :size="15" />
              {{ canAddCreateLine ? 'Tambah Baris' : 'Semua barang sudah dipilih' }}
            </button>
          </div>

          <div class="summary-total-bar" :class="createForm.recipe_type === 'out' ? 'rose' : ''">
            <span class="font-bold">Total Rincian ({{ createForm.lines.length }} baris)</span>
            <span class="font-bold num">{{ createTotalSummary }}</span>
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="createModalOpen = false">Batal</button>
        <button
          type="submit"
          form="recipe-create-form"
          class="btn btn-primary"
          :disabled="createSaving || Boolean(createCodeConflict)"
        >
          {{ createSaving ? 'Menyimpan...' : 'Simpan Kode Resep' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="editModalOpen"
      :title="editTarget ? `Edit Resep ${editTarget.recipe_code}` : 'Edit Resep'"
      subtitle="Perubahan barang, jumlah, atau tanggal akan langsung tercatat di Tracking Perubahan Atasan"
      size="lg"
      :icon="Pencil"
      accent="amber"
      @close="closeEditModal"
    >
      <form id="recipe-edit-form" @submit.prevent="submitEditRecipe">
        <div class="alert alert-warning">
          <History :size="17" style="flex-shrink: 0; margin-top: 1px" />
          <div>
            <strong>Mode Tracking Aktif:</strong> Nama akun Anda, jam edit, dan rincian item/qty sebelum &rarr; sesudah
            akan tersimpan otomatis di riwayat perubahan resep untuk dilihat oleh <strong>Atasan (Master)</strong>.
          </div>
        </div>

        <div class="form-grid" style="margin-bottom: 14px">
          <div v-if="isMaster" class="form-group">
            <label class="form-label">Kode Resep <span class="req">*</span></label>
            <input
              v-model="editForm.recipe_code"
              type="text"
              class="input"
              :class="{ 'input-code-conflict': Boolean(editCodeConflict) }"
              required
            />
            <div v-if="editCodeConflict" class="code-feedback-box danger">
              <div class="code-feedback-head">
                <AlertCircle :size="14" style="flex-shrink: 0; margin-top: 1px" />
                <span>
                  Kode resep <strong>{{ editForm.recipe_code.trim() }}</strong> sudah dipakai resep lain.
                </span>
              </div>
              <div class="code-suggest-row">
                <span>Rekomendasi kode tersedia:</span>
                <button
                  type="button"
                  class="code-suggest-btn"
                  @click="editForm.recipe_code = editRecommendedCode"
                >
                  <CheckCircle2 :size="13" />
                  Pakai {{ editRecommendedCode }}
                </button>
              </div>
            </div>
          </div>
          <div v-if="isMaster" class="form-group">
            <label class="form-label">Tipe Resep <span class="req">*</span></label>
            <SearchableSelect
              v-model="editForm.recipe_type"
              :options="editRecipeTypeOptions"
              search-placeholder="Cari tipe resep..."
            />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Pesan / Instruksi <span class="req">*</span></label>
            <DateInput v-model="editForm.order_date" required />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan Resep</label>
            <input v-model="editForm.notes" type="text" class="input" placeholder="Catatan tambahan resep" />
          </div>
          <div class="form-group full">
            <label class="form-label">Alasan Perubahan (terlihat di tracking)</label>
            <input
              v-model="editForm.reason"
              type="text"
              class="input"
              placeholder="Mis. Penyesuaian jumlah barang aktual / revisi pengajuan"
            />
          </div>
        </div>

        <div class="line-items-box">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
            <span class="font-bold text-sm">Rincian Barang dalam Resep</span>
            <span class="text-xs text-muted">{{ editForm.lines.length }} baris barang</span>
          </div>

          <div v-for="(line, idx) in editForm.lines" :key="idx" class="line-item-row no-price">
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
                <SearchableSelect
                  v-model="line.item_id"
                  :options="getAvailableRecipeLineOptions(editForm.lines, idx)"
                  size="sm"
                  placeholder="-- Pilih barang --"
                  search-placeholder="Cari kode, nama, atau ukuran..."
                  required
                />
              </div>
            </div>
            <div class="form-group">
              <label v-if="idx === 0" class="form-label">Jumlah *</label>
              <div class="input-addon-group">
                <FormattedNumberInput
                  v-model="line.qty"
                  :min="1"
                  allow-empty
                  plain
                  placeholder="Isi jumlah"
                  class="input input-sm num"
                  required
                />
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

          <div class="add-line-footer-wrap">
            <button
              type="button"
              class="add-line-footer-btn"
              :disabled="!canAddEditLine"
              @click="addEditLine"
            >
              <Plus :size="15" />
              {{ canAddEditLine ? 'Tambah Baris' : 'Semua barang sudah dipilih' }}
            </button>
          </div>

          <div class="summary-total-bar amber">
            <span class="font-bold" style="color: #92400e">Total Setelah Diubah ({{ editForm.lines.length }} baris)</span>
            <span class="font-bold num" style="color: #92400e">{{ editTotalSummary }}</span>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="closeEditModal">Batal</button>
        <button
          type="submit"
          form="recipe-edit-form"
          class="btn btn-amber"
          :disabled="editSaving || (isMaster && Boolean(editCodeConflict))"
        >
          <Pencil :size="15" />
          {{ editSaving ? 'Menyimpan Perubahan...' : 'Simpan Perubahan Resep' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="detailModalOpen"
      :title="activeRecipe ? `Rincian Resep ${activeRecipe.recipe_code}` : 'Rincian Resep'"
      :subtitle="
        activeRecipe
          ? activeRecipe.recipe_type === 'in'
            ? 'Resep Barang Masuk dari Atasan'
            : 'Resep Barang Keluar dari Atasan'
          : ''
      "
      size="lg"
      :icon="ClipboardList"
      :tone="activeRecipe?.recipe_type === 'out' ? 'warning' : 'brand'"
      @close="detailModalOpen = false"
    >
      <div v-if="activeRecipe">
        <div class="summary-strip" style="grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 14px">
          <div>
            <div class="summary-cell-label">Kode Resep</div>
            <div class="summary-cell-val">{{ activeRecipe.recipe_code }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Tanggal Pesan</div>
            <div class="summary-cell-val" style="font-size: 14px">{{ formatDateID(activeRecipe.order_date) }}</div>
          </div>
          <div>
            <div class="summary-cell-label">Status</div>
            <div style="margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap">
              <span class="badge" :class="statusBadge(activeRecipe.status)">
                {{ statusText(activeRecipe.status) }}
              </span>
              <span v-if="activeRecipe.is_edited" class="badge badge-master">
                <History :size="11" />
                Diubah {{ activeRecipe.edit_count }}x
              </span>
            </div>
          </div>
        </div>

        <div v-if="activeRecipe.notes" class="alert alert-info">
          <span><strong>Catatan:</strong> {{ activeRecipe.notes }}</span>
        </div>

        <div class="table-wrap" style="border: 1px solid var(--border); border-radius: 12px; margin-bottom: 16px">
          <table class="table">
            <thead>
              <tr>
                <th style="width: 60px">Foto</th>
                <th>Kode</th>
                <th>Nama Barang</th>
                <th>Ukuran</th>
                <th>Satuan</th>
                <th class="text-right">Jumlah Resep</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="it in activeRecipe.items" :key="it.id">
                <td>
                  <button
                    v-if="getRecipeItemPhoto(it)"
                    type="button"
                    class="thumb-btn thumb-md"
                    title="Klik untuk perbesar foto barang"
                    @click="openPhotoLightbox(it)"
                  >
                    <img :src="getRecipeItemPhoto(it)" :alt="it.nama_barang" />
                  </button>
                  <div v-else class="thumb-empty thumb-md" title="Belum ada foto">
                    <ImageIcon :size="16" />
                  </div>
                </td>
                <td><code>{{ it.kode_barang }}</code></td>
                <td>
                  <div class="font-bold">{{ it.nama_barang }}</div>
                  <div v-if="getRecipeItemPhoto(it)" class="text-xs text-muted">Klik foto untuk perbesar</div>
                </td>
                <td><span class="badge badge-neutral">{{ it.ukuran }}</span></td>
                <td>{{ it.satuan }}</td>
                <td class="text-right num font-bold">{{ it.qty }} {{ it.satuan }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          v-if="activeRecipe.edit_history && activeRecipe.edit_history.length > 0"
          class="section-card payment-theme"
          style="margin-bottom: 16px"
        >
          <div class="section-card-head">
            <h4 class="section-card-title">
              <History :size="16" />
              Riwayat Perubahan Resep (Tracking Atasan)
            </h4>
            <span class="badge badge-master">{{ activeRecipe.edit_history.length }} kali diubah</span>
          </div>
          <div class="section-card-body" style="display: flex; flex-direction: column; gap: 10px">
            <div
              v-for="rev in activeRecipe.edit_history"
              :key="rev.id"
              style="background: #ffffff; border: 1px solid #f2dca6; border-radius: 11px; padding: 12px 14px"
            >
              <div
                style="
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  gap: 10px;
                  flex-wrap: wrap;
                  margin-bottom: 6px;
                "
              >
                <div style="display: flex; align-items: center; gap: 7px">
                  <span class="badge" :class="rev.edited_by_role === 'master' ? 'badge-master' : 'badge-admin'">
                    <UserCog v-if="rev.edited_by_role === 'master'" :size="11" />
                    <ShieldCheck v-else :size="11" />
                    {{ roleLabel(rev.edited_by_role) }}
                  </span>
                  <strong class="text-sm">{{ rev.edited_by_name }}</strong>
                </div>
                <span class="text-xs text-muted num">{{ formatDateTimeID(rev.edited_at) }}</span>
              </div>

              <ul style="margin: 6px 0 0; padding-left: 18px; font-size: 13px; color: var(--text-primary)">
                <li v-for="(chg, cIdx) in rev.changes" :key="cIdx" style="margin-bottom: 3px">{{ chg }}</li>
              </ul>

              <div v-if="rev.reason" class="text-xs" style="margin-top: 7px; color: #92400e">
                <strong>Alasan:</strong> {{ rev.reason }}
              </div>
            </div>
          </div>
        </div>

        <div v-if="!isMaster && activeRecipe.status === 'pending'" class="section-block section-block-order">
          <div class="section-block-header">
            <span class="section-tag order">ACC &amp; Proses ke Stok Gudang (Administrator)</span>
          </div>
          <div class="form-group" style="margin-bottom: 0">
            <label class="form-label">Catatan Pelaksanaan (opsional)</label>
            <input v-model="processNotes" type="text" class="input" placeholder="Opsional — tanggal tercatat otomatis saat ACC" />
          </div>
        </div>
        <div v-else-if="isMaster && activeRecipe.status === 'pending'" class="alert alert-info" style="margin-bottom: 0">
          <span>
            Resep ini berstatus <strong>Menunggu ACC Admin</strong>. Stok gudang belum bertambah/terpotong sebelum
            Administrator melakukan ACC di menu Barang Masuk / Barang Keluar. Anda masih bisa mengedit resep ini.
          </span>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="detailModalOpen = false">Tutup</button>
        <button
          v-if="activeRecipe?.status === 'pending'"
          type="button"
          class="btn btn-amber"
          @click="openEditModal(activeRecipe, true)"
        >
          <Pencil :size="15" />
          Edit Data Resep
        </button>
        <button
          v-if="!isMaster && activeRecipe?.status === 'pending'"
          type="button"
          class="btn btn-primary"
          :disabled="processing"
          @click="handleProcessRecipe"
        >
          <CheckCircle2 :size="16" />
          {{
            processing
              ? 'Memproses...'
              : activeRecipe.recipe_type === 'in'
                ? 'ACC & Tambah ke Stok'
                : 'ACC & Kurangi Stok'
          }}
        </button>
      </template>
    </ModalDialog>

    <PhotoLightbox
      :open="Boolean(lightbox)"
      :src="lightbox?.src || ''"
      :title="lightbox?.title"
      :subtitle="lightbox?.subtitle"
      @close="lightbox = null"
    />

    <ConfirmModal
      :open="Boolean(confirmAction)"
      :title="confirmAction?.type === 'cancel' ? 'Batalkan Resep' : 'Hapus Resep'"
      :message="
        confirmAction
          ? confirmAction.type === 'cancel'
            ? `Batalkan resep '${confirmAction.recipe.recipe_code}'? Resep yang dibatalkan tidak bisa diproses ke stok.`
            : `Hapus permanen resep '${confirmAction.recipe.recipe_code}'?`
          : ''
      "
      :confirm-text="confirmAction?.type === 'cancel' ? 'Ya, Batalkan' : 'Ya, Hapus'"
      :variant="confirmAction?.type === 'cancel' ? 'warning' : 'danger'"
      :loading="actionLoading"
      @confirm="runConfirmAction"
      @close="confirmAction = null"
    />
  </div>
</template>
