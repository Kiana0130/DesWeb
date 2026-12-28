import '@fontsource-variable/plus-jakarta-sans'
import './assets/styles/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { useAuthStore } from '@/stores/auth'
import { useStoreProfileStore } from '@/stores/storeProfile'
import { clearLegacyOperationalStorage } from '@/utils/storage'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)

clearLegacyOperationalStorage()

const authStore = useAuthStore(pinia)
authStore.registerSessionExpiredHandler(() => {
  if (router.currentRoute.value.path.startsWith('/admin') && router.currentRoute.value.name !== 'admin-login') {
    router.replace({ path: '/admin/login', query: { expired: '1' } })
  }
})

// Muat profil toko resmi dari backend di latar belakang tanpa memblokir mount
const storeProfileStore = useStoreProfileStore(pinia)
storeProfileStore.fetchProfile()

app.mount('#app')
