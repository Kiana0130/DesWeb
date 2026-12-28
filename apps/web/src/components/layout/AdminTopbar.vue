<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LogOut, Menu } from '@lucide/vue'

import BaseButton from '@/components/common/BaseButton.vue'
import { useToast } from '@/composables/useToast'
import { useAuthStore } from '@/stores/auth'
import { useStoreProfileStore } from '@/stores/storeProfile'

const emit = defineEmits(['open-menu'])

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const storeProfileStore = useStoreProfileStore()
const toast = useToast()

const loggingOut = ref(false)

const pageTitle = computed(() => route.meta?.title || 'Admin')
const adminName = computed(() => authStore.adminUser?.name || 'Owner')
const adminRole = computed(() => authStore.adminUser?.role || 'OWNER')
const adminInitial = computed(() => adminName.value.trim().charAt(0).toUpperCase() || 'O')

async function handleLogout() {
  if (loggingOut.value) return
  loggingOut.value = true
  await authStore.logout()
  loggingOut.value = false
  toast.success('Berhasil keluar', 'Sesi admin telah diakhiri.')
  router.replace('/admin/login')
}
</script>

<template>
  <header class="sticky top-0 z-30 border-b border-line bg-white">
    <div class="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
      <div class="flex min-w-0 items-center gap-3">
        <button
          type="button"
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink transition-colors hover:bg-mint-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 lg:hidden"
          aria-label="Buka menu admin"
          data-testid="admin-menu-toggle"
          @click="emit('open-menu')"
        >
          <Menu class="h-5 w-5" :stroke-width="1.9" aria-hidden="true" />
        </button>

        <nav class="min-w-0" aria-label="Breadcrumb">
          <ol class="flex items-center gap-2 text-xs text-muted sm:text-sm" role="list">
            <li class="hidden sm:block">{{ storeProfileStore.storeName }}</li>
            <li class="hidden sm:block" aria-hidden="true">/</li>
            <li class="hidden sm:block">Admin</li>
            <li class="hidden sm:block" aria-hidden="true">/</li>
            <li class="truncate font-semibold text-ink-soft" aria-current="page">
              {{ pageTitle }}
            </li>
          </ol>
        </nav>
      </div>

      <div class="flex shrink-0 items-center gap-2 sm:gap-3">
        <div class="hidden items-center gap-2.5 sm:flex">
          <span
            class="flex h-9 w-9 items-center justify-center rounded-full bg-mint-100 text-sm font-extrabold text-forest-700"
            aria-hidden="true"
          >
            {{ adminInitial }}
          </span>
          <div class="leading-tight">
            <p class="text-sm font-bold text-ink">{{ adminName }}</p>
            <p class="text-[11px] font-semibold tracking-wide text-muted uppercase">
              {{ adminRole }}
            </p>
          </div>
        </div>

        <BaseButton
          variant="outline"
          size="md"
          :loading="loggingOut"
          data-testid="admin-logout"
          @click="handleLogout"
        >
          <template #icon-left>
            <LogOut class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
          </template>
          <span class="hidden sm:inline">Logout</span>
          <span class="sm:hidden">Keluar</span>
        </BaseButton>
      </div>
    </div>
  </header>
</template>
