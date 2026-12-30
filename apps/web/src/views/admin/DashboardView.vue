<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Clock,
  Hourglass,
  Package,
  PackageCheck,
  Receipt,
  RefreshCw,
  Smartphone,
} from '@lucide/vue'

import { adminApi, catalogApi, inventoryApi, mapApiErrorMessage, ordersApi, posApi } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import OrderDetailModal from '@/components/admin/OrderDetailModal.vue'
import OrderTable from '@/components/admin/OrderTable.vue'
import QuickActions from '@/components/admin/QuickActions.vue'
import StatCard from '@/components/admin/StatCard.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { formatDateTimeWita } from '@/utils/date'
import { formatQty } from '@/utils/decimal'

const loading = ref(true)
const error = ref('')
const stale = ref(false)
const lastLoadedAt = ref(null)

const stats = ref({
  totalProducts: 0,
  activeProducts: 0,
  lowStockCount: 0,
  totalWebOrders: 0,
  newOrdersCount: 0,
  processingOrdersCount: 0,
  readyOrdersCount: 0,
  activeDevicesCount: 0,
  maxDevices: 5,
  pendingDevicesCount: 0,
  totalPosSales: 0,
})

const recentOrders = ref([])
const recentPosSales = ref([])
const lowStockPools = ref([])

const detailOpen = ref(false)
const selectedOrderId = ref(null)

const primaryStats = computed(() => [
  {
    title: 'Total Produk',
    value: stats.value.totalProducts,
    description: `${stats.value.activeProducts} produk aktif di katalog.`,
    icon: Package,
    variant: 'brand',
  },
  {
    title: 'Stok Menipis / Habis',
    value: stats.value.lowStockCount,
    description: 'Barang pada/di bawah batas minimum.',
    icon: AlertTriangle,
    variant: stats.value.lowStockCount > 0 ? 'rose' : 'mint',
  },
  {
    title: 'Pesanan Web Baru',
    value: stats.value.newOrdersCount,
    description: `${stats.value.processingOrdersCount} diproses · ${stats.value.readyOrdersCount} siap diambil.`,
    icon: Clock,
    variant: 'cream',
  },
  {
    title: 'Perangkat POS Aktif',
    value: `${stats.value.activeDevicesCount}/${stats.value.maxDevices}`,
    description:
      stats.value.pendingDevicesCount > 0
        ? `${stats.value.pendingDevicesCount} menunggu persetujuan Owner.`
        : 'Seluruh perangkat terpantau.',
    icon: Smartphone,
    variant: 'sky',
  },
])

const secondaryStats = computed(() => [
  {
    title: 'Total Pesanan Website',
    value: stats.value.totalWebOrders,
    description: 'Seluruh pesanan pelanggan di database.',
    icon: ClipboardList,
    variant: 'brand',
  },
  {
    title: 'Sedang Diproses',
    value: stats.value.processingOrdersCount,
    description: 'Stok ditahan untuk pesanan ini.',
    icon: Hourglass,
    variant: 'sky',
  },
  {
    title: 'Siap Diambil',
    value: stats.value.readyOrdersCount,
    description: 'Menunggu pengambilan di toko.',
    icon: PackageCheck,
    variant: 'mint',
  },
  {
    title: 'Transaksi POS Tercatat',
    value: stats.value.totalPosSales,
    description: 'Riwayat transaksi kasir POS.',
    icon: Receipt,
    variant: 'brand',
  },
])

async function loadDashboard() {
  loading.value = true
  error.value = ''

  try {
    const [
      allProductsRes,
      activeProductsRes,
      lowStockRes,
      recentOrdersRes,
      newOrdersRes,
      procOrdersRes,
      readyOrdersRes,
      devicesRes,
      posSalesRes,
    ] = await Promise.all([
      catalogApi.listProducts({ page: 1, limit: 1 }),
      catalogApi.listProducts({ isActive: true, page: 1, limit: 1 }),
      inventoryApi.listLowStock(),
      ordersApi.listWebOrders({ page: 1, limit: 5 }),
      ordersApi.listWebOrders({ orderStatus: 'baru', page: 1, limit: 1 }),
      ordersApi.listWebOrders({ orderStatus: 'diproses', page: 1, limit: 1 }),
      ordersApi.listWebOrders({ orderStatus: 'siap_diambil', page: 1, limit: 1 }),
      adminApi.listDevices(),
      posApi.listPosSales({ page: 1, limit: 5 }),
    ])

    const devicesList = devicesRes.data?.devices ?? []
    const lowList = Array.isArray(lowStockRes.data) ? lowStockRes.data : []

    stats.value = {
      totalProducts: allProductsRes.pagination?.totalItems ?? 0,
      activeProducts: activeProductsRes.pagination?.totalItems ?? 0,
      lowStockCount: lowList.length,
      totalWebOrders: recentOrdersRes.pagination?.totalItems ?? 0,
      newOrdersCount: newOrdersRes.pagination?.totalItems ?? 0,
      processingOrdersCount: procOrdersRes.pagination?.totalItems ?? 0,
      readyOrdersCount: readyOrdersRes.pagination?.totalItems ?? 0,
      activeDevicesCount: devicesRes.data?.quota?.activeCount ?? 0,
      maxDevices: devicesRes.data?.quota?.maxActivePosDevices ?? 5,
      pendingDevicesCount: devicesList.filter((d) => d.status === 'PENDING').length,
      totalPosSales: posSalesRes.pagination?.totalItems ?? 0,
    }

    recentOrders.value = Array.isArray(recentOrdersRes.data) ? recentOrdersRes.data : []
    recentPosSales.value = Array.isArray(posSalesRes.data) ? posSalesRes.data : []
    lowStockPools.value = lowList.slice(0, 5)
    lastLoadedAt.value = new Date().toISOString()
    stale.value = false
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat ringkasan operasional dari server.')
    if (lastLoadedAt.value) stale.value = true
  } finally {
    loading.value = false
  }
}

function openOrder(order) {
  selectedOrderId.value = order.id
  detailOpen.value = true
}

onMounted(() => {
  loadDashboard()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Dashboard</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Ringkasan operasional langsung dari database server Cahaya Maspul.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <span
          v-if="lastLoadedAt"
          class="hidden rounded-pill bg-mint-100 px-3 py-1.5 text-xs font-semibold text-forest-700 sm:inline-flex"
        >
          Diperbarui {{ formatDateTimeWita(lastLoadedAt) }}
        </span>
        <BaseButton variant="outline" size="sm" :loading="loading" @click="loadDashboard">
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Muat Ulang
        </BaseButton>
      </div>
    </header>

    <InfoBanner
      v-if="error"
      variant="error"
      :title="stale ? 'Data dashboard gagal diperbarui' : 'Gagal memuat dashboard'"
      :description="error"
    >
      <BaseButton class="mt-2" variant="outline" size="sm" @click="loadDashboard">
        Coba lagi
      </BaseButton>
    </InfoBanner>

    <section aria-label="Ringkasan operasional utama">
      <div
        v-if="loading && !lastLoadedAt"
        class="grid grid-cols-2 gap-3 lg:grid-cols-4"
        aria-label="Memuat statistik"
      >
        <div
          v-for="n in 4"
          :key="n"
          class="h-28 animate-pulse rounded-card border border-line bg-white p-4"
        />
      </div>

      <div v-else class="grid grid-cols-2 gap-3 lg:grid-cols-4">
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

    <section aria-label="Ringkasan pesanan dan transaksi">
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          v-for="card in secondaryStats"
          :key="card.title"
          :title="card.title"
          :value="card.value"
          :description="card.description"
          :icon="card.icon"
          :variant="card.variant"
        />
      </div>
    </section>

    <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-mint-50 px-5 py-4">
      <div class="min-w-0">
        <p class="text-sm font-extrabold text-forest-900">
          Baru mulai pakai aplikasi? Atau mau cek harga cepat di meja kasir?
        </p>
        <p class="mt-0.5 text-xs text-forest-700">
          Buka Cek Harga Cepat untuk ketik nama barang &amp; ubah harga 1 klik, atau lihat Laporan
          Omzet &amp; Laba Kotor harian.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <RouterLink
          to="/admin/cek-harga"
          class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-forest-700 px-3.5 text-xs font-bold text-white hover:bg-forest-600"
        >
          Cek Harga &amp; Kulakan
        </RouterLink>
        <RouterLink
          to="/admin/laporan"
          class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-forest-300 bg-white px-3.5 text-xs font-bold text-forest-800 hover:bg-mint-100"
        >
          Buka Laporan Laba
        </RouterLink>
        <RouterLink
          to="/admin/panduan"
          class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 text-xs font-semibold text-ink-soft hover:bg-surface"
        >
          Panduan Pemakaian
        </RouterLink>
      </div>
    </div>

    <div class="grid items-start gap-5 lg:grid-cols-3">
      <div class="min-w-0 space-y-6 lg:col-span-2">
        <!-- Pesanan website terbaru -->
        <section aria-labelledby="recent-orders-heading">
          <div class="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2
                id="recent-orders-heading"
                class="text-lg font-extrabold tracking-tight text-ink sm:text-xl"
              >
                Pesanan Website Terbaru
              </h2>
              <p class="mt-0.5 text-sm text-muted">
                Lima pesanan terbaru yang masuk dari website pelanggan.
              </p>
            </div>
            <RouterLink
              to="/admin/pesanan"
              class="inline-flex min-h-10 items-center gap-1.5 rounded-lg py-2 text-sm font-bold text-forest-700 hover:text-brand-600"
            >
              Lihat semua
              <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </RouterLink>
          </div>

          <OrderTable
            v-if="recentOrders.length > 0"
            :orders="recentOrders"
            compact
            @view="openOrder"
          />
          <EmptyState
            v-else
            title="Belum ada pesanan website"
            description="Pesanan pelanggan yang dikirim dari katalog website akan tampil di sini."
            :icon="ClipboardList"
            compact
          />
        </section>

        <!-- Stok menipis -->
        <section aria-labelledby="low-stock-heading">
          <div class="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2
                id="low-stock-heading"
                class="text-lg font-extrabold tracking-tight text-ink sm:text-xl"
              >
                Peringatan Stok Menipis
              </h2>
              <p class="mt-0.5 text-sm text-muted">
                Barang dengan sisa stok pada atau di bawah batas minimum.
              </p>
            </div>
            <RouterLink
              to="/admin/inventaris"
              class="inline-flex min-h-10 items-center gap-1.5 rounded-lg py-2 text-sm font-bold text-forest-700 hover:text-brand-600"
            >
              Buka Inventaris
              <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </RouterLink>
          </div>

          <div
            v-if="lowStockPools.length > 0"
            class="overflow-hidden rounded-card border border-line bg-white shadow-card"
          >
            <ul class="divide-y divide-line">
              <li
                v-for="pool in lowStockPools"
                :key="pool.id"
                class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div class="min-w-0">
                  <p class="truncate font-bold text-ink">
                    {{ pool.productName }} — {{ pool.name }}
                  </p>
                  <p class="text-xs text-muted">
                    Tersedia {{ formatQty(pool.availableQty) }} {{ pool.baseUnit }} · Min
                    {{ formatQty(pool.minStockQty) }} · Target {{ formatQty(pool.targetStockQty) }}
                  </p>
                </div>
                <StatusBadge
                  kind="generic"
                  :label="pool.stockHealth === 'OUT_OF_STOCK' ? 'Stok Habis' : 'Menipis'"
                  :tone="pool.stockHealth === 'OUT_OF_STOCK' ? 'danger' : 'warning'"
                />
              </li>
            </ul>
          </div>
          <EmptyState
            v-else
            title="Stok aman"
            description="Semua stok barang aktif masih di atas batas minimum."
            :icon="PackageCheck"
            compact
          />
        </section>

        <!-- Transaksi POS terbaru -->
        <section aria-labelledby="recent-pos-heading">
          <div class="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2
                id="recent-pos-heading"
                class="text-lg font-extrabold tracking-tight text-ink sm:text-xl"
              >
                Transaksi POS Terbaru
              </h2>
            </div>
            <RouterLink
              to="/admin/transaksi-pos"
              class="inline-flex min-h-10 items-center gap-1.5 rounded-lg py-2 text-sm font-bold text-forest-700 hover:text-brand-600"
            >
              Lihat semua
              <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </RouterLink>
          </div>

          <div
            v-if="recentPosSales.length > 0"
            class="overflow-hidden rounded-card border border-line bg-white shadow-card"
          >
            <ul class="divide-y divide-line">
              <li
                v-for="sale in recentPosSales"
                :key="sale.id"
                class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div class="min-w-0">
                  <p class="font-mono font-bold text-ink">{{ sale.receiptNumber }}</p>
                  <p class="text-xs text-muted">{{ formatDateTimeWita(sale.completedAt || sale.createdAt) }}</p>
                </div>
                <div class="flex items-center gap-2">
                  <span class="font-extrabold text-ink tabular-nums">
                    {{ formatRupiah(sale.totalAmount) }}
                  </span>
                  <StatusBadge :status="sale.paymentStatus" kind="payment" />
                </div>
              </li>
            </ul>
          </div>
          <EmptyState
            v-else
            title="Belum ada transaksi POS"
            description="Transaksi yang dibuat dari perangkat kasir POS akan muncul di sini."
            :icon="Receipt"
            compact
          />
        </section>
      </div>

      <QuickActions />
    </div>

    <OrderDetailModal
      v-model="detailOpen"
      :order-id="selectedOrderId"
      @updated="loadDashboard"
    />
  </div>
</template>
