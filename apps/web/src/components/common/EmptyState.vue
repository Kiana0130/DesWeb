<script setup>
import { Inbox } from '@lucide/vue'

defineProps({
  title: { type: String, default: 'Belum ada data' },
  description: { type: String, default: '' },
  icon: { type: [Object, Function], default: null },
  compact: { type: Boolean, default: false },
})
</script>

<template>
  <div
    class="flex flex-col items-center justify-center rounded-card border border-dashed border-mint-300 bg-mint-50/70 px-6 text-center"
    :class="compact ? 'py-8' : 'py-12 sm:py-16'"
  >
    <span
      class="mb-4 flex items-center justify-center rounded-2xl bg-white text-brand-600 ring-1 ring-mint-200"
      :class="compact ? 'h-12 w-12' : 'h-14 w-14'"
      aria-hidden="true"
    >
      <component :is="icon || Inbox" :class="compact ? 'h-6 w-6' : 'h-7 w-7'" :stroke-width="1.7" />
    </span>

    <h3 class="text-base font-extrabold tracking-tight text-ink sm:text-lg">
      {{ title }}
    </h3>
    <p v-if="description" class="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">
      {{ description }}
    </p>

    <div v-if="$slots.action || $slots.default" class="mt-5 flex flex-wrap justify-center gap-3">
      <slot name="action" />
      <slot />
    </div>
  </div>
</template>
