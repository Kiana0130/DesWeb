<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import ProductImage from '@/components/common/ProductImage.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'

const props = defineProps({
  product: { type: Object, required: true },
})

const outOfStock = computed(() => !props.product.anyInStock && !props.product.inStock)
const hasPromo = computed(
  () =>
    typeof props.product.originalPrice === 'number' &&
    props.product.originalPrice > props.product.price,
)
const categoryName = computed(() => props.product.categoryName || props.product.category?.name || 'Umum')
const extraUnitsCount = computed(() => Math.max(0, (props.product.units?.length ?? 1) - 1))
const productRoute = computed(() => `/produk/${props.product.slug || props.product.id}`)
</script>

<template>
  <RouterLink
    :to="productRoute"
    class="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-white shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
    :aria-label="`Lihat detail ${product.name}`"
  >
    <span class="relative block p-2 sm:p-2.5">
      <ProductImage
        :src="product.imageUrl || product.image"
        :alt="`Foto ${product.name}`"
        ratio="square"
        rounded="xl"
        :class="outOfStock ? 'opacity-80' : ''"
      />

      <span
        v-if="hasPromo"
        class="absolute top-4 left-4 rounded-pill bg-brand-500 px-2.5 py-1 text-[11px] font-extrabold text-forest-900 shadow-sm"
      >
        Promo
      </span>

      <span
        v-if="outOfStock"
        class="absolute top-4 right-4 rounded-pill bg-white/95 px-2.5 py-1 text-[11px] font-bold text-muted ring-1 ring-line"
      >
        Stok Habis
      </span>
    </span>

    <span class="flex flex-1 flex-col px-4 pb-4">
      <span class="text-xs font-medium text-muted">{{ categoryName }}</span>

      <span class="mt-0.5 line-clamp-2 text-sm font-extrabold tracking-tight text-ink sm:text-base">
        {{ product.name }}
      </span>

      <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span>{{ product.unit || 'Satuan standar' }}</span>
        <span
          v-if="extraUnitsCount > 0"
          class="rounded-pill bg-mint-100 px-2 py-0.5 text-[10px] font-bold text-forest-700"
        >
          +{{ extraUnitsCount }} satuan
        </span>
      </span>

      <span class="mt-auto block pt-3">
        <span class="block text-base font-extrabold text-ink sm:text-lg">
          {{ formatRupiah(product.price) }}
        </span>

        <span class="mt-0.5 flex h-4 items-center gap-2 text-xs">
          <span v-if="hasPromo" class="text-muted line-through">
            {{ formatRupiah(product.originalPrice) }}
          </span>
          <span v-else-if="outOfStock" class="font-semibold text-rose-600">Stok habis</span>
        </span>
      </span>
    </span>
  </RouterLink>
</template>
