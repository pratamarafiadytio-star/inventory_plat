import type {
  ActivityLogRecord,
  Item,
  PurchaseOrderSummary,
  RecipeRecord,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
} from '@shared/types'
import { formatDateID, formatDateTimeID, roleLabel } from './format'

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '')
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const lines = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))]
  // UTF-8 BOM agar Excel langsung membaca karakter Indonesia & simbol dengan benar
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export interface StockMovementRow {
  item: Item
  masukPeriode: number
  keluarPeriode: number
}

export function exportStockMovementCsv(rows: StockMovementRow[], dateFrom: string, dateTo: string): void {
  const periodLabel = dateFrom || dateTo ? `${dateFrom || 'awal'}_sd_${dateTo || 'sekarang'}` : 'semua'
  downloadCsvFile(
    `laporan-stok-mutasi-${periodLabel}.csv`,
    [
      'No',
      'Kode Barang',
      'Nama Barang',
      'Ukuran',
      'Satuan',
      'Harga Satuan (Rp)',
      'Stok Awal',
      'Masuk (Periode)',
      'Keluar (Periode)',
      'Stok Saat Ini',
    ],
    rows.map((r, i) => [
      i + 1,
      r.item.kode,
      r.item.nama,
      r.item.ukuran,
      r.item.satuan,
      r.item.harga,
      r.item.stok_awal,
      r.masukPeriode,
      r.keluarPeriode,
      r.item.stok,
    ]),
  )
}

export function exportStockInCsv(records: StockInRecord[]): void {
  downloadCsvFile(
    `laporan-barang-masuk-${new Date().toISOString().slice(0, 10)}.csv`,
    ['No', 'Kode/Batch', 'Tanggal', 'Sumber', 'Kode Barang', 'Nama Barang', 'Ukuran', 'Jumlah', 'Satuan', 'PIC', 'Waktu Input', 'Catatan'],
    records.map((r, i) => [
      i + 1,
      r.batch_code || r.recipe_code || '-',
      r.tanggal,
      r.source === 'recipe' ? 'Resep Atasan' : 'Manual',
      r.kode_barang,
      r.nama_barang,
      r.ukuran,
      r.jumlah,
      r.satuan,
      r.created_by_name || '-',
      formatDateTimeID(r.created_at),
      r.catatan || '-',
    ]),
  )
}

export function exportStockOutCsv(records: StockOutRecord[]): void {
  downloadCsvFile(
    `laporan-barang-keluar-${new Date().toISOString().slice(0, 10)}.csv`,
    ['No', 'Kode/Ref', 'Tanggal', 'Sumber', 'Kode Barang', 'Nama Barang', 'Ukuran', 'Jumlah', 'Satuan', 'Pemesan/PO', 'PIC', 'Waktu Input', 'Catatan'],
    records.map((r, i) => [
      i + 1,
      r.batch_code || r.po_number || r.recipe_code || '-',
      r.tanggal,
      r.source === 'po' ? 'Otomatis PO' : r.source === 'recipe' ? 'Resep Atasan' : 'Manual',
      r.kode_barang,
      r.nama_barang,
      r.ukuran,
      r.jumlah,
      r.satuan,
      r.source === 'po' ? `${r.po_number || ''} (${r.customer_name || ''})` : '-',
      r.created_by_name || '-',
      formatDateTimeID(r.created_at),
      r.catatan || '-',
    ]),
  )
}

export function exportPOsCsv(pos: PurchaseOrderSummary[]): void {
  downloadCsvFile(
    `laporan-pesanan-po-${new Date().toISOString().slice(0, 10)}.csv`,
    ['No', 'Nomor PO', 'Pemesan', 'Tanggal Pesan', 'Jumlah Invoice', 'Total Tagihan (Rp)', 'Sudah Dibayar (Rp)', 'Sisa Tagihan (Rp)', 'Status', 'PIC', 'Catatan'],
    pos.map((p, i) => [
      i + 1,
      p.po_number,
      p.customer_name,
      p.order_date,
      p.invoice_count,
      p.total_amount,
      p.paid_amount,
      p.remaining_amount,
      p.status,
      p.created_by_name || '-',
      p.notes || '-',
    ]),
  )
}

export function exportStockOpnamesCsv(records: StockOpnameRecord[]): void {
  downloadCsvFile(
    `laporan-stock-opname-${new Date().toISOString().slice(0, 10)}.csv`,
    ['No', 'Batch SO', 'Tanggal', 'Kode Barang', 'Nama Barang', 'Ukuran', 'Satuan', 'Stok Sistem', 'Stok Aktual', 'Selisih', 'Status Selisih', 'PIC', 'Waktu Input', 'Catatan'],
    records.map((r, i) => [
      i + 1,
      r.batch_code || '-',
      r.tanggal,
      r.kode_barang,
      r.nama_barang,
      r.ukuran,
      r.satuan,
      r.stok_sistem,
      r.stok_fisik,
      r.selisih,
      r.selisih > 0 ? 'Surplus' : r.selisih < 0 ? 'Kurang/Hilang' : 'Sesuai',
      r.created_by_name || '-',
      formatDateTimeID(r.created_at),
      r.catatan || '-',
    ]),
  )
}

export function exportRecipesCsv(recipes: RecipeRecord[]): void {
  const rows: Array<Array<unknown>> = []
  let idx = 1
  for (const r of recipes) {
    for (const it of r.items) {
      rows.push([
        idx++,
        r.recipe_code,
        r.recipe_type === 'in' ? 'Barang Masuk' : 'Barang Keluar',
        formatDateID(r.order_date),
        r.status === 'processed' ? 'Sudah Diproses' : r.status === 'cancelled' ? 'Dibatalkan' : 'Menunggu Proses',
        r.is_edited ? `Diubah (${r.edit_count}x) oleh ${r.edited_by_name}` : 'Asli',
        it.kode_barang,
        it.nama_barang,
        it.ukuran,
        it.qty,
        it.satuan,
        r.created_by_name,
        r.processed_by_name || '-',
        r.notes || '-',
      ])
    }
  }
  downloadCsvFile(
    `laporan-resep-atasan-${new Date().toISOString().slice(0, 10)}.csv`,
    ['No', 'Kode Resep', 'Jenis', 'Tanggal Pesan', 'Status', 'Tracking Perubahan', 'Kode Barang', 'Nama Barang', 'Ukuran', 'Qty', 'Satuan', 'Pembuat (Master)', 'Diproses Oleh', 'Catatan'],
    rows,
  )
}

export function exportActivitiesCsv(logs: ActivityLogRecord[]): void {
  downloadCsvFile(
    `laporan-riwayat-aktivitas-${new Date().toISOString().slice(0, 10)}.csv`,
    ['No', 'Waktu (Tanggal & Jam)', 'PIC', 'Email', 'Peran', 'Modul', 'Aksi', 'Referensi', 'Deskripsi'],
    logs.map((l, i) => [
      i + 1,
      formatDateTimeID(l.created_at),
      l.actor_name,
      l.actor_email,
      roleLabel(l.actor_role),
      l.module,
      l.action,
      l.entity_label || '-',
      l.description,
    ]),
  )
}
