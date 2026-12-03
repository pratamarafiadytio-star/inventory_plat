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

type RGB = [number, number, number]

const A4_MARGIN = { top: 16, right: 14, bottom: 22, left: 14 }
const A4_TABLE_WIDTH = 182

const INK_PRIMARY: RGB = [18, 35, 30]
const INK_SECONDARY: RGB = [75, 92, 85]
const INK_MUTED: RGB = [110, 125, 118]
const BRAND_DEEP: RGB = [10, 92, 70]
const BRAND_TABLE_HEAD: RGB = [19, 43, 36]
const BRAND_SOFT_BG: RGB = [242, 248, 245]
const BORDER_SUBTLE: RGB = [220, 229, 223]
const ROW_STRIPE: RGB = [249, 251, 250]

const SEMANTIC_GREEN: RGB = [4, 120, 87]
const SEMANTIC_GREEN_BG: RGB = [236, 253, 245]
const SEMANTIC_RED: RGB = [200, 30, 30]
const SEMANTIC_RED_BG: RGB = [254, 242, 242]
const SEMANTIC_AMBER: RGB = [180, 83, 9]
const SEMANTIC_AMBER_BG: RGB = [255, 251, 235]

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
    alternateRowStyles: {
      fillColor: ROW_STRIPE,
    },
    ...options,
    head: cleanHead as UserOptions['head'],
    body: cleanBody as UserOptions['body'],
    styles: {
      font: 'helvetica',
      overflow: 'linebreak',
      cellPadding: { top: 2.6, right: 2.5, bottom: 2.6, left: 2.5 },
      lineColor: BORDER_SUBTLE,
      lineWidth: 0.2,
      valign: 'middle',
      ...(options.styles || {}),
    },
    headStyles: {
      fontStyle: 'bold',
      textColor: 255,
      fillColor: BRAND_TABLE_HEAD,
      halign: 'center',
      cellPadding: { top: 3, right: 2.5, bottom: 3, left: 2.5 },
      ...(options.headStyles || {}),
    },
    bodyStyles: {
      textColor: INK_PRIMARY,
      ...(options.bodyStyles || {}),
    },
  })
}

function storeInitials(name: string): string {
  const parts = pdfSafeText(name || 'SR')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'SR'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase()
}

function drawBrandEmblem(doc: jsPDF, x: number, y: number, size: number, storeName: string, storeLogo: string) {
  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.3)
  doc.roundedRect(x, y, size, size, 2.6, 2.6, 'FD')

  if (storeLogo.startsWith('data:image/')) {
    try {
      const fmt = storeLogo.includes('image/jpeg') || storeLogo.includes('image/jpg') ? 'JPEG' : 'PNG'
      doc.addImage(storeLogo, fmt, x + 1.4, y + 1.4, size - 2.8, size - 2.8)
      return
    } catch {}
  }

  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.roundedRect(x + 1.2, y + 1.2, size - 2.4, size - 2.4, 2, 2, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(size * 0.44)
  doc.text(storeInitials(storeName), x + size / 2, y + size / 2 + 2.1, { align: 'center' })
}

function drawHeader(
  doc: jsPDF,
  settings: AppSettings | null,
  title: string,
  docNumber?: string,
  eyebrow = 'DOKUMEN INVENTORI',
) {
  const storeName = pdfSafeText(settings?.store_name || 'Stokruang')
  const storeTagline = pdfSafeText(settings?.store_tagline || 'Manajemen Gudang & Inventori')
  const storeAddress = pdfSafeText(settings?.store_address || '')
  const storePhone = pdfSafeText(settings?.store_phone || '')
  const storeLogo = (settings?.store_logo || '').trim()

  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.rect(0, 0, 210, 2.8, 'F')

  doc.setFillColor(252, 253, 252)
  doc.rect(0, 2.8, 210, 32.2, 'F')

  drawBrandEmblem(doc, 14, 9, 17, storeName, storeLogo)

  const textX = 35
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(storeName, textX, 14.8, { maxWidth: 86 })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  const infoLine1 = storeAddress || storeTagline
  doc.text(infoLine1, textX, 20.4, { maxWidth: 88 })
  if (storePhone) {
    doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
    doc.text(`Telp: ${storePhone}`, textX, 25.2)
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text(pdfSafeText(eyebrow).toUpperCase(), 196, 11.2, { align: 'right' })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13.5)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(title), 196, 18.2, { align: 'right', maxWidth: 88 })

  if (docNumber) {
    const cleanNum = pdfSafeText(docNumber)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.2)
    const pillW = Math.min(82, Math.max(28, doc.getTextWidth(cleanNum) + 9))
    doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
    doc.setDrawColor(186, 214, 202)
    doc.setLineWidth(0.25)
    doc.roundedRect(196 - pillW, 21.5, pillW, 6.8, 1.8, 1.8, 'FD')
    doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
    doc.text(cleanNum, 196 - pillW / 2, 26, { align: 'center', maxWidth: pillW - 4 })
  }

  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.35)
  doc.line(14, 35, 196, 35)
  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.rect(14, 34.5, 28, 1, 'F')

  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
}

function addPageFooters(doc: jsPDF, storeName: string) {
  const totalPages = doc.getNumberOfPages()
  const printedAt = pdfSafeText(formatDateTimeID(new Date().toISOString()))
  const cleanStore = pdfSafeText(storeName || 'Stokruang')
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
    doc.setLineWidth(0.3)
    doc.line(14, 283.5, 196, 283.5)
    doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
    doc.rect(14, 283.1, 18, 0.8, 'F')

    doc.setFontSize(7.6)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
    doc.text(cleanStore, 14, 289.2)

    const wStore = doc.getTextWidth(cleanStore)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
    doc.text(`  |  Dicetak ${printedAt}`, 14 + wStore, 289.2)
    doc.text(`Halaman ${p} dari ${totalPages}`, 196, 289.2, { align: 'right' })
  }
}

interface KpiCardSpec {
  label: string
  value: string
  accent?: RGB
  valueColor?: RGB
}

function drawReportMetaBanner(
  doc: jsPDF,
  periodText: string,
  filterText: string,
  summaryCards: KpiCardSpec[],
): number {
  let y = 40.5
  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.25)
  doc.roundedRect(14, y, 182, 10.5, 2, 2, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.6)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('PERIODE', 18, y + 6.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(periodText), 34, y + 6.5, { maxWidth: 66 })

  doc.setDrawColor(198, 214, 205)
  doc.line(103, y + 2.5, 103, y + 8)

  doc.setFont('helvetica', 'bold')
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('CAKUPAN', 107, y + 6.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(filterText), 125, y + 6.5, { maxWidth: 68 })

  y += 14
  if (summaryCards.length > 0) {
    const gap = 3.5
    const count = summaryCards.length
    const cardW = (182 - gap * (count - 1)) / count
    const cardH = 16.5

    summaryCards.forEach((card, i) => {
      const cx = 14 + i * (cardW + gap)
      const accent = card.accent || BRAND_DEEP
      const valColor = card.valueColor || INK_PRIMARY

      doc.setFillColor(255, 255, 255)
      doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
      doc.setLineWidth(0.25)
      doc.roundedRect(cx, y, cardW, cardH, 2.2, 2.2, 'FD')

      doc.setFillColor(accent[0], accent[1], accent[2])
      doc.rect(cx + 0.3, y + 0.3, cardW - 0.6, 1.5, 'F')

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6.8)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text(pdfSafeText(card.label).toUpperCase(), cx + 4.2, y + 6.4, { maxWidth: cardW - 8 })

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(card.value.length > 15 ? 8.8 : 10.6)
      doc.setTextColor(valColor[0], valColor[1], valColor[2])
      doc.text(pdfSafeText(card.value), cx + 4.2, y + 13.4, { maxWidth: cardW - 8 })
    })
    y += cardH + 6.5
  } else {
    y += 2
  }

  return y
}

function drawSectionHeading(
  doc: JsPDFWithAutoTable,
  y: number,
  title: string,
  accent: RGB = BRAND_DEEP,
): number {
  let nextY = y
  if (nextY > 256) {
    doc.addPage()
    nextY = 18
  }
  doc.setFillColor(accent[0], accent[1], accent[2])
  doc.roundedRect(14, nextY - 3.6, 2.6, 5.6, 0.8, 0.8, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.2)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(title), 19, nextY + 0.5, { maxWidth: 176 })
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.2)
  doc.line(14, nextY + 3.4, 196, nextY + 3.4)
  return nextY + 6.2
}

function styleOpnameDiffCell(
  data: {
    section: string
    column: { index: number }
    cell: { raw: unknown; styles: { textColor?: unknown; fillColor?: unknown; fontStyle?: string } }
  },
  diffColIdx: number,
) {
  if (data.section !== 'body' || data.column.index !== diffColIdx) return
  const rawText = String(data.cell.raw ?? '').trim()
  if (rawText.startsWith('-')) {
    data.cell.styles.textColor = SEMANTIC_RED
    data.cell.styles.fillColor = SEMANTIC_RED_BG
    data.cell.styles.fontStyle = 'bold'
  } else if (rawText.startsWith('+')) {
    data.cell.styles.textColor = SEMANTIC_GREEN
    data.cell.styles.fillColor = SEMANTIC_GREEN_BG
    data.cell.styles.fontStyle = 'bold'
  } else {
    data.cell.styles.textColor = INK_MUTED
    data.cell.styles.fontStyle = 'normal'
  }
}

function styleStatusCell(
  data: {
    section: string
    column: { index: number }
    cell: { raw: unknown; styles: { textColor?: unknown; fillColor?: unknown; fontStyle?: string } }
  },
  statusColIdx: number,
) {
  if (data.section !== 'body' || data.column.index !== statusColIdx) return
  const raw = String(data.cell.raw ?? '').trim().toLowerCase()
  if (raw === 'lunas' || raw === 'sudah diproses' || raw === 'diproses') {
    data.cell.styles.textColor = SEMANTIC_GREEN
    data.cell.styles.fillColor = SEMANTIC_GREEN_BG
    data.cell.styles.fontStyle = 'bold'
  } else if (raw === 'sebagian' || raw === 'menunggu') {
    data.cell.styles.textColor = SEMANTIC_AMBER
    data.cell.styles.fillColor = SEMANTIC_AMBER_BG
    data.cell.styles.fontStyle = 'bold'
  } else if (raw === 'belum bayar' || raw === 'dibatalkan' || raw === 'batal') {
    data.cell.styles.textColor = SEMANTIC_RED
    data.cell.styles.fillColor = SEMANTIC_RED_BG
    data.cell.styles.fontStyle = 'bold'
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
  drawHeader(doc, settings, 'INVOICE TAGIHAN', invoice.invoice_number, 'TAGIHAN RESMI')

  const isLunas = invoice.remaining_amount <= 0
  const isPartial = !isLunas && invoice.paid_amount > 0
  const statusColor: RGB = isLunas ? SEMANTIC_GREEN : isPartial ? SEMANTIC_AMBER : SEMANTIC_RED
  const statusBg: RGB = isLunas ? SEMANTIC_GREEN_BG : isPartial ? SEMANTIC_AMBER_BG : SEMANTIC_RED_BG

  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.25)
  doc.roundedRect(14, 41, 108, 28, 2.4, 2.4, 'FD')

  doc.setFontSize(7.2)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('DITAGIHKAN KEPADA', 19, 47)
  doc.setFontSize(12)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(po.customer_name), 19, 54, { maxWidth: 98 })
  doc.setFontSize(8.2)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text(pdfSafeText(`Tanggal Pesan: ${formatDateID(po.order_date)}`), 19, 60.4)
  if (po.notes) {
    doc.text(pdfSafeText(`Catatan: ${po.notes}`), 19, 65.4, { maxWidth: 98 })
  }

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.roundedRect(126, 41, 70, 28, 2.4, 2.4, 'FD')

  doc.setFontSize(7.2)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text('NOMOR PO', 131, 47)
  doc.setFontSize(10.2)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(po.po_number), 131, 53.2)

  doc.setFillColor(statusBg[0], statusBg[1], statusBg[2])
  doc.setDrawColor(statusColor[0], statusColor[1], statusColor[2])
  doc.setLineWidth(0.35)
  doc.roundedRect(162, 45, 30, 7.6, 1.8, 1.8, 'FD')
  doc.setFontSize(7.5)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(statusColor[0], statusColor[1], statusColor[2])
  doc.text(pdfSafeText(invoice.status).toUpperCase(), 177, 50, { align: 'center' })

  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text(pdfSafeText(`Rincian: ${invoice.items.length} baris barang`), 131, 60.4)
  doc.text(pdfSafeText(`Dicetak: ${formatDateID(new Date().toISOString().slice(0, 10))}`), 131, 65.4)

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

  safeAutoTable(doc, {
    startY: 75,
    head: [['No', 'Foto', 'Tgl Pesan', 'Barang & Ukuran', 'Jumlah', 'Harga Satuan', 'Subtotal']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: BRAND_TABLE_HEAD, fontSize: 8.1 },
    bodyStyles: {
      fontSize: 8.2,
      minCellHeight: hasAnyPhoto ? 16 : 9.5,
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: 53, halign: 'left' },
      4: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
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
            doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
            doc.rect(x, y, imgSize, imgSize)
          } catch {}
        }
      }
    },
  })

  let afterTableY = (doc.lastAutoTable?.finalY ?? 116) + 8
  if (afterTableY > 218) {
    doc.addPage()
    afterTableY = 18
  }

  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.roundedRect(14, afterTableY, 96, 36, 2.4, 2.4, 'FD')
  doc.setFontSize(7.2)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('TERBILANG TOTAL INVOICE', 19, afterTableY + 6.5)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.8)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(`"${terbilangRupiah(invoice.total_amount)}"`), 19, afterTableY + 13, { maxWidth: 86 })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text('Harap simpan dokumen invoice ini sebagai bukti tagihan resmi.', 19, afterTableY + 29)

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.roundedRect(114, afterTableY, 82, 36, 2.4, 2.4, 'FD')

  doc.setFontSize(8.6)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text('Total Tagihan Invoice', 119, afterTableY + 8.5)
  doc.text('Total Sudah Dibayar', 119, afterTableY + 15.8)

  doc.setFont('helvetica', 'bold')
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(formatRupiah(invoice.total_amount)), 191, afterTableY + 8.5, { align: 'right' })
  doc.setTextColor(SEMANTIC_GREEN[0], SEMANTIC_GREEN[1], SEMANTIC_GREEN[2])
  doc.text(pdfSafeText(formatRupiah(invoice.paid_amount)), 191, afterTableY + 15.8, { align: 'right' })

  const remFill = isLunas ? BRAND_DEEP : SEMANTIC_RED_BG
  const remText = isLunas ? ([255, 255, 255] as RGB) : SEMANTIC_RED
  doc.setFillColor(remFill[0], remFill[1], remFill[2])
  doc.roundedRect(116, afterTableY + 21, 78, 12.5, 2, 2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.8)
  doc.setTextColor(remText[0], remText[1], remText[2])
  doc.text(isLunas ? 'STATUS: LUNAS' : 'SISA TAGIHAN', 120, afterTableY + 28.8)
  doc.setFontSize(10.5)
  doc.text(pdfSafeText(formatRupiah(invoice.remaining_amount)), 191, afterTableY + 28.8, { align: 'right' })

  let nextSectionY = afterTableY + 46
  if (invoice.payments.length > 0) {
    nextSectionY = drawSectionHeading(doc, nextSectionY, 'Riwayat Pembayaran Invoice Ini')

    safeAutoTable(doc, {
      startY: nextSectionY,
      head: [['No. Kwitansi', 'Tanggal Bayar', 'Nominal Diterima', 'Sisa Setelah Bayar', 'Catatan']],
      body: invoice.payments.map((p) => [
        p.receipt_number,
        formatDateID(p.payment_date),
        formatRupiah(p.amount),
        formatRupiah(p.remaining_after),
        p.notes || '-',
      ]),
      theme: 'grid',
      headStyles: { fillColor: BRAND_TABLE_HEAD, fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      columnStyles: {
        0: { cellWidth: 34, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 30, halign: 'center' },
        2: { cellWidth: 32, halign: 'right', fontStyle: 'bold', textColor: SEMANTIC_GREEN },
        3: { cellWidth: 32, halign: 'right' },
        4: { cellWidth: 54, halign: 'left' },
      },
    })
    nextSectionY = (doc.lastAutoTable?.finalY ?? nextSectionY + 20) + 12
  }

  if (nextSectionY < 252) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
    doc.text('Penerima / Pemesan,', 44, nextSectionY, { align: 'center' })
    doc.text('Hormat Kami,', 166, nextSectionY, { align: 'center' })

    doc.setDrawColor(190, 204, 197)
    doc.setLineWidth(0.3)
    doc.line(20, nextSectionY + 17, 68, nextSectionY + 17)
    doc.line(142, nextSectionY + 17, 190, nextSectionY + 17)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.4)
    doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
    doc.text(pdfSafeText(po.customer_name), 44, nextSectionY + 22, { align: 'center' })
    doc.text(pdfSafeText(storeName), 166, nextSectionY + 22, { align: 'center' })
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
  const storeLogo = (settings?.store_logo || '').trim()
  const isLunas = payment.remaining_after <= 0

  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.rect(0, 0, 210, 2.8, 'F')
  doc.rect(0, 2.8, 3.6, 145.2, 'F')

  doc.setFillColor(252, 253, 252)
  doc.rect(3.6, 2.8, 206.4, 27.2, 'F')

  drawBrandEmblem(doc, 11, 7.5, 16.5, storeName, storeLogo)

  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14.5)
  doc.text(storeName, 31.5, 13.8, { maxWidth: 92 })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text([storeAddress, storePhone ? `Telp: ${storePhone}` : ''].filter(Boolean).join('  |  '), 31.5, 19.8, {
    maxWidth: 100,
  })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('BUKTI PEMBAYARAN RESMI', 198, 9.8, { align: 'right' })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13.5)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text('KWITANSI', 198, 16.4, { align: 'right' })

  const rcptLabel = pdfSafeText(payment.receipt_number)
  doc.setFontSize(8.2)
  const pillW = Math.max(32, doc.getTextWidth(rcptLabel) + 9)
  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(186, 214, 202)
  doc.setLineWidth(0.25)
  doc.roundedRect(198 - pillW, 19.2, pillW, 6.4, 1.6, 1.6, 'FD')
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text(rcptLabel, 198 - pillW / 2, 23.4, { align: 'center' })

  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.35)
  doc.line(11, 30, 198, 30)
  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.rect(11, 29.5, 24, 1, 'F')

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.3)
  doc.roundedRect(11, 35, 187, 73, 2.8, 2.8, 'FD')

  const stampBg = isLunas ? SEMANTIC_GREEN_BG : SEMANTIC_AMBER_BG
  const stampColor = isLunas ? SEMANTIC_GREEN : SEMANTIC_AMBER
  doc.setFillColor(stampBg[0], stampBg[1], stampBg[2])
  doc.setDrawColor(stampColor[0], stampColor[1], stampColor[2])
  doc.setLineWidth(0.4)
  doc.roundedRect(150, 39.5, 42, 9.5, 2, 2, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.4)
  doc.setTextColor(stampColor[0], stampColor[1], stampColor[2])
  doc.text(isLunas ? 'LUNAS' : 'SEBAGIAN / DP', 171, 45.6, { align: 'center' })

  const drawRow = (label: string, value: string, yPos: number, boldVal = false, valColor: RGB = INK_PRIMARY) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
    doc.text(pdfSafeText(label), 17, yPos)
    doc.text(':', 57, yPos)

    doc.setFont('helvetica', boldVal ? 'bold' : 'normal')
    doc.setFontSize(boldVal ? 9.5 : 8.9)
    doc.setTextColor(valColor[0], valColor[1], valColor[2])
    doc.text(pdfSafeText(value), 61, yPos, { maxWidth: 85 })

    doc.setDrawColor(237, 242, 239)
    doc.setLineWidth(0.2)
    doc.line(17, yPos + 3.1, 192, yPos + 3.1)
  }

  drawRow('Sudah Diterima Dari', po.customer_name, 44.5, true)
  drawRow('Referensi PO / Inv', `${po.po_number}  |  ${payment.invoice_number}`, 54.5, true)
  drawRow('Tanggal Pembayaran', formatDateID(payment.payment_date), 64.5)
  drawRow(
    'Sisa Tagihan',
    isLunas ? 'Rp 0 (Lunas)' : formatRupiah(payment.remaining_after),
    74.5,
    true,
    isLunas ? SEMANTIC_GREEN : SEMANTIC_RED,
  )
  drawRow('Keterangan', payment.notes || `Pembayaran pesanan ${payment.invoice_number}`, 84.5)

  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(194, 220, 209)
  doc.setLineWidth(0.25)
  doc.roundedRect(17, 91.5, 175, 11.5, 2, 2, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.4)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('TERBILANG:', 21, 98.4)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.7)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(`# ${terbilangRupiah(payment.amount)} #`), 42, 98.4, { maxWidth: 146 })

  doc.setFillColor(BRAND_TABLE_HEAD[0], BRAND_TABLE_HEAD[1], BRAND_TABLE_HEAD[2])
  doc.roundedRect(11, 114, 98, 22, 2.6, 2.6, 'F')
  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.rect(11, 114, 3.2, 22, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.2)
  doc.setTextColor(178, 224, 206)
  doc.text('NOMINAL PEMBAYARAN DITERIMA', 18.5, 121.2)
  doc.setFontSize(14.8)
  doc.setTextColor(255, 255, 255)
  doc.text(pdfSafeText(formatRupiah(payment.amount)), 18.5, 131)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text(`Diterima pada ${pdfSafeText(formatDateID(payment.payment_date))}`, 167, 117.2, { align: 'center' })
  doc.setDrawColor(186, 200, 193)
  doc.setLineWidth(0.3)
  doc.line(138, 131.5, 196, 131.5)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(payment.created_by_name || storeName), 167, 136.2, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.2)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text(`Petugas Penerima - ${storeName}`, 167, 140.4, { align: 'center' })

  doc.save(`${payment.receipt_number}-${payment.invoice_number}.pdf`)
}

export function downloadStockReportPdf(items: Item[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const todayLabel = formatDateID(new Date().toISOString().slice(0, 10))
  const threshold = settings?.low_stock_threshold ?? 5
  const totalStock = items.reduce((s, i) => s + i.stok, 0)
  const lowCount = items.filter((i) => i.stok <= threshold).length
  const totalVal = items.reduce((s, i) => s + i.stok * i.harga, 0)

  drawHeader(doc, settings, 'LAPORAN STOK BARANG', todayLabel, 'INVENTORI GUDANG')
  const startY = drawReportMetaBanner(doc, todayLabel, `${items.length} jenis barang terdaftar`, [
    { label: 'Total Jenis', value: String(items.length), accent: BRAND_DEEP },
    { label: 'Total Unit Stok', value: totalStock.toLocaleString('id-ID'), accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: `Stok Menipis (<=${threshold})`, value: String(lowCount), accent: lowCount > 0 ? SEMANTIC_RED : BRAND_DEEP, valueColor: lowCount > 0 ? SEMANTIC_RED : SEMANTIC_GREEN },
    { label: 'Estimasi Nilai Stok', value: formatRupiah(totalVal), accent: BRAND_TABLE_HEAD },
  ])

  safeAutoTable(doc, {
    startY,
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
    headStyles: { fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 46, halign: 'left' },
      3: { cellWidth: 20, halign: 'center' },
      4: { cellWidth: 18, halign: 'center' },
      5: { cellWidth: 26, halign: 'right' },
      6: { cellWidth: 20, halign: 'center' },
      7: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 7) {
        const val = Number(data.cell.raw)
        if (Number.isFinite(val) && val <= threshold) {
          data.cell.styles.textColor = SEMANTIC_RED
          data.cell.styles.fillColor = SEMANTIC_RED_BG
        } else {
          data.cell.styles.textColor = SEMANTIC_GREEN
        }
      }
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-stok-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockInReportPdf(records: StockInRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const todayLabel = formatDateID(new Date().toISOString().slice(0, 10))
  const totalQty = records.reduce((s, r) => s + r.jumlah, 0)
  const recipeCount = records.filter((r) => r.source === 'recipe').length
  const manualCount = records.length - recipeCount

  drawHeader(doc, settings, 'LAPORAN BARANG MASUK', todayLabel, 'PENERIMAAN GUDANG')
  const startY = drawReportMetaBanner(doc, todayLabel, `${records.length} catatan barang masuk`, [
    { label: 'Total Transaksi', value: String(records.length), accent: BRAND_DEEP },
    { label: 'Total Unit Masuk', value: `+${totalQty.toLocaleString('id-ID')}`, accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Input Manual', value: String(manualCount), accent: BRAND_TABLE_HEAD },
    { label: 'Dari Resep Atasan', value: String(recipeCount), accent: BRAND_DEEP },
  ])

  safeAutoTable(doc, {
    startY,
    head: [['No', 'Tanggal', 'Kode / Resep', 'Barang & Ukuran', 'Jumlah', 'PIC', 'Catatan']],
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
    headStyles: { fontSize: 8 },
    bodyStyles: { fontSize: 7.8 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 25, halign: 'center' },
      2: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 46, halign: 'left' },
      4: { cellWidth: 22, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_GREEN },
      5: { cellWidth: 24, halign: 'center' },
      6: { cellWidth: 32, halign: 'left' },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-barang-masuk-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadStockOutReportPdf(records: StockOutRecord[], settings: AppSettings | null): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const todayLabel = formatDateID(new Date().toISOString().slice(0, 10))
  const totalQty = records.reduce((s, r) => s + r.jumlah, 0)
  const poCount = records.filter((r) => r.source === 'po').length
  const recipeCount = records.filter((r) => r.source === 'recipe').length

  drawHeader(doc, settings, 'LAPORAN BARANG KELUAR', todayLabel, 'PENGELUARAN GUDANG')
  const startY = drawReportMetaBanner(doc, todayLabel, `${records.length} catatan barang keluar`, [
    { label: 'Total Transaksi', value: String(records.length), accent: BRAND_TABLE_HEAD },
    { label: 'Total Unit Keluar', value: `-${totalQty.toLocaleString('id-ID')}`, accent: SEMANTIC_RED, valueColor: SEMANTIC_RED },
    { label: 'Otomatis PO', value: String(poCount), accent: BRAND_DEEP },
    { label: 'Dari Resep Atasan', value: String(recipeCount), accent: BRAND_DEEP },
  ])

  safeAutoTable(doc, {
    startY,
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
    headStyles: { fontSize: 8 },
    bodyStyles: { fontSize: 7.8 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 25, halign: 'center' },
      2: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 46, halign: 'left' },
      4: { cellWidth: 22, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_RED },
      5: { cellWidth: 58, halign: 'left' },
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
  drawHeader(doc, settings, 'LAPORAN STOCK OPNAME', headerPeriod, 'AUDIT FISIK GUDANG')

  const surplusCount = records.filter((r) => r.selisih > 0).length
  const kurangCount = records.filter((r) => r.selisih < 0).length
  const sesuaiCount = records.filter((r) => r.selisih === 0).length

  const y = drawReportMetaBanner(doc, headerPeriod, `${records.length} baris hasil pemeriksaan`, [
    { label: 'Total Diperiksa', value: String(records.length), accent: BRAND_TABLE_HEAD },
    { label: 'Surplus (+)', value: `+${surplusCount} item`, accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Kurang / Hilang (-)', value: `-${kurangCount} item`, accent: SEMANTIC_RED, valueColor: SEMANTIC_RED },
    { label: 'Sesuai (0)', value: `${sesuaiCount} item`, accent: BRAND_DEEP },
  ])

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
    headStyles: { fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22, halign: 'center' },
      2: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 36, halign: 'left' },
      4: { cellWidth: 17, halign: 'center' },
      5: { cellWidth: 17, halign: 'center', fontStyle: 'bold' },
      6: { cellWidth: 17, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 19, halign: 'center' },
      8: { cellWidth: 26, halign: 'left' },
    },
    didParseCell: (data) => {
      styleOpnameDiffCell(data, 6)
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-stock-opname-${new Date().toISOString().slice(0, 10)}.pdf`)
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

  drawHeader(doc, opts.settings, 'LAPORAN STOK & MUTASI', periodText, 'RINGKASAN INVENTORI')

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
    { label: 'Jenis Barang', value: String(opts.items.length), accent: BRAND_TABLE_HEAD },
    { label: 'Masuk Periode', value: `+${totalMasuk.toLocaleString('id-ID')}`, accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Keluar Periode', value: `-${totalKeluar.toLocaleString('id-ID')}`, accent: SEMANTIC_RED, valueColor: SEMANTIC_RED },
    { label: 'Stok Saat Ini', value: totalStokNow.toLocaleString('id-ID'), accent: BRAND_DEEP, valueColor: BRAND_DEEP },
  ])

  y = drawSectionHeading(doc, y, '1. Ringkasan Stok Saat Ini & Mutasi Periode')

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
    headStyles: { fontSize: 7.6 },
    bodyStyles: { fontSize: 7.6 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 36, halign: 'left' },
      3: { cellWidth: 15, halign: 'center' },
      4: { cellWidth: 14, halign: 'center' },
      5: { cellWidth: 16, halign: 'center' },
      6: { cellWidth: 16, halign: 'center', textColor: SEMANTIC_GREEN, fontStyle: 'bold' },
      7: { cellWidth: 16, halign: 'center', textColor: SEMANTIC_RED, fontStyle: 'bold' },
      8: { cellWidth: 21, halign: 'center', fontStyle: 'bold' },
      9: { cellWidth: 22, halign: 'right' },
    },
  })

  if (opts.includeDetails !== false) {
    y = (doc.lastAutoTable?.finalY ?? y + 20) + 10
    y = drawSectionHeading(doc, y, `2. Rincian Barang Masuk pada Periode (${opts.stockIn.length} transaksi)`, SEMANTIC_GREEN)
    if (opts.stockIn.length > 0) {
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
        headStyles: { fontSize: 7.4 },
        bodyStyles: { fontSize: 7.4 },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 22, halign: 'center' },
          2: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 18, halign: 'center' },
          4: { cellWidth: 38, halign: 'left' },
          5: { cellWidth: 20, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_GREEN },
          6: { cellWidth: 22, halign: 'center' },
          7: { cellWidth: 32, halign: 'left' },
        },
      })
    } else {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada transaksi barang masuk pada periode dan filter yang dipilih.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }

    y = (doc.lastAutoTable?.finalY ?? y + 16) + 10
    y = drawSectionHeading(doc, y, `3. Rincian Barang Keluar pada Periode (${opts.stockOut.length} transaksi)`, SEMANTIC_RED)
    if (opts.stockOut.length > 0) {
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
        headStyles: { fontSize: 7.4 },
        bodyStyles: { fontSize: 7.4 },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 22, halign: 'center' },
          2: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 18, halign: 'center' },
          4: { cellWidth: 38, halign: 'left' },
          5: { cellWidth: 20, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_RED },
          6: { cellWidth: 22, halign: 'center' },
          7: { cellWidth: 32, halign: 'left' },
        },
      })
    } else {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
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
  drawHeader(doc, settings, 'LAPORAN PESANAN (PO)', periodText, 'PENJUALAN & PIUTANG')

  const totalTagihan = pos.reduce((s, p) => s + p.total_amount, 0)
  const totalBayar = pos.reduce((s, p) => s + p.paid_amount, 0)
  const totalSisa = pos.reduce((s, p) => s + p.remaining_amount, 0)

  const y = drawReportMetaBanner(doc, periodText, `${pos.length} Pesanan / PO`, [
    { label: 'Total PO', value: String(pos.length), accent: BRAND_TABLE_HEAD },
    { label: 'Total Tagihan', value: formatRupiah(totalTagihan), accent: BRAND_DEEP },
    { label: 'Total Diterima', value: formatRupiah(totalBayar), accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Sisa Piutang', value: formatRupiah(totalSisa), accent: totalSisa > 0 ? SEMANTIC_RED : BRAND_DEEP, valueColor: totalSisa > 0 ? SEMANTIC_RED : SEMANTIC_GREEN },
  ])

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
    headStyles: { fontSize: 7.6 },
    bodyStyles: { fontSize: 7.6 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 23, halign: 'center' },
      3: { cellWidth: 31, halign: 'left' },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 24, halign: 'right', textColor: SEMANTIC_GREEN, fontStyle: 'bold' },
      7: { cellWidth: 24, halign: 'right', textColor: SEMANTIC_RED, fontStyle: 'bold' },
      8: { cellWidth: 16, halign: 'center' },
    },
    didParseCell: (data) => {
      styleStatusCell(data, 8)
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
  drawHeader(doc, settings, 'LAPORAN RESEP ATASAN', periodText, 'INSTRUKSI GUDANG')

  const pendingCnt = recipes.filter((r) => r.status === 'pending').length
  const procCnt = recipes.filter((r) => r.status === 'processed').length
  const editedCnt = recipes.filter((r) => r.is_edited).length
  const y = drawReportMetaBanner(doc, periodText, `${recipes.length} resep atasan`, [
    { label: 'Total Resep', value: String(recipes.length), accent: BRAND_TABLE_HEAD },
    { label: 'Sudah Diproses', value: String(procCnt), accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Menunggu ACC', value: String(pendingCnt), accent: SEMANTIC_AMBER, valueColor: SEMANTIC_AMBER },
    { label: 'Ada Perubahan', value: String(editedCnt), accent: BRAND_DEEP },
  ])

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

  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'Kode Resep', 'Jenis', 'Tgl Pesan', 'Rincian Barang', 'Status', 'Tracking', 'Pembuat']],
    body: rows,
    theme: 'grid',
    headStyles: { fontSize: 7.5 },
    bodyStyles: { fontSize: 7.4 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 19, halign: 'center' },
      3: { cellWidth: 22, halign: 'center' },
      4: { cellWidth: 45, halign: 'left' },
      5: { cellWidth: 20, halign: 'center' },
      6: { cellWidth: 24, halign: 'center' },
      7: { cellWidth: 22, halign: 'center' },
    },
    didParseCell: (data) => {
      styleStatusCell(data, 5)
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
  drawHeader(doc, settings, 'LAPORAN RIWAYAT AKTIVITAS', periodText, 'JEJAK AUDIT SISTEM')

  const masterCnt = logs.filter((l) => l.actor_role === 'master').length
  const adminCnt = logs.length - masterCnt
  const y = drawReportMetaBanner(doc, periodText, `${logs.length} catatan jejak audit`, [
    { label: 'Total Aktivitas', value: String(logs.length), accent: BRAND_TABLE_HEAD },
    { label: 'Aksi Master', value: String(masterCnt), accent: SEMANTIC_AMBER, valueColor: SEMANTIC_AMBER },
    { label: 'Aksi Administrator', value: String(adminCnt), accent: BRAND_DEEP, valueColor: BRAND_DEEP },
  ])

  safeAutoTable(doc, {
    startY: y,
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
    headStyles: { fontSize: 7.5 },
    bodyStyles: { fontSize: 7.3 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 25, halign: 'center' },
      2: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 18, halign: 'center' },
      4: { cellWidth: 20, halign: 'center' },
      5: { cellWidth: 22, halign: 'center' },
      6: { cellWidth: 65, halign: 'left' },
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
    isAll ? 'LAPORAN LENGKAP GUDANG' : `LAPORAN TERPILIH (${activeSet.size} MODUL)`,
    periodText,
    'REKAPITULASI RESMI',
  )

  const inByItem = new Map<string, number>()
  for (const r of bundle.stockIn) inByItem.set(r.item_id, (inByItem.get(r.item_id) ?? 0) + r.jumlah)
  const outByItem = new Map<string, number>()
  for (const r of bundle.stockOut) outByItem.set(r.item_id, (outByItem.get(r.item_id) ?? 0) + r.jumlah)

  let y = drawReportMetaBanner(doc, periodText, filterText, [
    { label: 'Modul Dipilih', value: `${activeSet.size} / ${allKeys.length}`, accent: BRAND_DEEP },
    { label: 'Jenis Barang', value: String(bundle.items.length), accent: BRAND_TABLE_HEAD },
    { label: 'Masuk / Keluar', value: `${bundle.stockIn.length} / ${bundle.stockOut.length}`, accent: SEMANTIC_GREEN },
    { label: 'PO / SO / Resep', value: `${bundle.pos.length} / ${bundle.opnames.length} / ${bundle.recipes.length}`, accent: BRAND_DEEP },
  ])

  let sectionNo = 0
  let hasPrintedAny = false
  const nextY = () => {
    if (!hasPrintedAny) return y
    return (doc.lastAutoTable?.finalY ?? y) + 10
  }

  if (activeSet.has('stock')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Data Barang & Mutasi Stok (${bundle.items.length} jenis)`)
    hasPrintedAny = true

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
      headStyles: { fontSize: 7.6 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
        2: { cellWidth: 40, halign: 'left' },
        3: { cellWidth: 18, halign: 'center' },
        4: { cellWidth: 16, halign: 'center' },
        5: { cellWidth: 17, halign: 'center', textColor: SEMANTIC_GREEN, fontStyle: 'bold' },
        6: { cellWidth: 17, halign: 'center', textColor: SEMANTIC_RED, fontStyle: 'bold' },
        7: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
        8: { cellWidth: 24, halign: 'right' },
      },
    })
  }

  if (activeSet.has('stock_in')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Barang Masuk (${bundle.stockIn.length} baris)`, SEMANTIC_GREEN)
    hasPrintedAny = true
    if (bundle.stockIn.length > 0) {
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
        headStyles: { fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 26, halign: 'center' },
          1: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: 20, halign: 'center' },
          3: { cellWidth: 52, halign: 'left' },
          4: { cellWidth: 24, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_GREEN },
          5: { cellWidth: 34, halign: 'center' },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada data barang masuk pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  if (activeSet.has('stock_out')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Barang Keluar (${bundle.stockOut.length} baris)`, SEMANTIC_RED)
    hasPrintedAny = true
    if (bundle.stockOut.length > 0) {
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
        headStyles: { fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 26, halign: 'center' },
          1: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: 20, halign: 'center' },
          3: { cellWidth: 52, halign: 'left' },
          4: { cellWidth: 24, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_RED },
          5: { cellWidth: 34, halign: 'center' },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada data barang keluar pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  if (activeSet.has('pos')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Pesanan / PO & Pembayaran (${bundle.pos.length} PO)`, BRAND_DEEP)
    hasPrintedAny = true
    if (bundle.pos.length > 0) {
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
        headStyles: { fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 24, halign: 'center' },
          2: { cellWidth: 38, halign: 'left' },
          3: { cellWidth: 26, halign: 'right' },
          4: { cellWidth: 26, halign: 'right', textColor: SEMANTIC_GREEN, fontStyle: 'bold' },
          5: { cellWidth: 26, halign: 'right', textColor: SEMANTIC_RED, fontStyle: 'bold' },
          6: { cellWidth: 20, halign: 'center' },
        },
        didParseCell: (data) => {
          styleStatusCell(data, 6)
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada data PO pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  if (activeSet.has('opnames')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Stock Opname & Arsip Selisih (${bundle.opnames.length} baris)`, BRAND_TABLE_HEAD)
    hasPrintedAny = true
    if (bundle.opnames.length > 0) {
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
        headStyles: { fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 24, halign: 'center' },
          1: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: 40, halign: 'left' },
          3: { cellWidth: 18, halign: 'center' },
          4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          5: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          6: { cellWidth: 42, halign: 'left' },
        },
        didParseCell: (data) => {
          styleOpnameDiffCell(data, 5)
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada data stock opname pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  if (activeSet.has('recipes')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Resep Atasan (${bundle.recipes.length} resep)`, BRAND_DEEP)
    hasPrintedAny = true
    if (bundle.recipes.length > 0) {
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
        headStyles: { fontSize: 7.6 },
        bodyStyles: { fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 18, halign: 'center' },
          2: { cellWidth: 24, halign: 'center' },
          3: { cellWidth: 68, halign: 'left' },
          4: { cellWidth: 24, halign: 'center' },
          5: { cellWidth: 24, halign: 'center' },
        },
        didParseCell: (data) => {
          styleStatusCell(data, 4)
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada data resep atasan pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  if (activeSet.has('activities')) {
    sectionNo += 1
    y = drawSectionHeading(doc, nextY(), `${sectionNo}. Riwayat Aktivitas Sistem (${bundle.activities.length} catatan)`, BRAND_TABLE_HEAD)
    hasPrintedAny = true
    if (bundle.activities.length > 0) {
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
        headStyles: { fontSize: 7.5 },
        bodyStyles: { fontSize: 7.3 },
        columnStyles: {
          0: { cellWidth: 24, halign: 'center' },
          1: { cellWidth: 28, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: 22, halign: 'center' },
          3: { cellWidth: 24, halign: 'center' },
          4: { cellWidth: 84, halign: 'left' },
        },
      })
    } else {
      doc.setFontSize(8.2)
      doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
      doc.text('Tidak ada riwayat aktivitas pada periode ini.', 18, y + 4)
      doc.lastAutoTable = { finalY: y + 8 }
    }
  }

  addPageFooters(doc, storeName)
  const filePrefix = isAll ? 'laporan-lengkap-stokruang' : 'laporan-terpilih-stokruang'
  doc.save(`${filePrefix}-${new Date().toISOString().slice(0, 10)}.pdf`)
}
