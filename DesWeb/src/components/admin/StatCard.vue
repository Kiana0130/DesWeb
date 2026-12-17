<script setup>
import { computed } from 'vue'

const props = defineProps({
  title: { type: String, required: true },
  value: { type: [String, Number], required: true },
  description: { type: String, default: '' },
  icon: { type: [Object, Function], default: null },
  variant: {
    type: String,
    default: 'brand',
    validator: (value) => ['brand', 'mint', 'cream', 'sky', 'rose', 'forest'].includes(value),
  },
})

const ACCENTS = {
  brand: 'bg-brand-100 text-forest-700',
  mint: 'bg-mint-100 text-brand-700',
  cream: 'bg-cream-100 text-amber-800',
  sky: 'bg-sky-50 text-sky-700',
  rose: 'bg-rose-50 text-rose-700',
  forest: 'bg-forest-700 text-mint-100',
}

const accentClass = computed(() => ACCENTS[props.variant] ?? ACCENTS.brand)
</script>

<template>
  <article class="rounded-card border border-line bg-white p-3.5 shadow-card sm:p-5">
    <div class="flex items-start justify-between gap-2 sm:gap-3">
      <p class="text-xs leading-snug font-semibold text-muted sm:text-sm">{{ title }}</p>

      <span
        v-if="icon"
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-9 sm:w-9"
        :class="accentClass"
        aria-hidden="true"
      >
        <component :is="icon" class="h-4 w-4 sm:h-5 sm:w-5" :stroke-width="1.8" />
      </span>
    </div>

    <p
      class="mt-1.5 text-2xl font-extrabold tracking-tight text-ink tabular-nums sm:mt-2 sm:text-[28px]"
    >
      {{ value }}
    </p>

    <p
      v-if="description"
      class="mt-1 text-[11px] leading-snug text-muted sm:text-xs sm:leading-relaxed"
    >
      {{ description }}
    </p>
  </article>
</template>
