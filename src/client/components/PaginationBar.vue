<script setup lang="ts">
import { computed, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-vue-next'
import SearchableSelect from '@/components/SearchableSelect.vue'

const props = withDefaults(
  defineProps<{
    total: number
    page: number
    pageSize: number
    pageSizes?: number[]
    itemLabel?: string
  }>(),
  {
    pageSizes: () => [10, 20, 50, 100],
    itemLabel: 'data',
  },
)

const emit = defineEmits<{
  'update:page': [value: number]
  'update:pageSize': [value: number]
}>()

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.pageSize))))

const safePage = computed(() => Math.min(Math.max(1, props.page), totalPages.value))

const startIndex = computed(() => (props.total === 0 ? 0 : (safePage.value - 1) * props.pageSize + 1))
const endIndex = computed(() => Math.min(props.total, safePage.value * props.pageSize))

watch(
  [() => props.total, () => props.pageSize],
  () => {
    if (props.page > totalPages.value) {
      emit('update:page', totalPages.value)
    } else if (props.page < 1) {
      emit('update:page', 1)
    }
  },
)

const visiblePages = computed<Array<number | 'ellipsis-left' | 'ellipsis-right'>>(() => {
  const tp = totalPages.value
  const cur = safePage.value
  if (tp <= 7) {
    return Array.from({ length: tp }, (_, i) => i + 1)
  }
  const out: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [1]
  if (cur > 3) out.push('ellipsis-left')
  const start = Math.max(2, cur - 1)
  const end = Math.min(tp - 1, cur + 1)
  for (let p = start; p <= end; p++) out.push(p)
  if (cur < tp - 2) out.push('ellipsis-right')
  out.push(tp)
  return out
})

function goTo(p: number) {
  const clamped = Math.min(Math.max(1, p), totalPages.value)
  if (clamped !== props.page) emit('update:page', clamped)
}

const pageSizeOptions = computed(() =>
  props.pageSizes.map((sz) => ({ value: sz, label: String(sz) })),
)

function onPageSizeChange(val: string | number) {
  const num = Number(val) || 10
  emit('update:pageSize', num)
  emit('update:page', 1)
}
</script>

<template>
  <div v-if="total > 0" class="pagination-bar">
    <div class="pagination-info">
      Menampilkan <strong class="num">{{ startIndex }}&ndash;{{ endIndex }}</strong> dari
      <strong class="num">{{ total.toLocaleString('id-ID') }}</strong> {{ itemLabel }}
    </div>

    <div class="pagination-controls">
      <div class="pagination-size-wrap">
        <span class="text-xs text-muted">Baris:</span>
        <div class="pagination-size-select-wrap">
          <SearchableSelect
            :model-value="pageSize"
            :options="pageSizeOptions"
            size="sm"
            :min-menu-width="110"
            search-placeholder="Cari..."
            @update:model-value="onPageSizeChange"
          />
        </div>
      </div>

      <div class="pagination-btns">
        <button
          type="button"
          class="page-btn"
          :disabled="safePage <= 1"
          title="Halaman pertama"
          @click="goTo(1)"
        >
          <ChevronsLeft :size="14" />
        </button>
        <button
          type="button"
          class="page-btn"
          :disabled="safePage <= 1"
          title="Sebelumnya"
          @click="goTo(safePage - 1)"
        >
          <ChevronLeft :size="14" />
        </button>

        <template v-for="entry in visiblePages" :key="String(entry)">
          <span v-if="typeof entry === 'string'" class="page-ellipsis">&hellip;</span>
          <button
            v-else
            type="button"
            class="page-btn num"
            :class="{ active: entry === safePage }"
            @click="goTo(entry)"
          >
            {{ entry }}
          </button>
        </template>

        <button
          type="button"
          class="page-btn"
          :disabled="safePage >= totalPages"
          title="Berikutnya"
          @click="goTo(safePage + 1)"
        >
          <ChevronRight :size="14" />
        </button>
        <button
          type="button"
          class="page-btn"
          :disabled="safePage >= totalPages"
          title="Halaman terakhir"
          @click="goTo(totalPages)"
        >
          <ChevronsRight :size="14" />
        </button>
      </div>
    </div>
  </div>
</template>
