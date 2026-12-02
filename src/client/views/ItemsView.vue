<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  FileDown,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-vue-next'
import type { AppSettings, Item } from '@shared/types'
import { api } from '@/lib/api'
import { formatRupiah } from '@/lib/format'
import { downloadStockReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'

const toast = useToast()

const items = ref<Item[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const onlyLowStock = ref(false)
const viewMode = ref<'table' | 'gallery'>('table')

// Create/Edit Modal
const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const uploadingPhoto = ref(false)
const nameInputMode = ref<'select' | 'manual'>('manual')

const form = reactive({
  kode: '',
  nama: '',
  ukuran: '',
  satuan: 'pcs',
  harga: 0,
  foto: '',
  stok_awal: 0,
})

// Delete Confirm Modal
const deleteTarget = ref<Item | null>(null)
const deleting = ref(false)

// Photo Lightbox Modal
const previewItem = ref<Item | null>(null)

const lowStockThreshold = computed(() => settings.value?.low_stock_threshold ?? 5)

const sizeOptions = computed(() => {
  const opts = settings.value?.size_options?.length ? settings.value.size_options : ['S', 'M', 'L', 'XL', 'All Size']
  if (form.ukuran && !opts.includes(form.ukuran)) return [form.ukuran, ...opts]
  return opts
})

const unitOptions = computed(() => {
  const opts = settings.value?.unit_options?.length ? settings.value.unit_options : ['pcs', 'lembar', 'batang', 'dus', 'kg']
  if (form.satuan && !opts.includes(form.satuan)) return [form.satuan, ...opts]
  return opts
})

const itemNameOptions = computed(() => settings.value?.item_name_options || [])

const activeUnit = computed(() => (form.satuan || unitOptions.value[0] || 'pcs').trim())

const estimatedStockValue = computed(
  () => Math.max(0, Number(form.harga) || 0) * Math.max(0, Number(form.stok_awal) || 0),
)

// Auto-ikutkan satuan barang jika nama barang sudah ada di daftar & satuannya terdaftar di Pengaturan
watch(
  () => form.nama,
  (newName) => {
    if (editingId.value || !newName.trim()) return
    const existing = items.value.find((it) => it.nama.trim().toLowerCase() === newName.trim().toLowerCase())
    if (existing && existing.satuan && unitOptions.value.includes(existing.satuan)) {
      form.satuan = existing.satuan
    }
  },
)

const filteredItems = computed(() => {
  const q = search.value.trim().toLowerCase()
  return items.value.filter((it) => {
    if (onlyLowStock.value && it.stok > lowStockThreshold.value) return false
    if (!q) return true
    return (
      it.kode.toLowerCase().includes(q) ||
      it.nama.toLowerCase().includes(q) ||
      it.ukuran.toLowerCase().includes(q) ||
      it.satuan.toLowerCase().includes(q)
    )
  })
})

async function loadData() {
  loading.value = true
  try {
    const [itemsRes, settingsRes] = await Promise.all([api.items.list(), api.settings.get()])
    items.value = itemsRes.items
    settings.value = settingsRes.settings
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat data barang.')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = null
  const hasMasterNames = itemNameOptions.value.length > 0
  nameInputMode.value = hasMasterNames ? 'select' : 'manual'
  form.kode = ''
  form.nama = hasMasterNames ? itemNameOptions.value[0] : ''
  form.ukuran = sizeOptions.value[0] || ''
  form.satuan = unitOptions.value[0] || 'pcs'
  form.harga = 0
  form.foto = ''
  form.stok_awal = 0
  modalOpen.value = true
}

function openEdit(item: Item) {
  editingId.value = item.id
  const inMaster = itemNameOptions.value.some((n) => n.toLowerCase() === item.nama.toLowerCase())
  nameInputMode.value = inMaster ? 'select' : 'manual'
  form.kode = item.kode
  form.nama = item.nama
  form.ukuran = item.ukuran
  form.satuan = item.satuan || unitOptions.value[0] || 'pcs'
  form.harga = item.harga
  form.foto = item.foto || ''
  form.stok_awal = item.stok_awal
  modalOpen.value = true
}

function switchNameMode(mode: 'select' | 'manual') {
  nameInputMode.value = mode
  if (mode === 'select' && itemNameOptions.value.length > 0 && !itemNameOptions.value.includes(form.nama)) {
    form.nama = itemNameOptions.value[0]
  }
}

async function handleFileUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploadingPhoto.value = true
  try {
    const res = await api.media.upload(file)
    form.foto = res.url
    toast.success('Foto barang berhasil diunggah.')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunggah foto.')
  } finally {
    uploadingPhoto.value = false
    input.value = ''
  }
}

async function handleSave() {
  if (!form.nama.trim()) {
    toast.error('Nama barang wajib diisi.')
    return
  }
  if (!form.ukuran.trim()) {
    toast.error('Ukuran wajib dipilih.')
    return
  }
  saving.value = true
  try {
    if (editingId.value) {
      await api.items.update(editingId.value, {
        kode: form.kode,
        nama: form.nama,
        ukuran: form.ukuran,
        satuan: activeUnit.value,
        harga: Number(form.harga),
        foto: form.foto,
      })
      toast.success(`Data barang "${form.nama}" berhasil diperbarui.`)
    } else {
      await api.items.create({
        kode: form.kode,
        nama: form.nama,
        ukuran: form.ukuran,
        satuan: activeUnit.value,
        harga: Number(form.harga),
        foto: form.foto,
        stok_awal: Number(form.stok_awal),
      })
      toast.success(`Barang baru "${form.nama}" (${form.stok_awal} ${activeUnit.value}) berhasil ditambahkan.`)
    }
    modalOpen.value = false
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data barang.')
  } finally {
    saving.value = false
  }
}

async function confirmDelete() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    await api.items.delete(deleteTarget.value.id)
    toast.success(`Barang "${deleteTarget.value.nama}" berhasil dihapus.`)
    deleteTarget.value = null
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus barang.')
  } finally {
    deleting.value = false
  }
}

function exportPdf() {
  downloadStockReportPdf(filteredItems.value, settings.value)
}

onMounted(loadData)
</script>

<template>
  <div>
    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 340px">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            placeholder="Cari kode, nama barang, atau ukuran..."
          />
        </div>
        <label
          style="
            display: inline-flex;
            align-items: center;
            gap: 8px;
            font-size: 13px;
            cursor: pointer;
            font-weight: 600;
            color: var(--text-secondary);
          "
        >
          <input v-model="onlyLowStock" type="checkbox" />
          Stok menipis (&le; {{ lowStockThreshold }})
        </label>
      </div>

      <div class="toolbar-group">
        <div class="tabs" style="margin-bottom: 0">
          <button type="button" class="tab-btn" :class="{ active: viewMode === 'table' }" @click="viewMode = 'table'">
            <List :size="15" />
            Tabel
          </button>
          <button type="button" class="tab-btn" :class="{ active: viewMode === 'gallery' }" @click="viewMode = 'gallery'">
            <LayoutGrid :size="15" />
            Galeri Foto
          </button>
        </div>
        <button type="button" class="btn btn-secondary" :disabled="filteredItems.length === 0" @click="exportPdf">
          <FileDown :size="16" />
          Laporan PDF
        </button>
        <button type="button" class="btn btn-primary" @click="openCreate">
          <Plus :size="16" />
          Tambah Barang
        </button>
      </div>
    </div>

    <!-- Table View -->
    <div v-if="viewMode === 'table'" class="card">
      <div class="table-wrap">
        <table v-if="!loading && filteredItems.length > 0" class="table">
          <thead>
            <tr>
              <th>Foto &amp; Nama Barang</th>
              <th>Kode</th>
              <th>Ukuran</th>
              <th>Satuan</th>
              <th class="text-right">Harga Satuan</th>
              <th class="text-right">Stok Awal</th>
              <th class="text-right">Stok Saat Ini</th>
              <th class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in filteredItems" :key="item.id">
              <td>
                <div class="item-cell">
                  <div
                    class="item-thumb"
                    :class="{ clickable: Boolean(item.foto) }"
                    @click="item.foto ? (previewItem = item) : undefined"
                  >
                    <img v-if="item.foto" :src="item.foto" :alt="item.nama" />
                    <ImageIcon v-else :size="18" />
                  </div>
                  <div>
                    <div class="font-bold">{{ item.nama }}</div>
                    <div class="text-xs text-muted">
                      {{ item.foto ? 'Klik foto untuk perbesar' : 'Belum ada foto' }}
                    </div>
                  </div>
                </div>
              </td>
              <td><code>{{ item.kode }}</code></td>
              <td><span class="badge badge-neutral">{{ item.ukuran }}</span></td>
              <td class="font-semibold">{{ item.satuan }}</td>
              <td class="text-right num font-bold">
                {{ formatRupiah(item.harga) }}<span class="text-xs text-muted font-semibold">/{{ item.satuan }}</span>
              </td>
              <td class="text-right num text-muted">{{ item.stok_awal }} {{ item.satuan }}</td>
              <td class="text-right num">
                <span class="badge" :class="item.stok <= lowStockThreshold ? 'badge-danger' : 'badge-success'">
                  {{ item.stok }} {{ item.satuan }}
                </span>
              </td>
              <td class="text-right">
                <div style="display: inline-flex; gap: 8px">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm btn-icon"
                    title="Edit barang"
                    @click="openEdit(item)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus barang"
                    @click="deleteTarget = item"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat data barang...</div>
        <div v-else class="empty-state">Belum ada barang ditemukan. Klik "Tambah Barang" untuk memulai.</div>
      </div>
    </div>

    <!-- Gallery Photo View (by Item Name) -->
    <div v-else>
      <div v-if="loading" class="card card-body text-muted">Memuat katalog barang...</div>
      <div v-else-if="filteredItems.length === 0" class="card empty-state">Tidak ada barang ditemukan.</div>
      <div v-else class="items-gallery-grid">
        <article v-for="item in filteredItems" :key="item.id" class="item-product-card">
          <div class="item-product-media" @click="item.foto ? (previewItem = item) : openEdit(item)">
            <img v-if="item.foto" :src="item.foto" :alt="item.nama" />
            <div v-else style="display: flex; flex-direction: column; align-items: center; gap: 6px">
              <ImageIcon :size="30" />
              <span class="text-xs">Belum ada foto</span>
            </div>
            <span
              class="badge"
              :class="item.stok <= lowStockThreshold ? 'badge-danger' : 'badge-success'"
              style="position: absolute; top: 10px; right: 10px"
            >
              Stok: {{ item.stok }} {{ item.satuan }}
            </span>
          </div>
          <div class="item-product-body">
            <div>
              <div class="font-bold" style="font-size: 15px">{{ item.nama }}</div>
              <div class="text-xs text-muted" style="margin-top: 3px">
                <code>{{ item.kode }}</code> &bull; Ukuran <strong>{{ item.ukuran }}</strong>
              </div>
            </div>
            <div class="font-bold num text-brand" style="font-size: 16px; margin-top: 4px">
              {{ formatRupiah(item.harga) }} <span class="text-xs text-muted font-semibold">/ {{ item.satuan }}</span>
            </div>
            <div style="display: flex; gap: 8px; margin-top: auto; padding-top: 10px; border-top: 1px solid #f0f1ed">
              <button type="button" class="btn btn-secondary btn-sm" style="flex: 1" @click="openEdit(item)">
                <Pencil :size="14" />
                Ubah
              </button>
              <button
                type="button"
                class="btn btn-danger-outline btn-sm btn-icon"
                title="Hapus"
                @click="deleteTarget = item"
              >
                <Trash2 :size="14" />
              </button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <!-- Create / Edit Item Modal (Compact Photo Strip + Dynamic Units from Settings) -->
    <ModalDialog
      :open="modalOpen"
      :title="editingId ? 'Ubah Data Barang' : 'Tambah Barang Baru'"
      :subtitle="
        editingId
          ? 'Perbarui identitas, ukuran, satuan, harga, atau foto barang'
          : 'Isi identitas, satuan dari pengaturan, harga, stok awal, dan foto barang'
      "
      size="md"
      accent="emerald"
      @close="modalOpen = false"
    >
      <template #icon>
        <Package :size="20" />
      </template>

      <form id="item-form" @submit.prevent="handleSave">
        <!-- Compact Horizontal Photo Upload Strip (No Giant Box, Upload Only) -->
        <div class="photo-upload-card">
          <div class="photo-upload-preview">
            <img v-if="form.foto" :src="form.foto" :alt="form.nama || 'Preview'" />
            <ImageIcon v-else :size="26" />
          </div>

          <div class="photo-upload-meta">
            <div class="photo-upload-title">Foto Barang (Unggah File)</div>
            <div class="photo-upload-desc">
              {{ form.foto ? 'Foto tersimpan dan akan tampil di halaman Data Barang.' : 'Format JPG, PNG, WebP (maks. 5 MB). Opsional.' }}
            </div>
          </div>

          <div class="photo-upload-actions">
            <label class="btn btn-outline-brand btn-sm" style="cursor: pointer">
              <Upload :size="14" />
              {{ uploadingPhoto ? 'Mengunggah...' : form.foto ? 'Ganti Foto' : 'Unggah Foto' }}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                style="display: none"
                :disabled="uploadingPhoto"
                @change="handleFileUpload"
              />
            </label>
            <button
              v-if="form.foto"
              type="button"
              class="btn btn-danger-outline btn-sm btn-icon"
              title="Hapus foto"
              @click="form.foto = ''"
            >
              <Trash2 :size="14" />
            </button>
          </div>
        </div>

        <!-- Identitas Barang -->
        <h4 class="modal-section-heading">Identitas Barang</h4>

        <div class="form-group">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
            <label class="form-label">Nama Barang <span class="req">*</span></label>
            <div class="segmented-toggle">
              <button
                type="button"
                class="segmented-btn"
                :class="{ active: nameInputMode === 'select' }"
                :disabled="itemNameOptions.length === 0"
                :title="itemNameOptions.length === 0 ? 'Tambahkan master nama barang di Pengaturan' : ''"
                @click="switchNameMode('select')"
              >
                Dari Pengaturan
              </button>
              <button
                type="button"
                class="segmented-btn"
                :class="{ active: nameInputMode === 'manual' }"
                @click="switchNameMode('manual')"
              >
                Isi Manual
              </button>
            </div>
          </div>

          <select
            v-if="nameInputMode === 'select' && itemNameOptions.length > 0"
            v-model="form.nama"
            class="select"
            required
          >
            <option value="" disabled>-- Pilih nama barang dari pengaturan --</option>
            <option v-for="n in itemNameOptions" :key="n" :value="n">{{ n }}</option>
          </select>
          <input
            v-else
            v-model="form.nama"
            type="text"
            class="input"
            placeholder="Mis. Plat Hitam / Kaos Katun Combed"
            required
          />
        </div>

        <div class="form-grid" style="margin-bottom: 8px">
          <div class="form-group">
            <label class="form-label">Kode Barang <span class="req">*</span></label>
            <input v-model="form.kode" type="text" class="input" placeholder="Mis. PLT-001" required />
          </div>
          <div class="form-group">
            <div style="display: flex; align-items: center; justify-content: space-between">
              <label class="form-label">Ukuran <span class="req">*</span></label>
              <RouterLink
                to="/pengaturan"
                class="text-xs text-brand font-bold"
                style="display: inline-flex; align-items: center; gap: 4px"
                @click="modalOpen = false"
              >
                <Settings :size="12" />
                Kelola Ukuran
              </RouterLink>
            </div>
            <select v-model="form.ukuran" class="select" required>
              <option value="" disabled>-- Pilih ukuran --</option>
              <option v-for="sz in sizeOptions" :key="sz" :value="sz">{{ sz }}</option>
            </select>
          </div>
        </div>

        <div class="form-hint" style="margin-bottom: 18px">
          <Info :size="13" />
          Kombinasi kode dan ukuran harus unik.
        </div>

        <!-- Harga & Stok (Satuan mengikuti Pengaturan) -->
        <h4 class="modal-section-heading">Satuan, Harga &amp; Stok</h4>

        <div :class="editingId ? 'form-grid' : 'form-grid-3'">
          <div class="form-group">
            <div style="display: flex; align-items: center; justify-content: space-between">
              <label class="form-label">Satuan <span class="req">*</span></label>
              <RouterLink
                to="/pengaturan"
                class="text-xs text-brand font-bold"
                style="display: inline-flex; align-items: center; gap: 4px"
                @click="modalOpen = false"
              >
                <Settings :size="12" />
                Atur
              </RouterLink>
            </div>
            <select v-model="form.satuan" class="select" required>
              <option v-for="u in unitOptions" :key="u" :value="u">{{ u }}</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Harga Satuan <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <span class="input-addon left">Rp</span>
              <input v-model.number="form.harga" type="number" min="0" step="1" class="num" required />
              <span class="input-addon">/{{ activeUnit }}</span>
            </div>
          </div>

          <div v-if="!editingId" class="form-group">
            <label class="form-label">Stok Awal <span class="req">*</span></label>
            <div class="input-addon-wrap">
              <input v-model.number="form.stok_awal" type="number" min="0" step="1" class="num" required />
              <span class="input-addon">{{ activeUnit }}</span>
            </div>
          </div>
        </div>

        <!-- Live Preview Satuan & Nilai -->
        <div class="unit-live-preview">
          <div>
            <strong>{{ form.nama || 'Barang Baru' }}</strong>
            <span v-if="form.ukuran"> ({{ form.ukuran }})</span>
            <span v-if="!editingId"> &bull; Stok awal: <strong class="num">{{ Number(form.stok_awal) || 0 }} {{ activeUnit }}</strong></span>
          </div>
          <div class="num font-bold">
            {{ formatRupiah(Number(form.harga) || 0) }} / {{ activeUnit }}
            <span v-if="!editingId && estimatedStockValue > 0" class="text-xs" style="opacity: 0.85">
              (Total {{ formatRupiah(estimatedStockValue) }})
            </span>
          </div>
        </div>

        <div class="alert alert-info" style="margin-top: 12px; margin-bottom: 0">
          <Info :size="15" style="flex-shrink: 0; margin-top: 2px" />
          <span>Perubahan harga hanya berlaku untuk pesanan / PO baru. Penyesuaian stok berikutnya lewat Barang Masuk, Keluar, atau SO.</span>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button type="submit" form="item-form" class="btn btn-primary" :disabled="saving || uploadingPhoto">
          {{ saving ? 'Menyimpan...' : 'Simpan Barang' }}
        </button>
      </template>
    </ModalDialog>

    <!-- Photo Preview Modal -->
    <ModalDialog
      :open="Boolean(previewItem)"
      :title="previewItem ? `${previewItem.nama} (${previewItem.ukuran})` : 'Foto Barang'"
      :subtitle="previewItem ? `Kode: ${previewItem.kode} • ${formatRupiah(previewItem.harga)} / ${previewItem.satuan}` : ''"
      size="md"
      accent="brand"
      @close="previewItem = null"
    >
      <template #icon>
        <ImageIcon :size="18" />
      </template>
      <div v-if="previewItem?.foto" style="text-align: center">
        <img
          :src="previewItem.foto"
          :alt="previewItem.nama"
          style="max-width: 100%; max-height: 60vh; border-radius: 14px; object-fit: contain; border: 1px solid var(--border)"
        />
      </div>
    </ModalDialog>

    <!-- Custom Delete Confirmation Modal -->
    <ConfirmModal
      :open="Boolean(deleteTarget)"
      title="Hapus Data Barang"
      :message="
        deleteTarget
          ? `Anda yakin ingin menghapus barang '${deleteTarget.nama} (${deleteTarget.ukuran})' [${deleteTarget.kode}]? Tindakan ini tidak dapat dibatalkan.`
          : ''
      "
      confirm-text="Ya, Hapus Barang"
      variant="danger"
      :loading="deleting"
      @confirm="confirmDelete"
      @close="deleteTarget = null"
    />
  </div>
</template>
