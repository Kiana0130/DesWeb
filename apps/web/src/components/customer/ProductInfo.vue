<script setup>
import { computed } from 'vue'
import { CircleAlert, CircleCheck, Package, ShoppingCart, ZoomIn } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import ProductImage from '@/components/common/ProductImage.vue'
import QtyStepper from '@/components/common/QtyStepper.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { getCategoryName } from '@/data/categories'

const props = defineProps({
  product: { type: Object, required: true },
  qty: { type: Number, default: 1 },
})

const emit = defineEmits(['update:qty', 'add'])

const outOfStock = computed(() => props.product.stock <= 0)
const hasPromo = computed(
  () =>
    typeof props.product.originalPrice === 'number' &&
    props.product.originalPrice > props.product.price,
)
const categoryName = computed(() => getCategoryName(props.product.categoryId))
const maxQty = computed(() => Math.max(1, props.product.stock))
const packLabel = computed(() => {
  const firstWord = String(props.product.unit ?? '')
    .trim()
    .split(/\s+/)[0]
  return firstWord ? firstWord.toLowerCase() : 'unit'
})

const localQty = computed({
  get: () => Math.min(Math.max(props.qty, 1), maxQty.value),
  set: (value) => emit('update:qty', value),
})
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-2 lg:gap-10">
    <div class="min-w-0">
      <ProductImage
        :src="product.image"
        :alt="`Foto ${product.name}`"
        ratio="square"
        rounded="3xl"
        :class="outOfStock ? 'opacity-85' : ''"
      />
      <p class="mt-3 flex items-center gap-2 text-xs text-muted">
        <ZoomIn class="h-4 w-4 shrink-0" :stroke-width="1.9" aria-hidden="true" />
        Foto produk · {{ product.unit.toLowerCase() }}
      </p>
    </div>

    <div class="min-w-0">
      <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
        {{ categoryName }} · Toko Sembako
      </p>

      <h1 class="mt-2 text-2xl leading-tight font-extrabold tracking-tight text-ink sm:text-3xl">
        {{ product.name }}
      </h1>

      <p
        class="mt-2 flex items-center gap-1.5 text-sm font-semibold"
        :class="outOfStock ? 'text-rose-600' : 'text-brand-700'"
      >
        <component
          :is="outOfStock ? CircleAlert : CircleCheck"
          class="h-4 w-4 shrink-0"
          :stroke-width="2"
          aria-hidden="true"
        />
        {{ outOfStock ? 'Stok habis' : `Tersedia · ${product.stock} ${packLabel}` }}
      </p>

      <div class="mt-4 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <p class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
          {{ formatRupiah(product.price) }}
        </p>
        <p v-if="hasPromo" class="text-sm text-muted line-through">
          {{ formatRupiah(product.originalPrice) }}
        </p>
        <span
          v-if="hasPromo"
          class="rounded-pill bg-brand-500 px-2.5 py-1 text-[11px] font-extrabold text-forest-900"
        >
          Promo
        </span>
      </div>
      <p class="mt-1 text-xs text-muted">per {{ product.unit.toLowerCase() }} · harga eceran</p>

      <hr class="my-5 border-line" />

      <h2 class="text-sm font-extrabold tracking-tight text-ink">Deskripsi Produk</h2>
      <p class="mt-2 text-sm leading-relaxed text-ink-soft sm:text-[15px]">
        {{ product.description || 'Belum ada deskripsi untuk produk ini.' }}
      </p>

      <dl class="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        <div class="flex gap-2">
          <dt class="text-muted">Satuan</dt>
          <dd class="font-semibold text-ink">{{ product.unit }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-muted">Kategori</dt>
          <dd class="font-semibold text-ink">{{ categoryName }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-muted">Stok</dt>
          <dd class="font-semibold text-ink">
            {{ outOfStock ? 'Habis' : `${product.stock} ${packLabel}` }}
          </dd>
        </div>
      </dl>

      <div class="mt-6">
        <p id="product-qty-label" class="text-sm font-semibold text-ink-soft">Jumlah</p>
        <div class="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
          <QtyStepper
            v-model="localQty"
            :min="1"
            :max="maxQty"
            :disabled="outOfStock"
            aria-label="Jumlah produk"
            data-testid="detail-qty"
          />

          <BaseButton
            size="lg"
            class="flex-1"
            :disabled="outOfStock"
            data-testid="detail-add"
            @click="emit('add', localQty)"
          >
            <template #icon-left>
              <ShoppingCart class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
            </template>
            {{ outOfStock ? 'Stok Habis' : 'Tambah ke Keranjang' }}
          </BaseButton>
        </div>
      </div>

      <div
        class="mt-4 flex items-start gap-3 rounded-2xl bg-cream-100 p-4 text-sm leading-relaxed text-amber-900"
      >
        <Package
          class="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
          :stroke-width="1.8"
          aria-hidden="true"
        />
        <p>
          Butuh banyak? Tambahkan beberapa kemasan ke keranjang, lalu atur jumlahnya di halaman
          keranjang.
        </p>
      </div>
    </div>
  </div>
</template>
