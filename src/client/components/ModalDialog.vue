<script setup lang="ts">
import { computed, onBeforeUnmount, watch, type Component } from 'vue'
import { X } from 'lucide-vue-next'

const props = defineProps<{
  open: boolean
  title: string
  subtitle?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  accent?: 'brand' | 'emerald' | 'rose' | 'amber' | 'indigo'
  tone?: 'brand' | 'emerald' | 'rose' | 'danger' | 'amber' | 'warning' | 'indigo'
  icon?: Component
}>()

const emit = defineEmits<{
  close: []
}>()

const resolvedAccent = computed(() => {
  const raw = props.accent || props.tone || 'brand'
  if (raw === 'danger') return 'rose'
  if (raw === 'warning') return 'amber'
  return raw
})

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    emit('close')
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      window.addEventListener('keydown', onKeydown)
      document.body.style.overflow = 'hidden'
    } else {
      window.removeEventListener('keydown', onKeydown)
      document.body.style.overflow = ''
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div v-if="open" class="modal-overlay" @click.self="emit('close')">
        <div
          class="modal-box"
          :class="[
            size === 'sm' ? 'modal-sm' : size === 'lg' ? 'modal-lg' : size === 'xl' ? 'modal-xl' : '',
            `modal-accent-${resolvedAccent}`,
          ]"
        >
          <div class="modal-header">
            <div class="modal-header-left">
              <div v-if="$slots.icon || icon" class="modal-icon-badge" :class="`icon-${resolvedAccent}`">
                <slot name="icon">
                  <component :is="icon" v-if="icon" :size="20" />
                </slot>
              </div>
              <div>
                <h3 class="modal-title">{{ title }}</h3>
                <p v-if="subtitle" class="modal-subtitle">{{ subtitle }}</p>
              </div>
            </div>
            <button type="button" class="modal-close-btn" aria-label="Tutup" @click="emit('close')">
              <X :size="18" />
            </button>
          </div>
          <div class="modal-body">
            <slot />
          </div>
          <div v-if="$slots.footer" class="modal-footer">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
