<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  Crown,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-vue-next'
import type { Item, UserProfile, UserRole } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateTimeID, roleLabel } from '@/lib/format'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import ModalDialog from '@/components/ModalDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'

interface ItemDraft {
  harga: number
  foto: string
  saving: boolean
}

const { state: authState, isMaster } = useAuth()
const toast = useToast()

const activeTab = ref<'master-data' | 'items' | 'users'>('master-data')
const loading = ref(true)
const items = ref<Item[]>([])
const users = ref<UserProfile[]>([])
const drafts = reactive<Record<string, ItemDraft>>({})

// Store & Master Data Form
const storeSaving = ref(false)
const storeForm = reactive({
  store_name: 'Stokruang',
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

// Create User Modal (Master Only)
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

/* ---------- Master Data Chips (Ukuran, Satuan, Nama Barang) — Auto-Save! ---------- */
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

async function saveStoreAndMasterSettings(message = 'Pengaturan berhasil disimpan.') {
  storeSaving.value = true
  try {
    const res = await api.settings.update({
      store_name: storeForm.store_name,
      store_address: storeForm.store_address,
      store_phone: storeForm.store_phone,
      low_stock_threshold: Number(storeForm.low_stock_threshold) || 0,
      latitude: storeForm.latitude,
      longitude: storeForm.longitude,
      size_options: storeForm.size_options,
      unit_options: storeForm.unit_options,
      item_name_options: storeForm.item_name_options,
    })
    storeForm.size_options = [...res.settings.size_options]
    storeForm.unit_options = [...res.settings.unit_options]
    storeForm.item_name_options = [...res.settings.item_name_options]
    toast.success(message)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.')
  } finally {
    storeSaving.value = false
  }
}

/* ---------- Quick Photo Upload (No URL!) & Price ---------- */
async function handlePhotoUpload(itemId: string, ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !drafts[itemId]) return
  drafts[itemId].saving = true
  try {
    const res = await api.media.upload(file)
    drafts[itemId].foto = res.url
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

/* ---------- User Management (Master Only) ---------- */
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

onMounted(loadAll)
</script>

<template>
  <div>
    <div class="tabs">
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
        Harga &amp; Upload Foto Barang
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'users' }" @click="activeTab = 'users'">
        <Users :size="15" />
        Manajemen Akun
        <span v-if="isMaster" class="nav-pill-tag" style="margin-left: 2px">Master</span>
      </button>
    </div>

    <div v-if="loading" class="card card-body text-muted">Memuat pengaturan...</div>

    <!-- TAB 1: MASTER DATA (UKURAN, NAMA BARANG, SATUAN) -->
    <template v-else-if="activeTab === 'master-data'">
      <div class="grid-3" style="margin-bottom: 18px">
        <!-- Kategori Ukuran -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Pengaturan Ukuran</h2>
              <p class="card-subtitle">Pilihan dropdown Ukuran di Data Barang</p>
            </div>
          </div>
          <div class="card-body">
            <form style="display: flex; gap: 8px" @submit.prevent="addChip('size')">
              <input v-model="newSizeInput" type="text" class="input input-sm" placeholder="Mis. 2mm, 3mm, XL, 11" />
              <button type="submit" class="btn btn-primary btn-sm">
                <Plus :size="14" />
                Tambah
              </button>
            </form>
            <div class="chip-list">
              <span v-for="(sz, idx) in storeForm.size_options" :key="sz" class="option-chip">
                {{ sz }}
                <button type="button" title="Hapus" @click="removeChip('size', idx)"><X :size="13" /></button>
              </span>
              <span v-if="storeForm.size_options.length === 0" class="text-xs text-muted">Belum ada kategori ukuran.</span>
            </div>
          </div>
        </section>

        <!-- Master Nama Barang -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Master Nama Barang</h2>
              <p class="card-subtitle">Bisa dipilih cepat atau ketik manual saat tambah barang</p>
            </div>
          </div>
          <div class="card-body">
            <form style="display: flex; gap: 8px" @submit.prevent="addChip('name')">
              <input v-model="newItemNameInput" type="text" class="input input-sm" placeholder="Mis. Plat Hitam, Besi Hollow" />
              <button type="submit" class="btn btn-primary btn-sm">
                <Plus :size="14" />
                Tambah
              </button>
            </form>
            <div class="chip-list">
              <span v-for="(nm, idx) in storeForm.item_name_options" :key="nm" class="option-chip">
                {{ nm }}
                <button type="button" title="Hapus" @click="removeChip('name', idx)"><X :size="13" /></button>
              </span>
              <span v-if="storeForm.item_name_options.length === 0" class="text-xs text-muted">
                Belum ada daftar nama barang. Tambahkan di atas agar muncul di pilihan cepat.
              </span>
            </div>
          </div>
        </section>

        <!-- Pengaturan Satuan -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Pengaturan Satuan</h2>
              <p class="card-subtitle">Pilihan dropdown Satuan di Data Barang</p>
            </div>
          </div>
          <div class="card-body">
            <form style="display: flex; gap: 8px" @submit.prevent="addChip('unit')">
              <input v-model="newUnitInput" type="text" class="input input-sm" placeholder="Mis. pcs, lembar, batang, kg" />
              <button type="submit" class="btn btn-primary btn-sm">
                <Plus :size="14" />
                Tambah
              </button>
            </form>
            <div class="chip-list">
              <span v-for="(u, idx) in storeForm.unit_options" :key="u" class="option-chip">
                {{ u }}
                <button type="button" title="Hapus" @click="removeChip('unit', idx)"><X :size="13" /></button>
              </span>
              <span v-if="storeForm.unit_options.length === 0" class="text-xs text-muted">Belum ada satuan.</span>
            </div>
          </div>
        </section>
      </div>

      <div style="display: flex; justify-content: flex-end">
        <button
          type="button"
          class="btn btn-primary btn-lg"
          :disabled="storeSaving"
          @click="saveStoreAndMasterSettings('Master Data (Ukuran, Nama Barang, dan Satuan) berhasil disimpan!')"
        >
          <Save :size="17" />
          {{ storeSaving ? 'Menyimpan...' : 'Simpan Pengaturan Master Data' }}
        </button>
      </div>
    </template>

    <!-- TAB 2: HARGA & UPLOAD FOTO BARANG (NO URL INPUT!) -->
    <section v-else-if="activeTab === 'items'" class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Ubah Harga &amp; Upload Foto Barang</h2>
          <p class="card-subtitle">
            Unggah foto langsung dari perangkat. Perubahan harga hanya berlaku untuk pesanan baru.
          </p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="items.length > 0" class="table">
          <thead>
            <tr>
              <th>Barang &amp; Ukuran</th>
              <th style="width: 185px">Harga Baru (Rp)</th>
              <th>Upload Foto Barang</th>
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
                    <div class="font-bold">{{ item.nama }} ({{ item.ukuran }})</div>
                    <div class="text-xs text-muted">{{ item.kode }} &bull; {{ item.satuan }}</div>
                  </div>
                </div>
              </td>
              <td>
                <div class="input-addon-wrap">
                  <span class="input-addon left">Rp.</span>
                  <input v-model.number="drafts[item.id].harga" type="number" min="0" step="1" class="num" />
                </div>
              </td>
              <td>
                <div style="display: flex; gap: 8px; align-items: center">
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
                    class="btn btn-ghost btn-sm text-danger"
                    @click="drafts[item.id].foto = ''"
                  >
                    Hapus
                  </button>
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

    <!-- TAB 3: MANAJEMEN AKUN (KHUSUS MASTER / ATASAN) -->
    <section v-else-if="activeTab === 'users'" class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <Crown :size="18" style="color: #d97706" />
            Manajemen Akun Master &amp; Administrator
          </h2>
          <p class="card-subtitle">
            Pembuatan akun Administrator baru dikendalikan oleh akun Master (Atasan)
          </p>
        </div>
        <button v-if="isMaster" type="button" class="btn btn-primary" @click="openCreateUser">
          <UserPlus :size="16" />
          Buat Akun Baru
        </button>
      </div>

      <div v-if="!isMaster" class="card-body">
        <div class="alert alert-warning" style="margin-bottom: 0">
          <Crown :size="18" style="flex-shrink: 0" />
          <div>
            Anda sedang login sebagai <strong>Administrator</strong>. Hanya akun <strong>Master (Atasan)</strong> yang
            dapat menambah atau menghapus akun Administrator baru.
          </div>
        </div>
      </div>

      <div v-else class="table-wrap">
        <table v-if="users.length > 0" class="table">
          <thead>
            <tr>
              <th>Nama Pengguna</th>
              <th>Email Login</th>
              <th>Peran (Role)</th>
              <th>Status</th>
              <th>Dibuat Pada</th>
              <th class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="u in users"
              :key="u.id"
              :style="u.is_active === false ? 'background: #faf6f6; opacity: 0.78' : ''"
            >
              <td class="font-bold">
                {{ u.name }}
                <span v-if="u.id === authState.user?.id" class="badge badge-info" style="margin-left: 6px">Anda</span>
              </td>
              <td><code>{{ u.email }}</code></td>
              <td>
                <span class="badge" :class="u.role === 'master' ? 'badge-master' : 'badge-admin'">
                  <Crown v-if="u.role === 'master'" :size="11" />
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
    </section>

    <!-- Modal Buat Akun Baru (Master Only) -->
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
          <select v-model="userForm.role" class="select" required>
            <option value="administrator">Administrator (Operasional Gudang, Stok, PO, SO)</option>
            <option value="master">Master / Atasan (Akses Penuh, Buat Resep &amp; Kelola Akun)</option>
          </select>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-secondary" @click="userModalOpen = false">Batal</button>
        <button type="submit" form="create-user-form" class="btn btn-primary" :disabled="userSaving">
          {{ userSaving ? 'Menyimpan...' : 'Buat Akun' }}
        </button>
      </template>
    </ModalDialog>

    <!-- Confirm Toggle User Active/Inactive -->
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

    <!-- Confirm Delete User -->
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
  </div>
</template>
