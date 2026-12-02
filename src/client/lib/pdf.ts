import jsPDF from 'jspdf'
import autoTable, { type UserOptions } from 'jspdf-autotable'
import type {
  ActivityLogRecord,
  AppSettings,
  Item,
  POInvoiceSummary,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  RecipeRecord,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
} from '@shared/types'
import { formatDateID, formatDateTimeID, formatRupiah, roleLabel, terbilangRupiah } from './format'

interface JsPDFWithAutoTable extends jsPDF {
  lastAutoTable?: { finalY: number }
}

const A4_MARGIN = { top: 16, right: 14, bottom: 22, left: 14 }
const A4_TABLE_WIDTH = 182 // 210mm - 14mm left - 14mm right

/**
 * jsPDF built-in Helvetica font only supports WinAnsi / Latin-1 (<= 0xFF).
 * Any Unicode arrow or symbol like '→', '•', '—', '≤' forces UTF-16BE wide-spacing
 * and overflows past the right page edge. Sanitize all text before drawing to PDF.
 */
export function pdfSafeText(input: unknown): string {
  if (input === null || input === undefined) return ''
  return String(input)
    .replace(/\u2192|\u2794|\u279C|\u27A1/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/\u2014|\u2013|\u2212/g, '-')
    .replace(/\u2022|\u25CF|\u25AA/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00D7/g, 'x')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
}

function sanitizeCell(cell: unknown): unknown {
  if (typeof cell === 'string') return pdfSafeText(cell)
  if (cell && typeof cell === 'object' && 'content' in (cell as Record<string, unknown>)) {
    const obj = cell as Record<string, unknown>
    return { ...obj, content: pdfSafeText(obj.content) }
  }
  return cell
}

function safeAutoTable(doc: JsPDFWithAutoTable, options: UserOptions) {
  const cleanHead = Array.isArray(options.head)
    ? options.head.map((row) => (Array.isArray(row) ? row.map(sanitizeCell) : row))
    : options.head
  const cleanBody = Array.isArray(options.body)
    ? options.body.map((row) => (Array.isArray(row) ? row.map(sanitizeCell) : row))
    : options.body

  autoTable(doc, {
    margin: A4_MARGIN,
    tableWidth: A4_TABLE_WIDTH,
    rowPageBreak: 'avoid',
    ...options,
    head: cleanHead as UserOptions['head'],
    body: cleanBody as UserOptions['body'],
    styles: {
      font: 'helvetica',
      overflow: 'linebreak',
      cellPadding: { top: 2.1, right: 2.2, bottom: 2.1, left: 2.2 },
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
      ...(options.styles || {}),
    },
    headStyles: {
      fontStyle: 'bold',
      textColor: 255,
      halign: 'left',
      ...(options.headStyles || {}),
    },
    bodyStyles: {
      textColor: [17, 34, 28],
      ...(options.bodyStyles || {}),
    },
  })
}

function drawHeader(doc: jsPDF, settings: AppSettings | null, title: string, docNumber?: string) {
  const storeName = pdfSafeText(settings?.store_name || 'Stokruang')
  const storeAddress = pdfSafeText(settings?.store_address || '')
  const storePhone = pdfSafeText(settings?.store_phone || '')

  doc.setFillColor(15, 23, 42)
  doc.rect(0, 0, 210, 32, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text(storeName, 14, 14, { maxWidth: 96 })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  if (storeAddress) doc.text(storeAddress, 14, 20.5, { maxWidth: 98 })
  if (storePhone) doc.text(`Telp: ${storePhone}`, 14, 26)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13.5)
  doc.text(pdfSafeText(title), 196, 14.5, { align: 'right' })

  if (docNumber) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(153, 246, 228)
    doc.text(pdfSafeText(docNumber), 196, 22.5, { align: 'right' })
  }

  doc.setTextColor(15, 23, 42)
}

function addPageFooters(doc: jsPDF, storeName: string) {
  const totalPages = doc.getNumberOfPages()
  const printedAt = pdfSafeText(formatDateTimeID(new Date().toISOString()))
  const cleanStore = pdfSafeText(storeName || 'Stokruang')
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.25)
    doc.line(14, 284, 196, 284)
    doc.setFontSize(7.8)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(115, 126, 122)
    doc.text(`${cleanStore}  |  Dicetak ${printedAt}`, 14, 289.5)
    doc.text(`Halaman ${p} / ${totalPages}`, 196, 289.5, { align: 'right' })
  }
}

async function loadImageAsJpegDataUrl(url: string): Promise<string | null> {
  if (!url) return null
  try {
    const res = await fetch(url, { credentials: 'include' })
    if (!res.ok) return null
    const blob = await res.blob()
    const objUrl = URL.createObjectURL(blob)
    try {
      const dataUrl = await new Promise<string | null>((resolve) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.onload = () => {
          try {
            const size = 128
            const canvas = document.createElement('canvas')
            canvas.width = size
            canvas.height = size
            const ctx = canvas.getContext('2d')
            if (!ctx) return resolve(null)
            ctx.fillStyle = '#ffffff'
            ctx.fillRect(0, 0, size, size)
            const scale = Math.min(size / img.width, size / img.height)
            const w = img.width * scale
            const h = img.height * scale
            ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
            resolve(canvas.toDataURL('image/jpeg', 0.85))
          } catch {
            resolve(null)
          }
        }
        img.onerror = () => resolve(null)
        img.src = objUrl
      })
      return dataUrl
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  } catch {
    return null
  }
}

export async function downloadInvoicePdf(
  po: PurchaseOrderDetail,
  invoice: POInvoiceSummary,
  settings: AppSettings | null,
  itemsList?: Item[],
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'INVOICE', invoice.invoice_number)

  // Metadata box
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.roundedRect(14, 38, 182, 26, 2, 2, 'FD')

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(100, 116, 139)
  doc.text('PEMESAN', 18, 44.5)
  doc.text('NOMOR PO', 96, 44.5)
  doc.text('STATUS INVOICE', 150, 44.5)

  doc.setFontSize(10.5)
  doc.setTextColor(15, 23, 42)
  doc.text(pdfSafeText(po.customer_name), 18, 51.5, { maxWidth: 74 })
  doc.text(pdfSafeText(po.po_number), 96, 51.5)
  doc.text(pdfSafeText(invoice.status), 150, 51.5)

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(71, 85, 105)
  doc.text(pdfSafeText(`Tanggal PO: ${formatDateID(po.order_date)}`), 18, 59)
  doc.text(pdfSafeText(`Dicetak: ${formatDateID(new Date().toISOString().slice(0, 10))}`), 150, 59)

  // Map foto barang per baris invoice
  const photoById = new Map<string, string>()
  const photoByKey = new Map<string, string>()
  for (const it of itemsList || []) {
    if (it.foto) {
      photoById.set(it.id, it.foto)
      photoByKey.set(`${it.kode.toLowerCase()}::${it.ukuran.toLowerCase()}`, it.foto)
    }
  }
  const rowPhotos = await Promise.all(
    invoice.items.map((it) => {
      const url =
        photoById.get(it.item_id) ||
        photoByKey.get(`${(it.kode_barang || '').toLowerCase()}::${(it.ukuran || '').toLowerCase()}`) ||
        ''
      return loadImageAsJpegDataUrl(url)
    }),
  )
  const hasAnyPhoto = rowPhotos.some(Boolean)

  const rows = invoice.items.map((it, idx) => [
    String(idx + 1),
    rowPhotos[idx] ? '' : '-',
    formatDateID(it.order_date),
    `${it.nama_barang} (${it.ukuran})\n[${it.kode_barang}]`,
    `${it.qty} ${it.satuan}`,
    formatRupiah(it.unit_price),
    formatRupiah(it.subtotal),
  ])

  // Total width = 9 + 16 + 26 + 53 + 22 + 28 + 28 = 182mm
  safeAutoTable(doc, {
    startY: 70,
    head: [['No', 'Foto', 'Tgl Pesan', 'Barang & Ukuran', 'Jumlah', 'Harga Satuan', 'Subtotal']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [10, 99, 75], fontSize: 8.2 },
    bodyStyles: {
      fontSize: 8.2,
      minCellHeight: hasAnyPhoto ? 16 : 9,
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 26 },
      3: { cellWidth: 53 },
      4: { cellWidth: 22, halign: 'right' },
      5: { cellWidth: 28, halign: 'right' },
      6: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 1) {
        const imgData = rowPhotos[data.row.index]
        if (imgData) {
          const imgSize = 12
          const x = data.cell.x + (data.cell.width - imgSize) / 2
          const y = data.cell.y + (data.cell.height - imgSize) / 2
          try {
            doc.addImage(imgData, 'JPEG', x, y, imgSize, imgSize)
            doc.setDrawColor(226, 232, 240)
            doc.rect(x, y, imgSize, imgSize)
          } catch {
            // abaikan jika gambar gagal digambar
          }
        }
      }
    },
  })

  let afterTableY = (doc.lastAutoTable?.finalY ?? 110) + 8
  if (afterTableY > 240) {
    doc.addPage()
    afterTableY = 18
  }

  // Summary Box
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(203, 213, 225)
  doc.roundedRect(116, afterTableY, 80, 32, 2, 2, 'FD')

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(71, 85, 105)
  doc.text('Total Invoice', 121, afterTableY + 8)
  doc.text('Jumlah Dibayar', 121, afterTableY + 16)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(15, 23, 42)
  doc.text('Sisa Tagihan', 121, afterTableY + 25)

  doc.setFont('helvetica', 'normal')
  doc.text(pdfSafeText(formatRupiah(invoice.total_amount)), 191, afterTableY + 8, { align: 'right' })
  doc.setTextColor(13, 148, 136)
  doc.text(pdfSafeText(formatRupiah(invoice.paid_amount)), 191, afterTableY + 16, { align: 'right' })
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(
    invoice.remaining_amount > 0 ? 185 : 13,
    invoice.remaining_amount > 0 ? 28 : 148,
    invoice.remaining_amount > 0 ? 28 : 136,
  )
  doc.text(pdfSafeText(formatRupiah(invoice.remaining_amount)), 191, afterTableY + 25, { align: 'right' })

  if (invoice.payments.length > 0) {
    let payY = afterTableY + 42
    if (payY > 250) {
      doc.addPage()
      payY = 18
    }
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(15, 23, 42)
    doc.text('Riwayat Pembayaran Invoice Ini', 14, payY)

    // Total width = 34 + 30 + 32 + 32 + 54 = 182mm
    safeAutoTable(doc, {
      startY: payY + 3,
      head: [['No. Kwitansi', 'Tanggal Bayar', 'Nominal Diterima', 'Sisa Setelah Bayar', 'Catatan']],
      body: invoice.payments.map((p) => [
        p.receipt_number,
        formatDateID(p.payment_date),
        formatRupiah(p.amount),
        formatRupiah(p.remaining_after),
        p.notes || '-',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 8.2 },
      bodyStyles: { fontSize: 8.2 },
      columnStyles: {
        0: { cellWidth: 34 },
        1: { cellWidth: 30 },
        2: { cellWidth: 32, halign: 'right' },
        3: { cellWidth: 32, halign: 'right' },
        4: { cellWidth: 54 },
      },
    })
  }

  addPageFooters(doc, storeName)
  doc.save(`${invoice.invoice_number}.pdf`)
}

export function downloadReceiptPdf(
  po: PurchaseOrderDetail,
  payment: POPaymentRecord,
  settings: AppSettings | null,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' })

  const storeName = pdfSafeText(settings?.store_name || 'Stokruang')
  const storeAddress = pdfSafeText(settings?.store_address || '')
  const storePhone = pdfSafeText(settings?.store_phone || '')

  // Top banner
  doc.setFillColor(15, 23, 42)
  doc.rect(0, 0, 210, 26, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(storeName, 14, 12)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text([storeAddress, storePhone ? `Telp: ${storePhone}` : ''].filter(Boolean).join('  |  '), 14, 19, {
    maxWidth: 112,
  })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('KWITANSI PEMBAYARAN', 196, 12, { align: 'right' })
  doc.setFontSize(10)
  doc.setTextColor(153, 246, 228)
  doc.text(pdfSafeText(payment.receipt_number), 196, 19, { align: 'right' })

  // Receipt details card
  doc.setDrawColor(203, 213, 225)
  doc.setFillColor(248, 250, 252)
  doc.roundedRect(14, 33, 182, 82, 3, 3, 'FD')

  const rows: Array<[string, string]> = [
    ['Sudah diterima dari', po.customer_name],
    ['Nomor PO', po.po_number],
    ['Invoice Tujuan', payment.invoice_number],
    ['Tanggal Pembayaran', formatDateID(payment.payment_date)],
    ['Nominal Diterima', formatRupiah(payment.amount)],
    ['Terbilang', terbilangRupiah(payment.amount)],
    ['Sisa Tagihan Setelah Pembayaran', formatRupiah(payment.remaining_after)],
    ['Keterangan', payment.notes || 'Pembayaran pesanan'],
  ]

  let y = 43
  for (const [label, value] of rows) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(71, 85, 105)
    doc.text(pdfSafeText(label), 20, y)
    doc.text(':', 76, y)

    doc.setFont('helvetica', label === 'Nominal Diterima' || label === 'Sisa Tagihan Setelah Pembayaran' ? 'bold' : 'normal')
    doc.setTextColor(15, 23, 42)
    doc.text(pdfSafeText(value), 81, y, { maxWidth: 108 })
    y += 9
  }

  // Highlight amount badge
  doc.setFillColor(240, 253, 250)
  doc.setDrawColor(13, 148, 136)
  doc.roundedRect(14, 121, 90, 16, 2, 2, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(13, 148, 136)
  doc.text(pdfSafeText(`Diterima: ${formatRupiah(payment.amount)}`), 20, 131)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(100, 116, 139)
  doc.text('Petugas Penerima,', 166, 125, { align: 'center' })
  doc.line(142, 138, 190, 138)
  doc.text(storeName, 166, 143, { align: 'center' })

  doc.save(`${payment.receipt_number}-${payment.invoice_number}.pdf`)
}

export function downloadStockReportPdf(items: Item[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'LAPORAN STOK BARANG', formatDateID(new Date().toISOString().slice(0, 10)))

  // Total width = 10 + 22 + 46 + 20 + 18 + 26 + 20 + 20 = 182mm
  safeAutoTable(doc, {
    startY: 38,
    head: [['No', 'Kode', 'Nama Barang', 'Ukuran', 'Satuan', 'Harga', 'Stok Awal', 'Stok Kini']],
    body: items.map((it, i) => [
      String(i + 1),
      it.kode,
      it.nama,
      it.ukuran,
      it.satuan,
      formatRupiah(it.harga),
      String(it.stok_awal),
      String(it.stok),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 46 },
      3: { cellWidth: 20 },
      4: { cellWidth: 18 },
      5: { cellWidth: 26, halign: 'right' },
      6: { cellWidth: 20, halign: 'right' },
      7: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-stok-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockInReportPdf(records: StockInRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'LAPORAN BARANG MASUK', formatDateID(new Date().toISOString().slice(0, 10)))

  // Total width = 9 + 25 + 24 + 46 + 22 + 24 + 32 = 182mm
  safeAutoTable(doc, {
    startY: 38,
    head: [['No', 'Tanggal', 'Kode/Resep', 'Barang & Ukuran', 'Jumlah', 'PIC', 'Catatan']],
    body: records.map((r, i) => [
      String(i + 1),
      formatDateID(r.tanggal),
      r.batch_code || r.recipe_code || r.kode_barang || '-',
      `${r.nama_barang} (${r.ukuran}) [${r.kode_barang}]`,
      `+${r.jumlah} ${r.satuan}`,
      r.created_by_name || '-',
      r.catatan || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [10, 99, 75], fontSize: 8 },
    bodyStyles: { fontSize: 7.8 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 25 },
      2: { cellWidth: 24 },
      3: { cellWidth: 46 },
      4: { cellWidth: 22, halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
      5: { cellWidth: 24 },
      6: { cellWidth: 32 },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-barang-masuk-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockOutReportPdf(records: StockOutRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'LAPORAN BARANG KELUAR', formatDateID(new Date().toISOString().slice(0, 10)))

  // Total width = 9 + 25 + 22 + 46 + 22 + 58 = 182mm
  safeAutoTable(doc, {
    startY: 38,
    head: [['No', 'Tanggal', 'Sumber', 'Barang & Ukuran', 'Jumlah', 'Referensi / Catatan']],
    body: records.map((r, i) => [
      String(i + 1),
      formatDateID(r.tanggal),
      r.source === 'po' ? 'Otomatis PO' : r.source === 'recipe' ? 'Resep Atasan' : 'Manual',
      `${r.nama_barang} (${r.ukuran}) [${r.kode_barang}]`,
      `-${r.jumlah} ${r.satuan}`,
      r.source === 'po'
        ? `${r.po_number || ''} / ${r.invoice_number || ''} (${r.customer_name || ''})`
        : r.source === 'recipe'
          ? `${r.recipe_code || ''}${r.catatan ? ' - ' + r.catatan : ''}`
          : r.catatan || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [185, 28, 28], fontSize: 8 },
    bodyStyles: { fontSize: 7.8 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 25 },
      2: { cellWidth: 22 },
      3: { cellWidth: 46 },
      4: { cellWidth: 22, halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] },
      5: { cellWidth: 58 },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-barang-keluar-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockOpnameReportPdf(
  records: StockOpnameRecord[],
  settings: AppSettings | null,
  periodText?: string,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const headerPeriod = periodText || formatDateID(new Date().toISOString().slice(0, 10))
  drawHeader(doc, settings, 'LAPORAN STOCK OPNAME', headerPeriod)

  const surplusCount = records.filter((r) => r.selisih > 0).length
  const kurangCount = records.filter((r) => r.selisih < 0).length
  const sesuaiCount = records.filter((r) => r.selisih === 0).length

  const y = drawReportMetaBanner(doc, headerPeriod, `${records.length} baris Stock Opname`, [
    { label: 'Surplus (+)', value: String(surplusCount) },
    { label: 'Kurang (-)', value: String(kurangCount) },
    { label: 'Sesuai (0)', value: String(sesuaiCount) },
  ])

  // Total width = 8 + 22 + 20 + 36 + 17 + 17 + 17 + 19 + 26 = 182mm
  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'Tanggal', 'Batch', 'Barang & Ukuran', 'Sistem', 'Aktual', 'Selisih', 'PIC', 'Catatan']],
    body: records.map((r, i) => [
      String(i + 1),
      formatDateID(r.tanggal),
      r.batch_code || '-',
      `${r.nama_barang} (${r.ukuran}) [${r.kode_barang}]`,
      `${r.stok_sistem} ${r.satuan}`,
      `${r.stok_fisik} ${r.satuan}`,
      `${r.selisih > 0 ? '+' : ''}${r.selisih} ${r.satuan}`,
      r.created_by_name || '-',
      r.catatan || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [10, 99, 75], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.4 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 20 },
      3: { cellWidth: 36 },
      4: { cellWidth: 17, halign: 'right' },
      5: { cellWidth: 17, halign: 'right' },
      6: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 19 },
      8: { cellWidth: 26 },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-stock-opname-${new Date().toISOString().slice(0, 10)}.pdf`)
}

function drawReportMetaBanner(
  doc: jsPDF,
  periodText: string,
  filterText: string,
  summaryChips: Array<{ label: string; value: string }>,
): number {
  doc.setFillColor(244, 248, 246)
  doc.setDrawColor(198, 224, 212)
  doc.roundedRect(14, 36, 182, 22, 2.5, 2.5, 'FD')

  doc.setFontSize(8.4)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(8, 76, 59)
  doc.text(pdfSafeText(`Periode: ${periodText}`), 18, 42.5, { maxWidth: 174 })
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(71, 85, 105)
  doc.text(pdfSafeText(`Filter Barang: ${filterText}`), 18, 48, { maxWidth: 174 })

  if (summaryChips.length > 0) {
    const startX = 18
    const step = Math.floor(174 / summaryChips.length)
    summaryChips.forEach((chip, i) => {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.2)
      doc.setTextColor(17, 34, 28)
      doc.text(pdfSafeText(`${chip.label}: ${chip.value}`), startX + i * step, 54.5, { maxWidth: step - 2 })
    })
  }
  return 63
}

function drawSectionHeading(
  doc: JsPDFWithAutoTable,
  y: number,
  title: string,
  accent: [number, number, number] = [10, 99, 75],
): number {
  let nextY = y
  if (nextY > 256) {
    doc.addPage()
    nextY = 18
  }
  doc.setFillColor(accent[0], accent[1], accent[2])
  doc.rect(14, nextY - 3.5, 3, 5.5, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.2)
  doc.setTextColor(17, 34, 28)
  doc.text(pdfSafeText(title), 19.5, nextY + 0.5, { maxWidth: 176 })
  return nextY + 5
}

export interface StockMovementPdfOptions {
  items: Item[]
  stockIn: StockInRecord[]
  stockOut: StockOutRecord[]
  settings: AppSettings | null
  dateFrom: string
  dateTo: string
  selectedNames: string[]
  includeDetails?: boolean
}

export function downloadStockMovementReportPdf(opts: StockMovementPdfOptions): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = opts.settings?.store_name || 'Stokruang'
  const periodText =
    opts.dateFrom && opts.dateTo
      ? `${formatDateID(opts.dateFrom)} s/d ${formatDateID(opts.dateTo)}`
      : opts.dateFrom
        ? `Mulai ${formatDateID(opts.dateFrom)}`
        : opts.dateTo
          ? `Sampai ${formatDateID(opts.dateTo)}`
          : 'Semua Tanggal'
  const filterText =
    opts.selectedNames.length === 0
      ? 'Semua Nama Barang'
      : opts.selectedNames.length <= 4
        ? opts.selectedNames.join(', ')
        : `${opts.selectedNames.slice(0, 3).join(', ')} (+${opts.selectedNames.length - 3} lainnya)`

  drawHeader(doc, opts.settings, 'LAPORAN STOK & MUTASI', periodText)

  const inByItem = new Map<string, number>()
  for (const r of opts.stockIn) {
    inByItem.set(r.item_id, (inByItem.get(r.item_id) ?? 0) + r.jumlah)
  }
  const outByItem = new Map<string, number>()
  for (const r of opts.stockOut) {
    outByItem.set(r.item_id, (outByItem.get(r.item_id) ?? 0) + r.jumlah)
  }

  const totalMasuk = opts.stockIn.reduce((s, r) => s + r.jumlah, 0)
  const totalKeluar = opts.stockOut.reduce((s, r) => s + r.jumlah, 0)
  const totalStokNow = opts.items.reduce((s, it) => s + it.stok, 0)

  let y = drawReportMetaBanner(doc, periodText, filterText, [
    { label: 'Jenis Barang', value: String(opts.items.length) },
    { label: 'Masuk Periode', value: `+${totalMasuk.toLocaleString('id-ID')}` },
    { label: 'Keluar Periode', value: `-${totalKeluar.toLocaleString('id-ID')}` },
    { label: 'Stok Saat Ini', value: totalStokNow.toLocaleString('id-ID') },
  ])

  y = drawSectionHeading(doc, y, '1. Ringkasan Stok Saat Ini & Mutasi Periode')
  // Total width = 8 + 18 + 36 + 15 + 14 + 16 + 16 + 16 + 21 + 22 = 182mm
  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'Kode', 'Nama Barang', 'Ukuran', 'Satuan', 'Awal', 'Masuk', 'Keluar', 'Stok Kini', 'Harga']],
    body: opts.items.map((it, i) => {
      const m = inByItem.get(it.id) ?? 0
      const k = outByItem.get(it.id) ?? 0
      return [
        String(i + 1),
        it.kode,
        it.nama,
        it.ukuran,
        it.satuan,
        String(it.stok_awal),
        m > 0 ? `+${m}` : '0',
        k > 0 ? `-${k}` : '0',
        `${it.stok} ${it.satuan}`,
        formatRupiah(it.harga),
      ]
    }),
    theme: 'grid',
    headStyles: { fillColor: [10, 99, 75], fontSize: 7.6 },
    bodyStyles: { fontSize: 7.6 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 18 },
      2: { cellWidth: 36 },
      3: { cellWidth: 15 },
      4: { cellWidth: 14 },
      5: { cellWidth: 16, halign: 'right' },
      6: { cellWidth: 16, halign: 'right', textColor: [4, 120, 87], fontStyle: 'bold' },
      7: { cellWidth: 16, halign: 'right', textColor: [185, 28, 28], fontStyle: 'bold' },
      8: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 22, halign: 'right' },
    },
  })

  if (opts.includeDetails !== false) {
    y = (doc.lastAutoTable?.finalY ?? y + 20) + 10
    y = drawSectionHeading(doc, y, `2. Rincian Barang Masuk pada Periode (${opts.stockIn.length} transaksi)`, [4, 120, 87])
    if (opts.stockIn.length > 0) {
      // Total width = 8 + 22 + 22 + 18 + 38 + 20 + 22 + 32 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['No', 'Tanggal', 'Kode/Resep', 'Sumber', 'Barang & Ukuran', 'Jumlah', 'PIC', 'Catatan']],
        body: opts.stockIn.map((r, i) => [
          String(i + 1),
          formatDateID(r.tanggal),
          r.batch_code || r.recipe_code || '-',
          r.source === 'recipe' ? 'Resep' : 'Manual',
          `${r.nama_barang} (${r.ukuran}) [${r.kode_barang}]`,
          `+${r.jumlah} ${r.satuan}`,
          r.created_by_name || '-',
          r.catatan || '-',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [4, 120, 87], fontSize: 7.4 },
        bodyStyles: { fontSize: 7.4 },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 22 },
          2: { cellWidth: 22 },
          3: { cellWidth: 18 },
          4: { cellWidth: 38 },
          5: { cellWidth: 20, halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
          6: { cellWidth: 22 },
          7: { cellWidth: 32 },
        },
      })
    } else {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.2)
      doc.setTextColor(110, 120, 116)
      doc.text('Tidak ada transaksi barang masuk pada periode dan filter yang dipilih.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }

    y = (doc.lastAutoTable?.finalY ?? y + 16) + 10
    y = drawSectionHeading(doc, y, `3. Rincian Barang Keluar pada Periode (${opts.stockOut.length} transaksi)`, [185, 28, 28])
    if (opts.stockOut.length > 0) {
      // Total width = 8 + 22 + 22 + 18 + 38 + 20 + 22 + 32 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['No', 'Tanggal', 'Kode/Ref', 'Sumber', 'Barang & Ukuran', 'Jumlah', 'PIC', 'Keterangan']],
        body: opts.stockOut.map((r, i) => [
          String(i + 1),
          formatDateID(r.tanggal),
          r.batch_code || r.po_number || r.recipe_code || '-',
          r.source === 'po' ? 'PO' : r.source === 'recipe' ? 'Resep' : 'Manual',
          `${r.nama_barang} (${r.ukuran}) [${r.kode_barang}]`,
          `-${r.jumlah} ${r.satuan}`,
          r.created_by_name || '-',
          r.source === 'po' ? `${r.po_number || ''} - ${r.customer_name || ''}` : r.catatan || '-',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [185, 28, 28], fontSize: 7.4 },
        bodyStyles: { fontSize: 7.4 },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 22 },
          2: { cellWidth: 22 },
          3: { cellWidth: 18 },
          4: { cellWidth: 38 },
          5: { cellWidth: 20, halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] },
          6: { cellWidth: 22 },
          7: { cellWidth: 32 },
        },
      })
    } else {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.2)
      doc.setTextColor(110, 120, 116)
      doc.text('Tidak ada transaksi barang keluar pada periode dan filter yang dipilih.', 18, y + 4)
    }
  }

  addPageFooters(doc, storeName)
  const slug =
    opts.dateFrom || opts.dateTo
      ? `${opts.dateFrom || 'awal'}_sd_${opts.dateTo || 'sekarang'}`
      : new Date().toISOString().slice(0, 10)
  doc.save(`laporan-stok-mutasi-${slug}.pdf`)
}

export function downloadPOReportPdf(
  pos: PurchaseOrderSummary[],
  settings: AppSettings | null,
  periodText = 'Semua Tanggal',
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'LAPORAN PESANAN (PO)', periodText)

  const totalTagihan = pos.reduce((s, p) => s + p.total_amount, 0)
  const totalBayar = pos.reduce((s, p) => s + p.paid_amount, 0)
  const totalSisa = pos.reduce((s, p) => s + p.remaining_amount, 0)

  const y = drawReportMetaBanner(doc, periodText, `${pos.length} Pesanan / PO`, [
    { label: 'Total Tagihan', value: formatRupiah(totalTagihan) },
    { label: 'Diterima', value: formatRupiah(totalBayar) },
    { label: 'Sisa Piutang', value: formatRupiah(totalSisa) },
  ])

  // Total width = 8 + 22 + 23 + 31 + 10 + 24 + 24 + 24 + 16 = 182mm
  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'Nomor PO', 'Tanggal', 'Pemesan', 'Inv', 'Total Tagihan', 'Dibayar', 'Sisa', 'Status']],
    body: pos.map((p, i) => [
      String(i + 1),
      p.po_number,
      formatDateID(p.order_date),
      p.customer_name,
      String(p.invoice_count),
      formatRupiah(p.total_amount),
      formatRupiah(p.paid_amount),
      formatRupiah(p.remaining_amount),
      p.status,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [10, 99, 75], fontSize: 7.6 },
    bodyStyles: { fontSize: 7.6 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 23 },
      3: { cellWidth: 31 },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 24, halign: 'right', textColor: [4, 120, 87] },
      7: { cellWidth: 24, halign: 'right', textColor: [185, 28, 28], fontStyle: 'bold' },
      8: { cellWidth: 16 },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-pesanan-po-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadRecipesReportPdf(
  recipes: RecipeRecord[],
  settings: AppSettings | null,
  periodText = 'Semua Tanggal',
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'LAPORAN RESEP ATASAN', periodText)

  const rows: string[][] = []
  let idx = 1
  for (const r of recipes) {
    const itemSummary = r.items.map((x) => `${x.nama_barang} (${x.ukuran}): ${x.qty} ${x.satuan}`).join('\n')
    rows.push([
      String(idx++),
      r.recipe_code,
      r.recipe_type === 'in' ? 'Barang Masuk' : 'Barang Keluar',
      formatDateID(r.order_date),
      itemSummary || '-',
      r.status === 'processed' ? 'Sudah Diproses' : r.status === 'cancelled' ? 'Dibatalkan' : 'Menunggu',
      r.is_edited ? `Diubah ${r.edit_count}x (${r.edited_by_name})` : 'Asli',
      r.created_by_name,
    ])
  }

  // Total width = 8 + 22 + 19 + 22 + 45 + 20 + 24 + 22 = 182mm
  safeAutoTable(doc, {
    startY: 38,
    head: [['No', 'Kode Resep', 'Jenis', 'Tgl Pesan', 'Rincian Barang', 'Status', 'Tracking', 'Pembuat']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [79, 70, 229], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.4 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 19 },
      3: { cellWidth: 22 },
      4: { cellWidth: 45 },
      5: { cellWidth: 20 },
      6: { cellWidth: 24 },
      7: { cellWidth: 22 },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-resep-atasan-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadActivityLogReportPdf(
  logs: ActivityLogRecord[],
  settings: AppSettings | null,
  periodText = 'Semua Tanggal',
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  drawHeader(doc, settings, 'LAPORAN RIWAYAT AKTIVITAS', periodText)

  // Total width = 8 + 25 + 24 + 18 + 20 + 22 + 65 = 182mm
  safeAutoTable(doc, {
    startY: 38,
    head: [['No', 'Waktu', 'PIC', 'Peran', 'Modul', 'Ref', 'Rincian Perubahan']],
    body: logs.map((l, i) => [
      String(i + 1),
      formatDateTimeID(l.created_at),
      l.actor_name,
      roleLabel(l.actor_role),
      l.module,
      l.entity_label || '-',
      l.description,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [17, 34, 28], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.3 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 25 },
      2: { cellWidth: 24 },
      3: { cellWidth: 18 },
      4: { cellWidth: 20 },
      5: { cellWidth: 22 },
      6: { cellWidth: 65 },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-riwayat-aktivitas-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export type ReportSectionKey =
  | 'stock'
  | 'stock_in'
  | 'stock_out'
  | 'pos'
  | 'opnames'
  | 'recipes'
  | 'activities'

export function downloadAllDataReportPdf(bundle: {
  settings: AppSettings | null
  dateFrom: string
  dateTo: string
  selectedNames: string[]
  sections?: ReportSectionKey[]
  items: Item[]
  stockIn: StockInRecord[]
  stockOut: StockOutRecord[]
  pos: PurchaseOrderSummary[]
  opnames: StockOpnameRecord[]
  recipes: RecipeRecord[]
  activities: ActivityLogRecord[]
}): void {
  const allKeys: ReportSectionKey[] = ['stock', 'stock_in', 'stock_out', 'pos', 'opnames', 'recipes', 'activities']
  const activeSet = new Set<ReportSectionKey>(
    bundle.sections && bundle.sections.length > 0 ? bundle.sections : allKeys,
  )
  const isAll = activeSet.size === allKeys.length

  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = bundle.settings?.store_name || 'Stokruang'
  const periodText =
    bundle.dateFrom && bundle.dateTo
      ? `${formatDateID(bundle.dateFrom)} s/d ${formatDateID(bundle.dateTo)}`
      : bundle.dateFrom
        ? `Mulai ${formatDateID(bundle.dateFrom)}`
        : bundle.dateTo
          ? `Sampai ${formatDateID(bundle.dateTo)}`
          : 'Semua Tanggal'
  const filterText =
    bundle.selectedNames.length === 0 ? 'Semua Nama Barang' : bundle.selectedNames.join(', ')

  drawHeader(
    doc,
    bundle.settings,
    isAll ? 'LAPORAN LENGKAP SISTEM' : `LAPORAN TERPILIH (${activeSet.size} MODUL)`,
    periodText,
  )

  const inByItem = new Map<string, number>()
  for (const r of bundle.stockIn) inByItem.set(r.item_id, (inByItem.get(r.item_id) ?? 0) + r.jumlah)
  const outByItem = new Map<string, number>()
  for (const r of bundle.stockOut) outByItem.set(r.item_id, (outByItem.get(r.item_id) ?? 0) + r.jumlah)

  let y = drawReportMetaBanner(doc, periodText, filterText, [
    { label: 'Modul Dipilih', value: `${activeSet.size} / ${allKeys.length}` },
    { label: 'Barang', value: String(bundle.items.length) },
    { label: 'Masuk / Keluar', value: `${bundle.stockIn.length} / ${bundle.stockOut.length}` },
    { label: 'PO / SO / Resep', value: `${bundle.pos.length} / ${bundle.opnames.length} / ${bundle.recipes.length}` },
  ])

  let sectionNo = 0
  let hasPrintedAny = false
  const nextY = () => {
    if (!hasPrintedAny) return y
    return (doc.lastAutoTable?.finalY ?? y) + 10
  }

  // 1. Stok & Mutasi
  if (activeSet.has('stock')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Data Barang & Mutasi Stok (${bundle.items.length} jenis)`)
    hasPrintedAny = true
    // Total width = 8 + 20 + 40 + 18 + 16 + 17 + 17 + 22 + 24 = 182mm
    safeAutoTable(doc, {
      startY: y,
      head: [['No', 'Kode', 'Nama Barang', 'Ukuran', 'Satuan', 'Masuk', 'Keluar', 'Stok Kini', 'Harga']],
      body: bundle.items.map((it, i) => [
        String(i + 1),
        it.kode,
        it.nama,
        it.ukuran,
        it.satuan,
        `+${inByItem.get(it.id) ?? 0}`,
        `-${outByItem.get(it.id) ?? 0}`,
        `${it.stok} ${it.satuan}`,
        formatRupiah(it.harga),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [10, 99, 75], fontSize: 7.6 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 20 },
        2: { cellWidth: 40 },
        3: { cellWidth: 18 },
        4: { cellWidth: 16 },
        5: { cellWidth: 17, halign: 'right', textColor: [4, 120, 87] },
        6: { cellWidth: 17, halign: 'right', textColor: [185, 28, 28] },
        7: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
        8: { cellWidth: 24, halign: 'right' },
      },
    })
  }

  // 2. Barang Masuk
  if (activeSet.has('stock_in')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Barang Masuk (${bundle.stockIn.length} baris)`, [4, 120, 87])
    hasPrintedAny = true
    if (bundle.stockIn.length > 0) {
      // Total width = 26 + 26 + 20 + 52 + 24 + 34 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['Tanggal', 'Kode/Resep', 'Sumber', 'Barang', 'Jumlah', 'PIC']],
        body: bundle.stockIn.map((r) => [
          formatDateID(r.tanggal),
          r.batch_code || r.recipe_code || '-',
          r.source === 'recipe' ? 'Resep' : 'Manual',
          `${r.nama_barang} (${r.ukuran})`,
          `+${r.jumlah} ${r.satuan}`,
          r.created_by_name || '-',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [4, 120, 87], fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 26 },
          1: { cellWidth: 26 },
          2: { cellWidth: 20 },
          3: { cellWidth: 52 },
          4: { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
          5: { cellWidth: 34 },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(120, 130, 126)
      doc.text('Tidak ada data barang masuk pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  // 3. Barang Keluar
  if (activeSet.has('stock_out')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Barang Keluar (${bundle.stockOut.length} baris)`, [185, 28, 28])
    hasPrintedAny = true
    if (bundle.stockOut.length > 0) {
      // Total width = 26 + 26 + 20 + 52 + 24 + 34 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['Tanggal', 'Kode/Ref', 'Sumber', 'Barang', 'Jumlah', 'PIC']],
        body: bundle.stockOut.map((r) => [
          formatDateID(r.tanggal),
          r.batch_code || r.po_number || r.recipe_code || '-',
          r.source === 'po' ? 'PO' : r.source === 'recipe' ? 'Resep' : 'Manual',
          `${r.nama_barang} (${r.ukuran})`,
          `-${r.jumlah} ${r.satuan}`,
          r.created_by_name || '-',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [185, 28, 28], fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 26 },
          1: { cellWidth: 26 },
          2: { cellWidth: 20 },
          3: { cellWidth: 52 },
          4: { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] },
          5: { cellWidth: 34 },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(120, 130, 126)
      doc.text('Tidak ada data barang keluar pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  // 4. Pesanan / PO
  if (activeSet.has('pos')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Pesanan / PO & Pembayaran (${bundle.pos.length} PO)`, [217, 119, 6])
    hasPrintedAny = true
    if (bundle.pos.length > 0) {
      // Total width = 22 + 24 + 38 + 26 + 26 + 26 + 20 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['No. PO', 'Tanggal', 'Pemesan', 'Total', 'Dibayar', 'Sisa', 'Status']],
        body: bundle.pos.map((p) => [
          p.po_number,
          formatDateID(p.order_date),
          p.customer_name,
          formatRupiah(p.total_amount),
          formatRupiah(p.paid_amount),
          formatRupiah(p.remaining_amount),
          p.status,
        ]),
        theme: 'grid',
        headStyles: { fillColor: [180, 83, 9], fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 22 },
          1: { cellWidth: 24 },
          2: { cellWidth: 38 },
          3: { cellWidth: 26, halign: 'right' },
          4: { cellWidth: 26, halign: 'right', textColor: [4, 120, 87] },
          5: { cellWidth: 26, halign: 'right', textColor: [185, 28, 28] },
          6: { cellWidth: 20 },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(120, 130, 126)
      doc.text('Tidak ada data PO pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  // 5. Stock Opname
  if (activeSet.has('opnames')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Stock Opname & Arsip Selisih (${bundle.opnames.length} baris)`, [15, 23, 42])
    hasPrintedAny = true
    if (bundle.opnames.length > 0) {
      // Total width = 24 + 22 + 40 + 18 + 18 + 18 + 42 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['Tanggal', 'Batch', 'Barang', 'Sistem', 'Aktual', 'Selisih', 'Catatan']],
        body: bundle.opnames.map((o) => [
          formatDateID(o.tanggal),
          o.batch_code || '-',
          `${o.nama_barang} (${o.ukuran})`,
          `${o.stok_sistem} ${o.satuan}`,
          `${o.stok_fisik} ${o.satuan}`,
          `${o.selisih > 0 ? '+' : ''}${o.selisih} ${o.satuan}`,
          o.catatan || '-',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [30, 41, 59], fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 24 },
          1: { cellWidth: 22 },
          2: { cellWidth: 40 },
          3: { cellWidth: 18, halign: 'right' },
          4: { cellWidth: 18, halign: 'right' },
          5: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
          6: { cellWidth: 42 },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(120, 130, 126)
      doc.text('Tidak ada data stock opname pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  // 6. Resep Atasan
  if (activeSet.has('recipes')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Resep Atasan (${bundle.recipes.length} resep)`, [79, 70, 229])
    hasPrintedAny = true
    if (bundle.recipes.length > 0) {
      // Total width = 24 + 18 + 24 + 68 + 24 + 24 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['Kode', 'Jenis', 'Tgl Pesan', 'Rincian', 'Status', 'Tracking']],
        body: bundle.recipes.map((r) => [
          r.recipe_code,
          r.recipe_type === 'in' ? 'Masuk' : 'Keluar',
          formatDateID(r.order_date),
          r.items.map((x) => `${x.nama_barang} (${x.qty} ${x.satuan})`).join(', '),
          r.status === 'processed' ? 'Diproses' : r.status === 'cancelled' ? 'Batal' : 'Menunggu',
          r.is_edited ? `Diubah ${r.edit_count}x` : 'Asli',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [79, 70, 229], fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 24 },
          1: { cellWidth: 18 },
          2: { cellWidth: 24 },
          3: { cellWidth: 68 },
          4: { cellWidth: 24 },
          5: { cellWidth: 24 },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(120, 130, 126)
      doc.text('Tidak ada data resep atasan pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  // 7. Riwayat Aktivitas (PIC)
  if (activeSet.has('activities')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Riwayat Aktivitas Sistem (${bundle.activities.length} catatan)`, [51, 65, 85])
    hasPrintedAny = true
    if (bundle.activities.length > 0) {
      // Total width = 24 + 28 + 22 + 24 + 84 = 182mm
      safeAutoTable(doc, {
        startY: y,
        head: [['Waktu', 'PIC', 'Modul', 'Ref', 'Aktivitas']],
        body: bundle.activities.slice(0, 60).map((a) => [
          formatDateTimeID(a.created_at),
          `${a.actor_name} (${a.actor_role === 'master' ? 'Master' : 'Admin'})`,
          a.module,
          a.entity_label || '-',
          a.description,
        ]),
        theme: 'grid',
        headStyles: { fillColor: [51, 65, 85], fontSize: 7.5 },
        bodyStyles: { fontSize: 7.3 },
        columnStyles: {
          0: { cellWidth: 24 },
          1: { cellWidth: 28 },
          2: { cellWidth: 22 },
          3: { cellWidth: 24 },
          4: { cellWidth: 84 },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(120, 130, 126)
      doc.text('Tidak ada riwayat aktivitas pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  addPageFooters(doc, storeName)
  const filePrefix = isAll ? 'laporan-lengkap-stokruang' : 'laporan-terpilih-stokruang'
  doc.save(`${filePrefix}-${new Date().toISOString().slice(0, 10)}.pdf`)
}
