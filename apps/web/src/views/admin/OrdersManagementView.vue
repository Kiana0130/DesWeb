<script setup>
import { computed, onMounted, ref } from 'vue'
import { ClipboardList, RefreshCw, RotateCcw, Search, X } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import OrderDetailModal from '@/components/admin/OrderDetailModal.vue'
import OrderTable from '@/components/admin/OrderTable.vue'
import { ORDER_STATUSES, PAYMENT_STATUSES } from '@/data/orderStatus'
import { DEFAULT_STATUS_FILTER, useOrderStore } from '@/stores/orders'

const orderStore = useOrderStore()

const detailOpen = ref(false)
const selectedOrderId = ref(null)
let searchTimer = null

const selectClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors focus:border-brand-400'

const hasActiveFilters = computed(
  () =>
    orderStore.searchQuery.trim() !== '' ||
    orderStore.selectedStatus !== DEFAULT_STATUS_FILTER ||
    orderStore.selectedPaymentStatus !== DEFAULT_STATUS_FILTER,
)

function loadOrders(page = 1) {
  orderStore.fetchOrders({ page, limit: 20 })
}

function onSearchInput() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    loadOrders(1)
  }, 250)
}

function clearSearch() {
  orderStore.searchQuery = ''
  loadOrders(1)
}

function resetFilters() {
  orderStore.resetFilters()
  loadOrders(1)
}

function openOrder(order) {
  selectedOrderId.value = order.id
  detailOpen.value = true
}

onMounted(() => {
  loadOrders(1)
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Pesanan Website</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Kelola status pesanan, reservasi stok, pembayaran bertahap, konfirmasi, dan refund.
        </p>
      </div>

      <div class="flex items-center gap-2">
        <span
          class="rounded-pill bg-mint-100 px-3 py-1.5 text-xs font-bold text-forest-700 sm:text-sm"
          data-testid="orders-total-pill"
        >
          {{ orderStore.pagination.totalItems }} pesanan
        </span>
        <BaseButton
          variant="outline"
          size="sm"
          :loading="orderStore.loading"
          @click="loadOrders(orderStore.pagination.page)"
        >
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" />
          </template>
          Muat Ulang
        </BaseButton>
      </div>
    </header>

    <InfoBanner
      v-if="orderStore.error"
      variant="error"
      title="Gagal memuat pesanan"
      :description="orderStore.error"
    />

    <section
      class="rounded-card border border-line bg-white p-4 shadow-card sm:p-5"
      aria-label="Filter pesanan"
    >
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div class="min-w-0 flex-1">
          <label for="admin-order-search" class="sr-only">Cari pesanan</label>
          <div class="relative">
            <Search
              class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted"
              :stroke-width="2"
              aria-hidden="true"
            />
            <input
              id="admin-order-search"
              v-model="orderStore.searchQuery"
              type="text"
              autocomplete="off"
              placeholder="Cari nomor pesanan, nama, atau telepon..."
              class="h-11 w-full rounded-xl border border-line bg-white pr-12 pl-10 text-sm text-ink placeholder:text-muted/80 focus:border-brand-400"
              @input="onSearchInput"
            />
            <button
              v-if="orderStore.searchQuery"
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
            v-model="orderStore.selectedStatus"
            :class="[selectClass, 'sm:w-auto sm:min-w-52']"
            @change="loadOrders(1)"
          >
            <option value="all">Semua Status Pesanan</option>
            <option v-for="status in ORDER_STATUSES" :key="status.value" :value="status.value">
              {{ status.label }}
            </option>
          </select>

          <select
            v-model="orderStore.selectedPaymentStatus"
            :class="[selectClass, 'sm:w-auto sm:min-w-48']"
            @change="loadOrders(1)"
          >
            <option value="all">Semua Status Bayar</option>
            <option v-for="ps in PAYMENT_STATUSES" :key="ps.value" :value="ps.value">
              {{ ps.label }}
            </option>
          </select>

          <button
            v-if="hasActiveFilters"
            type="button"
            class="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-forest-700 hover:bg-mint-100"
            @click="resetFilters"
          >
            <RotateCcw class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>
    </section>

    <section aria-label="Daftar pesanan">
      <div v-if="orderStore.loading && orderStore.orders.length === 0" class="space-y-3">
        <div
          v-for="n in 4"
          :key="n"
          class="h-20 animate-pulse rounded-card border border-line bg-white"
        />
      </div>

      <OrderTable
        v-else-if="orderStore.orders.length > 0"
        :orders="orderStore.orders"
        @view="openOrder"
      />

      <EmptyState
        v-else
        :title="hasActiveFilters ? 'Pesanan tidak ditemukan' : 'Belum ada pesanan website'"
        :description="
          hasActiveFilters
            ? 'Coba kata kunci lain atau ubah filter status pesanan dan pembayaran.'
            : 'Pesanan pelanggan dari website akan tampil di sini.'
        "
        :icon="ClipboardList"
      >
        <template v-if="hasActiveFilters" #action>
          <BaseButton variant="outline" @click="resetFilters">Reset filter</BaseButton>
        </template>
      </EmptyState>
    </section>

    <PaginationBar
      :page="orderStore.pagination.page"
      :total-pages="orderStore.pagination.totalPages"
      :total-items="orderStore.pagination.totalItems"
      :loading="orderStore.loading"
      @change="loadOrders"
    />

    <OrderDetailModal
      v-model="detailOpen"
      :order-id="selectedOrderId"
      @updated="loadOrders(orderStore.pagination.page)"
    />
  </div>
</template>
