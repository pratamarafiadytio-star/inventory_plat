<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { X } from 'lucide-vue-next'

const props = defineProps<{
  open: boolean
  src: string
  title?: string
  subtitle?: string
}>()

const emit = defineEmits<{
  close: []
}>()

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    e.stopImmediatePropagation()
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown, true))
onUnmounted(() => window.removeEventListener('keydown', onKeydown, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div v-if="open && src" class="lightbox-overlay" @click.self="emit('close')">
        <div class="lightbox-card">
          <div class="lightbox-header">
            <div>
              <div style="font-weight: 700; font-size: 15px; color: var(--text-primary)">
                {{ title || 'Pratinjau Foto Barang' }}
              </div>
              <div v-if="subtitle" class="muted" style="font-size: 12px">{{ subtitle }}</div>
            </div>
            <button type="button" class="btn-icon" title="Tutup" @click="emit('close')">
              <X :size="18" />
            </button>
          </div>
          <div class="lightbox-body">
            <img :src="src" :alt="title || 'Foto barang'" class="lightbox-img" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
