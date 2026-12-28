<script setup lang="ts">
import { ref, watch } from 'vue'
import { Calendar } from 'lucide-vue-next'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    required?: boolean
    disabled?: boolean
    title?: string
    inputClass?: string
  }>(),
  {
    placeholder: 'dd/mm/yy',
    required: false,
    disabled: false,
    title: '',
    inputClass: 'input',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const nativeDateRef = ref<HTMLInputElement | null>(null)
const textValue = ref('')
const isFocused = ref(false)

function isoToDisplay(iso: string): string {
  if (!iso) return ''
  const parts = iso.slice(0, 10).split('-')
  if (parts.length !== 3) return iso
  const [y, m, d] = parts
  if (!y || !m || !d) return ''
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y.slice(-2)}`
}

function parseDisplayToIso(raw: string): string | null {
  const clean = raw.trim()
  if (!clean) return ''
  const m = clean.match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/)
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2])
  let year = Number(m[3])
  if (m[3].length === 2) {
    year += year >= 70 ? 1900 : 2000
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

watch(
  () => props.modelValue,
  (val) => {
    if (!isFocused.value) {
      textValue.value = isoToDisplay(val || '')
    }
  },
  { immediate: true },
)

function handleTextInput(ev: Event) {
  const el = ev.target as HTMLInputElement
  let raw = el.value
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (!raw.trim()) {
    textValue.value = ''
    emit('update:modelValue', '')
    return
  }

  // Format otomatis saat user mengetik angka: dd/mm/yy
  if (/^\d+$/.test(raw.replace(/[/.\-\s]/g, ''))) {
    if (digits.length <= 2) {
      raw = digits
    } else if (digits.length <= 4) {
      raw = `${digits.slice(0, 2)}/${digits.slice(2)}`
    } else {
      raw = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`
    }
  }
  textValue.value = raw

  const parsed = parseDisplayToIso(raw)
  if (parsed !== null && (parsed === '' || raw.replace(/\D/g, '').length === 6 || raw.replace(/\D/g, '').length === 8)) {
    emit('update:modelValue', parsed)
  }
}

function handleBlur() {
  isFocused.value = false
  if (!textValue.value.trim()) {
    emit('update:modelValue', '')
    textValue.value = ''
    return
  }
  const parsed = parseDisplayToIso(textValue.value)
  if (parsed !== null) {
    emit('update:modelValue', parsed)
    textValue.value = isoToDisplay(parsed)
  } else {
    textValue.value = isoToDisplay(props.modelValue || '')
  }
}

function handleNativeChange(ev: Event) {
  const val = (ev.target as HTMLInputElement).value
  emit('update:modelValue', val)
  textValue.value = isoToDisplay(val)
}

function openPicker() {
  if (props.disabled) return
  const el = nativeDateRef.value
  if (!el) return
  try {
    if (typeof el.showPicker === 'function') {
      el.showPicker()
      return
    }
  } catch {}
  el.focus()
  el.click()
}
</script>

<template>
  <div class="date-input-wrap" :class="$attrs.class" :style="$attrs.style as any">
    <input
      type="text"
      inputmode="numeric"
      autocomplete="off"
      :class="[inputClass, 'date-input-field']"
      :value="textValue"
      :placeholder="placeholder"
      :required="required"
      :disabled="disabled"
      :title="title || 'Format dd/mm/yy'"
      maxlength="10"
      @focus="isFocused = true"
      @input="handleTextInput"
      @blur="handleBlur"
    />
    <button
      type="button"
      class="date-input-trigger"
      :disabled="disabled"
      tabindex="-1"
      aria-label="Pilih tanggal"
      @click="openPicker"
    >
      <Calendar :size="15" />
    </button>
    <input
      ref="nativeDateRef"
      type="date"
      class="date-input-native"
      tabindex="-1"
      aria-hidden="true"
      :value="modelValue || ''"
      :disabled="disabled"
      @change="handleNativeChange"
    />
  </div>
</template>
