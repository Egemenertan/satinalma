import type { LinasoftMovement } from '@/lib/linasoft/client'

export type CurrencyTotal = {
  currency: string
  amount: number
}

/**
 * Hareket tipini 5 gruba ayırır:
 * - alisFatura: Alış Fatura, Alış İade Fatura (bizim sistemdeki malzeme alım faturasının karşılığı)
 * - alisOdeme: Alış Fatura Ödeme — gerçek nakit çıkışı
 * - digerFatura: Gider Faturası, Gider İade (malzeme alımı değil, sistemde tutulmuyor)
 * - digerOdeme: Gider Toplu Ödeme, Cari Tediye — gerçek nakit çıkışı
 * - digerDuzeltme: Cari Tahsilat, Cari Borç Alacak Fişi vb. — NAKİT HAREKETİ DEĞİL.
 *   Örn. "Cari Tahsilat" burada tahsilat/ödeme değil, barter anlaşması gereği fatura
 *   tutarının %10'unun ayrı bir para biriminde (GBP) borç/alacağa aktarılmasıdır.
 * "Devir" (yıl başı devreden bakiye, islemTurAdi boş) hiçbir gruba girmez; null döner.
 */
export type MovementKind = 'alisFatura' | 'alisOdeme' | 'digerFatura' | 'digerOdeme' | 'digerDuzeltme'

export function classifyMovement(movement: Pick<LinasoftMovement, 'islemTurAdi'>): MovementKind | null {
  const name = (movement.islemTurAdi || '').toLocaleLowerCase('tr-TR').trim()
  if (!name) return null
  const isAlis = name.includes('alış') || name.includes('alis')
  const isPayment = name.includes('ödeme') || name.includes('odeme') || name.includes('tediye')
  const isInvoiceLike = !isPayment && (name.includes('fatura') || name.includes('iade'))
  if (isInvoiceLike) return isAlis ? 'alisFatura' : 'digerFatura'
  if (isPayment) return isAlis ? 'alisOdeme' : 'digerOdeme'
  return 'digerDuzeltme'
}

/**
 * Fatura gruplarında net (alacak − borç), ödeme gruplarında nakit çıkışı (borç − alacak).
 * digerDuzeltme, fatura gibi alacak artışıyla borcu büyütür; aynı yönde (alacak − borç) hesaplanır.
 */
export function movementAmount(kind: MovementKind, movement: Pick<LinasoftMovement, 'borc' | 'alacak'>): number {
  const debit = Number(movement.borc) || 0
  const credit = Number(movement.alacak) || 0
  if (kind === 'alisFatura' || kind === 'digerFatura' || kind === 'digerDuzeltme') return credit - debit
  return debit - credit
}

export function linasoftCurrencyCode(paraCinsi: string | null | undefined): string {
  const value = (paraCinsi || '').trim().toLocaleUpperCase('tr-TR')
  if (value === 'TL' || value === 'TRY') return 'TRY'
  return value
}

/** AB alacak bakiyesi tedarikçiye borcumuzdur. BB borç bakiyesi eksi döner. */
export function debtAmount(balance: number, kind: string | null | undefined): number | null {
  const amount = Number(balance) || 0
  if (!amount) return null
  const normalized = (kind || '').trim().toLocaleUpperCase('tr-TR')
  if (normalized === 'AB') return amount
  if (normalized === 'BB') return -amount
  return null
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

export function addCurrency(totals: Map<string, number>, currency: string, amount: number) {
  if (!Number.isFinite(amount) || amount === 0) return
  totals.set(currency, (totals.get(currency) || 0) + amount)
}

export function currencyTotals(totals: Map<string, number>): CurrencyTotal[] {
  const order = ['TRY', 'USD', 'EUR', 'GBP']
  return [...totals.entries()]
    .map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }))
    .filter((row) => row.amount !== 0)
    .sort((a, b) => {
      const ai = order.indexOf(a.currency)
      const bi = order.indexOf(b.currency)
      if (ai === -1 && bi === -1) return a.currency.localeCompare(b.currency, 'tr')
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    })
}

export function istanbulDate(value: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value))
}
