import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type {
  AppSettings,
  Item,
  POInvoiceSummary,
  POPaymentRecord,
  PurchaseOrderDetail,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
} from '@shared/types'
import { formatDateID, formatRupiah, terbilangRupiah } from './format'

interface JsPDFWithAutoTable extends jsPDF {
  lastAutoTable?: { finalY: number }
}

function drawHeader(doc: jsPDF, settings: AppSettings | null, title: string, docNumber?: string) {
  const storeName = settings?.store_name || 'Stokruang'
  const storeAddress = settings?.store_address || ''
  const storePhone = settings?.store_phone || ''

  doc.setFillColor(15, 23, 42)
  doc.rect(0, 0, 210, 32, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text(storeName, 14, 14)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  if (storeAddress) doc.text(storeAddress, 14, 21)
  if (storePhone) doc.text(`Telp: ${storePhone}`, 14, 26)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(title, 196, 15, { align: 'right' })

  if (docNumber) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(153, 246, 228)
    doc.text(docNumber, 196, 23, { align: 'right' })
  }

  doc.setTextColor(15, 23, 42)
}

export function downloadInvoicePdf(
  po: PurchaseOrderDetail,
  invoice: POInvoiceSummary,
  settings: AppSettings | null,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  drawHeader(doc, settings, 'INVOICE', invoice.invoice_number)

  // Metadata box
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.roundedRect(14, 38, 182, 26, 2, 2, 'FD')

  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(100, 116, 139)
  doc.text('PEMESAN', 18, 45)
  doc.text('NOMOR PO', 96, 45)
  doc.text('STATUS INVOICE', 150, 45)

  doc.setFontSize(11)
  doc.setTextColor(15, 23, 42)
  doc.text(po.customer_name, 18, 52)
  doc.text(po.po_number, 96, 52)
  doc.text(invoice.status, 150, 52)

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(71, 85, 105)
  if (po.delivery_address) {
    doc.text(`Alamat: ${po.delivery_address}`, 18, 59)
  } else {
    doc.text(`Tanggal PO: ${formatDateID(po.order_date)}`, 18, 59)
  }
  doc.text(`Dicetak: ${formatDateID(new Date().toISOString().slice(0, 10))}`, 150, 59)

  // Items table sorted ascending by order date
  const rows = invoice.items.map((it, idx) => [
    String(idx + 1),
    formatDateID(it.order_date),
    `${it.nama_barang} (${it.ukuran})\n[${it.kode_barang}]`,
    `${it.qty} ${it.satuan}`,
    formatRupiah(it.unit_price),
    formatRupiah(it.subtotal),
  ])

  autoTable(doc, {
    startY: 70,
    head: [['No', 'Tgl Pesan', 'Barang & Ukuran', 'Jumlah', 'Harga Satuan', 'Subtotal']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [13, 148, 136], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 30 },
      2: { cellWidth: 64 },
      3: { cellWidth: 22, halign: 'right' },
      4: { cellWidth: 28, halign: 'right' },
      5: { cellWidth: 28, halign: 'right' },
    },
  })

  const afterTableY = (doc.lastAutoTable?.finalY ?? 110) + 8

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
  doc.text(formatRupiah(invoice.total_amount), 191, afterTableY + 8, { align: 'right' })
  doc.setTextColor(13, 148, 136)
  doc.text(formatRupiah(invoice.paid_amount), 191, afterTableY + 16, { align: 'right' })
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(invoice.remaining_amount > 0 ? 185 : 13, invoice.remaining_amount > 0 ? 28 : 148, invoice.remaining_amount > 0 ? 28 : 136)
  doc.text(formatRupiah(invoice.remaining_amount), 191, afterTableY + 25, { align: 'right' })

  if (invoice.payments.length > 0) {
    const payY = afterTableY + 42
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(15, 23, 42)
    doc.text('Riwayat Pembayaran Invoice Ini', 14, payY)

    autoTable(doc, {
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
      headStyles: { fillColor: [51, 65, 85], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5 },
      columnStyles: {
        2: { halign: 'right' },
        3: { halign: 'right' },
      },
    })
  }

  doc.save(`${invoice.invoice_number}.pdf`)
}

export function downloadReceiptPdf(
  po: PurchaseOrderDetail,
  payment: POPaymentRecord,
  settings: AppSettings | null,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' })

  const storeName = settings?.store_name || 'Stokruang'
  const storeAddress = settings?.store_address || ''
  const storePhone = settings?.store_phone || ''

  // Top banner
  doc.setFillColor(15, 23, 42)
  doc.rect(0, 0, 210, 26, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(storeName, 14, 12)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text([storeAddress, storePhone ? `Telp: ${storePhone}` : ''].filter(Boolean).join(' • '), 14, 19)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('KWITANSI PEMBAYARAN', 196, 12, { align: 'right' })
  doc.setFontSize(10)
  doc.setTextColor(153, 246, 228)
  doc.text(payment.receipt_number, 196, 19, { align: 'right' })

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
    doc.text(label, 20, y)
    doc.text(':', 76, y)

    doc.setFont('helvetica', label === 'Nominal Diterima' || label === 'Sisa Tagihan Setelah Pembayaran' ? 'bold' : 'normal')
    doc.setTextColor(15, 23, 42)
    doc.text(value, 81, y, { maxWidth: 108 })
    y += 9
  }

  // Highlight amount badge
  doc.setFillColor(240, 253, 250)
  doc.setDrawColor(13, 148, 136)
  doc.roundedRect(14, 121, 90, 16, 2, 2, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(13, 148, 136)
  doc.text(`Diterima: ${formatRupiah(payment.amount)}`, 20, 131)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(100, 116, 139)
  doc.text('Petugas Penerima,', 166, 125, { align: 'center' })
  doc.line(142, 138, 190, 138)
  doc.text(storeName, 166, 143, { align: 'center' })

  doc.save(`${payment.receipt_number}-${payment.invoice_number}.pdf`)
}

export function downloadStockReportPdf(items: Item[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  drawHeader(doc, settings, 'LAPORAN STOK BARANG', formatDateID(new Date().toISOString().slice(0, 10)))

  autoTable(doc, {
    startY: 38,
    head: [['No', 'Kode', 'Nama Barang', 'Ukuran', 'Satuan', 'Harga', 'Stok Awal', 'Stok Saat Ini']],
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
    headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: {
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  })

  doc.save(`laporan-stok-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockInReportPdf(records: StockInRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  drawHeader(doc, settings, 'LAPORAN BARANG MASUK', formatDateID(new Date().toISOString().slice(0, 10)))

  autoTable(doc, {
    startY: 38,
    head: [['No', 'Tanggal', 'Kode', 'Barang & Ukuran', 'Jumlah', 'Catatan']],
    body: records.map((r, i) => [
      String(i + 1),
      formatDateID(r.tanggal),
      r.kode_barang,
      `${r.nama_barang} (${r.ukuran})`,
      `+${r.jumlah} ${r.satuan}`,
      r.catatan || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [13, 148, 136], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: { 4: { halign: 'right' } },
  })

  doc.save(`laporan-barang-masuk-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockOutReportPdf(records: StockOutRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  drawHeader(doc, settings, 'LAPORAN BARANG KELUAR', formatDateID(new Date().toISOString().slice(0, 10)))

  autoTable(doc, {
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
          ? `${r.recipe_code || ''} ${r.catatan ? '— ' + r.catatan : ''}`
          : r.catatan || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: { 4: { halign: 'right' } },
  })

  doc.save(`laporan-barang-keluar-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockOpnameReportPdf(records: StockOpnameRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  drawHeader(doc, settings, 'LAPORAN STOCK OPNAME', formatDateID(new Date().toISOString().slice(0, 10)))

  autoTable(doc, {
    startY: 38,
    head: [['No', 'Tanggal', 'Barang & Ukuran', 'Stok Sistem', 'Hitung Fisik', 'Selisih', 'Catatan']],
    body: records.map((r, i) => [
      String(i + 1),
      formatDateID(r.tanggal),
      `${r.nama_barang} (${r.ukuran}) [${r.kode_barang}]`,
      `${r.stok_sistem} ${r.satuan}`,
      `${r.stok_fisik} ${r.satuan}`,
      `${r.selisih > 0 ? '+' : ''}${r.selisih} ${r.satuan}`,
      r.catatan || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
  })

  doc.save(`laporan-stock-opname-${new Date().toISOString().slice(0, 10)}.pdf`)
}
