<script setup>
import { Eye, EyeOff, Layers, Pencil, ToggleLeft, ToggleRight, Trash2 } from '@lucide/vue'

import ProductImage from '@/components/common/ProductImage.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { formatQty } from '@/utils/decimal'

const props = defineProps({
  products: { type: Array, default: () => [] },
})

const emit = defineEmits(['edit', 'manage', 'toggle', 'toggle-web', 'hard-delete'])

const ROW_GRID =
  'lg:grid-cols-[minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,11.5rem)]'

function defaultUnit(product) {
  const units = product.units ?? []
  return units.find((u) => u.isDefaultWebUnit) ?? units[0] ?? null
}

function isWebVisible(product) {
  return (product.units ?? []).some((u) => u.isActive !== false && u.isWebVisible)
}

function poolSummary(product) {
  const pools = product.stockPools ?? []
  if (pools.length === 0) return 'Belum ada stok'
  return pools
    .map((p) => {
      const avail = formatQty(p.availableQty)
      const reserved = Number(p.reservedQty ?? 0)
      return reserved > 0
        ? `${avail} ${p.baseUnit} (${formatQty(reserved)} ditahan)`
        : `${avail} ${p.baseUnit}`
    })
    .join(' · ')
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
      <span>Harga Jual</span>
      <span>Sisa Stok</span>
      <span>Status &amp; Web</span>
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
          <div class="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
            <div class="w-12 shrink-0">
              <ProductImage
                :src="product.imageUrl"
                :alt="product.name"
                ratio="square"
                rounded="lg"
                :show-placeholder-label="false"
              />
            </div>
            <div class="min-w-0">
              <p class="truncate text-sm font-extrabold tracking-tight text-ink">
                {{ product.name }}
              </p>
              <p class="mt-0.5 truncate text-xs text-muted">
                <span v-if="product.sku" class="font-mono">{{ product.sku }} · </span>
                <span>{{ product.stockMode === 'SEPARATE' ? 'Stok Terpisah' : 'Stok Gabungan' }}</span>
                <span v-if="product.isFeatured"> · Unggulan</span>
              </p>
            </div>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Kategori</p>
            <p class="truncate text-sm text-ink-soft">
              {{ product.category?.name || 'Tanpa kategori' }}
            </p>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Harga Jual</p>
            <p v-if="defaultUnit(product)" class="text-sm font-extrabold text-forest-800 tabular-nums">
              {{ formatRupiah(defaultUnit(product).sellPrice) }}
            </p>
            <p class="text-xs text-muted">
              {{ product.units?.length ?? 0 }} satuan
              <template v-if="defaultUnit(product)"> · {{ defaultUnit(product).name }}</template>
            </p>
          </div>

          <div class="min-w-0">
            <p class="text-[11px] tracking-wide text-muted uppercase lg:hidden">Sisa Stok</p>
            <p class="truncate text-sm font-bold text-ink tabular-nums">
              {{ poolSummary(product) }}
            </p>
            <p class="text-[11px] text-muted">Jumlah barang di toko</p>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <p class="w-full text-[11px] tracking-wide text-muted uppercase lg:hidden">Status &amp; Web</p>
            <StatusBadge
              kind="generic"
              :label="product.isActive ? 'Aktif' : 'Nonaktif'"
              :tone="product.isActive ? 'success' : 'neutral'"
            />
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap transition-colors"
              :class="
                isWebVisible(product)
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
              "
              :title="
                isWebVisible(product)
                  ? 'Sedang TAMPIL di website pelanggan — klik untuk sembunyikan'
                  : 'Sedang DISEMBUNYIKAN dari website pelanggan — klik untuk tampilkan di web'
              "
              @click="emit('toggle-web', product)"
            >
              <Eye v-if="isWebVisible(product)" class="h-3 w-3 shrink-0" aria-hidden="true" />
              <EyeOff v-else class="h-3 w-3 shrink-0" aria-hidden="true" />
              {{ isWebVisible(product) ? 'Tampil di Web' : 'Sembunyi di Web' }}
            </button>
          </div>

          <div
            class="col-span-2 -mx-4 flex flex-wrap items-center gap-1.5 border-t border-line px-4 pt-3 sm:-mx-5 sm:px-5 lg:col-span-1 lg:mx-0 lg:justify-end lg:border-t-0 lg:px-0 lg:pt-0"
          >
            <button
              type="button"
              class="flex h-9 items-center gap-1.5 rounded-xl border border-brand-200 bg-mint-50 px-2.5 text-xs font-bold text-forest-700 transition-colors hover:bg-mint-100"
              :aria-label="`Kelola foto, satuan, dan kode ${product.name}`"
              :title="`Foto, Satuan, Harga & QR`"
              @click="emit('manage', product)"
            >
              <Layers class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span class="lg:hidden xl:inline">Kelola</span>
            </button>

            <button
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50 hover:text-forest-700"
              :aria-label="`Edit ${product.name}`"
              :title="`Edit info produk`"
              @click="emit('edit', product)"
            >
              <Pencil class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            </button>

            <button
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-xl border transition-colors"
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
              <ToggleRight v-if="product.isActive" class="h-5 w-5" :stroke-width="1.8" />
              <ToggleLeft v-else class="h-5 w-5" :stroke-width="1.8" />
            </button>

            <button
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100 hover:text-rose-700"
              :aria-label="`Hapus permanen ${product.name}`"
              :title="`Hapus permanen (hard delete) produk`"
              :data-testid="`hard-delete-product-${product.id}`"
              @click="emit('hard-delete', product)"
            >
              <Trash2 class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            </button>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
