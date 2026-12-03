const MAX_UPLOAD_DIMENSION = 960
const WEBP_QUALITY = 0.82
const MIN_COMPRESS_BYTES = 45 * 1024

const instantPreviewMap = new Map<string, string>()
const preloadedUrls = new Set<string>()
const preloadQueue: string[] = []
let activePreloads = 0
const MAX_CONCURRENT_PRELOADS = 6

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return ''
  return instantPreviewMap.get(url) || url
}

export function registerInstantMediaPreview(serverUrl: string, fileOrBlob: Blob): void {
  if (!serverUrl || typeof URL === 'undefined') return
  try {
    const prev = instantPreviewMap.get(serverUrl)
    if (prev) URL.revokeObjectURL(prev)
    const blobUrl = URL.createObjectURL(fileOrBlob)
    instantPreviewMap.set(serverUrl, blobUrl)
    preloadMediaUrls([serverUrl])
  } catch {}
}

function pumpPreloadQueue() {
  if (typeof Image === 'undefined') return
  while (activePreloads < MAX_CONCURRENT_PRELOADS && preloadQueue.length > 0) {
    const nextUrl = preloadQueue.shift()!
    activePreloads += 1
    const img = new Image()
    img.decoding = 'async'
    const done = () => {
      activePreloads -= 1
      pumpPreloadQueue()
    }
    img.onload = done
    img.onerror = done
    img.src = nextUrl
  }
}

export function preloadMediaUrls(urls: Array<string | undefined | null>): void {
  if (typeof window === 'undefined') return
  for (const raw of urls) {
    const url = (raw || '').trim()
    if (!url || preloadedUrls.has(url)) continue
    if (!url.startsWith('/api/media/') && !url.startsWith('http')) continue
    preloadedUrls.add(url)
    preloadQueue.push(url)
  }
  pumpPreloadQueue()
}

export async function compressImageForUpload(file: File): Promise<File> {
  if (
    typeof document === 'undefined' ||
    file.type === 'image/gif' ||
    file.size <= MIN_COMPRESS_BYTES ||
    !file.type.startsWith('image/')
  ) {
    return file
  }

  try {
    let sourceWidth = 0
    let sourceHeight = 0
    let drawSource: CanvasImageSource | null = null
    let cleanup: (() => void) | null = null

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file)
      sourceWidth = bitmap.width
      sourceHeight = bitmap.height
      drawSource = bitmap
      cleanup = () => bitmap.close()
    } else {
      const objUrl = URL.createObjectURL(file)
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('decode failed'))
        el.src = objUrl
      })
      sourceWidth = img.naturalWidth || img.width
      sourceHeight = img.naturalHeight || img.height
      drawSource = img
      cleanup = () => URL.revokeObjectURL(objUrl)
    }

    if (!drawSource || sourceWidth <= 0 || sourceHeight <= 0) {
      if (cleanup) cleanup()
      return file
    }

    const scale = Math.min(1, MAX_UPLOAD_DIMENSION / Math.max(sourceWidth, sourceHeight))
    const targetW = Math.max(1, Math.round(sourceWidth * scale))
    const targetH = Math.max(1, Math.round(sourceHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      if (cleanup) cleanup()
      return file
    }

    ctx.drawImage(drawSource, 0, 0, targetW, targetH)
    if (cleanup) cleanup()

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', WEBP_QUALITY)
    })

    if (!blob || blob.size >= file.size) {
      return file
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return new File([blob], `${baseName}.webp`, {
      type: 'image/webp',
      lastModified: Date.now(),
    })
  } catch {
    return file
  }
}
