<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  Building2,
  CheckCircle2,
  Image as ImageIcon,
  Layers,
  Package,
  Plus,
  RotateCcw,
  Ruler,
  Save,
  Scale,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UserX,
  Warehouse,
} from 'lucide-vue-next'
import type { Item, UserProfile, UserRole } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateTimeID, roleLabel } from '@/lib/format'
import { useAuth } from '@/composables/useAuth'
import { resizeLogoToDataUrl, useBranding } from '@/composables/useBranding'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import FormattedNumberInput from '@/components/FormattedNumberInput.vue'

interface ItemDraft {
  harga: number
  foto: string
  saving: boolean
}

const { state: authState, isMaster } = useAuth()
const { applyBranding } = useBranding()
const toast = useToast()

const activeTab = ref<'branding' | 'master-data' | 'items' | 'users'>('master-data')
const logoProcessing = ref(false)
const loading = ref(true)
const items = ref<Item[]>([])
const users = ref<UserProfile[]>([])
const drafts = reactive<Record<string, ItemDraft>>({})
const brokenFotoIds = reactive<Record<string, boolean>>({})
const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const roleSelectOptions = [
  {
    value: 'administrator',
    label: 'Administrator',
    sublabel: 'Operasional Gudang, Stok, PO, SO',
  },
  {
    value: 'master',
    label: 'Master / Atasan',
    sublabel: 'Akses Penuh, Buat Resep & Kelola Akun',
  },
]

const itemSearch = ref('')
const sizeFilter = ref('')
const nameFilter = ref('')
const unitFilter = ref('')

const storeSaving = ref(false)
const storeForm = reactive({
  store_name: 'Stokruang',
  store_logo: '',
  store_tagline: 'Inventori & Pesanan',
  store_address: '',
  store_phone: '',
  low_stock_threshold: 5,
  latitude: -6.917464 as number | null,
  longitude: 107.619123 as number | null,
  size_options: [] as string[],
  unit_options: [] as string[],
  item_name_options: [] as string[],
})

const newSizeInput = ref('')
const newUnitInput = ref('')
const newItemNameInput = ref('')

const userModalOpen = ref(false)
const userSaving = ref(false)
const userForm = reactive({
  name: '',
  email: '',
  password: '',
  role: 'administrator' as UserRole,
})

const deleteUserTarget = ref<UserProfile | null>(null)
const deletingUser = ref(false)
const toggleUserTarget = ref<UserProfile | null>(null)
const togglingUser = ref(false)

const filteredSizes = computed(() => {
  const q = sizeFilter.value.trim().toLowerCase()
  return storeForm.size_options
    .map((val, idx) => ({ val, idx }))
    .filter((x) => !q || x.val.toLowerCase().includes(q))
})

const filteredNames = computed(() => {
  const q = nameFilter.value.trim().toLowerCase()
  return storeForm.item_name_options
    .map((val, idx) => ({ val, idx }))
    .filter((x) => !q || x.val.toLowerCase().includes(q))
})

const filteredUnits = computed(() => {
  const q = unitFilter.value.trim().toLowerCase()
  return storeForm.unit_options
    .map((val, idx) => ({ val, idx }))
    .filter((x) => !q || x.val.toLowerCase().includes(q))
})

const filteredItems = computed(() => {
  const q = itemSearch.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter(
    (it) =>
      it.nama.toLowerCase().includes(q) ||
      it.kode.toLowerCase().includes(q) ||
      it.ukuran.toLowerCase().includes(q) ||
      it.satuan.toLowerCase().includes(q),
  )
})

const activeUsersCount = computed(() => users.value.filter((u) => u.is_active !== false).length)
const inactiveUsersCount = computed(() => users.value.filter((u) => u.is_active === false).length)

const itemsPage = ref(1)
const itemsPageSize = ref(10)
const usersPage = ref(1)
const usersPageSize = ref(10)

const paginatedItems = computed(() => {
  const start = (itemsPage.value - 1) * itemsPageSize.value
  return filteredItems.value.slice(start, start + itemsPageSize.value)
})
const paginatedUsers = computed(() => {
  const start = (usersPage.value - 1) * usersPageSize.value
  return users.value.slice(start, start + usersPageSize.value)
})

watch(itemSearch, () => {
  itemsPage.value = 1
})

function isDraftDirty(item: Item): boolean {
  const d = drafts[item.id]
  if (!d) return false
  return Number(d.harga) !== item.harga || (d.foto || '') !== (item.foto || '')
}

function userInitials(name: string): string {
  return (name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() || '')
    .join('')
}

async function loadAll(silent = false) {
  if (!silent && items.value.length === 0) loading.value = true
  try {
    const [itemsRes, setRes] = await Promise.all([api.items.list(), api.settings.get()])
    items.value = itemsRes.items
    for (const k of Object.keys(brokenFotoIds)) delete brokenFotoIds[k]
    for (const it of items.value) {
      drafts[it.id] = {
        harga: it.harga,
        foto: it.foto || '',
        saving: false,
      }
    }
    const s = setRes.settings
    storeForm.store_name = s.store_name || 'Stokruang'
    storeForm.store_logo = s.store_logo || ''
    storeForm.store_tagline = s.store_tagline || 'Inventori & Pesanan'
    storeForm.store_address = s.store_address
    storeForm.store_phone = s.store_phone
    storeForm.low_stock_threshold = s.low_stock_threshold
    storeForm.latitude = s.latitude
    storeForm.longitude = s.longitude
    storeForm.size_options = [...(s.size_options || [])]
    storeForm.unit_options = [...(s.unit_options || [])]
    storeForm.item_name_options = [...(s.item_name_options || [])]

    if (isMaster.value) {
      const uRes = await api.users.list().catch(() => ({ users: [] as UserProfile[] }))
      users.value = uRes.users
    }
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat pengaturan.')
  } finally {
    loading.value = false
  }
}

async function addChip(target: 'size' | 'unit' | 'name') {
  const raw =
    target === 'size'
      ? newSizeInput.value.trim()
      : target === 'unit'
        ? newUnitInput.value.trim()
        : newItemNameInput.value.trim()
  if (!raw) return
  const list =
    target === 'size'
      ? storeForm.size_options
      : target === 'unit'
        ? storeForm.unit_options
        : storeForm.item_name_options
  if (list.some((x) => x.toLowerCase() === raw.toLowerCase())) {
    toast.info(`"${raw}" sudah ada di daftar.`)
    return
  }
  list.push(raw)
  if (target === 'size') newSizeInput.value = ''
  if (target === 'unit') newUnitInput.value = ''
  if (target === 'name') newItemNameInput.value = ''

  const label = target === 'size' ? 'Ukuran' : target === 'unit' ? 'Satuan' : 'Nama barang'
  await saveStoreAndMasterSettings(`${label} "${raw}" ditambahkan & langsung tersimpan.`)
}

async function removeChip(target: 'size' | 'unit' | 'name', idx: number) {
  const list =
    target === 'size'
      ? storeForm.size_options
      : target === 'unit'
        ? storeForm.unit_options
        : storeForm.item_name_options
  const removed = list[idx]
  list.splice(idx, 1)
  const label = target === 'size' ? 'Ukuran' : target === 'unit' ? 'Satuan' : 'Nama barang'
  await saveStoreAndMasterSettings(`${label} "${removed}" dihapus & pengaturan tersimpan.`)
}

async function handleBrandLogoUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  logoProcessing.value = true
  try {
    storeForm.store_logo = await resizeLogoToDataUrl(file, 256)
    toast.info('Pratinjau logo siap. Klik "Simpan Profil Web" untuk menerapkan.')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memproses file logo.')
  } finally {
    logoProcessing.value = false
    input.value = ''
  }
}

async function resetBrandLogo() {
  storeForm.store_logo = ''
  await saveStoreAndMasterSettings('Logo web dikembalikan ke ikon bawaan.')
}

async function saveStoreAndMasterSettings(message = 'Pengaturan berhasil disimpan.') {
  storeSaving.value = true
  try {
    const res = await api.settings.update({
      store_name: storeForm.store_name,
      store_logo: storeForm.store_logo,
      store_tagline: storeForm.store_tagline,
      store_address: storeForm.store_address,
      store_phone: storeForm.store_phone,
      low_stock_threshold: Number(storeForm.low_stock_threshold) || 0,
      latitude: storeForm.latitude,
      longitude: storeForm.longitude,
      size_options: storeForm.size_options,
      unit_options: storeForm.unit_options,
      item_name_options: storeForm.item_name_options,
    })
    storeForm.store_name = res.settings.store_name
    storeForm.store_logo = res.settings.store_logo || ''
    storeForm.store_tagline = res.settings.store_tagline || 'Inventori & Pesanan'
    storeForm.size_options = [...res.settings.size_options]
    storeForm.unit_options = [...res.settings.unit_options]
    storeForm.item_name_options = [...res.settings.item_name_options]
    applyBranding({
      store_name: res.settings.store_name,
      store_logo: res.settings.store_logo || '',
      store_tagline: res.settings.store_tagline || 'Inventori & Pesanan',
    })
    toast.success(message)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.')
  } finally {
    storeSaving.value = false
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
    delete brokenFotoIds[itemId]
    toast.success('Foto berhasil diunggah. Klik Simpan untuk menerapkan.')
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

function openCreateUser() {
  userForm.name = ''
  userForm.email = ''
  userForm.password = ''
  userForm.role = 'administrator'
  userModalOpen.value = true
}

async function submitCreateUser() {
  userSaving.value = true
  try {
    await api.users.create({
      name: userForm.name,
      email: userForm.email,
      password: userForm.password,
      role: userForm.role,
    })
    userModalOpen.value = false
    toast.success(`Akun ${userForm.role === 'master' ? 'Master' : 'Administrator'} "${userForm.name}" berhasil dibuat!`)
    const uRes = await api.users.list()
    users.value = uRes.users
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat akun baru.')
  } finally {
    userSaving.value = false
  }
}

async function confirmDeleteUser() {
  if (!deleteUserTarget.value) return
  deletingUser.value = true
  try {
    await api.users.delete(deleteUserTarget.value.id)
    toast.success(`Akun "${deleteUserTarget.value.name}" berhasil dihapus.`)
    deleteUserTarget.value = null
    const uRes = await api.users.list()
    users.value = uRes.users
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus akun.')
  } finally {
    deletingUser.value = false
  }
}

async function confirmToggleUserStatus() {
  if (!toggleUserTarget.value) return
  togglingUser.value = true
  try {
    const nextActive = toggleUserTarget.value.is_active === false
    await api.users.update(toggleUserTarget.value.id, { is_active: nextActive })
    toast.success(
      nextActive
        ? `Akun "${toggleUserTarget.value.name}" diaktifkan kembali.`
        : `Akun "${toggleUserTarget.value.name}" dinonaktifkan dan tidak bisa login.`,
    )
    toggleUserTarget.value = null
    const uRes = await api.users.list()
    users.value = uRes.users
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah status akun.')
  } finally {
    togglingUser.value = false
  }
}

useSyncOnActivate(() => loadAll(true), ['settings', 'items', 'users'])
onMounted(() => loadAll(false))
</script>

<template>
  <div :class="{ 'desktop-table-page': activeTab === 'items' || activeTab === 'users' }">
    <div class="tabs settings-tabs-scroll">
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'master-data' }"
        @click="activeTab = 'master-data'"
      >
        <Layers :size="15" />
        Master Ukuran, Nama &amp; Satuan
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'items' }" @click="activeTab = 'items'">
        <Tag :size="15" />
        Harga &amp; Foto Barang ({{ items.length }})
      </button>
      <button
        v-if="isMaster"
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'branding' }"
        @click="activeTab = 'branding'"
      >
        <Building2 :size="15" />
        Profil &amp; Logo Web
        <span class="nav-pill-tag" style="margin-left: 2px">Master</span>
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'users' }" @click="activeTab = 'users'">
        <Users :size="15" />
        Manajemen Akun
        <span v-if="isMaster" class="nav-pill-tag" style="margin-left: 2px">Master</span>
      </button>
    </div>

    <div v-if="loading" class="card card-body text-muted">Memuat pengaturan...</div>

    <section v-else-if="activeTab === 'branding' && isMaster" class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <UserCog :size="18" style="color: #d97706" />
            Profil &amp; Logo Perusahaan (Tampilan Web)
          </h2>
          <p class="card-subtitle">
            Mengganti logo &amp; nama profil web pada Sidebar, Halaman Login, Tab Browser, dan Kop PDF. Layar loading &amp; footer tetap menggunakan logo DaySheet.id.
          </p>
        </div>
      </div>

      <div class="card-body">
        <div class="branding-settings-grid">
          <form
            class="branding-form-col"
            @submit.prevent="saveStoreAndMasterSettings('Profil & logo perusahaan berhasil diperbarui!')"
          >
            <div class="branding-upload-box">
              <div class="branding-logo-preview" :class="{ 'has-img': Boolean(storeForm.store_logo) }">
                <img v-if="storeForm.store_logo" :src="storeForm.store_logo" :alt="storeForm.store_name" />
                <Warehouse v-else :size="30" />
              </div>
              <div style="flex: 1; min-width: 0">
                <div class="font-bold" style="font-size: 14px; margin-bottom: 4px">Logo Perusahaan / Toko</div>
                <p class="text-xs text-muted" style="margin: 0 0 10px; line-height: 1.45">
                  Gunakan PNG transparan, JPG, atau WebP (rasio persegi disarankan, maks. 5 MB).
                </p>
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <label class="btn btn-primary btn-sm" style="cursor: pointer">
                    <Upload :size="14" />
                    {{ logoProcessing ? 'Memproses...' : storeForm.store_logo ? 'Ganti Logo' : 'Unggah Logo' }}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                      style="display: none"
                      @change="handleBrandLogoUpload"
                    />
                  </label>
                  <button
                    v-if="storeForm.store_logo"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="storeSaving"
                    @click="resetBrandLogo"
                  >
                    <RotateCcw :size="14" />
                    Reset Default
                  </button>
                </div>
              </div>
            </div>

            <div class="form-grid" style="margin-top: 16px">
              <div class="form-group">
                <label class="form-label">Nama Profil Web / Perusahaan <span class="req">*</span></label>
                <input
                  v-model="storeForm.store_name"
                  type="text"
                  class="input"
                  placeholder="Mis. Stokruang / PT Maju Jaya"
                  required
                />
              </div>
              <div class="form-group">
                <label class="form-label">Subjudul / Tagline Sidebar</label>
                <input
                  v-model="storeForm.store_tagline"
                  type="text"
                  class="input"
                  placeholder="Mis. Inventori & Pesanan"
                />
              </div>
              <div class="form-group">
                <label class="form-label">Nomor Telepon (Kop PDF)</label>
                <input v-model="storeForm.store_phone" type="text" class="input" placeholder="0812-xxxx-xxxx" />
              </div>
              <div class="form-group">
                <label class="form-label">Batas Peringatan Stok Menipis</label>
                <FormattedNumberInput v-model="storeForm.low_stock_threshold" :min="0" class="input num" />
              </div>
              <div class="form-group full">
                <label class="form-label">Alamat Perusahaan / Gudang (Kop Invoice &amp; Laporan PDF)</label>
                <input v-model="storeForm.store_address" type="text" class="input" placeholder="Alamat lengkap perusahaan / gudang" />
              </div>
            </div>

            <div style="display: flex; justify-content: flex-end; margin-top: 6px">
              <button type="submit" class="btn btn-primary" :disabled="storeSaving">
                <Save :size="16" />
                {{ storeSaving ? 'Menyimpan...' : 'Simpan Profil Web' }}
              </button>
            </div>
          </form>

          <div class="branding-preview-col">
            <div class="text-xs font-bold text-muted" style="text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 10px">
              Pratinjau Tampilan Langsung
            </div>

            <div class="branding-mock-card">
              <div class="text-xs text-muted" style="margin-bottom: 8px">Header Sidebar Aplikasi</div>
              <div class="branding-mock-sidebar">
                <div class="brand-mark" :class="{ 'has-custom-logo': Boolean(storeForm.store_logo) }">
                  <img v-if="storeForm.store_logo" :src="storeForm.store_logo" alt="Preview" class="brand-mark-img" />
                  <Warehouse v-else :size="20" />
                </div>
                <div class="brand-text">
                  <span class="brand-name">{{ storeForm.store_name || 'Stokruang' }}</span>
                  <span class="brand-sub">{{ storeForm.store_tagline || 'Inventori & Pesanan' }}</span>
                </div>
              </div>
            </div>

            <div class="branding-mock-card" style="margin-top: 12px">
              <div class="text-xs text-muted" style="margin-bottom: 10px">Kartu Login &amp; Identitas Sistem</div>
              <div style="text-align: center; padding: 10px 8px">
                <div
                  class="login-app-emblem"
                  :class="{ 'has-custom': Boolean(storeForm.store_logo) }"
                  style="margin: 0 auto 8px; width: 52px; height: 52px"
                >
                  <img v-if="storeForm.store_logo" :src="storeForm.store_logo" alt="Preview" />
                  <Warehouse v-else :size="24" />
                </div>
                <div class="font-bold" style="font-size: 17px">{{ storeForm.store_name || 'Stokruang' }}</div>
                <div class="text-xs text-muted">Masuk ke akun Anda</div>
              </div>
              <div
                style="
                  margin-top: 10px;
                  padding-top: 10px;
                  border-top: 1px dashed #dce4df;
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  font-size: 11px;
                  color: var(--text-muted);
                "
              >
                <span>Loading &amp; Footer tetap:</span>
                <img src="/daysheet-logo.png" alt="DaySheet.id" style="height: 16px; width: auto" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <template v-else-if="activeTab === 'master-data'">
      <div class="settings-master-banner">
        <div style="display: flex; align-items: center; gap: 10px">
          <CheckCircle2 :size="17" class="text-brand" style="flex-shrink: 0" />
          <div class="text-sm">
            Setiap penambahan atau penghapusan pada daftar <strong>Ukuran</strong>, <strong>Nama Barang</strong>, dan
            <strong>Satuan</strong> tersimpan otomatis &amp; langsung muncul di dropdown form Data Barang.
          </div>
        </div>
        <span v-if="storeSaving" class="badge badge-info">Menyimpan...</span>
        <span v-else class="badge badge-success">Auto-Save Aktif</span>
      </div>

      <div class="grid-3">

        <section class="card settings-list-card">
          <div class="card-header">
            <div style="display: flex; align-items: center; gap: 10px">
              <div class="kpi-icon brand" style="width: 34px; height: 34px; border-radius: 10px">
                <Ruler :size="16" />
              </div>
              <div>
                <h2 class="card-title">Pengaturan Ukuran</h2>
                <p class="card-subtitle">Dropdown ukuran di Data Barang</p>
              </div>
            </div>
            <span class="badge badge-success num">{{ storeForm.size_options.length }}</span>
          </div>

          <div class="card-body settings-list-body">
            <form class="settings-add-row" @submit.prevent="addChip('size')">
              <input v-model="newSizeInput" type="text" class="input input-sm" placeholder="Tambah ukuran (mis. 2mm, XL, 11)" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="storeSaving || !newSizeInput.trim()">
                <Plus :size="14" />
                Tambah
              </button>
            </form>

            <div v-if="storeForm.size_options.length > 5" class="input-icon-wrap" style="margin-top: 8px">
              <Search :size="13" class="input-icon-left" />
              <input v-model="sizeFilter" type="text" class="input input-sm input-with-icon" placeholder="Cari ukuran..." />
            </div>

            <div class="settings-option-list">
              <div v-for="(row, i) in filteredSizes" :key="row.val" class="settings-option-row">
                <div class="settings-option-main">
                  <span class="settings-option-num">{{ i + 1 }}</span>
                  <span class="settings-option-label">{{ row.val }}</span>
                </div>
                <button
                  type="button"
                  class="settings-option-del"
                  title="Hapus ukuran ini"
                  :disabled="storeSaving"
                  @click="removeChip('size', row.idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
              <div v-if="filteredSizes.length === 0" class="settings-option-empty">
                {{ storeForm.size_options.length === 0 ? 'Belum ada kategori ukuran.' : 'Tidak ada ukuran yang cocok.' }}
              </div>
            </div>
          </div>
        </section>

        <section class="card settings-list-card">
          <div class="card-header">
            <div style="display: flex; align-items: center; gap: 10px">
              <div class="kpi-icon info" style="width: 34px; height: 34px; border-radius: 10px">
                <Package :size="16" />
              </div>
              <div>
                <h2 class="card-title">Master Nama Barang</h2>
                <p class="card-subtitle">Pilihan cepat saat input barang</p>
              </div>
            </div>
            <span class="badge badge-info num">{{ storeForm.item_name_options.length }}</span>
          </div>

          <div class="card-body settings-list-body">
            <form class="settings-add-row" @submit.prevent="addChip('name')">
              <input v-model="newItemNameInput" type="text" class="input input-sm" placeholder="Tambah nama (mis. Plat Hitam)" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="storeSaving || !newItemNameInput.trim()">
                <Plus :size="14" />
                Tambah
              </button>
            </form>

            <div v-if="storeForm.item_name_options.length > 5" class="input-icon-wrap" style="margin-top: 8px">
              <Search :size="13" class="input-icon-left" />
              <input v-model="nameFilter" type="text" class="input input-sm input-with-icon" placeholder="Cari nama barang..." />
            </div>

            <div class="settings-option-list">
              <div v-for="(row, i) in filteredNames" :key="row.val" class="settings-option-row">
                <div class="settings-option-main">
                  <span class="settings-option-num">{{ i + 1 }}</span>
                  <span class="settings-option-label">{{ row.val }}</span>
                </div>
                <button
                  type="button"
                  class="settings-option-del"
                  title="Hapus nama barang ini"
                  :disabled="storeSaving"
                  @click="removeChip('name', row.idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
              <div v-if="filteredNames.length === 0" class="settings-option-empty">
                {{ storeForm.item_name_options.length === 0 ? 'Belum ada master nama barang.' : 'Tidak ada nama barang yang cocok.' }}
              </div>
            </div>
          </div>
        </section>

        <section class="card settings-list-card">
          <div class="card-header">
            <div style="display: flex; align-items: center; gap: 10px">
              <div class="kpi-icon warning" style="width: 34px; height: 34px; border-radius: 10px">
                <Scale :size="16" />
              </div>
              <div>
                <h2 class="card-title">Pengaturan Satuan</h2>
                <p class="card-subtitle">Dropdown satuan di seluruh form</p>
              </div>
            </div>
            <span class="badge badge-warning num">{{ storeForm.unit_options.length }}</span>
          </div>

          <div class="card-body settings-list-body">
            <form class="settings-add-row" @submit.prevent="addChip('unit')">
              <input v-model="newUnitInput" type="text" class="input input-sm" placeholder="Tambah satuan (mis. pcs, lembar, kg)" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="storeSaving || !newUnitInput.trim()">
                <Plus :size="14" />
                Tambah
              </button>
            </form>

            <div v-if="storeForm.unit_options.length > 5" class="input-icon-wrap" style="margin-top: 8px">
              <Search :size="13" class="input-icon-left" />
              <input v-model="unitFilter" type="text" class="input input-sm input-with-icon" placeholder="Cari satuan..." />
            </div>

            <div class="settings-option-list">
              <div v-for="(row, i) in filteredUnits" :key="row.val" class="settings-option-row">
                <div class="settings-option-main">
                  <span class="settings-option-num">{{ i + 1 }}</span>
                  <span class="settings-option-label">{{ row.val }}</span>
                </div>
                <button
                  type="button"
                  class="settings-option-del"
                  title="Hapus satuan ini"
                  :disabled="storeSaving"
                  @click="removeChip('unit', row.idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
              <div v-if="filteredUnits.length === 0" class="settings-option-empty">
                {{ storeForm.unit_options.length === 0 ? 'Belum ada satuan.' : 'Tidak ada satuan yang cocok.' }}
              </div>
            </div>
          </div>
        </section>
      </div>
    </template>

    <section v-else-if="activeTab === 'items'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Daftar Harga &amp; Foto Barang</h2>
          <p class="card-subtitle">
            Unggah foto langsung dari perangkat dan atur harga default per barang. Perubahan harga hanya berlaku untuk pesanan baru.
          </p>
        </div>
        <div class="toolbar-group">
          <div class="input-icon-wrap" style="width: 240px">
            <Search :size="15" class="input-icon-left" />
            <input v-model="itemSearch" type="text" class="input input-sm input-with-icon" placeholder="Cari kode, nama, ukuran..." />
          </div>
          <span class="badge badge-neutral">{{ filteredItems.length }} barang</span>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="filteredItems.length > 0" class="table">
          <thead>
            <tr>
              <th style="width: 44px" class="text-center">#</th>
              <th>Barang &amp; Ukuran</th>
              <th style="width: 210px">Harga Default (Rp.)</th>
              <th>Foto Barang</th>
              <th class="text-right" style="width: 140px">Simpan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, idx) in paginatedItems" :key="item.id">
              <td class="text-center text-xs text-muted num">{{ (itemsPage - 1) * itemsPageSize + idx + 1 }}</td>
              <td>
                <div class="item-cell">
                  <button
                    v-if="drafts[item.id]?.foto && !brokenFotoIds[item.id]"
                    type="button"
                    class="thumb-btn thumb-sm"
                    title="Klik untuk perbesar foto"
                    @click="lightbox = { src: drafts[item.id].foto, title: `${item.nama} (${item.ukuran})`, subtitle: item.kode }"
                  >
                    <img
                      :src="drafts[item.id].foto"
                      :alt="item.nama"
                      @error="brokenFotoIds[item.id] = true"
                    />
                  </button>
                  <div v-else class="thumb-empty thumb-sm">
                    <ImageIcon :size="15" />
                  </div>
                  <div>
                    <div class="font-bold">
                      {{ item.nama }}
                      <span class="badge badge-neutral" style="margin-left: 4px; font-size: 11px">{{ item.ukuran }}</span>
                    </div>
                    <div class="text-xs text-muted">
                      <code>{{ item.kode }}</code> &bull; Satuan: <strong>{{ item.satuan }}</strong> &bull; Stok: {{ item.stok }}
                    </div>
                  </div>
                </div>
              </td>
              <td>
                <div class="input-addon-wrap">
                  <span class="input-addon left">Rp.</span>
                  <FormattedNumberInput v-model="drafts[item.id].harga" :min="0" class="num font-semibold" />
                </div>
              </td>
              <td>
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
                  <label class="btn btn-secondary btn-sm" style="cursor: pointer">
                    <Upload :size="14" />
                    {{ drafts[item.id].foto ? 'Ganti Foto' : 'Unggah Foto' }}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      style="display: none"
                      @change="handlePhotoUpload(item.id, $event)"
                    />
                  </label>
                  <button
                    v-if="drafts[item.id].foto"
                    type="button"
                    class="btn btn-danger-outline btn-sm"
                    @click="drafts[item.id].foto = ''"
                  >
                    <Trash2 :size="13" />
                    Hapus
                  </button>
                  <span v-if="isDraftDirty(item)" class="badge badge-warning" style="font-size: 11px">Belum disimpan</span>
                </div>
              </td>
              <td class="text-right">
                <button
                  type="button"
                  class="btn btn-sm"
                  :class="isDraftDirty(item) ? 'btn-primary' : 'btn-outline-brand'"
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
        <div v-else class="empty-state">Tidak ada barang yang sesuai pencarian.</div>
      </div>
      <PaginationBar
        v-if="filteredItems.length > 0"
        v-model:page="itemsPage"
        v-model:page-size="itemsPageSize"
        :total="filteredItems.length"
        item-label="barang"
      />
    </section>

    <section v-else-if="activeTab === 'users'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <UserCog :size="18" style="color: #d97706" />
            Manajemen Akun Master &amp; Administrator
          </h2>
          <p class="card-subtitle">
            Pembuatan, aktivasi, dan penonaktifan akun Administrator dikendalikan penuh oleh Master (Atasan)
          </p>
        </div>
        <div class="toolbar-group">
          <template v-if="isMaster && users.length > 0">
            <span class="badge badge-success">{{ activeUsersCount }} Aktif</span>
            <span v-if="inactiveUsersCount > 0" class="badge badge-danger">{{ inactiveUsersCount }} Nonaktif</span>
          </template>
          <button v-if="isMaster" type="button" class="btn btn-primary" @click="openCreateUser">
            <UserPlus :size="16" />
            Buat Akun Baru
          </button>
        </div>
      </div>

      <div v-if="!isMaster" class="card-body">
        <div class="alert alert-warning" style="margin-bottom: 0">
          <UserCog :size="18" style="flex-shrink: 0" />
          <div>
            Anda sedang login sebagai <strong>Administrator</strong>. Hanya akun <strong>Master (Atasan)</strong> yang
            dapat menambah, menonaktifkan, atau menghapus akun pengguna.
          </div>
        </div>
      </div>

      <div v-else class="table-wrap">
        <table v-if="users.length > 0" class="table">
          <thead>
            <tr>
              <th>Pengguna</th>
              <th>Email Login</th>
              <th>Peran (Role)</th>
              <th>Status</th>
              <th>Dibuat Pada</th>
              <th class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="u in paginatedUsers"
              :key="u.id"
              :style="u.is_active === false ? 'background: #faf6f6; opacity: 0.78' : ''"
            >
              <td>
                <div style="display: flex; align-items: center; gap: 10px">
                  <div
                    class="user-avatar"
                    :class="u.role === 'master' ? 'avatar-master' : 'avatar-admin'"
                    style="width: 34px; height: 34px; font-size: 12px"
                  >
                    {{ userInitials(u.name) }}
                  </div>
                  <div>
                    <div class="font-bold">
                      {{ u.name }}
                      <span v-if="u.id === authState.user?.id" class="badge badge-info" style="margin-left: 6px">Anda</span>
                    </div>
                  </div>
                </div>
              </td>
              <td><code>{{ u.email }}</code></td>
              <td>
                <span class="badge" :class="u.role === 'master' ? 'badge-master' : 'badge-admin'">
                  <UserCog v-if="u.role === 'master'" :size="11" />
                  <ShieldCheck v-else :size="11" />
                  {{ roleLabel(u.role) }}
                </span>
              </td>
              <td>
                <span class="badge" :class="u.is_active === false ? 'badge-danger' : 'badge-success'">
                  {{ u.is_active === false ? 'Nonaktif' : 'Aktif' }}
                </span>
              </td>
              <td class="text-sm text-muted">{{ formatDateTimeID(u.created_at) }}</td>
              <td class="text-right">
                <div style="display: inline-flex; gap: 7px; align-items: center">
                  <button
                    type="button"
                    class="btn btn-sm"
                    :class="u.is_active === false ? 'btn-outline-brand' : 'btn-warning-outline'"
                    :disabled="u.id === authState.user?.id"
                    :title="u.is_active === false ? 'Aktifkan kembali akun ini' : 'Nonaktifkan akun ini'"
                    @click="toggleUserTarget = u"
                  >
                    <UserCheck v-if="u.is_active === false" :size="14" />
                    <UserX v-else :size="14" />
                    {{ u.is_active === false ? 'Aktifkan' : 'Nonaktifkan' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    :disabled="u.id === authState.user?.id"
                    title="Hapus akun"
                    @click="deleteUserTarget = u"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada daftar akun.</div>
      </div>
      <PaginationBar
        v-if="isMaster && users.length > 0"
        v-model:page="usersPage"
        v-model:page-size="usersPageSize"
        :total="users.length"
        item-label="akun"
      />
    </section>

    <ModalDialog
      :open="userModalOpen"
      title="Buat Akun Pengguna Baru"
      subtitle="Tambahkan akun Administrator gudang atau akun Master tambahan"
      size="md"
      accent="amber"
      @close="userModalOpen = false"
    >
      <template #icon>
        <UserPlus :size="20" />
      </template>

      <form id="create-user-form" @submit.prevent="submitCreateUser">
        <div class="form-group">
          <label class="form-label">Nama Lengkap PIC <span class="req">*</span></label>
          <input v-model="userForm.name" type="text" class="input" placeholder="Mis. Budi Santoso" required />
        </div>
        <div class="form-group">
          <label class="form-label">Email Login <span class="req">*</span></label>
          <input v-model="userForm.email" type="email" class="input" placeholder="budi@stokruang.id" required />
        </div>
        <div class="form-group">
          <label class="form-label">Kata Sandi <span class="req">*</span></label>
          <input
            v-model="userForm.password"
            type="password"
            class="input"
            placeholder="Minimal 6 karakter"
            minlength="6"
            required
          />
        </div>
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Peran Akun (Role) <span class="req">*</span></label>
          <SearchableSelect
            v-model="userForm.role"
            :options="roleSelectOptions"
            search-placeholder="Cari role akun..."
            required
          />
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="userModalOpen = false">Batal</button>
        <button type="submit" form="create-user-form" class="btn btn-primary" :disabled="userSaving">
          {{ userSaving ? 'Menyimpan...' : 'Buat Akun' }}
        </button>
      </template>
    </ModalDialog>

    <ConfirmModal
      :open="Boolean(toggleUserTarget)"
      :title="toggleUserTarget?.is_active === false ? 'Aktifkan Kembali Akun' : 'Nonaktifkan Akun Pengguna'"
      :message="
        toggleUserTarget
          ? toggleUserTarget.is_active === false
            ? `Aktifkan kembali akun '${toggleUserTarget.name}' (${toggleUserTarget.email})? Pengguna ini akan dapat login kembali ke Stokruang.`
            : `Nonaktifkan akun '${toggleUserTarget.name}' (${toggleUserTarget.email})? Pengguna ini tidak akan bisa login atau mengakses sistem sampai diaktifkan kembali oleh Master.`
          : ''
      "
      :confirm-text="toggleUserTarget?.is_active === false ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan'"
      :variant="toggleUserTarget?.is_active === false ? 'brand' : 'warning'"
      :loading="togglingUser"
      @confirm="confirmToggleUserStatus"
      @close="toggleUserTarget = null"
    />

    <ConfirmModal
      :open="Boolean(deleteUserTarget)"
      title="Hapus Akun Pengguna"
      :message="
        deleteUserTarget
          ? `Anda yakin ingin menghapus akun '${deleteUserTarget.name}' (${deleteUserTarget.email})? Pengguna ini tidak akan bisa login lagi.`
          : ''
      "
      confirm-text="Ya, Hapus Akun"
      variant="danger"
      :loading="deletingUser"
      @confirm="confirmDeleteUser"
      @close="deleteUserTarget = null"
    />

    <PhotoLightbox
      :open="Boolean(lightbox)"
      :src="lightbox?.src || ''"
      :title="lightbox?.title || ''"
      :subtitle="lightbox?.subtitle || ''"
      @close="lightbox = null"
    />
  </div>
</template>
