<script setup>
import { computed, ref, watch } from 'vue'
import { ImageOff } from '@lucide/vue'

const props = defineProps({
  src: { type: String, default: null },
  alt: { type: String, default: '' },
  ratio: {
    type: String,
    default: 'square',
    validator: (value) => ['square', '4/3', 'wide'].includes(value),
  },
  rounded: {
    type: String,
    default: '2xl',
    validator: (value) => ['none', 'xl', '2xl', '3xl'].includes(value),
  },
  showPlaceholderLabel: { type: Boolean, default: true },
  placeholderText: { type: String, default: 'Foto belum tersedia' },
})

const failed = ref(false)

watch(
  () => props.src,
  () => {
    failed.value = false
  },
)

const hasImage = computed(() => Boolean(props.src) && !failed.value)

const ratioClasses = {
  square: 'aspect-square',
  '4/3': 'aspect-[4/3]',
  wide: 'aspect-[16/10]',
}

const roundedClasses = {
  none: 'rounded-none',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  '3xl': 'rounded-3xl',
}

function onError() {
  failed.value = true
}
</script>

<template>
  <div
    class="relative flex items-center justify-center overflow-hidden bg-mint-100"
    :class="[ratioClasses[ratio], roundedClasses[rounded]]"
  >
    <img
      v-if="hasImage"
      :src="src"
      :alt="alt"
      class="h-full w-full object-cover"
      loading="lazy"
      decoding="async"
      @error="onError"
    />

    <div
      v-else
      class="flex h-full w-full flex-col items-center justify-center gap-1.5 px-2 text-center text-brand-700"
      role="img"
      :aria-label="alt || placeholderText"
    >
      <ImageOff class="h-6 w-6 opacity-60" :stroke-width="1.6" aria-hidden="true" />
      <span v-if="showPlaceholderLabel" class="text-xs font-medium text-brand-700/80">
        {{ placeholderText }}
      </span>
    </div>
  </div>
</template>
