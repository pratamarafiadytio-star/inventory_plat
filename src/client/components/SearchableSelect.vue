<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, Search, X } from 'lucide-vue-next'

export interface SelectOption {
  value: string | number
  label: string
  sublabel?: string
  badge?: string
  group?: string
  disabled?: boolean
  isAction?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: string | number | null | undefined
    options: SelectOption[]
    placeholder?: string
    searchPlaceholder?: string
    emptyText?: string
    size?: 'sm' | 'md'
    disabled?: boolean
    required?: boolean
    clearable?: boolean
    minMenuWidth?: number
  }>(),
  {
    placeholder: '-- Pilih --',
    searchPlaceholder: 'Ketik untuk mencari...',
    emptyText: 'Pilihan tidak ditemukan.',
    size: 'md',
    disabled: false,
    required: false,
    clearable: false,
    minMenuWidth: 200,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
  change: [value: string | number]
}>()

const open = ref(false)
const query = ref('')
const highlightedIdx = ref(0)
const triggerRef = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLDivElement | null>(null)
const searchInputRef = ref<HTMLInputElement | null>(null)

const menuStyle = ref<Record<string, string>>({})

const selectedOption = computed(() =>
  props.options.find((opt) => String(opt.value) === String(props.modelValue ?? '')) || null,
)

const filteredOptions = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return props.options
  return props.options.filter((opt) => {
    if (opt.isAction) return true
    const hay = `${opt.label} ${opt.sublabel || ''} ${opt.badge || ''} ${opt.group || ''}`.toLowerCase()
    return hay.includes(q)
  })
})

const groupedDisplay = computed(() => {
  const result: Array<{ group: string | null; items: Array<{ opt: SelectOption; flatIndex: number }> }> = []
  const groupIndexMap = new Map<string, number>()
  filteredOptions.value.forEach((opt, flatIndex) => {
    const g = opt.group || null
    const key = g || '__default__'
    let idx = groupIndexMap.get(key)
    if (idx === undefined) {
      idx = result.length
      groupIndexMap.set(key, idx)
      result.push({ group: g, items: [] })
    }
    result[idx].items.push({ opt, flatIndex })
  })
  return result
})

function updatePosition() {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const desiredWidth = Math.min(Math.max(rect.width, props.minMenuWidth), vw - 24)
  let left = rect.left
  if (left + desiredWidth > vw - 12) {
    left = Math.max(12, vw - desiredWidth - 12)
  }

  const spaceBelow = vh - rect.bottom - 12
  const spaceAbove = rect.top - 12
  const maxMenuHeight = 300
  const openAbove = spaceBelow < 190 && spaceAbove > spaceBelow
  const listMaxHeight = Math.max(120, Math.min(maxMenuHeight, (openAbove ? spaceAbove : spaceBelow) - 54))

  if (openAbove) {
    menuStyle.value = {
      position: 'fixed',
      left: `${Math.round(left)}px`,
      bottom: `${Math.round(vh - rect.top + 6)}px`,
      width: `${Math.round(desiredWidth)}px`,
      '--ss-list-max-h': `${Math.round(listMaxHeight)}px`,
    }
  } else {
    menuStyle.value = {
      position: 'fixed',
      left: `${Math.round(left)}px`,
      top: `${Math.round(rect.bottom + 6)}px`,
      width: `${Math.round(desiredWidth)}px`,
      '--ss-list-max-h': `${Math.round(listMaxHeight)}px`,
    }
  }
}

async function openMenu() {
  if (props.disabled) return
  open.value = true
  query.value = ''
  const curIdx = props.options.findIndex((o) => String(o.value) === String(props.modelValue ?? ''))
  highlightedIdx.value = curIdx >= 0 ? curIdx : 0
  await nextTick()
  updatePosition()
  searchInputRef.value?.focus({ preventScroll: true })
}

function closeMenu() {
  if (!open.value) return
  open.value = false
  query.value = ''
}

function toggleMenu() {
  if (open.value) closeMenu()
  else void openMenu()
}

function selectOption(opt: SelectOption) {
  if (opt.disabled) return
  emit('update:modelValue', opt.value)
  emit('change', opt.value)
  closeMenu()
  triggerRef.value?.focus({ preventScroll: true })
}

function onClear(ev: Event) {
  ev.stopPropagation()
  emit('update:modelValue', '')
  emit('change', '')
}

function onKeydown(ev: KeyboardEvent) {
  if (!open.value) {
    if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault()
      void openMenu()
    }
    return
  }
  const list = filteredOptions.value
  if (ev.key === 'Escape') {
    ev.preventDefault()
    closeMenu()
    triggerRef.value?.focus({ preventScroll: true })
  } else if (ev.key === 'ArrowDown') {
    ev.preventDefault()
    if (list.length > 0) highlightedIdx.value = (highlightedIdx.value + 1) % list.length
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault()
    if (list.length > 0) highlightedIdx.value = (highlightedIdx.value - 1 + list.length) % list.length
  } else if (ev.key === 'Enter') {
    ev.preventDefault()
    const target = list[highlightedIdx.value]
    if (target && !target.disabled) selectOption(target)
  }
}

function onDocumentMouseDown(ev: MouseEvent) {
  if (!open.value) return
  const target = ev.target as Node | null
  if (!target) return
  if (triggerRef.value?.contains(target) || menuRef.value?.contains(target)) return
  closeMenu()
}

function onWindowScrollOrResize(ev: Event) {
  if (!open.value) return
  const target = ev.target as Node | null
  if (target && menuRef.value?.contains(target)) return
  updatePosition()
}

watch(filteredOptions, (list) => {
  if (highlightedIdx.value >= list.length) {
    highlightedIdx.value = Math.max(0, list.length - 1)
  }
})

onMounted(() => {
  document.addEventListener('mousedown', onDocumentMouseDown, true)
  window.addEventListener('resize', onWindowScrollOrResize, { passive: true })
  window.addEventListener('scroll', onWindowScrollOrResize, { passive: true, capture: true })
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentMouseDown, true)
  window.removeEventListener('resize', onWindowScrollOrResize)
  window.removeEventListener('scroll', onWindowScrollOrResize, true)
})
</script>

<template>
  <div class="ss-wrap" :class="[size === 'sm' ? 'ss-sm' : 'ss-md', { 'ss-open': open, 'ss-disabled': disabled }]">
    <input
      v-if="required"
      type="text"
      class="ss-hidden-required"
      tabindex="-1"
      :value="modelValue !== null && modelValue !== undefined ? String(modelValue) : ''"
      required
      aria-hidden="true"
      @focus="openMenu"
    />

    <button
      ref="triggerRef"
      type="button"
      class="ss-trigger"
      :disabled="disabled"
      :aria-expanded="open"
      @click="toggleMenu"
      @keydown="onKeydown"
    >
      <span class="ss-value" :class="{ 'ss-placeholder': !selectedOption }">
        {{ selectedOption ? selectedOption.label : placeholder }}
      </span>
      <span class="ss-indicators">
        <span
          v-if="clearable && selectedOption && !disabled"
          class="ss-clear-btn"
          title="Hapus pilihan"
          @click="onClear"
        >
          <X :size="13" />
        </span>
        <ChevronDown :size="15" class="ss-chevron" />
      </span>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="menuRef"
        class="ss-menu"
        :style="menuStyle"
        @keydown="onKeydown"
      >
        <div class="ss-search-box">
          <Search :size="14" class="ss-search-icon" />
          <input
            ref="searchInputRef"
            v-model="query"
            type="text"
            class="ss-search-input"
            :placeholder="searchPlaceholder"
            autocomplete="off"
          />
          <button
            v-if="query"
            type="button"
            class="ss-search-clear"
            aria-label="Bersihkan pencarian"
            @click="query = ''; searchInputRef?.focus()"
          >
            <X :size="13" />
          </button>
        </div>

        <div class="ss-list" role="listbox">
          <template v-if="filteredOptions.length > 0">
            <template v-for="(section, sIdx) in groupedDisplay" :key="sIdx">
              <div v-if="section.group" class="ss-group-label">{{ section.group }}</div>
              <button
                v-for="entry in section.items"
                :key="`${entry.opt.value}-${entry.flatIndex}`"
                type="button"
                role="option"
                class="ss-option"
                :class="{
                  selected: String(entry.opt.value) === String(modelValue ?? ''),
                  highlighted: entry.flatIndex === highlightedIdx,
                  disabled: entry.opt.disabled,
                  action: entry.opt.isAction,
                }"
                :disabled="entry.opt.disabled"
                @mouseenter="highlightedIdx = entry.flatIndex"
                @click="selectOption(entry.opt)"
              >
                <div class="ss-option-main">
                  <span class="ss-option-label">{{ entry.opt.label }}</span>
                  <span v-if="entry.opt.sublabel" class="ss-option-sub">{{ entry.opt.sublabel }}</span>
                </div>
                <div class="ss-option-right">
                  <span v-if="entry.opt.badge" class="ss-option-badge">{{ entry.opt.badge }}</span>
                  <Check
                    v-if="String(entry.opt.value) === String(modelValue ?? '') && !entry.opt.isAction"
                    :size="14"
                    class="ss-check"
                  />
                </div>
              </button>
            </template>
          </template>
          <div v-else class="ss-empty">{{ emptyText }}</div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
