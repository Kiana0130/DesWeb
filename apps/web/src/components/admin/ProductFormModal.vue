<script setup>
import { computed, reactive, ref, watch } from 'vue'

import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import FormField from '@/components/common/FormField.vue'
import { useToast } from '@/composables/useToast'
import { CATEGORIES, CATEGORY_IDS } from '@/data/categories'
import { useProductStore } from '@/stores/products'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** Produk yang diedit; `null` berarti mode tambah. */
  product: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'saved'])

const productStore = useProductStore()
const toast = useToast()

const saving = ref(false)

const form = reactive({
  name: '',
  categoryId: '',
  description: '',
  price: '',
  originalPrice: '',
  stock: '',
  unit: '',
  isActive: true,
})

const errors = reactive({
  name: '',
  categoryId: '',
  description: '',
  price: '',
  originalPrice: '',
  stock: '',
  unit: '',
  general: '',
})

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:bg-surface disabled:text-muted'

const isEdit = computed(() => Boolean(props.product))

const STORE_ERROR_MESSAGES = {
  INVALID_NAME: 'Nama produk wajib diisi.',
  INVALID_CATEGORY: 'Kategori tidak terdaftar.',
  INVALID_PRICE: 'Harga jual harus bilangan bulat lebih dari 0.',
  INVALID_STOCK: 'Stok harus bilangan bulat 0 atau lebih.',
  INVALID_ORIGINAL_PRICE: 'Harga asli harus lebih tinggi dari harga jual.',
  INVALID_UNIT: 'Satuan wajib diisi.',
  INVALID_DESCRIPTION: 'Deskripsi tidak valid.',
  INVALID_IMAGE: 'Gambar produk tidak valid.',
  INVALID_SLUG: 'Slug produk tidak valid.',
  INVALID_FLAG: 'Nilai status produk tidak valid.',
  DUPLICATE_SLUG: 'Slug produk sudah dipakai produk lain.',
  DUPLICATE_ID: 'ID produk sudah dipakai.',
  ID_CHANGE_NOT_ALLOWED: 'ID produk tidak dapat diubah.',
  PRODUCT_NOT_FOUND: 'Produk tidak ditemukan.',
}

function resetErrors() {
  errors.name = ''
  errors.categoryId = ''
  errors.description = ''
  errors.price = ''
  errors.originalPrice = ''
  errors.stock = ''
  errors.unit = ''
  errors.general = ''
}

function initializeForm() {
  resetErrors()
  const product = props.product
  if (product) {
    form.name = product.name ?? ''
    form.categoryId = product.categoryId ?? ''
    form.description = product.description ?? ''
    form.price = String(product.price ?? '')
    form.originalPrice =
      product.originalPrice === null || product.originalPrice === undefined
        ? ''
        : String(product.originalPrice)
    form.stock = String(product.stock ?? '')
    form.unit = product.unit ?? ''
    form.isActive = product.isActive !== false
    return
  }
  form.name = ''
  form.categoryId = ''
  form.description = ''
  form.price = ''
  form.originalPrice = ''
  form.stock = ''
  form.unit = ''
  form.isActive = true
}

watch([() => props.modelValue, () => props.product], ([open]) => {
  if (open) initializeForm()
})

function parseInteger(value) {
  const text = String(value ?? '').trim()
  if (text === '') return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

function validate() {
  resetErrors()
  let valid = true

  const name = form.name.trim()
  if (!name) {
    errors.name = 'Nama produk wajib diisi.'
    valid = false
  } else if (name.length > 100) {
    errors.name = 'Nama produk maksimal 100 karakter.'
    valid = false
  }

  if (!CATEGORY_IDS.includes(form.categoryId)) {
    errors.categoryId = 'Kategori wajib dipilih dari daftar resmi.'
    valid = false
  }

  const description = form.description.trim()
  if (!description) {
    errors.description = 'Deskripsi wajib diisi.'
    valid = false
  }

  const price = parseInteger(form.price)
  if (form.price === '' || price === null) {
    errors.price = 'Harga jual wajib diisi.'
    valid = false
  } else if (!Number.isInteger(price) || price <= 0) {
    errors.price = 'Harga jual harus bilangan bulat lebih dari 0.'
    valid = false
  }

  if (form.originalPrice !== '') {
    const originalPrice = parseInteger(form.originalPrice)
    if (originalPrice === null || !Number.isInteger(originalPrice) || originalPrice <= 0) {
      errors.originalPrice = 'Harga asli harus bilangan bulat lebih dari 0.'
      valid = false
    } else if (price !== null && Number.isInteger(price) && originalPrice <= price) {
      errors.originalPrice = 'Harga asli harus lebih tinggi dari harga jual.'
      valid = false
    }
  }

  const stock = parseInteger(form.stock)
  if (form.stock === '' || stock === null) {
    errors.stock = 'Stok wajib diisi.'
    valid = false
  } else if (!Number.isInteger(stock) || stock < 0) {
    errors.stock = 'Stok harus bilangan bulat 0 atau lebih.'
    valid = false
  }

  if (!form.unit.trim()) {
    errors.unit = 'Satuan wajib diisi.'
    valid = false
  }

  return valid
}

function handleSubmit() {
  if (saving.value) return

  // Modal ditutup lewat tombol Batal/form; jangan submit saat sudah tertutup.
  if (!props.modelValue) return

  if (!validate()) return

  const payload = {
    name: form.name.trim(),
    categoryId: form.categoryId,
    description: form.description.trim(),
    price: parseInteger(form.price),
    originalPrice: form.originalPrice === '' ? null : parseInteger(form.originalPrice),
    stock: parseInteger(form.stock),
    unit: form.unit.trim(),
    isActive: form.isActive,
  }

  saving.value = true
  const result = isEdit.value
    ? productStore.updateProduct(props.product.id, payload)
    : productStore.addProduct(payload)
  saving.value = false

  if (!result.success) {
    const message =
      STORE_ERROR_MESSAGES[result.reason] ||
      'Produk belum berhasil disimpan. Silakan periksa kembali data.'
    // Arahkan pesan ke field terkait bila memungkinkan.
    if (result.reason === 'INVALID_NAME') errors.name = message
    else if (result.reason === 'INVALID_CATEGORY') errors.categoryId = message
    else if (result.reason === 'INVALID_PRICE') errors.price = message
    else if (result.reason === 'INVALID_STOCK') errors.stock = message
    else if (result.reason === 'INVALID_ORIGINAL_PRICE') errors.originalPrice = message
    else if (result.reason === 'INVALID_UNIT') errors.unit = message
    else if (result.reason === 'INVALID_DESCRIPTION') errors.description = message
    else errors.general = message

    toast.error('Gagal menyimpan produk', message)
    return
  }

  toast.success(
    isEdit.value ? 'Produk diperbarui' : 'Produk ditambahkan',
    isEdit.value
      ? `${result.product.name} berhasil diperbarui.`
      : `${result.product.name} tersimpan di katalog dengan ID ${result.product.id}.`,
  )
  emit('saved', result.product)
  emit('update:modelValue', false)
}

function close() {
  if (saving.value) return
  emit('update:modelValue', false)
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="isEdit ? 'Edit Produk' : 'Tambah Produk'"
    size="lg"
    :closable="!saving"
    :close-on-backdrop="false"
    :close-on-escape="!saving"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <form
      id="product-form"
      class="grid gap-4 sm:grid-cols-2"
      novalidate
      @submit.prevent="handleSubmit"
    >
      <p v-if="isEdit" class="rounded-xl bg-surface px-3 py-2 text-xs text-muted sm:col-span-2">
        ID produk <span class="font-mono font-semibold text-ink-soft">{{ product.id }}</span> tidak
        dapat diubah. Slug dan gambar produk yang sudah ada tetap dipertahankan.
      </p>

      <FormField
        id="product-name"
        label="Nama produk"
        :error="errors.name"
        required
        class="sm:col-span-2"
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="product-name"
            v-model="form.name"
            type="text"
            name="name"
            autocomplete="off"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="Contoh: Beras Premium 5 kg"
            :class="inputClass"
          />
        </template>
      </FormField>

      <FormField id="product-category" label="Kategori" :error="errors.categoryId" required>
        <template #default="{ describedBy, invalid }">
          <select
            id="product-category"
            v-model="form.categoryId"
            name="categoryId"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            :class="[inputClass, form.categoryId === '' ? 'text-muted' : '']"
          >
            <option value="" disabled>Pilih kategori</option>
            <option v-for="category in CATEGORIES" :key="category.id" :value="category.id">
              {{ category.name }}
            </option>
          </select>
        </template>
      </FormField>

      <FormField
        id="product-unit"
        label="Satuan"
        :error="errors.unit"
        hint="Contoh: Kemasan 5 kg, Botol 600 ml"
        required
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="product-unit"
            v-model="form.unit"
            type="text"
            name="unit"
            autocomplete="off"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="Contoh: Kemasan 5 kg"
            :class="inputClass"
          />
        </template>
      </FormField>

      <FormField
        id="product-price"
        label="Harga jual (Rp)"
        :error="errors.price"
        hint="Angka bulat tanpa titik, mis. 70000"
        required
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="product-price"
            v-model="form.price"
            type="number"
            name="price"
            min="1"
            step="1"
            inputmode="numeric"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="70000"
            :class="inputClass"
          />
        </template>
      </FormField>

      <FormField
        id="product-original-price"
        label="Harga asli / promo (opsional)"
        :error="errors.originalPrice"
        hint="Kosongkan bila tidak promo. Harus lebih tinggi dari harga jual."
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="product-original-price"
            v-model="form.originalPrice"
            type="number"
            name="originalPrice"
            min="1"
            step="1"
            inputmode="numeric"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="80000"
            :class="inputClass"
          />
        </template>
      </FormField>

      <FormField
        id="product-stock"
        label="Stok"
        :error="errors.stock"
        hint="Bilangan bulat, 0 atau lebih."
        required
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="product-stock"
            v-model="form.stock"
            type="number"
            name="stock"
            min="0"
            step="1"
            inputmode="numeric"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="20"
            :class="inputClass"
          />
        </template>
      </FormField>

      <div class="flex flex-col gap-1.5 sm:justify-end">
        <span class="text-sm font-semibold text-ink-soft">Status produk</span>
        <label
          for="product-active"
          class="flex h-11 items-center gap-2.5 rounded-xl border border-line bg-white px-3.5 text-sm text-ink-soft"
        >
          <input
            id="product-active"
            v-model="form.isActive"
            type="checkbox"
            name="isActive"
            :disabled="saving"
            class="h-4 w-4 shrink-0 rounded border-line accent-brand-600"
          />
          Aktif — tampil di katalog pelanggan
        </label>
      </div>

      <FormField
        id="product-description"
        label="Deskripsi"
        :error="errors.description"
        required
        class="sm:col-span-2"
      >
        <template #default="{ describedBy, invalid }">
          <textarea
            id="product-description"
            v-model="form.description"
            name="description"
            rows="3"
            :disabled="saving"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="Jelaskan keunggulan dan kegunaan produk."
            :class="[inputClass, 'h-auto resize-y py-2.5 leading-relaxed']"
          />
        </template>
      </FormField>

      <p
        v-if="errors.general"
        class="rounded-xl bg-rose-50 px-3 py-2.5 text-xs leading-relaxed text-rose-700 sm:col-span-2"
        role="alert"
        data-testid="product-form-general-error"
      >
        {{ errors.general }}
      </p>
    </form>

    <template #footer>
      <BaseButton variant="outline" :disabled="saving" @click="close">Batal</BaseButton>
      <BaseButton
        type="submit"
        form="product-form"
        :loading="saving"
        data-testid="product-form-save"
      >
        {{ isEdit ? 'Simpan Perubahan' : 'Simpan Produk' }}
      </BaseButton>
    </template>
  </BaseModal>
</template>
