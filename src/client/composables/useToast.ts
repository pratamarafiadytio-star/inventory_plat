import { reactive } from 'vue'

export interface ToastItem {
  id: number
  message: string
  type: 'success' | 'error' | 'info'
}

const toasts = reactive<ToastItem[]>([])
let nextId = 1

export function useToast() {
  function show(message: string, type: 'success' | 'error' | 'info' = 'info', duration = 3600) {
    const id = nextId++
    toasts.push({ id, message, type })
    window.setTimeout(() => {
      dismiss(id)
    }, duration)
  }

  function dismiss(id: number) {
    const idx = toasts.findIndex((t) => t.id === id)
    if (idx !== -1) toasts.splice(idx, 1)
  }

  return {
    toasts,
    show,
    success: (msg: string) => show(msg, 'success'),
    error: (msg: string) => show(msg, 'error', 5200),
    info: (msg: string) => show(msg, 'info'),
    dismiss,
  }
}
