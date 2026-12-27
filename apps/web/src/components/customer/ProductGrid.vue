<script setup>
import EmptyState from '@/components/common/EmptyState.vue'
import ProductCard from '@/components/customer/ProductCard.vue'

defineProps({
  products: { type: Array, default: () => [] },
  emptyTitle: { type: String, default: 'Belum ada produk' },
  emptyDescription: { type: String, default: 'Produk untuk bagian ini belum tersedia.' },
})
</script>

<template>
  <div
    v-if="products.length > 0"
    class="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4"
  >
    <ProductCard v-for="product in products" :key="product.id" :product="product" />
  </div>

  <EmptyState v-else :title="emptyTitle" :description="emptyDescription" compact>
    <template v-if="$slots['empty-action']" #action>
      <slot name="empty-action" />
    </template>
  </EmptyState>
</template>
