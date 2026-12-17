<script setup>
import { computed } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowRight, CircleCheck, Home, MessageCircle } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { buildOrderWhatsAppUrl } from '@/composables/useWhatsApp'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** Objek pesanan hasil `orderStore.createOrder()`. */
  order: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue'])

const router = useRouter()

const whatsappUrl = computed(() => {
  if (!props.order) return null
  return buildOrderWhatsAppUrl(props.order)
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
    size="md"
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
          Pesanan Anda sudah tercatat di aplikasi.
        </p>
      </div>

      <dl
        class="mt-5 divide-y divide-line rounded-2xl border border-line bg-surface px-4 text-sm"
        data-testid="success-details"
      >
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">ID Pesanan</dt>
          <dd class="font-extrabold text-ink" data-testid="success-order-id">{{ order.id }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Nama pemesan</dt>
          <dd class="font-semibold text-ink">{{ order.customerName }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Jumlah item</dt>
          <dd class="font-semibold text-ink tabular-nums">
            {{ order.items.reduce((sum, item) => sum + item.qty, 0) }} barang
          </dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Total</dt>
          <dd class="font-extrabold text-ink tabular-nums" data-testid="success-total">
            {{ formatRupiah(order.total) }}
          </dd>
        </div>
        <div class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Status</dt>
          <dd><StatusBadge :status="order.status" /></dd>
        </div>
        <div v-if="order.pickupTime" class="flex items-center justify-between gap-3 py-3">
          <dt class="text-muted">Waktu ambil</dt>
          <dd class="text-right font-semibold text-ink">{{ order.pickupTime }}</dd>
        </div>
      </dl>

      <p class="mt-4 text-xs leading-relaxed text-muted">
        Data pesanan disimpan di penyimpanan lokal browser sebagai demonstrasi frontend. Pesanan
        belum dikirim ke server atau admin toko; admin dapat melihat dan memprosesnya melalui panel
        admin di perangkat yang sama.
      </p>

      <p
        v-if="!whatsappUrl"
        class="mt-3 rounded-xl bg-mint-100 px-3 py-2.5 text-xs leading-relaxed text-forest-700"
        data-testid="wa-not-configured"
      >
        Nomor WhatsApp toko belum dikonfigurasi, jadi konfirmasi lewat WhatsApp belum tersedia.
        Simpan ID pesanan ini untuk ditunjukkan saat pengambilan.
      </p>

      <a
        v-if="whatsappUrl"
        :href="whatsappUrl"
        target="_blank"
        rel="noopener"
        class="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-forest-700 px-4 text-sm font-bold text-white transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        data-testid="success-wa-link"
      >
        <MessageCircle class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        Kirim Ringkasan ke WhatsApp
      </a>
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
