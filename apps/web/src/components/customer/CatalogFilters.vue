<script setup>
import { computed } from 'vue'
import { ChevronDown, RotateCcw, Search, X } from '@lucide/vue'

import { DEFAULT_CATEGORY_FILTER, DEFAULT_SORT, SORT_OPTIONS } from '@/stores/products'

const props = defineProps({
  categories: { type: Array, default: () => [] },
  searchQuery: { type: String, default: '' },
  selectedCategory: { type: String, default: DEFAULT_CATEGORY_FILTER },
  sortBy: { type: String, default: DEFAULT_SORT },
  resultCount: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits([
  'update:searchQuery',
  'update:selectedCategory',
  'update:sortBy',
  'reset',
])

const categoryOptions = computed(() => [
  { slug: DEFAULT_CATEGORY_FILTER, name: 'Semua' },
  ...props.categories.map((category) => ({ slug: category.slug, name: category.name })),
])

const hasActiveFilters = computed(
  () =>
    props.searchQuery.trim() !== '' ||
    props.selectedCategory !== DEFAULT_CATEGORY_FILTER ||
    props.sortBy !== DEFAULT_SORT,
)

function onSearchInput(event) {
  emit('update:searchQuery', event.target.value)
}

function clearSearch() {
  emit('update:searchQuery', '')
}

function selectCategory(slug) {
  emit('update:selectedCategory', slug)
}

function onSortChange(event) {
  emit('update:sortBy', event.target.value)
}
</script>

<template>
  <div>
    <div class="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
      <div class="max-w-xl">
        <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
          Lengkapi kebutuhan dapur
        </p>
        <h1 class="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          Katalog Produk
        </h1>
        <p class="mt-2 text-sm leading-relaxed text-muted sm:text-base">
          Dari belanja harian sampai stok bulanan, pilih satuan sesuai kebutuhan Anda.
        </p>
      </div>

      <div class="w-full lg:max-w-sm">
        <label for="catalog-search" class="sr-only">Cari produk</label>
        <div class="relative">
          <Search
            class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted"
            :stroke-width="2"
            aria-hidden="true"
          />
          <input
            id="catalog-search"
            type="text"
            role="searchbox"
            autocomplete="off"
            :value="searchQuery"
            placeholder="Cari beras, minyak, gula, dan kebutuhan lainnya..."
            class="h-12 w-full rounded-xl border border-line bg-white pr-10 pl-10 text-sm text-ink shadow-card transition-colors placeholder:text-muted/80 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            @input="onSearchInput"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            aria-label="Hapus pencarian"
            @click="clearSearch"
          >
            <X class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>

    <div class="mt-6 flex flex-col gap-4">
      <div
        class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
        role="group"
        aria-label="Filter kategori"
      >
        <button
          v-for="option in categoryOptions"
          :key="option.slug"
          type="button"
          class="h-9 shrink-0 rounded-pill px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :class="
            selectedCategory === option.slug
              ? 'bg-forest-700 text-white'
              : 'border border-line bg-white text-ink-soft hover:border-brand-200 hover:bg-mint-50 hover:text-forest-700'
          "
          :aria-pressed="selectedCategory === option.slug"
          @click="selectCategory(option.slug)"
        >
          {{ option.name }}
        </button>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted" aria-live="polite">
          <template v-if="loading">Memuat produk...</template>
          <template v-else>
            Menampilkan <span class="font-semibold text-ink-soft">{{ resultCount }}</span> produk
          </template>
        </p>

        <div class="flex items-center gap-2">
          <button
            v-if="hasActiveFilters"
            type="button"
            class="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-forest-700 transition-colors hover:bg-mint-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            @click="emit('reset')"
          >
            <RotateCcw class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            Reset filter
          </button>

          <div class="relative">
            <label for="catalog-sort" class="sr-only">Urutkan produk</label>
            <select
              id="catalog-sort"
              :value="sortBy"
              class="h-10 appearance-none rounded-xl border border-line bg-white pr-9 pl-3.5 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              @change="onSortChange"
            >
              <option v-for="option in SORT_OPTIONS" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
            <ChevronDown
              class="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-muted"
              :stroke-width="2"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
