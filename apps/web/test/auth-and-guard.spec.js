import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import { apiClient, authApi, ApiError } from '@/api'
import { useAuthStore } from '@/stores/auth'
import AdminLoginView from '@/views/admin/AdminLoginView.vue'

describe('Tahap B & L — Authentication, Owner-Only RBAC, Route Guard & Login UI', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    apiClient.clearAccessToken()
    vi.restoreAllMocks()
  })

  it('logs in OWNER via API + /auth/me without saving credentials or tokens to LocalStorage', async () => {
    vi.spyOn(authApi, 'login').mockResolvedValue({
      data: {
        accessToken: 'owner-access-jwt',
        tokenScope: 'WEB_ADMIN',
        user: { id: 'owner-1', username: 'owner_cm', fullName: 'Pemilik Toko', role: 'OWNER' },
      },
    })
    vi.spyOn(authApi, 'me').mockResolvedValue({
      data: {
        tokenScope: 'WEB_ADMIN',
        user: { id: 'owner-1', username: 'owner_cm', fullName: 'Pemilik Toko', role: 'OWNER' },
      },
    })

    const authStore = useAuthStore()
    const result = await authStore.login('owner_cm', 'SecureOwnerPass#1')

    expect(result.success).toBe(true)
    expect(authStore.isAuthenticated).toBe(true)
    expect(authStore.user.role).toBe('OWNER')
    expect(apiClient.getAccessToken()).toBe('owner-access-jwt')
    expect(localStorage.length).toBe(0)
  })

  it('rejects CASHIER role attempting WEB_ADMIN login (403 FORBIDDEN_ROLE)', async () => {
    vi.spyOn(authApi, 'login').mockRejectedValue(
      new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: 'Hanya akun OWNER yang dapat masuk melalui WEB_ADMIN.',
      }),
    )

    const authStore = useAuthStore()
    const result = await authStore.login('kasir_1', 'CashierPass#1')

    expect(result.success).toBe(false)
    expect(result.code).toBe('FORBIDDEN_ROLE')
    expect(authStore.isAuthenticated).toBe(false)
    expect(apiClient.getAccessToken()).toBeNull()
  })

  it('calls backend logout API and clears in-memory auth state', async () => {
    apiClient.setAccessToken('active-jwt')
    const logoutSpy = vi.spyOn(authApi, 'logout').mockResolvedValue({ data: { loggedOut: true } })

    const authStore = useAuthStore()
    authStore.user = { id: 'owner-1', username: 'owner', fullName: 'Owner', role: 'OWNER' }
    authStore.tokenScope = 'WEB_ADMIN'

    await authStore.logout()

    expect(logoutSpy).toHaveBeenCalledTimes(1)
    expect(authStore.isAuthenticated).toBe(false)
    expect(apiClient.getAccessToken()).toBeNull()
  })

  it('protects /admin routes via bootstrapSession and redirects unauthenticated visits to /admin/login', async () => {
    vi.spyOn(authApi, 'refresh').mockRejectedValue(
      new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'No cookie' }),
    )

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/admin/login', name: 'admin-login', component: { template: '<div>Login</div>' }, meta: { guestOnly: true } },
        { path: '/admin/dashboard', name: 'admin-dashboard', component: { template: '<div>Dashboard</div>' }, meta: { requiresAuth: true } },
      ],
    })

    router.beforeEach(async (to) => {
      const authStore = useAuthStore()
      if (!authStore.initialized) await authStore.bootstrapSession()
      if (to.meta.requiresAuth && !authStore.isAuthenticated) {
        return { path: '/admin/login', query: { redirect: to.fullPath } }
      }
      return true
    })

    await router.push('/admin/dashboard')
    await router.isReady()
    expect(router.currentRoute.value.path).toBe('/admin/login')
  })

  it('renders AdminLoginView without any hardcoded DEMO_ADMIN credentials or autofill button', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/admin/login', component: AdminLoginView },
      ],
    })
    await router.push('/admin/login')
    await router.isReady()

    const wrapper = mount(AdminLoginView, {
      global: { plugins: [router] },
    })

    expect(wrapper.text()).not.toContain('admin123')
    expect(wrapper.find('[data-testid="demo-credentials"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="admin-login-submit"]').exists()).toBe(true)
  })
})
