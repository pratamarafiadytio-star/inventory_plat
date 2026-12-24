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

export async function downloadDeliveryNotePdf(
  dn: DeliveryNoteRecord,
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  return m.downloadDeliveryNotePdf(dn, settings)
}

export async function downloadSalesInvoicePdf(
  inv: SalesInvoiceRecord,
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  return m.downloadSalesInvoicePdf(inv, settings)
}

export async function downloadGoodsReturnPdf(
  ret: GoodsReturnRecord,
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  return m.downloadGoodsReturnPdf(ret, settings)
}

export async function downloadDeliveryNoteReportPdf(
  records: DeliveryNoteRecord[],
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadDeliveryNoteReportPdf(records, settings)
}

export async function downloadSalesInvoiceReportPdf(
  records: SalesInvoiceRecord[],
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadSalesInvoiceReportPdf(records, settings)
}

export async function downloadGoodsReturnReportPdf(
  records: GoodsReturnRecord[],
  settings: AppSettings | null,
): Promise<void> {
  const m = await import('./pdf-engine')
  m.downloadGoodsReturnReportPdf(records, settings)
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
