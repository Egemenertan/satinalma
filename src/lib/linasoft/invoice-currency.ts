export const INVOICE_CURRENCY_CODES = ['TRY', 'USD', 'EUR', 'GBP'] as const
export type InvoiceCurrencyCode = (typeof INVOICE_CURRENCY_CODES)[number]

const CURRENCY_HINTS: { code: InvoiceCurrencyCode; pattern: RegExp }[] = [
  { code: 'EUR', pattern: /€|\bEUR\b|\bEURO\b/i },
  { code: 'USD', pattern: /\$|\bUSD\b|\bDOLAR\b/i },
  { code: 'GBP', pattern: /£|\bGBP\b|\bSTG\b|STERL[İI]N/i },
  { code: 'TRY', pattern: /₺|\bTL\b|\bTRY\b/i },
]

/**
 * Faturadaki simge, modelin yazdığı koddan önce gelir.
 * € uyarıda durup alan boş veya TRY kaldıysa sonuç EUR olur.
 */
export function resolveInvoiceCurrency(invoice: { currency?: string | null; warnings?: string[] | null }): InvoiceCurrencyCode {
  const written = String(invoice.currency || '').trim().toUpperCase()
  const fromField = INVOICE_CURRENCY_CODES.find((code) => code === written)
  const hinted = CURRENCY_HINTS.find((hint) => hint.pattern.test((invoice.warnings || []).join(' ')))
  if (hinted && hinted.code !== 'TRY') return hinted.code
  if (fromField) return fromField
  return hinted?.code ?? 'TRY'
}
