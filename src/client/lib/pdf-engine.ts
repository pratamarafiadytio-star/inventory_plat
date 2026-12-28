import jsPDF from 'jspdf'
import autoTable, { type UserOptions } from 'jspdf-autotable'
import type {
  ActivityLogRecord,
  AppSettings,
  DeliveryNoteRecord,
  GoodsReturnRecord,
  Item,
  POInvoiceSummary,
  POPaymentRecord,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  RecipeRecord,
  SalesInvoiceRecord,
  StockInRecord,
  StockOpnameRecord,
  StockOutRecord,
} from '@shared/types'
import { formatDateID, formatDateTimeID, formatRupiah, roleLabel, terbilangRupiah } from './format'
import { getActiveLocale, getDict } from '@/composables/useI18n'

interface JsPDFWithAutoTable extends jsPDF {
  lastAutoTable?: { finalY: number }
}

type RGB = [number, number, number]

const A4_MARGIN = { top: 16, right: 14, bottom: 22, left: 14 }
const A4_TABLE_WIDTH = 182

const INK_PRIMARY: RGB = [18, 35, 30]
const INK_SECONDARY: RGB = [75, 92, 85]
const INK_MUTED: RGB = [110, 125, 118]
const BRAND_DEEP: RGB = [11, 79, 62]
const BRAND_DEEP_ALT: RGB = [8, 61, 48]
const BRAND_GOLD: RGB = [212, 172, 94]
const BRAND_TABLE_HEAD: RGB = [15, 56, 45]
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

async function resolveLogoDataUrl(rawLogo?: string | null): Promise<string> {
  const trimmed = (rawLogo || '').trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('data:image/')) return trimmed
  const loaded = await loadImageAsJpegDataUrl(trimmed)
  return loaded || ''
}

function drawCurvedHeaderBanner(
  doc: jsPDF,
  settings: AppSettings | null,
  logoDataUrl: string,
  title: string,
  docNumber: string,
  eyebrow: string,
  compact = false,
) {
  const storeName = pdfSafeText(settings?.store_name || 'Stokruang')
  const storeTagline = pdfSafeText(settings?.store_tagline || 'Manajemen Gudang & Inventori')
  const storeAddress = pdfSafeText(settings?.store_address || '')
  const storePhone = pdfSafeText(settings?.store_phone || '')

  const rightH = compact ? 27 : 31
  const leftH = compact ? 32 : 37
  const softRightH = compact ? 31.5 : 36.5
  const softLeftH = compact ? 36 : 41.5

  doc.setFillColor(235, 245, 240)
  doc
    .moveTo(0, 0)
    .lineTo(210, 0)
    .lineTo(210, softRightH)
    .curveTo(152, softRightH + 6.5, 92, softLeftH - 9, 0, softLeftH)
    .close()
    .fill()

  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc
    .moveTo(0, 0)
    .lineTo(210, 0)
    .lineTo(210, rightH)
    .curveTo(154, rightH + 7, 94, leftH - 9.5, 0, leftH)
    .close()
    .fill()

  doc.setFillColor(BRAND_DEEP_ALT[0], BRAND_DEEP_ALT[1], BRAND_DEEP_ALT[2])
  doc
    .moveTo(116, 0)
    .lineTo(210, 0)
    .lineTo(210, rightH)
    .curveTo(176, rightH + 3.5, 144, rightH - 8, 116, 0)
    .close()
    .fill()

  doc.setDrawColor(BRAND_GOLD[0], BRAND_GOLD[1], BRAND_GOLD[2])
  doc.setLineWidth(0.7)
  doc
    .moveTo(0, leftH + 1.1)
    .curveTo(94, leftH - 8.4, 154, rightH + 8.1, 210, rightH + 1.1)
    .stroke()

  const badgeSize = compact ? 15.5 : 17
  const badgeY = compact ? 6.2 : 8
  drawBrandEmblem(doc, 14, badgeY, badgeSize, storeName, logoDataUrl)

  const textX = 14 + badgeSize + 4.5
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(compact ? 14 : 15.5)
  doc.text(storeName, textX, compact ? 12.2 : 14.2, { maxWidth: 86 })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(compact ? 7.4 : 7.9)
  doc.setTextColor(209, 235, 226)
  doc.text(storeAddress || storeTagline, textX, compact ? 17.4 : 19.8, { maxWidth: 88 })
  if (storePhone) {
    doc.text(`Telp: ${storePhone}`, textX, compact ? 21.8 : 24.5)
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.9)
  doc.setTextColor(232, 207, 144)
  doc.text(pdfSafeText(eyebrow).toUpperCase(), 196, compact ? 8.8 : 10.5, { align: 'right' })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(compact ? 13.5 : 15)
  doc.setTextColor(255, 255, 255)
  doc.text(pdfSafeText(title), 196, compact ? 15.2 : 17.6, { align: 'right' })

  const cleanNum = pdfSafeText(docNumber)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(compact ? 8 : 8.5)
  const pillW = Math.min(76, Math.max(30, doc.getTextWidth(cleanNum) + 10))
  const pillY = compact ? 17.8 : 20.6
  doc.setFillColor(16, 98, 77)
  doc.setDrawColor(BRAND_GOLD[0], BRAND_GOLD[1], BRAND_GOLD[2])
  doc.setLineWidth(0.3)
  doc.roundedRect(196 - pillW, pillY, pillW, 6.4, 2, 2, 'FD')
  doc.setTextColor(255, 255, 255)
  doc.text(cleanNum, 196 - pillW / 2, pillY + 4.3, { align: 'center', maxWidth: pillW - 4 })

  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
}

function drawBottomCurveFlourish(doc: jsPDF, pageH: number) {
  doc.setFillColor(237, 246, 242)
  doc
    .moveTo(124, pageH)
    .curveTo(156, pageH - 1.5, 184, pageH - 8.5, 210, pageH - 11.5)
    .lineTo(210, pageH)
    .close()
    .fill()

  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc
    .moveTo(154, pageH)
    .curveTo(176, pageH - 1, 194, pageH - 4.8, 210, pageH - 7)
    .lineTo(210, pageH)
    .close()
    .fill()
}

export async function downloadInvoicePdf(
  po: PurchaseOrderDetail,
  invoice: POInvoiceSummary,
  settings: AppSettings | null,
  itemsList?: Item[],
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const logoDataUrl = await resolveLogoDataUrl(settings?.store_logo)
  drawCurvedHeaderBanner(doc, settings, logoDataUrl, 'INVOICE', invoice.invoice_number, 'TAGIHAN RESMI', false)

  const isLunas = invoice.remaining_amount <= 0
  const isPartial = !isLunas && invoice.paid_amount > 0
  const statusColor: RGB = isLunas ? SEMANTIC_GREEN : isPartial ? SEMANTIC_AMBER : SEMANTIC_RED
  const statusBg: RGB = isLunas ? SEMANTIC_GREEN_BG : isPartial ? SEMANTIC_AMBER_BG : SEMANTIC_RED_BG
  const paidPct =
    invoice.total_amount > 0 ? Math.min(100, Math.round((invoice.paid_amount / invoice.total_amount) * 100)) : 0

  const cardY = 45
  const cardH = 30

  doc.setFillColor(248, 251, 249)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.28)
  doc.roundedRect(14, cardY, 76, cardH, 3, 3, 'FD')
  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.roundedRect(14, cardY, 2.4, cardH, 1.2, 1.2, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.9)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('KEPADA / PEMESAN', 19.5, cardY + 5.6)
  doc.setFontSize(11.4)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(po.customer_name), 19.5, cardY + 12.2, { maxWidth: 68 })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text(pdfSafeText(`Nomor PO : ${po.po_number}`), 19.5, cardY + 18.6)
  doc.text(pdfSafeText(`Tgl Pesan : ${formatDateID(po.order_date)}`), 19.5, cardY + 23.6)
  if (po.notes) {
    doc.setFontSize(7.2)
    doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
    doc.text(pdfSafeText(`Catatan: ${po.notes}`), 19.5, cardY + 28, { maxWidth: 68 })
  }

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.roundedRect(93.5, cardY, 49, cardH, 3, 3, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.9)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text('STATUS PEMBAYARAN', 98, cardY + 5.6)

  doc.setFillColor(statusBg[0], statusBg[1], statusBg[2])
  doc.setDrawColor(statusColor[0], statusColor[1], statusColor[2])
  doc.setLineWidth(0.32)
  doc.roundedRect(98, cardY + 8.5, 40, 7.2, 2, 2, 'FD')
  doc.setFontSize(7.8)
  doc.setTextColor(statusColor[0], statusColor[1], statusColor[2])
  doc.text(pdfSafeText(invoice.status).toUpperCase(), 118, cardY + 13.3, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.4)
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text(`Progres Bayar: ${paidPct}%`, 98, cardY + 20.6)

  doc.setFillColor(229, 237, 233)
  doc.roundedRect(98, cardY + 22.4, 40, 2.2, 1, 1, 'F')
  if (paidPct > 0) {
    doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
    doc.roundedRect(98, cardY + 22.4, Math.max(2.5, (40 * paidPct) / 100), 2.2, 1, 1, 'F')
  }
  doc.setFontSize(7)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text(pdfSafeText(`Dicetak: ${formatDateID(new Date().toISOString().slice(0, 10))}`), 98, cardY + 28)

  const summaryBg = isLunas ? BRAND_DEEP : ([255, 255, 255] as RGB)
  const summaryBorder = isLunas ? BRAND_DEEP : ([239, 198, 198] as RGB)
  doc.setFillColor(summaryBg[0], summaryBg[1], summaryBg[2])
  doc.setDrawColor(summaryBorder[0], summaryBorder[1], summaryBorder[2])
  doc.roundedRect(146, cardY, 50, cardH, 3, 3, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.9)
  doc.setTextColor(isLunas ? 186 : 153, isLunas ? 230 : 27, isLunas ? 214 : 27)
  doc.text(isLunas ? 'TAGIHAN LUNAS' : 'SISA YANG HARUS DIBAYAR', 150.5, cardY + 5.6)

  doc.setFontSize(11.6)
  doc.setTextColor(isLunas ? 255 : SEMANTIC_RED[0], isLunas ? 255 : SEMANTIC_RED[1], isLunas ? 255 : SEMANTIC_RED[2])
  doc.text(pdfSafeText(formatRupiah(invoice.remaining_amount)), 150.5, cardY + 14.5, { maxWidth: 42 })

  doc.setDrawColor(isLunas ? 36 : 238, isLunas ? 116 : 226, isLunas ? 96 : 226)
  doc.setLineWidth(0.25)
  doc.line(150.5, cardY + 18.2, 191.5, cardY + 18.2)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.3)
  doc.setTextColor(isLunas ? 212 : 91, isLunas ? 238 : 107, isLunas ? 228 : 100)
  doc.text(pdfSafeText(`Total: ${formatRupiah(invoice.total_amount)}`), 150.5, cardY + 23)
  doc.text(pdfSafeText(`Dibayar: ${formatRupiah(invoice.paid_amount)}`), 150.5, cardY + 27.5)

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
    `${it.nama_barang} (${it.ukuran})\nKode: ${it.kode_barang}`,
    `${it.qty} ${it.satuan}`,
    formatRupiah(it.unit_price),
    formatRupiah(it.subtotal),
  ])

  safeAutoTable(doc, {
    startY: 81,
    head: [['No', 'Foto', 'Tgl Pesan', 'Rincian Barang & Ukuran', 'Jumlah', 'Harga Satuan', 'Subtotal']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: BRAND_DEEP, fontSize: 8.1 },
    bodyStyles: {
      fontSize: 8.2,
      minCellHeight: hasAnyPhoto ? 16 : 9.8,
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
            doc.roundedRect(x, y, imgSize, imgSize, 1.2, 1.2, 'S')
          } catch {}
        }
      }
    },
  })

  let afterTableY = (doc.lastAutoTable?.finalY ?? 120) + 8
  if (afterTableY > 214) {
    doc.addPage()
    afterTableY = 18
  }

  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(194, 218, 207)
  doc.roundedRect(14, afterTableY, 96, 38, 3, 3, 'FD')
  doc.setFontSize(7.1)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('TERBILANG TOTAL TAGIHAN', 19, afterTableY + 6.5)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.8)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(`"${terbilangRupiah(invoice.total_amount)}"`), 19, afterTableY + 13, { maxWidth: 86 })

  doc.setDrawColor(208, 224, 216)
  doc.setLineWidth(0.2)
  doc.line(19, afterTableY + 25.5, 105, afterTableY + 25.5)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.4)
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text('Invoice ini sah dan diterbitkan secara resmi oleh sistem.', 19, afterTableY + 30.5)
  doc.text('Terima kasih atas kepercayaan dan kerja sama Anda.', 19, afterTableY + 34.6)

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.roundedRect(114, afterTableY, 82, 38, 3, 3, 'FD')

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_SECONDARY[0], INK_SECONDARY[1], INK_SECONDARY[2])
  doc.text('Total Tagihan Invoice', 119.5, afterTableY + 8.5)
  doc.text('Sudah Dibayar', 119.5, afterTableY + 16)

  doc.setFont('helvetica', 'bold')
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(formatRupiah(invoice.total_amount)), 190.5, afterTableY + 8.5, { align: 'right' })
  doc.setTextColor(SEMANTIC_GREEN[0], SEMANTIC_GREEN[1], SEMANTIC_GREEN[2])
  doc.text(pdfSafeText(formatRupiah(invoice.paid_amount)), 190.5, afterTableY + 16, { align: 'right' })

  const remFill = isLunas ? BRAND_DEEP : SEMANTIC_RED_BG
  const remText = isLunas ? ([255, 255, 255] as RGB) : SEMANTIC_RED
  doc.setFillColor(remFill[0], remFill[1], remFill[2])
  doc.roundedRect(116.5, afterTableY + 21.5, 77, 13.5, 2.5, 2.5, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(remText[0], remText[1], remText[2])
  doc.text(isLunas ? 'STATUS: LUNAS' : 'SISA TAGIHAN', 120.5, afterTableY + 29.8)
  doc.setFontSize(10.8)
  doc.text(pdfSafeText(formatRupiah(invoice.remaining_amount)), 190.5, afterTableY + 29.8, { align: 'right' })

  let nextSectionY = afterTableY + 47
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

  if (nextSectionY < 248) {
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

  const totalPages = doc.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    drawBottomCurveFlourish(doc, 297)
  }
  addPageFooters(doc, storeName)
  doc.save(`${invoice.invoice_number}.pdf`)
}

export async function downloadReceiptPdf(
  po: PurchaseOrderDetail,
  payment: POPaymentRecord,
  settings: AppSettings | null,
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' })

  const storeName = pdfSafeText(settings?.store_name || 'Stokruang')
  const logoDataUrl = await resolveLogoDataUrl(settings?.store_logo)
  const isLunas = payment.remaining_after <= 0

  drawCurvedHeaderBanner(
    doc,
    settings,
    logoDataUrl,
    'KWITANSI PEMBAYARAN',
    payment.receipt_number,
    'BUKTI PEMBAYARAN SAH',
    true,
  )

  drawBottomCurveFlourish(doc, 148)

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.setLineWidth(0.3)
  doc.roundedRect(14, 38.5, 182, 62, 3.5, 3.5, 'FD')

  doc.setFillColor(246, 250, 248)
  doc.roundedRect(14.4, 38.9, 181.2, 16.5, 3, 3, 'F')
  doc.setDrawColor(225, 234, 229)
  doc.setLineWidth(0.25)
  doc.line(14, 55.4, 196, 55.4)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.9)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('SUDAH DITERIMA DARI', 19.5, 44.3)
  doc.setFontSize(12.2)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(po.customer_name), 19.5, 51.6, { maxWidth: 118 })

  const stampBg = isLunas ? SEMANTIC_GREEN_BG : SEMANTIC_AMBER_BG
  const stampColor = isLunas ? SEMANTIC_GREEN : SEMANTIC_AMBER
  doc.setFillColor(stampBg[0], stampBg[1], stampBg[2])
  doc.setDrawColor(stampColor[0], stampColor[1], stampColor[2])
  doc.setLineWidth(0.45)
  doc.roundedRect(146, 42.3, 44, 9.6, 2.4, 2.4, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.2)
  doc.setTextColor(stampColor[0], stampColor[1], stampColor[2])
  doc.text(isLunas ? 'LUNAS' : 'SEBAGIAN / DP', 168, 48.3, { align: 'center' })

  const drawMetaPill = (x: number, w: number, label: string, val: string) => {
    doc.setFillColor(248, 251, 249)
    doc.setDrawColor(222, 232, 227)
    doc.setLineWidth(0.22)
    doc.roundedRect(x, 59, w, 12.2, 2.2, 2.2, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.4)
    doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
    doc.text(label, x + 3.5, 63.3)
    doc.setFontSize(8.6)
    doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
    doc.text(pdfSafeText(val), x + 3.5, 68.8, { maxWidth: w - 6 })
  }

  drawMetaPill(19.5, 52, 'NOMOR PO', po.po_number)
  drawMetaPill(75, 58, 'INVOICE TUJUAN', payment.invoice_number)
  drawMetaPill(136.5, 53.5, 'TANGGAL PEMBAYARAN', formatDateID(payment.payment_date))

  doc.setFillColor(BRAND_SOFT_BG[0], BRAND_SOFT_BG[1], BRAND_SOFT_BG[2])
  doc.setDrawColor(190, 218, 206)
  doc.setLineWidth(0.28)
  doc.roundedRect(19.5, 74.5, 170.5, 12.2, 2.4, 2.4, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.2)
  doc.setTextColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.text('TERBILANG', 23.5, 79.2)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.9)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(`# ${terbilangRupiah(payment.amount)} #`), 23.5, 84.4, { maxWidth: 162 })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.2)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text('KETERANGAN:', 19.5, 95)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(
    pdfSafeText(payment.notes || `Pembayaran pesanan untuk ${payment.invoice_number}`),
    44,
    95,
    { maxWidth: 146 },
  )

  const footY = 105.5
  const footH = 29

  doc.setFillColor(BRAND_DEEP[0], BRAND_DEEP[1], BRAND_DEEP[2])
  doc.roundedRect(14, footY, 72, footH, 3.2, 3.2, 'F')
  doc.setFillColor(BRAND_GOLD[0], BRAND_GOLD[1], BRAND_GOLD[2])
  doc.roundedRect(14, footY, 2.8, footH, 1.4, 1.4, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(232, 207, 144)
  doc.text('NOMINAL DITERIMA', 20.5, footY + 7.5)
  doc.setFontSize(14.5)
  doc.setTextColor(255, 255, 255)
  doc.text(pdfSafeText(formatRupiah(payment.amount)), 20.5, footY + 17.5, { maxWidth: 62 })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(196, 228, 216)
  doc.text('Pembayaran resmi tercatat di sistem', 20.5, footY + 24.4)

  doc.setFillColor(isLunas ? SEMANTIC_GREEN_BG[0] : SEMANTIC_RED_BG[0], isLunas ? SEMANTIC_GREEN_BG[1] : SEMANTIC_RED_BG[1], isLunas ? SEMANTIC_GREEN_BG[2] : SEMANTIC_RED_BG[2])
  doc.setDrawColor(isLunas ? 167 : 244, isLunas ? 228 : 196, isLunas ? 202 : 196)
  doc.setLineWidth(0.28)
  doc.roundedRect(90, footY, 52, footH, 3.2, 3.2, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.9)
  doc.setTextColor(isLunas ? SEMANTIC_GREEN[0] : SEMANTIC_RED[0], isLunas ? SEMANTIC_GREEN[1] : SEMANTIC_RED[1], isLunas ? SEMANTIC_GREEN[2] : SEMANTIC_RED[2])
  doc.text('SISA TAGIHAN', 94.5, footY + 7.5)
  doc.setFontSize(11.4)
  doc.text(
    pdfSafeText(isLunas ? 'Rp 0' : formatRupiah(payment.remaining_after)),
    94.5,
    footY + 17,
    { maxWidth: 44 },
  )
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.1)
  doc.text(isLunas ? 'Tagihan invoice telah lunas' : 'Setelah pembayaran ini', 94.5, footY + 24.4)

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(BORDER_SUBTLE[0], BORDER_SUBTLE[1], BORDER_SUBTLE[2])
  doc.roundedRect(146, footY, 50, footH, 3.2, 3.2, 'FD')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.2)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text('Petugas Penerima,', 171, footY + 6.5, { align: 'center' })
  doc.setDrawColor(186, 200, 193)
  doc.setLineWidth(0.28)
  doc.line(153, footY + 18.8, 189, footY + 18.8)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.2)
  doc.setTextColor(INK_PRIMARY[0], INK_PRIMARY[1], INK_PRIMARY[2])
  doc.text(pdfSafeText(payment.created_by_name || storeName), 171, footY + 23.4, { align: 'center', maxWidth: 44 })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.8)
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text(storeName, 171, footY + 27, { align: 'center', maxWidth: 44 })

  doc.setFontSize(7)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(INK_MUTED[0], INK_MUTED[1], INK_MUTED[2])
  doc.text(pdfSafeText(`${storeName}  |  Dicetak ${formatDateTimeID(new Date().toISOString())}`), 14, 142.5)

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


async function renderOfficialSalesDocumentPdf(params: {
  title: string
  headerMode: 'company_text' | 'stamp'
  rightMetaPairs: Array<{ label: string; value: string; bold?: boolean }>
  customerName: string
  customerAddress: string
  patientName: string
  showJrCare?: boolean
  items: Array<{
    kode_barang: string
    code_jr_care: string
    nama_barang: string
    ukuran: string
    satuan: string
    qty: number
    unit_price: number
    subtotal: number
  }>
  subtotal: number
  ppnPercent: number
  ppnAmount: number
  pphPercent?: number
  pphAmount?: number
  grandTotal: number
  preparedBy?: string
  approvedBy?: string
  receivedBy?: string
  settings: AppSettings | null
  filename: string
}): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const s = params.settings
  const p = getDict(getActiveLocale()).pdf
  const BLACK: RGB = [0, 0, 0]
  const WHITE: RGB = [255, 255, 255]

  const leftX = 14
  const rightEdge = 196
  const topY = 14

  let headerLeftBottomY = topY + 22

  if (params.headerMode === 'stamp') {
    const stampSrc = s?.company_stamp || '/gbw-stamp.png'
    const stampData = await resolveLogoDataUrl(stampSrc)
    if (stampData) {
      try {
        const fmt = stampData.includes('image/png') ? 'PNG' : 'JPEG'
        const props = doc.getImageProperties(stampData)
        const maxW = 66
        const maxH = 22
        const ratio = props.width && props.height ? props.width / props.height : 3
        let drawW = maxW
        let drawH = drawW / ratio
        if (drawH > maxH) {
          drawH = maxH
          drawW = drawH * ratio
        }
        doc.addImage(stampData, fmt, leftX, topY, drawW, drawH, undefined, 'FAST')
        headerLeftBottomY = topY + drawH + 3
      } catch {
      }
    } else {
      doc.setDrawColor(0, 0, 0)
      doc.setLineWidth(0.35)
      doc.rect(leftX, topY, 64, 18, 'S')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9.5)
      doc.setTextColor(0, 0, 0)
      doc.text(pdfSafeText(s?.store_name || 'STEMPEL PERUSAHAAN'), leftX + 32, topY + 10.5, { align: 'center' })
      headerLeftBottomY = topY + 21
    }
  } else {
    const companyName = pdfSafeText((s?.store_name || 'PT. GLOBAL BAGJA WIRATAMA').toUpperCase())
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(0, 0, 0)
    doc.text(companyName, leftX, topY + 4)
    const nameWidth = Math.min(108, doc.getTextWidth(companyName))
    doc.setDrawColor(0, 0, 0)
    doc.setLineWidth(0.45)
    doc.line(leftX, topY + 5.1, leftX + nameWidth, topY + 5.1)

    let infoY = topY + 10
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.8)
    doc.setTextColor(0, 0, 0)

    if (s?.store_address) {
      const addrLines = doc.splitTextToSize(pdfSafeText(s.store_address), 106)
      doc.text(addrLines, leftX, infoY)
      infoY += addrLines.length * 4.4
    }

    const phoneFax = [s?.store_phone, s?.company_fax].filter(Boolean).join(' / ')
    if (phoneFax) {
      doc.text(pdfSafeText(`Telp/fax : ${phoneFax}`), leftX, infoY)
      infoY += 4.6
    }

    if (s?.company_email) {
      doc.setFont('helvetica', 'bold')
      doc.text(pdfSafeText(`e-mail  : ${s.company_email}`), leftX, infoY)
      infoY += 4.6
    }

    headerLeftBottomY = Math.max(topY + 22, infoY + 2)
  }

  const legalLines: string[] = []
  if (s?.company_npwp) legalLines.push(`NPWP. No. ${s.company_npwp}`)
  if (s?.company_ipak) legalLines.push(`IDAK. No. ${s.company_ipak}`)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(0, 0, 0)
  let legalY = topY + 4.5
  for (const line of legalLines) {
    doc.text(pdfSafeText(line), rightEdge, legalY, { align: 'right' })
    legalY += 5.2
  }

  const metaY = Math.max(headerLeftBottomY + 5, legalY + 5, 42)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.8)
  doc.setTextColor(0, 0, 0)
  doc.text(p.custLabel, leftX, metaY)
  doc.text(':', leftX + 15, metaY)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(0, 0, 0)
  doc.text(pdfSafeText(params.customerName || '-'), leftX + 19, metaY, { maxWidth: 94 })

  let custBottomY = metaY + 5
  if (params.customerAddress) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.6)
    doc.setTextColor(0, 0, 0)
    const custAddrLines = doc.splitTextToSize(pdfSafeText(params.customerAddress), 94)
    doc.text(custAddrLines, leftX + 19, metaY + 5.2)
    custBottomY = metaY + 5.2 + custAddrLines.length * 4.2
  }

  const metaRightLabelX = 132
  const metaRightColonX = 152
  const metaRightValX = 155
  let rY = metaY
  for (const pair of params.rightMetaPairs) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.6)
    doc.setTextColor(0, 0, 0)
    doc.text(pdfSafeText(pair.label), metaRightLabelX, rY)
    doc.text(':', metaRightColonX, rY)
    doc.setFont('helvetica', pair.bold ? 'bold' : 'normal')
    doc.setTextColor(0, 0, 0)
    doc.text(pdfSafeText(pair.value), metaRightValX, rY, { maxWidth: 41 })
    rY += 5.2
  }

  const titleY = Math.max(custBottomY + 5, rY + 4)
  doc.setFont('helvetica', 'bolditalic')
  doc.setFontSize(12)
  doc.setTextColor(0, 0, 0)
  doc.text(params.title, 105, titleY, { align: 'center' })

  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.55)
  doc.line(leftX, titleY + 2.2, 78, titleY + 2.2)
  doc.line(132, titleY + 2.2, rightEdge, titleY + 2.2)
  doc.setLineWidth(0.25)
  doc.line(leftX, titleY + 3.2, rightEdge, titleY + 3.2)

  const showJrCare = Boolean(params.showJrCare)
  const labelColSpan = showJrCare ? 6 : 5

  const tableRows: Array<Array<string | Record<string, unknown>>> = params.items.map((it, idx) => {
    const namaFull = it.ukuran ? `${it.nama_barang} (${it.ukuran})` : it.nama_barang
    if (showJrCare) {
      return [
        String(idx + 1),
        it.kode_barang || '-',
        it.code_jr_care || '-',
        namaFull,
        `${it.qty} ${it.satuan}`,
        `${formatRupiah(it.unit_price)}/${it.satuan}`,
        formatRupiah(it.subtotal),
      ]
    }
    return [
      String(idx + 1),
      it.kode_barang || '-',
      namaFull,
      `${it.qty} ${it.satuan}`,
      `${formatRupiah(it.unit_price)}/${it.satuan}`,
      formatRupiah(it.subtotal),
    ]
  })

  tableRows.push([
    {
      content: p.subtotal,
      colSpan: labelColSpan,
      styles: { halign: 'right', fontStyle: 'bold', fillColor: WHITE, textColor: BLACK },
    },
    {
      content: formatRupiah(params.subtotal),
      styles: { halign: 'right', fontStyle: 'bold', fillColor: WHITE, textColor: BLACK },
    },
  ])

  tableRows.push([
    {
      content: `PPN ${params.ppnPercent}%`,
      colSpan: labelColSpan,
      styles: { halign: 'right', fontStyle: 'bold', fillColor: WHITE, textColor: BLACK },
    },
    {
      content: formatRupiah(params.ppnAmount),
      styles: { halign: 'right', fontStyle: 'bold', fillColor: WHITE, textColor: BLACK },
    },
  ])

  if (params.pphPercent && params.pphPercent > 0) {
    tableRows.push([
      {
        content: `PPh ${params.pphPercent}%`,
        colSpan: labelColSpan,
        styles: { halign: 'right', fontStyle: 'bold', fillColor: WHITE, textColor: BLACK },
      },
      {
        content: formatRupiah(params.pphAmount || 0),
        styles: { halign: 'right', fontStyle: 'bold', fillColor: WHITE, textColor: BLACK },
      },
    ])
  }

  tableRows.push([
    {
      content: p.grandTotal,
      colSpan: labelColSpan,
      styles: {
        halign: 'right',
        fontStyle: 'bold',
        fillColor: WHITE,
        textColor: BLACK,
        fontSize: 9.2,
      },
    },
    {
      content: formatRupiah(params.grandTotal),
      styles: {
        halign: 'right',
        fontStyle: 'bold',
        fillColor: WHITE,
        textColor: BLACK,
        fontSize: 9.2,
      },
    },
  ])

  const tableHead = showJrCare
    ? [[p.colNo, p.colCode, p.colJrCare, p.colName, p.colQty, p.colPrice, p.colTotal]]
    : [[p.colNo, p.colCode, p.colName, p.colQty, p.colPrice, p.colTotal]]

  const tableColumnStyles: UserOptions['columnStyles'] = showJrCare
    ? {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 24, halign: 'center' },
        2: { cellWidth: 26, halign: 'center' },
        3: { cellWidth: 52, halign: 'left' },
        4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
        5: { cellWidth: 26, halign: 'right' },
        6: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      }
    : {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 24, halign: 'center' },
        2: { cellWidth: 78, halign: 'left' },
        3: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
        4: { cellWidth: 26, halign: 'right' },
        5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      }

  safeAutoTable(doc, {
    startY: titleY + 6.5,
    head: tableHead,
    body: tableRows,
    theme: 'grid',
    alternateRowStyles: {
      fillColor: WHITE,
    },
    styles: {
      textColor: BLACK,
      lineColor: BLACK,
      lineWidth: 0.3,
    },
    headStyles: {
      fontSize: 8.3,
      fontStyle: 'bold',
      fillColor: WHITE,
      textColor: BLACK,
      lineColor: BLACK,
      lineWidth: 0.35,
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 8.2,
      fillColor: WHITE,
      textColor: BLACK,
      lineColor: BLACK,
      lineWidth: 0.28,
    },
    columnStyles: tableColumnStyles,
  })

  let y = (doc.lastAutoTable?.finalY ?? titleY + 60) + 8
  if (y > 225) {
    doc.addPage()
    y = 22
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(0, 0, 0)
  doc.text(p.patientLabel, leftX + 2, y)
  doc.text(':', leftX + 28, y)
  doc.setFont('helvetica', 'bold')
  doc.text(pdfSafeText(params.patientName || '-'), leftX + 32, y)

  doc.setFont('helvetica', 'italic')
  doc.setFontSize(7.8)
  doc.setTextColor(0, 0, 0)
  doc.text(pdfSafeText(`${p.inWordsLabel}: ${terbilangRupiah(params.grandTotal)}`), leftX + 2, y + 6, { maxWidth: 176 })

  const sigY = y + 18
  const cols = [
    { label: p.preparedBy, name: params.preparedBy || '', cx: 42 },
    { label: p.approvedBy, name: params.approvedBy || '', cx: 105 },
    { label: p.receivedBy, name: params.receivedBy || '', cx: 168 },
  ]
  for (const col of cols) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(0, 0, 0)
    doc.text(col.label, col.cx, sigY, { align: 'center' })

    doc.setDrawColor(0, 0, 0)
    doc.setLineWidth(0.3)
    doc.line(col.cx - 21, sigY + 19, col.cx + 21, sigY + 19)

    if (col.name) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.2)
      doc.setTextColor(0, 0, 0)
      doc.text(pdfSafeText(col.name), col.cx, sigY + 23.5, { align: 'center' })
    }
  }

  const bankName = s?.bank_name || 'Bank BNI'
  const bankNo = s?.bank_account_number || '231407343'
  const bankHolder = s?.bank_account_holder || s?.store_name || 'PT Global Bagja Wiratama'
  const bankY = Math.min(248, sigY + 30)

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.35)
  doc.rect(leftX, bankY, 82, 22, 'S')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(0, 0, 0)
  doc.text(p.bankTitle, leftX + 4, bankY + 5.8)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.2)
  doc.setTextColor(0, 0, 0)
  doc.text(pdfSafeText(`${bankName} ${bankNo}`), leftX + 4, bankY + 12)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(0, 0, 0)
  doc.text(pdfSafeText(bankHolder), leftX + 4, bankY + 17.6)

  drawCompanyContactFooterBW(doc, s)

  doc.save(params.filename)
}

function drawCompanyContactFooterBW(doc: JsPDFWithAutoTable, s: AppSettings | null): void {
  const address = pdfSafeText((s?.store_address || '').trim())
  const phone = pdfSafeText((s?.store_phone || '').trim())
  const email = pdfSafeText((s?.company_email || '').trim())
  if (!address && !phone && !email) return

  const pageCount = doc.getNumberOfPages()
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p)
    const barX = 14
    const barY = 276
    const barW = 182
    const barH = 12

    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(0, 0, 0)
    doc.setLineWidth(0.45)
    doc.roundedRect(barX, barY, barW, barH, 2.5, 2.5, 'FD')

    const midY = barY + barH / 2
    doc.setDrawColor(0, 0, 0)
    doc.setTextColor(0, 0, 0)

    const addrColX = barX + 4
    const phoneColX = barX + 94
    const emailColX = barX + 139

    doc.setLineWidth(0.35)
    doc.circle(addrColX + 2.5, midY, 2.5, 'S')
    doc.circle(addrColX + 2.5, midY - 0.5, 0.8, 'F')
    doc.line(addrColX + 2.5, midY + 0.3, addrColX + 2.5, midY + 1.8)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    if (address) {
      const addrLines = doc.splitTextToSize(address, 80).slice(0, 2)
      const textStartY = addrLines.length > 1 ? midY - 1.2 : midY + 1
      doc.text(addrLines, addrColX + 7, textStartY)
    } else {
      doc.text('-', addrColX + 7, midY + 1)
    }

    doc.setLineWidth(0.25)
    doc.line(phoneColX - 3, barY + 2.5, phoneColX - 3, barY + barH - 2.5)

    doc.setLineWidth(0.35)
    doc.circle(phoneColX + 2.5, midY, 2.5, 'S')
    doc.setLineWidth(0.45)
    doc.line(phoneColX + 1.7, midY - 0.9, phoneColX + 3.3, midY + 0.9)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.2)
    doc.text(phone ? `Telp : ${phone}` : 'Telp : -', phoneColX + 6.5, midY + 1, { maxWidth: 34 })

    doc.setLineWidth(0.25)
    doc.line(emailColX - 3, barY + 2.5, emailColX - 3, barY + barH - 2.5)

    doc.setLineWidth(0.35)
    doc.circle(emailColX + 2.5, midY, 2.5, 'S')
    doc.rect(emailColX + 1.1, midY - 1, 2.8, 2, 'S')
    doc.line(emailColX + 1.1, midY - 1, emailColX + 2.5, midY + 0.2)
    doc.line(emailColX + 3.9, midY - 1, emailColX + 2.5, midY + 0.2)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.text(email || '-', emailColX + 6.5, midY + 1, { maxWidth: 35 })
  }
}

export async function downloadGoodsReturnPdf(
  ret: GoodsReturnRecord,
  settings: AppSettings | null,
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const s = settings
  const BLACK: RGB = [0, 0, 0]
  const WHITE: RGB = [255, 255, 255]
  const leftX = 14
  const topY = 14

  const stampSrc = s?.company_stamp || '/gbw-stamp.png'
  const stampData = await resolveLogoDataUrl(stampSrc)
  let stampBottomY = topY + 22
  if (stampData) {
    try {
      const fmt = stampData.includes('image/png') ? 'PNG' : 'JPEG'
      const props = doc.getImageProperties(stampData)
      const maxW = 66
      const maxH = 22
      const ratio = props.width && props.height ? props.width / props.height : 3
      let drawW = maxW
      let drawH = drawW / ratio
      if (drawH > maxH) {
        drawH = maxH
        drawW = drawH * ratio
      }
      doc.addImage(stampData, fmt, leftX, topY, drawW, drawH, undefined, 'FAST')
      stampBottomY = topY + drawH + 4
    } catch {
    }
  }

  const titleY = Math.max(stampBottomY + 8, 48)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.setTextColor(0, 0, 0)
  doc.text('NOTA RETUR BARANG', 105, titleY, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text(
    pdfSafeText(`No. Retur : ${ret.return_number}   |   Tanggal : ${formatDateID(ret.return_date)}`),
    105,
    titleY + 6,
    { align: 'center' },
  )

  let y = titleY + 16
  const drawPartyBlock = (
    heading: string,
    nama: string,
    alamat: string,
    kontak: string,
  ) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(0, 0, 0)
    doc.text(heading, leftX, y)
    y += 5.5

    const rows: Array<[string, string]> = [
      ['Nama', nama || '-'],
      ['Alamat', alamat || '-'],
      ['Kontak', kontak || ''],
    ]
    for (const [label, val] of rows) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.text(label, leftX, y)
      doc.text(':', leftX + 24, y)
      doc.setFont('helvetica', 'normal')
      const wrapped = doc.splitTextToSize(pdfSafeText(val), 150)
      doc.text(wrapped, leftX + 28, y)
      y += Math.max(5.2, wrapped.length * 4.6)
    }
    y += 4
  }

  drawPartyBlock(
    'Penerima',
    s?.store_name || 'PT. Global Bagja Wiratama',
    s?.store_address || '',
    s?.store_phone || '',
  )
  drawPartyBlock(
    'Pengirim',
    ret.customer_name || '-',
    ret.customer_address || '',
    ret.customer_phone || '',
  )

  safeAutoTable(doc, {
    startY: y + 2,
    head: [['No. Invoice', 'Nama Pasien', 'Deskripsi Barang', 'Jumlah', 'Alasan Retur']],
    body: ret.items.map((it) => [
      ret.invoice_number || ret.dn_number || '-',
      ret.patient_name || '-',
      `${it.nama_barang}${it.ukuran ? ` (${it.ukuran})` : ''}${ret.is_jr_care && it.code_jr_care ? ` [JR: ${it.code_jr_care}]` : ''}`,
      `${it.qty} ${it.satuan}`,
      it.reason || '-',
    ]),
    theme: 'grid',
    alternateRowStyles: { fillColor: WHITE },
    styles: {
      textColor: BLACK,
      lineColor: BLACK,
      lineWidth: 0.35,
      fontSize: 8.8,
      cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
    },
    headStyles: {
      fillColor: WHITE,
      textColor: BLACK,
      fontStyle: 'bold',
      halign: 'center',
      lineColor: BLACK,
      lineWidth: 0.4,
    },
    bodyStyles: {
      fillColor: WHITE,
      textColor: BLACK,
      lineColor: BLACK,
      lineWidth: 0.35,
    },
    columnStyles: {
      0: { cellWidth: 32, halign: 'left' },
      1: { cellWidth: 38, halign: 'left' },
      2: { cellWidth: 58, halign: 'left' },
      3: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 34, halign: 'center' },
    },
  })

  const afterY = (doc.lastAutoTable?.finalY ?? y + 36) + 9
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(0, 0, 0)
  doc.text(
    pdfSafeText(
      `Ketentuan Retur : ${ret.terms || 'Barang yang di kembalikan masih dalam keadaan baik dan segel utuh'}`,
    ),
    leftX,
    afterY,
    { maxWidth: 182 },
  )

  const sigY = Math.min(238, afterY + 22)
  const sigCols = [
    { label: 'Pengirim :', cx: 52 },
    { label: 'Penerima :', cx: 158 },
  ]
  for (const col of sigCols) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.8)
    doc.text(col.label, col.cx, sigY, { align: 'center' })
    doc.setDrawColor(0, 0, 0)
    doc.setLineWidth(0.3)
    doc.line(col.cx - 24, sigY + 18, col.cx + 24, sigY + 18)
  }

  drawCompanyContactFooterBW(doc, s)

  const safeNo = ret.return_number.replace(/[^a-zA-Z0-9._-]+/g, '-')
  doc.save(`Nota-Retur-${safeNo}.pdf`)
}

export function downloadDeliveryNoteReportPdf(
  records: DeliveryNoteRecord[],
  settings: AppSettings | null,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const todayLabel = formatDateID(new Date().toISOString().slice(0, 10))
  const active = records.filter((r) => r.status !== 'cancelled')
  const totalGrand = active.reduce((s, r) => s + r.grand_total, 0)
  const totalUnits = active.reduce((s, r) => s + r.items.reduce((a, b) => a + b.qty, 0), 0)

  drawHeader(doc, settings, 'LAPORAN SURAT JALAN (DELIVERY NOTE)', todayLabel, 'PENGIRIMAN BARANG')
  const y = drawReportMetaBanner(doc, todayLabel, `${records.length} dokumen surat jalan`, [
    { label: 'Total Surat Jalan', value: String(records.length), accent: BRAND_TABLE_HEAD },
    { label: 'Aktif / Terkirim', value: String(active.length), accent: BRAND_DEEP },
    { label: 'Total Unit Dikirim', value: `${totalUnits} unit`, accent: BRAND_DEEP },
    { label: 'Total Nilai Kirim', value: formatRupiah(totalGrand), accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
  ])

  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'DN no.', 'Tanggal', 'Sumber / PO', 'Pelanggan & Pasien', 'Rincian Barang', 'Total', 'Status']],
    body: records.map((r, i) => [
      String(i + 1),
      r.dn_number,
      formatDateID(r.po_date || r.delivery_date),
      r.source_type === 'po' ? r.po_number : 'Non-PO',
      `${r.customer_name}${r.patient_name ? `\nPasien: ${r.patient_name}` : ''}`,
      r.items.map((it) => `${it.nama_barang} (${it.qty} ${it.satuan})`).join(', '),
      formatRupiah(r.grand_total),
      r.status === 'cancelled' ? 'Dibatalkan' : r.status === 'delivered' ? 'Diterima' : 'Dikirim',
    ]),
    theme: 'grid',
    headStyles: { fontSize: 7.6 },
    bodyStyles: { fontSize: 7.4 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 21, halign: 'center' },
      3: { cellWidth: 19, halign: 'center' },
      4: { cellWidth: 32, halign: 'left' },
      5: { cellWidth: 36, halign: 'left' },
      6: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 16, halign: 'center' },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-surat-jalan-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadSalesInvoiceReportPdf(
  records: SalesInvoiceRecord[],
  settings: AppSettings | null,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const todayLabel = formatDateID(new Date().toISOString().slice(0, 10))
  const active = records.filter((r) => r.status !== 'cancelled')
  const totalBilled = active.reduce((s, r) => s + r.grand_total, 0)
  const totalPaid = active.reduce((s, r) => s + r.paid_amount, 0)
  const totalRem = active.reduce((s, r) => s + r.remaining_amount, 0)

  drawHeader(doc, settings, 'LAPORAN FAKTUR PENJUALAN', todayLabel, 'PENAGIHAN & PIUTANG')
  const y = drawReportMetaBanner(doc, todayLabel, `${records.length} faktur penjualan`, [
    { label: 'Total Faktur', value: String(records.length), accent: BRAND_TABLE_HEAD },
    { label: 'Total Tagihan', value: formatRupiah(totalBilled), accent: BRAND_DEEP },
    { label: 'Total Dibayar', value: formatRupiah(totalPaid), accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Sisa Piutang', value: formatRupiah(totalRem), accent: SEMANTIC_RED, valueColor: totalRem > 0 ? SEMANTIC_RED : SEMANTIC_GREEN },
  ])

  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'No. Faktur', 'Ref. DN', 'Tanggal', 'Pelanggan & Pasien', 'Tagihan', 'Dibayar', 'Sisa', 'Status']],
    body: records.map((r, i) => [
      String(i + 1),
      r.invoice_number,
      r.dn_number,
      formatDateID(r.invoice_date),
      `${r.customer_name}${r.patient_name ? `\nPasien: ${r.patient_name}` : ''}`,
      formatRupiah(r.grand_total),
      formatRupiah(r.paid_amount),
      formatRupiah(r.remaining_amount),
      r.status === 'paid' ? 'Lunas' : r.status === 'partial' ? 'Sebagian' : r.status === 'cancelled' ? 'Batal' : 'Belum Lunas',
    ]),
    theme: 'grid',
    headStyles: { fontSize: 7.4 },
    bodyStyles: { fontSize: 7.3 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 25, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 24, halign: 'center' },
      3: { cellWidth: 19, halign: 'center' },
      4: { cellWidth: 32, halign: 'left' },
      5: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 20, halign: 'right', textColor: SEMANTIC_GREEN },
      7: { cellWidth: 20, halign: 'right', textColor: SEMANTIC_RED, fontStyle: 'bold' },
      8: { cellWidth: 14, halign: 'center' },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-faktur-penjualan-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export function downloadGoodsReturnReportPdf(
  records: GoodsReturnRecord[],
  settings: AppSettings | null,
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable
  const storeName = settings?.store_name || 'Stokruang'
  const todayLabel = formatDateID(new Date().toISOString().slice(0, 10))
  const active = records.filter((r) => r.status !== 'cancelled')
  const totalQty = active.reduce((s, r) => s + r.total_qty, 0)

  drawHeader(doc, settings, 'LAPORAN RETUR BARANG (BALIKAN)', todayLabel, 'PENGEMBALIAN BARANG')
  const y = drawReportMetaBanner(doc, todayLabel, `${records.length} nota retur barang`, [
    { label: 'Total Nota Retur', value: String(records.length), accent: BRAND_TABLE_HEAD },
    { label: 'Retur Aktif', value: String(active.length), accent: BRAND_DEEP },
    { label: 'Total Unit Balikan', value: `+${totalQty} unit`, accent: SEMANTIC_GREEN, valueColor: SEMANTIC_GREEN },
    { label: 'Dibatalkan', value: String(records.length - active.length), accent: SEMANTIC_RED },
  ])

  const bodyRows: string[][] = []
  let rowNo = 1
  for (const r of records) {
    for (const it of r.items) {
      bodyRows.push([
        String(rowNo++),
        r.return_number,
        formatDateID(r.return_date),
        r.invoice_number || r.dn_number,
        `${r.customer_name}${r.patient_name ? `\nPasien: ${r.patient_name}` : ''}`,
        `${it.nama_barang}${it.ukuran ? ` (${it.ukuran})` : ''}${r.is_jr_care && it.code_jr_care ? ` [${it.code_jr_care}]` : ''}`,
        `+${it.qty} ${it.satuan}`,
        it.reason || '-',
        r.status === 'cancelled' ? 'Batal' : 'Masuk Stok',
      ])
    }
  }

  safeAutoTable(doc, {
    startY: y,
    head: [['No', 'No. Retur', 'Tanggal', 'Ref. Invoice/DN', 'Pengirim & Pasien', 'Barang', 'Qty', 'Alasan Retur', 'Status']],
    body: bodyRows,
    theme: 'grid',
    headStyles: { fontSize: 7.2 },
    bodyStyles: { fontSize: 7.2 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 23, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 23, halign: 'center' },
      4: { cellWidth: 28, halign: 'left' },
      5: { cellWidth: 30, halign: 'left' },
      6: { cellWidth: 15, halign: 'center', fontStyle: 'bold', textColor: SEMANTIC_GREEN },
      7: { cellWidth: 23, halign: 'left' },
      8: { cellWidth: 14, halign: 'center' },
    },
  })

  addPageFooters(doc, storeName)
  doc.save(`laporan-retur-barang-${new Date().toISOString().slice(0, 10)}.pdf`)
}

export async function downloadDeliveryNotePdf(
  dn: DeliveryNoteRecord,
  settings: AppSettings | null,
): Promise<void> {
  const safeNo = dn.dn_number.replace(/[^a-zA-Z0-9._-]+/g, '-')
  const orderDateText = formatDateID(dn.po_date || dn.delivery_date)
  await renderOfficialSalesDocumentPdf({
    title: 'DELIVERY NOTE',
    headerMode: 'company_text',
    rightMetaPairs: [
      { label: 'DN no.', value: dn.dn_number, bold: true },
      { label: 'Date', value: orderDateText, bold: false },
    ],
    customerName: dn.customer_name,
    customerAddress: dn.customer_address,
    patientName: dn.patient_name,
    showJrCare: Boolean(dn.is_jr_care),
    items: dn.items,
    subtotal: dn.subtotal,
    ppnPercent: dn.ppn_percent,
    ppnAmount: dn.ppn_amount,
    grandTotal: dn.grand_total,
    preparedBy: dn.prepared_by,
    approvedBy: dn.approved_by,
    receivedBy: dn.received_by,
    settings,
    filename: `Delivery-Note-${safeNo}.pdf`,
  })
}

export async function downloadSalesInvoicePdf(
  inv: SalesInvoiceRecord,
  settings: AppSettings | null,
): Promise<void> {
  const safeNo = inv.invoice_number.replace(/[^a-zA-Z0-9._-]+/g, '-')
  const p = getDict(getActiveLocale()).pdf
  await renderOfficialSalesDocumentPdf({
    title: p.invTitle,
    headerMode: 'stamp',
    rightMetaPairs: [
      { label: p.invNoLabel, value: inv.invoice_number, bold: true },
      { label: 'DN no.', value: inv.dn_number, bold: false },
      { label: 'Date', value: formatDateID(inv.invoice_date), bold: false },
    ],
    customerName: inv.customer_name,
    customerAddress: inv.customer_address,
    patientName: inv.patient_name,
    showJrCare: Boolean(inv.is_jr_care),
    items: inv.items,
    subtotal: inv.subtotal,
    ppnPercent: inv.ppn_percent,
    ppnAmount: inv.ppn_amount,
    pphPercent: inv.pph_percent,
    pphAmount: inv.pph_amount,
    grandTotal: inv.grand_total,
    preparedBy: inv.created_by_name,
    settings,
    filename: `${getActiveLocale() === 'en' ? 'Sales-Invoice' : 'Faktur-Penjualan'}-${safeNo}.pdf`,
  })
}
