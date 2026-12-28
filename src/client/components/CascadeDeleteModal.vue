<script setup lang="ts">
import { AlertTriangle, Trash2 } from 'lucide-vue-next'
import type { LinkedDeleteItem } from '@shared/types'
import ModalDialog from './ModalDialog.vue'

defineProps<{
  open: boolean
  title: string
  targetLabel: string
  linkedItems: LinkedDeleteItem[]
  loading?: boolean
}>()

const emit = defineEmits<{
  confirm: []
  close: []
}>()

function typeBadgeClass(type: LinkedDeleteItem['type']) {
  if (type === 'delivery_note') return 'badge-info'
  if (type === 'sales_invoice') return 'badge-warning'
  if (type === 'goods_return') return 'badge-danger'
  return 'badge-success'
}
</script>

<template>
  <ModalDialog
    :open="open"
    :title="title"
    :subtitle="`Terdapat ${linkedItems.length} data terkait dengan ${targetLabel}`"
    size="md"
    accent="rose"
    @close="emit('close')"
  >
    <template #icon>
      <AlertTriangle :size="19" />
    </template>

    <div style="display: flex; flex-direction: column; gap: 12px">
      <div class="alert alert-warning" style="margin-bottom: 0">
        <AlertTriangle :size="16" style="flex-shrink: 0; margin-top: 2px" />
        <span>
          <strong>{{ targetLabel }}</strong> masih terhubung dengan data berikut. Apakah Anda ingin menghapus
          <strong>semua data di bawah ini sekaligus</strong> beserta penyesuaian stoknya?
        </span>
      </div>

      <div
        style="
          border: 1px solid var(--border);
          border-radius: 12px;
          overflow: hidden;
          background: #ffffff;
          max-height: 260px;
          overflow-y: auto;
        "
      >
        <div
          v-for="(item, idx) in linkedItems"
          :key="`${item.type}-${item.id}`"
          style="
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 12px;
            flex-wrap: wrap;
          "
          :style="idx > 0 ? 'border-top: 1px solid var(--border)' : ''"
        >
          <div style="display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap">
            <span class="badge" :class="typeBadgeClass(item.type)">{{ item.type_label }}</span>
            <code class="code-chip">{{ item.number }}</code>
          </div>
          <div class="text-xs text-muted" style="text-align: right">{{ item.detail }}</div>
        </div>
      </div>

      <div class="text-xs text-muted">
        Tindakan ini bersifat permanen. Stok fisik yang terpengaruh oleh Surat Jalan / Retur terkait akan disesuaikan otomatis.
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn btn-secondary" :disabled="loading" @click="emit('close')">
        Batal
      </button>
      <button type="button" class="btn btn-danger" :disabled="loading" @click="emit('confirm')">
        <Trash2 :size="14" />
        {{ loading ? 'Menghapus semua...' : 'Ya, Hapus Semua Sekaligus' }}
      </button>
    </template>
  </ModalDialog>
</template>
