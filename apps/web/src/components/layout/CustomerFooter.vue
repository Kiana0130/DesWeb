<script setup>
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'

import AppLogo from '@/components/common/AppLogo.vue'
import { useStoreProfileStore } from '@/stores/storeProfile'

const storeProfileStore = useStoreProfileStore()

onMounted(() => {
  storeProfileStore.fetchProfile()
})

const year = computed(() => new Date().getFullYear())
const profile = computed(() => storeProfileStore.profile)

const storeLinks = [
  { label: 'Beranda', to: '/' },
  { label: 'Katalog Produk', to: '/katalog' },
  { label: 'Keranjang', to: '/keranjang' },
  { label: 'Tentang Kami', to: '/tentang-kami' },
]

const infoItems = computed(() => [
  { key: 'address', label: 'Alamat', value: profile.value.address },
  { key: 'phone', label: 'Telepon', value: profile.value.phone },
  { key: 'openingHours', label: 'Jam buka', value: profile.value.openingHours },
])
</script>

<template>
  <footer class="mt-16 border-t border-line bg-white">
    <div
      class="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 lg:px-8 lg:py-12"
    >
      <div>
        <AppLogo to="/" size="md" :show-tagline="true" />
        <p class="mt-4 max-w-sm text-sm leading-relaxed text-muted">
          {{ profile.storeName }} melayani kebutuhan {{ profile.type.toLowerCase() }} untuk keluarga
          dan usaha — {{ profile.tagline.toLowerCase() }}.
        </p>
      </div>

      <div>
        <h3 class="text-sm font-extrabold tracking-tight text-ink">Link</h3>
        <ul class="mt-1 flex flex-col gap-0.5 md:mt-3 md:gap-2">
          <li v-for="link in storeLinks" :key="link.to">
            <RouterLink
              :to="link.to"
              class="inline-flex min-h-11 items-center rounded text-sm text-muted transition-colors hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 md:min-h-0"
            >
              {{ link.label }}
            </RouterLink>
          </li>
        </ul>
      </div>

      <div>
        <h3 class="text-sm font-extrabold tracking-tight text-ink">Kontak</h3>
        <dl class="mt-3 flex flex-col gap-2 text-sm">
          <div v-for="item in infoItems" :key="item.key" class="flex gap-2">
            <dt class="w-20 shrink-0 text-muted">{{ item.label }}</dt>
            <dd class="min-w-0 text-ink-soft">
              <span v-if="item.value">{{ item.value }}</span>
              <span v-else class="text-muted italic">Belum dikonfigurasi</span>
            </dd>
          </div>
        </dl>
        <p class="mt-3 text-xs leading-relaxed text-muted">
          Zona waktu operasional: {{ profile.timezone }} (WITA).
        </p>
      </div>
    </div>

    <div class="border-t border-line">
      <div
        class="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8"
      >
        <p>© {{ year }} {{ profile.storeName }}. {{ profile.type }}.</p>
        <p>Sistem Operasional Toko · Cahaya Maspul</p>
      </div>
    </div>
  </footer>
</template>
