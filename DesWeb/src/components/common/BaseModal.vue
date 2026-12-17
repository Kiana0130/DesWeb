<script setup>
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { X } from '@lucide/vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  size: {
    type: String,
    default: 'md',
    validator: (value) => ['sm', 'md', 'lg', 'xl'].includes(value),
  },
  closable: { type: Boolean, default: true },
  closeOnBackdrop: { type: Boolean, default: true },
  closeOnEscape: { type: Boolean, default: true },
})

const emit = defineEmits(['update:modelValue', 'close'])

const panelRef = ref(null)
const titleId = `dialog-title-${useId()}`
let previousOverflow = ''
let previousActive = null
let isLocked = false

const sizeClasses = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function close() {
  if (!props.closable) return
  emit('update:modelValue', false)
  emit('close')
}

function onBackdrop() {
  if (props.closeOnBackdrop) close()
}

function lockScroll() {
  if (typeof document === 'undefined' || isLocked) return
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  isLocked = true
}

function unlockScroll() {
  if (typeof document === 'undefined' || !isLocked) return
  document.body.style.overflow = previousOverflow
  isLocked = false
}

function focusables() {
  if (!panelRef.value) return []
  return [...panelRef.value.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
    (element) => element.offsetParent !== null || element === document.activeElement,
  )
}

function onKeydown(event) {
  if (event.key === 'Escape' && props.closeOnEscape) {
    event.stopPropagation()
    close()
    return
  }

  if (event.key !== 'Tab' || !panelRef.value) return
  const items = focusables()
  if (items.length === 0) {
    event.preventDefault()
    panelRef.value.focus()
    return
  }

  const first = items[0]
  const last = items[items.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(
  () => props.modelValue,
  async (open) => {
    if (typeof document === 'undefined') return

    if (open) {
      previousActive = document.activeElement
      lockScroll()
      document.addEventListener('keydown', onKeydown)
      await nextTick()
      if (panelRef.value) panelRef.value.focus()
    } else {
      unlockScroll()
      document.removeEventListener('keydown', onKeydown)
      if (previousActive && typeof previousActive.focus === 'function') {
        previousActive.focus()
      }
      previousActive = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return
  unlockScroll()
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="modelValue"
        class="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center"
      >
        <div
          class="absolute inset-0 bg-forest-900/50 backdrop-blur-[2px]"
          :aria-hidden="true"
          @click="onBackdrop"
        />

        <div
          ref="panelRef"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="title ? titleId : undefined"
          :aria-label="title ? undefined : 'Dialog'"
          tabindex="-1"
          class="relative z-10 flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-panel bg-white shadow-card-hover outline-none"
          :class="sizeClasses[size]"
        >
          <header
            v-if="title || closable || $slots.header"
            class="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6"
          >
            <slot name="header">
              <h2 :id="titleId" class="text-lg font-extrabold tracking-tight text-ink">
                {{ title }}
              </h2>
            </slot>

            <button
              v-if="closable"
              type="button"
              class="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-mint-50 hover:text-forest-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              aria-label="Tutup dialog"
              @click="close"
            >
              <X class="h-5 w-5" :stroke-width="1.8" />
            </button>
          </header>

          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            <slot />
          </div>

          <footer
            v-if="$slots.footer"
            class="flex flex-wrap items-center justify-end gap-3 border-t border-line bg-surface px-5 py-4 sm:px-6"
          >
            <slot name="footer" />
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
