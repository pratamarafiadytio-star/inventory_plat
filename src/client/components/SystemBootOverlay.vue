<script setup lang="ts">
import { Warehouse } from 'lucide-vue-next'

defineProps<{
  visible: boolean
  brandName?: string
  message?: string
  submessage?: string
  progress?: number
}>()
</script>

<template>
  <Teleport to="body">
    <Transition name="boot-fade">
      <div v-if="visible" class="boot-overlay" role="status" aria-live="polite">
        <div class="boot-aurora boot-aurora-1" />
        <div class="boot-aurora boot-aurora-2" />
        <div class="boot-grid-pattern" />

        <div class="boot-card">
          <div class="boot-orbital-wrap">
            <div class="boot-ring boot-ring-outer" />
            <div class="boot-ring boot-ring-inner" />
            <div class="boot-logo-core">
              <img src="/daysheet-logo.png" alt="DaySheet" class="boot-daysheet-img" />
            </div>
          </div>

          <div class="boot-brand-pill">
            <Warehouse :size="13" />
            <span>{{ brandName || 'Stokruang' }} &bull; Powered by DaySheet.id</span>
          </div>

          <h2 class="boot-title">{{ message || 'Menyiapkan Ruang Kerja...' }}</h2>
          <p class="boot-sub">
            {{ submessage || 'Menyinkronkan data inventori, resep atasan, dan pesanan secara aman' }}
          </p>

          <div class="boot-progress-track">
            <div
              class="boot-progress-bar"
              :class="{ indeterminate: progress === undefined }"
              :style="progress !== undefined ? { width: `${Math.min(100, Math.max(8, progress))}%` } : undefined"
            />
          </div>

          <div class="boot-dots">
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
