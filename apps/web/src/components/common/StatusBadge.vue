<script setup>
import { computed } from 'vue'
import { getOrderStatusLabel, getPaymentStatusLabel } from '@/data/orderStatus'

const props = defineProps({
  status: { type: String, default: '' },
  kind: {
    type: String,
    default: 'order',
    validator: (value) => ['order', 'payment', 'generic'].includes(value),
  },
  label: { type: String, default: '' },
  tone: { type: String, default: '' },
  size: {
    type: String,
    default: 'sm',
    validator: (value) => ['sm', 'md'].includes(value),
  },
  withDot: { type: Boolean, default: true },
})

const ORDER_STYLES = {
  baru: { badge: 'bg-cream-100 text-amber-800 ring-cream-300', dot: 'bg-amber-500' },
  diproses: { badge: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500' },
  siap_diambil: { badge: 'bg-mint-100 text-forest-700 ring-mint-300', dot: 'bg-brand-500' },
  selesai: { badge: 'bg-brand-50 text-brand-800 ring-brand-200', dot: 'bg-brand-600' },
  dibatalkan: { badge: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500' },
}

const PAYMENT_STYLES = {
  unpaid: { badge: 'bg-surface text-muted ring-line', dot: 'bg-muted' },
  partially_paid: { badge: 'bg-cream-100 text-amber-800 ring-cream-300', dot: 'bg-amber-500' },
  paid: { badge: 'bg-brand-50 text-brand-800 ring-brand-200', dot: 'bg-brand-600' },
  partially_refunded: { badge: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500' },
  refunded: { badge: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500' },
}

const TONE_STYLES = {
  success: { badge: 'bg-brand-50 text-brand-800 ring-brand-200', dot: 'bg-brand-600' },
  info: { badge: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500' },
  warning: { badge: 'bg-cream-100 text-amber-800 ring-cream-300', dot: 'bg-amber-500' },
  danger: { badge: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500' },
  mint: { badge: 'bg-mint-100 text-forest-700 ring-mint-300', dot: 'bg-brand-500' },
  neutral: { badge: 'bg-surface text-muted ring-line', dot: 'bg-muted' },
}

const style = computed(() => {
  if (props.tone && TONE_STYLES[props.tone]) return TONE_STYLES[props.tone]
  if (props.kind === 'payment') return PAYMENT_STYLES[props.status] ?? TONE_STYLES.neutral
  if (props.kind === 'order') return ORDER_STYLES[props.status] ?? TONE_STYLES.neutral
  return TONE_STYLES.neutral
})

const displayLabel = computed(() => {
  if (props.label) return props.label
  if (props.kind === 'payment') return getPaymentStatusLabel(props.status)
  if (props.kind === 'order') return getOrderStatusLabel(props.status)
  return props.status || '—'
})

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
    {{ displayLabel }}
  </span>
</template>
