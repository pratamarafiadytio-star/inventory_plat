import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/composables/useAuth'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true, title: 'Masuk — Stokruang' },
    },
    {
      path: '/',
      name: 'dashboard',
      component: () => import('@/views/DashboardView.vue'),
      meta: { title: 'Dashboard' },
    },
    {
      path: '/barang',
      name: 'items',
      component: () => import('@/views/ItemsView.vue'),
      meta: { title: 'Data Barang' },
    },
    {
      path: '/resep-atasan',
      name: 'recipes',
      component: () => import('@/views/RecipesView.vue'),
      meta: { title: 'Resep Atasan' },
    },
    {
      path: '/barang-masuk',
      name: 'stock-in',
      component: () => import('@/views/StockInView.vue'),
      meta: { title: 'Barang Masuk', adminOnly: true },
    },
    {
      path: '/barang-keluar',
      name: 'stock-out',
      component: () => import('@/views/StockOutView.vue'),
      meta: { title: 'Barang Keluar', adminOnly: true },
    },
    {
      path: '/pesanan',
      name: 'pos',
      component: () => import('@/views/PurchaseOrdersView.vue'),
      meta: { title: 'Pesanan / PO', adminOnly: true },
    },
    {
      path: '/stock-opname',
      name: 'stock-opname',
      component: () => import('@/views/StockOpnameView.vue'),
      meta: { title: 'Stock Opname' },
    },
    {
      path: '/laporan',
      name: 'reports',
      component: () => import('@/views/ReportsView.vue'),
      meta: { title: 'Laporan' },
    },
    {
      path: '/riwayat-aktivitas',
      alias: '/riwayat',
      name: 'activities',
      component: () => import('@/views/ActivityLogView.vue'),
      meta: { title: 'Riwayat Aktivitas' },
    },
    {
      path: '/pengaturan',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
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
