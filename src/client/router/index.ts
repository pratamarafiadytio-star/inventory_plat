import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/composables/useAuth'

const viewLoaders = {
  login: () => import('@/views/LoginView.vue'),
  dashboard: () => import('@/views/DashboardView.vue'),
  items: () => import('@/views/ItemsView.vue'),
  recipes: () => import('@/views/RecipesView.vue'),
  stockIn: () => import('@/views/StockInView.vue'),
  stockOut: () => import('@/views/StockOutView.vue'),
  pos: () => import('@/views/PurchaseOrdersView.vue'),
  stockOpname: () => import('@/views/StockOpnameView.vue'),
  reports: () => import('@/views/ReportsView.vue'),
  activities: () => import('@/views/ActivityLogView.vue'),
  settings: () => import('@/views/SettingsView.vue'),
}

let prefetched = false

export function prefetchMainViews(isMaster = false) {
  if (prefetched) return
  prefetched = true

  const queue: Array<() => Promise<unknown>> = isMaster
    ? [
        viewLoaders.dashboard,
        viewLoaders.items,
        viewLoaders.recipes,
        viewLoaders.stockOpname,
        viewLoaders.reports,
        viewLoaders.activities,
        viewLoaders.settings,
      ]
    : [
        viewLoaders.dashboard,
        viewLoaders.items,
        viewLoaders.recipes,
        viewLoaders.stockIn,
        viewLoaders.stockOut,
        viewLoaders.pos,
        viewLoaders.stockOpname,
        viewLoaders.reports,
        viewLoaders.activities,
        viewLoaders.settings,
      ]

  const runNext = (idx: number) => {
    if (idx >= queue.length) return
    const schedule =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 1200 })
        : (cb: () => void) => setTimeout(cb, 80)

    schedule(() => {
      void queue[idx]().finally(() => runNext(idx + 1))
    })
  }

  runNext(0)
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: viewLoaders.login,
      meta: { public: true, title: 'Masuk — Stokruang' },
    },
    {
      path: '/',
      name: 'dashboard',
      component: viewLoaders.dashboard,
      meta: { title: 'Dashboard' },
    },
    {
      path: '/barang',
      name: 'items',
      component: viewLoaders.items,
      meta: { title: 'Data Barang' },
    },
    {
      path: '/resep-atasan',
      name: 'recipes',
      component: viewLoaders.recipes,
      meta: { title: 'Resep Atasan' },
    },
    {
      path: '/barang-masuk',
      name: 'stock-in',
      component: viewLoaders.stockIn,
      meta: { title: 'Barang Masuk', adminOnly: true },
    },
    {
      path: '/barang-keluar',
      name: 'stock-out',
      component: viewLoaders.stockOut,
      meta: { title: 'Barang Keluar', adminOnly: true },
    },
    {
      path: '/pesanan',
      name: 'pos',
      component: viewLoaders.pos,
      meta: { title: 'Pesanan / PO', adminOnly: true },
    },
    {
      path: '/stock-opname',
      name: 'stock-opname',
      component: viewLoaders.stockOpname,
      meta: { title: 'Stock Opname' },
    },
    {
      path: '/laporan',
      name: 'reports',
      component: viewLoaders.reports,
      meta: { title: 'Laporan' },
    },
    {
      path: '/riwayat-aktivitas',
      alias: '/riwayat',
      name: 'activities',
      component: viewLoaders.activities,
      meta: { title: 'Riwayat Aktivitas' },
    },
    {
      path: '/pengaturan',
      name: 'settings',
      component: viewLoaders.settings,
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
