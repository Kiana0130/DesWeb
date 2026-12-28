<script setup>
import { computed, reactive, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { LogIn, ShieldCheck } from '@lucide/vue'

import AppLogo from '@/components/common/AppLogo.vue'
import BaseButton from '@/components/common/BaseButton.vue'
import FormField from '@/components/common/FormField.vue'
import ToastHost from '@/components/common/ToastHost.vue'
import { useToast } from '@/composables/useToast'
import { useAuthStore } from '@/stores/auth'
import { useStoreProfileStore } from '@/stores/storeProfile'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const storeProfileStore = useStoreProfileStore()
const toast = useToast()

const form = reactive({ username: '', password: '' })
const errors = reactive({ username: '', password: '' })
const authError = ref('')
const loading = ref(false)

const sessionExpiredNotice = computed(() => route.query.expired === '1')
const displayError = computed(() => authError.value || authStore.forbiddenNotice)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:bg-surface disabled:text-muted'

function validate() {
  errors.username = form.username.trim() ? '' : 'Username wajib diisi.'
  errors.password = form.password ? '' : 'Password wajib diisi.'
  return !errors.username && !errors.password
}

async function handleSubmit() {
  if (loading.value) return

  authError.value = ''
  if (!validate()) return

  loading.value = true
  const result = await authStore.login(form.username, form.password)
  loading.value = false

  if (!result.success) {
    authError.value = result.message || 'Username atau password salah.'
    toast.error('Login gagal', authError.value)
    return
  }

  form.password = ''
  toast.success('Berhasil masuk', `Selamat datang, ${result.adminUser.name}.`)

  const redirectTarget =
    typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/admin')
      ? route.query.redirect
      : '/admin/dashboard'
  router.replace(redirectTarget)
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-mint-50 lg:flex-row">
    <!-- Panel branding desktop -->
    <aside
      class="relative hidden overflow-hidden bg-forest-700 p-10 text-white lg:flex lg:w-[44%] lg:flex-col lg:justify-between lg:p-12"
      aria-label="Tentang panel admin"
    >
      <div
        class="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-forest-600/60"
        aria-hidden="true"
      />
      <div
        class="pointer-events-none absolute -bottom-28 -left-20 h-72 w-72 rounded-full bg-forest-500/40"
        aria-hidden="true"
      />

      <div class="relative flex flex-col gap-3">
        <AppLogo to="/" size="md" variant="light" :show-tagline="true" />
        <span class="text-[11px] font-semibold tracking-[0.16em] text-mint-200 uppercase">
          Panel Admin Owner
        </span>
      </div>

      <div class="relative max-w-md">
        <p class="text-3xl leading-tight font-extrabold tracking-tight xl:text-4xl">
          Kelola toko lebih praktis dan teratur.
        </p>
        <p class="mt-4 text-sm leading-relaxed text-mint-100 sm:text-base">
          Masuk dengan akun Owner untuk mengelola katalog multi-satuan, stok, pembelian, pesanan
          website, pembayaran, kasir, dan perangkat POS.
        </p>
      </div>

      <p class="relative flex items-center gap-2 text-xs text-mint-200">
        <ShieldCheck class="h-4 w-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        Autentikasi terhubung ke server · Khusus akun Owner.
      </p>
    </aside>

    <!-- Panel form -->
    <main class="flex flex-1 flex-col">
      <div class="flex items-center px-4 pt-5 sm:px-6 lg:hidden">
        <AppLogo to="/" size="md" />
      </div>

      <div class="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div
          class="w-full max-w-md rounded-panel border border-line bg-white p-6 shadow-card sm:p-8"
        >
          <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
            Panel Operasional
          </p>
          <h1 class="mt-2 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            Login Admin Owner
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Masuk menggunakan akun Owner {{ storeProfileStore.storeName }}. Akun kasir menggunakan
            aplikasi POS Android.
          </p>

          <p
            v-if="sessionExpiredNotice && !displayError"
            class="mt-4 rounded-xl bg-cream-100 px-3 py-2.5 text-xs font-medium text-amber-800"
            role="status"
            data-testid="session-expired-notice"
          >
            Sesi login Anda telah berakhir. Silakan masuk kembali.
          </p>

          <form class="mt-6 flex flex-col gap-4" novalidate @submit.prevent="handleSubmit">
            <FormField id="admin-username" label="Username" :error="errors.username" required>
              <template #default="{ describedBy, invalid }">
                <input
                  id="admin-username"
                  v-model="form.username"
                  type="text"
                  name="username"
                  autocomplete="username"
                  :disabled="loading"
                  :aria-describedby="describedBy"
                  :aria-invalid="invalid ? 'true' : undefined"
                  placeholder="Masukkan username Owner"
                  :class="inputClass"
                />
              </template>
            </FormField>

            <FormField id="admin-password" label="Password" :error="errors.password" required>
              <template #default="{ describedBy, invalid }">
                <input
                  id="admin-password"
                  v-model="form.password"
                  type="password"
                  name="password"
                  autocomplete="current-password"
                  :disabled="loading"
                  :aria-describedby="describedBy"
                  :aria-invalid="invalid ? 'true' : undefined"
                  placeholder="Masukkan password"
                  :class="inputClass"
                />
              </template>
            </FormField>

            <p
              v-if="displayError"
              class="rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700"
              role="alert"
              data-testid="login-error"
            >
              {{ displayError }}
            </p>

            <BaseButton
              type="submit"
              size="lg"
              block
              :loading="loading"
              data-testid="admin-login-submit"
            >
              <template #icon-left>
                <LogIn class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
              </template>
              Masuk ke Dashboard
            </BaseButton>
          </form>

          <p class="mt-5 text-center text-xs leading-relaxed text-muted">
            Akses dilindungi autentikasi server. Pendaftaran akun Owner baru tidak tersedia secara
            publik.
          </p>
        </div>
      </div>

      <div class="px-4 pb-6 text-center">
        <RouterLink
          to="/"
          class="rounded text-sm font-semibold text-forest-700 transition-colors hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          ← Kembali ke toko
        </RouterLink>
      </div>
    </main>

    <ToastHost />
  </div>
</template>
