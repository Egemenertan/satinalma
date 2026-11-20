/** Fatura tutar hesapları — hem OCR doğrulamasında hem gönderim öncesi sunucu tarafı yeniden hesaplamada kullanılır. */

export type PriceBasis = 'exclusive' | 'inclusive'

export const round2 = (value: number) => Math.round(value * 100) / 100

export function discountFactor(discounts: number[]): number {
  return discounts.reduce((factor, discount) => factor * (1 - discount / 100), 1)
}

export interface LineAmountInput {
  quantity: number
  unitPrice: number
  discounts: number[]
  vatRate: number
}

export interface LineAmountResult {
  /** İndirim sonrası, KDV hariç tutar. */
  net: number
  vat: number
  grand: number
  /** Bu satırın indirim tutarı (KDV hariç matrah üzerinden). */
  discountAmount: number
}

/**
 * İki basılı düzen:
 * - exclusive: birim fiyat KDV hariç. İndirim fiyata uygulanır, KDV indirim sonrası matraha eklenir.
 * - inclusive: miktar × birim fiyat = KDV dahil tutar. Bu tutar (1 + KDV) ile bölünüp KDV'siz
 *   matrah bulunur, satırın kendi indirimi düşülür, KDV yeniden hesaplanır.
 *   Genel toplam = indirim sonrası tutar + KDV.
 */
export function lineAmounts(input: LineAmountInput, basis: PriceBasis = 'exclusive'): LineAmountResult {
  const gross = input.quantity * input.unitPrice
  const factor = discountFactor(input.discounts)
  const vatRate = input.vatRate > 0 ? input.vatRate : 0

  if (basis === 'inclusive') {
    const exVat = vatRate > 0 ? gross / (1 + vatRate / 100) : gross
    const net = round2(exVat * factor)
    const discountAmount = round2(exVat - net)
    const vat = round2(net * (vatRate / 100))
    return { net, vat, grand: round2(net + vat), discountAmount }
  }

  const net = round2(gross * factor)
  const discountAmount = round2(gross - net)
  const vat = round2(net * (vatRate / 100))
  return { net, vat, grand: round2(net + vat), discountAmount }
}

/** Basılı satır tutarı, indirimden önceki KDV'siz matrah da olabilir. */
export function printedLineAmountOk(line: LineAmountInput & { lineTotal: number }): boolean {
  const gross = line.quantity * line.unitPrice
  const rate = line.vatRate > 0 ? line.vatRate : 0
  const exclusive = lineAmounts(line, 'exclusive')
  const inclusive = lineAmounts(line, 'inclusive')
  const beforeDiscount = rate > 0 ? gross / (1 + rate / 100) : gross
  const inclusiveBeforeDiscount = rate > 0 ? gross * (1 + rate / 100) : gross
  const candidates = [gross, beforeDiscount, inclusiveBeforeDiscount, exclusive.net, exclusive.grand, inclusive.net, inclusive.grand]
  return candidates.some((amount) => Math.abs(amount - line.lineTotal) <= 0.05)
}

export function invoiceGrandTotal(lines: LineAmountInput[], basis: PriceBasis = 'exclusive'): number {
  return round2(lines.reduce((sum, line) => sum + lineAmounts(line, basis).grand, 0))
}

export function invoiceDiscountTotal(lines: LineAmountInput[], basis: PriceBasis = 'exclusive'): number {
  return round2(lines.reduce((sum, line) => sum + lineAmounts(line, basis).discountAmount, 0))
}

export function invoiceVatTotal(lines: LineAmountInput[], basis: PriceBasis = 'exclusive'): number {
  return round2(lines.reduce((sum, line) => sum + lineAmounts(line, basis).vat, 0))
}

export interface PrintedInvoiceTotals {
  gross?: number
  discount?: number
  vat?: number
  grand?: number
}

export interface InvoiceStatement {
  /** Ara toplam: indirimden önceki KDV hariç tutar. */
  subtotal: number
  /** İndirim tutarı. */
  discount: number
  /** KDV tutarı. */
  vat: number
  /** Ara toplam − indirim tutarı + KDV tutarı. */
  grand: number
}

/**
 * Fatura altı: ara toplamdan indirim düşülür, KDV eklenir, genel toplama ulaşılır.
 * Basılı genel toplam bu özdeşliği satır indiriminden farklı kapatıyorsa indirim
 * tutarı faturanın altından alınır (ara toplam + KDV − genel toplam).
 */
export function invoiceStatement(
  lines: LineAmountInput[],
  basis: PriceBasis = 'exclusive',
  printed?: PrintedInvoiceTotals
): InvoiceStatement {
  let subtotal = 0
  for (const line of lines) {
    const gross = line.quantity * line.unitPrice
    const exVat = basis === 'inclusive' && line.vatRate > 0 ? gross / (1 + line.vatRate / 100) : gross
    subtotal += exVat
  }
  subtotal = printed?.gross && printed.gross > 0 ? round2(printed.gross) : round2(subtotal)

  const vat = printed?.vat && printed.vat > 0 ? round2(printed.vat) : invoiceVatTotal(lines, basis)
  let discount = printed?.discount && printed.discount > 0 ? round2(printed.discount) : invoiceDiscountTotal(lines, basis)

  if (printed?.grand && printed.grand > 0) {
    const impliedDiscount = round2(subtotal + vat - printed.grand)
    const closed = round2(subtotal - discount + vat)
    if (Math.abs(closed - printed.grand) > 0.05 && impliedDiscount >= -0.02) {
      discount = round2(Math.max(0, impliedDiscount))
    }
  }

  return { subtotal, discount, vat, grand: round2(subtotal - discount + vat) }
}

export interface AllocatedLineStatement {
  subtotal: number
  discount: number
  vat: number
  grand: number
}

/**
 * Satırın kendi ara tutarı, kendi iskonto oranı ve kendi KDV'si.
 * Fatura altındaki genel indirim bu satırın birim fiyatına yazılmaz.
 */
export function lineOwnStatement(input: LineAmountInput, basis: PriceBasis = 'exclusive'): AllocatedLineStatement {
  const gross = input.quantity * input.unitPrice
  const rate = input.vatRate > 0 ? input.vatRate : 0
  const subtotal = round2(basis === 'inclusive' && rate > 0 ? gross / (1 + rate / 100) : gross)
  const discount = round2(subtotal * (1 - discountFactor(input.discounts)))
  const vat = round2((subtotal - discount) * (rate / 100))
  return { subtotal, discount, vat, grand: round2(subtotal - discount + vat) }
}

/**
 * Fatura altındaki ara toplam − indirim + KDV formülünü her satıra yayar.
 * Satır tutarlarının toplamı, fatura genel toplamına eşit kalır.
 */
export function allocateLineStatements(
  lines: LineAmountInput[],
  basis: PriceBasis = 'exclusive',
  printed?: PrintedInvoiceTotals
): AllocatedLineStatement[] {
  if (lines.length === 0) return []
  const statement = invoiceStatement(lines, basis, printed)
  const parts = lines.map((line) => {
    const gross = line.quantity * line.unitPrice
    const rate = line.vatRate > 0 ? line.vatRate : 0
    const subtotal = basis === 'inclusive' && rate > 0 ? gross / (1 + rate / 100) : gross
    const discount = subtotal * (1 - discountFactor(line.discounts))
    const vat = (subtotal - discount) * (rate / 100)
    return { subtotal, discount, vat }
  })

  const sum = (key: 'subtotal' | 'discount' | 'vat') => parts.reduce((total, part) => total + part[key], 0)
  const subSum = sum('subtotal')
  const discSum = sum('discount')
  const vatSum = sum('vat')

  const rows = parts.map((part) => {
    const subtotal = subSum > 0 ? part.subtotal * (statement.subtotal / subSum) : 0
    const discount = discSum > 0 ? part.discount * (statement.discount / discSum) : subSum > 0 ? statement.discount * (part.subtotal / subSum) : 0
    const vat = vatSum > 0 ? part.vat * (statement.vat / vatSum) : 0
    return { subtotal, discount, vat }
  })

  const rounded = rows.map((row) => ({
    subtotal: round2(row.subtotal),
    discount: round2(row.discount),
    vat: round2(row.vat),
    grand: 0,
  }))
  const last = rounded.length - 1
  const drift = (key: 'subtotal' | 'discount' | 'vat', target: number) =>
    round2(target - rounded.reduce((total, row) => total + row[key], 0))
  rounded[last].subtotal = round2(rounded[last].subtotal + drift('subtotal', statement.subtotal))
  rounded[last].discount = round2(rounded[last].discount + drift('discount', statement.discount))
  rounded[last].vat = round2(rounded[last].vat + drift('vat', statement.vat))
  for (const row of rounded) {
    row.grand = round2(row.subtotal - row.discount + row.vat)
  }
  const grandDrift = round2(statement.grand - rounded.reduce((total, row) => total + row.grand, 0))
  rounded[last].grand = round2(rounded[last].grand + grandDrift)
  return rounded
}

/** Basılı genel toplama hangisi daha yakınsa onu seç. Exclusive tutuyorsa onu koru. */
export function choosePriceBasis(lines: LineAmountInput[], printedGrand: number): PriceBasis {
  if (!(printedGrand > 0) || lines.length === 0) return 'exclusive'
  const exclusiveTotal = invoiceGrandTotal(lines, 'exclusive')
  const inclusiveTotal = invoiceGrandTotal(lines, 'inclusive')
  const exclusiveGap = Math.abs(exclusiveTotal - printedGrand)
  const inclusiveGap = Math.abs(inclusiveTotal - printedGrand)
  const tolerance = Math.max(0.5, printedGrand * 0.005)
  if (exclusiveGap <= tolerance && exclusiveGap <= inclusiveGap + 0.02) return 'exclusive'
  if (inclusiveGap < exclusiveGap) return 'inclusive'
  return 'exclusive'
}

/** Linasoft `fiyat` alanı KDV hariç birim fiyattır. KDV dahil okunduysa çevir. */
export function unitPriceForLinasoft(unitPrice: number, vatRate: number, basis: PriceBasis): number {
  if (basis !== 'inclusive' || !(vatRate > 0)) return round2(unitPrice)
  return round2(unitPrice / (1 + vatRate / 100))
}
