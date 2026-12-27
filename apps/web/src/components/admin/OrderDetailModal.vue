<script setup>
import { computed, ref, watch } from 'vue'
import { CircleAlert } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import FormField from '@/components/common/FormField.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { ORDER_STATUSES, getOrderStatusLabel } from '@/data/orderStatus'
import { useOrderStore } from '@/stores/orders'
import { formatOrderDateTime } from '@/utils/date'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** Objek pesanan dari Order Store (reaktif). */
  order: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'updated'])

const orderStore = useOrderStore()
const toast = useToast()

const pendingStatus = ref('')
const saving = ref(false)
const confirmCancelOpen = ref(false)

const selectClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:bg-surface disabled:text-muted'

const STATUS_ERROR_MESSAGES = {
  ORDER_NOT_FOUND: 'Pesanan tidak ditemukan. Mungkin sudah dihapus dari penyimpanan.',
  INVALID_STATUS: 'Status tidak dikenal dan tidak dapat disimpan.',
}

watch(
  [() => props.modelValue, () => props.order?.id, () => props.order?.status],
  ([open, , status]) => {
    if (open) pendingStatus.value = status ?? ''
    if (!open) confirmCancelOpen.value = false
  },
  { immediate: true },
)

const statusChanged = computed(
  () => Boolean(props.order) && pendingStatus.value !== props.order.status,
)

function close() {
  if (saving.value) return
  emit('update:modelValue', false)
}

function resetPending() {
  pendingStatus.value = props.order?.status ?? ''
}

function applyStatus() {
  const order = props.order
  if (!order || !statusChanged.value || saving.value) return

  saving.value = true
  const nextStatus = pendingStatus.value
  const result = orderStore.updateOrderStatus(order.id, nextStatus)
  saving.value = false

  if (!result.success) {
    const message =
      STATUS_ERROR_MESSAGES[result.reason] || 'Status pesanan belum berhasil diperbarui.'
    toast.error('Gagal memperbarui status', message)
    resetPending()
    return
  }

  confirmCancelOpen.value = false
  pendingStatus.value = result.order.status
  toast.success(
    'Status pesanan diperbarui',
    `Pesanan ${result.order.id} sekarang berstatus "${getOrderStatusLabel(result.order.status)}".`,
  )
  emit('updated', result.order)
}

function requestStatusChange() {
  if (!props.order || !statusChanged.value || saving.value) return
  if (pendingStatus.value === 'dibatalkan') {
    confirmCancelOpen.value = true
    return
  }
  applyStatus()
}

function confirmCancel() {
  confirmCancelOpen.value = false
  applyStatus()
}

function cancelCancel() {
  confirmCancelOpen.value = false
  resetPending()
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="order ? `Detail Pesanan ${order.id}` : 'Detail Pesanan'"
    size="lg"
    :closable="!saving"
    :close-on-backdrop="!confirmCancelOpen"
    :close-on-escape="!confirmCancelOpen"
    @update:model-value="emit('update:modelValue', $event)"
    @close="close"
  >
    <div v-if="order" class="flex flex-col">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-bold tracking-[0.16em] text-muted uppercase">ID Pesanan</p>
          <p class="text-lg font-extrabold tracking-tight text-ink" data-testid="detail-order-id">
            {{ order.id }}
          </p>
          <p class="mt-0.5 text-xs text-muted">Dibuat {{ formatOrderDateTime(order.createdAt) }}</p>
        </div>
        <StatusBadge :status="order.status" size="md" />
      </div>

      <dl
        class="mt-4 grid gap-x-4 gap-y-3 rounded-2xl border border-line bg-surface p-4 text-sm sm:grid-cols-2"
      >
        <div class="min-w-0">
          <dt class="text-xs text-muted">Nama pelanggan</dt>
          <dd class="mt-0.5 font-semibold break-words text-ink">{{ order.customerName }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted">No. telepon / WhatsApp</dt>
          <dd class="mt-0.5 font-semibold break-words text-ink">{{ order.customerPhone }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted">Waktu pengambilan</dt>
          <dd class="mt-0.5 break-words text-ink-soft">
            <span v-if="order.pickupTime">{{ order.pickupTime }}</span>
            <span v-else class="text-muted italic">Tidak diisi</span>
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted">Catatan pelanggan</dt>
          <dd class="mt-0.5 break-words text-ink-soft">
            <span v-if="order.note">{{ order.note }}</span>
            <span v-else class="text-muted italic">Tidak ada catatan</span>
          </dd>
        </div>
      </dl>

      <div class="order-2 mt-4 rounded-2xl border border-line p-4 lg:order-1">
        <h3 class="text-sm font-extrabold tracking-tight text-ink">Ubah Status Pesanan</h3>

        <div class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <FormField
            id="order-status-select"
            label="Status pesanan"
            hint="Status mengikuti daftar resmi pesanan toko."
            class="flex-1"
          >
            <template #default="{ describedBy }">
              <select
                id="order-status-select"
                v-model="pendingStatus"
                name="orderStatus"
                :disabled="saving"
                :aria-describedby="describedBy"
                :class="selectClass"
                data-testid="order-status-select"
              >
                <option v-for="status in ORDER_STATUSES" :key="status.value" :value="status.value">
                  {{ status.label }}
                </option>
              </select>
            </template>
          </FormField>

          <BaseButton
            :disabled="!statusChanged"
            :loading="saving"
            data-testid="order-status-save"
            @click="requestStatusChange"
          >
            Perbarui Status
          </BaseButton>
        </div>

        <p
          v-if="pendingStatus === 'dibatalkan' && statusChanged"
          class="mt-3 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700"
          role="status"
        >
          <CircleAlert class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
          Mengubah ke Dibatalkan akan meminta konfirmasi. Stok tidak dikurangi maupun dikembalikan
          otomatis.
        </p>

        <p class="mt-2 text-xs leading-relaxed text-muted">
          Perubahan status tidak mengubah stok produk maupun snapshot isi pesanan.
        </p>
      </div>

      <div class="order-1 mt-4 flex flex-col lg:order-2">
        <h3 class="text-sm font-extrabold tracking-tight text-ink">Daftar Produk</h3>
        <ul
          class="mt-2 divide-y divide-line rounded-2xl border border-line"
          data-testid="detail-items"
        >
          <li
            v-for="item in order.items"
            :key="item.productId"
            class="flex items-start justify-between gap-3 px-4 py-3 text-sm"
          >
            <div class="min-w-0">
              <p class="font-semibold break-words text-ink">{{ item.name }}</p>
              <p class="mt-0.5 text-xs text-muted tabular-nums">
                {{ item.qty }} × {{ formatRupiah(item.price) }}
              </p>
            </div>
            <p class="shrink-0 font-bold text-ink tabular-nums">
              {{ formatRupiah(item.subtotal) }}
            </p>
          </li>
        </ul>

        <dl class="mt-4 space-y-2 text-sm sm:ml-auto sm:max-w-xs">
          <div class="flex items-center justify-between gap-3">
            <dt class="text-muted">Subtotal</dt>
            <dd class="font-semibold text-ink tabular-nums" data-testid="detail-subtotal">
              {{ formatRupiah(order.subtotal) }}
            </dd>
          </div>
          <div class="flex items-center justify-between gap-3 border-t border-line pt-2">
            <dt class="font-semibold text-ink-soft">Total</dt>
            <dd class="text-base font-extrabold text-ink tabular-nums" data-testid="detail-total">
              {{ formatRupiah(order.total) }}
            </dd>
          </div>
        </dl>

        <p class="mt-3 text-xs leading-relaxed text-muted">
          Nama, harga, dan total di atas adalah snapshot saat pesanan dibuat. Nilainya tidak berubah
          walau harga produk di katalog diperbarui, dan tidak berubah ketika status pesanan diubah.
        </p>
      </div>
    </div>

    <template #footer>
      <BaseButton variant="outline" :disabled="saving" @click="close">Tutup</BaseButton>
    </template>
  </BaseModal>

  <ConfirmDialog
    v-model="confirmCancelOpen"
    title="Batalkan pesanan ini?"
    :description="`Pesanan ${order?.id ?? ''} akan ditandai sebagai Dibatalkan. Stok tidak dikurangi atau dikembalikan otomatis karena stok tidak berubah saat pesanan dibuat.`"
    confirm-label="Ya, batalkan pesanan"
    cancel-label="Kembali"
    variant="danger"
    @confirm="confirmCancel"
    @cancel="cancelCancel"
  />
</template>
