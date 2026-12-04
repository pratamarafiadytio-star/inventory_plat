import { computed, reactive } from 'vue'
import type { UserProfile } from '@shared/types'
import { api, clearTabSessionToken, getTabSessionToken, setSessionExpiredHandler } from '@/lib/api'
import { useRealtimeSync } from './useRealtimeSync'

interface AuthState {
  user: UserProfile | null
  storageMode: 'supabase' | 'local-demo'
  initialized: boolean
  loading: boolean
  transitioning: boolean
  transitionMessage: string
}

const state = reactive<AuthState>({
  user: null,
  storageMode: 'local-demo',
  initialized: false,
  loading: false,
  transitioning: false,
  transitionMessage: 'Memuat ruang kerja...',
})

let initPromise: Promise<void> | null = null
const realtimeSync = useRealtimeSync()

setSessionExpiredHandler(() => {
  realtimeSync.disconnect()
  state.user = null
  state.initialized = true
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    const redirect = encodeURIComponent(window.location.pathname + window.location.search)
    window.location.replace(`/login?redirect=${redirect}`)
  }
})

export function useAuth() {
  const isMaster = computed(() => state.user?.role === 'master')

  async function init(force = false): Promise<void> {
    if (state.initialized && !force) return
    if (initPromise && !force) return initPromise

    if (!getTabSessionToken()) {
      realtimeSync.disconnect()
      state.user = null
      state.initialized = true
      state.loading = false
      return
    }

    state.loading = true
    initPromise = api.auth
      .me()
      .then((res) => {
        state.user = res.user
        state.storageMode = res.storage_mode
        if (!res.user) {
          clearTabSessionToken()
          realtimeSync.disconnect()
        } else {
          realtimeSync.connect(res.realtime)
        }
        state.initialized = true
      })
      .catch(() => {
        state.user = null
        clearTabSessionToken()
        realtimeSync.disconnect()
        state.initialized = true
      })
      .finally(() => {
        state.loading = false
        initPromise = null
      })
    return initPromise
  }

  async function login(email: string, password: string): Promise<UserProfile> {
    const res = await api.auth.login({ email, password })
    state.user = res.user
    state.storageMode = res.storage_mode
    state.initialized = true
    realtimeSync.connect(res.realtime)
    return res.user
  }

  async function logout(): Promise<void> {
    realtimeSync.disconnect()
    await api.auth.logout().catch(() => {})
    clearTabSessionToken()
    state.user = null
  }

  function startTransition(message = 'Menyiapkan sistem Stokruang...') {
    state.transitionMessage = message
    state.transitioning = true
  }

  function finishTransition() {
    state.transitioning = false
  }

  return {
    state,
    isMaster,
    init,
    login,
    logout,
    startTransition,
    finishTransition,
  }
}
