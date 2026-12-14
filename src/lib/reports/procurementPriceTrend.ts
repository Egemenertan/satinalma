/**
 * Satın alma ekibinin fiyat performansı raporu: malzemelerin (USD/EUR/GBP/TRY)
 * ilk sipariş fiyatına göre son 1 yılda daha pahalıya mı yoksa daha uygun
 * fiyata mı alınmaya başlandığını ölçer.
 *
 * Birim fiyatı hesaplanan tüm sipariş noktaları `normalizeMaterialName(materialName) +
 * unit + currency` anahtarıyla seriye ayrılır — "/ton" fiyatı asla "/bağ" fiyatıyla,
 * USD asla TRY ile karşılaştırılmaz (bkz. src/lib/material-price-history.ts).
 */

import { normalizeMaterialName } from '@/lib/contracts'
import { titleCaseTr } from '@/lib/reports/titleCase'

export { titleCaseTr }

export type PriceTrendFilters = {
  month?: string | null
  dateFrom?: string | null
  dateTo?: string | null
}

export type PriceDirection = 'up' | 'down' | 'same'

/** Serideki tek bir fiyat noktası ve bir önceki noktaya göre adımı. */
export type PriceSeriesStep = {
  date: string
  unitPrice: number
  supplierName: string | null
  requestId: string | null
  /** Bir önceki noktaya göre değişim. Serinin ilk noktasında null. */
  changePercent: number | null
  direction: PriceDirection | null
}

/** Bir siparişin, nihai (para birimi/toplu fatura güvenli) birim fiyatı çözülmüş hali. */
export type ResolvedPricePoint = {
  materialName: string
  unit: string
  currency: string
  date: string
  unitPrice: number
  supplierName: string | null
  requestId: string | null
}

export type PriceTrendMaterialRow = {
  materialName: string
  unit: string
  currency: string
  firstUnitPrice: number
  latestUnitPrice: number
  changePercent: number
  direction: PriceDirection
  firstDate: string
  latestDate: string
  pointCount: number
  /** Bir önceki fiyat noktasına göre artan adım sayısı (ilk/son net değişimden bağımsız). */
  upStepCount: number
  /** Bir önceki fiyat noktasına göre azalan adım sayısı. */
  downStepCount: number
  /** Kronolojik tüm fiyat noktaları — aradaki yüksek/düşük girişler burada durur. */
  steps: PriceSeriesStep[]
  supplierNames: string[]
  /** En güncel fiyat noktasının bağlı olduğu talep — "Talebi Gör" butonu için. */
  latestRequestId: string | null
  /** Dönem içindeki EN DÜŞÜK ve EN YÜKSEK fiyat — ilk/son sadece uç noktalardır,
   *  arada çok daha yüksek/düşük bir fiyat girilmiş olabilir; bunlar onu yakalar. */
  minUnitPrice: number
  minDate: string
  maxUnitPrice: number
  maxDate: string
  /** (en yüksek - en düşük) / en düşük * 100 — dönem içindeki en geniş dalgalanma */
  volatilityPct: number
}

export type PriceTrendCurrencyStat = {
  currency: string
  seriesCount: number
  upCount: number
  downCount: number
  sameCount: number
  upPct: number
  downPct: number
  samePct: number
  avgChangePct: number | null
}

export type PriceTrendReport = {
  filters: { dateFrom: string; dateTo: string }
  totalSeriesCount: number
  overall: {
    upPct: number
    downPct: number
    samePct: number
    /** Satın alma ekibi lehine olan pay: fiyat düştü + fiyat aynı kaldı */
    favorablePct: number
  }
  currencyStats: PriceTrendCurrencyStat[]
  topIncreases: PriceTrendMaterialRow[]
  topDecreases: PriceTrendMaterialRow[]
  /** İlk/son fiyat farkı küçük görünse de dönem içinde en/çok iniş-çıkış yaşayan ürünler. */
  topVolatility: PriceTrendMaterialRow[]
  materials: PriceTrendMaterialRow[]
  insights: string[]
}

/** Yüzde bazında "değişmedi" sayılacak eşik — ölçüm/yuvarlama gürültüsünü eler. */
const SAME_THRESHOLD_PCT = 0.5

/** Rapor tablolarında öncelik sırası. */
const PRIORITY_CURRENCIES = ['USD', 'EUR', 'GBP']

/**
 * Bu rapor SADECE döviz (USD/EUR/GBP) bazlı faturalanan malzemeleri değerlendirir.
 * TRY bazlı malzemeler yerel enflasyondan etkilendiği için satın alma ekibinin
 * tedarikçi fiyat performansını yansıtmaz — rapora hiç dahil edilmez.
 */
const ALLOWED_CURRENCIES = new Set(PRIORITY_CURRENCIES)

const TOP_LIST_SIZE = 10

export function resolveReportDateRange(filters: PriceTrendFilters): {
  dateFrom: string
  dateTo: string
} {
  if (filters.month && /^\d{4}-\d{2}$/.test(filters.month)) {
    const [y, m] = filters.month.split('-').map(Number)
    const from = new Date(y, m - 1, 1, 0, 0, 0, 0)
    const to = new Date(y, m, 0, 23, 59, 59, 999)
    return { dateFrom: from.toISOString(), dateTo: to.toISOString() }
  }

  const fromRaw = filters.dateFrom?.trim()
  const toRaw = filters.dateTo?.trim()
  if (fromRaw && toRaw) {
    const from = new Date(fromRaw)
    from.setHours(0, 0, 0, 0)
    const to = new Date(toRaw)
    to.setHours(23, 59, 59, 999)
    return { dateFrom: from.toISOString(), dateTo: to.toISOString() }
  }

  // Varsayılan: son 1 yıl
  const now = new Date()
  const to = new Date(now)
  to.setHours(23, 59, 59, 999)
  const from = new Date(now)
  from.setFullYear(from.getFullYear() - 1)
  from.setHours(0, 0, 0, 0)
  return { dateFrom: from.toISOString(), dateTo: to.toISOString() }
}

function seriesKey(materialName: string, unit: string, currency: string): string {
  return `${normalizeMaterialName(materialName)}::${normalizeMaterialName(unit)}::${currency.toUpperCase()}`
}

function classifyDirection(changePercent: number): PriceDirection {
  if (changePercent > SAME_THRESHOLD_PCT) return 'up'
  if (changePercent < -SAME_THRESHOLD_PCT) return 'down'
  return 'same'
}

/**
 * Çözülmüş sipariş fiyat noktalarını malzeme+birim+para birimi serilerine ayırır.
 * Yalnızca en az 2 noktası olan (ilk vs güncel kıyaslanabilir) seriler rapora girer.
 */
export function buildMaterialRows(points: ResolvedPricePoint[]): PriceTrendMaterialRow[] {
  const byKey = new Map<
    string,
    {
      materialName: string
      unit: string
      currency: string
      points: ResolvedPricePoint[]
    }
  >()

  for (const point of points) {
    const key = seriesKey(point.materialName, point.unit, point.currency)
    const bucket = byKey.get(key)
    if (bucket) {
      bucket.points.push(point)
    } else {
      byKey.set(key, {
        materialName: point.materialName,
        unit: point.unit,
        currency: point.currency.toUpperCase(),
        points: [point],
      })
    }
  }

  const rows: PriceTrendMaterialRow[] = []
  for (const bucket of byKey.values()) {
    if (bucket.points.length < 2) continue
    const sorted = [...bucket.points].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    const first = sorted[0]
    const latest = sorted[sorted.length - 1]
    if (first.unitPrice === 0) continue
    const changePercent = ((latest.unitPrice - first.unitPrice) / first.unitPrice) * 100
    const supplierNames = [...new Set(sorted.map((p) => p.supplierName).filter((v): v is string => !!v))]

    let minPoint = sorted[0]
    let maxPoint = sorted[0]
    for (const p of sorted) {
      if (p.unitPrice < minPoint.unitPrice || (p.unitPrice === minPoint.unitPrice && p === latest)) {
        minPoint = p
      }
      if (p.unitPrice > maxPoint.unitPrice || (p.unitPrice === maxPoint.unitPrice && p === latest)) {
        maxPoint = p
      }
    }
    const volatilityPct =
      minPoint.unitPrice > 0 ? ((maxPoint.unitPrice - minPoint.unitPrice) / minPoint.unitPrice) * 100 : 0

    let upStepCount = 0
    let downStepCount = 0
    const steps: PriceSeriesStep[] = sorted.map((point, index) => {
      if (index === 0) {
        return {
          date: point.date,
          unitPrice: point.unitPrice,
          supplierName: point.supplierName,
          requestId: point.requestId,
          changePercent: null,
          direction: null,
        }
      }
      const prev = sorted[index - 1]
      const stepPct = prev.unitPrice === 0 ? 0 : ((point.unitPrice - prev.unitPrice) / prev.unitPrice) * 100
      const direction = classifyDirection(stepPct)
      if (direction === 'up') upStepCount += 1
      if (direction === 'down') downStepCount += 1
      return {
        date: point.date,
        unitPrice: point.unitPrice,
        supplierName: point.supplierName,
        requestId: point.requestId,
        changePercent: Math.round(stepPct * 10) / 10,
        direction,
      }
    })

    rows.push({
      materialName: bucket.materialName,
      unit: bucket.unit,
      currency: bucket.currency,
      firstUnitPrice: first.unitPrice,
      latestUnitPrice: latest.unitPrice,
      changePercent: Math.round(changePercent * 10) / 10,
      direction: classifyDirection(changePercent),
      minUnitPrice: minPoint.unitPrice,
      minDate: minPoint.date,
      maxUnitPrice: maxPoint.unitPrice,
      maxDate: maxPoint.date,
      volatilityPct: Math.round(volatilityPct * 10) / 10,
      firstDate: first.date,
      latestDate: latest.date,
      pointCount: sorted.length,
      upStepCount,
      downStepCount,
      steps,
      supplierNames: supplierNames.slice(0, 3),
      latestRequestId: latest.requestId,
    })
  }

  return rows
}

/**
 * En düşük veya en yüksek fiyat ilk ya da son sipariş değilse, dönem içinde
 * uçlarda görünmeyen daha yüksek veya daha düşük bir fiyat girilmiştir.
 */
export function hasIntermediateExtreme(row: PriceTrendMaterialRow): boolean {
  const minAtEdge = row.minDate === row.firstDate || row.minDate === row.latestDate
  const maxAtEdge = row.maxDate === row.firstDate || row.maxDate === row.latestDate
  return (!minAtEdge || !maxAtEdge) && row.volatilityPct > SAME_THRESHOLD_PCT
}

function sortCurrencyStats(stats: PriceTrendCurrencyStat[]): PriceTrendCurrencyStat[] {
  return [...stats].sort((a, b) => {
    const ai = PRIORITY_CURRENCIES.indexOf(a.currency)
    const bi = PRIORITY_CURRENCIES.indexOf(b.currency)
    const an = ai === -1 ? PRIORITY_CURRENCIES.length : ai
    const bn = bi === -1 ? PRIORITY_CURRENCIES.length : bi
    if (an !== bn) return an - bn
    return b.seriesCount - a.seriesCount
  })
}

export function buildCurrencyStats(rows: PriceTrendMaterialRow[]): PriceTrendCurrencyStat[] {
  const byCurrency = new Map<string, PriceTrendMaterialRow[]>()
  for (const row of rows) {
    const list = byCurrency.get(row.currency) || []
    list.push(row)
    byCurrency.set(row.currency, list)
  }

  const stats: PriceTrendCurrencyStat[] = []
  for (const [currency, list] of byCurrency) {
    const total = list.length
    const upCount = list.filter((r) => r.direction === 'up').length
    const downCount = list.filter((r) => r.direction === 'down').length
    const sameCount = total - upCount - downCount
    const avgChangePct = total > 0 ? list.reduce((sum, r) => sum + r.changePercent, 0) / total : null

    stats.push({
      currency,
      seriesCount: total,
      upCount,
      downCount,
      sameCount,
      upPct: total > 0 ? Math.round((upCount / total) * 1000) / 10 : 0,
      downPct: total > 0 ? Math.round((downCount / total) * 1000) / 10 : 0,
      samePct: total > 0 ? Math.round((sameCount / total) * 1000) / 10 : 0,
      avgChangePct: avgChangePct != null ? Math.round(avgChangePct * 10) / 10 : null,
    })
  }

  return sortCurrencyStats(stats)
}

function buildInsights(
  currencyStats: PriceTrendCurrencyStat[],
  topIncreases: PriceTrendMaterialRow[],
  topDecreases: PriceTrendMaterialRow[],
  topVolatility: PriceTrendMaterialRow[]
): string[] {
  const notes: string[] = []
  const withSeries = currencyStats.filter((c) => c.seriesCount > 0)

  for (const c of withSeries) {
    notes.push(
      `${c.currency} bazlı alınan ${c.seriesCount} üründen %${c.upPct.toLocaleString('tr-TR')}'i ilk fiyatından daha pahalıya, %${c.downPct.toLocaleString('tr-TR')}'i ise daha uygun fiyata alınmaya başlandı (%${c.samePct.toLocaleString('tr-TR')} değişmedi).`
    )
  }

  if (withSeries.length === 0) {
    notes.push('Seçilen dönemde USD/EUR/GBP bazlı, karşılaştırılabilir fiyat geçmişine sahip ürün bulunamadı.')
  }

  if (topIncreases.length > 0) {
    const top = topIncreases[0]
    notes.push(
      `En sert artış: «${top.materialName}» (${top.currency}/${top.unit || 'birim'}) — ilk fiyata göre %${top.changePercent.toLocaleString('tr-TR')} artış.`
    )
  }

  if (topDecreases.length > 0) {
    const top = topDecreases[0]
    notes.push(
      `En iyi kazanım: «${top.materialName}» (${top.currency}/${top.unit || 'birim'}) — ilk fiyata göre %${Math.abs(top.changePercent).toLocaleString('tr-TR')} düşüş.`
    )
  }

  // İlk/son fiyat farkı küçük görünse de dönemin ortasında çok daha yüksek/düşük bir
  // fiyattan alım yapılmış olabilir — bunu ayrıca vurguluyoruz.
  const hiddenSwing = topVolatility.find((r) => r.volatilityPct - Math.abs(r.changePercent) >= 10)
  if (hiddenSwing) {
    notes.push(
      `«${hiddenSwing.materialName}» (${hiddenSwing.currency}/${hiddenSwing.unit || 'birim'}) ilk ve son fiyatı birbirine yakın olsa da dönem içinde %${hiddenSwing.volatilityPct.toLocaleString('tr-TR')} oranında dalgalandı — en düşük ${hiddenSwing.minUnitPrice.toLocaleString('tr-TR')} ${hiddenSwing.currency}, en yüksek ${hiddenSwing.maxUnitPrice.toLocaleString('tr-TR')} ${hiddenSwing.currency}.`
    )
  } else if (topVolatility.length > 0 && topVolatility[0].volatilityPct >= 10) {
    const top = topVolatility[0]
    notes.push(
      `En dalgalı ürün: «${top.materialName}» (${top.currency}/${top.unit || 'birim'}) — en düşük ${top.minUnitPrice.toLocaleString('tr-TR')} ${top.currency} ile en yüksek ${top.maxUnitPrice.toLocaleString('tr-TR')} ${top.currency} arasında %${top.volatilityPct.toLocaleString('tr-TR')} fark var.`
    )
  }

  return notes
}

export function buildPriceTrendReport(
  points: ResolvedPricePoint[],
  dateRange: { dateFrom: string; dateTo: string }
): PriceTrendReport {
  // Yalnızca USD/EUR/GBP bazlı faturalanan malzemeler değerlendirilir — TRY hariç tutulur.
  const foreignCurrencyPoints = points.filter((p) => ALLOWED_CURRENCIES.has(p.currency.toUpperCase()))
  const materials = buildMaterialRows(foreignCurrencyPoints).sort((a, b) => b.changePercent - a.changePercent)
  const currencyStats = buildCurrencyStats(materials)

  const totalSeriesCount = materials.length
  const upCount = materials.filter((r) => r.direction === 'up').length
  const downCount = materials.filter((r) => r.direction === 'down').length
  const sameCount = totalSeriesCount - upCount - downCount

  const topIncreases = materials.filter((r) => r.direction === 'up').slice(0, TOP_LIST_SIZE)
  const topDecreases = [...materials]
    .filter((r) => r.direction === 'down')
    .sort((a, b) => a.changePercent - b.changePercent)
    .slice(0, TOP_LIST_SIZE)
  const topVolatility = [...materials]
    .sort((a, b) => b.volatilityPct - a.volatilityPct)
    .slice(0, TOP_LIST_SIZE)

  const overall = {
    upPct: totalSeriesCount > 0 ? Math.round((upCount / totalSeriesCount) * 1000) / 10 : 0,
    downPct: totalSeriesCount > 0 ? Math.round((downCount / totalSeriesCount) * 1000) / 10 : 0,
    samePct: totalSeriesCount > 0 ? Math.round((sameCount / totalSeriesCount) * 1000) / 10 : 0,
    favorablePct:
      totalSeriesCount > 0 ? Math.round(((downCount + sameCount) / totalSeriesCount) * 1000) / 10 : 0,
  }

  return {
    filters: dateRange,
    totalSeriesCount,
    overall,
    currencyStats,
    topIncreases,
    topDecreases,
    topVolatility,
    materials,
    insights: buildInsights(currencyStats, topIncreases, topDecreases, topVolatility),
  }
}
