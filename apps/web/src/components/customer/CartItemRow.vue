<script setup>
import { computed } from 'vue'
import { AlertTriangle, Trash2 } from '@lucide/vue'

import ProductImage from '@/components/common/ProductImage.vue'
import QtyStepper from '@/components/common/QtyStepper.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { getCategoryName } from '@/data/categories'
import { useCartStore } from '@/stores/cart'

const props = defineProps({
  /** Satu baris dari `cartStore.lineItems`. */
  line: { type: Object, required: true },
})

const cartStore = useCartStore()
const toast = useToast()

const isAvailable = computed(() => props.line.available)
const isOverStock = computed(() => props.line.reason === 'INSUFFICIENT_STOCK')
const needsStockAdjust = computed(() => isOverStock.value && props.line.stock > 0)

const categoryName = computed(() =>
  props.line.categoryId ? getCategoryName(props.line.categoryId) : '',
)

const statusMessage = computed(() => {
  switch (props.line.reason) {
    case 'PRODUCT_NOT_FOUND':
      return 'Produk sudah tidak ada di katalog. Hapus dari keranjang untuk melanjutkan.'
    case 'PRODUCT_INACTIVE':
      return 'Produk sedang tidak dijual. Hapus dari keranjang untuk melanjutkan.'
    case 'OUT_OF_STOCK':
      return 'Stok produk sedang habis. Hapus dari keranjang untuk melanjutkan.'
    case 'INSUFFICIENT_STOCK':
      return `Stok tersedia tinggal ${props.line.stock}. Sesuaikan jumlah menjadi ${props.line.stock} atau kurang.`
    default:
      return ''
  }
})

const stepperModel = computed({
  get: () => props.line.qty,
  set: (value) => changeQty(value),
})

function changeQty(nextQty) {
  const result = cartStore.updateQuantity(props.line.productId, nextQty)
  if (result.success) return

  if (result.reason === 'INSUFFICIENT_STOCK') {
    toast.error(
      'Stok tidak cukup',
      `Stok ${props.line.name} tersedia ${result.availableStock ?? props.line.stock}.`,
    )
    return
  }
  if (result.reason === 'OUT_OF_STOCK') {
    toast.error('Stok habis', `${props.line.name} sedang tidak tersedia.`)
    return
  }
  if (result.reason === 'PRODUCT_INACTIVE' || result.reason === 'PRODUCT_NOT_FOUND') {
    toast.error('Produk tidak tersedia', `${props.line.name} tidak dapat dibeli saat ini.`)
    return
  }
  toast.error('Gagal mengubah jumlah', 'Silakan coba lagi.')
}

function adjustToStock() {
  const result = cartStore.updateQuantity(props.line.productId, props.line.stock)
  if (result.success) {
    toast.info(
      'Jumlah disesuaikan',
      `${props.line.name} disesuaikan menjadi ${props.line.stock} sesuai stok tersedia.`,
    )
    return
  }
  toast.error('Gagal menyesuaikan jumlah', 'Stok produk mungkin sudah berubah lagi.')
}

function removeItem() {
  const result = cartStore.removeFromCart(props.line.productId)
  if (result.success) {
    toast.success('Item dihapus', `${props.line.name} dihapus dari keranjang.`)
  }
}
</script>

<template>
  <article
    class="flex gap-3 py-4 first:pt-0 last:pb-0 sm:gap-4"
    :class="isAvailable ? '' : 'opacity-100'"
    :data-line="line.productId"
  >
    <div class="w-20 shrink-0 sm:w-24">
      <ProductImage
        :src="line.image"
        :alt="line.name"
        ratio="square"
        rounded="xl"
        :show-placeholder-label="false"
        :class="isAvailable ? '' : 'opacity-70 grayscale'"
      />
    </div>

    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p v-if="categoryName" class="text-xs text-muted">{{ categoryName }}</p>
          <h3 class="truncate text-sm font-extrabold tracking-tight text-ink sm:text-base">
            {{ line.name }}
          </h3>
          <p class="mt-0.5 text-xs text-muted">
            <span v-if="line.unit">{{ line.unit }}</span>
            <span v-if="line.unit && line.price > 0"> · </span>
            <span v-if="line.price > 0">{{ formatRupiah(line.price) }}</span>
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
        v-if="!isAvailable"
        class="flex items-start gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs leading-relaxed font-medium text-rose-700"
        role="status"
      >
        <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
        <span>{{ statusMessage }}</span>
      </p>

      <div class="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
        <div v-if="isAvailable" class="flex items-center gap-2">
          <QtyStepper
            v-model="stepperModel"
            :min="1"
            :max="Math.max(1, line.stock)"
            size="sm"
            :aria-label="`Jumlah ${line.name}`"
          />
          <span class="text-xs text-muted">Stok {{ line.stock }}</span>
        </div>

        <div v-else-if="needsStockAdjust" class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-bold text-ink tabular-nums">{{ line.qty }} ×</span>
          <button
            type="button"
            class="inline-flex h-9 items-center rounded-xl bg-forest-700 px-3 text-xs font-bold text-white transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            data-testid="cart-adjust-stock"
            @click="adjustToStock"
          >
            Sesuaikan ke stok ({{ line.stock }})
          </button>
        </div>

        <div v-else class="text-sm font-bold text-muted tabular-nums">{{ line.qty }} ×</div>

        <p class="text-sm font-extrabold text-ink tabular-nums sm:text-base">
          <template v-if="isAvailable">{{ formatRupiah(line.subtotal) }}</template>
          <template v-else-if="line.price > 0">{{ formatRupiah(line.price * line.qty) }}</template>
          <template v-else>—</template>
        </p>
      </div>
    </div>
  </article>
</template>
