<script setup>
import { computed } from 'vue'

const props = defineProps({
  variant: {
    type: String,
    default: 'primary',
    validator: (value) => ['primary', 'secondary', 'outline', 'ghost', 'danger'].includes(value),
  },
  size: {
    type: String,
    default: 'md',
    validator: (value) => ['sm', 'md', 'lg'].includes(value),
  },
  type: {
    type: String,
    default: 'button',
    validator: (value) => ['button', 'submit', 'reset'].includes(value),
  },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  block: { type: Boolean, default: false },
})

const isDisabled = computed(() => props.disabled || props.loading)

const variantClasses = {
  primary: 'bg-brand-500 text-forest-900 hover:bg-brand-400 active:bg-brand-600 shadow-sm',
  secondary: 'bg-mint-100 text-forest-700 hover:bg-mint-200 active:bg-mint-300',
  outline: 'border border-line bg-white text-ink hover:border-brand-200 hover:bg-mint-50',
  ghost: 'bg-transparent text-forest-700 hover:bg-mint-100',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 active:bg-rose-800 shadow-sm',
}

const sizeClasses = {
  sm: 'h-9 gap-1.5 px-3 text-sm',
  md: 'h-11 gap-2 px-4 text-sm',
  lg: 'h-12 gap-2.5 px-5 text-base',
}
</script>

<template>
  <button
    :type="type"
    :disabled="isDisabled"
    :aria-busy="loading ? 'true' : undefined"
    class="inline-flex shrink-0 items-center justify-center rounded-xl font-semibold transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100"
    :class="[variantClasses[variant], sizeClasses[size], block ? 'w-full' : '']"
  >
    <span
      v-if="loading"
      class="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
    <slot v-else name="icon-left" />
    <span class="truncate"><slot /></span>
    <slot name="icon-right" />
  </button>
</template>
