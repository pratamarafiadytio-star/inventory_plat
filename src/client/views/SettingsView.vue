<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  Boxes,
  Building2,
  CheckCircle2,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Package,
  Pencil,
  Plus,
  Power,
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
import type { AppLocale, CustomerRecord, Item, UserProfile, UserRole } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateTimeID, formatRupiah, roleLabel } from '@/lib/format'
import { resolveMediaUrl } from '@/lib/media'
import { useAuth } from '@/composables/useAuth'
import { resizeLogoToDataUrl, useBranding } from '@/composables/useBranding'
import { useI18n } from '@/composables/useI18n'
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
const { locale, dict, isEn, setLocale } = useI18n()
const toast = useToast()

const activeTab = ref<'master-items' | 'customers' | 'company' | 'master-data' | 'items' | 'users'>('master-items')
const logoProcessing = ref(false)
const stampProcessing = ref(false)
const loading = ref(true)
const items = ref<Item[]>([])
const customers = ref<CustomerRecord[]>([])
const users = ref<UserProfile[]>([])
const drafts = reactive<Record<string, ItemDraft>>({})
const brokenFotoIds = reactive<Record<string, boolean>>({})
const lightbox = ref<{ src: string; title: string; subtitle: string } | null>(null)

const roleSelectOptions = [
  {
    value: 'administrator',
    label: 'Administrator',
    sublabel: 'Akses Penuh Operasional, Master, PO, DN, Faktur & Pembayaran',
  },
  {
    value: 'master',
    label: 'Master / Atasan',
    sublabel: 'Akses Penuh + Manajemen Akun Pengguna',
  },
]

const itemSearch = ref('')
const masterItemSearch = ref('')
const customerSearch = ref('')
const sizeFilter = ref('')
const unitFilter = ref('')

const storeSaving = ref(false)
const storeForm = reactive({
  store_name: 'PT Global Bagja Wiratama',
  store_logo: '',
  store_tagline: 'JR Care • Warehouse & Sales',
  store_address: '',
  store_phone: '',
  company_email: 'gbwmedica@gmail.com',
  company_fax: '',
  company_siup: '8120319100766',
  company_npwp: '31.277.490.4-517.000',
  company_ipak: 'FK.01.01/VI/065-e/2019',
  company_website: 'https://www.globalbagjawiratama.co.id',
  company_stamp: '/gbw-stamp.png',
  bank_name: 'Bank BNI',
  bank_account_number: '231407343',
  bank_account_holder: 'PT Global Bagja Wiratama',
  dn_prefix: 'DN/GWB/2026/',
  dn_next_seq: 1,
  invoice_prefix: 'FP/GWB/2026/',
  invoice_next_seq: 1,
  default_ppn_percent: 11,
  default_pph_percent: 2,
  language: 'id' as AppLocale,
  low_stock_threshold: 5,
  latitude: -6.917464 as number | null,
  longitude: 107.619123 as number | null,
  size_options: [] as string[],
  unit_options: [] as string[],
  item_name_options: [] as string[],
})

const newSizeInput = ref('')
const newUnitInput = ref('')

const itemModalOpen = ref(false)
const itemEditingId = ref<string | null>(null)
const itemSaving = ref(false)
const itemForm = reactive({
  nama: '',
  kode: '',
  code_jr_care: '',
  spesifikasi: '',
  ukuran: '',
  satuan: 'pcs',
  harga: 0,
  stok_awal: 0,
})
const deleteItemTarget = ref<Item | null>(null)
const deletingItem = ref(false)

const customerModalOpen = ref(false)
const customerEditingId = ref<string | null>(null)
const customerSaving = ref(false)
const customerForm = reactive({
  name: '',
  address: '',
  phone: '',
  email: '',
  nib: '',
  npwp: '',
  notes: '',
})
const deleteCustomerTarget = ref<CustomerRecord | null>(null)
const deletingCustomer = ref(false)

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

const sizeSelectOptions = computed(() =>
  (storeForm.size_options.length ? storeForm.size_options : ['S', 'M', 'L', 'XL', 'All Size']).map((s) => ({
    value: s,
    label: s,
  })),
)

const unitSelectOptions = computed(() =>
  (storeForm.unit_options.length ? storeForm.unit_options : ['pcs', 'box', 'bh', 'set', 'pack']).map((u) => ({
    value: u,
    label: u,
  })),
)

const filteredMasterItems = computed(() => {
  const q = masterItemSearch.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter(
    (it) =>
      it.nama.toLowerCase().includes(q) ||
      it.kode.toLowerCase().includes(q) ||
      (it.code_jr_care || '').toLowerCase().includes(q) ||
      (it.spesifikasi || '').toLowerCase().includes(q) ||
      it.ukuran.toLowerCase().includes(q) ||
      it.satuan.toLowerCase().includes(q),
  )
})

const filteredCustomers = computed(() => {
  const q = customerSearch.value.trim().toLowerCase()
  if (!q) return customers.value
  return customers.value.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.address.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.nib.toLowerCase().includes(q) ||
      c.npwp.toLowerCase().includes(q),
  )
})

const filteredSizes = computed(() => {
  const q = sizeFilter.value.trim().toLowerCase()
  return storeForm.size_options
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
      (it.code_jr_care || '').toLowerCase().includes(q) ||
      it.ukuran.toLowerCase().includes(q) ||
      it.satuan.toLowerCase().includes(q),
  )
})

const activeUsersCount = computed(() => users.value.filter((u) => u.is_active !== false).length)
const inactiveUsersCount = computed(() => users.value.filter((u) => u.is_active === false).length)

const masterItemsPage = ref(1)
const masterItemsPageSize = ref(10)
const customersPage = ref(1)
const customersPageSize = ref(10)
const itemsPage = ref(1)
const itemsPageSize = ref(10)
const usersPage = ref(1)
const usersPageSize = ref(10)

const paginatedMasterItems = computed(() => {
  const start = (masterItemsPage.value - 1) * masterItemsPageSize.value
  return filteredMasterItems.value.slice(start, start + masterItemsPageSize.value)
})
const paginatedCustomers = computed(() => {
  const start = (customersPage.value - 1) * customersPageSize.value
  return filteredCustomers.value.slice(start, start + customersPageSize.value)
})
const paginatedItems = computed(() => {
  const start = (itemsPage.value - 1) * itemsPageSize.value
  return filteredItems.value.slice(start, start + itemsPageSize.value)
})
const paginatedUsers = computed(() => {
  const start = (usersPage.value - 1) * usersPageSize.value
  return users.value.slice(start, start + usersPageSize.value)
})

watch(
  isMaster,
  (master) => {
    if (!master && activeTab.value === 'users') {
      activeTab.value = 'master-items'
    }
  },
  { immediate: true },
)

watch(itemSearch, () => {
  itemsPage.value = 1
})
watch(masterItemSearch, () => {
  masterItemsPage.value = 1
})
watch(customerSearch, () => {
  customersPage.value = 1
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
    const [itemsRes, setRes, custRes] = await Promise.all([
      api.items.list(),
      api.settings.get(),
      api.customers.list().catch(() => ({ customers: [] as CustomerRecord[] })),
    ])
    items.value = itemsRes.items
    customers.value = custRes.customers
    for (const k of Object.keys(brokenFotoIds)) delete brokenFotoIds[k]
    for (const it of items.value) {
      drafts[it.id] = {
        harga: it.harga,
        foto: it.foto || '',
        saving: false,
      }
    }
    const s = setRes.settings
    storeForm.store_name = s.store_name || 'PT Global Bagja Wiratama'
    storeForm.store_logo = s.store_logo || ''
    storeForm.store_tagline = s.store_tagline || 'JR Care • Warehouse & Sales'
    storeForm.store_address = s.store_address || ''
    storeForm.store_phone = s.store_phone || ''
    storeForm.company_email = s.company_email || ''
    storeForm.company_fax = s.company_fax || ''
    storeForm.company_siup = s.company_siup || ''
    storeForm.company_npwp = s.company_npwp || ''
    storeForm.company_ipak = s.company_ipak || ''
    storeForm.company_website = s.company_website || ''
    storeForm.company_stamp = s.company_stamp || '/gbw-stamp.png'
    storeForm.bank_name = s.bank_name || 'Bank BNI'
    storeForm.bank_account_number = s.bank_account_number || '231407343'
    storeForm.bank_account_holder = s.bank_account_holder || 'PT Global Bagja Wiratama'
    storeForm.dn_prefix = s.dn_prefix || 'DN/GWB/2026/'
    storeForm.dn_next_seq = s.dn_next_seq || 1
    storeForm.invoice_prefix = s.invoice_prefix || 'FP/GWB/2026/'
    storeForm.invoice_next_seq = s.invoice_next_seq || 1
    storeForm.default_ppn_percent = s.default_ppn_percent ?? 11
    storeForm.default_pph_percent = s.default_pph_percent ?? 2
    storeForm.language = s.language === 'en' ? 'en' : s.language === 'id' ? 'id' : locale.value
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

function openCreateMasterItem() {
  itemEditingId.value = null
  itemForm.nama = ''
  itemForm.kode = ''
  itemForm.code_jr_care = ''
  itemForm.spesifikasi = ''
  itemForm.ukuran = storeForm.size_options[0] || 'All Size'
  itemForm.satuan = storeForm.unit_options[0] || 'pcs'
  itemForm.harga = 0
  itemForm.stok_awal = 0
  itemModalOpen.value = true
}

function openEditMasterItem(it: Item) {
  itemEditingId.value = it.id
  itemForm.nama = it.nama
  itemForm.kode = it.kode
  itemForm.code_jr_care = it.code_jr_care || ''
  itemForm.spesifikasi = it.spesifikasi || ''
  itemForm.ukuran = it.ukuran
  itemForm.satuan = it.satuan
  itemForm.harga = it.harga
  itemForm.stok_awal = it.stok_awal
  itemModalOpen.value = true
}

async function submitMasterItem() {
  if (!itemForm.nama.trim() || !itemForm.kode.trim() || !itemForm.ukuran.trim()) {
    toast.error('Nama barang, kode barang, dan ukuran wajib diisi.')
    return
  }
  itemSaving.value = true
  try {
    if (itemEditingId.value) {
      const res = await api.items.update(itemEditingId.value, {
        nama: itemForm.nama,
        kode: itemForm.kode,
        code_jr_care: itemForm.code_jr_care,
        spesifikasi: itemForm.spesifikasi,
        ukuran: itemForm.ukuran,
        satuan: itemForm.satuan,
        harga: Number(itemForm.harga) || 0,
      })
      items.value = items.value.map((x) => (x.id === res.item.id ? res.item : x))
      toast.success(`Master barang "${res.item.nama}" berhasil diperbarui.`)
    } else {
      const res = await api.items.create({
        nama: itemForm.nama,
        kode: itemForm.kode,
        code_jr_care: itemForm.code_jr_care,
        spesifikasi: itemForm.spesifikasi,
        ukuran: itemForm.ukuran,
        satuan: itemForm.satuan,
        harga: Number(itemForm.harga) || 0,
        stok_awal: Math.max(0, Math.floor(Number(itemForm.stok_awal) || 0)),
      })
      items.value = [res.item, ...items.value]
      toast.success(`Barang "${res.item.nama}" [${res.item.kode}] berhasil ditambahkan.`)
    }
    itemModalOpen.value = false
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan master barang.')
  } finally {
    itemSaving.value = false
  }
}

async function toggleMasterItemStatus(it: Item) {
  try {
    const nextActive = it.is_active === false
    const res = await api.items.toggleStatus(it.id, nextActive)
    items.value = items.value.map((x) => (x.id === res.item.id ? res.item : x))
    markSynced()
    toast.success(`Barang "${it.nama}" ${nextActive ? 'diaktifkan kembali' : 'dinonaktifkan'}.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah status barang.')
  }
}

async function confirmDeleteMasterItem() {
  if (!deleteItemTarget.value) return
  const target = deleteItemTarget.value
  deletingItem.value = true
  try {
    await api.items.delete(target.id)
    items.value = items.value.filter((x) => x.id !== target.id)
    deleteItemTarget.value = null
    markSynced()
    toast.success(`Barang "${target.nama}" berhasil dihapus.`)
  } catch (err) {
    toast.error(
      err instanceof Error
        ? err.message
        : 'Barang sudah memiliki transaksi terkait. Gunakan tombol Nonaktifkan sebagai gantinya.',
    )
  } finally {
    deletingItem.value = false
  }
}

function openCreateCustomer() {
  customerEditingId.value = null
  customerForm.name = ''
  customerForm.address = ''
  customerForm.phone = ''
  customerForm.email = ''
  customerForm.nib = ''
  customerForm.npwp = ''
  customerForm.notes = ''
  customerModalOpen.value = true
}

function openEditCustomer(c: CustomerRecord) {
  customerEditingId.value = c.id
  customerForm.name = c.name
  customerForm.address = c.address
  customerForm.phone = c.phone
  customerForm.email = c.email
  customerForm.nib = c.nib
  customerForm.npwp = c.npwp
  customerForm.notes = c.notes
  customerModalOpen.value = true
}

async function submitCustomer() {
  if (!customerForm.name.trim()) {
    toast.error('Nama Customer / Rumah Sakit wajib diisi.')
    return
  }
  customerSaving.value = true
  try {
    if (customerEditingId.value) {
      const res = await api.customers.update(customerEditingId.value, { ...customerForm })
      customers.value = customers.value.map((x) => (x.id === res.customer.id ? res.customer : x))
      toast.success(`Customer "${res.customer.name}" berhasil diperbarui.`)
    } else {
      const res = await api.customers.create({ ...customerForm })
      customers.value = [res.customer, ...customers.value]
      toast.success(`Customer "${res.customer.name}" berhasil ditambahkan & otomatis tersedia di dropdown PO/Barang Keluar.`)
    }
    customerModalOpen.value = false
    markSynced()
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menyimpan data customer.')
  } finally {
    customerSaving.value = false
  }
}

async function toggleCustomerActive(c: CustomerRecord) {
  try {
    const next = c.is_active === false
    const res = await api.customers.update(c.id, { is_active: next })
    customers.value = customers.value.map((x) => (x.id === res.customer.id ? res.customer : x))
    markSynced()
    toast.success(`Customer "${c.name}" ${next ? 'diaktifkan kembali' : 'dinonaktifkan'}.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah status customer.')
  }
}

async function confirmDeleteCustomer() {
  if (!deleteCustomerTarget.value) return
  const target = deleteCustomerTarget.value
  deletingCustomer.value = true
  try {
    await api.customers.delete(target.id)
    customers.value = customers.value.filter((x) => x.id !== target.id)
    deleteCustomerTarget.value = null
    markSynced()
    toast.success(`Customer "${target.name}" berhasil dihapus.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus customer.')
  } finally {
    deletingCustomer.value = false
  }
}

async function addChip(target: 'size' | 'unit') {
  const raw = target === 'size' ? newSizeInput.value.trim() : newUnitInput.value.trim()
  if (!raw) return
  const list = target === 'size' ? storeForm.size_options : storeForm.unit_options
  if (list.some((x) => x.toLowerCase() === raw.toLowerCase())) {
    toast.info(`"${raw}" sudah ada di daftar.`)
    return
  }
  list.push(raw)
  if (target === 'size') newSizeInput.value = ''
  if (target === 'unit') newUnitInput.value = ''

  const label = target === 'size' ? 'Ukuran' : 'Satuan'
  await saveStoreAndMasterSettings(`${label} "${raw}" ditambahkan & langsung tersimpan.`)
}

async function removeChip(target: 'size' | 'unit', idx: number) {
  const list = target === 'size' ? storeForm.size_options : storeForm.unit_options
  const removed = list[idx]
  list.splice(idx, 1)
  const label = target === 'size' ? 'Ukuran' : 'Satuan'
  await saveStoreAndMasterSettings(`${label} "${removed}" dihapus & pengaturan tersimpan.`)
}

async function handleBrandLogoUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  logoProcessing.value = true
  try {
    storeForm.store_logo = await resizeLogoToDataUrl(file, 256)
    toast.info('Pratinjau logo siap. Klik "Simpan Pengaturan Perusahaan" untuk menerapkan.')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memproses file logo.')
  } finally {
    logoProcessing.value = false
    input.value = ''
  }
}

async function handleStampUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  stampProcessing.value = true
  try {
    const res = await api.media.upload(file)
    storeForm.company_stamp = res.url
    toast.info('Stempel perusahaan berhasil diunggah. Klik "Simpan Pengaturan Perusahaan" untuk menerapkan ke PDF.')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengunggah stempel.')
  } finally {
    stampProcessing.value = false
    input.value = ''
  }
}

async function resetBrandLogo() {
  storeForm.store_logo = ''
  await saveStoreAndMasterSettings('Logo web dikembalikan ke ikon bawaan.')
}

async function saveStoreAndMasterSettings(message = 'Pengaturan perusahaan & format dokumen berhasil disimpan.') {
  storeSaving.value = true
  try {
    const res = await api.settings.update({
      store_name: storeForm.store_name,
      store_logo: storeForm.store_logo,
      store_tagline: storeForm.store_tagline,
      store_address: storeForm.store_address,
      store_phone: storeForm.store_phone,
      company_email: storeForm.company_email,
      company_fax: storeForm.company_fax,
      company_siup: storeForm.company_siup,
      company_npwp: storeForm.company_npwp,
      company_ipak: storeForm.company_ipak,
      company_website: storeForm.company_website,
      company_stamp: storeForm.company_stamp,
      bank_name: storeForm.bank_name,
      bank_account_number: storeForm.bank_account_number,
      bank_account_holder: storeForm.bank_account_holder,
      dn_prefix: storeForm.dn_prefix,
      dn_next_seq: Number(storeForm.dn_next_seq) || 1,
      invoice_prefix: storeForm.invoice_prefix,
      invoice_next_seq: Number(storeForm.invoice_next_seq) || 1,
      default_ppn_percent: Number(storeForm.default_ppn_percent) || 0,
      default_pph_percent: Number(storeForm.default_pph_percent) || 0,
      language: storeForm.language,
      low_stock_threshold: Number(storeForm.low_stock_threshold) || 0,
      latitude: storeForm.latitude,
      longitude: storeForm.longitude,
      size_options: storeForm.size_options,
      unit_options: storeForm.unit_options,
      item_name_options: storeForm.item_name_options,
    })
    storeForm.store_name = res.settings.store_name
    storeForm.store_logo = res.settings.store_logo || ''
    storeForm.store_tagline = res.settings.store_tagline || 'JR Care • Warehouse & Sales'
    storeForm.size_options = [...res.settings.size_options]
    storeForm.unit_options = [...res.settings.unit_options]
    storeForm.item_name_options = [...res.settings.item_name_options]
    if (res.settings.language === 'en' || res.settings.language === 'id') {
      storeForm.language = res.settings.language
      setLocale(res.settings.language)
    }
    applyBranding({
      store_name: res.settings.store_name,
      store_logo: res.settings.store_logo || '',
      store_tagline: res.settings.store_tagline || 'JR Care • Warehouse & Sales',
    })
    markSynced()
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
    markSynced()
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
    const res = await api.users.create({
      name: userForm.name,
      email: userForm.email,
      password: userForm.password,
      role: userForm.role,
    })
    users.value = [res.user, ...users.value.filter((u) => u.id !== res.user.id)]
    userModalOpen.value = false
    markSynced()
    toast.success(`Akun ${userForm.role === 'master' ? 'Master' : 'Administrator'} "${userForm.name}" berhasil dibuat!`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal membuat akun baru.')
  } finally {
    userSaving.value = false
  }
}

async function confirmDeleteUser() {
  if (!deleteUserTarget.value) return
  const target = deleteUserTarget.value
  deletingUser.value = true
  try {
    await api.users.delete(target.id)
    users.value = users.value.filter((u) => u.id !== target.id)
    deleteUserTarget.value = null
    markSynced()
    toast.success(`Akun "${target.name}" berhasil dihapus.`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal menghapus akun.')
  } finally {
    deletingUser.value = false
  }
}

async function confirmToggleUserStatus() {
  if (!toggleUserTarget.value) return
  const target = toggleUserTarget.value
  togglingUser.value = true
  try {
    const nextActive = target.is_active === false
    const res = await api.users.update(target.id, { is_active: nextActive })
    users.value = users.value.map((u) => (u.id === res.user.id ? res.user : u))
    toggleUserTarget.value = null
    markSynced()
    toast.success(
      nextActive
        ? `Akun "${target.name}" diaktifkan kembali.`
        : `Akun "${target.name}" dinonaktifkan dan tidak bisa login.`,
    )
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal mengubah status akun.')
  } finally {
    togglingUser.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadAll(true), ['settings', 'items', 'customers', 'users'])
onMounted(() => loadAll(false))
</script>

<template>
  <div
    :class="{
      'desktop-table-page':
        activeTab === 'master-items' || activeTab === 'customers' || activeTab === 'items' || activeTab === 'users',
    }"
  >
    <div class="tabs settings-tabs-scroll">
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'master-items' }"
        @click="activeTab = 'master-items'"
      >
        <Boxes :size="15" />
        {{ dict.settings.tabMasterItems }} ({{ items.length }})
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'customers' }"
        @click="activeTab = 'customers'"
      >
        <Building2 :size="15" />
        {{ dict.settings.tabCustomers }} ({{ customers.length }})
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'company' }"
        @click="activeTab = 'company'"
      >
        <FileText :size="15" />
        {{ dict.settings.tabCompany }}
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'master-data' }"
        @click="activeTab = 'master-data'"
      >
        <Layers :size="15" />
        {{ dict.settings.tabMasterData }}
      </button>
      <button type="button" class="tab-btn" :class="{ active: activeTab === 'items' }" @click="activeTab = 'items'">
        <Tag :size="15" />
        {{ dict.settings.tabPricePhoto }}
      </button>
      <button
        v-if="isMaster"
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'users' }"
        @click="activeTab = 'users'"
      >
        <Users :size="15" />
        {{ dict.settings.tabUsers }}
        <span class="nav-pill-tag" style="margin-left: 2px">Master</span>
      </button>
    </div>

    <div v-if="loading" class="card card-body text-muted">{{ dict.common.loading }}</div>

    <section v-else-if="activeTab === 'master-items'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">{{ dict.settings.tabMasterItems }} ({{ dict.common.itemCode }} &amp; {{ dict.common.jrCareCode }})</h2>
          <p class="card-subtitle">
            {{
              isEn
                ? 'Manage Item Name, Item Code, JR Care Code, Specification, Size, Unit, and Stock in one unified form.'
                : 'Kelola Nama Barang, Kode Barang, Kode JR Care, Spesifikasi, Ukuran, Satuan, dan Stok dalam satu form terpadu.'
            }}
          </p>
        </div>
        <div class="toolbar-group">
          <div class="input-icon-wrap" style="width: 240px">
            <Search :size="15" class="input-icon-left" />
            <input
              v-model="masterItemSearch"
              type="text"
              class="input input-sm input-with-icon"
              :placeholder="isEn ? 'Search name, code, JR Care...' : 'Cari nama, kode, Kode JR Care...'"
            />
          </div>
          <button type="button" class="btn btn-primary btn-sm" @click="openCreateMasterItem">
            <Plus :size="15" />
            {{ dict.settings.addItemBtn }}
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="filteredMasterItems.length > 0" class="table">
          <thead>
            <tr>
              <th class="col-entity">{{ dict.common.itemName }}</th>
              <th>{{ dict.common.jrCareCode }}</th>
              <th>{{ dict.common.itemCode }}</th>
              <th>{{ dict.common.size }}</th>
              <th>{{ dict.common.unit }}</th>
              <th>{{ dict.common.onHand }}</th>
              <th>{{ dict.common.reserved }}</th>
              <th>{{ dict.common.available }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in paginatedMasterItems"
              :key="item.id"
              :style="item.is_active === false ? 'opacity: 0.6' : ''"
            >
              <td class="col-entity">
                <div class="font-bold">
                  {{ item.nama }}
                  <span v-if="item.is_active === false" class="badge badge-danger" style="font-size: 10px; margin-left: 4px">
                    {{ dict.common.inactive }}
                  </span>
                </div>
                <div class="text-xs text-muted">
                  {{ item.spesifikasi || formatRupiah(item.harga) + '/' + item.satuan }}
                </div>
              </td>
              <td>
                <code v-if="item.code_jr_care" style="background: #eef6ff; color: #1d4ed8">
                  {{ item.code_jr_care }}
                </code>
                <span v-else class="text-xs text-muted">-</span>
              </td>
              <td><code>{{ item.kode }}</code></td>
              <td><span class="badge badge-neutral">{{ item.ukuran }}</span></td>
              <td>{{ item.satuan }}</td>
              <td class="num font-bold">{{ item.available_stock ?? item.stok }}</td>
              <td class="num">
                <span v-if="(item.reserved_stock || 0) > 0" class="badge badge-warning">
                  {{ item.reserved_stock || 0 }}
                </span>
                <span v-else class="text-muted">0</span>
              </td>
              <td class="num">
                <span
                  class="badge"
                  :class="(item.available_stock ?? item.stok) <= storeForm.low_stock_threshold ? 'badge-danger' : 'badge-success'"
                >
                  {{ item.available_stock ?? item.stok }}
                </span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Edit barang"
                    @click="openEditMasterItem(item)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-icon"
                    :class="item.is_active === false ? 'btn-outline-brand' : 'btn-warning-outline'"
                    :title="item.is_active === false ? 'Aktifkan' : 'Nonaktifkan'"
                    @click="toggleMasterItemStatus(item)"
                  >
                    <Power :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus barang"
                    @click="deleteItemTarget = item"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada master barang. Klik "Tambah Barang" untuk memulai.</div>
      </div>
      <PaginationBar
        v-if="filteredMasterItems.length > 0"
        v-model:page="masterItemsPage"
        v-model:page-size="masterItemsPageSize"
        :total="filteredMasterItems.length"
        item-label="barang"
      />
    </section>

    <section v-else-if="activeTab === 'customers'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">{{ isEn ? 'Customer / Hospital Master' : 'Master Pelanggan / Rumah Sakit' }}</h2>
          <p class="card-subtitle">
            {{
              isEn
                ? 'Registered customers appear automatically in Purchase Order, Stock Out, and Customer Payment dropdowns.'
                : 'Data pelanggan otomatis muncul pada pilihan dropdown saat membuat Pesanan (PO), Barang Keluar, dan Pembayaran Pelanggan.'
            }}
          </p>
        </div>
        <div class="toolbar-group">
          <div class="input-icon-wrap" style="width: 240px">
            <Search :size="15" class="input-icon-left" />
            <input
              v-model="customerSearch"
              type="text"
              class="input input-sm input-with-icon"
              :placeholder="isEn ? 'Search hospital, address, NPWP, NIB...' : 'Cari RS, alamat, NPWP, NIB...'"
            />
          </div>
          <button type="button" class="btn btn-primary btn-sm" @click="openCreateCustomer">
            <Plus :size="15" />
            {{ dict.settings.addCustomerBtn }}
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="filteredCustomers.length > 0" class="table">
          <thead>
            <tr>
              <th class="col-entity">{{ isEn ? 'Customer / Hospital Name' : 'Nama Pelanggan / Rumah Sakit' }}</th>
              <th class="col-entity">{{ isEn ? 'Address' : 'Alamat' }}</th>
              <th>{{ isEn ? 'Contact' : 'Kontak' }}</th>
              <th>NIB / NPWP</th>
              <th>{{ dict.common.status }}</th>
              <th>{{ dict.common.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="c in paginatedCustomers"
              :key="c.id"
              :style="c.is_active === false ? 'opacity: 0.62' : ''"
            >
              <td class="col-entity">
                <div class="font-bold">{{ c.name }}</div>
                <div v-if="c.notes" class="text-xs text-muted">{{ c.notes }}</div>
              </td>
              <td class="col-entity text-sm">{{ c.address || '-' }}</td>
              <td>
                <div class="text-sm font-semibold">{{ c.phone || '-' }}</div>
                <div class="text-xs text-muted">{{ c.email || '-' }}</div>
              </td>
              <td>
                <div class="text-xs"><strong>NIB:</strong> {{ c.nib || '-' }}</div>
                <div class="text-xs"><strong>NPWP:</strong> {{ c.npwp || '-' }}</div>
              </td>
              <td>
                <span class="badge" :class="c.is_active === false ? 'badge-danger' : 'badge-success'">
                  {{ c.is_active === false ? 'Nonaktif' : 'Aktif' }}
                </span>
              </td>
              <td>
                <div class="precision-actions">
                  <button
                    type="button"
                    class="btn btn-outline-brand btn-sm btn-icon"
                    title="Edit customer"
                    @click="openEditCustomer(c)"
                  >
                    <Pencil :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-icon"
                    :class="c.is_active === false ? 'btn-outline-brand' : 'btn-warning-outline'"
                    :title="c.is_active === false ? 'Aktifkan' : 'Nonaktifkan'"
                    @click="toggleCustomerActive(c)"
                  >
                    <Power :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm btn-icon"
                    title="Hapus customer"
                    @click="deleteCustomerTarget = c"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-state">Belum ada data customer. Klik "Tambah Customer" untuk mendaftarkan RS/pelanggan.</div>
      </div>
      <PaginationBar
        v-if="filteredCustomers.length > 0"
        v-model:page="customersPage"
        v-model:page-size="customersPageSize"
        :total="filteredCustomers.length"
        item-label="customer"
      />
    </section>

    <section v-else-if="activeTab === 'company'" class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <Building2 :size="18" style="color: var(--brand)" />
            {{ dict.settings.companyTitle }}
          </h2>
          <p class="card-subtitle">{{ dict.settings.companySub }}</p>
        </div>
      </div>

      <div class="card-body">
        <form @submit.prevent="saveStoreAndMasterSettings()">
          <div
            class="card"
            style="padding: 14px 16px; margin-bottom: 18px; background: #f4faf7; border: 1px solid #cce7db"
          >
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap">
              <div style="display: flex; align-items: center; gap: 10px">
                <div class="kpi-icon brand" style="width: 36px; height: 36px; border-radius: 10px">
                  <Globe :size="17" />
                </div>
                <div>
                  <div class="font-bold text-sm">{{ dict.settings.languageSection }}</div>
                  <div class="text-xs text-muted">{{ dict.settings.languageHint }}</div>
                </div>
              </div>
              <div class="precision-tabs-inline">
                <button
                  type="button"
                  class="tab-btn"
                  :class="{ active: storeForm.language === 'id' }"
                  @click="
                    storeForm.language = 'id';
                    setLocale('id');
                    void saveStoreAndMasterSettings('Bahasa aplikasi diatur ke Bahasa Indonesia.');
                  "
                >
                  {{ dict.settings.langIdOption }}
                </button>
                <button
                  type="button"
                  class="tab-btn"
                  :class="{ active: storeForm.language === 'en' }"
                  @click="
                    storeForm.language = 'en';
                    setLocale('en');
                    void saveStoreAndMasterSettings('Application language set to English.');
                  "
                >
                  {{ dict.settings.langEnOption }}
                </button>
              </div>
            </div>
          </div>

          <div class="form-grid" style="margin-bottom: 18px">
            <div class="branding-upload-box" style="margin: 0">
              <div class="branding-logo-preview" :class="{ 'has-img': Boolean(storeForm.store_logo) }">
                <img v-if="storeForm.store_logo" :src="storeForm.store_logo" :alt="storeForm.store_name" />
                <Warehouse v-else :size="28" />
              </div>
              <div style="flex: 1; min-width: 0">
                <div class="font-bold text-sm" style="margin-bottom: 3px">Logo Web (Sidebar &amp; Login)</div>
                <p class="text-xs text-muted" style="margin: 0 0 8px">PNG/JPG/WebP untuk tampilan web.</p>
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <label class="btn btn-primary btn-sm" style="cursor: pointer">
                    <Upload :size="14" />
                    {{ logoProcessing ? 'Memproses...' : storeForm.store_logo ? 'Ganti Logo' : 'Unggah Logo' }}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style="display: none"
                      @change="handleBrandLogoUpload"
                    />
                  </label>
                  <button
                    v-if="storeForm.store_logo"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="resetBrandLogo"
                  >
                    <RotateCcw :size="13" />
                    Reset
                  </button>
                </div>
              </div>
            </div>

            <div class="branding-upload-box" style="margin: 0">
              <div
                class="branding-logo-preview has-img"
                style="width: 120px; height: 64px; padding: 4px; background: #ffffff"
              >
                <img
                  v-if="storeForm.company_stamp"
                  :src="resolveMediaUrl(storeForm.company_stamp)"
                  alt="Stempel Perusahaan"
                  style="width: 100%; height: 100%; object-fit: contain"
                />
                <ImageIcon v-else :size="24" />
              </div>
              <div style="flex: 1; min-width: 0">
                <div class="font-bold text-sm" style="margin-bottom: 3px">Stempel Perusahaan (Header PDF DN &amp; Faktur)</div>
                <p class="text-xs text-muted" style="margin: 0 0 8px">
                  Tampil di header kiri Delivery Note &amp; Faktur Penjualan menggantikan teks alamat/kontak.
                </p>
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <label class="btn btn-outline-brand btn-sm" style="cursor: pointer">
                    <Upload :size="14" />
                    {{ stampProcessing ? 'Mengunggah...' : 'Unggah Stempel' }}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      style="display: none"
                      @change="handleStampUpload"
                    />
                  </label>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="storeForm.company_stamp = '/gbw-stamp.png'"
                  >
                    Default GBW
                  </button>
                </div>
              </div>
            </div>
          </div>

          <h4 class="modal-section-heading">Identitas Perusahaan</h4>
          <div class="form-grid" style="margin-bottom: 16px">
            <div class="form-group">
              <label class="form-label">Nama PT / Perusahaan <span class="req">*</span></label>
              <input v-model="storeForm.store_name" type="text" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Subjudul / Tagline Aplikasi</label>
              <input v-model="storeForm.store_tagline" type="text" class="input" />
            </div>
            <div class="form-group full">
              <label class="form-label">Alamat Perusahaan</label>
              <input v-model="storeForm.store_address" type="text" class="input" placeholder="Alamat lengkap perusahaan" />
            </div>
            <div class="form-group">
              <label class="form-label">Email Perusahaan</label>
              <input v-model="storeForm.company_email" type="email" class="input" placeholder="gbwmedica@gmail.com" />
            </div>
            <div class="form-group">
              <label class="form-label">Nomor Telepon</label>
              <input v-model="storeForm.store_phone" type="text" class="input" placeholder="024-76413413" />
            </div>
            <div class="form-group">
              <label class="form-label">Fax</label>
              <input v-model="storeForm.company_fax" type="text" class="input" placeholder="Nomor fax (opsional)" />
            </div>
            <div class="form-group">
              <label class="form-label">Website</label>
              <input v-model="storeForm.company_website" type="text" class="input" placeholder="https://..." />
            </div>
            <div class="form-group">
              <label class="form-label">SIUP No. (Opsional — tidak dicetak di PDF)</label>
              <input v-model="storeForm.company_siup" type="text" class="input" placeholder="8120319100766" />
            </div>
            <div class="form-group">
              <label class="form-label">NPWP No. (Kanan Atas PDF)</label>
              <input v-model="storeForm.company_npwp" type="text" class="input" placeholder="31.277.490.4-517.000" />
            </div>
            <div class="form-group">
              <label class="form-label">IDAK No. (Kanan Atas PDF)</label>
              <input v-model="storeForm.company_ipak" type="text" class="input" placeholder="FK.01.01/VI/065-e/2019" />
            </div>
            <div class="form-group">
              <label class="form-label">Batas Stok Menipis</label>
              <FormattedNumberInput v-model="storeForm.low_stock_threshold" :min="0" plain placeholder="Isi batas stok" class="input num" />
            </div>
          </div>

          <h4 class="modal-section-heading">Informasi Rekening Bank (Kiri Bawah PDF Delivery Note &amp; Faktur)</h4>
          <div class="form-grid-3" style="margin-bottom: 16px">
            <div class="form-group">
              <label class="form-label">Nama Bank</label>
              <input v-model="storeForm.bank_name" type="text" class="input" placeholder="Bank BNI" />
            </div>
            <div class="form-group">
              <label class="form-label">Nomor Rekening</label>
              <input v-model="storeForm.bank_account_number" type="text" class="input" placeholder="231407343" />
            </div>
            <div class="form-group">
              <label class="form-label">Atas Nama Rekening</label>
              <input v-model="storeForm.bank_account_holder" type="text" class="input" placeholder="PT Global Bagja Wiratama" />
            </div>
          </div>

          <h4 class="modal-section-heading">Format Nomor Dokumen &amp; Default Pajak</h4>
          <div class="form-grid" style="margin-bottom: 16px">
            <div class="form-group">
              <label class="form-label">Awalan Format Delivery Note</label>
              <input v-model="storeForm.dn_prefix" type="text" class="input" placeholder="DN/GWB/2026/" />
              <div class="text-xs text-muted" style="margin-top: 4px">
                Pratinjau nomor berikutnya: <code>{{ storeForm.dn_prefix }}{{ String(storeForm.dn_next_seq || 1).padStart(3, '0') }}</code> (tidak mengubah DN lama)
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Awalan Format Faktur Penjualan</label>
              <input v-model="storeForm.invoice_prefix" type="text" class="input" placeholder="FP/GWB/2026/" />
              <div class="text-xs text-muted" style="margin-top: 4px">
                Pratinjau nomor berikutnya: <code>{{ storeForm.invoice_prefix }}{{ String(storeForm.invoice_next_seq || 1).padStart(3, '0') }}</code>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Default PPN Delivery Note (%)</label>
              <FormattedNumberInput v-model="storeForm.default_ppn_percent" :min="0" :max="100" plain placeholder="Isi PPN" class="input num" />
            </div>
            <div class="form-group">
              <label class="form-label">Default PPN Purchase Order (%)</label>
              <FormattedNumberInput v-model="storeForm.default_pph_percent" :min="0" :max="100" plain placeholder="Isi PPN" class="input num" />
            </div>
          </div>

          <div style="display: flex; justify-content: flex-end">
            <button type="submit" class="btn btn-primary" :disabled="storeSaving">
              <Save :size="16" />
              {{ storeSaving ? dict.common.saving : dict.settings.saveCompanyBtn }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <template v-else-if="activeTab === 'master-data'">
      <div class="settings-master-banner">
        <div style="display: flex; align-items: center; gap: 10px">
          <CheckCircle2 :size="17" class="text-brand" style="flex-shrink: 0" />
          <div class="text-sm">
            <template v-if="isEn">
              Additions or removals to <strong>Sizes</strong> and <strong>Units</strong> are saved automatically and available across all forms. Manage item names &amp; JR Care numbers directly in <strong>Item Master</strong>.
            </template>
            <template v-else>
              Penambahan atau penghapusan pada <strong>Ukuran</strong> dan <strong>Satuan</strong> otomatis tersimpan dan tersedia di seluruh form. Nama barang &amp; No. JR Care dikelola langsung di tab <strong>Master Barang</strong>.
            </template>
          </div>
        </div>
        <span v-if="storeSaving" class="badge badge-info">{{ dict.common.saving }}</span>
        <span v-else class="badge badge-success">{{ isEn ? 'Auto-Save On' : 'Simpan Otomatis Aktif' }}</span>
      </div>

      <div class="grid-2">
        <section class="card settings-list-card">
          <div class="card-header">
            <div style="display: flex; align-items: center; gap: 10px">
              <div class="kpi-icon brand" style="width: 34px; height: 34px; border-radius: 10px">
                <Ruler :size="16" />
              </div>
              <div>
                <h2 class="card-title">{{ isEn ? 'Size Options' : 'Pengaturan Ukuran' }}</h2>
                <p class="card-subtitle">{{ isEn ? 'Size dropdown in Item Master' : 'Pilihan ukuran di Master Barang' }}</p>
              </div>
            </div>
            <span class="badge badge-success num">{{ storeForm.size_options.length }}</span>
          </div>

          <div class="card-body settings-list-body">
            <form class="settings-add-row" @submit.prevent="addChip('size')">
              <input v-model="newSizeInput" type="text" class="input input-sm" :placeholder="isEn ? 'Add size (e.g. 1.6mm, M, L)' : 'Tambah ukuran (mis. 1.6mm, M, L)'" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="storeSaving || !newSizeInput.trim()">
                <Plus :size="14" />
                {{ dict.common.add }}
              </button>
            </form>
            <div v-if="storeForm.size_options.length > 5" class="input-icon-wrap" style="margin-top: 8px">
              <Search :size="13" class="input-icon-left" />
              <input v-model="sizeFilter" type="text" class="input input-sm input-with-icon" :placeholder="isEn ? 'Search size...' : 'Cari ukuran...'" />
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
                  :title="dict.common.delete"
                  :disabled="storeSaving"
                  @click="removeChip('size', row.idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
              <div v-if="filteredSizes.length === 0" class="settings-option-empty">{{ dict.common.noData }}</div>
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
                <h2 class="card-title">{{ isEn ? 'Unit Options' : 'Pengaturan Satuan' }}</h2>
                <p class="card-subtitle">{{ isEn ? 'Unit dropdown across all forms' : 'Pilihan satuan di seluruh form' }}</p>
              </div>
            </div>
            <span class="badge badge-warning num">{{ storeForm.unit_options.length }}</span>
          </div>

          <div class="card-body settings-list-body">
            <form class="settings-add-row" @submit.prevent="addChip('unit')">
              <input v-model="newUnitInput" type="text" class="input input-sm" :placeholder="isEn ? 'Add unit (e.g. Box, pcs, set)' : 'Tambah satuan (mis. bh, Box, pcs)'" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="storeSaving || !newUnitInput.trim()">
                <Plus :size="14" />
                {{ dict.common.add }}
              </button>
            </form>
            <div v-if="storeForm.unit_options.length > 5" class="input-icon-wrap" style="margin-top: 8px">
              <Search :size="13" class="input-icon-left" />
              <input v-model="unitFilter" type="text" class="input input-sm input-with-icon" :placeholder="isEn ? 'Search unit...' : 'Cari satuan...'" />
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
                  :title="dict.common.delete"
                  :disabled="storeSaving"
                  @click="removeChip('unit', row.idx)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
              <div v-if="filteredUnits.length === 0" class="settings-option-empty">{{ dict.common.noData }}</div>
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
            <input v-model="itemSearch" type="text" class="input input-sm input-with-icon" placeholder="Cari kode, JR Care, nama..." />
          </div>
          <span class="badge badge-neutral">{{ filteredItems.length }} barang</span>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="filteredItems.length > 0" class="table">
          <thead>
            <tr>
              <th style="width: 44px" class="text-center">#</th>
              <th class="col-entity">Barang &amp; Ukuran</th>
              <th style="width: 210px">Harga Default (Rp.)</th>
              <th>Foto Barang</th>
              <th class="text-right" style="width: 140px">Simpan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, idx) in paginatedItems" :key="item.id">
              <td class="text-center text-xs text-muted num">{{ (itemsPage - 1) * itemsPageSize + idx + 1 }}</td>
              <td class="col-entity">
                <div class="item-cell">
                  <button
                    v-if="drafts[item.id]?.foto && !brokenFotoIds[item.id]"
                    type="button"
                    class="thumb-btn thumb-sm"
                    title="Klik untuk perbesar foto"
                    @click="lightbox = { src: drafts[item.id].foto, title: `${item.nama} (${item.ukuran})`, subtitle: item.kode }"
                  >
                    <img :src="drafts[item.id].foto" :alt="item.nama" @error="brokenFotoIds[item.id] = true" />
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
                      <code>{{ item.kode }}</code>
                      <template v-if="item.code_jr_care"> &bull; JR Care: <code>{{ item.code_jr_care }}</code></template>
                      &bull; Satuan: <strong>{{ item.satuan }}</strong> &bull; Avail: {{ item.available_stock ?? item.stok }}
                    </div>
                  </div>
                </div>
              </td>
              <td>
                <div class="input-addon-wrap">
                  <span class="input-addon left">Rp.</span>
                  <FormattedNumberInput v-model="drafts[item.id].harga" :min="0" placeholder="Isi harga satuan" class="num font-semibold" />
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

    <section v-else-if="isMaster && activeTab === 'users'" class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <UserCog :size="18" style="color: #d97706" />
            Manajemen Akun Master &amp; Administrator
          </h2>
          <p class="card-subtitle">
            Pembuatan, aktivasi, dan penonaktifan akun hanya dapat dikelola oleh Master (Atasan).
          </p>
        </div>
        <div class="toolbar-group">
          <template v-if="users.length > 0">
            <span class="badge badge-success">{{ activeUsersCount }} Aktif</span>
            <span v-if="inactiveUsersCount > 0" class="badge badge-danger">{{ inactiveUsersCount }} Nonaktif</span>
          </template>
          <button type="button" class="btn btn-primary" @click="openCreateUser">
            <UserPlus :size="16" />
            Buat Akun Baru
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="users.length > 0" class="table">
          <thead>
            <tr>
              <th class="col-entity">Pengguna</th>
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
              <td class="col-entity">
                <div style="display: flex; align-items: center; gap: 10px">
                  <div
                    class="user-avatar"
                    :class="u.role === 'master' ? 'avatar-master' : 'avatar-admin'"
                    style="width: 34px; height: 34px; font-size: 12px"
                  >
                    {{ userInitials(u.name) }}
                  </div>
                  <div class="font-bold">
                    {{ u.name }}
                    <span v-if="u.id === authState.user?.id" class="badge badge-info" style="margin-left: 6px">Anda</span>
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
        v-if="users.length > 0"
        v-model:page="usersPage"
        v-model:page-size="usersPageSize"
        :total="users.length"
        item-label="akun"
      />
    </section>

    <ModalDialog
      :open="itemModalOpen"
      :title="itemEditingId ? 'Edit Master Barang' : 'Tambah Master Barang'"
      subtitle="Input Nama Barang, Kode Barang, Code JR Care, Ukuran, Satuan, dan Stok dalam satu form"
      size="md"
      accent="emerald"
      @close="itemModalOpen = false"
    >
      <template #icon><Boxes :size="19" /></template>
      <form id="settings-master-item-form" @submit.prevent="submitMasterItem">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">{{ dict.common.itemName }} <span class="req">*</span></label>
            <input v-model="itemForm.nama" type="text" class="input" placeholder="Mis. K. Wire 1,6 mm / Sarung Tangan" required />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.common.jrCareCode }}</label>
            <input v-model="itemForm.code_jr_care" type="text" class="input" placeholder="Mis. JRC-KW-16 / 12345" />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.common.itemCode }} <span class="req">*</span></label>
            <input v-model="itemForm.kode" type="text" class="input" placeholder="Mis. BRG-001" required />
          </div>
          <div class="form-group">
            <label class="form-label">{{ dict.common.spec }} ({{ isEn ? 'Optional' : 'Opsional' }})</label>
            <input v-model="itemForm.spesifikasi" type="text" class="input" placeholder="Mis. Stainless 316L / Steril" />
          </div>
          <div class="form-group">
            <label class="form-label">Ukuran <span class="req">*</span></label>
            <SearchableSelect v-model="itemForm.ukuran" :options="sizeSelectOptions" placeholder="-- Pilih ukuran --" required />
          </div>
          <div class="form-group">
            <label class="form-label">Satuan <span class="req">*</span></label>
            <SearchableSelect v-model="itemForm.satuan" :options="unitSelectOptions" placeholder="-- Pilih satuan --" required />
          </div>
          <div class="form-group">
            <label class="form-label">Harga Satuan (Rp.)</label>
            <FormattedNumberInput v-model="itemForm.harga" :min="0" placeholder="Isi harga satuan" class="input num" />
          </div>
          <div v-if="!itemEditingId" class="form-group">
            <label class="form-label">Stok Awal</label>
            <FormattedNumberInput v-model="itemForm.stok_awal" :min="0" plain placeholder="Isi stok awal" class="input num" />
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="itemModalOpen = false">Batal</button>
        <button type="submit" form="settings-master-item-form" class="btn btn-primary" :disabled="itemSaving">
          {{ itemSaving ? 'Menyimpan...' : 'Simpan Barang' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="customerModalOpen"
      :title="customerEditingId ? 'Edit Master Customer' : 'Tambah Customer / Rumah Sakit'"
      subtitle="Customer yang disimpan otomatis tersedia di dropdown PO, Barang Keluar, dan Pembayaran"
      size="md"
      accent="emerald"
      @close="customerModalOpen = false"
    >
      <template #icon><Building2 :size="19" /></template>
      <form id="settings-customer-form" @submit.prevent="submitCustomer">
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Nama Customer / Rumah Sakit <span class="req">*</span></label>
            <input v-model="customerForm.name" type="text" class="input" placeholder="Mis. RSUD. KARDINAH" required />
          </div>
          <div class="form-group full">
            <label class="form-label">Alamat Lengkap</label>
            <input v-model="customerForm.address" type="text" class="input" placeholder="Jl. AIP. KS. Tubun No. 2, Tegal" />
          </div>
          <div class="form-group">
            <label class="form-label">Nomor Telepon</label>
            <input v-model="customerForm.phone" type="text" class="input" placeholder="0283-xxxxxx" />
          </div>
          <div class="form-group">
            <label class="form-label">Email</label>
            <input v-model="customerForm.email" type="email" class="input" placeholder="pengadaan@rs.go.id" />
          </div>
          <div class="form-group">
            <label class="form-label">NIB</label>
            <input v-model="customerForm.nib" type="text" class="input" placeholder="Nomor Induk Berusaha" />
          </div>
          <div class="form-group">
            <label class="form-label">NPWP</label>
            <input v-model="customerForm.npwp" type="text" class="input" placeholder="XX.XXX.XXX.X-XXX.XXX" />
          </div>
          <div class="form-group full" style="margin-bottom: 0">
            <label class="form-label">Informasi Tambahan / Catatan</label>
            <input v-model="customerForm.notes" type="text" class="input" placeholder="PIC bagian pengadaan / termin pembayaran" />
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="customerModalOpen = false">Batal</button>
        <button type="submit" form="settings-customer-form" class="btn btn-primary" :disabled="customerSaving">
          {{ customerSaving ? 'Menyimpan...' : 'Simpan Customer' }}
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="userModalOpen"
      title="Buat Akun Pengguna Baru"
      subtitle="Tambahkan akun Administrator gudang atau akun Master tambahan"
      size="md"
      accent="amber"
      @close="userModalOpen = false"
    >
      <template #icon><UserPlus :size="20" /></template>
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
          <input v-model="userForm.password" type="password" class="input" placeholder="Minimal 6 karakter" minlength="6" required />
        </div>
        <div class="form-group" style="margin-bottom: 0">
          <label class="form-label">Peran Akun (Role) <span class="req">*</span></label>
          <SearchableSelect v-model="userForm.role" :options="roleSelectOptions" required />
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
      :open="Boolean(deleteItemTarget)"
      title="Hapus Master Barang"
      :message="
        deleteItemTarget
          ? `Hapus '${deleteItemTarget.nama}' (${deleteItemTarget.kode})? Jika barang sudah memiliki transaksi, gunakan Nonaktifkan.`
          : ''
      "
      confirm-text="Ya, Hapus"
      variant="danger"
      :loading="deletingItem"
      @confirm="confirmDeleteMasterItem"
      @close="deleteItemTarget = null"
    />

    <ConfirmModal
      :open="Boolean(deleteCustomerTarget)"
      title="Hapus Customer"
      :message="
        deleteCustomerTarget
          ? `Hapus customer '${deleteCustomerTarget.name}'? Customer yang sudah memiliki transaksi tidak dapat dihapus (gunakan Nonaktifkan).`
          : ''
      "
      confirm-text="Ya, Hapus"
      variant="danger"
      :loading="deletingCustomer"
      @confirm="confirmDeleteCustomer"
      @close="deleteCustomerTarget = null"
    />

    <ConfirmModal
      :open="Boolean(toggleUserTarget)"
      :title="toggleUserTarget?.is_active === false ? 'Aktifkan Kembali Akun' : 'Nonaktifkan Akun Pengguna'"
      :message="
        toggleUserTarget
          ? toggleUserTarget.is_active === false
            ? `Aktifkan kembali akun '${toggleUserTarget.name}' (${toggleUserTarget.email})?`
            : `Nonaktifkan akun '${toggleUserTarget.name}' (${toggleUserTarget.email})?`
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
        deleteUserTarget ? `Hapus akun '${deleteUserTarget.name}' (${deleteUserTarget.email})?` : ''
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
