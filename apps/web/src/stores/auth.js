import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { apiClient, authApi, isApiError, mapApiErrorMessage } from '@/api'
import { clearLegacyOperationalStorage } from '@/utils/storage'

/**
 * Auth Store Panel Admin Owner Cahaya Maspul.
 *
 * Keamanan:
 * - Access token HANYA disimpan di memori (`apiClient`), tidak pernah di LocalStorage.
 * - Refresh token dikelola oleh backend melalui cookie HttpOnly (`cm_refresh_token`).
 * - Hanya akun dengan role `OWNER` dan scope `WEB_ADMIN` yang diizinkan mengakses panel admin.
 * - Otorisasi akhir tetap ditegakkan di backend pada setiap endpoint.
 */
export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)
  const tokenScope = ref(null)
  const initialized = ref(false)
  const loading = ref(false)
  const error = ref('')
  const forbiddenNotice = ref('')

  let bootstrapPromise = null
  let sessionExpiredCallback = null

  const isAuthenticated = computed(
    () => Boolean(user.value && user.value.role === 'OWNER' && tokenScope.value === 'WEB_ADMIN'),
  )

  const adminUser = computed(() =>
    user.value
      ? {
          id: user.value.id,
          username: user.value.username,
          fullName: user.value.fullName,
          name: user.value.fullName,
          role: user.value.role,
        }
      : null,
  )

  function clearSessionState({ reason = '' } = {}) {
    apiClient.clearAccessToken()
    user.value = null
    tokenScope.value = null
    if (reason) forbiddenNotice.value = reason
  }

  function registerSessionExpiredHandler(callback) {
    sessionExpiredCallback = typeof callback === 'function' ? callback : null
  }

  // Sinkronkan refresh otomatis dan expired session dari HTTP client terpusat
  apiClient.setAuthHandlers({
    onRefreshed(refreshData) {
      if (refreshData?.user && refreshData.user.role === 'OWNER') {
        user.value = refreshData.user
        tokenScope.value = refreshData.tokenScope ?? 'WEB_ADMIN'
      } else {
        clearSessionState({
          reason: 'Akses ditolak. Panel Admin hanya untuk akun Owner.',
        })
      }
    },
    onExpired() {
      const wasAuthenticated = isAuthenticated.value
      clearSessionState()
      if (wasAuthenticated && sessionExpiredCallback) {
        sessionExpiredCallback()
      }
    },
  })

  /**
   * Memulihkan sesi WEB_ADMIN saat reload halaman menggunakan refresh cookie HttpOnly
   * lalu memverifikasi identitas dan role terkini lewat `GET /api/v1/auth/me`.
   */
  async function bootstrapSession({ force = false } = {}) {
    clearLegacyOperationalStorage()

    if (initialized.value && !force) return isAuthenticated.value
    if (bootstrapPromise) return bootstrapPromise

    loading.value = true
    bootstrapPromise = (async () => {
      try {
        if (!apiClient.getAccessToken()) {
          await authApi.refresh()
        }

        const meRes = await authApi.me()
        const data = meRes.data ?? {}

        if (data.user?.role !== 'OWNER' || data.tokenScope !== 'WEB_ADMIN') {
          clearSessionState({
            reason: 'Akses ditolak. Panel Admin hanya diperuntukkan bagi akun Owner.',
          })
          return false
        }

        user.value = data.user
        tokenScope.value = data.tokenScope
        forbiddenNotice.value = ''
        return true
      } catch {
        clearSessionState()
        return false
      } finally {
        initialized.value = true
        loading.value = false
        bootstrapPromise = null
      }
    })()

    return bootstrapPromise
  }

  async function login(username, password) {
    loading.value = true
    error.value = ''
    forbiddenNotice.value = ''

    try {
      const loginRes = await authApi.login({ username, password })
      const loginData = loginRes.data ?? {}

      if (!loginData.accessToken) {
        throw new Error('Server tidak mengembalikan access token.')
      }

      apiClient.setAccessToken(loginData.accessToken)

      // Verifikasi sesi & role langsung ke /auth/me sebagai sumber kebenaran
      const meRes = await authApi.me()
      const meData = meRes.data ?? {}

      if (meData.user?.role !== 'OWNER' || meData.tokenScope !== 'WEB_ADMIN') {
        try {
          await authApi.logout()
        } catch {
          // Abaikan kegagalan logout saat sesi ditolak
        }
        clearSessionState({
          reason: 'Akses ditolak. Akun Kasir tidak dapat menggunakan Panel Admin Owner.',
        })
        return {
          success: false,
          code: 'FORBIDDEN_ROLE',
          message: 'Akses ditolak. Akun Kasir tidak memiliki izin masuk ke Panel Admin Owner.',
        }
      }

      user.value = meData.user
      tokenScope.value = meData.tokenScope
      initialized.value = true
      return { success: true, user: meData.user, adminUser: adminUser.value }
    } catch (err) {
      clearSessionState()
      const code = isApiError(err) ? err.code : 'LOGIN_FAILED'
      const message =
        code === 'FORBIDDEN_ROLE'
          ? 'Akses ditolak. Hanya akun Owner yang dapat masuk ke Panel Admin.'
          : code === 'UNAUTHORIZED' || code === 'INVALID_CREDENTIALS'
            ? 'Username atau password salah. Periksa kembali lalu coba lagi.'
            : mapApiErrorMessage(err, 'Username atau password salah.')
      error.value = message
      return { success: false, code, message }
    } finally {
      loading.value = false
    }
  }

  async function logout() {
    try {
      if (apiClient.getAccessToken()) {
        await authApi.logout()
      }
    } catch {
      // Tetap bersihkan state lokal bila token sudah kedaluwarsa/jaringan putus
    } finally {
      clearSessionState()
      initialized.value = true
    }
    return { success: true }
  }

  async function setOwnerPin({ currentPassword, pin, confirmPin }) {
    const res = await authApi.setOwnerPin({ currentPassword, pin, confirmPin })
    return res.data
  }

  return {
    user,
    adminUser,
    tokenScope,
    initialized,
    loading,
    error,
    forbiddenNotice,
    isAuthenticated,
    registerSessionExpiredHandler,
    bootstrapSession,
    login,
    logout,
    setOwnerPin,
    clearSessionState,
  }
})
