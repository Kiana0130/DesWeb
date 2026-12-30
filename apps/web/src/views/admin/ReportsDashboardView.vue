<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Boxes,
  CheckCircle2,
  CreditCard,
  Package,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
} from '@lucide/vue'

import { mapApiErrorMessage, reportsApi } from '@/api'
import PaginationBar from '@/components/common/PaginationBar.vue'
import { useFormatRupiah } from '@/composables/useFormatRupiah'
import { formatDateTimeWita, todayWitaDateInput } from '@/utils/date'
import { formatQty } from '@/utils/decimal'

const { formatRupiah } = useFormatRupiah()

const tabs = [
  { id: 'overview', label: 'Ringkasan Penjualan', icon: BarChart3 },
  { id: 'products', label: 'Per Produk & Satuan', icon: Package },
  { id: 'cashiers', label: 'Per Kasir', icon: Users },
  { id: 'payments', label: 'Arus Kas & Pembayaran', icon: CreditCard },
  { id: 'hpp', label: 'HPP & Laba Kotor', icon: TrendingUp },
  { id: 'valuation', label: 'Valuasi Stok', icon: Boxes },
  { id: 'reconciliation', label: 'Rekonsiliasi & Kesehatan', icon: ShieldCheck },
]

const activeTab = ref('overview')

const dateFilter = reactive({
  period: 'daily',
  from: todayWitaDateInput(),
  to: todayWitaDateInput(),
})

const productFilter = reactive({
  channel: 'ALL',
  search: '',
  page: 1,
  limit: 20,
})

const cashierFilter = reactive({
  page: 1,
  limit: 20,
})

const valuationFilter = reactive({
  stockMode: '',
  search: '',
  lowStockOnly: false,
  page: 1,
  limit: 20,
})

const loading = ref(false)
const errorMessage = ref('')

const salesSummary = ref(null)
const productReport = ref(null)
const productPagination = ref({ page: 1, limit: 20, totalItems: 0, totalPages: 1 })
const cashierReport = ref(null)
const cashierPagination = ref({ page: 1, limit: 20, totalItems: 0, totalPages: 1 })
const cashFlowReport = ref(null)
const hppReport = ref(null)
const valuationReport = ref(null)
const valuationPagination = ref({ page: 1, limit: 20, totalItems: 0, totalPages: 1 })
const reconciliationReport = ref(null)
const monitoringReport = ref(null)

const rangeQueryParams = computed(() => {
  if (dateFilter.period === 'range') {
    return {
      period: 'range',
      from: dateFilter.from || undefined,
      to: dateFilter.to || undefined,
    }
  }
  return { period: dateFilter.period }
})

const chartMaxValue = computed(() => {
  const series = salesSummary.value?.series || []
  const maxVal = series.reduce((m, row) => Math.max(m, Math.abs(row.netSalesAfterCorrections || 0)), 0)
  return maxVal > 0 ? maxVal : 1
})

function paymentMethodLabel(method) {
  if (method === 'CASH') return 'Tunai'
  if (method === 'BANK_TRANSFER') return 'Transfer Bank'
  if (method === 'QRIS_MANUAL') return 'QRIS Manual'
  return method
}

async function loadActiveTab() {
  loading.value = true
  errorMessage.value = ''

  try {
    if (activeTab.value === 'overview') {
      const res = await reportsApi.getSalesSummary(rangeQueryParams.value)
      salesSummary.value = res.data
    } else if (activeTab.value === 'products') {
      const res = await reportsApi.getSalesByProduct({
        ...rangeQueryParams.value,
        channel: productFilter.channel,
        search: productFilter.search.trim() || undefined,
        page: productFilter.page,
        limit: productFilter.limit,
      })
      productReport.value = res.data
      productPagination.value = res.pagination ?? res.meta?.pagination ?? { page: 1, limit: 20, totalItems: 0, totalPages: 1 }
    } else if (activeTab.value === 'cashiers') {
      const res = await reportsApi.getSalesByCashier({
        ...rangeQueryParams.value,
        page: cashierFilter.page,
        limit: cashierFilter.limit,
      })
      cashierReport.value = res.data
      cashierPagination.value = res.pagination ?? res.meta?.pagination ?? { page: 1, limit: 20, totalItems: 0, totalPages: 1 }
    } else if (activeTab.value === 'payments') {
      const res = await reportsApi.getPaymentsCashFlow(rangeQueryParams.value)
      cashFlowReport.value = res.data
    } else if (activeTab.value === 'hpp') {
      const res = await reportsApi.getHppGrossProfit(rangeQueryParams.value)
      hppReport.value = res.data
    } else if (activeTab.value === 'valuation') {
      const res = await reportsApi.getInventoryValuation({
        stockMode: valuationFilter.stockMode || undefined,
        search: valuationFilter.search.trim() || undefined,
        lowStockOnly: valuationFilter.lowStockOnly,
        page: valuationFilter.page,
        limit: valuationFilter.limit,
      })
      valuationReport.value = res.data
      valuationPagination.value = res.pagination ?? res.meta?.pagination ?? { page: 1, limit: 20, totalItems: 0, totalPages: 1 }
    } else if (activeTab.value === 'reconciliation') {
      const [recRes, monRes] = await Promise.all([
        reportsApi.getReconciliationStatus({ runNow: true }),
        reportsApi.getSystemMonitoring(),
      ])
      reconciliationReport.value = recRes.data
      monitoringReport.value = monRes.data
    }
  } catch (err) {
    errorMessage.value = mapApiErrorMessage(err, 'Gagal memuat laporan dari server.')
  } finally {
    loading.value = false
  }
}

function applyDateFilter() {
  productFilter.page = 1
  cashierFilter.page = 1
  loadActiveTab()
}

function selectPeriod(period) {
  dateFilter.period = period
  if (period !== 'range') {
    applyDateFilter()
  }
}

watch(activeTab, () => {
  loadActiveTab()
})

onMounted(() => {
  loadActiveTab()
})
</script>

<template>
  <section class="flex flex-col gap-6">
    <!-- Header -->
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-xs font-bold tracking-[0.16em] text-brand-700 uppercase">
          Laporan Operasional Owner · WITA (Asia/Makassar)
        </p>
        <h1 class="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
          Laporan Penjualan, HPP, Arus Kas &amp; Stok
        </h1>
        <p class="mt-1 text-sm text-slate-600">
          Seluruh angka dihitung langsung dari PostgreSQL (transaksi POS, pesanan web selesai, ledger pembayaran, dan snapshot modal MWA).
        </p>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          data-testid="refresh-report-btn"
          class="inline-flex min-h-10 items-center gap-2 rounded-xl bg-forest-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-forest-600 disabled:opacity-60"
          :disabled="loading"
          @click="loadActiveTab"
        >
          <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
          <span>Muat Ulang</span>
        </button>
      </div>
    </div>

    <!-- Period & Date Filter Bar (for time-bounded tabs) -->
    <div
      v-if="activeTab !== 'valuation' && activeTab !== 'reconciliation'"
      class="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Pilih periode laporan">
        <button
          v-for="opt in [
            { id: 'daily', label: 'Hari Ini' },
            { id: 'weekly', label: '7 Hari' },
            { id: 'monthly', label: 'Bulan Ini' },
            { id: 'range', label: 'Rentang Tanggal' },
          ]"
          :key="opt.id"
          type="button"
          :data-testid="`period-${opt.id}`"
          class="rounded-xl px-3.5 py-2 text-xs font-bold transition-colors"
          :class="
            dateFilter.period === opt.id
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          "
          @click="selectPeriod(opt.id)"
        >
          {{ opt.label }}
        </button>
      </div>

      <template v-if="dateFilter.period === 'range'">
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          <span>Dari (WITA)</span>
          <input
            v-model="dateFilter.from"
            data-testid="filter-from-date"
            type="date"
            class="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </label>
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          <span>Sampai (WITA)</span>
          <input
            v-model="dateFilter.to"
            data-testid="filter-to-date"
            type="date"
            class="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </label>
        <button
          type="button"
          data-testid="apply-range-btn"
          class="rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
          @click="applyDateFilter"
        >
          Terapkan
        </button>
      </template>
    </div>

    <!-- Tabs -->
    <div class="flex flex-wrap gap-2 border-b border-slate-200 pb-2" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        :data-testid="`report-tab-${tab.id}`"
        :aria-selected="activeTab === tab.id"
        class="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors"
        :class="
          activeTab === tab.id
            ? 'bg-forest-700 text-white shadow-xs'
            : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
        "
        @click="activeTab = tab.id"
      >
        <component :is="tab.icon" class="h-4 w-4" />
        <span>{{ tab.label }}</span>
      </button>
    </div>

    <!-- Error State (NEVER hide error as Rp0!) -->
    <div
      v-if="errorMessage"
      data-testid="report-error-banner"
      role="alert"
      class="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
    >
      <AlertTriangle class="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
      <div class="flex-1">
        <p class="font-bold">Gagal memuat data laporan</p>
        <p class="mt-0.5 text-xs">{{ errorMessage }}</p>
      </div>
      <button
        type="button"
        class="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
        @click="loadActiveTab"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Loading State -->
    <div
      v-else-if="loading"
      data-testid="report-loading"
      class="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500"
    >
      Memuat laporan dari server...
    </div>

    <!-- TAB 1: SALES OVERVIEW -->
    <div v-else-if="activeTab === 'overview' && salesSummary" class="flex flex-col gap-5">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p class="text-xs font-semibold text-slate-500">Penjualan Bersih (Setelah Koreksi)</p>
          <p data-testid="kpi-net-sales" class="mt-1 text-2xl font-extrabold text-forest-700">
            {{ formatRupiah(salesSummary.summary.netSalesAfterCorrections) }}
          </p>
          <p class="mt-1 text-xs text-slate-500">
            Periode {{ salesSummary.range.from }} s/d {{ salesSummary.range.to }} WITA
          </p>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p class="text-xs font-semibold text-slate-500">Total Transaksi Terealisasi</p>
          <p class="mt-1 text-2xl font-extrabold text-slate-900">
            {{ salesSummary.summary.transactionCount }}
          </p>
          <p class="mt-1 text-xs text-slate-500">
            POS: {{ salesSummary.summary.posTransactionCount }} · Web Selesai: {{ salesSummary.summary.webCompletedOrderCount }}
          </p>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p class="text-xs font-semibold text-slate-500">Penjualan Kotor &amp; Diskon</p>
          <p class="mt-1 text-xl font-extrabold text-slate-900">
            {{ formatRupiah(salesSummary.summary.grossSales) }}
          </p>
          <p class="mt-1 text-xs text-amber-700">
            Diskon Override: -{{ formatRupiah(salesSummary.summary.discountTotal) }}
          </p>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p class="text-xs font-semibold text-slate-500">Retur / Reversal &amp; Refund</p>
          <p class="mt-1 text-xl font-extrabold text-red-700">
            -{{ formatRupiah(salesSummary.summary.returnAmount) }}
          </p>
          <p class="mt-1 text-xs text-slate-500">
            Retur: {{ salesSummary.summary.returnCount }} (Reversal: {{ salesSummary.summary.reversalCount }}) · Refund Keluar: {{ formatRupiah(salesSummary.summary.refundCompletedAmount) }}
          </p>
        </div>
      </div>

      <!-- Real Data Chart -->
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 class="text-base font-bold text-slate-900">Grafik Penjualan Bersih (Data Aktual API)</h2>
        <p v-if="!salesSummary.series.length" class="mt-4 text-sm text-slate-500">
          Belum ada transaksi pada periode ini.
        </p>
        <div v-else class="mt-4 flex flex-col gap-2">
          <div
            v-for="point in salesSummary.series"
            :key="point.date"
            class="grid grid-cols-[96px_1fr_130px] items-center gap-3 text-xs"
          >
            <span class="font-mono font-semibold text-slate-600">{{ point.date }}</span>
            <div class="h-5 overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-brand-600 transition-all"
                :style="{ width: `${Math.max(2, Math.round((Math.max(0, point.netSalesAfterCorrections) / chartMaxValue) * 100))}%` }"
              />
            </div>
            <span class="text-right font-bold text-slate-900">
              {{ formatRupiah(point.netSalesAfterCorrections) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- TAB 2: SALES BY PRODUCT -->
    <div v-else-if="activeTab === 'products' && productReport" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <select
          v-model="productFilter.channel"
          class="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          @change="productFilter.page = 1; loadActiveTab()"
        >
          <option value="ALL">Semua Kanal (POS + Web Selesai)</option>
          <option value="POS">Khusus POS</option>
          <option value="WEB">Khusus Website Selesai</option>
        </select>
        <input
          v-model="productFilter.search"
          type="search"
          placeholder="Cari nama produk, SKU, atau satuan..."
          class="min-w-60 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          @keyup.enter="productFilter.page = 1; loadActiveTab()"
        />
        <button
          type="button"
          class="rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white"
          @click="productFilter.page = 1; loadActiveTab()"
        >
          Cari
        </button>
      </div>

      <div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <p v-if="!productReport.items.length" data-testid="report-empty" class="p-8 text-center text-sm text-slate-500">
          Tidak ada penjualan produk pada periode/filter ini.
        </p>
        <table v-else class="w-full text-left text-sm">
          <thead class="bg-slate-50 text-xs font-bold text-slate-600 uppercase">
            <tr>
              <th class="px-4 py-3">Produk / SKU</th>
              <th class="px-4 py-3">Satuan</th>
              <th class="px-4 py-3 text-right">Qty Kotor</th>
              <th class="px-4 py-3 text-right">Retur</th>
              <th class="px-4 py-3 text-right">Qty Bersih</th>
              <th class="px-4 py-3 text-right">Diskon</th>
              <th class="px-4 py-3 text-right">Pendapatan Bersih</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in productReport.items" :key="row.productUnitId">
              <td class="px-4 py-3">
                <p class="font-bold text-slate-900">{{ row.productName }}</p>
                <p class="font-mono text-xs text-slate-500">{{ row.productSku || 'Tanpa SKU' }}</p>
              </td>
              <td class="px-4 py-3">{{ row.unitName }} ({{ row.unitSymbol }})</td>
              <td class="px-4 py-3 text-right font-mono">{{ formatQty(row.grossQty) }}</td>
              <td class="px-4 py-3 text-right font-mono text-red-700">{{ formatQty(row.returnedQty) }}</td>
              <td class="px-4 py-3 text-right font-mono font-bold">{{ formatQty(row.netQty) }}</td>
              <td class="px-4 py-3 text-right text-amber-700">{{ formatRupiah(row.discountAmount) }}</td>
              <td class="px-4 py-3 text-right font-bold text-forest-700">{{ formatRupiah(row.netRevenue) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationBar
        v-if="productPagination.totalPages > 1"
        :page="productPagination.page"
        :total-pages="productPagination.totalPages"
        :total-items="productPagination.totalItems"
        :loading="loading"
        @change="(p) => { productFilter.page = p; loadActiveTab() }"
      />
    </div>

    <!-- TAB 3: SALES BY CASHIER -->
    <div v-else-if="activeTab === 'cashiers' && cashierReport" class="flex flex-col gap-4">
      <div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <p v-if="!cashierReport.items.length" class="p-8 text-center text-sm text-slate-500">
          Belum ada transaksi kasir pada periode ini.
        </p>
        <table v-else class="w-full text-left text-sm">
          <thead class="bg-slate-50 text-xs font-bold text-slate-600 uppercase">
            <tr>
              <th class="px-4 py-3">Kasir</th>
              <th class="px-4 py-3 text-right">Transaksi</th>
              <th class="px-4 py-3 text-right">Total Penjualan</th>
              <th class="px-4 py-3 text-right">Diskon</th>
              <th class="px-4 py-3 text-right">Retur</th>
              <th class="px-4 py-3 text-right">Refund Keluar</th>
              <th class="px-4 py-3 text-right">Penjualan Bersih</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in cashierReport.items" :key="row.cashierId">
              <td class="px-4 py-3">
                <p class="font-bold text-slate-900">{{ row.fullName }}</p>
                <p class="text-xs text-slate-500">@{{ row.username }} · {{ row.role }}</p>
              </td>
              <td class="px-4 py-3 text-right font-bold">{{ row.transactionCount }}</td>
              <td class="px-4 py-3 text-right">{{ formatRupiah(row.totalSales) }}</td>
              <td class="px-4 py-3 text-right text-amber-700">{{ formatRupiah(row.discountTotal) }}</td>
              <td class="px-4 py-3 text-right text-red-700">{{ formatRupiah(row.returnAmount) }}</td>
              <td class="px-4 py-3 text-right text-red-700">{{ formatRupiah(row.refundCompletedAmount) }}</td>
              <td class="px-4 py-3 text-right font-bold text-forest-700">{{ formatRupiah(row.netSales) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationBar
        v-if="cashierPagination.totalPages > 1"
        :page="cashierPagination.page"
        :total-pages="cashierPagination.totalPages"
        :total-items="cashierPagination.totalItems"
        :loading="loading"
        @change="(p) => { cashierFilter.page = p; loadActiveTab() }"
      />
    </div>

    <!-- TAB 4: PAYMENTS & CASH FLOW -->
    <div v-else-if="activeTab === 'payments' && cashFlowReport" class="flex flex-col gap-5">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Uang Masuk (COMPLETED)</p>
          <p class="mt-1 text-2xl font-extrabold text-brand-700">
            {{ formatRupiah(cashFlowReport.summary.totalInCompleted) }}
          </p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Refund Keluar (COMPLETED)</p>
          <p class="mt-1 text-2xl font-extrabold text-red-700">
            -{{ formatRupiah(cashFlowReport.summary.totalOutCompleted) }}
          </p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Arus Kas Bersih</p>
          <p class="mt-1 text-2xl font-extrabold text-forest-700">
            {{ formatRupiah(cashFlowReport.summary.netCashFlow) }}
          </p>
        </div>
        <div class="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p class="text-xs font-semibold text-amber-800">Pembayaran PENDING (Belum Diterima)</p>
          <p class="mt-1 text-xl font-extrabold text-amber-900">
            {{ formatRupiah(cashFlowReport.summary.totalInPending) }}
          </p>
          <p class="mt-0.5 text-[11px] text-amber-800">Tidak dihitung ke kas diterima.</p>
        </div>
      </div>

      <div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 text-xs font-bold text-slate-600 uppercase">
            <tr>
              <th class="px-4 py-3">Metode</th>
              <th class="px-4 py-3 text-right">Masuk (Completed)</th>
              <th class="px-4 py-3 text-right">Keluar / Refund</th>
              <th class="px-4 py-3 text-right">Bersih</th>
              <th class="px-4 py-3 text-right">Pending Masuk</th>
              <th class="px-4 py-3 text-right">Dibatalkan</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in cashFlowReport.byMethod" :key="row.method">
              <td class="px-4 py-3 font-bold text-slate-900">{{ paymentMethodLabel(row.method) }}</td>
              <td class="px-4 py-3 text-right text-brand-700">
                {{ formatRupiah(row.inCompletedAmount) }} ({{ row.inCompletedCount }})
              </td>
              <td class="px-4 py-3 text-right text-red-700">
                {{ formatRupiah(row.outCompletedAmount) }} ({{ row.outCompletedCount }})
              </td>
              <td class="px-4 py-3 text-right font-bold text-forest-700">
                {{ formatRupiah(row.netCompletedAmount) }}
              </td>
              <td class="px-4 py-3 text-right text-amber-700">
                {{ formatRupiah(row.inPendingAmount) }} ({{ row.inPendingCount }})
              </td>
              <td class="px-4 py-3 text-right text-slate-500">
                {{ formatRupiah(row.cancelledAmount) }} ({{ row.cancelledCount }})
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB 5: HPP & GROSS PROFIT -->
    <div v-else-if="activeTab === 'hpp' && hppReport" class="flex flex-col gap-5">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Pendapatan Bersih Terealisasi</p>
          <p class="mt-1 text-2xl font-extrabold text-slate-900">{{ formatRupiah(hppReport.summary.netRevenue) }}</p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Total HPP (Snapshot MWA)</p>
          <p class="mt-1 text-2xl font-extrabold text-amber-800">{{ formatRupiah(hppReport.summary.totalHpp) }}</p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Estimasi Laba Kotor</p>
          <p data-testid="kpi-gross-profit" class="mt-1 text-2xl font-extrabold text-forest-700">
            {{ formatRupiah(hppReport.summary.grossProfit) }}
          </p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Margin Kotor</p>
          <p class="mt-1 text-2xl font-extrabold text-brand-700">{{ hppReport.summary.grossMarginPct }}%</p>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div class="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 class="text-sm font-bold text-slate-900">Kanal POS</h3>
          <dl class="mt-3 space-y-2 text-sm">
            <div class="flex justify-between"><dt class="text-slate-600">Pendapatan Bersih POS</dt><dd class="font-bold">{{ formatRupiah(hppReport.breakdown.pos.netRevenue) }}</dd></div>
            <div class="flex justify-between"><dt class="text-slate-600">HPP Sebelum Retur</dt><dd>{{ formatRupiah(hppReport.breakdown.pos.historicalCostBeforeReturns) }}</dd></div>
            <div class="flex justify-between"><dt class="text-slate-600">Pembalikan HPP (GOOD_RESTOCK)</dt><dd class="text-brand-700">-{{ formatRupiah(hppReport.breakdown.pos.goodRestockCostCredit) }}</dd></div>
            <div class="flex justify-between"><dt class="text-slate-600">Biaya Barang Rusak (DAMAGED_NO_RESTOCK)</dt><dd class="text-red-700">{{ formatRupiah(hppReport.breakdown.pos.damagedNoRestockCostRetained) }}</dd></div>
            <div class="flex justify-between border-t pt-2"><dt class="font-bold">Laba Kotor POS</dt><dd class="font-extrabold text-forest-700">{{ formatRupiah(hppReport.breakdown.pos.grossProfit) }}</dd></div>
          </dl>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 class="text-sm font-bold text-slate-900">Kanal Website (Khusus Status Selesai)</h3>
          <dl class="mt-3 space-y-2 text-sm">
            <div class="flex justify-between"><dt class="text-slate-600">Pendapatan Web Selesai</dt><dd class="font-bold">{{ formatRupiah(hppReport.breakdown.web.fulfilledRevenue) }}</dd></div>
            <div class="flex justify-between"><dt class="text-slate-600">Refund Web</dt><dd class="text-red-700">-{{ formatRupiah(hppReport.breakdown.web.refundAdjustment) }}</dd></div>
            <div class="flex justify-between"><dt class="text-slate-600">HPP Snapshot Fulfillment</dt><dd>{{ formatRupiah(hppReport.breakdown.web.historicalHpp) }}</dd></div>
            <div class="flex justify-between border-t pt-2"><dt class="font-bold">Laba Kotor Website</dt><dd class="font-extrabold text-forest-700">{{ formatRupiah(hppReport.breakdown.web.grossProfit) }}</dd></div>
          </dl>
        </div>
      </div>

      <div class="rounded-2xl border border-mint-200 bg-mint-50 p-4 text-xs text-forest-800">
        <p class="font-bold">Formula MWA Historis:</p>
        <p class="mt-1">{{ hppReport.formulaNotes.posRule }}</p>
        <p class="mt-1">{{ hppReport.formulaNotes.webRule }}</p>
      </div>
    </div>

    <!-- TAB 6: INVENTORY VALUATION -->
    <div v-else-if="activeTab === 'valuation' && valuationReport" class="flex flex-col gap-4">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Total Valuasi Stok (On-Hand)</p>
          <p class="mt-1 text-2xl font-extrabold text-forest-700">
            {{ formatRupiah(valuationReport.totals.totalEstimatedValue) }}
          </p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Nilai Stok Direservasi Web</p>
          <p class="mt-1 text-2xl font-extrabold text-amber-700">
            {{ formatRupiah(valuationReport.totals.totalReservedValue) }}
          </p>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <p class="text-xs font-semibold text-slate-500">Pool Stok Menipis</p>
          <p class="mt-1 text-2xl font-extrabold text-red-700">
            {{ valuationReport.totals.lowStockPoolsCount }} / {{ valuationReport.totals.totalPools }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <select
          v-model="valuationFilter.stockMode"
          class="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          @change="valuationFilter.page = 1; loadActiveTab()"
        >
          <option value="">Semua Mode Stok</option>
          <option value="SHARED">SHARED (Gabungan)</option>
          <option value="SEPARATE">SEPARATE (Terpisah)</option>
        </select>
        <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
          <input
            v-model="valuationFilter.lowStockOnly"
            type="checkbox"
            @change="valuationFilter.page = 1; loadActiveTab()"
          />
          <span>Hanya stok menipis</span>
        </label>
        <input
          v-model="valuationFilter.search"
          type="search"
          placeholder="Cari produk/pool..."
          class="min-w-52 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          @keyup.enter="valuationFilter.page = 1; loadActiveTab()"
        />
        <button
          type="button"
          class="rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white"
          @click="valuationFilter.page = 1; loadActiveTab()"
        >
          Filter
        </button>
      </div>

      <div class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 text-xs font-bold text-slate-600 uppercase">
            <tr>
              <th class="px-4 py-3">Produk &amp; Stock Pool</th>
              <th class="px-4 py-3">Mode</th>
              <th class="px-4 py-3 text-right">On-Hand</th>
              <th class="px-4 py-3 text-right">Reserved</th>
              <th class="px-4 py-3 text-right">Available</th>
              <th class="px-4 py-3 text-right">Avg Cost (MWA)</th>
              <th class="px-4 py-3 text-right">Estimasi Nilai</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in valuationReport.items" :key="row.stockPoolId">
              <td class="px-4 py-3">
                <p class="font-bold text-slate-900">{{ row.productName }}</p>
                <p class="text-xs text-slate-500">{{ row.poolName }} ({{ row.baseUnit }})</p>
              </td>
              <td class="px-4 py-3 text-xs font-bold">{{ row.stockMode }}</td>
              <td class="px-4 py-3 text-right font-mono">{{ formatQty(row.onHandQty) }}</td>
              <td class="px-4 py-3 text-right font-mono text-amber-700">{{ formatQty(row.reservedQty) }}</td>
              <td class="px-4 py-3 text-right font-mono font-bold">{{ formatQty(row.availableQty) }}</td>
              <td class="px-4 py-3 text-right font-mono">{{ formatRupiah(Math.round(Number(row.avgUnitCost))) }}</td>
              <td class="px-4 py-3 text-right font-bold text-forest-700">
                {{ formatRupiah(row.estimatedInventoryValue) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationBar
        v-if="valuationPagination.totalPages > 1"
        :page="valuationPagination.page"
        :total-pages="valuationPagination.totalPages"
        :total-items="valuationPagination.totalItems"
        :loading="loading"
        @change="(p) => { valuationFilter.page = p; loadActiveTab() }"
      />
    </div>

    <!-- TAB 7: RECONCILIATION & SYSTEM MONITORING -->
    <div v-else-if="activeTab === 'reconciliation' && reconciliationReport" class="flex flex-col gap-5">
      <div
        v-if="reconciliationReport.latestCheck"
        class="rounded-2xl border p-5"
        :class="
          reconciliationReport.latestCheck.overallStatus === 'PASSED'
            ? 'border-emerald-200 bg-emerald-50'
            : 'border-red-200 bg-red-50'
        "
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <CheckCircle2
              v-if="reconciliationReport.latestCheck.overallStatus === 'PASSED'"
              class="h-7 w-7 text-emerald-700"
            />
            <AlertTriangle v-else class="h-7 w-7 text-red-700" />
            <div>
              <h2 class="text-base font-extrabold text-slate-900">
                Rekonsiliasi Ledger Stok: {{ reconciliationReport.latestCheck.overallStatus }}
              </h2>
              <p class="text-xs text-slate-600">
                Diperiksa {{ formatDateTimeWita(reconciliationReport.latestCheck.checkedAt) }} ·
                {{ reconciliationReport.latestCheck.totalPoolsChecked }} pool diperiksa ·
                {{ reconciliationReport.latestCheck.anomalousPools }} anomali
              </p>
            </div>
          </div>
        </div>

        <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div class="rounded-xl bg-white/80 p-3">
            <p class="text-slate-500">Sequence Gaps</p>
            <p class="mt-1 text-lg font-extrabold">{{ reconciliationReport.latestCheck.anomalyBreakdown.sequenceGaps }}</p>
          </div>
          <div class="rounded-xl bg-white/80 p-3">
            <p class="text-slate-500">Saldo Mismatch</p>
            <p class="mt-1 text-lg font-extrabold">{{ reconciliationReport.latestCheck.anomalyBreakdown.balanceMismatches }}</p>
          </div>
          <div class="rounded-xl bg-white/80 p-3">
            <p class="text-slate-500">Rantai MWA Mismatch</p>
            <p class="mt-1 text-lg font-extrabold">{{ reconciliationReport.latestCheck.anomalyBreakdown.avgCostChainMismatches }}</p>
          </div>
          <div class="rounded-xl bg-white/80 p-3">
            <p class="text-slate-500">Reservasi Mismatch</p>
            <p class="mt-1 text-lg font-extrabold">{{ reconciliationReport.latestCheck.anomalyBreakdown.reservationMismatches }}</p>
          </div>
        </div>
      </div>

      <div v-if="monitoringReport" class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div class="flex items-center gap-2">
          <Activity class="h-5 w-5 text-forest-700" />
          <h3 class="text-sm font-extrabold text-slate-900">Monitoring Operasional Sistem</h3>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-slate-500">PostgreSQL</p>
            <p class="mt-1 font-extrabold uppercase text-emerald-700">{{ monitoringReport.dependencies.database }}</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-slate-500">Object Storage</p>
            <p class="mt-1 font-extrabold uppercase text-emerald-700">{{ monitoringReport.dependencies.storage }}</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-slate-500">Disk Terpakai</p>
            <p class="mt-1 font-extrabold" :class="monitoringReport.disk?.warning ? 'text-red-700' : 'text-slate-900'">
              {{ monitoringReport.disk ? `${monitoringReport.disk.usedPercent}% (${monitoringReport.disk.availableMb} MB sisa)` : '—' }}
            </p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-slate-500">Memori API (RSS)</p>
            <p class="mt-1 font-extrabold text-slate-900">{{ monitoringReport.memory.rssMb }} MB</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
