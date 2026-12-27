<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'

import ToastHost from '@/components/common/ToastHost.vue'
import AdminSidebar from '@/components/layout/AdminSidebar.vue'
import AdminTopbar from '@/components/layout/AdminTopbar.vue'

const route = useRoute()
const mobileOpen = ref(false)

function onKeydown(event) {
  if (event.key === 'Escape') mobileOpen.value = false
}

watch(mobileOpen, (open) => {
  if (typeof document === 'undefined') return
  if (open) {
    document.addEventListener('keydown', onKeydown)
    document.body.style.overflow = 'hidden'
  } else {
    document.removeEventListener('keydown', onKeydown)
    document.body.style.overflow = ''
  }
})

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false
  },
)

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return
  document.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <div class="min-h-screen overflow-x-hidden bg-surface">
    <aside class="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block" aria-label="Sidebar admin">
      <AdminSidebar />
    </aside>

    <div class="flex min-h-screen flex-col lg:pl-64">
      <AdminTopbar @open-menu="mobileOpen = true" />

      <main class="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <RouterView />
      </main>
    </div>

    <Teleport to="body">
      <Transition name="admin-drawer">
        <div v-if="mobileOpen" class="fixed inset-0 z-50 lg:hidden">
          <div
            class="absolute inset-0 bg-forest-900/50 backdrop-blur-[2px]"
            aria-hidden="true"
            @click="mobileOpen = false"
          />

          <div class="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-card-hover">
            <AdminSidebar closable @close="mobileOpen = false" @navigate="mobileOpen = false" />
          </div>
        </div>
      </Transition>
    </Teleport>

    <ToastHost />
  </div>
</template>

<style scoped>
.admin-drawer-enter-active,
.admin-drawer-leave-active {
  transition: opacity 160ms ease;
}

.admin-drawer-enter-active > :last-child,
.admin-drawer-leave-active > :last-child {
  transition: transform 180ms ease;
}

.admin-drawer-enter-from,
.admin-drawer-leave-to {
  opacity: 0;
}

.admin-drawer-enter-from > :last-child,
.admin-drawer-leave-to > :last-child {
  transform: translateX(-100%);
}
</style>
