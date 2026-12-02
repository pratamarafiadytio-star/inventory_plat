import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/composables/useAuth'

import LoginView from '@/views/LoginView.vue'
import DashboardView from '@/views/DashboardView.vue'
import ItemsView from '@/views/ItemsView.vue'
import RecipesView from '@/views/RecipesView.vue'
import StockInView from '@/views/StockInView.vue'
import StockOutView from '@/views/StockOutView.vue'
import PurchaseOrdersView from '@/views/PurchaseOrdersView.vue'
import StockOpnameView from '@/views/StockOpnameView.vue'
import ReportsView from '@/views/ReportsView.vue'
import ActivityLogView from '@/views/ActivityLogView.vue'
import SettingsView from '@/views/SettingsView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { public: true, title: 'Masuk — Stokruang' },
    },
    {
      path: '/',
      name: 'dashboard',
      component: DashboardView,
      meta: { title: 'Dashboard' },
    },
    {
      path: '/barang',
      name: 'items',
      component: ItemsView,
      meta: { title: 'Data Barang' },
    },
    {
      path: '/resep-atasan',
      name: 'recipes',
      component: RecipesView,
      meta: { title: 'Resep Atasan' },
    },
    {
      path: '/barang-masuk',
      name: 'stock-in',
      component: StockInView,
      meta: { title: 'Barang Masuk', adminOnly: true },
    },
    {
      path: '/barang-keluar',
      name: 'stock-out',
      component: StockOutView,
      meta: { title: 'Barang Keluar', adminOnly: true },
    },
    {
      path: '/pesanan',
      name: 'pos',
      component: PurchaseOrdersView,
      meta: { title: 'Pesanan / PO', adminOnly: true },
    },
    {
      path: '/stock-opname',
      name: 'stock-opname',
      component: StockOpnameView,
      meta: { title: 'Stock Opname' },
    },
    {
      path: '/laporan',
      name: 'reports',
      component: ReportsView,
      meta: { title: 'Laporan' },
    },
    {
      path: '/riwayat-aktivitas',
      alias: '/riwayat',
      name: 'activities',
      component: ActivityLogView,
      meta: { title: 'Riwayat Aktivitas' },
    },
    {
      path: '/pengaturan',
      name: 'settings',
      component: SettingsView,
      meta: { title: 'Pengaturan' },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

router.beforeEach(async (to) => {
  const { state, init } = useAuth()
  if (!state.initialized) {
    await init()
  }

  if (to.meta.public) {
    if (state.user) return { path: '/' }
    return true
  }

  if (!state.user) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }

  if (to.meta.adminOnly && state.user.role === 'master') {
    return { path: '/resep-atasan' }
  }

  return true
})

export default router
