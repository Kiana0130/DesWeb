<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { CheckCircle2, CircleAlert, CreditCard, RotateCcw, XCircle } from '@lucide/vue'

import { mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import {
  ALLOWED_WEB_ORDER_TRANSITIONS,
  PAYMENT_METHODS,
  getOrderStatusLabel,
  getPaymentMethodLabel,
  getReservationInfo,
} from '@/data/orderStatus'
import { useOrderStore } from '@/stores/orders'
import { formatDateTimeWita } from '@/utils/date'
import { formatQty } from '@/utils/decimal'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  orderId: { type: String, default: null },
})

const emit = defineEmits(['update:modelValue', 'updated'])

const orderStore = useOrderStore()
const toast = useToast()

const detail = computed(() => orderStore.selectedDetail)
const order = computed(() => detail.value?.order ?? null)
const items = computed(() => detail.value?.items ?? [])
const payments = computed(() => detail.value?.payments ?? [])

const nextStatus = ref('')
const cancelReason = ref('')
const confirmCancelOrderOpen = ref(false)
const savingStatus = ref(false)

// Payment IN form
const payForm = reactive({
  method: 'CASH',
  status: 'COMPLETED',
  amount: '',
  tenderedAmount: '',
  externalReference: '',
  note: '',
})
const savingPayment = ref(false)

// Refund OUT form
const refundOpen = ref(false)
const refundForm = reactive({
  method: 'BANK_TRANSFER',
  amount: '',
  externalReference: '',
  note: '',
  allowCashRefundForNonCash: false,
  cashRefundApprovalReason: '',
})
const savingRefund = ref(false)

// Cancel pending payment
const cancelPayTarget = ref(null)
const cancelPayReason = ref('')
const actingPaymentId = ref(null)

const allowedNextStatuses = computed(() =>
  order.value ? (ALLOWED_WEB_ORDER_TRANSITIONS[order.value.orderStatus] ?? []) : [],
)

const reservationInfo = computed(() => getReservationInfo(order.value))

const totalPaid = computed(() =>
  payments.value
    .filter((p) => p.direction === 'IN' && p.status === 'COMPLETED')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0),
)

const totalRefunded = computed(() =>
  payments.value
    .filter((p) => p.direction === 'OUT' && p.status === 'COMPLETED')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0),
)

const remainingBill = computed(() =>
  Math.max(0, Number(order.value?.totalAmount || 0) - totalPaid.value),
)

const refundableAmount = computed(() => Math.max(0, totalPaid.value - totalRefunded.value))

const inputClass =
  'h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

watch(
  [() => props.modelValue, () => props.orderId],
  async ([open, id]) => {
    if (!open || !id) return
    nextStatus.value = ''
    cancelReason.value = ''
    refundOpen.value = false
    cancelPayTarget.value = null
    try {
      await orderStore.fetchOrderDetail(id)
      const transitions = ALLOWED_WEB_ORDER_TRANSITIONS[order.value?.orderStatus] ?? []
      nextStatus.value = transitions[0] ?? ''
      payForm.amount = remainingBill.value > 0 ? String(remainingBill.value) : ''
      payForm.tenderedAmount = remainingBill.value > 0 ? String(remainingBill.value) : ''
    } catch {
      // detailError ditampilkan di modal
    }
  },
  { immediate: true },
)

async function applyOrderStatus() {
  if (!order.value || !nextStatus.value || savingStatus.value) return
  savingStatus.value = true
  try {
    await orderStore.updateOrderStatus(order.value.id, {
      orderStatus: nextStatus.value,
      cancellationReason: nextStatus.value === 'dibatalkan' ? cancelReason.value : undefined,
    })
    toast.success(
      'Status pesanan diperbarui',
      `Pesanan ${order.value.orderNumber} kini berstatus ${getOrderStatusLabel(order.value.orderStatus)}.`,
    )
    const transitions = ALLOWED_WEB_ORDER_TRANSITIONS[order.value.orderStatus] ?? []
    nextStatus.value = transitions[0] ?? ''
    cancelReason.value = ''
    emit('updated', order.value)
  } catch (err) {
    toast.error('Gagal memperbarui status', mapApiErrorMessage(err))
  } finally {
    savingStatus.value = false
  }
}

function handleStatusClick() {
  if (!nextStatus.value) return
  if (nextStatus.value === 'dibatalkan') {
    confirmCancelOrderOpen.value = true
    return
  }
  applyOrderStatus()
}

async function confirmCancelOrder() {
  confirmCancelOrderOpen.value = false
  await applyOrderStatus()
}

async function handleRecordPaymentIn() {
  if (!order.value || savingPayment.value) return
  const amount = Math.trunc(Number(payForm.amount))
  if (!Number.isInteger(amount) || amount <= 0) {
    toast.error('Nominal tidak valid', 'Masukkan nominal pembayaran > 0.')
    return
  }
  if (amount > remainingBill.value) {
    toast.error(
      'Melebihi sisa tagihan',
      `Kelebihan pembayaran tidak diperbolehkan. Sisa tagihan adalah ${formatRupiah(remainingBill.value)}.`,
    )
    return
  }

  const payload = {
    direction: 'IN',
    method: payForm.method,
    status: payForm.status,
    amount,
    externalReference: payForm.externalReference.trim() || null,
    note: payForm.note.trim() || null,
  }

  if (payForm.method === 'CASH') {
    const tendered = Math.trunc(Number(payForm.tenderedAmount || amount))
    if (tendered < amount) {
      toast.error('Uang diterima kurang', 'Nominal uang diterima tunai harus >= jumlah pembayaran.')
      return
    }
    payload.tenderedAmount = tendered
  }

  savingPayment.value = true
  try {
    await orderStore.recordPayment(order.value.id, payload)
    toast.success('Pembayaran dicatat', `Pembayaran ${formatRupiah(amount)} berhasil disimpan.`)
    payForm.amount = remainingBill.value > 0 ? String(remainingBill.value) : ''
    payForm.tenderedAmount = remainingBill.value > 0 ? String(remainingBill.value) : ''
    payForm.externalReference = ''
    payForm.note = ''
    emit('updated', order.value)
  } catch (err) {
    toast.error('Gagal mencatat pembayaran', mapApiErrorMessage(err))
  } finally {
    savingPayment.value = false
  }
}

async function handleConfirmPending(payment) {
  if (!order.value || actingPaymentId.value) return
  actingPaymentId.value = payment.id
  try {
    await orderStore.confirmPayment(order.value.id, payment.id)
    toast.success('Pembayaran dikonfirmasi', `Pembayaran ${formatRupiah(payment.amount)} kini COMPLETED.`)
    emit('updated', order.value)
  } catch (err) {
    toast.error('Gagal mengonfirmasi pembayaran', mapApiErrorMessage(err))
  } finally {
    actingPaymentId.value = null
  }
}

async function handleCancelPending() {
  if (!order.value || !cancelPayTarget.value || !cancelPayReason.value.trim()) {
    toast.error('Alasan wajib diisi', 'Masukkan alasan pembatalan pembayaran pending.')
    return
  }
  const payment = cancelPayTarget.value
  actingPaymentId.value = payment.id
  try {
    await orderStore.cancelPayment(order.value.id, payment.id, cancelPayReason.value.trim())
    toast.success('Pembayaran dibatalkan', `Pembayaran pending ${formatRupiah(payment.amount)} dibatalkan.`)
    cancelPayTarget.value = null
    cancelPayReason.value = ''
    emit('updated', order.value)
  } catch (err) {
    toast.error('Gagal membatalkan pembayaran', mapApiErrorMessage(err))
  } finally {
    actingPaymentId.value = null
  }
}

async function handleRecordRefund() {
  if (!order.value || savingRefund.value) return
  const amount = Math.trunc(Number(refundForm.amount))
  if (!Number.isInteger(amount) || amount <= 0 || amount > refundableAmount.value) {
    toast.error('Nominal refund tidak valid', `Maksimal refund yang tersedia ${formatRupiah(refundableAmount.value)}.`)
    return
  }
  savingRefund.value = true
  try {
    await orderStore.recordPayment(order.value.id, {
      direction: 'OUT',
      method: refundForm.method,
      status: 'COMPLETED',
      amount,
      externalReference: refundForm.externalReference.trim() || null,
      note: refundForm.note.trim() || null,
      allowCashRefundForNonCash: refundForm.allowCashRefundForNonCash || undefined,
      cashRefundApprovalReason: refundForm.cashRefundApprovalReason.trim() || undefined,
    })
    toast.success('Refund dicatat', `Refund keluar ${formatRupiah(amount)} tercatat pada payment ledger.`)
    refundOpen.value = false
    refundForm.amount = ''
    refundForm.externalReference = ''
    refundForm.note = ''
    refundForm.allowCashRefundForNonCash = false
    refundForm.cashRefundApprovalReason = ''
    emit('updated', order.value)
  } catch (err) {
    toast.error('Gagal mencatat refund', mapApiErrorMessage(err))
  } finally {
    savingRefund.value = false
  }
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="order ? `Pesanan ${order.orderNumber}` : 'Detail Pesanan'"
    size="xl"
    :close-on-backdrop="!confirmCancelOrderOpen"
    :close-on-escape="!confirmCancelOrderOpen"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p v-if="orderStore.detailLoading && !order" class="py-8 text-center text-sm text-muted">
      Memuat detail pesanan...
    </p>

    <InfoBanner
      v-else-if="orderStore.detailError"
      variant="error"
      title="Gagal memuat detail pesanan"
      :description="orderStore.detailError"
    />

    <div v-else-if="order" class="space-y-5">
      <!-- Header Status Terpisah: Order, Payment, Reservation -->
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p class="font-mono text-lg font-extrabold text-ink" data-testid="detail-order-number">
            {{ order.orderNumber }}
          </p>
          <p class="text-xs text-muted">Dibuat {{ formatDateTimeWita(order.createdAt) }}</p>
        </div>

        <div class="flex flex-wrap gap-2">
          <StatusBadge :status="order.orderStatus" kind="order" size="md" />
          <StatusBadge :status="order.paymentStatus" kind="payment" size="md" />
          <StatusBadge
            kind="generic"
            :label="`Stok: ${reservationInfo.label}`"
            :tone="reservationInfo.tone"
            size="md"
          />
        </div>
      </div>

      <!-- Info Pelanggan -->
      <dl class="grid gap-3 rounded-2xl border border-line bg-surface p-4 text-sm sm:grid-cols-2">
        <div>
          <dt class="text-xs text-muted">Pelanggan</dt>
          <dd class="font-bold text-ink">{{ order.customerName }}</dd>
        </div>
        <div>
          <dt class="text-xs text-muted">No. Telepon / WA</dt>
          <dd class="font-semibold text-ink">{{ order.customerPhone }}</dd>
        </div>
        <div>
          <dt class="text-xs text-muted">Perkiraan Ambil</dt>
          <dd class="text-ink-soft">{{ order.pickupTimeNote || 'Tidak diisi' }}</dd>
        </div>
        <div>
          <dt class="text-xs text-muted">Catatan</dt>
          <dd class="text-ink-soft">{{ order.customerNote || 'Tidak ada catatan' }}</dd>
        </div>
      </dl>

      <!-- Transisi Status Pesanan -->
      <div class="rounded-2xl border border-line bg-white p-4">
        <h3 class="text-sm font-extrabold text-ink">Siklus Pesanan & Reservasi Stok</h3>
        <p class="mt-1 text-xs text-muted">
          <code>baru → diproses</code> mereservasi stok; <code>siap_diambil → selesai</code>
          mengurangi stok fisik & menetapkan HPP; <code>dibatalkan</code> melepaskan reservasi.
        </p>

        <div v-if="allowedNextStatuses.length > 0" class="mt-3 space-y-3">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
            <FormField id="wo-next-status" label="Status Berikutnya" class="flex-1">
              <select
                id="wo-next-status"
                v-model="nextStatus"
                :disabled="savingStatus"
                :class="inputClass"
                data-testid="order-status-select"
              >
                <option v-for="st in allowedNextStatuses" :key="st" :value="st">
                  {{ getOrderStatusLabel(st) }}
                </option>
              </select>
            </FormField>

            <BaseButton
              :loading="savingStatus"
              :disabled="!nextStatus"
              data-testid="order-status-save"
              @click="handleStatusClick"
            >
              Perbarui Status
            </BaseButton>
          </div>

          <FormField
            v-if="nextStatus === 'dibatalkan'"
            id="wo-cancel-reason"
            label="Alasan pembatalan (opsional)"
          >
            <input
              id="wo-cancel-reason"
              v-model="cancelReason"
              type="text"
              placeholder="Contoh: Pelanggan membatalkan pesanan"
              :class="inputClass"
            />
          </FormField>
        </div>
        <p v-else class="mt-2 text-xs font-semibold text-muted">
          Pesanan sudah berada pada status final ({{ getOrderStatusLabel(order.orderStatus) }}).
        </p>
      </div>

      <!-- Item Pesanan -->
      <div>
        <h3 class="text-sm font-extrabold text-ink">Item Pesanan (Snapshot)</h3>
        <ul class="mt-2 divide-y divide-line rounded-2xl border border-line bg-white text-sm">
          <li
            v-for="item in items"
            :key="item.id"
            class="flex items-start justify-between gap-3 px-4 py-3"
          >
            <div class="min-w-0">
              <p class="font-bold text-ink">{{ item.productNameSnapshot }}</p>
              <p class="text-xs text-muted">
                {{ formatQty(item.qty) }} {{ item.unitNameSnapshot }} ×
                {{ formatRupiah(item.unitPriceSnapshot) }}
                (butuh {{ formatQty(item.baseQtyRequired) }} stok dasar)
              </p>
            </div>
            <p class="shrink-0 font-bold text-ink tabular-nums">
              {{ formatRupiah(item.lineSubtotal) }}
            </p>
          </li>
        </ul>

        <div class="mt-3 grid gap-2 rounded-xl bg-surface p-3.5 text-sm sm:grid-cols-3">
          <div>
            <p class="text-xs text-muted">Total Tagihan</p>
            <p class="font-extrabold text-ink tabular-nums">{{ formatRupiah(order.totalAmount) }}</p>
          </div>
          <div>
            <p class="text-xs text-muted">Total Terbayar (COMPLETED)</p>
            <p class="font-extrabold text-brand-700 tabular-nums">{{ formatRupiah(totalPaid) }}</p>
          </div>
          <div>
            <p class="text-xs text-muted">Sisa Tagihan / Refund</p>
            <p class="font-extrabold text-ink tabular-nums">
              Sisa {{ formatRupiah(remainingBill) }}
              <span v-if="totalRefunded > 0" class="text-xs font-semibold text-rose-600">
                (Refund {{ formatRupiah(totalRefunded) }})
              </span>
            </p>
          </div>
        </div>
      </div>

      <!-- Payment Ledger -->
      <div class="space-y-4 rounded-2xl border border-line bg-white p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="flex items-center gap-2 text-sm font-extrabold text-ink">
            <CreditCard class="h-4 w-4 text-forest-700" />
            Ledger Pembayaran & Refund
          </h3>
          <BaseButton
            v-if="refundableAmount > 0"
            variant="outline"
            size="sm"
            @click="refundOpen = !refundOpen"
          >
            <template #icon-left>
              <RotateCcw class="h-3.5 w-3.5" />
            </template>
            Catat Refund
          </BaseButton>
        </div>

        <!-- Form Catat Pembayaran Masuk -->
        <div v-if="remainingBill > 0" class="rounded-xl border border-line bg-surface p-3.5">
          <p class="text-xs font-bold text-ink">Catat Pembayaran Masuk (IN / DP / Pelunasan)</p>
          <div class="mt-2.5 grid gap-2.5 sm:grid-cols-3">
            <select v-model="payForm.method" :class="inputClass">
              <option v-for="m in PAYMENT_METHODS" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
            <select v-model="payForm.status" :class="inputClass">
              <option value="COMPLETED">COMPLETED (Langsung Lunas/Sah)</option>
              <option value="PENDING">PENDING (Menunggu Konfirmasi)</option>
            </select>
            <input
              v-model="payForm.amount"
              type="number"
              min="1"
              :max="remainingBill"
              step="1"
              placeholder="Nominal bayar (Rp)"
              :class="inputClass"
            />
            <input
              v-if="payForm.method === 'CASH'"
              v-model="payForm.tenderedAmount"
              type="number"
              min="1"
              step="1"
              placeholder="Uang tunai diterima (Rp)"
              :class="inputClass"
            />
            <input
              v-model="payForm.externalReference"
              type="text"
              placeholder="No. referensi transfer/QRIS (opsional)"
              :class="inputClass"
            />
            <input
              v-model="payForm.note"
              type="text"
              placeholder="Catatan pembayaran (opsional)"
              :class="inputClass"
            />
          </div>
          <div class="mt-3 flex items-center justify-between gap-2">
            <p class="text-[11px] text-muted">
              Maksimal pembayaran: {{ formatRupiah(remainingBill) }} (overpayment ditolak server).
            </p>
            <BaseButton size="sm" :loading="savingPayment" data-testid="record-payment-in" @click="handleRecordPaymentIn">
              Simpan Pembayaran
            </BaseButton>
          </div>
        </div>

        <!-- Form Catat Refund Keluar -->
        <div v-if="refundOpen && refundableAmount > 0" class="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
          <p class="text-xs font-bold text-rose-800">
            Catat Refund Keluar (OUT) · Maks {{ formatRupiah(refundableAmount) }}
          </p>
          <div class="mt-2.5 grid gap-2.5 sm:grid-cols-3">
            <select v-model="refundForm.method" :class="inputClass">
              <option v-for="m in PAYMENT_METHODS" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
            <input
              v-model="refundForm.amount"
              type="number"
              min="1"
              :max="refundableAmount"
              step="1"
              placeholder="Nominal refund (Rp)"
              :class="inputClass"
            />
            <input
              v-model="refundForm.externalReference"
              type="text"
              placeholder="Referensi transfer refund"
              :class="inputClass"
            />
          </div>
          <div v-if="refundForm.method === 'CASH'" class="mt-2 space-y-2">
            <label class="flex items-center gap-2 text-xs text-rose-800">
              <input v-model="refundForm.allowCashRefundForNonCash" type="checkbox" class="accent-rose-600" />
              Persetujuan Owner: refund tunai untuk pembayaran non-tunai
            </label>
            <input
              v-if="refundForm.allowCashRefundForNonCash"
              v-model="refundForm.cashRefundApprovalReason"
              type="text"
              placeholder="Alasan persetujuan Owner refund tunai"
              :class="inputClass"
            />
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <BaseButton variant="outline" size="sm" @click="refundOpen = false">Batal</BaseButton>
            <BaseButton variant="danger" size="sm" :loading="savingRefund" @click="handleRecordRefund">
              Simpan Refund
            </BaseButton>
          </div>
        </div>

        <!-- Riwayat Pembayaran -->
        <ul v-if="payments.length > 0" class="divide-y divide-line rounded-xl border border-line text-sm">
          <li v-for="p in payments" :key="p.id" class="p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="font-bold text-ink">
                  {{ p.direction === 'OUT' ? 'REFUND KELUAR' : 'PEMBAYARAN MASUK' }} ·
                  {{ getPaymentMethodLabel(p.method) }}
                </p>
                <p class="text-xs text-muted">
                  {{ formatDateTimeWita(p.paidAt || p.createdAt) }}
                  <span v-if="p.externalReference"> · Ref {{ p.externalReference }}</span>
                  <span v-if="p.changeAmount"> · Kembalian {{ formatRupiah(p.changeAmount) }}</span>
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="font-extrabold tabular-nums"
                  :class="p.direction === 'OUT' ? 'text-rose-600' : 'text-ink'"
                >
                  {{ p.direction === 'OUT' ? '-' : '+' }}{{ formatRupiah(p.amount) }}
                </span>
                <StatusBadge
                  kind="generic"
                  :label="p.status"
                  :tone="
                    p.status === 'COMPLETED'
                      ? 'success'
                      : p.status === 'CANCELLED'
                        ? 'danger'
                        : 'warning'
                  "
                />

                <template v-if="p.status === 'PENDING'">
                  <BaseButton
                    size="sm"
                    :loading="actingPaymentId === p.id"
                    @click="handleConfirmPending(p)"
                  >
                    <template #icon-left>
                      <CheckCircle2 class="h-3.5 w-3.5" />
                    </template>
                    Konfirmasi
                  </BaseButton>
                  <BaseButton
                    variant="outline"
                    size="sm"
                    @click="cancelPayTarget = p; cancelPayReason = ''"
                  >
                    <template #icon-left>
                      <XCircle class="h-3.5 w-3.5 text-rose-600" />
                    </template>
                    Batalkan
                  </BaseButton>
                </template>
              </div>
            </div>

            <div
              v-if="cancelPayTarget?.id === p.id"
              class="mt-2.5 flex flex-col gap-2 rounded-xl bg-rose-50 p-2.5 sm:flex-row"
            >
              <input
                v-model="cancelPayReason"
                type="text"
                placeholder="Alasan pembatalan pembayaran pending..."
                :class="inputClass"
              />
              <BaseButton
                variant="danger"
                size="sm"
                :loading="actingPaymentId === p.id"
                @click="handleCancelPending"
              >
                Konfirmasi Batal
              </BaseButton>
            </div>
          </li>
        </ul>
        <p v-else class="text-xs text-muted">Belum ada catatan pembayaran pada pesanan ini.</p>

        <p class="flex items-start gap-1.5 text-[11px] text-muted">
          <CircleAlert class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Pembayaran berstatus <strong>COMPLETED</strong> bersifat immutable dan tidak dapat diedit
          atau dihapus. Gunakan pencatatan Refund (OUT) untuk pengembalian dana.
        </p>
      </div>
    </div>

    <template #footer>
      <BaseButton variant="outline" @click="emit('update:modelValue', false)">Tutup</BaseButton>
    </template>
  </BaseModal>

  <ConfirmDialog
    v-model="confirmCancelOrderOpen"
    title="Batalkan pesanan ini?"
    :description="`Pesanan ${order?.orderNumber ?? ''} akan dibatalkan. Jika stok sudah direservasi, server akan melepaskan reservasi stok secara atomik.`"
    confirm-label="Ya, batalkan pesanan"
    variant="danger"
    @confirm="confirmCancelOrder"
  />
</template>
