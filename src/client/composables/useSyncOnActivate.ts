import { onActivated, onDeactivated, onMounted, onUnmounted, watch } from 'vue'
import { apiMutationVersion } from '@/lib/api'

export function useSyncOnActivate(refreshFn: () => Promise<unknown> | void) {
  let seenVersion = apiMutationVersion.value
  let isActive = true
  let syncTimer: ReturnType<typeof setTimeout> | null = null

  function clearTimer() {
    if (syncTimer !== null) {
      clearTimeout(syncTimer)
      syncTimer = null
    }
  }

  function triggerSync() {
    clearTimer()
    seenVersion = apiMutationVersion.value
    void refreshFn()
  }

  onMounted(() => {
    isActive = true
    seenVersion = apiMutationVersion.value
  })

  onActivated(() => {
    isActive = true
    if (apiMutationVersion.value !== seenVersion) {
      triggerSync()
    }
  })

  onDeactivated(() => {
    isActive = false
    clearTimer()
  })

  onUnmounted(() => {
    isActive = false
    clearTimer()
  })

  watch(apiMutationVersion, (nextVer) => {
    if (!isActive || nextVer === seenVersion) return
    clearTimer()
    syncTimer = setTimeout(() => {
      syncTimer = null
      if (isActive && apiMutationVersion.value !== seenVersion) {
        triggerSync()
      }
    }, 25)
  })

  function markSynced() {
    clearTimer()
    seenVersion = apiMutationVersion.value
  }

  return { markSynced }
}
