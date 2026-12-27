<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Menu, ShoppingCart } from '@lucide/vue'

import AppLogo from '@/components/common/AppLogo.vue'
import MobileMenu from '@/components/layout/MobileMenu.vue'
import { useCartStore } from '@/stores/cart'

const route = useRoute()
const cartStore = useCartStore()
const menuOpen = ref(false)

const navLinks = [
  { label: 'Beranda', to: '/' },
  { label: 'Katalog', to: '/katalog' },
  { label: 'Tentang Kami', to: '/tentang-kami' },
]

function isActive(to) {
  if (to === '/') return route.path === '/'
  if (to === '/katalog') {
    return route.path.startsWith('/katalog') || route.path.startsWith('/produk')
  }
  return route.path.startsWith(to)
}

const cartCount = computed(() => cartStore.totalQty)

function toggleMenu() {
  menuOpen.value = !menuOpen.value
}

function closeMenu() {
  menuOpen.value = false
}

// Tutup drawer saat rute berubah (mis. tombol back browser).
watch(
  () => route.fullPath,
  () => {
    closeMenu()
  },
)

onBeforeUnmount(() => {
  menuOpen.value = false
})
</script>

<template>
  <header
    class="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85"
  >
    <div
      class="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8"
    >
      <AppLogo to="/" size="md" class="min-w-0" />

      <nav class="hidden items-center gap-1 md:flex" aria-label="Navigasi utama">
        <RouterLink
          v-for="link in navLinks"
          :key="link.to"
          :to="link.to"
          class="rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :class="
            isActive(link.to)
              ? 'bg-mint-50 text-forest-700'
              : 'text-ink-soft hover:bg-mint-50/70 hover:text-forest-700'
          "
          :aria-current="isActive(link.to) ? 'page' : undefined"
        >
          {{ link.label }}
        </RouterLink>
      </nav>

      <div class="flex shrink-0 items-center gap-2">
        <RouterLink
          to="/keranjang"
          class="hidden items-center gap-2 rounded-pill bg-mint-100 px-4 py-2 text-sm font-bold text-forest-700 transition-colors hover:bg-mint-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 md:inline-flex"
          :aria-label="`Keranjang belanja, ${cartCount} barang`"
        >
          <ShoppingCart class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
          <span>Keranjang</span>
          <span class="text-forest-500" aria-hidden="true">·</span>
          <span class="tabular-nums" data-testid="cart-count">{{ cartCount }}</span>
        </RouterLink>

        <RouterLink
          to="/keranjang"
          class="relative flex h-11 w-11 items-center justify-center rounded-xl bg-mint-100 text-forest-700 transition-colors hover:bg-mint-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 md:hidden"
          :aria-label="`Keranjang belanja, ${cartCount} barang`"
        >
          <ShoppingCart class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
          <span
            v-if="cartCount > 0"
            class="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-500 px-1 text-[11px] font-extrabold text-forest-900 tabular-nums"
            data-testid="cart-count-mobile"
            aria-hidden="true"
          >
            {{ cartCount }}
          </span>
        </RouterLink>

        <button
          type="button"
          class="flex h-11 w-11 items-center justify-center rounded-xl text-ink transition-colors hover:bg-mint-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 md:hidden"
          :aria-expanded="menuOpen ? 'true' : 'false'"
          aria-controls="mobile-menu"
          :aria-label="menuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'"
          data-testid="menu-toggle"
          @click="toggleMenu"
        >
          <Menu class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
        </button>
      </div>
    </div>

    <MobileMenu v-model="menuOpen" :cart-count="cartCount" />
  </header>
</template>
