<script setup>
import { computed } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'

const props = defineProps({
  page: { type: Number, default: 1 },
  totalPages: { type: Number, default: 1 },
  totalItems: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])

const canPrev = computed(() => !props.loading && props.page > 1)
const canNext = computed(() => !props.loading && props.page < props.totalPages)
</script>

<template>
  <div
    v-if="totalPages > 1"
    class="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white px-4 py-3 shadow-card"
  >
    <p class="text-xs text-muted sm:text-sm">
      Halaman <span class="font-bold text-ink">{{ page }}</span> dari
      <span class="font-bold text-ink">{{ totalPages }}</span>
      <span v-if="totalItems > 0"> ({{ totalItems }} data)</span>
    </p>

    <div class="flex items-center gap-2">
      <BaseButton
        variant="outline"
        size="sm"
        :disabled="!canPrev"
        data-testid="pagination-prev"
        @click="emit('change', page - 1)"
      >
        <template #icon-left>
          <ChevronLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        </template>
        Sebelumnya
      </BaseButton>

      <BaseButton
        variant="outline"
        size="sm"
        :disabled="!canNext"
        data-testid="pagination-next"
        @click="emit('change', page + 1)"
      >
        Berikutnya
        <template #icon-right>
          <ChevronRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        </template>
      </BaseButton>
    </div>
  </div>
</template>
