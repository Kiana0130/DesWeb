<script setup>
import { computed } from 'vue'

import ProductGrid from '@/components/customer/ProductGrid.vue'
import { useProductStore } from '@/stores/products'

const props = defineProps({
  product: { type: Object, required: true },
  limit: { type: Number, default: 4 },
})

const productStore = useProductStore()

const relatedProducts = computed(() => {
  const current = props.product
  const limit = Math.max(1, props.limit)
  const pool = productStore.activeProducts.filter((item) => item.id !== current.id)

  const picked = pool.filter((item) => item.categoryId === current.categoryId)
  const pickedIds = new Set(picked.map((item) => item.id))

  // Lengkapi dengan produk unggulan lain bila kategori tidak punya cukup produk.
  if (picked.length < limit) {
    for (const item of pool) {
      if (picked.length >= limit) break
      if (!pickedIds.has(item.id) && item.isFeatured) {
        picked.push(item)
        pickedIds.add(item.id)
      }
    }
  }

  // Terakhir, isi sisa slot dengan produk aktif lain (tanpa duplikasi).
  if (picked.length < limit) {
    for (const item of pool) {
      if (picked.length >= limit) break
      if (!pickedIds.has(item.id)) {
        picked.push(item)
        pickedIds.add(item.id)
      }
    }
  }

  return picked.slice(0, limit)
})
</script>

<template>
  <section aria-labelledby="related-heading">
    <div class="max-w-2xl">
      <h2 id="related-heading" class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
        Produk Terkait
      </h2>
      <p class="mt-1.5 text-sm leading-relaxed text-muted sm:text-[15px]">
        Lengkapi belanja dapur Anda.
      </p>
    </div>

    <div class="mt-5">
      <ProductGrid
        :products="relatedProducts"
        empty-title="Belum ada produk terkait"
        empty-description="Produk lain akan muncul di sini setelah ditambahkan ke katalog."
      />
    </div>
  </section>
</template>
