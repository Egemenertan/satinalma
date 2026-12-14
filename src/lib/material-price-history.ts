import { normalizeMaterialName } from '@/lib/contracts'

export type PriceAmountSource = 'invoice' | 'invoice_group' | 'order' | 'none'

export type MaterialPriceHistoryPoint = {
  orderId: string
  date: string
  unitPrice: number | null
  quantity: number
  unit: string
  totalAmount: number | null
  currency: string
  supplierName: string | null
  orderNumber: string | null
  requestNumber: string | null
  amountSource: PriceAmountSource
  unavailableReason: string | null
  changeDirection: 'up' | 'down' | 'same' | null
  changePercent: number | null
}

/** Aynı birim + para birimine sahip noktaların oluşturduğu karşılaştırılabilir seri. */
export type MaterialPriceSeries = {
  key: string
  unit: string
  currency: string
  points: MaterialPriceHistoryPoint[]
  firstUnitPrice: number
  latestUnitPrice: number
  changePercent: number | null
  lastDate: string
}

export type MaterialPriceHistory = {
  materialName: string
  unit: string | null
  points: MaterialPriceHistoryPoint[]
  /** series[0] en güncel (farklı birim/para birimleri asla birbiriyle karıştırılmaz). */
  series: MaterialPriceSeries[]
  hasMixedUnits: boolean
  firstUnitPrice: number | null
  latestUnitPrice: number | null
  currency: string
  unresolvedCount: number
}

export type RawPriceHistoryOrder = {
  id: string
  order_number: string | null
  quantity: number | null
  currency: string | null
  date: string | null
  unit: string | null
  supplierName: string | null
  requestNumber: string | null
  amount: number | null
  amountSource: PriceAmountSource
  unavailableReason: string | null
}

function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

function seriesKey(unit: string, currency: string): string {
  return `${normalizeMaterialName(unit)}::${currency.toUpperCase()}`
}

export { normalizeMaterialName }

export function buildMaterialPriceHistory(
  materialName: string,
  fallbackUnit: string | null | undefined,
  orders: RawPriceHistoryOrder[]
): MaterialPriceHistory {
  const points: MaterialPriceHistoryPoint[] = orders
    .map((order) => {
      const quantity = toNumber(order.quantity)
      const unitPrice = order.amount != null && quantity > 0 ? order.amount / quantity : null

      return {
        orderId: order.id,
        date: order.date || '',
        unitPrice,
        quantity,
        unit: order.unit || fallbackUnit || '',
        totalAmount: order.amount,
        currency: order.currency || 'TRY',
        supplierName: order.supplierName,
        orderNumber: order.order_number,
        requestNumber: order.requestNumber,
        amountSource: order.amountSource,
        unavailableReason: order.unavailableReason,
        changeDirection: null,
        changePercent: null,
      }
    })
    .filter((point) => point.date)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  // ÖNEMLİ: "1 ton = 50 TL" ile "1 bağ = 56 TL" birbiriyle karşılaştırılamaz.
  // Değişim yüzdesi SADECE aynı birim + aynı para birimine sahip ardışık
  // noktalar arasında hesaplanır; birim/para birimi değiştiğinde zincir sıfırlanır.
  const lastPriceByKey = new Map<string, number>()
  for (const point of points) {
    if (point.unitPrice == null) continue
    const key = seriesKey(point.unit, point.currency)
    const prevPrice = lastPriceByKey.get(key)
    if (prevPrice != null && prevPrice !== 0) {
      const diff = point.unitPrice - prevPrice
      point.changePercent = (diff / prevPrice) * 100
      point.changeDirection = diff > 0.005 ? 'up' : diff < -0.005 ? 'down' : 'same'
    }
    lastPriceByKey.set(key, point.unitPrice)
  }

  const validPrices = points.filter((p) => p.unitPrice != null)

  // Her birim/para birimi kombinasyonu için ayrı, kendi içinde tutarlı bir seri oluştur.
  const seriesByKey = new Map<string, MaterialPriceSeries>()
  for (const point of validPrices) {
    const key = seriesKey(point.unit, point.currency)
    const existing = seriesByKey.get(key)
    if (existing) {
      existing.points.push(point)
      existing.latestUnitPrice = point.unitPrice as number
      existing.lastDate = point.date
    } else {
      seriesByKey.set(key, {
        key,
        unit: point.unit,
        currency: point.currency,
        points: [point],
        firstUnitPrice: point.unitPrice as number,
        latestUnitPrice: point.unitPrice as number,
        changePercent: null,
        lastDate: point.date,
      })
    }
  }

  const series = [...seriesByKey.values()]
    .map((s) => ({
      ...s,
      changePercent:
        s.firstUnitPrice !== 0 && s.points.length > 1
          ? ((s.latestUnitPrice - s.firstUnitPrice) / s.firstUnitPrice) * 100
          : null,
    }))
    .sort((a, b) => new Date(b.lastDate).getTime() - new Date(a.lastDate).getTime())

  const dominantSeries = series[0] || null

  return {
    materialName,
    unit: dominantSeries?.unit || fallbackUnit || points[0]?.unit || null,
    points,
    series,
    hasMixedUnits: series.length > 1,
    firstUnitPrice: dominantSeries?.firstUnitPrice ?? null,
    latestUnitPrice: dominantSeries?.latestUnitPrice ?? null,
    currency: dominantSeries?.currency || 'TRY',
    unresolvedCount: points.length - validPrices.length,
  }
}

export function materialNameMatches(
  candidateItemName: string | null | undefined,
  candidateMaterialItemName: string | null | undefined,
  target: string
): boolean {
  const normalizedTarget = normalizeMaterialName(target)
  if (!normalizedTarget) return false
  return (
    normalizeMaterialName(candidateItemName) === normalizedTarget ||
    normalizeMaterialName(candidateMaterialItemName) === normalizedTarget
  )
}
