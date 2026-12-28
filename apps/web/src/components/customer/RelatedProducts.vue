<script setup>
import { ref, watch } from 'vue'

import ProductGrid from '@/components/customer/ProductGrid.vue'
import { useProductStore } from '@/stores/products'

const props = defineProps({
  product: { type: Object, required: true },
  limit: { type: Number, default: 4 },
})

const productStore = useProductStore()
const relatedProducts = ref([])
const loading = ref(false)

watch(
  () => [props.product?.id, props.product?.categorySlug],
  async ([productId, categorySlug]) => {
    if (!productId) {
      relatedProducts.value = []
      return
    }
    loading.value = true
    relatedProducts.value = await productStore.fetchRelatedProducts(
      categorySlug,
      productId,
      props.limit,
    )
    loading.value = false
  },
  { immediate: true },
)
</script>

<template>
  <section v-if="loading || relatedProducts.length > 0" aria-labelledby="related-heading">
    <div class="max-w-2xl">
      <h2 id="related-heading" class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
        Produk Terkait
      </h2>
      <p class="mt-1.5 text-sm leading-relaxed text-muted sm:text-[15px]">
        Lengkapi belanja dapur Anda dari kategori yang sama.
      </p>
    </div>

    <div v-if="loading" class="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <div
        v-for="n in 4"
        :key="n"
        class="h-64 animate-pulse rounded-card border border-line bg-white p-3"
      />
    </div>

    <div v-else class="mt-5">
      <ProductGrid
        :products="relatedProducts"
        empty-title="Belum ada produk terkait"
        empty-description="Produk lain akan muncul di sini setelah ditambahkan ke katalog."
      />
    </div>
  </section>
</template>
