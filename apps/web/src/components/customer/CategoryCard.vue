<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Candy, CookingPot, CupSoda, Droplet, Package, UtensilsCrossed, Wheat } from '@lucide/vue'

const props = defineProps({
  category: { type: Object, required: true },
})

// Mapping eksplisit dari identifier ikon kategori ke komponen Lucide.
const CATEGORY_ICONS = {
  rice: Wheat,
  oil: Droplet,
  sugar: Candy,
  spice: CookingPot,
  kitchen: UtensilsCrossed,
  drink: CupSoda,
}

const iconComponent = computed(() => CATEGORY_ICONS[props.category.icon] ?? Package)
</script>

<template>
  <RouterLink
    :to="{ path: '/katalog', query: { kategori: category.slug } }"
    class="group flex items-start gap-3 rounded-card border border-line bg-white p-4 shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
  >
    <span
      class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-mint-100 text-forest-700 transition-colors group-hover:bg-brand-100"
      aria-hidden="true"
    >
      <component :is="iconComponent" class="h-5 w-5" :stroke-width="1.8" />
    </span>

    <span class="min-w-0 flex-1">
      <span class="block text-sm font-extrabold tracking-tight text-ink sm:text-base">
        {{ category.name }}
      </span>
      <span class="mt-0.5 block text-xs leading-relaxed text-muted sm:text-[13px]">
        {{ category.description }}
      </span>
    </span>
  </RouterLink>
</template>
