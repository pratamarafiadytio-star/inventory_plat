<script setup lang="ts" generic="T extends number | '' = number">
import { nextTick, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue: T
    min?: number
    max?: number
    placeholder?: string
    required?: boolean
    disabled?: boolean
    allowEmpty?: boolean
    plain?: boolean
    showZero?: boolean
  }>(),
  {
    placeholder: '0',
    required: false,
    disabled: false,
    allowEmpty: false,
    plain: false,
    showZero: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()

const inputRef = ref<HTMLInputElement | null>(null)
const displayValue = ref('')
const isFocused = ref(false)
const userCleared = ref(false)
const explicitZero = ref(false)

function formatNumberDots(val: number | '' | null | undefined): string {
  if (val === '' || val === null || val === undefined) return ''
  const num = Math.floor(Number(val))
  if (!Number.isFinite(num)) return ''
  if (num === 0 && !props.showZero && !explicitZero.value) return ''
  if (props.plain) return String(num)
  if (num < 0) return `-${Math.abs(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

watch(
  () => props.modelValue,
  (val) => {
    if (val !== 0) {
      explicitZero.value = false
    } else if (!isFocused.value) {
      // Saat nilai direset ke 0 dari luar (mis. buka modal baru / ganti barang), tampilkan placeholder tipis
      explicitZero.value = false
    }
    if (isFocused.value && userCleared.value && (val === 0 || val === '')) {
      displayValue.value = ''
      return
    }
    displayValue.value = formatNumberDots(val)
  },
  { immediate: true },
)

function handleKeydown(ev: KeyboardEvent) {
  const el = inputRef.value
  if (!el) return
  if (ev.key === 'Backspace') {
    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? 0
    if (start === end && start > 0 && el.value[start - 1] === '.') {
      ev.preventDefault()
      const nextVal = el.value.slice(0, start - 2) + el.value.slice(start)
      applyFormattedInput(nextVal, start - 2)
    }
  }
}

function applyFormattedInput(raw: string, caretPos: number) {
  const digitsBeforeCaret = raw.slice(0, caretPos).replace(/\D/g, '').length
  const digits = raw.replace(/\D/g, '')

  if (!digits) {
    userCleared.value = true
    explicitZero.value = false
    displayValue.value = ''
    emit('update:modelValue', (props.allowEmpty ? '' : 0) as T)
    return
  }

  userCleared.value = false
  let numericVal = Number(digits.replace(/^0+(?=\d)/, ''))
  if (props.max !== undefined && Number.isFinite(props.max) && numericVal > props.max) {
    numericVal = Math.floor(props.max)
  }
  explicitZero.value = numericVal === 0
  const formatted = numericVal === 0 ? '0' : formatNumberDots(numericVal)
  displayValue.value = formatted
  emit('update:modelValue', numericVal as T)

  void nextTick(() => {
    const el = inputRef.value
    if (!el || document.activeElement !== el) return
    let seenDigits = 0
    let targetPos = formatted.length
    if (digitsBeforeCaret === 0) {
      targetPos = 0
    } else {
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i])) {
          seenDigits += 1
          if (seenDigits >= digitsBeforeCaret) {
            targetPos = i + 1
            break
          }
        }
      }
    }
    try {
      el.setSelectionRange(targetPos, targetPos)
    } catch {}
  })
}

function handleInput(ev: Event) {
  const el = ev.target as HTMLInputElement
  applyFormattedInput(el.value, el.selectionStart ?? el.value.length)
}

function handleFocus() {
  isFocused.value = true
}

function handleBlur() {
  isFocused.value = false
  if (displayValue.value === '') {
    userCleared.value = false
    explicitZero.value = false
    if (props.allowEmpty) {
      emit('update:modelValue', '' as T)
      displayValue.value = ''
    } else {
      emit('update:modelValue', 0 as T)
      displayValue.value = props.showZero ? '0' : ''
    }
    return
  }
  const num = Number(displayValue.value.replace(/\D/g, ''))
  if (Number.isFinite(num)) {
    displayValue.value = num === 0 && explicitZero.value ? '0' : formatNumberDots(num)
  }
}
</script>

<template>
  <input
    ref="inputRef"
    type="text"
    inputmode="numeric"
    autocomplete="off"
    :value="displayValue"
    :placeholder="placeholder"
    :required="required"
    :disabled="disabled"
    @keydown="handleKeydown"
    @input="handleInput"
    @focus="handleFocus"
    @blur="handleBlur"
  />
</template>
