<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { FileDown, Image as ImageIcon, Pencil, Plus, Search, Trash2, Upload } from 'lucide-vue-next'
import type { AppSettings, Item } from '@shared/types'
import { api } from '@/lib/api'
import { formatRupiah } from '@/lib/format'
import { downloadStockReportPdf } from '@/lib/pdf'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'

const toast = useToast()

const items = ref<Item[]>([])
const settings = ref<AppSettings | null>(null)
const loading = ref(true)
const search = ref('')
const onlyLowStock = ref(false)

const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const uploadingPhoto = ref(false)

const form = reactive({
  kode: '',
  nama: '',
  ukuran: '',
  satuan: 'pcs',
  harga: 0,
  foto: '',
  stok_awal: 0,
})

const lowStockThreshold = computed(() => settings.value?.low_stock_threshold ?? 5)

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
  form.kode = ''
  form.nama = ''
  form.ukuran = ''
  form.satuan = 'pcs'
  form.harga = 0
  form.foto = ''
  form.stok_awal = 0
  modalOpen.value = true
}

function openEdit(item: Item) {
  editingId.value = item.id
  form.kode = item.kode
  form.nama = item.nama
  form.ukuran = item.ukuran
  form.satuan = item.satuan
  form.harga = item.harga
  form.foto = item.foto || ''
  form.stok_awal = item.stok_awal
  modalOpen.value = true
}

async function handleFileUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploadingPhoto.value = true
  try {
    const res = await api.media.upload(file)
    form.foto = res.url
    toast.success(`Foto berhasil diunggah (${res.storage === 'cloudflare-r2' ? 'Cloudflare R2' : 'penyimpanan lokal'}).`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunggah foto.')
  } finally {
    uploadingPhoto.value = false
    input.value = ''
  }
}

async function handleSave() {
  saving.value = true
  try {
    if (editingId.value) {
      await api.items.update(editingId.value, {
        kode: form.kode,
        nama: form.nama,
        ukuran: form.ukuran,
        satuan: form.satuan,
        harga: Number(form.harga),
        foto: form.foto,
      })
      toast.success('Data barang berhasil diperbarui.')
    } else {
      await api.items.create({
        kode: form.kode,
        nama: form.nama,
        ukuran: form.ukuran,
        satuan: form.satuan,
        harga: Number(form.harga),
        foto: form.foto,
        stok_awal: Number(form.stok_awal),
      })
      toast.success('Barang baru berhasil ditambahkan.')
    }
    modalOpen.value = false
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data barang.')
  } finally {
    saving.value = false
  }
}

async function handleDelete(item: Item) {
  if (!window.confirm(`Hapus barang "${item.nama} (${item.ukuran})" [${item.kode}]?`)) return
  try {
    await api.items.delete(item.id)
    toast.success('Barang berhasil dihapus.')
    await loadData()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus barang.')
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
            placeholder="Cari kode, nama, atau ukuran..."
          />
        </div>
        <label style="display: inline-flex; align-items: center; gap: 7px; font-size: 13px; cursor: pointer">
          <input v-model="onlyLowStock" type="checkbox" />
          Hanya stok menipis (&le; {{ lowStockThreshold }})
        </label>
      </div>

      <div class="toolbar-group">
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

    <div class="card">
      <div class="table-wrap">
        <table v-if="!loading && filteredItems.length > 0" class="table">
          <thead>
            <tr>
              <th>Barang</th>
              <th>Kode</th>
              <th>Ukuran</th>
              <th>Satuan</th>
              <th class="text-right">Harga</th>
              <th class="text-right">Stok Awal</th>
              <th class="text-right">Stok Saat Ini</th>
              <th class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in filteredItems" :key="item.id">
              <td>
                <div class="item-cell">
                  <div class="item-thumb">
                    <img v-if="item.foto" :src="item.foto" :alt="item.nama" />
                    <ImageIcon v-else :size="16" />
                  </div>
                  <div class="font-semibold">{{ item.nama }}</div>
                </div>
              </td>
              <td><code>{{ item.kode }}</code></td>
              <td><span class="badge badge-neutral">{{ item.ukuran }}</span></td>
              <td>{{ item.satuan }}</td>
              <td class="text-right num font-semibold">{{ formatRupiah(item.harga) }}</td>
              <td class="text-right num text-muted">{{ item.stok_awal }}</td>
              <td class="text-right num">
                <span class="badge" :class="item.stok <= lowStockThreshold ? 'badge-danger' : 'badge-success'">
                  {{ item.stok }} {{ item.satuan }}
                </span>
              </td>
              <td class="text-right">
                <div style="display: inline-flex; gap: 6px">
                  <button type="button" class="btn btn-secondary btn-sm" title="Edit" @click="openEdit(item)">
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm"
                    title="Hapus"
                    @click="handleDelete(item)"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat data barang...</div>
        <div v-else class="empty-state">Tidak ada barang ditemukan.</div>
      </div>
    </div>

    <ModalDialog
      :open="modalOpen"
      :title="editingId ? 'Ubah Data Barang' : 'Tambah Barang Baru'"
      @close="modalOpen = false"
    >
      <form id="item-form" @submit.prevent="handleSave">
        <div class="alert alert-info" style="margin-bottom: 14px">
          Kombinasi <strong>Kode</strong> dan <strong>Ukuran</strong> harus unik. Perubahan harga tidak akan mengubah
          harga pada baris pesanan / PO yang sudah tercatat sebelumnya.
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Kode Barang *</label>
            <input v-model="form.kode" type="text" class="input" placeholder="Mis. KS-001" required />
          </div>
          <div class="form-group">
            <label class="form-label">Ukuran *</label>
            <input v-model="form.ukuran" type="text" class="input" placeholder="Mis. S, M, L, XL, All size" required />
          </div>
          <div class="form-group full">
            <label class="form-label">Nama Barang *</label>
            <input v-model="form.nama" type="text" class="input" placeholder="Mis. Kaos Katun Combed" required />
          </div>
          <div class="form-group">
            <label class="form-label">Satuan *</label>
            <input v-model="form.satuan" type="text" class="input" placeholder="pcs / pasang / dus" required />
          </div>
          <div class="form-group">
            <label class="form-label">Harga Satuan (Rp) *</label>
            <input v-model.number="form.harga" type="number" min="0" step="1" class="input" required />
          </div>
          <div v-if="!editingId" class="form-group full">
            <label class="form-label">Stok Awal *</label>
            <input v-model.number="form.stok_awal" type="number" min="0" step="1" class="input" required />
            <span class="form-hint">Untuk penyesuaian stok selanjutnya gunakan Barang Masuk, Keluar, atau Stock Opname.</span>
          </div>
          <div class="form-group full">
            <label class="form-label">Foto Barang (URL atau Upload)</label>
            <div style="display: flex; gap: 8px; align-items: center">
              <input v-model="form.foto" type="text" class="input" placeholder="https://... atau unggah gambar" />
              <label class="btn btn-secondary" style="cursor: pointer; flex-shrink: 0">
                <Upload :size="15" />
                {{ uploadingPhoto ? 'Mengunggah...' : 'Unggah' }}
                <input
                  type="file"
                  accept="image/*"
                  style="display: none"
                  :disabled="uploadingPhoto"
                  @change="handleFileUpload"
                />
              </label>
            </div>
            <div v-if="form.foto" style="margin-top: 8px; display: flex; align-items: center; gap: 10px">
              <img
                :src="form.foto"
                alt="Preview"
                style="width: 64px; height: 64px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border)"
              />
              <button type="button" class="btn btn-ghost btn-sm" @click="form.foto = ''">Hapus Foto</button>
            </div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="modalOpen = false">Batal</button>
        <button type="submit" form="item-form" class="btn btn-primary" :disabled="saving">
          {{ saving ? 'Menyimpan...' : 'Simpan Barang' }}
        </button>
      </template>
    </ModalDialog>
  </div>
</template>
