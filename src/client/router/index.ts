import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/composables/useAuth'

const viewLoaders = {
  login: () => import('@/views/LoginView.vue'),
  dashboard: () => import('@/views/DashboardView.vue'),
  quickSearch: () => import('@/views/QuickItemSearchView.vue'),
  items: () => import('@/views/ItemsView.vue'),
  recipes: () => import('@/views/RecipesView.vue'),
  stockIn: () => import('@/views/StockInView.vue'),
  stockOut: () => import('@/views/StockOutView.vue'),
  pos: () => import('@/views/PurchaseOrdersView.vue'),
  deliveryNotes: () => import('@/views/DeliveryNotesView.vue'),
  salesInvoices: () => import('@/views/SalesInvoicesView.vue'),
  customerPayments: () => import('@/views/CustomerPaymentsView.vue'),
  returns: () => import('@/views/ReturnsView.vue'),
  stockOpname: () => import('@/views/StockOpnameView.vue'),
  reports: () => import('@/views/ReportsView.vue'),
  activities: () => import('@/views/ActivityLogView.vue'),
  settings: () => import('@/views/SettingsView.vue'),
}

const routePathToLoader: Record<string, () => Promise<unknown>> = {
  '/': viewLoaders.dashboard,
  '/pencarian-cepat': viewLoaders.quickSearch,
  '/barang': viewLoaders.items,
  '/pesanan': viewLoaders.pos,
  '/delivery-note': viewLoaders.deliveryNotes,
  '/faktur-penjualan': viewLoaders.salesInvoices,
  '/retur-barang': viewLoaders.returns,
  '/pembayaran': viewLoaders.customerPayments,
  '/barang-masuk': viewLoaders.stockIn,
  '/barang-keluar': viewLoaders.stockOut,
  '/resep-atasan': viewLoaders.recipes,
  '/stock-opname': viewLoaders.stockOpname,
  '/laporan': viewLoaders.reports,
  '/riwayat-aktivitas': viewLoaders.activities,
  '/pengaturan': viewLoaders.settings,
}

const preloadedPaths = new Set<string>()

export function preloadRouteChunk(path: string) {
  if (preloadedPaths.has(path)) return
  const loader = routePathToLoader[path]
  if (!loader) return
  preloadedPaths.add(path)
  void loader().catch(() => {
    preloadedPaths.delete(path)
  })
}

let prefetched = false

export function prefetchMainViews() {
  if (prefetched) return
  prefetched = true

  const paths = Object.keys(routePathToLoader)
  const batchSize = 3

  const runBatch = (startIdx: number) => {
    if (startIdx >= paths.length) return
    const schedule =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 450 })
        : (cb: () => void) => setTimeout(cb, 40)

    schedule(() => {
      const slice = paths.slice(startIdx, startIdx + batchSize)
      void Promise.allSettled(
        slice.map((p) => {
          preloadedPaths.add(p)
          return routePathToLoader[p]()
        }),
      ).finally(() => runBatch(startIdx + batchSize))
    })
  }

  runBatch(0)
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
      meta: { title: 'Beranda' },
    },
    {
      path: '/pencarian-cepat',
      name: 'quick-search',
      component: viewLoaders.quickSearch,
      meta: { title: 'Pencarian Cepat' },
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
      meta: { title: 'Resep Barang' },
    },
    {
      path: '/barang-masuk',
      name: 'stock-in',
      component: viewLoaders.stockIn,
      meta: { title: 'Barang Masuk' },
    },
    {
      path: '/barang-keluar',
      name: 'stock-out',
      component: viewLoaders.stockOut,
      meta: { title: 'Barang Keluar' },
    },
    {
      path: '/pesanan',
      name: 'pos',
      component: viewLoaders.pos,
      meta: { title: 'Pesanan Pembelian (PO)' },
    },
    {
      path: '/delivery-note',
      name: 'delivery-notes',
      component: viewLoaders.deliveryNotes,
      meta: { title: 'Surat Jalan' },
    },
    {
      path: '/faktur-penjualan',
      name: 'sales-invoices',
      component: viewLoaders.salesInvoices,
      meta: { title: 'Faktur Penjualan' },
    },
    {
      path: '/pembayaran',
      name: 'customer-payments',
      component: viewLoaders.customerPayments,
      meta: { title: 'Pembayaran Pelanggan' },
    },
    {
      path: '/retur-barang',
      name: 'returns',
      component: viewLoaders.returns,
      meta: { title: 'Retur Barang' },
    },
    {
      path: '/stock-opname',
      name: 'stock-opname',
      component: viewLoaders.stockOpname,
      meta: { title: 'Stok Opname' },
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

  return true
})

export default router
