<script setup>
import { ChevronRight } from '@lucide/vue'
import { RouterLink } from 'vue-router'

defineOptions({ name: 'BreadcrumbNav' })

defineProps({
  /**
   * Daftar item breadcrumb: `{ label, to? }`.
   * Item terakhir atau item tanpa `to` dirender sebagai halaman aktif.
   */
  items: { type: Array, default: () => [] },
})

function isLink(item, index, total) {
  return index < total - 1 && Boolean(item.to)
}
</script>

<template>
  <nav aria-label="Breadcrumb">
    <ol class="flex flex-wrap items-center gap-1.5 text-xs text-muted sm:text-sm">
      <li
        v-for="(item, index) in items"
        :key="`${item.label}-${index}`"
        class="flex min-w-0 items-center gap-1.5"
      >
        <RouterLink
          v-if="isLink(item, index, items.length)"
          :to="item.to"
          class="rounded transition-colors hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          {{ item.label }}
        </RouterLink>

        <span
          v-else
          class="max-w-[16rem] truncate font-semibold text-brand-700 sm:max-w-md"
          aria-current="page"
        >
          {{ item.label }}
        </span>

        <ChevronRight
          v-if="index < items.length - 1"
          class="h-3.5 w-3.5 shrink-0 text-muted/70"
          :stroke-width="2"
          aria-hidden="true"
        />
      </li>
    </ol>
  </nav>
</template>
