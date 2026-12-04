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
import type { ReportSectionKey, StockMovementPdfOptions } from './pdf-engine'

export type { ReportSectionKey, StockMovementPdfOptions }

export async function downloadInvoicePdf(
  po: PurchaseOrderDetail,
  invoice: POInvoiceSummary,
  settings: AppSettings | null,
  itemsList?: Item[],
): Promise<void> {
  const m = await import('./pdf-engine')
  return m.downloadInvoicePdf(po, invoice, settings, itemsList)
}

export async function downloadReceiptPdf(
  po: PurchaseOrderDetail,
  payment: POPaymentRecord,
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  return m.downloadReceiptPdf(po, payment, settings)
}

export async function downloadStockReportPdf(items: Item[], settings: AppSettings | null): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadStockReportPdf(items, settings)
}

export async function downloadStockInReportPdf(
  records: StockInRecord[],
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadStockInReportPdf(records, settings)
}

export async function downloadStockOutReportPdf(
  records: StockOutRecord[],
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadStockOutReportPdf(records, settings)
}

export async function downloadStockOpnameReportPdf(
  records: StockOpnameRecord[],
  settings: AppSettings | null,
  periodText?: string,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadStockOpnameReportPdf(records, settings, periodText)
}

export async function downloadStockMovementReportPdf(opts: StockMovementPdfOptions): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadStockMovementReportPdf(opts)
}

export async function downloadPOReportPdf(
  pos: PurchaseOrderSummary[],
  settings: AppSettings | null,
  periodText?: string,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadPOReportPdf(pos, settings, periodText)
}

export async function downloadRecipesReportPdf(
  recipes: RecipeRecord[],
  settings: AppSettings | null,
  periodText?: string,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadRecipesReportPdf(recipes, settings, periodText)
}

export async function downloadActivityLogReportPdf(
  logs: ActivityLogRecord[],
  settings: AppSettings | null,
  periodText?: string,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadActivityLogReportPdf(logs, settings, periodText)
}

export async function downloadAllDataReportPdf(bundle: {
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
}): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadAllDataReportPdf(bundle)
}
