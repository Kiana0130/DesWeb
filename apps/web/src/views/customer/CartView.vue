<script setup>
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, ArrowRight, ShoppingCart, Trash2 } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import CartItemRow from '@/components/customer/CartItemRow.vue'
import CartSummary from '@/components/customer/CartSummary.vue'
import { useToast } from '@/composables/useToast'
import { useCartStore } from '@/stores/cart'

const cartStore = useCartStore()
const toast = useToast()

const confirmClearOpen = ref(false)

const breadcrumbItems = [{ label: 'Beranda', to: '/' }, { label: 'Keranjang' }]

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
  <div class="pb-6">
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
            Periksa belanjaan Anda, lalu lanjutkan ke pemesanan untuk pengambilan di toko.
          </p>
        </div>

        <p
          v-if="!cartStore.isEmpty"
          class="rounded-pill bg-mint-100 px-3.5 py-1.5 text-xs font-bold text-forest-700 sm:text-sm"
          data-testid="cart-item-count"
        >
          {{ cartStore.totalQty }} barang
        </p>
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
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
            <CartItemRow v-for="line in cartStore.lineItems" :key="line.productId" :line="line" />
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
