<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { PackageSearch, ShoppingCart } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import ProductInfo from '@/components/customer/ProductInfo.vue'
import RelatedProducts from '@/components/customer/RelatedProducts.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { STORE_PROFILE } from '@/data/store'
import { useCartStore } from '@/stores/cart'
import { useProductStore } from '@/stores/products'

const route = useRoute()
const productStore = useProductStore()
const cartStore = useCartStore()
const toast = useToast()

const qty = ref(1)
const footerVisible = ref(false)
let footerObserver = null

// Sembunyikan sticky action bar saat footer terlihat agar tidak menutupi footer.
onMounted(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (!('IntersectionObserver' in window)) return
  const footer = document.querySelector('footer')
  if (!footer) return
  footerObserver = new IntersectionObserver((entries) => {
    footerVisible.value = Boolean(entries[0]?.isIntersecting)
  })
  footerObserver.observe(footer)
})

onBeforeUnmount(() => {
  footerObserver?.disconnect()
  footerObserver = null
})

const productId = computed(() => String(route.params.id ?? ''))
const storedProduct = computed(() => productStore.getProductById(productId.value))
const product = computed(() =>
  storedProduct.value && storedProduct.value.isActive ? storedProduct.value : null,
)
const outOfStock = computed(() => !product.value || product.value.stock <= 0)

const packLabel = computed(() => {
  const firstWord = String(product.value?.unit ?? '')
    .trim()
    .split(/\s+/)[0]
  return firstWord ? firstWord.toLowerCase() : 'unit'
})

const breadcrumbItems = computed(() => [
  { label: 'Beranda', to: '/' },
  { label: 'Katalog', to: '/katalog' },
  { label: product.value ? product.value.name : 'Produk' },
])

const emptyTitle = computed(() =>
  storedProduct.value ? 'Produk tidak tersedia' : 'Produk tidak ditemukan',
)
const emptyDescription = computed(() =>
  storedProduct.value
    ? 'Produk ini sedang tidak dijual. Silakan lihat produk lain di katalog.'
    : 'Produk yang Anda cari tidak ada di katalog Cahaya Maspul.',
)

const ADD_ERROR_MESSAGES = {
  OUT_OF_STOCK: {
    title: 'Stok habis',
    message: 'Produk ini sedang tidak tersedia untuk dipesan.',
  },
  PRODUCT_INACTIVE: {
    title: 'Produk tidak tersedia',
    message: 'Produk ini sedang tidak dijual.',
  },
  PRODUCT_NOT_FOUND: {
    title: 'Produk tidak ditemukan',
    message: 'Produk sudah tidak ada di katalog.',
  },
  INVALID_QTY: {
    title: 'Jumlah tidak valid',
    message: 'Pilih jumlah minimal 1.',
  },
}

// Reset kuantitas saat berpindah produk / produk berubah.
watch(
  () => product.value?.id,
  () => {
    qty.value = 1
  },
)

// Judul halaman mengikuti nama produk yang sedang dibuka.
watch(
  product,
  (current) => {
    if (typeof document === 'undefined') return
    if (current) document.title = `${current.name} · ${STORE_PROFILE.name}`
  },
  { immediate: true },
)

// Jaga kuantitas tetap valid ketika stok berubah (mis. diubah admin).
watch(
  () => product.value?.stock,
  (stock) => {
    if (!product.value) return
    const max = Math.max(1, stock ?? 0)
    if (qty.value > max) qty.value = max
    if (qty.value < 1) qty.value = 1
  },
)

function handleAdd(quantity) {
  const current = product.value
  if (!current) return

  const requestedQty = Number.isInteger(quantity) && quantity > 0 ? quantity : qty.value
  const result = cartStore.addToCart(current.id, requestedQty)

  if (result.success) {
    toast.success(
      'Ditambahkan ke keranjang',
      `${current.name} × ${requestedQty} berhasil masuk keranjang.`,
    )
    return
  }

  if (result.reason === 'INSUFFICIENT_STOCK') {
    const available = result.availableStock ?? current.stock
    const inCart = result.currentQty ?? 0
    toast.error(
      'Stok tidak cukup',
      inCart > 0
        ? `Stok tersedia ${available}. Di keranjang sudah ada ${inCart} — sisa yang bisa ditambahkan ${Math.max(0, available - inCart)}.`
        : `Stok tersedia hanya ${available}.`,
    )
    return
  }

  const fallback = ADD_ERROR_MESSAGES[result.reason] ?? {
    title: 'Gagal menambahkan',
    message: 'Produk belum bisa ditambahkan ke keranjang.',
  }
  toast.error(fallback.title, fallback.message)
}
</script>

<template>
  <div class="pb-24 md:pb-6">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <Breadcrumb :items="breadcrumbItems" />

      <div v-if="product" class="mt-5">
        <ProductInfo v-model:qty="qty" :product="product" @add="handleAdd" />

        <div class="mt-12 sm:mt-14">
          <RelatedProducts :product="product" />
        </div>
      </div>

      <div v-else class="mt-8">
        <EmptyState :title="emptyTitle" :description="emptyDescription" :icon="PackageSearch">
          <template #action>
            <RouterLink
              to="/katalog"
              class="inline-flex h-11 items-center justify-center rounded-xl bg-brand-500 px-5 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              Kembali ke Katalog
            </RouterLink>
          </template>
        </EmptyState>
      </div>
    </section>

    <!-- Sticky action bar mobile: menempel di bawah viewport, tersembunyi saat footer terlihat. -->
    <div
      v-if="product"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(16,24,40,0.08)] backdrop-blur transition-transform duration-200 md:hidden"
      :class="footerVisible ? 'pointer-events-none translate-y-full' : 'translate-y-0'"
      :aria-hidden="footerVisible ? 'true' : undefined"
      data-testid="sticky-action-bar"
    >
      <div class="flex items-center gap-3">
        <div class="min-w-0 shrink-0">
          <p class="text-[11px] text-muted">Total · {{ qty }} {{ packLabel }}</p>
          <p class="text-sm font-extrabold text-ink tabular-nums">
            {{ formatRupiah(product.price * qty) }}
          </p>
        </div>

        <BaseButton
          class="min-w-0 flex-1"
          :disabled="outOfStock"
          data-testid="sticky-add"
          @click="handleAdd(qty)"
        >
          <template #icon-left>
            <ShoppingCart class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
          </template>
          {{ outOfStock ? 'Stok Habis' : 'Tambah ke Keranjang' }}
        </BaseButton>
      </div>
    </div>
  </div>
</template>
