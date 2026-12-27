<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ShoppingCart, X } from '@lucide/vue'

import { useCartStore } from '@/stores/cart'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  cartCount: { type: Number, default: null },
})

const emit = defineEmits(['update:modelValue'])

const route = useRoute()
const cartStore = useCartStore()
const closeButtonRef = ref(null)

const navLinks = [
  { label: 'Beranda', to: '/' },
  { label: 'Katalog', to: '/katalog' },
  { label: 'Tentang Kami', to: '/tentang-kami' },
]

const activeLink = (to) => (to === '/' ? route.path === '/' : route.path.startsWith(to))

const resolvedCartCount = () => (props.cartCount === null ? cartStore.totalQty : props.cartCount)

function close() {
  emit('update:modelValue', false)
}

function onKeydown(event) {
  if (event.key === 'Escape') close()
}

function lockScroll() {
  if (typeof document === 'undefined') return
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  if (typeof document === 'undefined') return
  document.body.style.overflow = ''
}

watch(
  () => props.modelValue,
  async (open) => {
    if (typeof document === 'undefined') return
    if (open) {
      lockScroll()
      document.addEventListener('keydown', onKeydown)
      await nextTick()
      closeButtonRef.value?.focus()
    } else {
      unlockScroll()
      document.removeEventListener('keydown', onKeydown)
    }
  },
)

watch(
  () => route.fullPath,
  () => {
    if (props.modelValue) close()
  },
)

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return
  unlockScroll()
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="menu">
      <div v-if="modelValue" id="mobile-menu" class="fixed inset-0 z-50 md:hidden">
        <div
          class="absolute inset-0 bg-forest-900/40 backdrop-blur-[2px]"
          aria-hidden="true"
          @click="close"
        />

        <div
          class="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-card-hover"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <div class="flex items-center justify-between border-b border-line px-5 py-4">
            <span class="text-sm font-extrabold tracking-tight text-ink">Menu</span>
            <button
              ref="closeButtonRef"
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition-colors hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              aria-label="Tutup menu navigasi"
              @click="close"
            >
              <X class="h-5 w-5" :stroke-width="1.8" aria-hidden="true" />
            </button>
          </div>

          <nav class="flex flex-col gap-1 p-4" aria-label="Navigasi mobile">
            <RouterLink
              v-for="link in navLinks"
              :key="link.to"
              :to="link.to"
              class="rounded-xl px-4 py-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              :class="
                activeLink(link.to)
                  ? 'bg-mint-100 text-forest-700'
                  : 'text-ink-soft hover:bg-mint-50'
              "
              :aria-current="activeLink(link.to) ? 'page' : undefined"
              @click="close"
            >
              {{ link.label }}
            </RouterLink>

            <div class="my-2 border-t border-line" aria-hidden="true" />

            <RouterLink
              to="/keranjang"
              class="flex items-center justify-between rounded-xl bg-mint-100 px-4 py-3 text-sm font-bold text-forest-700 transition-colors hover:bg-mint-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              @click="close"
            >
              <span class="flex items-center gap-2">
                <ShoppingCart class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
                Keranjang
              </span>
              <span
                class="flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-500 px-1.5 text-xs font-extrabold text-forest-900 tabular-nums"
              >
                {{ resolvedCartCount() }}
              </span>
            </RouterLink>
          </nav>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.menu-enter-active,
.menu-leave-active {
  transition: opacity 160ms ease;
}

.menu-enter-active > :last-child,
.menu-leave-active > :last-child {
  transition: transform 180ms ease;
}

.menu-enter-from,
.menu-leave-to {
  opacity: 0;
}

.menu-enter-from > :last-child,
.menu-leave-to > :last-child {
  transform: translateX(100%);
}
</style>
