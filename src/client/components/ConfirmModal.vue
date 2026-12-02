<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Trash2 } from 'lucide-vue-next'
import ModalDialog from './ModalDialog.vue'

withDefaults(
  defineProps<{
    open: boolean
    title: string
    message: string
    confirmText?: string
    cancelText?: string
    variant?: 'danger' | 'warning' | 'brand'
    loading?: boolean
  }>(),
  {
    confirmText: 'Ya, Lanjutkan',
    cancelText: 'Batal',
    variant: 'danger',
    loading: false,
  },
)

const emit = defineEmits<{
  confirm: []
  close: []
}>()
</script>

<template>
  <ModalDialog
    :open="open"
    :title="title"
    size="sm"
    :accent="variant === 'danger' ? 'rose' : variant === 'warning' ? 'amber' : 'brand'"
    @close="emit('close')"
  >
    <template #icon>
      <Trash2 v-if="variant === 'danger'" :size="18" />
      <AlertTriangle v-else-if="variant === 'warning'" :size="18" />
      <CheckCircle2 v-else :size="18" />
    </template>

    <p class="confirm-message">{{ message }}</p>

    <template #footer>
      <button type="button" class="btn btn-secondary" :disabled="loading" @click="emit('close')">
        {{ cancelText }}
      </button>
      <button
        type="button"
        class="btn"
        :class="variant === 'danger' ? 'btn-danger' : variant === 'warning' ? 'btn-amber' : 'btn-primary'"
        :disabled="loading"
        @click="emit('confirm')"
      >
        {{ loading ? 'Memproses...' : confirmText }}
      </button>
    </template>
  </ModalDialog>
</template>
