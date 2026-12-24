import { onActivated, onDeactivated, onMounted, onUnmounted, watch } from 'vue'
import type { SyncModule } from '@shared/types'
import { ALL_SYNC_MODULES, moduleSyncVersions } from '@/lib/api'

export function useSyncOnActivate(
  refreshFn: () => Promise<unknown> | void,
  modules: SyncModule[] = ALL_SYNC_MODULES,
) {
  const watched = Array.from(new Set(modules))

  function computeSignature(): string {
    return watched.map((m) => moduleSyncVersions[m]).join(':')
  }

  let seenSig = computeSignature()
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
    seenSig = computeSignature()
    void refreshFn()
  }

  onMounted(() => {
    isActive = true
    seenSig = computeSignature()
  })

  onActivated(() => {
    isActive = true
    if (computeSignature() !== seenSig) {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          if (isActive && computeSignature() !== seenSig) {
            triggerSync()
          }
        })
      } else {
        triggerSync()
      }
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

  watch(computeSignature, (nextSig) => {
    if (!isActive || nextSig === seenSig) return
    clearTimer()
    syncTimer = setTimeout(() => {
      syncTimer = null
      if (isActive && computeSignature() !== seenSig) {
        triggerSync()
      }
    }, 25)
  })

  function markSynced() {
    clearTimer()
    seenSig = computeSignature()
  }

  return { markSynced }
}
