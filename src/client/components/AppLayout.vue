<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Boxes,
  ClipboardList,
  FileSpreadsheet,
  History,
  LogOut,
  Menu,
  PackageMinus,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  Settings,
  ShieldCheck,
  Truck,
  UserCog,
  Warehouse,
  X,
} from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useBranding } from '@/composables/useBranding'
import { useRealtimeSync } from '@/composables/useRealtimeSync'
import { useToast } from '@/composables/useToast'
import { moduleSyncVersions } from '@/lib/api'
import { formatDateID, roleLabel, todayISO } from '@/lib/format'

const route = useRoute()
const router = useRouter()
const { state: authState, isMaster, logout } = useAuth()
const { branding, loadBranding } = useBranding()
const { state: syncState, checkNow } = useRealtimeSync()
const { toasts, dismiss, info, success } = useToast()

const mobileOpen = ref(false)
const scrollAreaRef = ref<HTMLElement | null>(null)
const logoLoadError = ref(false)

onMounted(() => {
  loadBranding()
})

watch(
  () => moduleSyncVersions.settings,
  (next, prev) => {
    if (prev !== undefined && next !== prev) {
      void loadBranding(true)
    }
  },
)

async function handleManualSync() {
  const changed = await checkNow()
  if (changed.length > 0) {
    success(`Data diperbarui dari Supabase (${changed.length} modul berubah).`)
  } else {
    info('Data sudah paling baru — tidak ada perubahan di Supabase.')
  }
}

watch(
  () => branding.storeLogo,
  () => {
    logoLoadError.value = false
  },
)

watch(
  () => route.fullPath,
  () => {
    if (scrollAreaRef.value) scrollAreaRef.value.scrollTop = 0
    window.scrollTo(0, 0)
  },
)

interface NavItem {
  to: string
  label: string
  icon: typeof Warehouse
  exact?: boolean
  badge?: string
}

const navGroups = computed<Array<{ label: string; items: NavItem[] }>>(() => [
  {
    label: 'Utama',
    items: [
      { to: '/', label: 'Dashboard', icon: Warehouse, exact: true },
      { to: '/barang', label: 'Data Barang', icon: Boxes },
    ],
  },
  {
    label: 'Operasional Gudang',
    items: isMaster.value
      ? [
          {
            to: '/resep-atasan',
            label: 'Resep Atasan',
            icon: ClipboardList,
            badge: 'Master',
          },
          { to: '/stock-opname', label: 'Stock Opname', icon: ScanBarcode },
        ]
      : [
          {
            to: '/resep-atasan',
            label: 'Daftar Resep',
            icon: ClipboardList,
          },
          { to: '/barang-masuk', label: 'Barang Masuk', icon: PackagePlus },
          { to: '/barang-keluar', label: 'Barang Keluar', icon: PackageMinus },
          { to: '/pesanan', label: 'Pesanan / PO', icon: Truck },
          { to: '/stock-opname', label: 'Stock Opname', icon: ScanBarcode },
        ],
  },
  {
    label: 'Kontrol & Sistem',
    items: [
      { to: '/laporan', label: 'Laporan', icon: FileSpreadsheet },
      { to: '/riwayat-aktivitas', label: 'Riwayat Aktivitas', icon: History },
      { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
    ],
  },
])

const pageTitle = computed(() => String(route.meta.title || branding.storeName || 'Stokruang'))
const todayFormatted = computed(() => formatDateID(todayISO()))

const userInitials = computed(() => {
  const n = (authState.user?.name || 'SR').trim()
  return n
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() || '')
    .join('')
})

function isNavActive(item: NavItem): boolean {
  if (item.exact) return route.path === '/'
  return route.path === item.to || route.path.startsWith(`${item.to}/`)
}

async function handleLogout() {
  await logout()
  info('Anda telah keluar dari sesi.')
  router.push('/login')
}
</script>

<template>
  <div class="app-shell">
    <div class="sidebar-backdrop" :class="{ open: mobileOpen }" @click="mobileOpen = false" />

    <aside class="sidebar" :class="{ open: mobileOpen }">
      <div class="sidebar-brand">
        <div class="brand-mark" :class="{ 'has-custom-logo': Boolean(branding.storeLogo) && !logoLoadError }">
          <img
            v-if="branding.storeLogo && !logoLoadError"
            :src="branding.storeLogo"
            :alt="branding.storeName"
            class="brand-mark-img"
            @error="logoLoadError = true"
          />
          <Warehouse v-else :size="20" />
        </div>
        <div class="brand-text">
          <span class="brand-name">{{ branding.storeName || 'Stokruang' }}</span>
          <span class="brand-sub">{{ branding.storeTagline || 'Inventori & Pesanan' }}</span>
        </div>
        <button
          type="button"
          class="sidebar-close-mobile"
          aria-label="Tutup menu"
          @click="mobileOpen = false"
        >
          <X :size="18" />
        </button>
      </div>

      <nav class="sidebar-nav">
        <div v-for="group in navGroups" :key="group.label" class="nav-group">
          <div class="nav-section-label">{{ group.label }}</div>
          <RouterLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            active-class=""
            exact-active-class=""
            class="nav-link"
            :class="{ 'nav-active': isNavActive(item) }"
            @click="mobileOpen = false"
          >
            <component :is="item.icon" :size="18" class="nav-icon" />
            <span class="nav-label">{{ item.label }}</span>
            <span v-if="item.badge" class="nav-pill-tag">{{ item.badge }}</span>
          </RouterLink>
        </div>
      </nav>

      <div class="sidebar-footer">
        <div class="user-card">
          <div class="user-avatar" :class="isMaster ? 'avatar-master' : 'avatar-admin'">
            {{ userInitials }}
          </div>
          <div class="user-mini">
            <div class="user-mini-name">{{ authState.user?.name || 'Petugas' }}</div>
            <div class="user-mini-role">
              <UserCog v-if="isMaster" :size="11" />
              <ShieldCheck v-else :size="11" />
              <span>{{ roleLabel(authState.user?.role) }}</span>
            </div>
          </div>
          <button type="button" class="btn-logout-mini" title="Keluar" @click="handleLogout">
            <LogOut :size="16" />
          </button>
        </div>
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="mobile-menu-btn" aria-label="Buka menu" @click="mobileOpen = true">
            <Menu :size="18" />
          </button>
          <div class="topbar-title-block">
            <h1 class="page-title">{{ pageTitle }}</h1>
            <div class="page-date-sub">{{ todayFormatted }}</div>
          </div>
        </div>

        <div class="topbar-right">
          <button
            type="button"
            class="sync-status-btn"
            :class="{
              'is-realtime': syncState.mode === 'realtime',
              'is-checking': syncState.checking || syncState.mode === 'connecting',
            }"
            :disabled="syncState.checking"
            :title="
              syncState.mode === 'realtime'
                ? 'Supabase Realtime aktif (otomatis update saat ada perubahan di database). Klik untuk cek manual.'
                : 'Mode hemat request (tanpa polling). Klik untuk cek apakah ada perubahan di Supabase.'
            "
            @click="handleManualSync"
          >
            <span class="sync-dot" :class="syncState.mode === 'realtime' ? 'dot-live' : 'dot-idle'" />
            <span class="sync-status-label">
              {{ syncState.mode === 'realtime' ? 'Realtime' : 'Sinkron' }}
            </span>
            <RefreshCw :size="12" :class="{ 'spin-icon': syncState.checking }" />
          </button>
          <span class="badge topbar-role-badge" :class="isMaster ? 'badge-master' : 'badge-admin'">
            <UserCog v-if="isMaster" :size="12" />
            <ShieldCheck v-else :size="12" />
            <span>{{ roleLabel(authState.user?.role) }}</span>
          </span>
        </div>
      </header>

      <div ref="scrollAreaRef" class="page-scroll">
        <main class="page-content">
          <slot />
        </main>
      </div>

      <footer class="app-footer">
        <a
          href="https://daysheet.id"
          target="_blank"
          rel="noopener noreferrer"
          class="footer-brand-link"
          title="Kunjungi daysheet.id"
        >
          <img src="/daysheet-logo.png" alt="DaySheet.id" decoding="async" class="footer-brand-logo" />
          <span class="footer-brand-sep" aria-hidden="true" />
          <span class="footer-brand-copy">
            &copy; {{ new Date().getFullYear() }} <strong>daysheet.id</strong> &bull; All rights reserved
          </span>
        </a>
      </footer>
    </div>

    <div class="toast-stack">
      <TransitionGroup name="toast-slide">
        <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">
          <span>{{ t.message }}</span>
          <button type="button" class="toast-close" @click="dismiss(t.id)">
            <X :size="15" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>
