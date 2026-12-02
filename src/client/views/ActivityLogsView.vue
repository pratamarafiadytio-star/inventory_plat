<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Crown, History, RefreshCw, Search, ShieldCheck } from 'lucide-vue-next'
import type { ActivityLogRecord } from '@shared/types'
import { api } from '@/lib/api'
import { formatDateTimeID, roleLabel } from '@/lib/format'
import { useToast } from '@/composables/useToast'

const toast = useToast()

const logs = ref<ActivityLogRecord[]>([])
const loading = ref(true)
const search = ref('')
const roleFilter = ref<'all' | 'master' | 'administrator'>('all')
const moduleFilter = ref<string>('all')

const moduleList = computed(() => {
  const set = new Set<string>(logs.value.map((l) => l.module))
  return Array.from(set).sort((a, b) => a.localeCompare(b))
})

const filteredLogs = computed(() => {
  const q = search.value.trim().toLowerCase()
  return logs.value.filter((l) => {
    if (roleFilter.value !== 'all' && l.actor_role !== roleFilter.value) return false
    if (moduleFilter.value !== 'all' && l.module !== moduleFilter.value) return false
    if (!q) return true
    return (
      l.action.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      l.actor_name.toLowerCase().includes(q) ||
      l.actor_email.toLowerCase().includes(q) ||
      l.module.toLowerCase().includes(q) ||
      l.entity_label.toLowerCase().includes(q)
    )
  })
})

async function loadLogs() {
  loading.value = true
  try {
    const res = await api.activities.list(300)
    logs.value = res.logs
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat riwayat aktivitas.')
  } finally {
    loading.value = false
  }
}

onMounted(loadLogs)
</script>

<template>
  <div>
    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div style="position: relative; flex: 1; max-width: 340px">
          <Search
            :size="16"
            style="position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--text-muted)"
          />
          <input
            v-model="search"
            type="text"
            class="input"
            style="padding-left: 34px"
            placeholder="Cari PIC, aksi, barang, atau nomor PO..."
          />
        </div>
        <select v-model="roleFilter" class="select" style="width: auto">
          <option value="all">Semua Peran PIC</option>
          <option value="master">Master (Atasan)</option>
          <option value="administrator">Administrator</option>
        </select>
        <select v-model="moduleFilter" class="select" style="width: auto">
          <option value="all">Semua Modul</option>
          <option v-for="m in moduleList" :key="m" :value="m">{{ m }}</option>
        </select>
      </div>

      <button type="button" class="btn btn-secondary" :disabled="loading" @click="loadLogs">
        <RefreshCw :size="15" />
        Muat Ulang
      </button>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <History :size="18" class="text-brand" />
            Jejak Audit &amp; PIC Pergerakan Sistem
          </h2>
          <p class="card-subtitle">
            Menampilkan {{ filteredLogs.length }} riwayat perubahan lengkap dengan PIC akun dan waktu pelaksanaan
          </p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredLogs.length > 0" class="table">
          <thead>
            <tr>
              <th>Tanggal &amp; Jam</th>
              <th>PIC (Akun)</th>
              <th>Modul</th>
              <th>Referensi</th>
              <th>Rincian Perubahan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in filteredLogs" :key="log.id">
              <td class="text-sm num" style="white-space: nowrap">{{ formatDateTimeID(log.created_at) }}</td>
              <td>
                <div style="display: flex; align-items: center; gap: 6px">
                  <span class="badge" :class="log.actor_role === 'master' ? 'badge-warning' : 'badge-info'">
                    <Crown v-if="log.actor_role === 'master'" :size="11" />
                    <ShieldCheck v-else :size="11" />
                    {{ roleLabel(log.actor_role) }}
                  </span>
                </div>
                <div class="font-semibold text-sm" style="margin-top: 3px">{{ log.actor_name }}</div>
                <div class="text-xs text-muted">{{ log.actor_email }}</div>
              </td>
              <td>
                <span class="badge badge-neutral">{{ log.module }}</span>
              </td>
              <td>
                <code v-if="log.entity_label">{{ log.entity_label }}</code>
                <span v-else class="text-muted">-</span>
              </td>
              <td class="text-sm text-muted">{{ log.description }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat aktivitas sistem...</div>
        <div v-else class="empty-state">Belum ada riwayat aktivitas tercatat.</div>
      </div>
    </div>
  </div>
</template>
