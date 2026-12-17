<script setup>
import { ArrowRight, ChevronRight } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { formatOrderDateTime } from '@/utils/date'

const props = defineProps({
  orders: { type: Array, default: () => [] },
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['view'])

const FULL_GRID =
  'lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1fr)_auto]'
const COMPACT_GRID =
  'lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1fr)_auto]'

function itemCount(order) {
  return (order.items ?? []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
}
</script>

<template>
  <div class="overflow-hidden rounded-card border border-line bg-white shadow-card">
    <div
      v-if="!props.compact"
      class="hidden border-b border-line px-5 py-3 text-[11px] font-bold tracking-[0.1em] text-muted uppercase lg:grid lg:gap-4"
      :class="FULL_GRID"
      aria-hidden="true"
    >
      <span>ID Pesanan</span>
      <span>Pelanggan</span>
      <span>Tanggal</span>
      <span>Total</span>
      <span>Status</span>
      <span class="text-right">Aksi</span>
    </div>
    <div
      v-else
      class="hidden border-b border-line px-5 py-3 text-[11px] font-bold tracking-[0.1em] text-muted uppercase lg:grid lg:gap-4"
      :class="COMPACT_GRID"
      aria-hidden="true"
    >
      <span>ID Pesanan</span>
      <span>Pelanggan</span>
      <span>Total</span>
      <span>Status</span>
      <span class="text-right">Aksi</span>
    </div>

    <ul class="divide-y divide-line">
      <li
        v-for="order in props.orders"
        :key="order.id"
        class="px-4 py-4 transition-colors hover:bg-surface/70 sm:px-5"
        :data-order-id="order.id"
      >
        <div
          class="grid grid-cols-2 gap-x-4 gap-y-3 lg:items-center lg:gap-4"
          :class="props.compact ? COMPACT_GRID : FULL_GRID"
        >
          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">ID Pesanan</p>
            <p class="truncate text-sm font-extrabold text-ink">{{ order.id }}</p>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Pelanggan</p>
            <p class="truncate text-sm font-semibold text-ink-soft">{{ order.customerName }}</p>
            <p v-if="!props.compact" class="truncate text-xs text-muted">
              {{ order.customerPhone }}
            </p>
          </div>

          <template v-if="!props.compact">
            <div class="min-w-0">
              <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Tanggal</p>
              <p class="truncate text-sm text-ink-soft">
                {{ formatOrderDateTime(order.createdAt) }}
              </p>
              <p class="text-xs text-muted">{{ itemCount(order) }} item</p>
            </div>
          </template>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Total</p>
            <p class="truncate text-sm font-bold text-ink tabular-nums">
              {{ formatRupiah(order.total) }}
            </p>
            <p v-if="props.compact" class="text-xs leading-snug text-muted">
              {{ itemCount(order) }} item
            </p>
          </div>

          <div>
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Status</p>
            <StatusBadge :status="order.status" />
          </div>

          <div
            class="col-span-2 -mx-4 flex justify-end border-t border-line px-4 pt-3 sm:-mx-5 sm:px-5 lg:col-span-1 lg:mx-0 lg:border-t-0 lg:px-0 lg:pt-0"
          >
            <BaseButton
              variant="outline"
              size="md"
              :data-testid="`order-detail-${order.id}`"
              @click="emit('view', order)"
            >
              {{ props.compact ? 'Detail' : 'Lihat Detail' }}
              <template v-if="props.compact" #icon-right>
                <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              </template>
              <template v-else #icon-right>
                <ChevronRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              </template>
            </BaseButton>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
