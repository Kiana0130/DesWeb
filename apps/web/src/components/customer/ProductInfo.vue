<script setup>
import { computed } from 'vue'
import { CircleAlert, CircleCheck, Package, ShoppingCart, ZoomIn } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import ProductImage from '@/components/common/ProductImage.vue'
import QtyStepper from '@/components/common/QtyStepper.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { formatQty, parseQtyNumber } from '@/utils/decimal'

const props = defineProps({
  product: { type: Object, required: true },
  selectedUnitId: { type: String, default: '' },
  qty: { type: Number, default: 1 },
})

const emit = defineEmits(['update:selectedUnitId', 'update:qty', 'add'])

const units = computed(() => props.product.units ?? [])
const activeUnit = computed(
  () =>
    units.value.find((u) => u.id === props.selectedUnitId) ??
    props.product.defaultUnit ??
    units.value[0] ??
    null,
)

const outOfStock = computed(
  () => !activeUnit.value || !activeUnit.value.inStock || activeUnit.value.maxOrderQty <= 0,
)
const hasPromo = computed(
  () =>
    activeUnit.value &&
    typeof activeUnit.value.originalPrice === 'number' &&
    activeUnit.value.originalPrice > activeUnit.value.sellPrice,
)
const categoryName = computed(
  () => props.product.categoryName || props.product.category?.name || 'Umum',
)
const maxQty = computed(() => Math.max(activeUnit.value?.allowFractionalQty ? 0.1 : 1, activeUnit.value?.maxOrderQty ?? 0))
const allowFractional = computed(() => Boolean(activeUnit.value?.allowFractionalQty))
const unitSymbol = computed(() => activeUnit.value?.unitSymbol || 'unit')

const localQty = computed({
  get: () => props.qty,
  set: (value) => emit('update:qty', value),
})

const fractionalPresets = [0.25, 0.5, 1, 2]

function selectUnit(unitId) {
  emit('update:selectedUnitId', unitId)
}

function onFractionalInput(event) {
  const parsed = parseQtyNumber(event.target.value)
  if (parsed > 0) {
    emit('update:qty', Math.round(parsed * 1000) / 1000)
  }
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-2 lg:gap-10">
    <div class="min-w-0">
      <ProductImage
        :src="product.imageUrl || product.image"
        :alt="`Foto ${product.name}`"
        ratio="square"
        rounded="3xl"
        :class="outOfStock ? 'opacity-85' : ''"
      />
      <p class="mt-3 flex items-center gap-2 text-xs text-muted">
        <ZoomIn class="h-4 w-4 shrink-0" :stroke-width="1.9" aria-hidden="true" />
        Foto produk · {{ activeUnit ? activeUnit.name : 'Satuan belum tersedia' }}
      </p>
    </div>

    <div class="min-w-0">
      <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
        {{ categoryName }}
        <span v-if="product.sku"> · SKU {{ product.sku }}</span>
      </p>

      <h1 class="mt-2 text-2xl leading-tight font-extrabold tracking-tight text-ink sm:text-3xl">
        {{ product.name }}
      </h1>

      <p
        class="mt-2 flex items-center gap-1.5 text-sm font-semibold"
        :class="outOfStock ? 'text-rose-600' : 'text-brand-700'"
        data-testid="detail-stock-status"
      >
        <component
          :is="outOfStock ? CircleAlert : CircleCheck"
          class="h-4 w-4 shrink-0"
          :stroke-width="2"
          aria-hidden="true"
        />
        <template v-if="!activeUnit">Satuan belum tersedia</template>
        <template v-else-if="outOfStock">Stok habis untuk satuan ini</template>
        <template v-else>
          Tersedia · maks {{ formatQty(activeUnit.maxOrderQty) }} {{ unitSymbol }}
        </template>
      </p>

      <div v-if="activeUnit" class="mt-4 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <p class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl" data-testid="detail-price">
          {{ formatRupiah(activeUnit.sellPrice) }}
        </p>
        <p v-if="hasPromo" class="text-sm text-muted line-through">
          {{ formatRupiah(activeUnit.originalPrice) }}
        </p>
        <span
          v-if="hasPromo"
          class="rounded-pill bg-brand-500 px-2.5 py-1 text-[11px] font-extrabold text-forest-900"
        >
          Promo
        </span>
      </div>
      <p v-if="activeUnit" class="mt-1 text-xs text-muted">
        per {{ activeUnit.name }}
        <span v-if="parseQtyNumber(activeUnit.deductionQty) !== 1">
          · konversi {{ formatQty(activeUnit.deductionQty) }} satuan dasar stok
        </span>
      </p>

      <!-- Pilihan Multi-Satuan -->
      <div v-if="units.length > 0" class="mt-5">
        <p class="text-sm font-semibold text-ink-soft">
          Pilih Satuan{{ units.length > 1 ? ` (${units.length} pilihan)` : '' }}
        </p>
        <div
          class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
          role="radiogroup"
          aria-label="Pilihan satuan jual"
          data-testid="unit-selector"
        >
          <button
            v-for="u in units"
            :key="u.id"
            type="button"
            role="radio"
            :aria-checked="activeUnit?.id === u.id"
            :data-testid="`unit-option-${u.id}`"
            class="flex flex-col items-start rounded-xl border p-3 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            :class="
              activeUnit?.id === u.id
                ? 'border-forest-700 bg-mint-50 ring-1 ring-forest-700'
                : 'border-line bg-white hover:border-brand-300 hover:bg-mint-50/50'
            "
            @click="selectUnit(u.id)"
          >
            <div class="flex w-full items-center justify-between gap-2">
              <span class="text-sm font-extrabold text-ink">{{ u.name }}</span>
              <span
                class="rounded-pill px-2 py-0.5 text-[10px] font-bold"
                :class="
                  u.inStock && u.maxOrderQty > 0
                    ? 'bg-brand-50 text-brand-700'
                    : 'bg-rose-50 text-rose-700'
                "
              >
                {{ u.inStock && u.maxOrderQty > 0 ? `Stok ${formatQty(u.maxOrderQty)}` : 'Habis' }}
              </span>
            </div>
            <span class="mt-1 text-sm font-bold text-forest-700 tabular-nums">
              {{ formatRupiah(u.sellPrice) }}
            </span>
            <span class="mt-0.5 text-[11px] text-muted">
              Simbol: {{ u.unitSymbol }}
              <template v-if="parseQtyNumber(u.deductionQty) !== 1">
                · isi {{ formatQty(u.deductionQty) }}
              </template>
              <template v-if="u.allowFractionalQty"> · bisa pecahan</template>
            </span>
          </button>
        </div>
      </div>

      <hr class="my-5 border-line" />

      <h2 class="text-sm font-extrabold tracking-tight text-ink">Deskripsi Produk</h2>
      <p class="mt-2 text-sm leading-relaxed text-ink-soft sm:text-[15px]">
        {{ product.description || 'Belum ada deskripsi untuk produk ini.' }}
      </p>

      <div class="mt-6">
        <p id="product-qty-label" class="text-sm font-semibold text-ink-soft">
          Jumlah ({{ unitSymbol }})
        </p>

        <div class="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
          <template v-if="allowFractional">
            <div class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <input
                  id="detail-qty-fractional"
                  type="number"
                  :value="localQty"
                  min="0.001"
                  :max="maxQty"
                  step="0.25"
                  inputmode="decimal"
                  :disabled="outOfStock"
                  aria-label="Jumlah produk pecahan"
                  data-testid="detail-qty-fractional"
                  class="h-11 w-32 rounded-xl border border-line bg-white px-3 text-sm font-bold text-ink tabular-nums focus:border-brand-400"
                  @input="onFractionalInput"
                />
                <span class="text-sm font-semibold text-muted">{{ unitSymbol }}</span>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="preset in fractionalPresets"
                  :key="preset"
                  type="button"
                  :disabled="outOfStock || preset > maxQty"
                  class="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink-soft transition-colors hover:border-brand-300 hover:bg-mint-50 disabled:opacity-40"
                  @click="emit('update:qty', preset)"
                >
                  {{ formatQty(preset) }} {{ unitSymbol }}
                </button>
              </div>
            </div>
          </template>

          <QtyStepper
            v-else
            v-model="localQty"
            :min="1"
            :max="Math.max(1, Math.floor(maxQty))"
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
          Pesanan diambil langsung di toko. Ketersediaan stok dan harga akhir divalidasi kembali
          oleh server saat pesanan dikirim.
        </p>
      </div>
    </div>
  </div>
</template>
