<script setup>
import { computed, onMounted, ref } from 'vue'
import { Plus, PackageSearch, RotateCcw, Search, X } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import ProductFormModal from '@/components/admin/ProductFormModal.vue'
import ProductTable from '@/components/admin/ProductTable.vue'
import { useToast } from '@/composables/useToast'
import { CATEGORIES, getCategoryName } from '@/data/categories'
import { DEFAULT_CATEGORY_FILTER, useProductStore } from '@/stores/products'

const ALL_STATUS = 'all'

const productStore = useProductStore()
const toast = useToast()

const statusFilter = ref(ALL_STATUS)

const formOpen = ref(false)
const editingProduct = ref(null)
const deleteOpen = ref(false)
const deleteTarget = ref(null)
const deactivateOpen = ref(false)
const deactivateTarget = ref(null)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500'

// Admin melihat seluruh produk (termasuk nonaktif); pencarian & kategori memakai state Product Store.
const filteredList = computed(() => {
  const query = productStore.searchQuery.trim().toLowerCase()
  const category = productStore.selectedCategory

  return productStore.products.filter((product) => {
    if (statusFilter.value === 'active' && !product.isActive) return false
    if (statusFilter.value === 'inactive' && product.isActive) return false
    if (category !== DEFAULT_CATEGORY_FILTER && product.categoryId !== category) return false
    if (!query) return true
    const haystack = [
      product.name,
      product.description,
      product.unit,
      product.slug,
      getCategoryName(product.categoryId),
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(query)
  })
})

const hasActiveFilters = computed(
  () =>
    productStore.searchQuery.trim() !== '' ||
    productStore.selectedCategory !== DEFAULT_CATEGORY_FILTER ||
    statusFilter.value !== ALL_STATUS,
)

onMounted(() => {
  productStore.resetFilters()
  statusFilter.value = ALL_STATUS
})

function onSearchInput(event) {
  productStore.setSearchQuery(event.target.value)
}

function clearSearch() {
  productStore.setSearchQuery('')
}

function onCategoryChange(event) {
  productStore.setCategoryFilter(event.target.value)
}

function resetAll() {
  productStore.resetFilters()
  statusFilter.value = ALL_STATUS
}

function openAdd() {
  editingProduct.value = null
  formOpen.value = true
}

function openEdit(product) {
  editingProduct.value = { ...product }
  formOpen.value = true
}

function onSaved() {
  editingProduct.value = null
}

function askDelete(product) {
  deleteTarget.value = product
  deleteOpen.value = true
}

function confirmDelete() {
  const target = deleteTarget.value
  deleteOpen.value = false
  deleteTarget.value = null
  if (!target) return

  const result = productStore.deleteProduct(target.id)
  if (result.success) {
    toast.success('Produk dihapus', `${target.name} telah dihapus dari katalog.`)
    return
  }
  toast.error(
    'Gagal menghapus produk',
    result.reason === 'PRODUCT_NOT_FOUND'
      ? 'Produk sudah tidak ada di daftar.'
      : 'Produk belum berhasil dihapus. Silakan coba lagi.',
  )
}

function cancelDelete() {
  deleteTarget.value = null
}

function applyToggle(product) {
  const result = productStore.toggleProductActive(product.id)
  if (!result.success) {
    toast.error('Gagal mengubah status produk', 'Produk mungkin sudah tidak ada di daftar.')
    return
  }
  if (result.product.isActive) {
    toast.success(
      'Produk diaktifkan',
      `${result.product.name} kembali tampil di katalog pelanggan.`,
    )
  } else {
    toast.success(
      'Produk dinonaktifkan',
      `${result.product.name} tidak lagi tampil di katalog pelanggan.`,
    )
  }
}

function handleToggleRequest(product) {
  if (product.isActive) {
    deactivateTarget.value = product
    deactivateOpen.value = true
    return
  }
  applyToggle(product)
}

function confirmDeactivate() {
  const target = deactivateTarget.value
  deactivateOpen.value = false
  deactivateTarget.value = null
  if (target) applyToggle(target)
}

function cancelDeactivate() {
  deactivateTarget.value = null
}
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Kelola Produk</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Daftar produk sembako yang tersedia di toko.
        </p>
      </div>

      <BaseButton class="self-start sm:self-auto" data-testid="add-product" @click="openAdd">
        <template #icon-left>
          <Plus class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        </template>
        Tambah Produk
      </BaseButton>
    </header>

    <section
      class="rounded-card border border-line bg-white p-4 shadow-card sm:p-5"
      aria-label="Filter produk"
    >
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div class="min-w-0 flex-1">
          <label for="admin-product-search" class="sr-only">Cari produk</label>
          <div class="relative">
            <Search
              class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted"
              :stroke-width="2"
              aria-hidden="true"
            />
            <input
              id="admin-product-search"
              type="text"
              autocomplete="off"
              :value="productStore.searchQuery"
              placeholder="Cari nama produk..."
              :class="[inputClass, 'pr-12 pl-10']"
              @input="onSearchInput"
            />
            <button
              v-if="productStore.searchQuery"
              type="button"
              class="absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              aria-label="Hapus pencarian"
              @click="clearSearch"
            >
              <X class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div>
            <label for="admin-product-category" class="sr-only">Filter kategori</label>
            <select
              id="admin-product-category"
              :value="productStore.selectedCategory"
              :class="[inputClass, 'w-full pr-8 sm:w-auto sm:min-w-36']"
              @change="onCategoryChange"
            >
              <option value="all">Semua kategori</option>
              <option v-for="category in CATEGORIES" :key="category.id" :value="category.id">
                {{ category.name }}
              </option>
            </select>
          </div>

          <div>
            <label for="admin-product-status" class="sr-only">Filter status</label>
            <select
              id="admin-product-status"
              v-model="statusFilter"
              :class="[inputClass, 'w-full pr-8 sm:w-auto sm:min-w-36']"
            >
              <option :value="ALL_STATUS">Semua status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </div>

          <button
            v-if="hasActiveFilters"
            type="button"
            class="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-forest-700 transition-colors hover:bg-mint-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            data-testid="reset-product-filters"
            @click="resetAll"
          >
            <RotateCcw class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            Reset filter
          </button>
        </div>
      </div>

      <p class="mt-3 text-xs text-muted" data-testid="product-count">
        Menampilkan {{ filteredList.length }} dari {{ productStore.products.length }} produk
      </p>
    </section>

    <section aria-label="Daftar produk">
      <ProductTable
        v-if="filteredList.length > 0"
        :products="filteredList"
        @edit="openEdit"
        @delete="askDelete"
        @toggle="handleToggleRequest"
      />

      <EmptyState
        v-else
        :title="hasActiveFilters ? 'Produk tidak ditemukan' : 'Belum ada produk'"
        :description="
          hasActiveFilters
            ? 'Coba kata kunci lain atau ubah filter kategori dan status.'
            : 'Tambahkan produk pertama untuk mulai mengisi katalog toko.'
        "
        :icon="PackageSearch"
      >
        <template #action>
          <BaseButton v-if="hasActiveFilters" variant="outline" @click="resetAll">
            Reset filter
          </BaseButton>
          <BaseButton v-else @click="openAdd">Tambah Produk</BaseButton>
        </template>
      </EmptyState>
    </section>

    <ProductFormModal v-model="formOpen" :product="editingProduct" @saved="onSaved" />

    <ConfirmDialog
      v-model="deleteOpen"
      title="Hapus produk?"
      :description="
        deleteTarget
          ? `Produk ${deleteTarget.name} akan dihapus dari katalog. Riwayat pesanan yang memuat produk ini tetap tersimpan.`
          : ''
      "
      confirm-label="Ya, hapus produk"
      cancel-label="Batal"
      variant="danger"
      @confirm="confirmDelete"
      @cancel="cancelDelete"
    />

    <ConfirmDialog
      v-model="deactivateOpen"
      title="Nonaktifkan produk?"
      :description="
        deactivateTarget
          ? `Produk ${deactivateTarget.name} tidak akan tampil di katalog pelanggan. Kamu dapat mengaktifkannya kembali kapan saja.`
          : ''
      "
      confirm-label="Ya, nonaktifkan"
      cancel-label="Batal"
      @confirm="confirmDeactivate"
      @cancel="cancelDeactivate"
    />
  </div>
</template>
