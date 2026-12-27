<script setup>
import { computed, ref } from 'vue'
import { ClipboardList, RotateCcw, Search, X } from '@lucide/vue'

import EmptyState from '@/components/common/EmptyState.vue'
import OrderDetailModal from '@/components/admin/OrderDetailModal.vue'
import OrderTable from '@/components/admin/OrderTable.vue'
import { ORDER_STATUSES } from '@/data/orderStatus'
import { DEFAULT_STATUS_FILTER, useOrderStore } from '@/stores/orders'

const orderStore = useOrderStore()

const detailOpen = ref(false)
const selectedOrderId = ref(null)
const selectedOrder = computed(() =>
  selectedOrderId.value ? orderStore.getOrderById(selectedOrderId.value) : null,
)

const selectClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500'

const sortedOrders = computed(() =>
  [...orderStore.filteredOrders].sort((a, b) => {
    const timeA = new Date(a.createdAt).getTime()
    const timeB = new Date(b.createdAt).getTime()
    const diff = (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA)
    return diff !== 0 ? diff : String(b.id).localeCompare(String(a.id))
  }),
)

const statusSummaries = computed(() =>
  ORDER_STATUSES.map((status) => ({
    value: status.value,
    label: status.label,
    count: orderStore.orders.filter((order) => order.status === status.value).length,
  })),
)

const hasActiveFilters = computed(
  () => orderStore.searchQuery.trim() !== '' || orderStore.selectedStatus !== DEFAULT_STATUS_FILTER,
)

function onSearchInput(event) {
  orderStore.setSearchQuery(event.target.value)
}

function clearSearch() {
  orderStore.setSearchQuery('')
}

function onStatusChange(event) {
  orderStore.setStatusFilter(event.target.value)
}

function resetFilters() {
  orderStore.resetFilters()
}

function openOrder(order) {
  selectedOrderId.value = order.id
  detailOpen.value = true
}
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Kelola Pesanan</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Periksa pesanan pelanggan dan perbarui status pemrosesan.
        </p>
      </div>

      <span
        class="rounded-pill bg-mint-100 px-3 py-1.5 text-xs font-bold text-forest-700 sm:text-sm"
        data-testid="orders-total-pill"
      >
        {{ orderStore.totalOrders }} pesanan
      </span>
    </header>

    <section aria-label="Ringkasan jumlah pesanan per status">
      <ul class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted sm:text-sm">
        <li
          v-for="summary in statusSummaries"
          :key="summary.value"
          class="inline-flex items-baseline gap-1.5"
        >
          <span>{{ summary.label }}</span>
          <span class="font-extrabold text-ink tabular-nums">{{ summary.count }}</span>
        </li>
      </ul>
    </section>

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
              type="text"
              autocomplete="off"
              :value="orderStore.searchQuery"
              placeholder="Cari ID, nama, atau telepon..."
              class="h-11 w-full rounded-xl border border-line bg-white pr-12 pl-10 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              @input="onSearchInput"
            />
            <button
              v-if="orderStore.searchQuery"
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
          <div class="sm:min-w-44">
            <label for="admin-order-status" class="sr-only">Filter status pesanan</label>
            <select
              id="admin-order-status"
              :value="orderStore.selectedStatus"
              :class="selectClass"
              @change="onStatusChange"
            >
              <option value="all">Semua Status</option>
              <option v-for="status in ORDER_STATUSES" :key="status.value" :value="status.value">
                {{ status.label }}
              </option>
            </select>
          </div>

          <button
            v-if="hasActiveFilters"
            type="button"
            class="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-forest-700 transition-colors hover:bg-mint-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            data-testid="reset-order-filters"
            @click="resetFilters"
          >
            <RotateCcw class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            Reset filter
          </button>
        </div>
      </div>

      <p class="mt-3 text-xs text-muted" data-testid="order-count">
        Menampilkan {{ sortedOrders.length }} dari {{ orderStore.totalOrders }} pesanan
      </p>
    </section>

    <section aria-label="Daftar pesanan">
      <OrderTable v-if="sortedOrders.length > 0" :orders="sortedOrders" @view="openOrder" />

      <EmptyState
        v-else
        :title="hasActiveFilters ? 'Pesanan tidak ditemukan' : 'Belum ada pesanan'"
        :description="
          hasActiveFilters
            ? 'Coba kata kunci lain atau ubah filter status pesanan.'
            : 'Pesanan pelanggan yang dibuat dari halaman pemesanan akan tampil di sini.'
        "
        :icon="ClipboardList"
      >
        <template #action>
          <button
            v-if="hasActiveFilters"
            type="button"
            class="inline-flex h-11 items-center justify-center rounded-xl border border-line bg-white px-5 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:bg-mint-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            @click="resetFilters"
          >
            Reset filter
          </button>
        </template>
      </EmptyState>
    </section>

    <OrderDetailModal v-model="detailOpen" :order="selectedOrder" />
  </div>
</template>
