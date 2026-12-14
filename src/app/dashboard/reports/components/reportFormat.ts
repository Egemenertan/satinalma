import { titleCaseTr } from '@/lib/reports/titleCase'

export function currentMonthValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function formatMoney(amount: number, currency: string) {
  return `${amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`
}

export function formatTotals(rows: { currency: string; amount: number }[] | undefined) {
  if (!rows || rows.length === 0) return '—'
  return rows.map((r) => formatMoney(r.amount, r.currency)).join(' · ')
}

export function formatDateRangeLabel(fromIso: string, toIso: string) {
  const from = new Date(fromIso).toLocaleDateString('tr-TR')
  const to = new Date(toIso).toLocaleDateString('tr-TR')
  return `${from} — ${to}`
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('tr-TR')
}

export function tc(value: string | null | undefined) {
  return titleCaseTr(value)
}

export type TrendDirection = 'up' | 'down' | 'flat'

export type Trend = {
  direction: TrendDirection
  /** Yüzde değişim; önceki dönem 0 ise null */
  pct: number | null
}

/** Mevcut değeri önceki dönemle kıyaslayan basit trend hesabı */
export function computeTrend(
  current: number | null | undefined,
  previous: number | null | undefined
): Trend | null {
  if (current == null || previous == null) return null
  if (previous === 0) {
    if (current === 0) return { direction: 'flat', pct: 0 }
    return { direction: 'up', pct: null }
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100
  if (Math.abs(pct) < 0.5) return { direction: 'flat', pct: 0 }
  return { direction: pct > 0 ? 'up' : 'down', pct }
}

/** "YYYY-MM" için bir önceki ay */
export function previousMonthValue(month: string) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, (m || 1) - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Aynı uzunlukta, hemen önceki tarih aralığı ("YYYY-MM-DD") */
export function previousDateRange(dateFrom: string, dateTo: string) {
  const from = new Date(`${dateFrom}T00:00:00`)
  const to = new Date(`${dateTo}T00:00:00`)
  const spanMs = Math.max(0, to.getTime() - from.getTime())
  const prevTo = new Date(from.getTime() - 24 * 60 * 60 * 1000)
  const prevFrom = new Date(prevTo.getTime() - spanMs)
  const fmt = (d: Date) => d.toISOString().slice(0, 10)
  return { dateFrom: fmt(prevFrom), dateTo: fmt(prevTo) }
}
