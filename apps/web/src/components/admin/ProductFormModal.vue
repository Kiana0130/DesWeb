<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Plus, Trash2 } from '@lucide/vue'

import { catalogApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import FormField from '@/components/common/FormField.vue'
import { useToast } from '@/composables/useToast'
import { toDecimal3String } from '@/utils/decimal'
import { sanitizeSlug } from '@/utils/schemas'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  product: { type: Object, default: null },
  categories: { type: Array, default: () => [] },
})

const emit = defineEmits(['update:modelValue', 'saved'])
const toast = useToast()

const saving = ref(false)
const formError = ref('')

const isEdit = computed(() => Boolean(props.product))

const form = reactive({
  sku: '',
  name: '',
  slug: '',
  categoryId: '',
  description: '',
  stockMode: 'SHARED',
  isFeatured: false,
  isActive: true,
  stockPools: [],
  units: [],
})

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 disabled:bg-surface disabled:text-muted'

function initForm() {
  formError.value = ''
  if (props.product) {
    form.sku = props.product.sku ?? ''
    form.name = props.product.name ?? ''
    form.slug = props.product.slug ?? ''
    form.categoryId = props.product.categoryId ?? ''
    form.description = props.product.description ?? ''
    form.stockMode = props.product.stockMode ?? 'SHARED'
    form.isFeatured = Boolean(props.product.isFeatured)
    form.isActive = props.product.isActive !== false
    form.stockPools = []
    form.units = []
    return
  }

  form.sku = ''
  form.name = ''
  form.slug = ''
  form.categoryId = props.categories[0]?.id ?? ''
  form.description = ''
  form.stockMode = 'SHARED'
  form.isFeatured = false
  form.isActive = true
  form.stockPools = [
    { name: 'Stok Utama', baseUnit: 'pcs', minStockQty: '5', targetStockQty: '20' },
  ]
  form.units = [
    {
      stockPoolIndex: 0,
      name: 'Pcs',
      unitSymbol: 'pcs',
      deductionQty: '1',
      sellPrice: '',
      originalPrice: '',
      allowFractionalQty: false,
      isDefaultWebUnit: true,
      isWebVisible: true,
      barcode: '',
    },
  ]
}

watch(
  [() => props.modelValue, () => props.product],
  ([open]) => {
    if (open) initForm()
  },
  { immediate: true },
)

function onNameInput() {
  if (!isEdit.value) {
    form.slug = sanitizeSlug(form.name)
  }
}

function addPoolRow() {
  if (form.stockMode !== 'SEPARATE') return
  form.stockPools.push({
    name: `Pool ${form.stockPools.length + 1}`,
    baseUnit: 'pcs',
    minStockQty: '0',
    targetStockQty: '10',
  })
}

function removePoolRow(index) {
  if (form.stockPools.length <= 1) return
  form.stockPools.splice(index, 1)
  for (const unit of form.units) {
    if (unit.stockPoolIndex >= form.stockPools.length) {
      unit.stockPoolIndex = 0
    }
  }
}

function addUnitRow() {
  form.units.push({
    stockPoolIndex: 0,
    name: '',
    unitSymbol: '',
    deductionQty: '1',
    sellPrice: '',
    originalPrice: '',
    allowFractionalQty: false,
    isDefaultWebUnit: false,
    isWebVisible: true,
    barcode: '',
  })
}

function removeUnitRow(index) {
  if (form.units.length <= 1) return
  form.units.splice(index, 1)
  if (!form.units.some((u) => u.isDefaultWebUnit)) {
    form.units[0].isDefaultWebUnit = true
  }
}

function setDefaultUnit(index) {
  form.units.forEach((u, i) => {
    u.isDefaultWebUnit = i === index
  })
}

async function handleSubmit() {
  if (saving.value) return
  formError.value = ''

  const name = form.name.trim()
  const slug = sanitizeSlug(form.slug || name)
  if (!name) {
    formError.value = 'Nama produk wajib diisi.'
    return
  }
  if (!slug) {
    formError.value = 'Slug produk tidak valid.'
    return
  }
  if (!form.categoryId) {
    formError.value = 'Kategori produk wajib dipilih.'
    return
  }

  saving.value = true
  try {
    if (isEdit.value) {
      const res = await catalogApi.updateProduct(props.product.id, {
        sku: form.sku.trim() || null,
        name,
        slug,
        categoryId: form.categoryId,
        description: form.description.trim() || null,
        isFeatured: form.isFeatured,
        isActive: form.isActive,
      })
      toast.success('Produk diperbarui', `${name} berhasil diperbarui.`)
      emit('saved', res.data)
      emit('update:modelValue', false)
      return
    }

    // Validasi mode SHARED = tepat 1 pool
    const poolsToSend =
      form.stockMode === 'SHARED' ? form.stockPools.slice(0, 1) : form.stockPools

    const stockPools = poolsToSend.map((p) => ({
      name: p.name.trim() || 'Stok Utama',
      baseUnit: p.baseUnit.trim() || 'pcs',
      minStockQty: toDecimal3String(p.minStockQty || 0),
      targetStockQty: toDecimal3String(p.targetStockQty || 0),
    }))

    const units = []
    for (const u of form.units) {
      const sellPrice = Math.trunc(Number(u.sellPrice))
      if (!u.name.trim() || !u.unitSymbol.trim() || !Number.isInteger(sellPrice) || sellPrice <= 0) {
        formError.value = 'Setiap satuan wajib memiliki nama, simbol, dan harga jual > 0.'
        saving.value = false
        return
      }
      const origPrice =
        u.originalPrice !== '' && u.originalPrice !== null
          ? Math.trunc(Number(u.originalPrice))
          : null
      if (origPrice !== null && (!Number.isInteger(origPrice) || origPrice <= sellPrice)) {
        formError.value = 'Harga asli promo harus lebih besar dari harga jual.'
        saving.value = false
        return
      }

      const codes = u.barcode?.trim()
        ? [{ codeType: 'FACTORY_BARCODE', code: u.barcode.trim() }]
        : undefined

      units.push({
        stockPoolIndex: form.stockMode === 'SHARED' ? 0 : Math.max(0, Number(u.stockPoolIndex) || 0),
        name: u.name.trim(),
        unitSymbol: u.unitSymbol.trim(),
        deductionQty: toDecimal3String(u.deductionQty || 1),
        sellPrice,
        originalPrice: origPrice,
        allowFractionalQty: Boolean(u.allowFractionalQty),
        isDefaultWebUnit: Boolean(u.isDefaultWebUnit),
        isWebVisible: Boolean(u.isWebVisible),
        ...(codes ? { codes } : {}),
      })
    }

    const res = await catalogApi.createProduct({
      sku: form.sku.trim() || null,
      name,
      slug,
      categoryId: form.categoryId,
      description: form.description.trim() || null,
      stockMode: form.stockMode,
      isFeatured: form.isFeatured,
      isActive: form.isActive,
      stockPools,
      units,
    })

    toast.success(
      'Produk ditambahkan',
      `${name} tersimpan. Saldo stok awal diisi melalui menu Inventaris → Saldo Awal.`,
    )
    emit('saved', res.data)
    emit('update:modelValue', false)
  } catch (err) {
    formError.value = mapApiErrorMessage(err, 'Gagal menyimpan produk.')
    toast.error('Gagal menyimpan produk', formError.value)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="isEdit ? 'Edit Informasi Produk' : 'Tambah Produk Baru'"
    size="xl"
    :closable="!saving"
    :close-on-backdrop="false"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <form id="admin-product-form" class="space-y-5" novalidate @submit.prevent="handleSubmit">
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField id="pf-name" label="Nama produk" required class="sm:col-span-2">
          <input
            id="pf-name"
            v-model="form.name"
            type="text"
            :disabled="saving"
            placeholder="Contoh: Minyak Goreng Kemasan 1 Liter"
            :class="inputClass"
            @input="onNameInput"
          />
        </FormField>

        <FormField id="pf-sku" label="SKU (opsional)">
          <input
            id="pf-sku"
            v-model="form.sku"
            type="text"
            :disabled="saving"
            placeholder="MNYK-1L"
            :class="[inputClass, 'font-mono']"
          />
        </FormField>

        <FormField id="pf-slug" label="Slug URL" required>
          <input
            id="pf-slug"
            v-model="form.slug"
            type="text"
            :disabled="saving"
            placeholder="minyak-goreng-1l"
            :class="[inputClass, 'font-mono']"
          />
        </FormField>

        <FormField id="pf-category" label="Kategori" required>
          <select id="pf-category" v-model="form.categoryId" :disabled="saving" :class="inputClass">
            <option value="" disabled>Pilih kategori</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">
              {{ cat.name }} {{ cat.isActive ? '' : '(Nonaktif)' }}
            </option>
          </select>
        </FormField>

        <FormField
          id="pf-stock-mode"
          label="Mode Stok"
          :hint="
            isEdit
              ? 'Mode stok tidak dapat diubah setelah produk dibuat.'
              : 'SHARED: 1 pool bersama; SEPARATE: pool terpisah (bisa pecah kemasan).'
          "
        >
          <select
            id="pf-stock-mode"
            v-model="form.stockMode"
            :disabled="saving || isEdit"
            :class="inputClass"
          >
            <option value="SHARED">SHARED (Stok Gabungan)</option>
            <option value="SEPARATE">SEPARATE (Stok Terpisah)</option>
          </select>
        </FormField>

        <FormField id="pf-desc" label="Deskripsi" class="sm:col-span-2">
          <textarea
            id="pf-desc"
            v-model="form.description"
            rows="2"
            :disabled="saving"
            placeholder="Deskripsi produk..."
            :class="[inputClass, 'h-auto py-2.5']"
          />
        </FormField>

        <div class="flex flex-wrap gap-6 sm:col-span-2">
          <label class="flex items-center gap-2 text-sm text-ink-soft">
            <input v-model="form.isActive" type="checkbox" class="h-4 w-4 accent-brand-600" />
            Produk aktif
          </label>
          <label class="flex items-center gap-2 text-sm text-ink-soft">
            <input v-model="form.isFeatured" type="checkbox" class="h-4 w-4 accent-brand-600" />
            Tampilkan di Produk Unggulan
          </label>
        </div>
      </div>

      <!-- Konfigurasi awal Pool & Satuan (hanya saat tambah baru; saldo stok awal di menu Inventaris!) -->
      <template v-if="!isEdit">
        <div class="rounded-2xl border border-line bg-surface p-4">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-ink">Konfigurasi Stock Pool Awal</h3>
              <p class="text-xs text-muted">
                Saldo stok awal selalu dimulai dari 0. Pengisian stok dilakukan lewat Inventaris →
                Saldo Awal atau Pembelian.
              </p>
            </div>
            <BaseButton
              v-if="form.stockMode === 'SEPARATE'"
              type="button"
              variant="outline"
              size="sm"
              @click="addPoolRow"
            >
              <template #icon-left>
                <Plus class="h-3.5 w-3.5" />
              </template>
              Pool
            </BaseButton>
          </div>

          <div class="mt-3 space-y-3">
            <div
              v-for="(pool, idx) in form.stockMode === 'SHARED'
                ? form.stockPools.slice(0, 1)
                : form.stockPools"
              :key="idx"
              class="grid gap-3 rounded-xl border border-line bg-white p-3 sm:grid-cols-4"
            >
              <input
                v-model="pool.name"
                type="text"
                placeholder="Nama pool (mis. Stok Ecer)"
                :class="inputClass"
              />
              <input
                v-model="pool.baseUnit"
                type="text"
                placeholder="Satuan dasar (pcs/kg)"
                :class="inputClass"
              />
              <input
                v-model="pool.minStockQty"
                type="number"
                min="0"
                step="0.001"
                placeholder="Min stok"
                :class="inputClass"
              />
              <div class="flex gap-2">
                <input
                  v-model="pool.targetStockQty"
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder="Target stok"
                  :class="inputClass"
                />
                <button
                  v-if="form.stockMode === 'SEPARATE' && form.stockPools.length > 1"
                  type="button"
                  class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-rose-600 hover:bg-rose-50"
                  @click="removePoolRow(idx)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="rounded-2xl border border-line bg-surface p-4">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-ink">Satuan Jual Awal (Multi-Satuan)</h3>
              <p class="text-xs text-muted">
                Setiap satuan terhubung ke stock pool dan memiliki harga jual serta konversi sendiri.
              </p>
            </div>
            <BaseButton type="button" variant="outline" size="sm" @click="addUnitRow">
              <template #icon-left>
                <Plus class="h-3.5 w-3.5" />
              </template>
              Satuan
            </BaseButton>
          </div>

          <div class="mt-3 space-y-3">
            <div
              v-for="(u, idx) in form.units"
              :key="idx"
              class="space-y-3 rounded-xl border border-line bg-white p-3"
            >
              <div class="grid gap-3 sm:grid-cols-3">
                <input
                  v-model="u.name"
                  type="text"
                  placeholder="Nama satuan (mis. Botol 1L / Karton)"
                  :class="inputClass"
                />
                <input
                  v-model="u.unitSymbol"
                  type="text"
                  placeholder="Simbol (btl / krt / kg)"
                  :class="inputClass"
                />
                <input
                  v-model="u.deductionQty"
                  type="number"
                  min="0.001"
                  step="0.001"
                  placeholder="Konversi stok (mis. 1 atau 12)"
                  :class="inputClass"
                />
                <input
                  v-model="u.sellPrice"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Harga jual (Rp)"
                  :class="inputClass"
                />
                <input
                  v-model="u.originalPrice"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Harga coret / promo (opsional)"
                  :class="inputClass"
                />
                <input
                  v-model="u.barcode"
                  type="text"
                  placeholder="Barcode pabrik (opsional)"
                  :class="[inputClass, 'font-mono']"
                />
              </div>

              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-4 text-xs text-ink-soft">
                  <select
                    v-if="form.stockMode === 'SEPARATE'"
                    v-model.number="u.stockPoolIndex"
                    class="h-9 rounded-lg border border-line bg-white px-2.5 text-xs"
                  >
                    <option v-for="(p, pIdx) in form.stockPools" :key="pIdx" :value="pIdx">
                      Pool: {{ p.name || `#${pIdx + 1}` }}
                    </option>
                  </select>
                  <label class="flex items-center gap-1.5">
                    <input v-model="u.allowFractionalQty" type="checkbox" class="accent-brand-600" />
                    Boleh pecahan
                  </label>
                  <label class="flex items-center gap-1.5">
                    <input v-model="u.isWebVisible" type="checkbox" class="accent-brand-600" />
                    Tampil di Web
                  </label>
                  <label class="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="defaultWebUnit"
                      :checked="u.isDefaultWebUnit"
                      class="accent-brand-600"
                      @change="setDefaultUnit(idx)"
                    />
                    Default Web
                  </label>
                </div>

                <button
                  v-if="form.units.length > 1"
                  type="button"
                  class="text-xs font-semibold text-rose-600 hover:underline"
                  @click="removeUnitRow(idx)"
                >
                  Hapus satuan
                </button>
              </div>
            </div>
          </div>
        </div>
      </template>

      <p v-if="formError" class="rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-700" role="alert">
        {{ formError }}
      </p>
    </form>

    <template #footer>
      <BaseButton variant="outline" :disabled="saving" @click="emit('update:modelValue', false)">
        Batal
      </BaseButton>
      <BaseButton type="submit" form="admin-product-form" :loading="saving" data-testid="product-form-save">
        {{ isEdit ? 'Simpan Perubahan' : 'Simpan Produk' }}
      </BaseButton>
    </template>
  </BaseModal>
</template>
