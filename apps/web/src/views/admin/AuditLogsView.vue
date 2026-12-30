<script setup>
import { onMounted, reactive, ref } from 'vue'
import { AlertTriangle, Eye, FileSearch, RefreshCw, X } from '@lucide/vue'

import { mapApiErrorMessage, reportsApi } from '@/api'
import PaginationBar from '@/components/common/PaginationBar.vue'
import { formatDateTimeWita } from '@/utils/date'

const filters = reactive({
  action: '',
  entityType: '',
  from: '',
  to: '',
  page: 1,
  limit: 25,
})

const loading = ref(false)
const errorMessage = ref('')
const items = ref([])
const pagination = ref({ page: 1, limit: 25, totalItems: 0, totalPages: 1 })

const selectedDetail = ref(null)
const detailLoading = ref(false)

async function loadLogs() {
  loading.value = true
  errorMessage.value = ''
  try {
    const res = await reportsApi.listAuditLogs({
      action: filters.action.trim() || undefined,
      entityType: filters.entityType.trim() || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
      page: filters.page,
      limit: filters.limit,
    })
    items.value = res.data || []
    pagination.value = res.pagination ?? res.meta?.pagination ?? { page: 1, limit: 25, totalItems: 0, totalPages: 1 }
  } catch (err) {
    errorMessage.value = mapApiErrorMessage(err, 'Gagal memuat audit log.')
  } finally {
    loading.value = false
  }
}

async function openDetail(id) {
  detailLoading.value = true
  try {
    const res = await reportsApi.getAuditLogDetail(id)
    selectedDetail.value = res.data
  } catch (err) {
    errorMessage.value = mapApiErrorMessage(err, 'Gagal memuat detail audit log.')
  } finally {
    detailLoading.value = false
  }
}

function resetFilters() {
  filters.action = ''
  filters.entityType = ''
  filters.from = ''
  filters.to = ''
  filters.page = 1
  loadLogs()
}

onMounted(() => {
  loadLogs()
})
</script>

<template>
  <section class="flex flex-col gap-5">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-xs font-bold tracking-[0.16em] text-brand-700 uppercase">
          Jejak Audit Immutable · Khusus Owner (Read-Only)
        </p>
        <h1 class="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
          Audit Log Sistem
        </h1>
        <p class="mt-1 text-sm text-slate-600">
          Riwayat perubahan harga, otorisasi PIN Owner, perangkat POS, mutasi stok, transaksi, dan rekonsiliasi. Entri tidak dapat diubah atau dihapus.
        </p>
      </div>
      <button
        type="button"
        class="inline-flex min-h-10 items-center gap-2 rounded-xl bg-forest-700 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-600 disabled:opacity-60"
        :disabled="loading"
        @click="loadLogs"
      >
        <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
        <span>Segarkan</span>
      </button>
    </div>

    <!-- Filter Bar -->
    <div class="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
      <input
        v-model="filters.action"
        data-testid="audit-filter-action"
        type="text"
        placeholder="Filter action (mis. SALE_)"
        class="rounded-xl border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        v-model="filters.entityType"
        data-testid="audit-filter-entity"
        type="text"
        placeholder="Entity type (mis. sale, device)"
        class="rounded-xl border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        v-model="filters.from"
        type="date"
        aria-label="Tanggal awal WITA"
        class="rounded-xl border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        v-model="filters.to"
        type="date"
        aria-label="Tanggal akhir WITA"
        class="rounded-xl border border-slate-300 px-3 py-2 text-sm"
      />
      <div class="flex gap-2">
        <button
          type="button"
          data-testid="audit-apply-filter-btn"
          class="flex-1 rounded-xl bg-brand-600 px-3 py-2 text-xs font-bold text-white hover:bg-brand-700"
          @click="filters.page = 1; loadLogs()"
        >
          Terapkan
        </button>
        <button
          type="button"
          class="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          @click="resetFilters"
        >
          Reset
        </button>
      </div>
    </div>

    <!-- Error -->
    <div
      v-if="errorMessage"
      data-testid="audit-error-banner"
      role="alert"
      class="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
    >
      <AlertTriangle class="h-5 w-5 shrink-0 text-red-600" />
      <span>{{ errorMessage }}</span>
    </div>

    <!-- Loading -->
    <div
      v-else-if="loading"
      data-testid="audit-loading"
      class="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500"
    >
      Memuat audit log...
    </div>

    <!-- Table -->
    <div v-else class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div v-if="!items.length" data-testid="audit-empty" class="flex flex-col items-center gap-2 p-10 text-slate-500">
        <FileSearch class="h-8 w-8 text-slate-400" />
        <p class="text-sm font-semibold">Tidak ada entri audit log sesuai filter.</p>
      </div>

      <table v-else class="w-full text-left text-sm">
        <thead class="bg-slate-50 text-xs font-bold text-slate-600 uppercase">
          <tr>
            <th class="px-4 py-3">Waktu (WITA)</th>
            <th class="px-4 py-3">Action</th>
            <th class="px-4 py-3">Entitas</th>
            <th class="px-4 py-3">Aktor</th>
            <th class="px-4 py-3 text-right">Detail</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="log in items" :key="log.id">
            <td class="px-4 py-3 font-mono text-xs text-slate-600">
              {{ formatDateTimeWita(log.createdAt) }}
            </td>
            <td class="px-4 py-3">
              <span class="rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs font-bold text-slate-800">
                {{ log.action }}
              </span>
            </td>
            <td class="px-4 py-3 text-xs">
              <p class="font-bold text-slate-900">{{ log.entityType }}</p>
              <p v-if="log.entityId" class="font-mono text-[11px] text-slate-500">{{ log.entityId }}</p>
            </td>
            <td class="px-4 py-3 text-xs">
              <p class="font-semibold text-slate-900">{{ log.actorFullName || log.actorRole || 'SYSTEM' }}</p>
              <p v-if="log.actorUsername" class="text-slate-500">@{{ log.actorUsername }}</p>
            </td>
            <td class="px-4 py-3 text-right">
              <button
                type="button"
                :data-testid="`audit-detail-btn-${log.id}`"
                class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-forest-700 hover:bg-mint-50"
                :disabled="detailLoading"
                @click="openDetail(log.id)"
              >
                <Eye class="h-3.5 w-3.5" />
                <span>Lihat</span>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <PaginationBar
      v-if="pagination.totalPages > 1"
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      :total-items="pagination.totalItems"
      :loading="loading"
      @change="(p) => { filters.page = p; loadLogs() }"
    />

    <!-- Detail Modal -->
    <div
      v-if="selectedDetail"
      data-testid="audit-detail-modal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div class="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="font-mono text-xs font-bold text-brand-700">{{ selectedDetail.action }}</p>
            <h2 class="text-lg font-extrabold text-slate-900">Detail Event Audit Log</h2>
            <p class="text-xs text-slate-500">{{ formatDateTimeWita(selectedDetail.createdAt) }}</p>
          </div>
          <button
            type="button"
            class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Tutup detail"
            @click="selectedDetail = null"
          >
            <X class="h-5 w-5" />
          </button>
        </div>

        <dl class="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
          <div><dt class="text-slate-500">Entitas</dt><dd class="font-bold">{{ selectedDetail.entityType }}</dd></div>
          <div><dt class="text-slate-500">Entity ID</dt><dd class="font-mono">{{ selectedDetail.entityId || '—' }}</dd></div>
          <div><dt class="text-slate-500">Aktor</dt><dd class="font-bold">{{ selectedDetail.actorFullName || selectedDetail.actorRole || 'SYSTEM' }}</dd></div>
          <div><dt class="text-slate-500">Perangkat</dt><dd>{{ selectedDetail.deviceName || 'Web / System' }}</dd></div>
        </dl>

        <div v-if="selectedDetail.beforeData" class="mt-4">
          <p class="text-xs font-bold text-slate-700">Before Data</p>
          <pre class="mt-1 overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-100">{{ JSON.stringify(selectedDetail.beforeData, null, 2) }}</pre>
        </div>

        <div v-if="selectedDetail.afterData" class="mt-4">
          <p class="text-xs font-bold text-slate-700">After Data</p>
          <pre class="mt-1 overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-100">{{ JSON.stringify(selectedDetail.afterData, null, 2) }}</pre>
        </div>

        <div v-if="selectedDetail.metadata" class="mt-4">
          <p class="text-xs font-bold text-slate-700">Metadata</p>
          <pre class="mt-1 overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-100">{{ JSON.stringify(selectedDetail.metadata, null, 2) }}</pre>
        </div>
      </div>
    </div>
  </section>
</template>
