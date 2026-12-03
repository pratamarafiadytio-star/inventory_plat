import { reactive } from 'vue'
import { api } from '@/lib/api'

interface BrandingState {
  storeName: string
  storeLogo: string
  storeTagline: string
  loaded: boolean
}

const branding = reactive<BrandingState>({
  storeName: 'Stokruang',
  storeLogo: '',
  storeTagline: 'Inventori & Pesanan',
  loaded: false,
})

let inflight: Promise<void> | null = null

function syncDocumentHead() {
  if (typeof document === 'undefined') return
  const titleBase = branding.storeName || 'Stokruang'
  document.title = `${titleBase} — ${branding.storeTagline || 'Inventori & Pesanan'}`

  let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']")
  if (branding.storeLogo) {
    if (!link) {
      link = document.createElement('link')
      link.rel = 'icon'
      document.head.appendChild(link)
    }
    link.href = branding.storeLogo
  } else if (link) {
    link.remove()
  }
}

export function resizeLogoToDataUrl(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Format file logo harus berupa gambar (PNG, JPG, WebP, atau SVG).'))
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('Ukuran file logo maksimal 5 MB.'))
      return
    }
    const objUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          URL.revokeObjectURL(objUrl)
          reject(new Error('Gagal memproses gambar logo.'))
          return
        }
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/png')
        URL.revokeObjectURL(objUrl)
        resolve(dataUrl)
      } catch (err) {
        URL.revokeObjectURL(objUrl)
        reject(err instanceof Error ? err : new Error('Gagal mengonversi logo.'))
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objUrl)
      reject(new Error('File gambar tidak dapat dibaca.'))
    }
    img.src = objUrl
  })
}

export function useBranding() {
  async function loadBranding(force = false): Promise<void> {
    if (branding.loaded && !force) return
    if (inflight && !force) return inflight
    inflight = api.branding
      .get()
      .then((res) => {
        branding.storeName = res.store_name || 'Stokruang'
        branding.storeLogo = res.store_logo || ''
        branding.storeTagline = res.store_tagline || 'Inventori & Pesanan'
        branding.loaded = true
        syncDocumentHead()
      })
      .catch(() => {
        branding.loaded = true
      })
      .finally(() => {
        inflight = null
      })
    return inflight
  }

  function applyBranding(next: { store_name?: string; store_logo?: string; store_tagline?: string }) {
    if (next.store_name !== undefined) branding.storeName = next.store_name || 'Stokruang'
    if (next.store_logo !== undefined) branding.storeLogo = next.store_logo || ''
    if (next.store_tagline !== undefined) branding.storeTagline = next.store_tagline || 'Inventori & Pesanan'
    branding.loaded = true
    syncDocumentHead()
  }

  return {
    branding,
    loadBranding,
    applyBranding,
  }
}
