import { createRouter, createWebHistory } from 'vue-router'

import { STORE_BRAND_FALLBACK } from '@/data/store'
import AdminLayout from '@/layouts/AdminLayout.vue'
import CustomerLayout from '@/layouts/CustomerLayout.vue'
import { useAuthStore } from '@/stores/auth'
import { useStoreProfileStore } from '@/stores/storeProfile'
import AboutView from '@/views/customer/AboutView.vue'
import CartView from '@/views/customer/CartView.vue'
import CatalogView from '@/views/customer/CatalogView.vue'
import CheckoutView from '@/views/customer/CheckoutView.vue'
import HomeView from '@/views/customer/HomeView.vue'
import ProductDetailView from '@/views/customer/ProductDetailView.vue'
import NotFoundView from '@/views/NotFoundView.vue'
import AdminLoginView from '@/views/admin/AdminLoginView.vue'
import AuditLogsView from '@/views/admin/AuditLogsView.vue'
import CategoriesManagementView from '@/views/admin/CategoriesManagementView.vue'
import DashboardView from '@/views/admin/DashboardView.vue'
import DevicesManagementView from '@/views/admin/DevicesManagementView.vue'
import GuideView from '@/views/admin/GuideView.vue'
import InventoryManagementView from '@/views/admin/InventoryManagementView.vue'
import OrdersManagementView from '@/views/admin/OrdersManagementView.vue'
import PosSalesView from '@/views/admin/PosSalesView.vue'
import PriceCheckView from '@/views/admin/PriceCheckView.vue'
import ProductsManagementView from '@/views/admin/ProductsManagementView.vue'
import PurchasesManagementView from '@/views/admin/PurchasesManagementView.vue'
import ReportsDashboardView from '@/views/admin/ReportsDashboardView.vue'
import SettingsView from '@/views/admin/SettingsView.vue'
import UsersManagementView from '@/views/admin/UsersManagementView.vue'

export const routes = [
  {
    path: '/',
    component: CustomerLayout,
    children: [
      {
        path: '',
        name: 'home',
        component: HomeView,
        meta: { title: 'Beranda' },
      },
      {
        path: 'katalog',
        name: 'catalog',
        component: CatalogView,
        meta: { title: 'Katalog Produk' },
      },
      {
        path: 'produk/:id',
        name: 'product-detail',
        component: ProductDetailView,
        meta: { title: 'Detail Produk' },
      },
      {
        path: 'keranjang',
        name: 'cart',
        component: CartView,
        meta: { title: 'Keranjang Belanja' },
      },
      {
        path: 'pemesanan',
        name: 'checkout',
        component: CheckoutView,
        meta: { title: 'Pemesanan' },
      },
      {
        path: 'tentang-kami',
        name: 'about',
        component: AboutView,
        meta: { title: 'Tentang Kami' },
      },
      {
        path: ':pathMatch(.*)*',
        name: 'not-found',
        component: NotFoundView,
        meta: { title: 'Halaman Tidak Ditemukan' },
      },
    ],
  },
  {
    path: '/admin/login',
    name: 'admin-login',
    component: AdminLoginView,
    meta: { title: 'Login Admin Owner', guestOnly: true },
  },
  {
    path: '/admin',
    component: AdminLayout,
    meta: { requiresAuth: true, requiresOwner: true },
    children: [
      {
        path: '',
        redirect: { name: 'admin-dashboard' },
      },
      {
        path: 'dashboard',
        name: 'admin-dashboard',
        component: DashboardView,
        meta: { title: 'Dashboard' },
      },
      {
        path: 'cek-harga',
        name: 'admin-price-check',
        component: PriceCheckView,
        meta: { title: 'Cek Harga & Belanja Kulakan' },
      },
      {
        path: 'panduan',
        name: 'admin-guide',
        component: GuideView,
        meta: { title: 'Panduan & Tutorial' },
      },
      {
        path: 'kategori',
        name: 'admin-categories',
        component: CategoriesManagementView,
        meta: { title: 'Kategori Produk' },
      },
      {
        path: 'produk',
        name: 'admin-products',
        component: ProductsManagementView,
        meta: { title: 'Kelola Produk' },
      },
      {
        path: 'inventaris',
        name: 'admin-inventory',
        component: InventoryManagementView,
        meta: { title: 'Inventaris & Stok' },
      },
      {
        path: 'pembelian',
        name: 'admin-purchases',
        component: PurchasesManagementView,
        meta: { title: 'Pembelian Stok' },
      },
      {
        path: 'pesanan',
        name: 'admin-orders',
        component: OrdersManagementView,
        meta: { title: 'Pesanan Website' },
      },
      {
        path: 'transaksi-pos',
        name: 'admin-pos-sales',
        component: PosSalesView,
        meta: { title: 'Riwayat Transaksi POS' },
      },
      {
        path: 'laporan',
        name: 'admin-reports',
        component: ReportsDashboardView,
        meta: { title: 'Laporan & HPP' },
      },
      {
        path: 'audit-log',
        name: 'admin-audit-logs',
        component: AuditLogsView,
        meta: { title: 'Audit Log Sistem' },
      },
      {
        path: 'pengguna',
        name: 'admin-users',
        component: UsersManagementView,
        meta: { title: 'Akun Kasir' },
      },
      {
        path: 'perangkat',
        name: 'admin-devices',
        component: DevicesManagementView,
        meta: { title: 'Perangkat POS' },
      },
      {
        path: 'pengaturan',
        name: 'admin-settings',
        component: SettingsView,
        meta: { title: 'Pengaturan Toko & PIN' },
      },
    ],
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
})

/**
 * Route guard UX — memulihkan sesi dari backend via HttpOnly refresh cookie + `/auth/me`.
 * Otorisasi keamanan final selalu ditegakkan server-side oleh NestJS RolesGuard & TokenScopeGuard.
 */
router.beforeEach(async (to) => {
  const requiresAuth = to.matched.some((record) => record.meta?.requiresAuth)
  const guestOnly = to.matched.some((record) => record.meta?.guestOnly)

  if (!requiresAuth && !guestOnly) {
    return true
  }

  const authStore = useAuthStore()
  if (!authStore.initialized) {
    await authStore.bootstrapSession()
  }

  if (requiresAuth && !authStore.isAuthenticated) {
    return {
      path: '/admin/login',
      query: to.fullPath && to.fullPath !== '/admin/dashboard' ? { redirect: to.fullPath } : undefined,
      replace: true,
    }
  }

  if (guestOnly && authStore.isAuthenticated) {
    return { path: '/admin/dashboard', replace: true }
  }

  return true
})

router.afterEach((to) => {
  if (typeof document === 'undefined') return
  const storeProfileStore = useStoreProfileStore()
  const storeName = storeProfileStore.storeName || STORE_BRAND_FALLBACK.storeName
  const pageTitle = to.meta?.title
  document.title = pageTitle ? `${pageTitle} · ${storeName}` : storeName
})

export default router
