<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ClipboardCheck,
  Crown,
  FileSpreadsheet,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  ShoppingBag,
  X,
} from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useBranding } from '@/composables/useBranding'
import { useToast } from '@/composables/useToast'
import { formatDateID, roleLabel, todayISO } from '@/lib/format'

const route = useRoute()
const router = useRouter()
const { state: authState, isMaster, logout } = useAuth()
const { branding, loadBranding } = useBranding()
const { toasts, dismiss, info } = useToast()

const mobileOpen = ref(false)
const scrollAreaRef = ref<HTMLElement | null>(null)
const logoLoadError = ref(false)

onMounted(() => {
  loadBranding()
})

watch(
  () => branding.storeLogo,
  () => {
    logoLoadError.value = false
  },
)

watch(
  () => route.fullPath,
  () => {
    scrollAreaRef.value?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
  },
)

interface NavItem {
  to: string
  label: string
  icon: typeof LayoutDashboard
  exact?: boolean
  badge?: string
}

const navGroups = computed<Array<{ label: string; items: NavItem[] }>>(() => [
  {
    label: 'Utama',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, exact: true },
      { to: '/barang', label: 'Data Barang', icon: Package },
    ],
  },
  {
    label: 'Operasional Gudang',
    items: isMaster.value
      ? [
          {
            to: '/resep-atasan',
            label: 'Resep Atasan',
            icon: FileSpreadsheet,
            badge: 'Master',
          },
          { to: '/stock-opname', label: 'Stock Opname', icon: ClipboardCheck },
        ]
      : [
          {
            to: '/resep-atasan',
            label: 'Daftar Resep',
            icon: FileSpreadsheet,
          },
          { to: '/barang-masuk', label: 'Barang Masuk', icon: ArrowDownToLine },
          { to: '/barang-keluar', label: 'Barang Keluar', icon: ArrowUpFromLine },
          { to: '/pesanan', label: 'Pesanan / PO', icon: ShoppingBag },
          { to: '/stock-opname', label: 'Stock Opname', icon: ClipboardCheck },
        ],
  },
  {
    label: 'Kontrol & Sistem',
    items: [
      { to: '/laporan', label: 'Laporan', icon: FileText },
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
          <Boxes v-else :size="20" />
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
              <Crown v-if="isMaster" :size="11" />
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
          <span class="badge topbar-role-badge" :class="isMaster ? 'badge-master' : 'badge-admin'">
            <Crown v-if="isMaster" :size="12" />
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
          <img src="/daysheet-logo.png" alt="DaySheet.id" class="footer-brand-logo" />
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
