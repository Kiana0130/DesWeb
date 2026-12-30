<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, ArrowRight, RefreshCw, ShoppingCart, Trash2 } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import CartItemRow from '@/components/customer/CartItemRow.vue'
import CartSummary from '@/components/customer/CartSummary.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { useCartStore } from '@/stores/cart'
import { formatQty } from '@/utils/decimal'

const cartStore = useCartStore()
const toast = useToast()

const confirmClearOpen = ref(false)
const breadcrumbItems = [{ label: 'Beranda', to: '/' }, { label: 'Keranjang' }]
const canCheckoutMobile = computed(
  () =>
    !cartStore.isEmpty &&
    cartStore.unavailableLines.length === 0 &&
    !cartStore.syncing &&
    !cartStore.syncError,
)

onMounted(() => {
  if (!cartStore.isEmpty) {
    cartStore.syncAndValidateCart()
  }
})

async function handleSync() {
  const res = await cartStore.syncAndValidateCart()
  if (res.ok) {
    toast.info('Keranjang diperbarui', 'Harga dan ketersediaan stok telah disinkronkan dari server.')
  } else {
    toast.error('Gagal menyinkronkan', res.message || 'Periksa koneksi Anda.')
  }
}

function acceptPriceChanges() {
  cartStore.acknowledgePriceChanges()
  toast.info('Harga terbaru diterapkan', 'Ringkasan belanja memakai harga server terkini.')
}

function askClearCart() {
  if (cartStore.isEmpty) return
  confirmClearOpen.value = true
}

function confirmClearCart() {
  const result = cartStore.clearCart()
  confirmClearOpen.value = false
  if (result.success) {
    toast.success('Keranjang dikosongkan', 'Semua item telah dihapus dari keranjang.')
  }
}
</script>

<template>
  <div class="pb-24 lg:pb-6">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <Breadcrumb :items="breadcrumbItems" />

      <div class="mt-5 flex flex-wrap items-end justify-between gap-3">
        <div class="max-w-2xl">
          <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
            Belanjaan Anda
          </p>
          <h1 class="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            Keranjang Belanja
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-muted sm:text-base">
            Periksa produk, satuan, dan jumlah Anda sebelum melanjutkan ke pemesanan.
          </p>
        </div>

        <div v-if="!cartStore.isEmpty" class="flex items-center gap-2">
          <BaseButton variant="outline" size="sm" :loading="cartStore.syncing" @click="handleSync">
            <template #icon-left>
              <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            </template>
            Perbarui Stok & Harga
          </BaseButton>
          <p
            class="rounded-pill bg-mint-100 px-3.5 py-1.5 text-xs font-bold text-forest-700 sm:text-sm"
            data-testid="cart-item-count"
          >
            {{ formatQty(cartStore.totalQty) }} item
          </p>
        </div>
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
      <InfoBanner
        v-if="cartStore.syncError"
        class="mb-4"
        variant="error"
        title="Gagal memvalidasi keranjang ke server"
        :description="cartStore.syncError"
      >
        <BaseButton class="mt-2" variant="outline" size="sm" @click="handleSync">Coba lagi</BaseButton>
      </InfoBanner>

      <InfoBanner
        v-if="cartStore.priceChangedLines.length > 0"
        class="mb-4"
        variant="warning"
        title="Terdapat perubahan harga dari server"
        description="Harga satu atau lebih produk berubah sejak ditambahkan ke keranjang. Total dihitung menggunakan harga terbaru."
      >
        <BaseButton class="mt-2" variant="outline" size="sm" @click="acceptPriceChanges">
          Oke, gunakan harga terbaru
        </BaseButton>
      </InfoBanner>

      <EmptyState
        v-if="cartStore.isEmpty"
        title="Keranjang masih kosong"
        description="Belum ada produk yang dipilih. Lihat katalog untuk menemukan kebutuhan dapur Anda."
        :icon="ShoppingCart"
        data-testid="cart-empty"
      >
        <template #action>
          <RouterLink
            to="/katalog"
            class="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            Lihat Katalog
            <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </RouterLink>
        </template>
      </EmptyState>

      <div v-else class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6">
        <div class="rounded-card border border-line bg-white p-4 shadow-card sm:p-5">
          <div class="divide-y divide-line">
            <CartItemRow
              v-for="line in cartStore.lineItems"
              :key="line.productUnitId"
              :line="line"
            />
          </div>

          <div
            class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4"
          >
            <RouterLink
              to="/katalog"
              class="inline-flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-forest-700 transition-colors hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              <ArrowLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              Lanjut Belanja
            </RouterLink>

            <BaseButton variant="outline" size="sm" data-testid="clear-cart" @click="askClearCart">
              <template #icon-left>
                <Trash2 class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
              </template>
              Kosongkan Keranjang
            </BaseButton>
          </div>
        </div>

        <div class="lg:sticky lg:top-24">
          <CartSummary />
        </div>
      </div>
    </section>

    <!-- Sticky thumb-zone checkout bar untuk pengguna HP -->
    <div
      v-if="!cartStore.isEmpty"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(16,24,40,0.08)] backdrop-blur lg:hidden"
    >
      <div class="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-medium text-muted">Estimasi Total</p>
          <p class="price-tabular truncate text-lg font-extrabold text-forest-800">
            {{ formatRupiah(cartStore.subtotal) }}
          </p>
        </div>
        <BaseButton
          size="md"
          :disabled="!canCheckoutMobile"
          @click="$router.push('/pemesanan')"
        >
          Lanjut Pesan
          <template #icon-right>
            <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </template>
        </BaseButton>
      </div>
    </div>

    <ConfirmDialog
      v-model="confirmClearOpen"
      title="Kosongkan keranjang?"
      description="Semua produk di keranjang akan dihapus. Tindakan ini tidak dapat dibatalkan."
      confirm-label="Ya, kosongkan"
      cancel-label="Batal"
      variant="danger"
      @confirm="confirmClearCart"
    />
  </div>
</template>
