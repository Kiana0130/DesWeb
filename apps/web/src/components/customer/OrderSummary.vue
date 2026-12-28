<script setup>
import { computed } from 'vue'
import { AlertTriangle } from '@lucide/vue'

import { formatRupiah } from '@/composables/useFormatRupiah'
import { useCartStore } from '@/stores/cart'
import { formatQty } from '@/utils/decimal'

const cartStore = useCartStore()

const unavailableLines = computed(() => cartStore.unavailableLines)
const hasUnavailable = computed(() => unavailableLines.value.length > 0)
</script>

<template>
  <div class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
    <h2 class="text-base font-extrabold tracking-tight text-ink sm:text-lg">Ringkasan Pesanan</h2>
    <p class="mt-1 text-xs text-muted">Pastikan daftar produk, satuan, dan jumlah sudah sesuai.</p>

    <ul class="mt-4 divide-y divide-line" data-testid="order-summary-lines">
      <li
        v-for="line in cartStore.lineItems"
        :key="line.productUnitId"
        class="flex items-start justify-between gap-3 py-3 first:pt-0"
      >
        <div class="min-w-0">
          <p class="truncate text-sm font-bold text-ink">{{ line.name }}</p>
          <p class="mt-0.5 text-xs text-muted">
            {{ formatQty(line.qty) }} × {{ formatRupiah(line.sellPrice) }}
            <span v-if="line.unitName"> · {{ line.unitName }}</span>
          </p>
          <p v-if="!line.available && line.reason !== 'PENDING_SYNC'" class="mt-1 text-xs font-semibold text-rose-600">
            {{
              line.reason === 'INSUFFICIENT_STOCK'
                ? `Melebihi stok tersedia (${formatQty(line.maxOrderQty)} ${line.unitSymbol})`
                : line.reason === 'OUT_OF_STOCK'
                  ? 'Stok habis'
                  : 'Produk/satuan tidak tersedia'
            }}
          </p>
        </div>

        <p
          class="shrink-0 text-sm font-extrabold tabular-nums"
          :class="line.available ? 'text-ink' : 'text-muted line-through'"
        >
          {{ formatRupiah(line.subtotal) }}
        </p>
      </li>
    </ul>

    <dl class="mt-4 space-y-2.5 border-t border-line pt-4 text-sm">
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
      <span class="text-xl font-extrabold text-ink tabular-nums" data-testid="summary-total">
        {{ formatRupiah(cartStore.subtotal) }}
      </span>
    </div>

    <div
      v-if="hasUnavailable"
      class="mt-4 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs leading-relaxed text-rose-700"
      role="alert"
      data-testid="order-summary-warning"
    >
      <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
      <p>
        Ada {{ unavailableLines.length }} item yang tidak tersedia atau melebihi stok. Perbaiki
        keranjang terlebih dahulu sebelum membuat pesanan.
      </p>
    </div>

    <p class="mt-4 text-xs leading-relaxed text-muted">
      Total akhir dihitung langsung oleh server saat pesanan dicatat. Pesanan awal berstatus
      <strong>Pesanan Baru</strong> (belum dibayar, stok belum direservasi).
    </p>
  </div>
</template>
