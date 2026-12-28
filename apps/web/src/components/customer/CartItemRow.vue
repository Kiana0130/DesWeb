<script setup>
import { computed } from 'vue'
import { AlertTriangle, Trash2 } from '@lucide/vue'

import ProductImage from '@/components/common/ProductImage.vue'
import QtyStepper from '@/components/common/QtyStepper.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { useCartStore } from '@/stores/cart'
import { formatQty, parseQtyNumber } from '@/utils/decimal'

const props = defineProps({
  /** Satu baris dari `cartStore.lineItems`. */
  line: { type: Object, required: true },
})

const cartStore = useCartStore()
const toast = useToast()

const isPendingSync = computed(() => props.line.reason === 'PENDING_SYNC')
const isAvailable = computed(() => props.line.available)
const isOverStock = computed(() => props.line.reason === 'INSUFFICIENT_STOCK')
const needsStockAdjust = computed(() => isOverStock.value && props.line.maxOrderQty > 0)

const statusMessage = computed(() => {
  switch (props.line.reason) {
    case 'PRODUCT_NOT_FOUND':
      return 'Produk sudah tidak aktif atau tidak ada di katalog. Hapus dari keranjang untuk melanjutkan.'
    case 'UNIT_NOT_FOUND':
      return 'Satuan yang dipilih sudah tidak tersedia. Hapus lalu pilih satuan lain di halaman produk.'
    case 'FRACTIONAL_NOT_ALLOWED':
      return 'Satuan ini hanya mendukung jumlah bilangan bulat.'
    case 'OUT_OF_STOCK':
      return 'Stok produk untuk satuan ini sedang habis. Hapus dari keranjang untuk melanjutkan.'
    case 'INSUFFICIENT_STOCK':
      return `Stok tersedia tinggal ${formatQty(props.line.maxOrderQty)} ${props.line.unitSymbol}. Sesuaikan jumlah agar dapat dipesan.`
    default:
      return ''
  }
})

const stepperModel = computed({
  get: () => props.line.qty,
  set: (value) => changeQty(value),
})

function changeQty(nextQty) {
  const result = cartStore.updateQuantity(props.line.productUnitId, nextQty)
  if (result.success) return

  if (result.reason === 'INSUFFICIENT_STOCK') {
    toast.error(
      'Stok tidak cukup',
      `Stok ${props.line.name} (${props.line.unitName}) tersedia ${formatQty(result.availableStock ?? props.line.maxOrderQty)}.`,
    )
    return
  }
  if (result.reason === 'FRACTIONAL_NOT_ALLOWED') {
    toast.error('Jumlah harus bulat', `Satuan ${props.line.unitName} tidak menerima pecahan.`)
    return
  }
  toast.error('Gagal mengubah jumlah', 'Silakan coba lagi.')
}

function onFractionalChange(event) {
  const parsed = parseQtyNumber(event.target.value)
  if (parsed > 0) changeQty(parsed)
}

function adjustToStock() {
  const result = cartStore.updateQuantity(props.line.productUnitId, props.line.maxOrderQty)
  if (result.success) {
    toast.info(
      'Jumlah disesuaikan',
      `${props.line.name} disesuaikan menjadi ${formatQty(props.line.maxOrderQty)} ${props.line.unitSymbol}.`,
    )
    return
  }
  toast.error('Gagal menyesuaikan jumlah', 'Stok produk mungkin sudah berubah lagi.')
}

function removeItem() {
  const result = cartStore.removeFromCart(props.line.productUnitId)
  if (result.success) {
    toast.success('Item dihapus', `${props.line.name} (${props.line.unitName}) dihapus dari keranjang.`)
  }
}
</script>

<template>
  <article class="flex gap-3 py-4 first:pt-0 last:pb-0 sm:gap-4" :data-line="line.productUnitId">
    <div class="w-20 shrink-0 sm:w-24">
      <ProductImage
        :src="line.image"
        :alt="line.name"
        ratio="square"
        rounded="xl"
        :show-placeholder-label="false"
        :class="isAvailable || isPendingSync ? '' : 'opacity-70 grayscale'"
      />
    </div>

    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p v-if="line.categoryName" class="text-xs text-muted">{{ line.categoryName }}</p>
          <h3 class="truncate text-sm font-extrabold tracking-tight text-ink sm:text-base">
            {{ line.name }}
          </h3>
          <p class="mt-0.5 text-xs text-muted">
            <span v-if="line.unitName" class="font-semibold text-ink-soft">{{ line.unitName }}</span>
            <span v-if="line.unitName && line.sellPrice > 0"> · </span>
            <span v-if="line.sellPrice > 0">{{ formatRupiah(line.sellPrice) }}</span>
          </p>
        </div>

        <button
          type="button"
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :aria-label="`Hapus ${line.name} dari keranjang`"
          data-testid="cart-remove"
          @click="removeItem"
        >
          <Trash2 class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        </button>
      </div>

      <p
        v-if="line.priceChanged"
        class="rounded-xl bg-cream-100 px-3 py-1.5 text-xs font-medium text-amber-800"
        role="status"
      >
        Harga berubah dari {{ formatRupiah(line.expectedSellPrice) }} menjadi
        <strong>{{ formatRupiah(line.sellPrice) }}</strong> mengikuti harga server terbaru.
      </p>

      <p
        v-if="!isAvailable && !isPendingSync"
        class="flex items-start gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs leading-relaxed font-medium text-rose-700"
        role="status"
      >
        <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
        <span>{{ statusMessage }}</span>
      </p>

      <div class="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
        <div v-if="isAvailable" class="flex items-center gap-2">
          <template v-if="line.allowFractionalQty">
            <input
              type="number"
              :value="line.qty"
              min="0.001"
              :max="line.maxOrderQty"
              step="0.25"
              inputmode="decimal"
              :aria-label="`Jumlah ${line.name}`"
              class="h-9 w-24 rounded-xl border border-line bg-white px-2.5 text-sm font-bold text-ink tabular-nums"
              @change="onFractionalChange"
            />
            <span class="text-xs text-muted">
              {{ line.unitSymbol }} · Stok {{ formatQty(line.maxOrderQty) }}
            </span>
          </template>

          <template v-else>
            <QtyStepper
              v-model="stepperModel"
              :min="1"
              :max="Math.max(1, Math.floor(line.maxOrderQty))"
              size="sm"
              :aria-label="`Jumlah ${line.name}`"
            />
            <span class="text-xs text-muted">
              Stok {{ formatQty(line.maxOrderQty) }} {{ line.unitSymbol }}
            </span>
          </template>
        </div>

        <div v-else-if="needsStockAdjust" class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-bold text-ink tabular-nums">{{ formatQty(line.qty) }} ×</span>
          <button
            type="button"
            class="inline-flex h-9 items-center rounded-xl bg-forest-700 px-3 text-xs font-bold text-white transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            data-testid="cart-adjust-stock"
            @click="adjustToStock"
          >
            Sesuaikan ke stok ({{ formatQty(line.maxOrderQty) }})
          </button>
        </div>

        <div v-else class="text-sm font-bold text-muted tabular-nums">
          {{ formatQty(line.qty) }} {{ line.unitSymbol }}
        </div>

        <p class="text-sm font-extrabold text-ink tabular-nums sm:text-base">
          <template v-if="line.sellPrice > 0">{{ formatRupiah(line.subtotal) }}</template>
          <template v-else>—</template>
        </p>
      </div>
    </div>
  </article>
</template>
