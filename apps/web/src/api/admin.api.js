import { apiClient } from '@/api/httpClient'

export const adminApi = {
  // Users (Owner manages Cashiers; no public Owner registration)
  listUsers() {
    return apiClient.get('/users')
  },

  createCashier(payload) {
    return apiClient.post('/users', payload)
  },

  updateUser(userId, payload) {
    return apiClient.patch(`/users/${encodeURIComponent(userId)}`, payload)
  },

  // Devices
  listDevices() {
    return apiClient.get('/devices')
  },

  activateDevice(deviceId) {
    return apiClient.post(`/devices/${encodeURIComponent(deviceId)}/activate`, {})
  },

  revokeDevice(deviceId) {
    return apiClient.post(`/devices/${encodeURIComponent(deviceId)}/revoke`, {})
  },

  // Store Settings
  getSettings() {
    return apiClient.get('/settings')
  },

  updateSettings(payload) {
    return apiClient.patch('/settings', payload)
  },
}
