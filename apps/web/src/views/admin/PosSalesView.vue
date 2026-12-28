<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Receipt, RefreshCw, RotateCcw } from '@lucide/vue'

import { adminApi, generateIdempotencyKey, mapApiErrorMessage, posApi } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { PAYMENT_METHODS, getPaymentMethodLabel } from '@/data/orderStatus'
import { formatDateTimeWita } from '@/utils/date'
import { computeLineSubtotalIdr, formatQty, parseQtyNumber, toDecimal3String } from '@/utils/decimal'

const toast = useToast()

const sales = ref([])
const pagination = ref({ page: 1, limit: 20, totalItems: 0, totalPages: 0 })
const usersById = ref({})
const devicesById = ref({})
const loading = ref(true)
const error = ref('')

// Receipt / Detail modal
const receiptOpen = ref(false)
const receiptLoading = ref(false)
const receiptData = ref(null)

// Return / Reversal modal (Owner-only)
const returnOpen = ref(false)
const confirmReturnOpen = ref(false)
const submittingReturn = ref(false)
const returnError = ref('')
const returnForm = reactive({
  returnType: 'PARTIAL_RETURN',
  receiptNumber: '',
  reason: '',
  refundMethod: 'CASH',
  refundReference: '',
  allowCashRefundForNonCash: false,
  cashRefundApprovalReason: '',
  items: [],
})

const inputClass =
  'h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

const selectedReturnItems = computed(() =>
  returnForm.items.filter((it) => parseQtyNumber(it.qtyReturned) > 0),
)

const computedRefundTotal = computed(() =>
  selectedReturnItems.value.reduce(
    (sum, it) => sum + computeLineSubtotalIdr(it.finalUnitPrice, it.qtyReturned),
    0,
  ),
)

async function loadMetadata() {
  try {
    const [uRes, dRes] = await Promise.all([adminApi.listUsers(), adminApi.listDevices()])
    const uMap = {}
    for (const u of uRes.data ?? []) uMap[u.id] = u
    usersById.value = uMap

    const dMap = {}
    for (const d of dRes.data?.devices ?? []) dMap[d.id] = d
    devicesById.value = dMap
  } catch {
    // Metadata nama bersifat opsional
  }
}

async function loadSales(page = 1) {
  loading.value = true
  error.value = ''
  try {
    const res = await posApi.listPosSales({ page, limit: 20 })
    sales.value = Array.isArray(res.data) ? res.data : []
    pagination.value = res.pagination ?? {
      page,
      limit: 20,
      totalItems: sales.value.length,
      totalPages: 1,
    }
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat riwayat transaksi POS.')
  } finally {
    loading.value = false
  }
}

function cashierLabel(userId) {
  const u = usersById.value[userId]
  return u ? `${u.fullName} (@${u.username})` : userId
}

function deviceLabel(deviceId) {
  const d = devicesById.value[deviceId]
  return d ? d.name : deviceId
}

function saleStatusTone(status) {
  if (status === 'COMPLETED') return 'success'
  if (status === 'PARTIALLY_RETURNED') return 'warning'
  return 'danger'
}

async function openReceipt(sale) {
  receiptOpen.value = true
  receiptLoading.value = true
  receiptData.value = null
  try {
    const res = await posApi.getPosSaleReceipt(sale.id)
    receiptData.value = res.data
  } catch (err) {
    toast.error('Gagal memuat struk transaksi', mapApiErrorMessage(err))
    receiptOpen.value = false
  } finally {
    receiptLoading.value = false
  }
}

function openReturnModal() {
  if (!receiptData.value?.sale) return
  const sale = receiptData.value.sale
  const items = receiptData.value.items ?? []
  const payments = receiptData.value.payments ?? []

  returnForm.returnType = 'PARTIAL_RETURN'
  returnForm.receiptNumber = sale.receiptNumber ?? ''
  returnForm.reason = ''
  returnForm.refundMethod =
    payments.find((p) => p.direction === 'IN' && p.status === 'COMPLETED')?.method === 'CASH'
      ? 'CASH'
      : 'BANK_TRANSFER'
  returnForm.refundReference = ''
  returnForm.allowCashRefundForNonCash = false
  returnForm.cashRefundApprovalReason = ''
  returnForm.items = items.map((it) => ({
    saleItemId: it.id,
    productName: it.productNameSnapshot,
    unitName: it.unitNameSnapshot,
    originalQty: parseQtyNumber(it.qty),
    finalUnitPrice: Number(it.finalUnitPrice) || 0,
    qtyReturned: '0',
    restockCondition: 'GOOD_RESTOCK',
    goodsCategory: 'PACKAGED_SEALED',
    isDefectiveAtPurchase: false,
  }))
  returnError.value = ''
  returnOpen.value = true
}

function applyReturnTypePreset() {
  if (returnForm.returnType === 'REVERSAL' || returnForm.returnType === 'FULL_RETURN') {
    for (const it of returnForm.items) {
      it.qtyReturned = String(it.originalQty)
    }
  }
}

function requestSubmitReturn() {
  returnError.value = ''
  if (!returnForm.reason.trim()) {
    returnError.value = 'Alasan retur/reversal wajib diisi.'
    return
  }
  if (selectedReturnItems.value.length === 0 || computedRefundTotal.value <= 0) {
    returnError.value = 'Isi kuantitas retur > 0 pada minimal satu item.'
    return
  }
  confirmReturnOpen.value = true
}

async function confirmSubmitReturn() {
  confirmReturnOpen.value = false
  if (!receiptData.value?.sale || submittingReturn.value) return

  submittingReturn.value = true
  returnError.value = ''
  try {
    const saleId = receiptData.value.sale.id
    const payload = {
      returnType: returnForm.returnType,
      reason: returnForm.reason.trim(),
      ...(returnForm.returnType !== 'REVERSAL'
        ? { receiptNumber: returnForm.receiptNumber.trim() }
        : {}),
      items: selectedReturnItems.value.map((it) => ({
        saleItemId: it.saleItemId,
        qtyReturned: toDecimal3String(it.qtyReturned),
        restockCondition: it.restockCondition,
        goodsCategory: it.goodsCategory,
        isDefectiveAtPurchase: Boolean(it.isDefectiveAtPurchase),
      })),
      refundPayments: [
        {
          method: returnForm.refundMethod,
          amount: computedRefundTotal.value,
          externalReference: returnForm.refundReference.trim() || null,
        },
      ],
      ...(returnForm.allowCashRefundForNonCash
        ? {
            allowCashRefundForNonCash: true,
            cashRefundApprovalReason: returnForm.cashRefundApprovalReason.trim() || undefined,
          }
        : {}),
    }

    await posApi.createPosSaleReturn(saleId, payload, generateIdempotencyKey())
    toast.success('Retur/Reversal berhasil', 'Stok dan payment ledger telah diperbarui secara atomik.')
    returnOpen.value = false
    await openReceipt({ id: saleId })
    await loadSales(pagination.value.page)
  } catch (err) {
    returnError.value = mapApiErrorMessage(err, 'Gagal memproses retur/reversal.')
    toast.error('Retur ditolak', returnError.value)
  } finally {
    submittingReturn.value = false
  }
}

onMounted(async () => {
  await loadMetadata()
  await loadSales(1)
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
          Riwayat Transaksi POS
        </h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Struk digital transaksi POS (WITA) serta proses Retur dan Reversal khusus Owner.
          Transaksi historis tidak dapat diedit atau dihapus langsung.
        </p>
      </div>
      <BaseButton variant="outline" size="sm" :loading="loading" @click="loadSales(pagination.page)">
        <template #icon-left>
          <RefreshCw class="h-3.5 w-3.5" />
        </template>
        Muat Ulang
      </BaseButton>
    </header>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat transaksi POS" :description="error" />

    <div
      v-if="sales.length > 0"
      class="overflow-hidden rounded-card border border-line bg-white shadow-card"
    >
      <div
        class="hidden border-b border-line px-5 py-3 text-[11px] font-bold tracking-[0.1em] text-muted uppercase lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_7.5rem_minmax(0,1.3fr)_auto] lg:gap-4"
      >
        <span>No. Struk & Waktu</span>
        <span>Kasir & Perangkat</span>
        <span>Total</span>
        <span>Status</span>
        <span>Pembayaran</span>
        <span class="text-right">Aksi</span>
      </div>

      <ul class="divide-y divide-line">
        <li v-for="sale in sales" :key="sale.id" class="px-4 py-4 sm:px-5">
          <div
            class="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_7.5rem_minmax(0,1.3fr)_auto] lg:items-center lg:gap-4"
          >
            <div class="col-span-2 min-w-0 lg:col-span-1">
              <p class="font-mono text-sm font-extrabold text-ink">{{ sale.receiptNumber }}</p>
              <p class="text-xs text-muted">{{ formatDateTimeWita(sale.completedAt || sale.createdAt) }}</p>
            </div>

            <div class="col-span-2 min-w-0 lg:col-span-1">
              <p class="truncate text-sm font-semibold text-ink-soft">{{ cashierLabel(sale.cashierId) }}</p>
              <p class="truncate text-xs text-muted">{{ deviceLabel(sale.deviceId) }}</p>
            </div>

            <div>
              <p class="text-sm font-extrabold text-ink tabular-nums">{{ formatRupiah(sale.totalAmount) }}</p>
            </div>

            <div>
              <StatusBadge kind="generic" :label="sale.status" :tone="saleStatusTone(sale.status)" />
            </div>

            <div>
              <StatusBadge :status="sale.paymentStatus" kind="payment" />
            </div>

            <div class="col-span-2 flex justify-end lg:col-span-1">
              <BaseButton variant="outline" size="sm" @click="openReceipt(sale)">
                <template #icon-left>
                  <Receipt class="h-3.5 w-3.5" />
                </template>
                Struk & Retur
              </BaseButton>
            </div>
          </div>
        </li>
      </ul>
    </div>

    <EmptyState
      v-else-if="!loading"
      title="Belum ada transaksi POS"
      description="Transaksi yang diselesaikan dari perangkat kasir POS akan muncul di sini."
      :icon="Receipt"
    />

    <PaginationBar
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      :total-items="pagination.totalItems"
      :loading="loading"
      @change="loadSales"
    />

    <!-- Modal Struk Digital -->
    <BaseModal
      v-model="receiptOpen"
      :title="receiptData?.sale ? `Struk ${receiptData.sale.receiptNumber}` : 'Struk Transaksi POS'"
      size="lg"
    >
      <p v-if="receiptLoading" class="py-8 text-center text-sm text-muted">Memuat struk...</p>

      <div v-else-if="receiptData?.sale" class="space-y-4">
        <div class="rounded-2xl border border-line bg-surface p-4 text-center">
          <p class="text-base font-extrabold text-ink">{{ receiptData.store?.storeName }}</p>
          <p v-if="receiptData.store?.address" class="text-xs text-muted">{{ receiptData.store.address }}</p>
          <p v-if="receiptData.store?.receiptHeader" class="mt-1 text-xs text-ink-soft">
            {{ receiptData.store.receiptHeader }}
          </p>
          <p class="mt-2 font-mono text-sm font-bold text-ink">{{ receiptData.sale.receiptNumber }}</p>
          <p class="text-xs text-muted">
            {{ formatDateTimeWita(receiptData.sale.completedAt || receiptData.sale.createdAt) }}
          </p>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>Kasir: <strong class="text-ink">{{ cashierLabel(receiptData.sale.cashierId) }}</strong></span>
          <span>Perangkat: <strong class="text-ink">{{ deviceLabel(receiptData.sale.deviceId) }}</strong></span>
          <div class="flex gap-1.5">
            <StatusBadge
              kind="generic"
              :label="receiptData.sale.status"
              :tone="saleStatusTone(receiptData.sale.status)"
            />
            <StatusBadge :status="receiptData.sale.paymentStatus" kind="payment" />
          </div>
        </div>

        <ul class="divide-y divide-line rounded-2xl border border-line bg-white text-sm">
          <li
            v-for="item in receiptData.items"
            :key="item.id"
            class="flex items-start justify-between gap-3 px-4 py-3"
          >
            <div>
              <p class="font-bold text-ink">{{ item.productNameSnapshot }}</p>
              <p class="text-xs text-muted">
                {{ formatQty(item.qty) }} {{ item.unitNameSnapshot }} ×
                {{ formatRupiah(item.finalUnitPrice) }}
                <span v-if="item.isPriceOverridden" class="text-amber-700">
                  (Override dari {{ formatRupiah(item.defaultUnitPrice) }})
                </span>
              </p>
            </div>
            <p class="font-bold text-ink tabular-nums">{{ formatRupiah(item.lineSubtotal) }}</p>
          </li>
        </ul>

        <div class="space-y-1 rounded-xl bg-surface p-3.5 text-sm">
          <div class="flex justify-between">
            <span class="text-muted">Total Transaksi</span>
            <span class="font-extrabold text-ink tabular-nums">
              {{ formatRupiah(receiptData.sale.totalAmount) }}
            </span>
          </div>
          <div
            v-for="p in receiptData.payments"
            :key="p.id"
            class="flex justify-between text-xs text-ink-soft"
          >
            <span>
              {{ p.direction === 'OUT' ? 'Refund' : 'Bayar' }} ({{ getPaymentMethodLabel(p.method) }})
            </span>
            <span class="font-semibold tabular-nums">
              {{ p.direction === 'OUT' ? '-' : '' }}{{ formatRupiah(p.amount) }}
              <template v-if="p.changeAmount"> (Kembali {{ formatRupiah(p.changeAmount) }})</template>
            </span>
          </div>
        </div>

        <p v-if="receiptData.store?.receiptFooter" class="text-center text-xs text-muted">
          {{ receiptData.store.receiptFooter }}
        </p>
      </div>

      <template #footer>
        <BaseButton variant="outline" @click="receiptOpen = false">Tutup</BaseButton>
        <BaseButton
          v-if="
            receiptData?.sale &&
            !['REVERSED', 'FULLY_RETURNED'].includes(receiptData.sale.status)
          "
          variant="danger"
          data-testid="open-pos-return"
          @click="openReturnModal"
        >
          <template #icon-left>
            <RotateCcw class="h-4 w-4" />
          </template>
          Proses Retur / Reversal (Owner)
        </BaseButton>
      </template>
    </BaseModal>

    <!-- Modal Retur / Reversal Owner -->
    <BaseModal v-model="returnOpen" title="Proses Retur / Reversal Transaksi POS" size="xl" :closable="!submittingReturn">
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <FormField id="ret-type" label="Jenis Tindakan (OPEN-04)" required>
            <select
              id="ret-type"
              v-model="returnForm.returnType"
              :class="inputClass"
              @change="applyReturnTypePreset"
            >
              <option value="PARTIAL_RETURN">PARTIAL_RETURN (Retur Sebagian)</option>
              <option value="FULL_RETURN">FULL_RETURN (Retur Penuh)</option>
              <option value="REVERSAL">REVERSAL (Salah Input Hari Sama WITA)</option>
            </select>
          </FormField>

          <FormField
            v-if="returnForm.returnType !== 'REVERSAL'"
            id="ret-receipt"
            label="Nomor Struk (Wajib Cocok)"
            required
          >
            <input id="ret-receipt" v-model="returnForm.receiptNumber" type="text" :class="[inputClass, 'font-mono']" />
          </FormField>
        </div>

        <FormField id="ret-reason" label="Alasan Retur / Reversal" required>
          <input
            id="ret-reason"
            v-model="returnForm.reason"
            type="text"
            placeholder="Contoh: Salah input jumlah kasir / kemasan utuh dikembalikan"
            :class="inputClass"
          />
        </FormField>

        <div class="space-y-2.5 rounded-2xl border border-line bg-surface p-4">
          <p class="text-xs font-bold text-ink uppercase">Item yang Diretur</p>
          <div
            v-for="it in returnForm.items"
            :key="it.saleItemId"
            class="space-y-2 rounded-xl border border-line bg-white p-3 text-sm"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="font-bold text-ink">
                {{ it.productName }} ({{ it.unitName }}) — Beli {{ formatQty(it.originalQty) }} ×
                {{ formatRupiah(it.finalUnitPrice) }}
              </p>
            </div>
            <div class="grid gap-2 sm:grid-cols-3">
              <input
                v-model="it.qtyReturned"
                type="number"
                min="0"
                :max="it.originalQty"
                step="0.001"
                placeholder="Qty retur"
                :class="inputClass"
              />
              <select v-model="it.restockCondition" :class="inputClass">
                <option value="GOOD_RESTOCK">GOOD_RESTOCK (Kembali ke Stok)</option>
                <option value="DAMAGED_NO_RESTOCK">DAMAGED_NO_RESTOCK (Rusak, Tidak Restock)</option>
              </select>
              <select v-model="it.goodsCategory" :class="inputClass">
                <option value="PACKAGED_SEALED">Kemasan Tersegel (Maks 48 jam)</option>
                <option value="BULK_PERISHABLE_OPENED">Curah / Terbuka (Hanya jika cacat)</option>
              </select>
            </div>
            <label
              v-if="it.goodsCategory === 'BULK_PERISHABLE_OPENED'"
              class="flex items-center gap-2 text-xs text-ink-soft"
            >
              <input v-model="it.isDefectiveAtPurchase" type="checkbox" class="accent-brand-600" />
              Barang terbukti cacat / bermasalah saat pembelian
            </label>
          </div>
        </div>

        <div class="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2">
          <FormField id="ret-method" label="Metode Refund" required>
            <select id="ret-method" v-model="returnForm.refundMethod" :class="inputClass">
              <option v-for="m in PAYMENT_METHODS" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
          </FormField>
          <FormField id="ret-ref" label="Referensi Refund (opsional)">
            <input id="ret-ref" v-model="returnForm.refundReference" type="text" placeholder="No. bukti transfer" :class="inputClass" />
          </FormField>

          <div v-if="returnForm.refundMethod === 'CASH'" class="space-y-2 sm:col-span-2">
            <label class="flex items-center gap-2 text-xs text-ink-soft">
              <input v-model="returnForm.allowCashRefundForNonCash" type="checkbox" class="accent-brand-600" />
              Persetujuan Owner: izinkan refund tunai untuk transaksi non-tunai
            </label>
            <input
              v-if="returnForm.allowCashRefundForNonCash"
              v-model="returnForm.cashRefundApprovalReason"
              type="text"
              placeholder="Alasan persetujuan Owner"
              :class="inputClass"
            />
          </div>

          <div class="flex items-center justify-between border-t border-line pt-3 sm:col-span-2">
            <span class="text-sm font-semibold text-muted">Ringkasan Total Refund</span>
            <span class="text-lg font-extrabold text-rose-600 tabular-nums">
              {{ formatRupiah(computedRefundTotal) }}
            </span>
          </div>
        </div>

        <p v-if="returnError" class="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {{ returnError }}
        </p>
      </div>

      <template #footer>
        <BaseButton variant="outline" @click="returnOpen = false">Batal</BaseButton>
        <BaseButton variant="danger" :loading="submittingReturn" @click="requestSubmitReturn">
          Simpan Retur / Reversal
        </BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      v-model="confirmReturnOpen"
      title="Konfirmasi retur/reversal POS?"
      :description="`Total refund ${formatRupiah(computedRefundTotal)} akan dicatat ke payment ledger dan stok diperbarui sesuai kondisi barang.`"
      confirm-label="Ya, proses sekarang"
      variant="danger"
      @confirm="confirmSubmitReturn"
    />
  </div>
</template>
