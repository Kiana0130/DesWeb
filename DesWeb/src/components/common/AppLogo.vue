<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Store } from '@lucide/vue'

const props = defineProps({
  to: { type: [String, Object], default: '/' },
  size: {
    type: String,
    default: 'md',
    validator: (value) => ['sm', 'md', 'lg'].includes(value),
  },
  showTagline: { type: Boolean, default: true },
  variant: {
    type: String,
    default: 'default',
    validator: (value) => ['default', 'light'].includes(value),
  },
})

const isLink = computed(() => Boolean(props.to))

const sizeClasses = {
  sm: {
    icon: 'h-8 w-8 rounded-lg',
    iconGlyph: 'h-4 w-4',
    title: 'text-sm',
    tagline: 'text-[10px]',
  },
  md: {
    icon: 'h-10 w-10 rounded-xl',
    iconGlyph: 'h-5 w-5',
    title: 'text-base',
    tagline: 'text-[11px]',
  },
  lg: { icon: 'h-12 w-12 rounded-2xl', iconGlyph: 'h-6 w-6', title: 'text-xl', tagline: 'text-xs' },
}

const parts = computed(() => sizeClasses[props.size] ?? sizeClasses.md)
const isLight = computed(() => props.variant === 'light')
</script>

<template>
  <component
    :is="isLink ? RouterLink : 'div'"
    :to="isLink ? to : undefined"
    class="inline-flex items-center gap-2.5 rounded-xl transition-opacity hover:opacity-90"
    :class="isLink ? 'focus-visible:outline-2 focus-visible:outline-offset-4' : ''"
    :aria-label="isLight ? 'Cahaya Maspul — kembali ke beranda' : undefined"
  >
    <span
      class="flex shrink-0 items-center justify-center"
      :class="[
        parts.icon,
        isLight ? 'bg-brand-500 text-white' : 'bg-mint-100 text-brand-700 ring-1 ring-brand-100',
      ]"
      aria-hidden="true"
    >
      <Store :class="parts.iconGlyph" :stroke-width="1.8" />
    </span>
    <span class="flex min-w-0 flex-col leading-tight">
      <span
        class="truncate font-extrabold tracking-tight"
        :class="[parts.title, isLight ? 'text-white' : 'text-ink']"
      >
        Cahaya Maspul
      </span>
      <span
        v-if="showTagline"
        class="truncate font-semibold uppercase tracking-[0.14em]"
        :class="[parts.tagline, isLight ? 'text-mint-200' : 'text-muted']"
      >
        Toko Sembako
      </span>
    </span>
  </component>
</template>
