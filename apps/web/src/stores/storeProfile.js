import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { mapApiErrorMessage, publicApi } from '@/api'
import { STORE_BRAND_FALLBACK } from '@/data/store'

export const useStoreProfileStore = defineStore('storeProfile', () => {
  const profile = ref({ ...STORE_BRAND_FALLBACK })
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')
  const stale = ref(false)
  let inFlight = null

  const storeName = computed(() => profile.value.storeName || STORE_BRAND_FALLBACK.storeName)
  const timezone = computed(() => profile.value.timezone || STORE_BRAND_FALLBACK.timezone)
  const hasOperationalInfo = computed(() =>
    Boolean(profile.value.address || profile.value.phone || profile.value.openingHours),
  )

  async function fetchProfile({ force = false } = {}) {
    if (loaded.value && !force) return profile.value
    if (inFlight) return inFlight

    loading.value = true
    error.value = ''

    inFlight = (async () => {
      try {
        const res = await publicApi.getStoreProfile()
        const data = res.data ?? {}
        profile.value = {
          ...STORE_BRAND_FALLBACK,
          storeName: data.storeName || STORE_BRAND_FALLBACK.storeName,
          name: data.storeName || STORE_BRAND_FALLBACK.storeName,
          address: data.address ?? null,
          phone: data.phone ?? null,
          whatsapp: data.whatsapp ?? null,
          openingHours: data.openingHours ?? null,
          mapUrl: data.mapUrl ?? null,
          mapEmbedUrl: data.mapEmbedUrl ?? null,
          timezone: data.timezone || STORE_BRAND_FALLBACK.timezone,
        }
        loaded.value = true
        stale.value = false
        return profile.value
      } catch (err) {
        error.value = mapApiErrorMessage(err, 'Gagal memuat profil toko.')
        if (loaded.value) stale.value = true
        return profile.value
      } finally {
        loading.value = false
        inFlight = null
      }
    })()

    return inFlight
  }

  function applySettingsUpdate(settings) {
    if (!settings) return
    profile.value = {
      ...profile.value,
      storeName: settings.storeName || profile.value.storeName,
      name: settings.storeName || profile.value.name,
      address: settings.address ?? null,
      phone: settings.phone ?? null,
      whatsapp: settings.whatsapp ?? null,
      openingHours: settings.openingHours ?? null,
      mapUrl: settings.mapUrl ?? null,
      mapEmbedUrl: settings.mapEmbedUrl ?? null,
      timezone: settings.timezone || profile.value.timezone,
    }
    loaded.value = true
    stale.value = false
  }

  return {
    profile,
    storeName,
    timezone,
    hasOperationalInfo,
    loading,
    loaded,
    error,
    stale,
    fetchProfile,
    applySettingsUpdate,
  }
})
