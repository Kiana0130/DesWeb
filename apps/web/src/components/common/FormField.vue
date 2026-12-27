<script setup>
import { computed } from 'vue'

const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, default: '' },
  hint: { type: String, default: '' },
  error: { type: String, default: '' },
  required: { type: Boolean, default: false },
})

const hintId = computed(() => `${props.id}-hint`)
const errorId = computed(() => `${props.id}-error`)
const describedBy = computed(() => {
  const ids = []
  if (props.error) ids.push(errorId.value)
  if (props.hint) ids.push(hintId.value)
  return ids.length ? ids.join(' ') : undefined
})
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <label v-if="label" :for="id" class="text-sm font-semibold text-ink-soft">
      {{ label }}
      <span v-if="required" class="text-rose-600" aria-hidden="true">*</span>
      <span v-if="required" class="sr-only">(wajib diisi)</span>
    </label>

    <slot :id="id" :described-by="describedBy" :invalid="Boolean(error)" />

    <p v-if="error" :id="errorId" class="text-xs font-medium text-rose-600" role="alert">
      {{ error }}
    </p>
    <p v-if="hint && !error" :id="hintId" class="text-xs text-muted">
      {{ hint }}
    </p>
  </div>
</template>
