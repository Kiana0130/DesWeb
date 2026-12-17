<script setup>
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  ArrowRight,
  CircleCheck,
  ClipboardList,
  Clock,
  Hourglass,
  Package,
  PackageCheck,
  PackageX,
  XCircle,
} from '@lucide/vue'

import EmptyState from '@/components/common/EmptyState.vue'
import OrderDetailModal from '@/components/admin/OrderDetailModal.vue'
import OrderTable from '@/components/admin/OrderTable.vue'
import QuickActions from '@/components/admin/QuickActions.vue'
import StatCard from '@/components/admin/StatCard.vue'
import { useOrderStore } from '@/stores/orders'
import { useProductStore } from '@/stores/products'

const productStore = useProductStore()
const orderStore = useOrderStore()

const detailOpen = ref(false)
const selectedOrderId = ref(null)
const selectedOrder = computed(() =>
  selectedOrderId.value ? orderStore.getOrderById(selectedOrderId.value) : null,
)

const activeOutOfStock = computed(
  () => productStore.activeProducts.filter((product) => product.stock === 0).length,
)
const readyOrders = computed(
  () => orderStore.orders.filter((order) => order.status === 'siap_diambil').length,
)
const cancelledOrders = computed(
  () => orderStore.orders.filter((order) => order.status === 'dibatalkan').length,
)

const primaryStats = computed(() => [
  {
    title: 'Total Produk',
    value: productStore.products.length,
    description: 'Semua produk yang tersimpan di katalog.',
    icon: Package,
    variant: 'brand',
  },
  {
    title: 'Produk Aktif',
    value: productStore.activeProducts.length,
    description: 'Tampil di katalog pelanggan.',
    icon: PackageCheck,
    variant: 'mint',
  },
  {
    title: 'Produk Stok Habis',
    value: activeOutOfStock.value,
    description: 'Produk aktif dengan stok 0.',
    icon: PackageX,
    variant: 'rose',
  },
  {
    title: 'Total Pesanan',
    value: orderStore.totalOrders,
    description: 'Seluruh pesanan tersimpan di perangkat ini.',
    icon: ClipboardList,
    variant: 'brand',
  },
])

const statusStats = computed(() => [
  {
    title: 'Pesanan Baru',
    value: orderStore.newOrders.length,
    description: 'Menunggu diproses.',
    icon: Clock,
    variant: 'cream',
  },
  {
    title: 'Diproses',
    value: orderStore.processingOrders.length,
    description: 'Sedang ditangani.',
    icon: Hourglass,
    variant: 'sky',
  },
  {
    title: 'Siap Diambil',
    value: readyOrders.value,
    description: 'Siap diambil pelanggan.',
    icon: PackageCheck,
    variant: 'mint',
  },
  {
    title: 'Selesai',
    value: orderStore.completedOrders.length,
    description: 'Pesanan selesai.',
    icon: CircleCheck,
    variant: 'brand',
  },
  {
    title: 'Dibatalkan',
    value: cancelledOrders.value,
    description: 'Pesanan dibatalkan.',
    icon: XCircle,
    variant: 'rose',
  },
])

const recentOrders = computed(() =>
  [...orderStore.orders]
    .sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime()
      const timeB = new Date(b.createdAt).getTime()
      const diff = (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA)
      return diff !== 0 ? diff : String(b.id).localeCompare(String(a.id))
    })
    .slice(0, 5),
)

function openOrder(order) {
  selectedOrderId.value = order.id
  detailOpen.value = true
}
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Dashboard</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Kelola aktivitas toko dengan mudah dan teratur.
        </p>
      </div>
      <span class="rounded-pill bg-mint-100 px-3 py-1.5 text-xs font-bold text-forest-700">
        Data simulasi
      </span>
    </header>

    <section aria-label="Statistik produk">
      <h2 class="sr-only">Statistik produk</h2>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          v-for="card in primaryStats"
          :key="card.title"
          :title="card.title"
          :value="card.value"
          :description="card.description"
          :icon="card.icon"
          :variant="card.variant"
        />
      </div>
    </section>

    <section aria-label="Statistik pesanan">
      <h2 class="sr-only">Statistik pesanan</h2>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard
          v-for="card in statusStats"
          :key="card.title"
          :title="card.title"
          :value="card.value"
          :description="card.description"
          :icon="card.icon"
          :variant="card.variant"
        />
      </div>
    </section>

    <section aria-labelledby="recent-orders-heading">
      <div class="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2
            id="recent-orders-heading"
            class="text-lg font-extrabold tracking-tight text-ink sm:text-xl"
          >
            Pesanan Terbaru
          </h2>
          <p class="mt-0.5 text-sm text-muted">
            Maksimal lima pesanan terbaru berdasarkan waktu dibuat.
          </p>
        </div>
        <RouterLink
          to="/admin/pesanan"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-lg py-2 text-sm font-bold text-forest-700 transition-colors hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          Lihat semua
          <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        </RouterLink>
      </div>

      <div class="grid items-start gap-5 lg:grid-cols-3">
        <div class="min-w-0 lg:col-span-2">
          <OrderTable
            v-if="recentOrders.length > 0"
            :orders="recentOrders"
            compact
            @view="openOrder"
          />

          <EmptyState
            v-else
            title="Belum ada pesanan"
            description="Pesanan pelanggan yang dibuat dari halaman pemesanan akan tampil di sini."
            :icon="ClipboardList"
            compact
          />
        </div>

        <QuickActions />
      </div>
    </section>

    <OrderDetailModal v-model="detailOpen" :order="selectedOrder" />
  </div>
</template>
