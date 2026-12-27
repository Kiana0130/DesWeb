import { createRouter, createWebHistory } from 'vue-router'

import { STORE_PROFILE } from '@/data/store'
import AdminLayout from '@/layouts/AdminLayout.vue'
import CustomerLayout from '@/layouts/CustomerLayout.vue'
import { useAuthStore } from '@/stores/auth'
import AboutView from '@/views/customer/AboutView.vue'
import CartView from '@/views/customer/CartView.vue'
import CatalogView from '@/views/customer/CatalogView.vue'
import CheckoutView from '@/views/customer/CheckoutView.vue'
import HomeView from '@/views/customer/HomeView.vue'
import ProductDetailView from '@/views/customer/ProductDetailView.vue'
import NotFoundView from '@/views/NotFoundView.vue'
import AdminLoginView from '@/views/admin/AdminLoginView.vue'
import DashboardView from '@/views/admin/DashboardView.vue'
import OrdersManagementView from '@/views/admin/OrdersManagementView.vue'
import ProductsManagementView from '@/views/admin/ProductsManagementView.vue'

const routes = [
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
    meta: { title: 'Login Admin', guestOnly: true },
  },
  {
    path: '/admin',
    component: AdminLayout,
    meta: { requiresAuth: true },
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
        path: 'produk',
        name: 'admin-products',
        component: ProductsManagementView,
        meta: { title: 'Kelola Produk' },
      },
      {
        path: 'pesanan',
        name: 'admin-orders',
        component: OrdersManagementView,
        meta: { title: 'Kelola Pesanan' },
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

// Guard simulasi frontend: membaca Auth Store (Pinia aktif dari main.js).
router.beforeEach((to) => {
  const authStore = useAuthStore()
  const requiresAuth = to.matched.some((record) => record.meta?.requiresAuth)
  const guestOnly = to.matched.some((record) => record.meta?.guestOnly)

  if (requiresAuth && !authStore.isAuthenticated) {
    return { path: '/admin/login', replace: true }
  }
  if (guestOnly && authStore.isAuthenticated) {
    return { path: '/admin/dashboard', replace: true }
  }
  return true
})

router.afterEach((to) => {
  if (typeof document === 'undefined') return
  const pageTitle = to.meta?.title
  document.title = pageTitle ? `${pageTitle} · ${STORE_PROFILE.name}` : STORE_PROFILE.name
})

export default router
