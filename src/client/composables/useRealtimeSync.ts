import { reactive } from 'vue'
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { RealtimeConfig, SyncModule, SyncVersionsMap } from '@shared/types'
import { api, applyRemoteSyncVersions } from '@/lib/api'

export type SyncConnectionMode = 'idle' | 'connecting' | 'realtime' | 'on-demand'

interface RealtimeSyncState {
  mode: SyncConnectionMode
  checking: boolean
  lastSyncedAt: number | null
  lastChangedModules: SyncModule[]
}

const state = reactive<RealtimeSyncState>({
  mode: 'idle',
  checking: false,
  lastSyncedAt: null,
  lastChangedModules: [],
})

let supabaseClient: SupabaseClient | null = null
let realtimeChannel: RealtimeChannel | null = null
let activeConfigKey = ''
let listenersAttached = false
let hiddenSince: number | null = null
let lastVisibilityCheckAt = 0

// Buffer untuk menggabungkan burst trigger Postgres (mis. 1 PO ubah 4 tabel sekaligus -> 1x flush)
const pendingVersions: SyncVersionsMap = {}
let flushTimer: ReturnType<typeof setTimeout> | null = null

function flushPendingRealtimeVersions() {
  flushTimer = null
  const snapshot: SyncVersionsMap = { ...pendingVersions }
  for (const key of Object.keys(pendingVersions) as SyncModule[]) {
    delete pendingVersions[key]
  }
  const changed = applyRemoteSyncVersions(snapshot)
  if (changed.length > 0) {
    state.lastSyncedAt = Date.now()
    state.lastChangedModules = changed
  }
}

function enqueueRemoteVersion(module: string, version: number) {
  const mod = module as SyncModule
  const current = pendingVersions[mod]
  if (current === undefined || version > current) {
    pendingVersions[mod] = version
  }
  if (flushTimer !== null) clearTimeout(flushTimer)
  flushTimer = setTimeout(flushPendingRealtimeVersions, 140)
}

async function checkRemoteVersionsIfChanged(): Promise<SyncModule[]> {
  if (state.checking) return []
  state.checking = true
  try {
    const res = await api.sync.checkVersions()
    state.lastSyncedAt = Date.now()
    state.lastChangedModules = res.changed
    return res.changed
  } catch {
    return []
  } finally {
    state.checking = false
  }
}

function handleVisibilityChange() {
  if (typeof document === 'undefined') return
  if (document.visibilityState === 'hidden') {
    hiddenSince = Date.now()
    return
  }
  // Hanya cek 1x metadata versi (bukan data!) ketika user kembali setelah meninggalkan tab > 30 detik
  // DAN WebSocket Realtime belum aktif. Jika Realtime aktif, perubahan sudah didorong otomatis!
  const awayMs = hiddenSince ? Date.now() - hiddenSince : 0
  hiddenSince = null
  if (state.mode === 'realtime') return
  if (awayMs < 30_000) return
  if (Date.now() - lastVisibilityCheckAt < 30_000) return
  lastVisibilityCheckAt = Date.now()
  void checkRemoteVersionsIfChanged()
}

function handleOnline() {
  if (state.mode === 'idle') return
  // Saat internet baru tersambung lagi, cek apakah ada versi yang terlewat saat offline
  void checkRemoteVersionsIfChanged()
}

function attachBrowserListeners() {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('online', handleOnline)
}

function detachBrowserListeners() {
  if (!listenersAttached || typeof window === 'undefined') return
  listenersAttached = false
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('online', handleOnline)
}

function teardownChannel() {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (realtimeChannel && supabaseClient) {
    void supabaseClient.removeChannel(realtimeChannel).catch(() => {})
  }
  realtimeChannel = null
  supabaseClient = null
  activeConfigKey = ''
}

export function useRealtimeSync() {
  function connect(config?: RealtimeConfig | null) {
    attachBrowserListeners()

    if (!config || !config.url || !config.anon_key) {
      teardownChannel()
      state.mode = 'on-demand'
      return
    }

    const nextKey = `${config.url}::${config.anon_key}`
    if (activeConfigKey === nextKey && realtimeChannel) {
      return
    }

    teardownChannel()
    activeConfigKey = nextKey
    state.mode = 'connecting'

    void import('@supabase/supabase-js')
      .then(({ createClient }) => {
        if (activeConfigKey !== nextKey) return

        supabaseClient = createClient(config.url, config.anon_key, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
          realtime: {
            params: {
              eventsPerSecond: 5,
            },
          },
        })

        realtimeChannel = supabaseClient
          .channel('stokruang-sync-versions')
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'sync_versions',
            },
            (payload) => {
              const rec = (payload.new || payload.old) as { module?: string; version?: number | string } | null
              if (!rec || !rec.module) return
              const ver = Number(rec.version)
              if (!Number.isFinite(ver)) return
              enqueueRemoteVersion(rec.module, ver)
            },
          )
          .subscribe((status) => {
            if (activeConfigKey !== nextKey) return
            if (status === 'SUBSCRIBED') {
              state.mode = 'realtime'
              state.lastSyncedAt = Date.now()
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              state.mode = 'on-demand'
            }
          })
      })
      .catch(() => {
        if (activeConfigKey === nextKey) {
          state.mode = 'on-demand'
        }
      })
  }

  function disconnect() {
    teardownChannel()
    detachBrowserListeners()
    state.mode = 'idle'
    state.checking = false
    state.lastChangedModules = []
  }

  return {
    state,
    connect,
    disconnect,
    checkNow: checkRemoteVersionsIfChanged,
  }
}
