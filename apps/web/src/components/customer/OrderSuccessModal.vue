<script setup>
import { computed } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowRight, CircleCheck, Home, MessageCircle } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { buildOrderWhatsAppUrl } from '@/composables/useWhatsApp'
import { useStoreProfileStore } from '@/stores/storeProfile'
import { formatDateTimeWita } from '@/utils/date'
import { formatQty } from '@/utils/decimal'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** Respons server `{ order, items }` dari `POST /api/v1/public/web-orders`. */
  orderResult: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue'])

const router = useRouter()
const storeProfileStore = useStoreProfileStore()

const order = computed(() => props.orderResult?.order ?? null)
const items = computed(() => props.orderResult?.items ?? [])

const whatsappUrl = computed(() => {
  if (!props.orderResult || !storeProfileStore.profile.whatsapp) return null
  return buildOrderWhatsAppUrl(
    props.orderResult,
    storeProfileStore.profile.whatsapp,
    storeProfileStore.storeName,
  )
})

function close() {
  emit('update:modelValue', false)
}

function goHome() {
  close()
  router.push('/')
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    title="Pesanan Berhasil Dibuat"
    size="lg"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-if="order">
      <div class="flex flex-col items-center text-center">
        <span
          class="flex h-14 w-14 items-center justify-center rounded-2xl bg-mint-100 text-brand-600 ring-1 ring-mint-200"
          aria-hidden="true"
        >
          <CircleCheck class="h-7 w-7" :stroke-width="1.8" />
        </span>
        <p class="mt-3 text-sm text-muted">Terima kasih, {{ order.customerName }}.</p>
        <p class="mt-1 text-lg font-extrabold tracking-tight text-ink">
          Pesanan Anda telah diterima server toko.
        </p>
      </div>

      <dl
        class="mt-5 divide-y divide-line rounded-2xl border border-line bg-surface px-4 text-sm"
        data-testid="success-details"
      >
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Nomor Pesanan</dt>
          <dd class="font-mono font-extrabold text-ink" data-testid="success-order-number">
            {{ order.orderNumber }}
          </dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Waktu Pesanan</dt>
          <dd class="font-semibold text-ink">{{ formatDateTimeWita(order.createdAt) }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Status Pesanan</dt>
          <dd><StatusBadge :status="order.orderStatus" kind="order" /></dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Status Pembayaran</dt>
          <dd><StatusBadge :status="order.paymentStatus" kind="payment" /></dd>
        </div>
        <div v-if="order.pickupTimeNote" class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Perkiraan Ambil</dt>
          <dd class="text-right font-semibold text-ink">{{ order.pickupTimeNote }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="font-semibold text-ink-soft">Total Pesanan</dt>
          <dd class="text-base font-extrabold text-ink tabular-nums" data-testid="success-total">
            {{ formatRupiah(order.totalAmount) }}
          </dd>
        </div>
      </dl>

      <div class="mt-4">
        <p class="text-xs font-bold tracking-wide text-muted uppercase">Ringkasan Item</p>
        <ul class="mt-2 divide-y divide-line rounded-2xl border border-line bg-white px-4 text-sm">
          <li
            v-for="item in items"
            :key="item.id"
            class="flex items-start justify-between gap-3 py-2.5"
          >
            <div class="min-w-0">
              <p class="font-semibold text-ink">{{ item.productNameSnapshot }}</p>
              <p class="text-xs text-muted">
                {{ formatQty(item.qty) }} {{ item.unitNameSnapshot }} ×
                {{ formatRupiah(item.unitPriceSnapshot) }}
              </p>
            </div>
            <p class="shrink-0 font-bold text-ink tabular-nums">
              {{ formatRupiah(item.lineSubtotal) }}
            </p>
          </li>
        </ul>
      </div>

      <div class="mt-4 rounded-xl bg-mint-50 px-3.5 py-3 text-xs leading-relaxed text-forest-700">
        <p class="font-bold">Informasi Pengambilan</p>
        <p class="mt-1">
          Simpan nomor pesanan <strong class="font-mono">{{ order.orderNumber }}</strong> untuk
          ditunjukkan saat pengambilan di {{ storeProfileStore.storeName }}. Stok baru akan
          dicadangkan ketika pemilik toko mengonfirmasi pesanan ke status <strong>Diproses</strong>.
        </p>
        <p v-if="storeProfileStore.profile.address" class="mt-1">
          Alamat: {{ storeProfileStore.profile.address }}
          <template v-if="storeProfileStore.profile.openingHours">
            · Jam buka: {{ storeProfileStore.profile.openingHours }}
          </template>
        </p>
      </div>

      <a
        v-if="whatsappUrl"
        :href="whatsappUrl"
        target="_blank"
        rel="noopener"
        class="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-forest-700 px-4 text-sm font-bold text-white transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        data-testid="success-wa-link"
      >
        <MessageCircle class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Kirim Ringkasan ke WhatsApp Toko
      </a>
      <p
        v-else
        class="mt-3 text-xs leading-relaxed text-muted"
        data-testid="wa-not-configured"
      >
        Nomor WhatsApp resmi toko belum dikonfigurasi. Anda tetap dapat menunjukkan nomor pesanan di
        atas secara langsung di toko.
      </p>
    </template>

    <template #footer>
      <BaseButton variant="outline" @click="goHome">
        <template #icon-left>
          <Home class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        </template>
        Kembali ke Beranda
      </BaseButton>

      <RouterLink
        to="/katalog"
        class="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        @click="close"
      >
        Lihat Katalog
        <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
      </RouterLink>
    </template>
  </BaseModal>
</template>
