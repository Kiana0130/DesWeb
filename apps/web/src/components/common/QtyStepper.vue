<script setup>
import { computed } from 'vue'
import { Minus, Plus } from '@lucide/vue'

const props = defineProps({
  modelValue: { type: Number, default: 1 },
  min: { type: Number, default: 1 },
  max: { type: Number, default: Number.POSITIVE_INFINITY },
  disabled: { type: Boolean, default: false },
  size: {
    type: String,
    default: 'md',
    validator: (value) => ['sm', 'md'].includes(value),
  },
  ariaLabel: { type: String, default: 'Jumlah' },
})

const emit = defineEmits(['update:modelValue'])

const current = computed(() => {
  const value = Number.isFinite(props.modelValue) ? Math.trunc(props.modelValue) : props.min
  return Math.min(Math.max(value, props.min), props.max)
})

const canDecrease = computed(() => !props.disabled && current.value > props.min)
const canIncrease = computed(() => !props.disabled && current.value < props.max)

const sizeClasses = {
  sm: { button: 'h-8 w-8', value: 'min-w-8 text-sm', glyph: 'h-4 w-4' },
  md: { button: 'h-10 w-10', value: 'min-w-10 text-sm', glyph: 'h-4 w-4' },
}

const parts = computed(() => sizeClasses[props.size] ?? sizeClasses.md)

function setValue(next) {
  const clamped = Math.min(Math.max(next, props.min), props.max)
  if (clamped !== props.modelValue) emit('update:modelValue', clamped)
  return clamped
}

function decrease() {
  if (!canDecrease.value) return
  setValue(current.value - 1)
}

function increase() {
  if (!canIncrease.value) return
  setValue(current.value + 1)
}
</script>

<template>
  <div
    class="inline-flex items-center rounded-xl border border-line bg-white"
    role="group"
    :aria-label="ariaLabel"
  >
    <button
      type="button"
      class="flex items-center justify-center rounded-l-xl text-ink-soft transition-colors hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:text-muted/40 disabled:hover:bg-transparent"
      :class="parts.button"
      :disabled="!canDecrease"
      :aria-label="`Kurangi jumlah`"
      @click="decrease"
    >
      <Minus :class="parts.glyph" :stroke-width="2" aria-hidden="true" />
    </button>

    <span
      class="flex items-center justify-center px-1 font-bold text-ink tabular-nums"
      :class="parts.value"
      aria-live="polite"
    >
      {{ current }}
    </span>

    <button
      type="button"
      class="flex items-center justify-center rounded-r-xl text-ink-soft transition-colors hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:text-muted/40 disabled:hover:bg-transparent"
      :class="parts.button"
      :disabled="!canIncrease"
      :aria-label="`Tambah jumlah`"
      @click="increase"
    >
      <Plus :class="parts.glyph" :stroke-width="2" aria-hidden="true" />
    </button>
  </div>
</template>
