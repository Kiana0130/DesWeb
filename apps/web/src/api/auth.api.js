import { apiClient } from '@/api/httpClient'

export const authApi = {
  login({ username, password }) {
    return apiClient.post(
      '/auth/login',
      {
        username: String(username ?? '').trim(),
        password: String(password ?? ''),
        clientType: 'WEB_ADMIN',
      },
      { skipAuth: true, skipRefresh: true },
    )
  },

  me() {
    return apiClient.get('/auth/me')
  },

  refresh() {
    return apiClient.refreshSession()
  },

  logout() {
    return apiClient.post('/auth/logout', {}, { skipRefresh: true })
  },

  setOwnerPin({ currentPassword, pin, confirmPin }) {
    return apiClient.put('/auth/owner-pin', {
      currentPassword,
      pin,
      confirmPin,
    })
  },
}
