# Stokruang — Aplikasi Inventori & Pesanan (PO)

Aplikasi manajemen stok gudang per barang & ukuran serta pencatatan pesanan pelanggan (**PO**) dengan dukungan multi-invoice, pembayaran bertahap, pembuatan dokumen PDF (**Invoice**, **Kwitansi**, **Laporan**), dan picker lokasi peta (**Leaflet**).

---

## Tech Stack

### 1. Frontend

- **Vue 3** (`vue 3.5`) — Composition API & `<script setup>`
- **Vue Router 4** (`vue-router 4.5`) — SPA routing + auth guard
- **TypeScript** (`typescript 5.7` + `vue-tsc`) — Type checking client & server
- **Vite 6** (`vite` + `@vitejs/plugin-vue`) — Dev server (`:8080`) & bundler frontend
- **CSS Custom** — Styling langsung di `src/client/styles/main.css` tanpa framework CSS eksternal (tanpa Tailwind/Bootstrap)

### 2. Backend / API

- **Hono** (`hono 4.7`) — REST API di `src/server/index.ts`
- **Cloudflare Workers / Pages Functions** (`dist/_worker.js` via `esbuild` & `wrangler 4`) — Menjalankan API & melayani aset statis SPA lewat binding `ASSETS`

### 3. Database, Storage & Keamanan

- **Supabase (PostgreSQL)** (`@supabase/supabase-js 2.49`) — Database utama beserta migrasi SQL di `supabase/migrations/0001_init_stokruang.sql`
- **Penyimpanan Foto Barang** (tanpa Supabase Storage):
  - **Produksi (Deploy Cloudflare)**: **Cloudflare R2** lewat binding `MEDIA_BUCKET` (`wrangler.jsonc`)
  - **Local Development (`npm run dev`)**: Penyimpanan lokal di folder `uploads/` (tanpa R2)
- **JWT Cookie Auth** (`hono/jwt` + `hono/cookie`) — Sesi login berbasis HttpOnly cookie
- **bcryptjs** (`bcryptjs 3.0`) — Hashing & verifikasi kata sandi

### 4. Library Fitur Pendukung

- **Lucide Vue Next** (`lucide-vue-next`) — Ikon UI
- **jsPDF & jsPDF-AutoTable** (`jspdf`, `jspdf-autotable`) — Ekspor PDF (Invoice, Kwitansi bernomor unik, Laporan Stok/Masuk/Keluar/Opname)
- **Leaflet** (`leaflet`) — Peta interaktif untuk picker lokasi gudang & pengiriman

---

## Menu & Fitur Utama

| Menu              | Fungsi                                                                                                                                                                                                                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dashboard**     | Ringkasan jumlah jenis barang, total stok, peringatan stok menipis, jumlah PO, dan ringkasan pembayaran.                                                                                                                                                                                                                      |
| **Data Barang**   | Kelola kode, nama, ukuran, satuan, harga, foto, dan stok awal. Kombinasi `kode + ukuran` dijamin unik.                                                                                                                                                                                                                        |
| **Barang Masuk**  | Catat penerimaan barang; stok bertambah otomatis saat transaksi disimpan.                                                                                                                                                                                                                                                     |
| **Barang Keluar** | Catat pengeluaran manual dan lihat riwayat pengeluaran otomatis dari PO.                                                                                                                                                                                                                                                      |
| **Pesanan / PO**  | Buat PO otomatis (`PO-00001`), tambah pesanan ke PO yang sama (pilih invoice existing atau buat invoice baru `INV-PO-00001-02`), validasi stok atomik, riwayat terurut tanggal terlama ke terbaru, pembayaran bertahap, status gabungan (`Belum bayar`, `Sebagian`, `Lunas`), serta unduh **Invoice PDF** & **Kwitansi PDF**. |
| **Stock Opname**  | Input hasil hitung fisik per barang & ukuran; sistem menghitung selisih dan menyesuaikan stok.                                                                                                                                                                                                                                |
| **Pengaturan**    | Ubah harga & foto barang (harga pada baris PO lama tetap terkunci sesuai saat dipesan), profil gudang, ambang stok menipis, serta titik lokasi peta Leaflet.                                                                                                                                                                  |

---

## Persiapan & Menjalankan Secara Lokal

### 1. Install Dependencies

```bash
npm install
```

### 2. Konfigurasi Environment Lokal (`.dev.vars`)

Salin `.dev.vars.example` menjadi `.dev.vars`:

```bash
cp .dev.vars.example .dev.vars
```

Lalu isi 3 variabel wajib berikut di `.dev.vars`:

```env
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
JWT_SECRET=ganti-dengan-secret-acak-minimal-32-karakter
```

> **Catatan:** Jika `SUPABASE_URL` masih berupa placeholder, aplikasi otomatis berjalan dalam **Mode Demo Lokal** (in-memory) agar langsung bisa dicoba. Untuk persistensi PostgreSQL, isi kredensial project Supabase Anda.

### 3. Jalankan Migrasi Database Supabase

Buka **Supabase Dashboard → SQL Editor**, lalu jalankan isi file:

- `supabase/migrations/0001_init_stokruang.sql`

### 4. Jalankan Dev Server

```bash
npm run dev
```

Perintah ini menjalankan dua server sekaligus lewat `concurrently`:

- **Frontend (Vite)**: `http://localhost:8080` (otomatis proxy `/api/*` ke `:8181`)
- **Backend Worker (Wrangler + esbuild watch)**: `http://127.0.0.1:8181`

Akun bawaan saat database masih kosong:

- **Email**: `admin@stokruang.id`
- **Kata Sandi**: `admin123`

---

## Folder & File yang Dibuat Otomatis (`.gitignore`)

Folder/file berikut **tidak perlu di-push ke Git** karena dibuat otomatis di masing-masing mesin:

| Folder / File                          | Kapan Dibuat?                                                                | Keterangan                                              |
| -------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| `node_modules/`                        | Otomatis saat `npm install`                                                  | Dependensi NPM.                                         |
| `dist/` (`dist/_worker.js` & aset web) | Otomatis saat `npm run dev` (worker), `npm run build`, atau `npm run deploy` | Hasil build frontend Vite & bundle worker esbuild.      |
| `.wrangler/`                           | Otomatis saat `npm run dev` / `wrangler dev`                                 | State & cache lokal Wrangler.                           |
| `uploads/`                             | Otomatis saat `npm run dev`                                                  | Penyimpanan lokal foto barang khusus local development. |
| `.dev.vars`                            | Dibuat manual sekali dari `.dev.vars.example`                                | Variabel rahasia lokal (tidak boleh di-commit).         |

---

## Daftar Script NPM

| Perintah               | Fungsi                                                                       |
| ---------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`          | Menjalankan frontend (`:8080`) + worker (`:8181`) bersamaan.                 |
| `npm run typecheck`    | Menjalankan type checking `vue-tsc` (client) & `tsc` (server).               |
| `npm run build`        | Build frontend (`vite build`) dan bundle worker (`dist/_worker.js`).         |
| `npm run deploy`       | Build penuh + deploy ke **Cloudflare Workers** (`wrangler deploy`).          |
| `npm run deploy:pages` | Build penuh + deploy ke **Cloudflare Pages** (`wrangler pages deploy dist`). |

---

## Deployment ke Cloudflare (Production)

1. **Buat bucket Cloudflare R2** (sesuai `bucket_name` di `wrangler.jsonc`):
   ```bash
   npx wrangler r2 bucket create stokruang-media
   ```
2. **Atur Environment Secrets di Cloudflare** (jangan disimpan di repo):
   Atur lewat **Cloudflare Dashboard → Settings → Variables and Secrets** atau via CLI:
   ```bash
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put JWT_SECRET
   ```
   Semua variabel dibaca lewat `c.env` di `src/server/index.ts` bersama binding `ASSETS` dan `MEDIA_BUCKET`.
3. **Deploy aplikasi**:
   - Cloudflare Workers:
     ```bash
     npm run deploy
     ```
   - Cloudflare Pages:
     ```bash
     npm run deploy:pages
     ```
