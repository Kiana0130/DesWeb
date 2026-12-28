<script setup>
import { computed } from 'vue'
import FormField from '@/components/common/FormField.vue'
import { useStoreProfileStore } from '@/stores/storeProfile'

defineProps({
  customerName: { type: String, default: '' },
  customerPhone: { type: String, default: '' },
  pickupTime: { type: String, default: '' },
  note: { type: String, default: '' },
  errors: { type: Object, default: () => ({}) },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits([
  'update:customerName',
  'update:customerPhone',
  'update:pickupTime',
  'update:note',
])

const storeProfileStore = useStoreProfileStore()

const pickupHint = computed(() =>
  storeProfileStore.profile.openingHours
    ? `Jam buka toko: ${storeProfileStore.profile.openingHours} (${storeProfileStore.timezone}).`
    : 'Tulis perkiraan waktu pengambilan, mis. Hari ini, 16.00 WITA.',
)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:bg-surface disabled:text-muted'
</script>

<template>
  <div class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
    <h2 class="text-base font-extrabold tracking-tight text-ink sm:text-lg">Data Pemesanan</h2>
    <p class="mt-1 text-xs text-muted">Kolom bertanda * wajib diisi.</p>

    <form class="mt-4 grid gap-4 sm:grid-cols-2" novalidate @submit.prevent>
      <FormField
        id="checkout-name"
        label="Nama lengkap"
        :error="errors.customerName || ''"
        required
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="checkout-name"
            :value="customerName"
            type="text"
            name="customerName"
            autocomplete="name"
            :disabled="disabled"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="Contoh: Rina Putri"
            :class="inputClass"
            @input="emit('update:customerName', $event.target.value)"
          />
        </template>
      </FormField>

      <FormField
        id="checkout-phone"
        label="No. WhatsApp / Telepon"
        :error="errors.customerPhone || ''"
        hint="Untuk konfirmasi pesanan. Contoh: 081200001234"
        required
      >
        <template #default="{ describedBy, invalid }">
          <input
            id="checkout-phone"
            :value="customerPhone"
            type="tel"
            name="customerPhone"
            inputmode="tel"
            autocomplete="tel"
            :disabled="disabled"
            :aria-describedby="describedBy"
            :aria-invalid="invalid ? 'true' : undefined"
            placeholder="0812-0000-1234"
            :class="inputClass"
            @input="emit('update:customerPhone', $event.target.value)"
          />
        </template>
      </FormField>

      <FormField
        id="checkout-pickup"
        label="Waktu Ambil (opsional)"
        :error="errors.pickupTime || ''"
        :hint="pickupHint"
        class="sm:col-span-2"
      >
        <template #default="{ describedBy }">
          <input
            id="checkout-pickup"
            :value="pickupTime"
            type="text"
            name="pickupTime"
            :disabled="disabled"
            :aria-describedby="describedBy"
            placeholder="Contoh: Hari ini, 16.00 WITA"
            :class="inputClass"
            @input="emit('update:pickupTime', $event.target.value)"
          />
        </template>
      </FormField>

      <FormField
        id="checkout-note"
        label="Catatan (opsional)"
        :error="errors.note || ''"
        class="sm:col-span-2"
      >
        <template #default="{ describedBy }">
          <textarea
            id="checkout-note"
            :value="note"
            name="note"
            rows="3"
            :disabled="disabled"
            :aria-describedby="describedBy"
            placeholder="Contoh: Mohon disiapkan setelah pukul 16.00 WITA."
            :class="[inputClass, 'h-auto resize-y py-2.5 leading-relaxed']"
            @input="emit('update:note', $event.target.value)"
          />
        </template>
      </FormField>
    </form>

    <p class="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
      <span class="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />
      Pesanan diambil langsung di toko {{ storeProfileStore.storeName }}. Data kontak digunakan
      untuk konfirmasi kesiapan barang.
    </p>
  </div>
</template>
