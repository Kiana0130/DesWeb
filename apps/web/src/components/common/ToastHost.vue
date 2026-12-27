<script setup>
import { onBeforeUnmount } from 'vue'
import { CircleCheck, CircleX, Info, TriangleAlert, X } from '@lucide/vue'

import { useToast } from '@/composables/useToast'

const { toasts, dismiss, disposeToasts } = useToast()

const STYLES = {
  success: {
    wrap: 'bg-brand-50 text-brand-800 ring-brand-200',
    glyph: 'text-brand-600',
    icon: CircleCheck,
  },
  error: { wrap: 'bg-rose-50 text-rose-700 ring-rose-200', glyph: 'text-rose-600', icon: CircleX },
  warning: {
    wrap: 'bg-cream-100 text-amber-800 ring-cream-300',
    glyph: 'text-amber-600',
    icon: TriangleAlert,
  },
  info: { wrap: 'bg-mint-100 text-forest-700 ring-mint-300', glyph: 'text-brand-600', icon: Info },
}

function styleFor(type) {
  return STYLES[type] ?? STYLES.info
}

onBeforeUnmount(() => {
  disposeToasts()
})
</script>

<template>
  <Teleport to="body">
    <div
      class="pointer-events-none fixed inset-x-4 bottom-4 z-[70] flex flex-col items-end gap-2.5 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-full sm:max-w-sm"
      role="region"
      aria-label="Notifikasi"
      aria-live="polite"
    >
      <TransitionGroup name="toast">
        <div
          v-for="toast in toasts"
          :key="toast.id"
          class="pointer-events-auto flex w-full items-start gap-3 rounded-2xl px-4 py-3 shadow-card-hover ring-1 ring-inset"
          :class="styleFor(toast.type).wrap"
          role="status"
        >
          <component
            :is="styleFor(toast.type).icon"
            class="mt-0.5 h-5 w-5 shrink-0"
            :class="styleFor(toast.type).glyph"
            :stroke-width="1.8"
            aria-hidden="true"
          />

          <div class="min-w-0 flex-1 text-sm">
            <p v-if="toast.title" class="font-bold leading-snug">{{ toast.title }}</p>
            <p
              v-if="toast.message"
              class="leading-relaxed"
              :class="toast.title ? 'mt-0.5 opacity-90' : ''"
            >
              {{ toast.message }}
            </p>
          </div>

          <button
            type="button"
            class="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            aria-label="Tutup notifikasi"
            @click="dismiss(toast.id)"
          >
            <X class="h-4 w-4" :stroke-width="2" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

.toast-move {
  transition: transform 180ms ease;
}
</style>
