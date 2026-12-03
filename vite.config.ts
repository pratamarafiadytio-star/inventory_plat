import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { IncomingMessage } from 'node:http'

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const SAFE_MEDIA_KEY = /^[a-zA-Z0-9._-]+$/
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_UPLOAD_BYTES + 256 * 1024) {
        reject(new Error('Ukuran file melebihi batas maksimal 5 MB.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function localMediaStoragePlugin(): Plugin {
  const uploadsDir = fileURLToPath(new URL('./uploads', import.meta.url))

  return {
    name: 'stokruang-local-media-storage',
    configureServer(server) {
      fs.mkdirSync(uploadsDir, { recursive: true })

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || ''
        const pathname = rawUrl.split('?')[0]

        if (pathname === '/api/media/upload' && req.method === 'POST') {
          try {

            const authCheck = await fetch('http://127.0.0.1:8181/api/auth/me', {
              headers: { cookie: req.headers.cookie || '' },
            })
            const authJson = (await authCheck.json().catch(() => ({ user: null }))) as { user: unknown }
            if (!authJson.user) {
              res.statusCode = 401
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Sesi login tidak ditemukan. Silakan login terlebih dahulu.' }))
              return
            }

            const bodyBuffer = await readRequestBody(req)
            const contentType = req.headers['content-type'] || ''
            const webReq = new Request('http://localhost/api/media/upload', {
              method: 'POST',
              headers: { 'content-type': contentType },
              body: new Uint8Array(bodyBuffer),
            })
            const formData = await webReq.formData()
            const file = formData.get('file')

            if (!(file instanceof File)) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'File gambar tidak ditemukan.' }))
              return
            }

            const ext = ALLOWED_IMAGE_MIME[file.type]
            if (!ext) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Format gambar harus JPG, PNG, WebP, atau GIF.' }))
              return
            }

            if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Ukuran gambar maksimal 5 MB.' }))
              return
            }

            const key = `item-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`
            const fileBuffer = Buffer.from(await file.arrayBuffer())
            fs.mkdirSync(uploadsDir, { recursive: true })
            fs.writeFileSync(path.join(uploadsDir, key), fileBuffer)

            res.statusCode = 201
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ url: `/api/media/${key}`, key, storage: 'local-disk' }))
          } catch (err) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Gagal menyimpan file di penyimpanan lokal.',
              }),
            )
          }
          return
        }

        if (pathname.startsWith('/api/media/') && req.method === 'GET') {
          const key = decodeURIComponent(pathname.slice('/api/media/'.length))
          if (!SAFE_MEDIA_KEY.test(key)) {
            res.statusCode = 400
            res.end('Invalid key')
            return
          }
          const targetPath = path.join(uploadsDir, key)
          if (!fs.existsSync(targetPath)) {
            res.statusCode = 404
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'File tidak ditemukan di penyimpanan lokal.' }))
            return
          }
          const ext = path.extname(key).toLowerCase()
          res.statusCode = 200
          res.setHeader('Content-Type', EXT_TO_MIME[ext] || 'application/octet-stream')
          res.setHeader('Cache-Control', 'public, max-age=3600')
          fs.createReadStream(targetPath).pipe(res)
          return
        }

        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), localMediaStoragePlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src/client', import.meta.url)),
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
    },
  },
  server: {
    port: 8080,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8181',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2022',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('html2canvas')) {
              return 'html2canvas'
            }
            if (id.includes('jspdf') || id.includes('dompurify')) {
              return 'pdf-vendor'
            }
            if (id.includes('lucide-vue-next')) {
              return 'icons'
            }
            if (id.includes('vue')) {
              return 'vue-vendor'
            }
          }
          return undefined
        },
      },
    },
  },
})
