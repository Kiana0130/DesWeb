<script setup>
import { RouterLink, useRoute } from 'vue-router'
import { ClipboardList, ExternalLink, LayoutDashboard, Package, X } from '@lucide/vue'

import AppLogo from '@/components/common/AppLogo.vue'

const props = defineProps({
  closable: { type: Boolean, default: false },
})

const emit = defineEmits(['navigate', 'close'])

const route = useRoute()

const adminLinks = [
  { label: 'Dashboard', to: '/admin/dashboard', icon: LayoutDashboard },
  { label: 'Kelola Produk', to: '/admin/produk', icon: Package },
  { label: 'Kelola Pesanan', to: '/admin/pesanan', icon: ClipboardList },
]

function isActive(to) {
  return route.path === to || route.path.startsWith(`${to}/`)
}

function onNavigate() {
  emit('navigate')
}
</script>

<template>
  <aside class="flex h-full w-full flex-col bg-forest-700 text-white">
    <div class="flex items-center justify-between gap-2 px-5 pt-5 pb-4">
      <div class="flex min-w-0 flex-col gap-2">
        <AppLogo to="/admin/dashboard" size="sm" variant="light" :show-tagline="false" />
        <span class="text-[11px] font-semibold tracking-[0.16em] text-mint-200 uppercase">
          Admin Panel
        </span>
      </div>

      <button
        v-if="props.closable"
        type="button"
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-mint-100 transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 lg:hidden"
        aria-label="Tutup menu admin"
        @click="emit('close')"
      >
        <X class="h-5 w-5" :stroke-width="1.8" aria-hidden="true" />
      </button>
    </div>

    <nav class="flex flex-col gap-1 px-3" aria-label="Navigasi admin">
      <RouterLink
        v-for="link in adminLinks"
        :key="link.to"
        :to="link.to"
        class="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
        :class="
          isActive(link.to)
            ? 'bg-brand-500 text-white shadow-sm'
            : 'text-mint-100 hover:bg-forest-600'
        "
        :aria-current="isActive(link.to) ? 'page' : undefined"
        @click="onNavigate"
      >
        <component
          :is="link.icon"
          class="h-5 w-5 shrink-0"
          :stroke-width="1.8"
          aria-hidden="true"
        />
        <span>{{ link.label }}</span>
      </RouterLink>
    </nav>

    <div class="mt-auto flex flex-col gap-3 px-3 pt-4 pb-5">
      <RouterLink
        to="/"
        class="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-mint-100 transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
        @click="onNavigate"
      >
        <ExternalLink class="h-5 w-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        <span>Lihat Toko</span>
      </RouterLink>

      <div class="border-t border-forest-500/60 px-3 pt-4">
        <p class="text-[11px] font-semibold tracking-[0.16em] text-mint-200 uppercase">
          Admin Toko
        </p>
      </div>
    </div>
  </aside>
</template>
