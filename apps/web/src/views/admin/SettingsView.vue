<script setup>
import { onMounted, reactive, ref } from 'vue'
import { KeyRound, RefreshCw, Save, ShieldCheck } from '@lucide/vue'

import { adminApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import { useToast } from '@/composables/useToast'
import { useAuthStore } from '@/stores/auth'
import { useStoreProfileStore } from '@/stores/storeProfile'

const toast = useToast()
const authStore = useAuthStore()
const storeProfileStore = useStoreProfileStore()

const loading = ref(true)
const error = ref('')
const savingSettings = ref(false)

const settingsForm = reactive({
  storeName: '',
  address: '',
  phone: '',
  whatsapp: '',
  openingHours: '',
  mapUrl: '',
  mapEmbedUrl: '',
  receiptHeader: '',
  receiptFooter: '',
  maxActivePosDevices: 5,
  maxCashierDiscountPct: '5.00',
  timezone: 'Asia/Makassar',
})

// Owner PIN 6 digit form (never stored in LocalStorage, cleared immediately after submit)
const pinForm = reactive({
  currentPassword: '',
  pin: '',
  confirmPin: '',
})
const savingPin = ref(false)
const pinError = ref('')
const pinSavedSuccess = ref(false)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

async function loadSettings() {
  loading.value = true
  error.value = ''
  try {
    const res = await adminApi.getSettings()
    const d = res.data ?? {}
    settingsForm.storeName = d.storeName ?? ''
    settingsForm.address = d.address ?? ''
    settingsForm.phone = d.phone ?? ''
    settingsForm.whatsapp = d.whatsapp ?? ''
    settingsForm.openingHours = d.openingHours ?? ''
    settingsForm.mapUrl = d.mapUrl ?? ''
    settingsForm.mapEmbedUrl = d.mapEmbedUrl ?? ''
    settingsForm.receiptHeader = d.receiptHeader ?? ''
    settingsForm.receiptFooter = d.receiptFooter ?? ''
    settingsForm.maxActivePosDevices = Number(d.maxActivePosDevices) || 5
    settingsForm.maxCashierDiscountPct = String(d.maxCashierDiscountPct ?? '5.00')
    settingsForm.timezone = d.timezone ?? 'Asia/Makassar'
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat pengaturan toko.')
  } finally {
    loading.value = false
  }
}

async function handleSaveSettings() {
  if (savingSettings.value) return
  if (!settingsForm.storeName.trim()) {
    toast.error('Nama toko wajib diisi', 'Isi nama resmi toko terlebih dahulu.')
    return
  }

  const discountStr = String(settingsForm.maxCashierDiscountPct ?? '').trim()
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(discountStr) || Number(discountStr) > 100) {
    toast.error('Batas diskon tidak valid', 'Masukkan persentase antara 0.00 sampai 100.00.')
    return
  }

  savingSettings.value = true
  try {
    const res = await adminApi.updateSettings({
      storeName: settingsForm.storeName.trim(),
      address: settingsForm.address.trim() || null,
      phone: settingsForm.phone.trim() || null,
      whatsapp: settingsForm.whatsapp.trim() || null,
      openingHours: settingsForm.openingHours.trim() || null,
      mapUrl: settingsForm.mapUrl.trim() || null,
      mapEmbedUrl: settingsForm.mapEmbedUrl.trim() || null,
      receiptHeader: settingsForm.receiptHeader.trim() || null,
      receiptFooter: settingsForm.receiptFooter.trim() || null,
      maxActivePosDevices: Math.max(1, Math.trunc(Number(settingsForm.maxActivePosDevices) || 5)),
      maxCashierDiscountPct: Number(discountStr).toFixed(2),
    })
    storeProfileStore.applySettingsUpdate(res.data)
    toast.success('Pengaturan disimpan', 'Profil toko dan kebijakan operasional berhasil diperbarui.')
  } catch (err) {
    toast.error('Gagal menyimpan pengaturan', mapApiErrorMessage(err))
  } finally {
    savingSettings.value = false
  }
}

async function handleSaveOwnerPin() {
  if (savingPin.value) return
  pinError.value = ''
  pinSavedSuccess.value = false

  if (!pinForm.currentPassword) {
    pinError.value = 'Password akun Owner saat ini wajib dimasukkan untuk verifikasi ulang.'
    return
  }
  if (!/^\d{6}$/.test(pinForm.pin)) {
    pinError.value = 'PIN Owner harus terdiri dari tepat 6 digit angka.'
    return
  }
  if (pinForm.pin !== pinForm.confirmPin) {
    pinError.value = 'PIN dan konfirmasi PIN tidak cocok.'
    return
  }

  savingPin.value = true
  try {
    await authStore.setOwnerPin({
      currentPassword: pinForm.currentPassword,
      pin: pinForm.pin,
      confirmPin: pinForm.confirmPin,
    })
    pinSavedSuccess.value = true
    toast.success(
      'PIN Owner diperbarui',
      'PIN 6 digit tersimpan aman di server (Argon2id) dan siap dipakai untuk persetujuan POS.',
    )
  } catch (err) {
    pinError.value = mapApiErrorMessage(err, 'Gagal menyimpan PIN Owner.')
    toast.error('Gagal menyimpan PIN', pinError.value)
  } finally {
    // Selalu kosongkan input sensitif segera setelah request selesai
    pinForm.currentPassword = ''
    pinForm.pin = ''
    pinForm.confirmPin = ''
    savingPin.value = false
  }
}

onMounted(() => {
  loadSettings()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
          Pengaturan Toko & PIN Owner
        </h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Kelola profil resmi website pelanggan, kuota perangkat POS, kebijakan diskon kasir, dan
          PIN persetujuan Owner.
        </p>
      </div>
      <BaseButton variant="outline" size="sm" :loading="loading" @click="loadSettings">
        <template #icon-left>
          <RefreshCw class="h-3.5 w-3.5" />
        </template>
        Muat Ulang
      </BaseButton>
    </header>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat pengaturan" :description="error" />

    <div class="grid items-start gap-6 lg:grid-cols-3">
      <!-- Form Profil Toko & Kebijakan Operasional -->
      <form
        class="space-y-5 rounded-card border border-line bg-white p-5 shadow-card sm:p-6 lg:col-span-2"
        @submit.prevent="handleSaveSettings"
      >
        <h2 class="text-base font-extrabold text-ink">Profil Toko & Operasional</h2>

        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="st-name" label="Nama Toko" required class="sm:col-span-2">
            <input id="st-name" v-model="settingsForm.storeName" type="text" :class="inputClass" />
          </FormField>

          <FormField id="st-address" label="Alamat Toko" class="sm:col-span-2">
            <input
              id="st-address"
              v-model="settingsForm.address"
              type="text"
              placeholder="Kosongkan jika belum dipublikasikan"
              :class="inputClass"
            />
          </FormField>

          <FormField id="st-phone" label="Nomor Telepon">
            <input id="st-phone" v-model="settingsForm.phone" type="text" placeholder="08..." :class="inputClass" />
          </FormField>

          <FormField id="st-wa" label="Nomor WhatsApp Resmi">
            <input
              id="st-wa"
              v-model="settingsForm.whatsapp"
              type="text"
              placeholder="08... (kosongkan jika tidak dipakai)"
              :class="inputClass"
            />
          </FormField>

          <FormField id="st-hours" label="Jam Operasional">
            <input
              id="st-hours"
              v-model="settingsForm.openingHours"
              type="text"
              placeholder="Contoh: 07.00 - 21.00 WITA"
              :class="inputClass"
            />
          </FormField>

          <FormField id="st-tz" label="Zona Waktu Operasional">
            <input id="st-tz" :value="`${settingsForm.timezone} (WITA)`" type="text" disabled :class="inputClass" />
          </FormField>

          <FormField id="st-map" label="Tautan Google Maps (opsional)">
            <input id="st-map" v-model="settingsForm.mapUrl" type="url" placeholder="https://maps.app.goo.gl/..." :class="inputClass" />
          </FormField>

          <FormField id="st-embed" label="URL Embed Google Maps (opsional)">
            <input id="st-embed" v-model="settingsForm.mapEmbedUrl" type="url" placeholder="https://www.google.com/maps/embed?..." :class="inputClass" />
          </FormField>

          <FormField id="st-rhead" label="Header Struk POS (opsional)">
            <input id="st-rhead" v-model="settingsForm.receiptHeader" type="text" :class="inputClass" />
          </FormField>

          <FormField id="st-rfoot" label="Footer Struk POS (opsional)">
            <input id="st-rfoot" v-model="settingsForm.receiptFooter" type="text" :class="inputClass" />
          </FormField>
        </div>

        <hr class="border-line" />

        <h3 class="text-sm font-extrabold text-ink">Kebijakan Perangkat POS & Diskon Kasir (OPEN-03)</h3>

        <div class="grid gap-4 sm:grid-cols-2">
          <FormField
            id="st-maxdev"
            label="Maksimal Perangkat POS Aktif"
            hint="Tidak boleh lebih kecil dari jumlah perangkat ACTIVE saat ini."
            required
          >
            <input
              id="st-maxdev"
              v-model.number="settingsForm.maxActivePosDevices"
              type="number"
              min="1"
              step="1"
              :class="inputClass"
            />
          </FormField>

          <FormField
            id="st-disc"
            label="Batas Diskon Kasir Tanpa Approval (%)"
            hint="Nilai awal 5.00%. Validasi akhir selalu di backend."
            required
          >
            <input
              id="st-disc"
              v-model="settingsForm.maxCashierDiscountPct"
              type="text"
              inputmode="decimal"
              placeholder="5.00"
              :class="inputClass"
            />
          </FormField>
        </div>

        <InfoBanner
          variant="warning"
          title="Aturan Harga Modal (OPEN-03)"
          description="Diskon sampai batas persentase di atas hanya diperbolehkan tanpa persetujuan Owner selama harga akhir berada di atas modal (> modal). Harga akhir yang sama dengan (=) atau di bawah (<) modal SELALU memerlukan persetujuan PIN Owner."
        />

        <div class="flex justify-end">
          <BaseButton type="submit" :loading="savingSettings" data-testid="save-settings">
            <template #icon-left>
              <Save class="h-4 w-4" />
            </template>
            Simpan Pengaturan
          </BaseButton>
        </div>
      </form>

      <!-- Form PIN 6 Digit Owner (OPEN-02) -->
      <section class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
        <div class="flex items-center gap-2">
          <KeyRound class="h-5 w-5 text-forest-700" aria-hidden="true" />
          <h2 class="text-base font-extrabold text-ink">PIN Persetujuan Owner (6 Digit)</h2>
        </div>

        <p class="mt-2 text-xs leading-relaxed text-muted">
          Digunakan di perangkat POS saat kasir mengajukan diskon di atas batas atau harga sama
          dengan / di bawah modal. PIN disimpan sebagai hash Argon2id di server dan tidak pernah
          ditampilkan kembali atau disimpan di browser.
        </p>

        <p
          v-if="pinSavedSuccess"
          class="mt-3 flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800"
          role="status"
          data-testid="owner-pin-saved"
        >
          <ShieldCheck class="h-4 w-4 shrink-0" />
          PIN Owner berhasil diatur di server.
        </p>

        <form class="mt-4 space-y-3" @submit.prevent="handleSaveOwnerPin">
          <FormField id="pin-curr-pass" label="Password Owner Saat Ini" required>
            <input
              id="pin-curr-pass"
              v-model="pinForm.currentPassword"
              type="password"
              autocomplete="current-password"
              placeholder="Verifikasi password Owner"
              :class="inputClass"
            />
          </FormField>

          <FormField id="pin-new" label="PIN Baru (tepat 6 digit angka)" required>
            <input
              id="pin-new"
              v-model="pinForm.pin"
              type="password"
              inputmode="numeric"
              maxlength="6"
              autocomplete="off"
              placeholder="••••••"
              :class="[inputClass, 'font-mono tracking-widest']"
            />
          </FormField>

          <FormField id="pin-confirm" label="Konfirmasi PIN (6 digit)" required>
            <input
              id="pin-confirm"
              v-model="pinForm.confirmPin"
              type="password"
              inputmode="numeric"
              maxlength="6"
              autocomplete="off"
              placeholder="••••••"
              :class="[inputClass, 'font-mono tracking-widest']"
            />
          </FormField>

          <p v-if="pinError" class="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
            {{ pinError }}
          </p>

          <BaseButton type="submit" :loading="savingPin" block data-testid="save-owner-pin">
            Simpan PIN Owner
          </BaseButton>
        </form>
      </section>
    </div>
  </div>
</template>
