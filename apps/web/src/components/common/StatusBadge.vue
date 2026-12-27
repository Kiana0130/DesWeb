<script setup>
import { computed } from 'vue'
import { getOrderStatusLabel } from '@/data/orderStatus'

const props = defineProps({
  status: { type: String, default: '' },
  size: {
    type: String,
    default: 'sm',
    validator: (value) => ['sm', 'md'].includes(value),
  },
  withDot: { type: Boolean, default: true },
})

const STATUS_STYLES = {
  baru: { badge: 'bg-cream-100 text-amber-800 ring-cream-300', dot: 'bg-amber-500' },
  diproses: { badge: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500' },
  siap_diambil: { badge: 'bg-mint-100 text-forest-700 ring-mint-300', dot: 'bg-brand-500' },
  selesai: { badge: 'bg-brand-50 text-brand-800 ring-brand-200', dot: 'bg-brand-600' },
  dibatalkan: { badge: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500' },
}

const UNKNOWN_STYLE = { badge: 'bg-surface text-muted ring-line', dot: 'bg-muted' }

const known = computed(() => Object.prototype.hasOwnProperty.call(STATUS_STYLES, props.status))
const style = computed(() => (known.value ? STATUS_STYLES[props.status] : UNKNOWN_STYLE))
const label = computed(() =>
  known.value ? getOrderStatusLabel(props.status) : 'Status tidak dikenal',
)

const sizeClasses = {
  sm: 'px-2.5 py-1 text-xs',
  md: 'px-3 py-1.5 text-sm',
}
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-pill font-semibold ring-1 ring-inset whitespace-nowrap"
    :class="[style.badge, sizeClasses[size]]"
  >
    <span
      v-if="withDot"
      class="h-1.5 w-1.5 shrink-0 rounded-full"
      :class="style.dot"
      aria-hidden="true"
    />
    {{ label }}
  </span>
</template>
