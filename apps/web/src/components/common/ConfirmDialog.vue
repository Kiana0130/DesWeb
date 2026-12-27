<script setup>
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: 'Konfirmasi' },
  description: { type: String, default: '' },
  confirmLabel: { type: String, default: 'Ya, lanjutkan' },
  cancelLabel: { type: String, default: 'Batal' },
  variant: {
    type: String,
    default: 'default',
    validator: (value) => ['default', 'danger'].includes(value),
  },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'confirm', 'cancel'])

function closeModal() {
  emit('update:modelValue', false)
}

function onConfirm() {
  emit('confirm')
}

function onCancel() {
  emit('cancel')
  closeModal()
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="title"
    size="sm"
    :closable="!loading"
    :close-on-backdrop="!loading"
    :close-on-escape="!loading"
    @update:model-value="emit('update:modelValue', $event)"
    @close="emit('cancel')"
  >
    <p class="text-sm leading-relaxed text-ink-soft">
      <slot>
        {{ description }}
      </slot>
    </p>

    <template #footer>
      <BaseButton variant="outline" :disabled="loading" @click="onCancel">
        {{ cancelLabel }}
      </BaseButton>
      <BaseButton
        :variant="variant === 'danger' ? 'danger' : 'primary'"
        :loading="loading"
        @click="onConfirm"
      >
        {{ confirmLabel }}
      </BaseButton>
    </template>
  </BaseModal>
</template>
