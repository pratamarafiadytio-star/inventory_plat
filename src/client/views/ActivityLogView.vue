<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, History, RefreshCw, Search, ShieldCheck, UserCog } from 'lucide-vue-next'
import type { ActivityLogRecord } from '@shared/types'
import { api, invalidateApiCache } from '@/lib/api'
import { formatDateTimeID, roleLabel } from '@/lib/format'
import { useSyncOnActivate } from '@/composables/useSyncOnActivate'
import { useToast } from '@/composables/useToast'
import PaginationBar from '@/components/PaginationBar.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'

const toast = useToast()

const logs = ref<ActivityLogRecord[]>([])
const loading = ref(true)
const search = ref('')
const moduleFilter = ref('all')
const roleFilter = ref<'all' | 'master' | 'administrator'>('all')
const dateSortDir = ref<'desc' | 'asc'>('desc')
function toggleDateSort() {
  dateSortDir.value = dateSortDir.value === 'desc' ? 'asc' : 'desc'
}

const modules = computed(() => {
  const set = new Set<string>()
  for (const l of logs.value) set.add(l.module)
  return [...set].sort()
})

const moduleFilterOptions = computed(() => [
  { value: 'all', label: 'Semua Modul' },
  ...modules.value.map((m) => ({ value: m, label: m })),
])

const roleFilterOptions = [
  { value: 'all', label: 'Semua Role PIC' },
  { value: 'master', label: 'Master (Atasan)' },
  { value: 'administrator', label: 'Administrator' },
]

const filteredLogs = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = logs.value.filter((l) => {
    if (moduleFilter.value !== 'all' && l.module !== moduleFilter.value) return false
    if (roleFilter.value !== 'all' && l.actor_role !== roleFilter.value) return false
    if (!q) return true
    return (
      l.description.toLowerCase().includes(q) ||
      l.actor_name.toLowerCase().includes(q) ||
      l.actor_email.toLowerCase().includes(q) ||
      l.entity_label.toLowerCase().includes(q) ||
      l.module.toLowerCase().includes(q)
    )
  })
  return [...list].sort((a, b) => {
    const cmp = (a.created_at || '').localeCompare(b.created_at || '')
    return dateSortDir.value === 'asc' ? cmp : -cmp
  })
})

const currentPage = ref(1)
const pageSize = ref(15)
const paginatedLogs = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredLogs.value.slice(start, start + pageSize.value)
})
watch([search, moduleFilter, roleFilter, dateSortDir], () => {
  currentPage.value = 1
})

function moduleBadge(mod: string) {
  if (mod === 'Barang Masuk') return 'badge-success'
  if (mod === 'Barang Keluar') return 'badge-danger'
  if (mod === 'Pesanan / PO') return 'badge-warning'
  if (mod === 'Resep Atasan') return 'badge-indigo'
  if (mod === 'Manajemen Akun') return 'badge-master'
  return 'badge-neutral'
}

async function loadLogs(forceRefresh = false) {
  if (forceRefresh) {
    invalidateApiCache(['/api/activities'])
    markSynced()
  }
  if (logs.value.length === 0) loading.value = true
  try {
    const res = await api.activities.list(250)
    logs.value = res.logs
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Gagal memuat riwayat aktivitas.')
  } finally {
    loading.value = false
  }
}

const { markSynced } = useSyncOnActivate(() => loadLogs(false), ['activities'])

onMounted(loadLogs)
</script>

<template>
  <div class="desktop-table-page">
    <div class="toolbar">
      <div class="toolbar-group" style="flex: 1; min-width: 240px">
        <div class="input-icon-wrap" style="flex: 1; max-width: 320px">
          <Search :size="16" class="input-icon-left" />
          <input
            v-model="search"
            type="text"
            class="input input-with-icon"
            placeholder="Cari PIC, deskripsi, kode transaksi..."
          />
        </div>
        <div style="min-width: 175px">
          <SearchableSelect
            v-model="moduleFilter"
            :options="moduleFilterOptions"
            size="sm"
            search-placeholder="Cari modul..."
          />
        </div>
        <div style="min-width: 165px">
          <SearchableSelect
            v-model="roleFilter"
            :options="roleFilterOptions"
            size="sm"
            search-placeholder="Cari role..."
          />
        </div>
      </div>

      <button type="button" class="btn btn-secondary" :disabled="loading" @click="loadLogs(true)">
        <RefreshCw :size="15" />
        Muat Ulang
      </button>
    </div>

    <section class="card table-scroll-card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
            <History :size="18" class="text-brand" />
            Jejak Audit &amp; Pergerakan Sistem
          </h2>
          <p class="card-subtitle">
            Menampilkan {{ filteredLogs.length }} catatan aktivitas lengkap dengan PIC (akun) dan jam perubahan
          </p>
        </div>
      </div>

      <div class="table-wrap">
        <table v-if="!loading && filteredLogs.length > 0" class="table">
          <thead>
            <tr>
              <th
                class="text-center sortable-th"
                :title="dateSortDir === 'asc' ? 'Urutkan waktu terbaru' : 'Urutkan waktu terlama (ASC)'"
                @click="toggleDateSort"
              >
                <span class="sortable-th-inner">
                  Waktu (Tanggal &amp; Jam)
                  <ArrowUp v-if="dateSortDir === 'asc'" :size="13" />
                  <ArrowDown v-else :size="13" />
                </span>
              </th>
              <th class="text-center">PIC (Akun)</th>
              <th class="text-center">Modul</th>
              <th class="text-center">Referensi</th>
              <th class="text-left">Rincian Perubahan / Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in paginatedLogs" :key="log.id">
              <td class="text-center text-sm num font-semibold" style="white-space: nowrap">
                {{ formatDateTimeID(log.created_at) }}
              </td>
              <td class="text-center">
                <div style="display: inline-flex; align-items: center; gap: 7px">
                  <span class="badge" :class="log.actor_role === 'master' ? 'badge-master' : 'badge-admin'">
                    <UserCog v-if="log.actor_role === 'master'" :size="11" />
                    <ShieldCheck v-else :size="11" />
                    {{ roleLabel(log.actor_role) }}
                  </span>
                </div>
                <div class="font-bold text-sm" style="margin-top: 3px">{{ log.actor_name }}</div>
                <div class="text-xs text-muted">{{ log.actor_email }}</div>
              </td>
              <td>
                <span class="badge" :class="moduleBadge(log.module)">{{ log.module }}</span>
              </td>
              <td>
                <code v-if="log.entity_label">{{ log.entity_label }}</code>
                <span v-else class="text-muted">-</span>
              </td>
              <td class="text-left text-sm">{{ log.description }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="loading" class="empty-state">Memuat riwayat aktivitas...</div>
        <div v-else class="empty-state">
          Belum ada catatan riwayat aktivitas. Setiap transaksi, perubahan barang, PO, SO, dan resep akan otomatis tercatat di sini.
        </div>
      </div>
      <PaginationBar
        v-if="!loading && filteredLogs.length > 0"
        v-model:page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="[15, 25, 50, 100]"
        :total="filteredLogs.length"
        item-label="aktivitas"
      />
    </section>
  </div>
</template>
