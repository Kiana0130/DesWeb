<script setup>
import { computed, onMounted, ref } from 'vue'
import { PackageSearch, Plus, RefreshCw, RotateCcw, Search, X } from '@lucide/vue'

import { catalogApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import ProductFormModal from '@/components/admin/ProductFormModal.vue'
import ProductManageModal from '@/components/admin/ProductManageModal.vue'
import ProductTable from '@/components/admin/ProductTable.vue'
import { useToast } from '@/composables/useToast'

const toast = useToast()

const categories = ref([])
const products = ref([])
const loading = ref(true)
const error = ref('')
const pagination = ref({ page: 1, limit: 20, totalItems: 0, totalPages: 0 })

const searchQuery = ref('')
const categoryFilter = ref('all')
const statusFilter = ref('all')
const sortBy = ref('newest')

const formOpen = ref(false)
const editingProduct = ref(null)
const manageOpen = ref(false)
const managingProductId = ref(null)
const deactivateOpen = ref(false)
const deactivateTarget = ref(null)
const hardDeleteOpen = ref(false)
const hardDeleteTarget = ref(null)
const deletingProduct = ref(false)

let searchTimer = null

const managingProduct = computed(
  () => products.value.find((p) => p.id === managingProductId.value) ?? null,
)

const hasActiveFilters = computed(
  () =>
    searchQuery.value.trim() !== '' ||
    categoryFilter.value !== 'all' ||
    statusFilter.value !== 'all',
)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400'

async function loadCategories() {
  try {
    const res = await catalogApi.listCategories()
    categories.value = Array.isArray(res.data) ? res.data : []
  } catch {
    // Tetap biarkan produk termuat
  }
}

async function loadProducts(page = 1) {
  loading.value = true
  error.value = ''
  try {
    const isActive =
      statusFilter.value === 'active'
        ? true
        : statusFilter.value === 'inactive'
          ? false
          : undefined

    const res = await catalogApi.listProducts({
      q: searchQuery.value.trim() || undefined,
      category: categoryFilter.value !== 'all' ? categoryFilter.value : undefined,
      isActive,
      sort: sortBy.value,
      page,
      limit: 20,
    })

    products.value = Array.isArray(res.data) ? res.data : []
    pagination.value = res.pagination ?? {
      page,
      limit: 20,
      totalItems: products.value.length,
      totalPages: 1,
    }
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat daftar produk.')
  } finally {
    loading.value = false
  }
}

function onSearchInput() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    loadProducts(1)
  }, 250)
}

function clearSearch() {
  searchQuery.value = ''
  loadProducts(1)
}

function resetAll() {
  searchQuery.value = ''
  categoryFilter.value = 'all'
  statusFilter.value = 'all'
  sortBy.value = 'newest'
  loadProducts(1)
}

function openAdd() {
  editingProduct.value = null
  formOpen.value = true
}

function openEdit(product) {
  editingProduct.value = product
  formOpen.value = true
}

function openManage(product) {
  managingProductId.value = product.id
  manageOpen.value = true
}

function handleToggleRequest(product) {
  if (product.isActive) {
    deactivateTarget.value = product
    deactivateOpen.value = true
    return
  }
  applyToggle(product)
}

async function applyToggle(product) {
  try {
    await catalogApi.updateProduct(product.id, { isActive: !product.isActive })
    toast.success(
      product.isActive ? 'Produk dinonaktifkan' : 'Produk diaktifkan',
      `${product.name} berhasil diperbarui.`,
    )
    await loadProducts(pagination.value.page)
  } catch (err) {
    toast.error('Gagal mengubah status produk', mapApiErrorMessage(err))
  }
}

async function confirmDeactivate() {
  const target = deactivateTarget.value
  deactivateOpen.value = false
  deactivateTarget.value = null
  if (target) await applyToggle(target)
}

async function handleToggleWebVisibility(product) {
  const currentlyVisible = (product.units ?? []).some((u) => u.isActive !== false && u.isWebVisible)
  const nextVisible = !currentlyVisible
  try {
    for (const u of product.units ?? []) {
      if (u.isActive === false) continue
      await catalogApi.updateProductUnit(u.id, { isWebVisible: nextVisible })
    }
    toast.success(
      nextVisible ? 'Tampil di Website Pelanggan' : 'Disembunyikan dari Website',
      nextVisible
        ? `${product.name} kini muncul di halaman katalog pelanggan.`
        : `${product.name} kini hanya tampil di Cek Harga & Kasir internal.`,
    )
    await loadProducts(pagination.value.page)
  } catch (err) {
    toast.error('Gagal mengubah status tampil website', mapApiErrorMessage(err))
  }
}

function handleHardDeleteRequest(product) {
  hardDeleteTarget.value = product
  hardDeleteOpen.value = true
}

async function confirmHardDelete() {
  const target = hardDeleteTarget.value
  hardDeleteOpen.value = false
  hardDeleteTarget.value = null
  if (!target || deletingProduct.value) return
  deletingProduct.value = true
  try {
    await catalogApi.deleteProduct(target.id)
    toast.success(
      'Barang dihapus permanen',
      `${target.name} beserta stok & satuannya berhasil dihapus permanen dari database.`,
    )
    await loadProducts(pagination.value.page)
  } catch (err) {
    toast.error('Tidak dapat menghapus permanen', mapApiErrorMessage(err))
  } finally {
    deletingProduct.value = false
  }
}

onMounted(async () => {
  await loadCategories()
  await loadProducts(1)
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Kelola Produk</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Kelola master produk, foto, multi-satuan, riwayat harga, dan barcode/QR internal.
        </p>
      </div>

      <div class="flex items-center gap-2 self-start sm:self-auto">
        <BaseButton
          variant="outline"
          size="sm"
          :loading="loading"
          @click="loadProducts(pagination.page)"
        >
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Muat Ulang
        </BaseButton>
        <BaseButton data-testid="add-product" @click="openAdd">
          <template #icon-left>
            <Plus class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </template>
          Tambah Produk
        </BaseButton>
      </div>
    </header>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat produk" :description="error" />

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
              v-model="searchQuery"
              type="text"
              autocomplete="off"
              placeholder="Cari nama atau SKU produk..."
              :class="[inputClass, 'pr-12 pl-10']"
              @input="onSearchInput"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-mint-50 hover:text-forest-700"
              aria-label="Hapus pencarian"
              @click="clearSearch"
            >
              <X class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <select
            v-model="categoryFilter"
            :class="[inputClass, 'w-full sm:w-auto sm:min-w-40']"
            @change="loadProducts(1)"
          >
            <option value="all">Semua kategori</option>
            <option v-for="category in categories" :key="category.id" :value="category.slug">
              {{ category.name }}
            </option>
          </select>

          <select
            v-model="statusFilter"
            :class="[inputClass, 'w-full sm:w-auto sm:min-w-36']"
            @change="loadProducts(1)"
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>

          <button
            v-if="hasActiveFilters"
            type="button"
            class="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-forest-700 hover:bg-mint-100"
            @click="resetAll"
          >
            <RotateCcw class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      <p class="mt-3 text-xs text-muted" data-testid="product-count">
        Total {{ pagination.totalItems }} produk
      </p>
    </section>

    <section aria-label="Daftar produk">
      <div v-if="loading && products.length === 0" class="space-y-3">
        <div
          v-for="n in 4"
          :key="n"
          class="h-20 animate-pulse rounded-card border border-line bg-white"
        />
      </div>

      <ProductTable
        v-else-if="products.length > 0"
        :products="products"
        @edit="openEdit"
        @manage="openManage"
        @toggle="handleToggleRequest"
        @toggle-web="handleToggleWebVisibility"
        @hard-delete="handleHardDeleteRequest"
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

    <PaginationBar
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      :total-items="pagination.totalItems"
      :loading="loading"
      @change="loadProducts"
    />

    <ProductFormModal
      v-model="formOpen"
      :product="editingProduct"
      :categories="categories"
      @saved="loadProducts(pagination.page)"
      @categories-updated="loadCategories"
    />

    <ProductManageModal
      v-model="manageOpen"
      :product="managingProduct"
      @changed="loadProducts(pagination.page)"
    />

    <ConfirmDialog
      v-model="deactivateOpen"
      title="Nonaktifkan produk?"
      :description="
        deactivateTarget
          ? `Produk ${deactivateTarget.name} tidak akan tampil di katalog pelanggan. Riwayat transaksi & stok tetap tersimpan.`
          : ''
      "
      confirm-label="Ya, nonaktifkan"
      variant="danger"
      @confirm="confirmDeactivate"
    />

    <ConfirmDialog
      v-model="hardDeleteOpen"
      title="Hapus permanen barang ini?"
      :description="
        hardDeleteTarget
          ? `${hardDeleteTarget.name} beserta seluruh satuan, stok, barcode, dan fotonya akan DIHAPUS PERMANEN dari database dan tidak dapat dikembalikan. (Jika sudah pernah terjual/dipesan, sistem akan otomatis menolak demi menjaga laporan keuangan.)`
          : ''
      "
      confirm-label="Ya, Hapus Permanen"
      variant="danger"
      @confirm="confirmHardDelete"
    />
  </div>
</template>
