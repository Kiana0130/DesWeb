<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { PackageSearch, RefreshCw, ShoppingCart } from '@lucide/vue'

import { isApiError, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import ProductInfo from '@/components/customer/ProductInfo.vue'
import RelatedProducts from '@/components/customer/RelatedProducts.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { useCartStore } from '@/stores/cart'
import { useProductStore } from '@/stores/products'
import { useStoreProfileStore } from '@/stores/storeProfile'
import { computeLineSubtotalIdr, formatQty } from '@/utils/decimal'

const route = useRoute()
const productStore = useProductStore()
const cartStore = useCartStore()
const storeProfileStore = useStoreProfileStore()
const toast = useToast()

const product = ref(null)
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')
const selectedUnitId = ref('')
const qty = ref(1)
const footerVisible = ref(false)
let footerObserver = null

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

const idOrSlug = computed(() => String(route.params.id ?? ''))

const activeUnit = computed(() => {
  const units = product.value?.units ?? []
  return (
    units.find((u) => u.id === selectedUnitId.value) ??
    product.value?.defaultUnit ??
    units[0] ??
    null
  )
})

const outOfStock = computed(
  () => !activeUnit.value || !activeUnit.value.inStock || activeUnit.value.maxOrderQty <= 0,
)

const breadcrumbItems = computed(() => [
  { label: 'Beranda', to: '/' },
  { label: 'Katalog', to: '/katalog' },
  { label: product.value ? product.value.name : 'Produk' },
])

async function loadProduct() {
  const key = idOrSlug.value
  if (!key) return

  loading.value = true
  notFound.value = false
  loadError.value = ''

  try {
    const fetched = await productStore.fetchProductDetail(key, { force: true })
    if (!fetched) {
      product.value = null
      notFound.value = true
      return
    }
    product.value = fetched
    const initialUnit = fetched.defaultUnit ?? fetched.units?.[0] ?? null
    selectedUnitId.value = initialUnit?.id ?? ''
    qty.value = initialUnit?.allowFractionalQty ? 1 : 1
    if (typeof document !== 'undefined') {
      document.title = `${fetched.name} · ${storeProfileStore.storeName}`
    }
  } catch (err) {
    product.value = null
    if (isApiError(err) && err.status === 404) {
      notFound.value = true
    } else {
      loadError.value = mapApiErrorMessage(err, 'Gagal memuat detail produk.')
    }
  } finally {
    loading.value = false
  }
}

watch(idOrSlug, () => {
  loadProduct()
}, { immediate: true })

watch(selectedUnitId, () => {
  const unit = activeUnit.value
  if (!unit) return
  qty.value = unit.allowFractionalQty ? Math.min(1, unit.maxOrderQty || 1) : 1
})

function handleAdd(quantity) {
  const current = product.value
  const unit = activeUnit.value
  if (!current || !unit) return

  const requestedQty = Number(quantity) > 0 ? Number(quantity) : qty.value
  const result = cartStore.addToCart(current, unit, requestedQty)

  if (result.success) {
    toast.success(
      'Ditambahkan ke keranjang',
      `${current.name} (${unit.name}) × ${formatQty(requestedQty)} berhasil masuk keranjang.`,
    )
    return
  }

  if (result.reason === 'INSUFFICIENT_STOCK') {
    const available = result.availableStock ?? unit.maxOrderQty
    const inCart = result.currentQty ?? 0
    toast.error(
      'Stok tidak cukup',
      inCart > 0
        ? `Stok tersedia ${formatQty(available)} ${unit.unitSymbol}. Di keranjang sudah ada ${formatQty(inCart)}.`
        : `Stok tersedia hanya ${formatQty(available)} ${unit.unitSymbol}.`,
    )
    return
  }

  if (result.reason === 'FRACTIONAL_NOT_ALLOWED') {
    toast.error('Jumlah harus bilangan bulat', `Satuan ${unit.name} tidak mendukung kuantitas pecahan.`)
    return
  }

  toast.error('Gagal menambahkan', 'Produk atau satuan ini sedang tidak tersedia.')
}
</script>

<template>
  <div class="pb-24 md:pb-6">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <Breadcrumb :items="breadcrumbItems" />

      <div v-if="loading" class="mt-6 grid gap-6 lg:grid-cols-2 lg:gap-10" aria-label="Memuat produk">
        <div class="aspect-square animate-pulse rounded-3xl border border-line bg-white" />
        <div class="space-y-4">
          <div class="h-6 w-32 animate-pulse rounded bg-mint-100" />
          <div class="h-10 w-3/4 animate-pulse rounded bg-line" />
          <div class="h-8 w-40 animate-pulse rounded bg-line" />
          <div class="h-32 animate-pulse rounded-2xl bg-white border border-line" />
        </div>
      </div>

      <InfoBanner
        v-else-if="loadError"
        class="mt-6"
        variant="error"
        title="Gagal memuat detail produk"
        :description="loadError"
      >
        <BaseButton class="mt-2" variant="outline" size="sm" @click="loadProduct">
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Coba lagi
        </BaseButton>
      </InfoBanner>

      <div v-else-if="product" class="mt-5">
        <ProductInfo
          v-model:selected-unit-id="selectedUnitId"
          v-model:qty="qty"
          :product="product"
          @add="handleAdd"
        />

        <div class="mt-12 sm:mt-14">
          <RelatedProducts :product="product" />
        </div>
      </div>

      <div v-else-if="notFound" class="mt-8">
        <EmptyState
          title="Produk tidak ditemukan"
          description="Produk yang Anda cari tidak tersedia atau sedang tidak aktif di katalog."
          :icon="PackageSearch"
        >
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

    <!-- Sticky action bar mobile -->
    <div
      v-if="product && activeUnit"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(16,24,40,0.08)] backdrop-blur transition-transform duration-200 md:hidden"
      :class="footerVisible ? 'pointer-events-none translate-y-full' : 'translate-y-0'"
      :aria-hidden="footerVisible ? 'true' : undefined"
      data-testid="sticky-action-bar"
    >
      <div class="flex items-center gap-3">
        <div class="min-w-0 shrink-0">
          <p class="text-[11px] text-muted">
            Total · {{ formatQty(qty) }} {{ activeUnit.unitSymbol }}
          </p>
          <p class="text-sm font-extrabold text-ink tabular-nums">
            {{ formatRupiah(computeLineSubtotalIdr(activeUnit.sellPrice, qty)) }}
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
