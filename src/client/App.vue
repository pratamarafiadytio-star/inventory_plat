<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import SystemBootOverlay from '@/components/SystemBootOverlay.vue'
import { useAuth } from '@/composables/useAuth'
import { useBranding } from '@/composables/useBranding'

const route = useRoute()
const { state: authState } = useAuth()
const { branding, loadBranding } = useBranding()

onMounted(() => {
  loadBranding()
})

const isPublic = computed(() => Boolean(route.meta.public))
const showGlobalBoot = computed(() => !authState.initialized || authState.transitioning)
</script>

<template>
  <SystemBootOverlay
    :visible="showGlobalBoot"
    :brand-name="branding.storeName"
    :message="authState.transitioning ? authState.transitionMessage : `Memuat ${branding.storeName}...`"
    :submessage="
      authState.user
        ? `Selamat datang kembali, ${authState.user.name} — membuka dashboard Anda`
        : 'Memeriksa sesi keamanan & menyinkronkan ruang kerja'
    "
  />
  <template v-if="authState.initialized">
    <RouterView v-if="isPublic" />
    <AppLayout v-else>
      <RouterView v-slot="{ Component }">
        <KeepAlive :max="10">
          <component :is="Component" />
        </KeepAlive>
      </RouterView>
    </AppLayout>
  </template>
</template>
