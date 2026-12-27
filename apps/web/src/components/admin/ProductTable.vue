<script setup>
import { Pencil, ToggleLeft, ToggleRight, Trash2 } from '@lucide/vue'

import { formatRupiah } from '@/composables/useFormatRupiah'
import { getCategoryName } from '@/data/categories'

const props = defineProps({
  products: { type: Array, default: () => [] },
})

const emit = defineEmits(['edit', 'delete', 'toggle'])

const ROW_GRID =
  'lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,7.5rem)]'

function hasPromo(product) {
  return typeof product.originalPrice === 'number' && product.originalPrice > product.price
}
</script>

<template>
  <div class="overflow-hidden rounded-card border border-line bg-white shadow-card">
    <div
      class="hidden border-b border-line px-5 py-3 text-[11px] font-bold tracking-[0.1em] text-muted uppercase lg:grid lg:gap-4"
      :class="ROW_GRID"
      aria-hidden="true"
    >
      <span>Produk</span>
      <span>Kategori</span>
      <span>Harga</span>
      <span>Stok</span>
      <span>Status</span>
      <span class="text-right">Aksi</span>
    </div>

    <ul class="divide-y divide-line">
      <li
        v-for="product in props.products"
        :key="product.id"
        class="px-4 py-4 sm:px-5"
        :data-product-id="product.id"
      >
        <div class="grid grid-cols-2 gap-x-4 gap-y-3 lg:items-center lg:gap-4" :class="ROW_GRID">
          <div class="col-span-2 min-w-0 lg:col-span-1">
            <p class="truncate text-sm font-extrabold tracking-tight text-ink">
              {{ product.name }}
            </p>
            <p class="mt-0.5 truncate text-xs text-muted">
              {{ product.unit }} · <span class="font-mono">{{ product.id }}</span>
            </p>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Kategori</p>
            <p class="truncate text-sm text-ink-soft">{{ getCategoryName(product.categoryId) }}</p>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Harga</p>
            <p class="text-sm font-semibold text-ink tabular-nums">
              {{ formatRupiah(product.price) }}
            </p>
            <p v-if="hasPromo(product)" class="text-[11px] text-muted line-through tabular-nums">
              {{ formatRupiah(product.originalPrice) }}
            </p>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Stok</p>
            <p
              class="text-sm font-semibold tabular-nums"
              :class="product.stock === 0 ? 'text-rose-600' : 'text-ink'"
            >
              {{ product.stock }}
            </p>
            <p v-if="product.stock === 0" class="text-[11px] font-semibold text-rose-600">
              Stok habis
            </p>
          </div>

          <div>
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Status</p>
            <span
              class="inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-semibold ring-1 ring-inset whitespace-nowrap"
              :class="
                product.isActive
                  ? 'bg-brand-50 text-brand-800 ring-brand-200'
                  : 'bg-surface text-muted ring-line'
              "
            >
              <span
                class="h-1.5 w-1.5 shrink-0 rounded-full"
                :class="product.isActive ? 'bg-brand-600' : 'bg-muted'"
                aria-hidden="true"
              />
              {{ product.isActive ? 'Aktif' : 'Nonaktif' }}
            </span>
          </div>

          <div
            class="col-span-2 -mx-4 flex items-center gap-2 border-t border-line px-4 pt-3 sm:-mx-5 sm:px-5 lg:col-span-1 lg:mx-0 lg:justify-end lg:border-t-0 lg:px-0 lg:pt-0"
          >
            <button
              type="button"
              class="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-white text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 lg:h-9 lg:w-9"
              :aria-label="`Edit ${product.name}`"
              :title="`Edit ${product.name}`"
              @click="emit('edit', product)"
            >
              <Pencil class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            </button>

            <button
              type="button"
              class="flex h-11 w-11 items-center justify-center rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 lg:h-9 lg:w-9"
              :class="
                product.isActive
                  ? 'border-mint-300 bg-mint-100 text-forest-700 hover:bg-mint-200'
                  : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
              "
              :aria-label="
                product.isActive ? `Nonaktifkan ${product.name}` : `Aktifkan ${product.name}`
              "
              :title="product.isActive ? 'Nonaktifkan produk' : 'Aktifkan produk'"
              @click="emit('toggle', product)"
            >
              <ToggleRight
                v-if="product.isActive"
                class="h-5 w-5"
                :stroke-width="1.8"
                aria-hidden="true"
              />
              <ToggleLeft v-else class="h-5 w-5" :stroke-width="1.8" aria-hidden="true" />
            </button>

            <button
              type="button"
              class="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-white text-muted transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 lg:h-9 lg:w-9"
              :aria-label="`Hapus ${product.name}`"
              :title="`Hapus ${product.name}`"
              @click="emit('delete', product)"
            >
              <Trash2 class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            </button>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
