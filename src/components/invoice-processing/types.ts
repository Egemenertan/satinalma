import type { PriceBasis } from '@/lib/linasoft/invoice-math'
import type { ScannedInvoice, ScannedInvoiceLine } from '@/lib/linasoft/invoice-ocr'
import type { LineMatch, MatchedInvoice, MatchedSupplier } from '@/lib/linasoft/invoice-match'
import type { LinasoftCariListItem, LinasoftKdvRate, LinasoftStokItem } from '@/lib/linasoft/client'

export type { ScannedInvoice, ScannedInvoiceLine, LineMatch, MatchedInvoice, MatchedSupplier }
export type { LinasoftCariListItem, LinasoftKdvRate, LinasoftStokItem }

export type ScanApiResponse = {
  matched: MatchedInvoice
  priceBasis: PriceBasis
  scanId: string | null
  models: string[]
  corrected: number
  unresolved: number
  seconds: number
}

export interface InvoiceScanListItem {
  id: string
  created_at: string
  supplier_name: string
  invoice_no: string
  invoice_date: string | null
  grand_total: number | null
  price_basis: PriceBasis
  status: 'reading' | 'scanned' | 'sent' | 'failed'
  linasoft_fis_no: number | null
}

export type InvoiceMetaResponse = {
  kdvListesi: LinasoftKdvRate[]
  stokBirimListesi: { birimId: number; adi: string }[]
  projeListesi: { id: number; adi: string }[]
  faturaSubeListesi: { faturaSubeId: number; adi: string }[]
  faturaSubeAvailable: boolean
  depoListesi: { depoId: number; adi: string }[]
  depoAvailable: boolean
}

/** Formda düzenlenebilen tek fatura satırı; AI eşleşmesinden başlar, kullanıcı değiştirebilir. */
export interface DraftLine {
  key: string
  scanned: ScannedInvoiceLine
  matchStatus: 'remembered' | 'code' | 'suggested' | 'missing' | 'manual'
  codeWarning: string | null
  candidates: LinasoftStokItem[]
  /** Faturada yazan ürün adı. Linasoft kartı olsa da bu ad ekranda kalır. */
  productName: string
  stokId: number | null
  stokAdi: string
  stokBirimId: number | null
  birimAdi: string
  quantity: number
  unitPrice: number
  discount: number
  vatRate: number
}

export const CURRENCY_OPTIONS = [
  { id: 1, code: 'TRY' as const },
  { id: 2, code: 'USD' as const },
  { id: 3, code: 'EUR' as const },
  { id: 4, code: 'GBP' as const },
]
