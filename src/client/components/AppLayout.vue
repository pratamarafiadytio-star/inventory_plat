<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Boxes,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  LogOut,
  Menu,
  PackageMinus,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Search,
  Settings,
  ShieldCheck,
  Truck,
  UserCog,
  Warehouse,
  X,
} from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useBranding } from '@/composables/useBranding'
import { useI18n } from '@/composables/useI18n'
import { useRealtimeSync } from '@/composables/useRealtimeSync'
import { useToast } from '@/composables/useToast'
import { api, moduleSyncVersions, prefetchRouteData } from '@/lib/api'
import { preloadRouteChunk } from '@/router'
import { formatDateID, todayISO } from '@/lib/format'

const route = useRoute()
const router = useRouter()
const { state: authState, isMaster, logout } = useAuth()
const { branding, loadBranding } = useBranding()
const { locale, dict, isEn, setLocale, toggleLocale } = useI18n()
const { state: syncState, checkNow } = useRealtimeSync()
const { toasts, dismiss, info, success } = useToast()

const mobileOpen = ref(false)
const scrollAreaRef = ref<HTMLElement | null>(null)
const logoLoadError = ref(false)

onMounted(() => {
  loadBranding()
  void api.settings
    .get()
    .then((res) => {
      const serverLang = res.settings.language
      if ((serverLang === 'id' || serverLang === 'en') && !window.localStorage.getItem('stokruang_locale')) {
        setLocale(serverLang)
      }
    })
    .catch(() => {})
})

watch(
  () => moduleSyncVersions.settings,
  (next, prev) => {
    if (prev !== undefined && next !== prev) {
      void loadBranding(true)
    }
  },
)

function handleToggleLanguage() {
  toggleLocale()
  const next = locale.value
  void api.settings.update({ language: next }).catch(() => {})
  info(next === 'en' ? 'Language switched to English.' : 'Bahasa diubah ke Bahasa Indonesia.')
}

async function handleManualSync() {
  const changed = await checkNow()
  if (changed.length > 0) {
    success(
      isEn.value
        ? `Data refreshed (${changed.length} module(s) updated).`
        : `Data diperbarui (${changed.length} modul berubah).`,
    )
  } else {
    info(
      isEn.value
        ? 'Data is already up to date.'
        : 'Data sudah paling baru — tidak ada perubahan.',
    )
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

const navGroups = computed<Array<{ label: string; items: NavItem[] }>>(() => {
  const n = dict.value.nav
  return [
    {
      label: n.groupMain,
      items: [
        { to: '/', label: n.dashboard, icon: Warehouse, exact: true },
        { to: '/pencarian-cepat', label: n.quickSearch, icon: Search },
        { to: '/barang', label: n.items, icon: Boxes },
      ],
    },
    {
      label: n.groupSales,
      items: [
        { to: '/pesanan', label: n.pos, icon: Truck },
        { to: '/delivery-note', label: n.deliveryNotes, icon: FileCheck2 },
        { to: '/faktur-penjualan', label: n.salesInvoices, icon: FileText },
        { to: '/retur-barang', label: n.returns, icon: RotateCcw },
        { to: '/pembayaran', label: n.customerPayments, icon: CreditCard },
      ],
    },
    {
      label: n.groupWarehouse,
      items: [
        { to: '/barang-masuk', label: n.stockIn, icon: PackagePlus },
        { to: '/barang-keluar', label: n.stockOut, icon: PackageMinus },
        {
          to: '/resep-atasan',
          label: isMaster.value ? n.recipesMaster : n.recipesAdmin,
          icon: ClipboardList,
        },
        { to: '/stock-opname', label: n.stockOpname, icon: ScanBarcode },
      ],
    },
    {
      label: n.groupControl,
      items: [
        { to: '/laporan', label: n.reports, icon: FileSpreadsheet },
        { to: '/riwayat-aktivitas', label: n.activities, icon: History },
        { to: '/pengaturan', label: n.settings, icon: Settings },
      ],
    },
  ]
})

const pageTitle = computed(() => {
  const n = dict.value.nav
  const map: Record<string, string> = {
    dashboard: n.dashboard,
    'quick-search': n.quickSearch,
    items: n.items,
    pos: n.pos,
    'delivery-notes': n.deliveryNotes,
    'sales-invoices': n.salesInvoices,
    returns: n.returns,
    'customer-payments': n.customerPayments,
    'stock-in': n.stockIn,
    'stock-out': n.stockOut,
    recipes: isMaster.value ? n.recipesMaster : n.recipesAdmin,
    'stock-opname': n.stockOpname,
    reports: n.reports,
    activities: n.activities,
    settings: n.settings,
  }
  const key = String(route.name || '')
  return map[key] || String(route.meta.title || branding.storeName || 'Stokruang')
})

const currentRoleLabel = computed(() =>
  isMaster.value ? dict.value.nav.roleMaster : dict.value.nav.roleAdmin,
)

const todayFormatted = computed(() => {
  if (isEn.value) {
    return new Date().toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  }
  return formatDateID(todayISO())
})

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

function handleNavPrefetch(path: string) {
  preloadRouteChunk(path)
  prefetchRouteData(path)
}

async function handleLogout() {
  await logout()
  info(isEn.value ? 'You have signed out.' : 'Anda telah keluar dari sesi.')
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
            @mouseenter="handleNavPrefetch(item.to)"
            @focus="handleNavPrefetch(item.to)"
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
            <div class="user-mini-name">{{ authState.user?.name || (isEn ? 'Staff' : 'Petugas') }}</div>
            <div class="user-mini-role">
              <UserCog v-if="isMaster" :size="11" />
              <ShieldCheck v-else :size="11" />
              <span>{{ currentRoleLabel }}</span>
            </div>
          </div>
          <button type="button" class="btn-logout-mini" :title="dict.nav.logout" @click="handleLogout">
            <LogOut :size="16" />
          </button>
        </div>
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <div class="topbar-left">
          <button
            type="button"
            class="mobile-menu-btn"
            :aria-label="isEn ? 'Open menu' : 'Buka menu'"
            @click="mobileOpen = true"
          >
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
            style="gap: 5px; font-weight: 700"
            :title="
              isEn
                ? 'Switch language to Bahasa Indonesia (ID)'
                : 'Ganti bahasa ke Bahasa Inggris (EN)'
            "
            @click="handleToggleLanguage"
          >
            <Globe :size="13" />
            <span class="sync-status-label">{{ locale === 'en' ? 'EN' : 'ID' }}</span>
          </button>
          <button
            type="button"
            class="sync-status-btn"
            :class="{
              'is-realtime': syncState.mode === 'realtime',
              'is-checking': syncState.checking || syncState.mode === 'connecting',
            }"
            :disabled="syncState.checking"
            :title="
              isEn
                ? 'Click to check for database updates.'
                : 'Klik untuk menyinkronkan perubahan data terbaru.'
            "
            @click="handleManualSync"
          >
            <span class="sync-dot" :class="syncState.mode === 'realtime' ? 'dot-live' : 'dot-idle'" />
            <span class="sync-status-label">
              {{ syncState.mode === 'realtime' ? dict.nav.realtime : dict.nav.sync }}
            </span>
            <RefreshCw :size="12" :class="{ 'spin-icon': syncState.checking }" />
          </button>
          <span class="badge topbar-role-badge" :class="isMaster ? 'badge-master' : 'badge-admin'">
            <UserCog v-if="isMaster" :size="12" />
            <ShieldCheck v-else :size="12" />
            <span>{{ currentRoleLabel }}</span>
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
