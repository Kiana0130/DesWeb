<script setup>
import { computed, ref, watch } from 'vue'
import { CircleCheck, CircleX, Info, TriangleAlert, X } from '@lucide/vue'

const props = defineProps({
  variant: {
    type: String,
    default: 'info',
    validator: (value) => ['info', 'success', 'warning', 'error'].includes(value),
  },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  icon: { type: [Object, Function], default: null },
  dismissible: { type: Boolean, default: false },
  dismissLabel: { type: String, default: 'Tutup pesan' },
})

const emit = defineEmits(['dismiss'])

const visible = ref(true)

watch(
  () => props.title,
  () => {
    visible.value = true
  },
)

const STYLES = {
  info: { wrap: 'bg-mint-100 text-forest-700', icon: Info, glyph: 'text-brand-600' },
  success: { wrap: 'bg-brand-50 text-brand-800', icon: CircleCheck, glyph: 'text-brand-600' },
  warning: { wrap: 'bg-cream-100 text-amber-800', icon: TriangleAlert, glyph: 'text-amber-600' },
  error: { wrap: 'bg-rose-50 text-rose-700', icon: CircleX, glyph: 'text-rose-600' },
}

const style = computed(() => STYLES[props.variant] ?? STYLES.info)
const iconComponent = computed(() => props.icon || style.value.icon)

function dismiss() {
  visible.value = false
  emit('dismiss')
}
</script>

<template>
  <div
    v-if="visible"
    class="flex items-start gap-3 rounded-2xl px-4 py-3.5 text-sm"
    :class="style.wrap"
    :role="variant === 'error' ? 'alert' : 'status'"
  >
    <component
      :is="iconComponent"
      class="mt-0.5 h-5 w-5 shrink-0"
      :class="style.glyph"
      :stroke-width="1.8"
      aria-hidden="true"
    />

    <div class="min-w-0 flex-1">
      <p v-if="title" class="font-bold leading-snug">{{ title }}</p>
      <p v-if="description" class="leading-relaxed" :class="title ? 'mt-0.5 opacity-90' : ''">
        {{ description }}
      </p>
      <slot />
    </div>

    <button
      v-if="dismissible"
      type="button"
      class="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      :aria-label="dismissLabel"
      @click="dismiss"
    >
      <X class="h-4 w-4" :stroke-width="2" />
    </button>
  </div>
</template>
