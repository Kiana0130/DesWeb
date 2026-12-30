import { apiClient } from '@/api/httpClient'

export const SHOPPING_SOURCE_OPTIONS = [
  { value: 'BENGALON', label: 'Belanja ke Bengalon' },
  { value: 'SANGATTA', label: 'Belanja ke Sangatta' },
  { value: 'SALES_AGENT', label: 'Pesan Sales / Agen' },
  { value: 'OTHER', label: 'Lainnya' },
]

export function sourceChannelLabel(code) {
  return SHOPPING_SOURCE_OPTIONS.find((opt) => opt.value === code)?.label ?? code
}

export const shoppingNotesApi = {
  list({ sourceChannel, includeBought = true } = {}) {
    return apiClient.get('/shopping-notes', {
      query: {
        sourceChannel: sourceChannel || undefined,
        includeBought: includeBought === false ? 'false' : 'true',
      },
    })
  },

  create(payload) {
    return apiClient.post('/shopping-notes', payload)
  },

  update(id, payload) {
    return apiClient.patch(`/shopping-notes/${encodeURIComponent(id)}`, payload)
  },

  remove(id) {
    return apiClient.delete(`/shopping-notes/${encodeURIComponent(id)}`)
  },

  clearBought() {
    return apiClient.post('/shopping-notes/clear-bought', {})
  },
}
