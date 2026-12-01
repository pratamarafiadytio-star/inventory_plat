<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ClipboardCheck,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingBag,
  X,
} from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'

const route = useRoute()
const router = useRouter()
const { state: authState, logout } = useAuth()
const { toasts, dismiss, info } = useToast()

const mobileOpen = ref(false)

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  { to: '/barang', label: 'Data Barang', icon: Package },
  { to: '/barang-masuk', label: 'Barang Masuk', icon: ArrowDownToLine },
  { to: '/barang-keluar', label: 'Barang Keluar', icon: ArrowUpFromLine },
  { to: '/pesanan', label: 'Pesanan / PO', icon: ShoppingBag },
  { to: '/stock-opname', label: 'Stock Opname', icon: ClipboardCheck },
  { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
]

const pageTitle = computed(() => String(route.meta.title || 'Stokruang'))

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
        <div class="brand-mark">
          <Boxes :size="20" />
        </div>
        <div class="brand-text">
          <span class="brand-name">Stokruang</span>
          <span class="brand-sub">Inventori &amp; Pesanan</span>
        </div>
      </div>

      <nav class="sidebar-nav">
        <div class="nav-section-label">Menu Utama</div>
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="nav-link"
          :class="{ 'router-link-active': item.exact ? route.path === '/' : route.path.startsWith(item.to) }"
          @click="mobileOpen = false"
        >
          <component :is="item.icon" :size="18" />
          <span>{{ item.label }}</span>
        </RouterLink>
      </nav>

      <div class="sidebar-footer">
        <div class="user-mini">
          <div class="user-mini-name">{{ authState.user?.name || 'Petugas' }}</div>
          <div class="user-mini-email">{{ authState.user?.email || '' }}</div>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          style="color: #cbd5e1"
          title="Keluar"
          @click="handleLogout"
        >
          <LogOut :size="17" />
        </button>
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="mobile-menu-btn" aria-label="Buka menu" @click="mobileOpen = true">
            <Menu :size="18" />
          </button>
          <h1 class="page-title">{{ pageTitle }}</h1>
        </div>

        <div class="toolbar-group">
          <span
            class="badge"
            :class="authState.storageMode === 'supabase' ? 'badge-success' : 'badge-warning'"
            :title="
              authState.storageMode === 'supabase'
                ? 'Terhubung ke PostgreSQL Supabase'
                : 'Mode Demo Lokal (isi SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY di .dev.vars untuk koneksi Supabase)'
            "
          >
            <Database :size="12" />
            {{ authState.storageMode === 'supabase' ? 'Supabase PostgreSQL' : 'Mode Demo Lokal' }}
          </span>
        </div>
      </header>

      <main class="page-content">
        <slot />
      </main>
    </div>

    <div class="toast-stack">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">
        <span>{{ t.message }}</span>
        <button
          type="button"
          style="background: none; border: none; color: #94a3b8; cursor: pointer; padding: 0; display: flex"
          @click="dismiss(t.id)"
        >
          <X :size="15" />
        </button>
      </div>
    </div>
  </div>
</template>
