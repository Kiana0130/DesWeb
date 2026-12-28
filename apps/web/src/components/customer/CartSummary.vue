<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { AlertTriangle, ArrowLeft, ArrowRight } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useCartStore } from '@/stores/cart'
import { formatQty } from '@/utils/decimal'

const cartStore = useCartStore()

const hasUnavailable = computed(() => cartStore.unavailableLines.length > 0)
const unavailableCount = computed(() => cartStore.unavailableLines.length)
const canCheckout = computed(
  () => !cartStore.isEmpty && !hasUnavailable.value && !cartStore.syncing && !cartStore.syncError,
)
</script>

<template>
  <div class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
    <h2 class="text-base font-extrabold tracking-tight text-ink sm:text-lg">Ringkasan Belanja</h2>

    <dl class="mt-4 space-y-3 text-sm">
      <div class="flex items-center justify-between gap-3">
        <dt class="text-muted">Subtotal ({{ formatQty(cartStore.totalQty) }} item)</dt>
        <dd class="font-bold text-ink tabular-nums">{{ formatRupiah(cartStore.subtotal) }}</dd>
      </div>
      <div class="flex items-center justify-between gap-3">
        <dt class="text-muted">Pengambilan pesanan</dt>
        <dd class="font-semibold text-ink-soft">Diambil di toko</dd>
      </div>
    </dl>

    <div class="mt-4 flex items-end justify-between gap-3 border-t border-line pt-4">
      <span class="text-sm font-semibold text-ink-soft">Estimasi Total</span>
      <span class="text-xl font-extrabold text-ink tabular-nums">
        {{ formatRupiah(cartStore.subtotal) }}
      </span>
    </div>

    <div
      v-if="hasUnavailable"
      class="mt-4 flex items-start gap-2 rounded-xl bg-cream-100 px-3 py-2.5 text-xs leading-relaxed text-amber-800"
      role="status"
      data-testid="summary-warning"
    >
      <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
      <p>
        Ada <strong>{{ unavailableCount }}</strong> item yang tidak tersedia atau melebihi stok.
        Sesuaikan atau hapus item tersebut agar pesanan bisa dilanjutkan.
      </p>
    </div>

    <div class="mt-5 flex flex-col gap-2.5">
      <BaseButton
        v-if="canCheckout"
        size="lg"
        block
        data-testid="to-checkout"
        @click="$router.push('/pemesanan')"
      >
        <template #icon-left>
          <ArrowRight class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
        </template>
        Lanjut ke Pemesanan
      </BaseButton>

      <BaseButton v-else size="lg" block disabled data-testid="to-checkout-disabled">
        {{ cartStore.syncing ? 'Memvalidasi stok...' : 'Lanjut ke Pemesanan' }}
      </BaseButton>

      <RouterLink
        to="/katalog"
        class="inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-forest-700 transition-colors hover:bg-mint-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      >
        <ArrowLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        Lanjut Belanja
      </RouterLink>
    </div>

    <p class="mt-4 text-xs leading-relaxed text-muted">
      Keranjang ini adalah draft sementara. Harga akhir dan ketersediaan stok divalidasi langsung
      oleh server saat pesanan dikirim.
    </p>
  </div>
</template>
