<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Image as ImageIcon, MapPin, Save, Tag, Upload } from 'lucide-vue-next'
import type { Item } from '@shared/types'
import { api } from '@/lib/api'
import { useToast } from '@/composables/useToast'
import LocationPicker from '@/components/LocationPicker.vue'

interface ItemDraft {
  harga: number
  foto: string
  saving: boolean
}

const toast = useToast()

const activeTab = ref<'items' | 'store'>('items')
const loading = ref(true)
const items = ref<Item[]>([])
const drafts = reactive<Record<string, ItemDraft>>({})

const storeSaving = ref(false)
const storeForm = reactive({
  store_name: 'Stokruang',
  store_address: '',
  store_phone: '',
  low_stock_threshold: 5,
  latitude: -6.917464 as number | null,
  longitude: 107.619123 as number | null,
})

async function loadAll() {
  loading.value = true
  try {
    const [itemsRes, setRes] = await Promise.all([api.items.list(), api.settings.get()])
    items.value = itemsRes.items
    for (const it of items.value) {
      drafts[it.id] = {
        harga: it.harga,
        foto: it.foto || '',
        saving: false,
      }
    }
    const s = setRes.settings
    storeForm.store_name = s.store_name
    storeForm.store_address = s.store_address
    storeForm.store_phone = s.store_phone
    storeForm.low_stock_threshold = s.low_stock_threshold
    storeForm.latitude = s.latitude
    storeForm.longitude = s.longitude
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat pengaturan.')
  } finally {
    loading.value = false
  }
}

async function handlePhotoUpload(itemId: string, ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !drafts[itemId]) return
  drafts[itemId].saving = true
  try {
    const res = await api.media.upload(file)
    drafts[itemId].foto = res.url
    toast.success(`Foto berhasil diunggah (${res.storage === 'cloudflare-r2' ? 'Cloudflare R2' : 'penyimpanan lokal'}).`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunggah foto.')
  } finally {
    drafts[itemId].saving = false
    input.value = ''
  }
}

async function saveItemPricePhoto(item: Item) {
  const draft = drafts[item.id]
  if (!draft) return
  draft.saving = true
  try {
    const res = await api.items.quickUpdate(item.id, {
      harga: Number(draft.harga),
      foto: draft.foto,
    })
    const idx = items.value.findIndex((x) => x.id === item.id)
    if (idx !== -1) items.value[idx] = res.item
    toast.success(`Harga & foto "${item.nama} (${item.ukuran})" diperbarui.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan barang.')
  } finally {
    draft.saving = false
  }
}

async function saveStoreSettings() {
  storeSaving.value = true
  try {
    await api.settings.update({
      store_name: storeForm.store_name,
      store_address: storeForm.store_address,
      store_phone: storeForm.store_phone,
      low_stock_threshold: Number(storeForm.low_stock_threshold) || 0,
      latitude: storeForm.latitude,
      longitude: storeForm.longitude,
    })
    toast.success('Profil gudang dan lokasi peta berhasil disimpan.')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.')
  } finally {
    storeSaving.value = false
  }
}

onMounted(loadAll)
</script>

<template>
  <div>
    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'items' }" @click="activeTab = 'items'">
        <Tag :size="15" />
        Harga &amp; Foto Barang
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'store' }" @click="activeTab = 'store'">
        <MapPin :size="15" />
        Profil Gudang &amp; Lokasi Peta
      </button>
    </div>

    <div v-if="loading" class="card card-body text-muted">Memuat pengaturan...</div>

    <!-- Tab 1: Ubah Harga & Foto Barang -->
    <section v-else-if="activeTab === 'items'" class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Ubah Harga &amp; Foto Barang</h2>
          <p class="card-subtitle">
            Harga yang telah tercatat di baris pesanan / PO sebelumnya tetap mengikuti harga saat barang dipesan.
          </p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="items.length > 0" class="table">
          <thead>
            <tr>
              <th>Barang &amp; Ukuran</th>
              <th style="width: 170px">Harga Baru (Rp)</th>
              <th>Foto (URL / Unggah)</th>
              <th class="text-right" style="width: 120px">Simpan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.id">
              <td>
                <div class="item-cell">
                  <div class="item-thumb">
                    <img v-if="drafts[item.id]?.foto" :src="drafts[item.id].foto" :alt="item.nama" />
                    <ImageIcon v-else :size="16" />
                  </div>
                  <div>
                    <div class="font-semibold">{{ item.nama }} ({{ item.ukuran }})</div>
                    <div class="text-xs text-muted">{{ item.kode }} • {{ item.satuan }}</div>
                  </div>
                </div>
              </td>
              <td>
                <input
                  v-model.number="drafts[item.id].harga"
                  type="number"
                  min="0"
                  step="1"
                  class="input input-sm num"
                />
              </td>
              <td>
                <div style="display: flex; gap: 6px; align-items: center">
                  <input
                    v-model="drafts[item.id].foto"
                    type="text"
                    class="input input-sm"
                    placeholder="URL gambar atau unggah"
                  />
                  <label class="btn btn-secondary btn-sm" style="cursor: pointer">
                    <Upload :size="14" />
                    <input
                      type="file"
                      accept="image/*"
                      style="display: none"
                      @change="handlePhotoUpload(item.id, $event)"
                    />
                  </label>
                </div>
              </td>
              <td class="text-right">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="drafts[item.id].saving"
                  @click="saveItemPricePhoto(item)"
                >
                  <Save :size="14" />
                  {{ drafts[item.id].saving ? '...' : 'Simpan' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada data barang.</div>
      </div>
    </section>

    <!-- Tab 2: Profil Gudang & Lokasi Peta (Leaflet) -->
    <section v-else class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Profil Gudang / Toko &amp; Titik Lokasi (Leaflet)</h2>
          <p class="card-subtitle">Digunakan pada header dokumen Invoice, Kwitansi, Laporan PDF, dan ambang stok</p>
        </div>
      </div>
      <div class="card-body">
        <form @submit.prevent="saveStoreSettings">
          <div class="form-grid" style="margin-bottom: 16px">
            <div class="form-group">
              <label class="form-label">Nama Usaha / Gudang *</label>
              <input v-model="storeForm.store_name" type="text" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Nomor Telepon</label>
              <input v-model="storeForm.store_phone" type="text" class="input" placeholder="08xx-xxxx-xxxx" />
            </div>
            <div class="form-group">
              <label class="form-label">Alamat Lengkap</label>
              <input v-model="storeForm.store_address" type="text" class="input" />
            </div>
            <div class="form-group">
              <label class="form-label">Ambang Batas Stok Menipis</label>
              <input v-model.number="storeForm.low_stock_threshold" type="number" min="0" step="1" class="input" />
            </div>
            <div class="form-group full">
              <label class="form-label">Pilih Lokasi Gudang di Peta (Klik atau geser pin)</label>
              <LocationPicker
                v-model:latitude="storeForm.latitude"
                v-model:longitude="storeForm.longitude"
                height="300px"
              />
            </div>
          </div>

          <button type="submit" class="btn btn-primary" :disabled="storeSaving">
            <Save :size="16" />
            {{ storeSaving ? 'Menyimpan...' : 'Simpan Profil & Lokasi' }}
          </button>
        </form>
      </div>
    </section>
  </div>
</template>
