<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowRight, CircleAlert, RefreshCw, ShoppingCart } from '@lucide/vue'

import { mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import Breadcrumb from '@/components/customer/Breadcrumb.vue'
import CheckoutForm from '@/components/customer/CheckoutForm.vue'
import OrderSuccessModal from '@/components/customer/OrderSuccessModal.vue'
import OrderSummary from '@/components/customer/OrderSummary.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { useCartStore } from '@/stores/cart'
import { useStoreProfileStore } from '@/stores/storeProfile'

const router = useRouter()
const cartStore = useCartStore()
const storeProfileStore = useStoreProfileStore()
const toast = useToast()

const form = reactive({
  customerName: '',
  customerPhone: '',
  pickupTime: '',
  note: '',
})
const errors = reactive({
  customerName: '',
  customerPhone: '',
  pickupTime: '',
  note: '',
})

const submitting = ref(false)
const successOpen = ref(false)
const successOrderResult = ref(null)
const submitError = ref('')

const breadcrumbItems = [
  { label: 'Beranda', to: '/' },
  { label: 'Keranjang', to: '/keranjang' },
  { label: 'Pemesanan' },
]

const hasUnavailable = computed(() => cartStore.unavailableLines.length > 0)
const canSubmit = computed(
  () =>
    !cartStore.isEmpty &&
    !hasUnavailable.value &&
    !cartStore.syncing &&
    !cartStore.syncError &&
    !submitting.value,
)
const showRecap = computed(
  () => Boolean(successOrderResult.value?.order) && cartStore.isEmpty && !successOpen.value,
)

const PHONE_ALLOWED = /^[0-9+\-().\s]+$/

onMounted(() => {
  storeProfileStore.fetchProfile()
  if (!cartStore.isEmpty) {
    cartStore.syncAndValidateCart()
  }
})

function validatePhone(raw) {
  const value = String(raw ?? '').trim()
  if (!value) return 'Nomor telepon wajib diisi.'
  if (!PHONE_ALLOWED.test(value))
    return 'Nomor telepon hanya boleh berisi angka dan tanda +, -, spasi, atau kurung.'
  const digits = value.replace(/\D/g, '')
  if (digits.length < 6) return 'Nomor telepon terlalu pendek. Contoh: 0812-0000-1234.'
  if (digits.length > 32) return 'Nomor telepon terlalu panjang.'
  return ''
}

function validateForm() {
  errors.customerName = form.customerName.trim() ? '' : 'Nama pemesan wajib diisi.'
  if (!errors.customerName && form.customerName.trim().length > 120) {
    errors.customerName = 'Nama pemesan maksimal 120 karakter.'
  }
  errors.customerPhone = validatePhone(form.customerPhone)
  errors.pickupTime = form.pickupTime.length > 120 ? 'Waktu ambil maksimal 120 karakter.' : ''
  errors.note = form.note.length > 1000 ? 'Catatan maksimal 1000 karakter.' : ''
  return !errors.customerName && !errors.customerPhone && !errors.pickupTime && !errors.note
}

function clearFieldError(field) {
  if (errors[field]) errors[field] = ''
}

function clearAllErrors() {
  errors.customerName = ''
  errors.customerPhone = ''
  errors.pickupTime = ''
  errors.note = ''
}

async function handleSubmit() {
  if (submitting.value) return

  if (cartStore.isEmpty) {
    toast.error('Keranjang kosong', 'Tambahkan produk sebelum membuat pesanan.')
    return
  }

  if (!validateForm()) {
    toast.error('Formulir belum lengkap', 'Periksa kembali data pemesanan yang ditandai.')
    return
  }

  submitting.value = true
  submitError.value = ''

  try {
    // Validasi ulang harga & stok terkini dari server sebelum mengirim pesanan
    const validation = await cartStore.syncAndValidateCart()
    if (!validation.ok) {
      submitError.value = validation.message || 'Gagal memvalidasi ketersediaan ke server.'
      toast.error('Validasi gagal', submitError.value)
      return
    }
    if (!validation.valid) {
      submitError.value =
        'Stok atau ketersediaan sebagian item berubah di server. Periksa kembali keranjang Anda.'
      toast.error('Keranjang perlu diperbaiki', submitError.value)
      return
    }
    if (validation.hasPriceChanges) {
      cartStore.acknowledgePriceChanges()
      submitError.value =
        'Harga beberapa produk baru saja diperbarui di server. Ringkasan sudah disesuaikan — tekan "Buat Pesanan" lagi jika Anda setuju.'
      toast.warning('Harga diperbarui', submitError.value)
      return
    }

    const result = await cartStore.submitWebOrder({
      customerName: form.customerName,
      customerPhone: form.customerPhone,
      pickupTimeNote: form.pickupTime,
      customerNote: form.note,
    })

    successOrderResult.value = result
    form.customerName = ''
    form.customerPhone = ''
    form.pickupTime = ''
    form.note = ''
    clearAllErrors()
    successOpen.value = true
    toast.success(
      'Pesanan berhasil dibuat',
      `Nomor pesanan ${result.order.orderNumber} tercatat di sistem toko.`,
    )
  } catch (err) {
    submitError.value = mapApiErrorMessage(err, 'Pesanan belum berhasil dibuat. Silakan coba lagi.')
    toast.error('Pesanan gagal dibuat', submitError.value)
  } finally {
    submitting.value = false
  }
}

function openRecap() {
  if (successOrderResult.value) successOpen.value = true
}

function goCatalog() {
  router.push('/katalog')
}
</script>

<template>
  <div class="pb-6">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <Breadcrumb :items="breadcrumbItems" />

      <div class="mt-5 max-w-2xl">
        <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
          Tinggal selangkah lagi
        </p>
        <h1 class="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Pemesanan</h1>
        <p class="mt-2 text-sm leading-relaxed text-muted sm:text-base">
          Isi data pemesan, periksa ringkasan harga dan satuan terbaru, lalu kirim pesanan untuk
          diambil di toko.
        </p>
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
      <!-- Ringkasan setelah pesanan berhasil dan modal ditutup -->
      <div
        v-if="showRecap"
        class="mx-auto max-w-xl rounded-card border border-line bg-white p-6 text-center shadow-card sm:p-8"
        data-testid="success-recap"
      >
        <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
          Pesanan tercatat
        </p>
        <h2 class="mt-2 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
          Pesanan <span class="font-mono">{{ successOrderResult.order.orderNumber }}</span> berhasil
          dibuat
        </h2>
        <p class="mt-2 text-sm leading-relaxed text-muted">
          Total {{ formatRupiah(successOrderResult.order.totalAmount) }} untuk
          {{ successOrderResult.order.customerName }}. Status awal: <strong>Pesanan Baru</strong>
          (Belum Dibayar).
        </p>
        <div class="mt-5 flex flex-col justify-center gap-2.5 sm:flex-row">
          <BaseButton variant="outline" @click="openRecap">Lihat Konfirmasi</BaseButton>
          <BaseButton @click="goCatalog">Lihat Katalog</BaseButton>
        </div>
        <RouterLink
          to="/"
          class="mt-3 inline-flex text-sm font-semibold text-forest-700 hover:text-brand-600"
        >
          Kembali ke Beranda
        </RouterLink>
      </div>

      <!-- Keranjang kosong -->
      <EmptyState
        v-else-if="cartStore.isEmpty"
        title="Keranjang masih kosong"
        description="Belum ada produk untuk dipesan. Tambahkan produk dari katalog terlebih dahulu."
        :icon="ShoppingCart"
        data-testid="checkout-empty"
      >
        <template #action>
          <RouterLink
            to="/katalog"
            class="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            Lihat Katalog
            <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </RouterLink>
          <RouterLink
            to="/keranjang"
            class="inline-flex h-11 items-center justify-center rounded-xl border border-line bg-white px-5 text-sm font-semibold text-ink-soft transition-colors hover:bg-mint-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            Buka Keranjang
          </RouterLink>
        </template>
      </EmptyState>

      <!-- Formulir + ringkasan -->
      <div v-else class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
        <div class="flex flex-col gap-4">
          <InfoBanner
            v-if="cartStore.syncError"
            variant="error"
            title="Gagal memvalidasi keranjang"
            :description="cartStore.syncError"
          >
            <BaseButton
              class="mt-2"
              variant="outline"
              size="sm"
              @click="cartStore.syncAndValidateCart()"
            >
              <template #icon-left>
                <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              </template>
              Validasi ulang
            </BaseButton>
          </InfoBanner>

          <InfoBanner
            v-if="hasUnavailable"
            variant="error"
            title="Keranjang perlu diperbaiki"
            description="Ada item yang tidak tersedia atau melebihi stok. Perbaiki di halaman keranjang sebelum membuat pesanan."
            data-testid="checkout-unavailable"
          >
            <RouterLink
              to="/keranjang"
              class="mt-2 inline-flex text-xs font-bold text-rose-700 underline underline-offset-2"
            >
              Perbaiki keranjang
            </RouterLink>
          </InfoBanner>

          <InfoBanner
            v-if="submitError"
            variant="error"
            title="Pesanan belum berhasil dibuat"
            :description="submitError"
            dismissible
            data-testid="checkout-submit-error"
          />

          <CheckoutForm
            v-model:customer-name="form.customerName"
            v-model:customer-phone="form.customerPhone"
            v-model:pickup-time="form.pickupTime"
            v-model:note="form.note"
            :errors="errors"
            :disabled="submitting"
            @update:customer-name="clearFieldError('customerName')"
            @update:customer-phone="clearFieldError('customerPhone')"
          />

          <InfoBanner
            variant="info"
            title="Pengambilan di Toko & Validasi Server"
            :description="`Pesanan dikirim langsung ke sistem ${storeProfileStore.storeName}. Pesanan dimulai dengan status Baru (Belum Dibayar) dan stok akan dicadangkan setelah pemilik toko mengonfirmasi pemrosesan.`"
          />
        </div>

        <div class="flex flex-col gap-4 lg:sticky lg:top-24">
          <OrderSummary />

          <div class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
            <BaseButton
              size="lg"
              block
              :disabled="!canSubmit"
              :loading="submitting"
              data-testid="submit-order"
              @click="handleSubmit"
            >
              <template #icon-left>
                <ArrowRight class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
              </template>
              {{ submitting ? 'Mengirim Pesanan…' : 'Buat Pesanan' }}
            </BaseButton>

            <p v-if="hasUnavailable" class="mt-3 flex items-start gap-2 text-xs text-rose-600">
              <CircleAlert class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
              Perbaiki item bermasalah di keranjang agar pesanan bisa dibuat.
            </p>
            <p v-else class="mt-3 text-xs leading-relaxed text-muted">
              Permintaan dilindungi idempotency key otomatis sehingga klik ulang saat koneksi
              lambat tidak membuat pesanan ganda.
            </p>
          </div>
        </div>
      </div>
    </section>

    <OrderSuccessModal v-model="successOpen" :order-result="successOrderResult" />
  </div>
</template>
