'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ExternalLink,
  FileDown,
  RefreshCw,
  ScanLine,
  Search,
  Wallet,
} from 'lucide-react'
import {
  hasIntermediateExtreme,
  titleCaseTr,
  type PriceTrendCurrencyStat,
  type PriceTrendMaterialRow,
  type PriceTrendReport,
} from '@/lib/reports/procurementPriceTrend'
import { KpiCard, ReportNotice } from './ReportVisuals'
import { ReportPeriodFilters, type PeriodMode } from './ReportPeriodFilters'
import { formatDateRangeLabel, tc } from './reportFormat'

const GREEN = '#01E884'

function defaultDateFrom(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - 1)
  return d.toISOString().slice(0, 10)
}

function defaultDateTo(): string {
  return new Date().toISOString().slice(0, 10)
}

function formatMoney(value: number, currency: string): string {
  return `${value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
}

export function PriceTrendPanel() {
  const router = useRouter()
  const [periodMode, setPeriodMode] = useState<PeriodMode>('custom')
  const [month, setMonth] = useState('')
  const [dateFrom, setDateFrom] = useState(defaultDateFrom())
  const [dateTo, setDateTo] = useState(defaultDateTo())
  const [loading, setLoading] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<PriceTrendReport | null>(null)
  const [query, setQuery] = useState('')

  const buildQuery = useCallback(() => {
    const params = new URLSearchParams()
    if (periodMode === 'month') {
      params.set('month', month)
    } else {
      if (dateFrom) params.set('dateFrom', dateFrom)
      if (dateTo) params.set('dateTo', dateTo)
    }
    return params.toString()
  }, [periodMode, month, dateFrom, dateTo])

  const loadReport = useCallback(async () => {
    if (periodMode === 'custom' && (!dateFrom || !dateTo)) {
      setError(titleCaseTr('Özel Tarih İçin Başlangıç Ve Bitiş Seçin'))
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/reports/price-trend?${buildQuery()}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || titleCaseTr('Rapor Alınamadı'))
      setReport(data as PriceTrendReport)
    } catch (e: any) {
      setReport(null)
      setError(e?.message || titleCaseTr('Rapor Alınamadı'))
    } finally {
      setLoading(false)
    }
  }, [periodMode, dateFrom, dateTo, buildQuery])

  useEffect(() => {
    void loadReport()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const exportPdf = async () => {
    if (!report) return
    setPdfBusy(true)
    try {
      const { printPriceTrendPdf } = await import('@/lib/pdf/priceTrendPdf')
      const increases = report.materials.filter((row) => row.direction === 'up')
      const decreases = [...report.materials]
        .filter((row) => row.direction === 'down')
        .sort((a, b) => a.changePercent - b.changePercent)
      const swings = [...report.materials]
        .filter(hasIntermediateExtreme)
        .sort((a, b) => b.volatilityPct - a.volatilityPct)
      await printPriceTrendPdf({
        docTitle: titleCaseTr('Fiyat Performansı Raporu'),
        dateRangeLabel: formatDateRangeLabel(report.filters.dateFrom, report.filters.dateTo),
        generatedAtLabel: new Date().toLocaleString('tr-TR'),
        totalSeriesCount: report.totalSeriesCount,
        overall: report.overall,
        currencyStats: report.currencyStats,
        insights: report.insights,
        increases,
        decreases,
        swings,
      })
    } catch (e: any) {
      setError(e?.message || titleCaseTr('PDF Oluşturulamadı'))
    } finally {
      setPdfBusy(false)
    }
  }

  const currencyStats = report?.currencyStats || []

  const visibleMaterials = useMemo(() => {
    if (!report) return []
    const q = query.trim().toLocaleLowerCase('tr-TR')
    if (!q) return report.materials
    return report.materials.filter((row) => {
      const haystack = `${row.materialName} ${row.supplierNames.join(' ')}`.toLocaleLowerCase('tr-TR')
      return haystack.includes(q)
    })
  }, [report, query])

  const increases = visibleMaterials.filter((row) => row.direction === 'up')
  const decreases = [...visibleMaterials]
    .filter((row) => row.direction === 'down')
    .sort((a, b) => a.changePercent - b.changePercent)
  const swings = [...visibleMaterials]
    .filter(hasIntermediateExtreme)
    .sort((a, b) => b.volatilityPct - a.volatilityPct)

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-elegant-black dark:text-white md:text-2xl">
            {titleCaseTr('Fiyat Performansı Raporu')}
          </h2>
          <p className="mt-1 text-sm text-elegant-gray-600 dark:text-elegant-gray-400">
            {titleCaseTr(
              'USD, EUR Ve GBP Bazlı Ürünlerde İlk Fiyattan Güncel Fiyata Net Değişim. Tabloda Dönem İçindeki En Düşük Ve En Yüksek Fiyat İle Aradaki Her Sipariş Adımı Da Görünür'
            )}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadReport()}
            disabled={loading}
            className="border-elegant-gray-300 bg-white dark:bg-elegant-gray-900"
          >
            <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
            {titleCaseTr('Yenile')}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void exportPdf()}
            disabled={!report || pdfBusy || loading}
            className="bg-elegant-black text-white hover:bg-elegant-gray-800"
          >
            <FileDown className={cn('mr-2 h-4 w-4', pdfBusy && 'animate-pulse')} />
            {pdfBusy ? titleCaseTr('PDF Hazırlanıyor') : titleCaseTr('PDF İndir')}
          </Button>
        </div>
      </div>

      <ReportPeriodFilters
        periodMode={periodMode}
        onPeriodModeChange={setPeriodMode}
        month={month}
        onMonthChange={setMonth}
        dateFrom={dateFrom}
        onDateFromChange={setDateFrom}
        dateTo={dateTo}
        onDateToChange={setDateTo}
        onSubmit={loadReport}
        loading={loading}
        hint={titleCaseTr('Varsayılan: Son 1 Yıl — Malzeme Fiyat Serileri Bu Aralıkta Karşılaştırılır')}
      />

      {error && (
        <ReportNotice tone="error">
          <span className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            {tc(error)}
          </span>
        </ReportNotice>
      )}

      {loading && !report ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[120px] rounded-xl" />
          ))}
        </div>
      ) : report ? (
        <>
          <div>
            <p className="text-xs font-medium text-elegant-gray-500">
              {titleCaseTr('Tarih Aralığı')}:{' '}
              <span className="text-elegant-gray-800 dark:text-elegant-gray-200">
                {formatDateRangeLabel(report.filters.dateFrom, report.filters.dateTo)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              icon={ScanLine}
              label={titleCaseTr('İncelenen Ürün Serisi')}
              value={report.totalSeriesCount.toLocaleString('tr-TR')}
              hint={titleCaseTr('En Az 2 Sipariş Noktası Olan, Karşılaştırılabilir Seriler')}
            />
            <KpiCard
              icon={ArrowUpRight}
              label={titleCaseTr('Fiyatı Artan')}
              value={`%${report.overall.upPct.toLocaleString('tr-TR')}`}
              hint={titleCaseTr('İlk Fiyatından Daha Pahalıya Alınmaya Başlanan')}
            />
            <KpiCard
              icon={ArrowDownRight}
              label={titleCaseTr('Fiyatı Azalan')}
              value={`%${report.overall.downPct.toLocaleString('tr-TR')}`}
              hint={titleCaseTr('İlk Fiyatından Daha Uyguna Alınmaya Başlanan')}
            />
            <KpiCard
              icon={Wallet}
              label={titleCaseTr('Verimlilik Skoru')}
              value={`%${report.overall.favorablePct.toLocaleString('tr-TR')}`}
              hint={titleCaseTr('Fiyatı Düşen + Değişmeyen Ürünlerin Payı')}
              emphasize
            />
          </div>

          <div>
            <h3 className="text-lg font-semibold tracking-tight text-elegant-black dark:text-white">
              {titleCaseTr('Para Birimine Göre Dağılım')}
            </h3>
            <p className="mt-0.5 text-sm text-elegant-gray-500">
              {titleCaseTr('Yalnızca USD / EUR / GBP Bazlı Faturalanan Malzemeler — TRY Hariçtir')}
            </p>
            {currencyStats.length === 0 ? (
              <div className="mt-3">
                <ReportNotice>{titleCaseTr('Bu Dönemde Karşılaştırılabilir Fiyat Serisi Bulunamadı')}</ReportNotice>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
                {currencyStats.map((stat) => (
                  <CurrencyStatCard key={stat.currency} stat={stat} />
                ))}
              </div>
            )}
          </div>

          {report.insights.length > 0 && (
            <div className="rounded-xl border border-elegant-gray-200 bg-elegant-gray-50 p-5 dark:border-elegant-gray-800 dark:bg-elegant-gray-800/40">
              <h3 className="text-sm font-semibold text-elegant-black dark:text-white">
                {titleCaseTr('Öne Çıkanlar')}
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm text-elegant-gray-700 dark:text-elegant-gray-300">
                {report.insights.map((note, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-elegant-black dark:bg-white" />
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-elegant-gray-400" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={titleCaseTr('Malzeme Veya Tedarikçi Ara')}
              className="border-elegant-gray-300 bg-white pl-9 dark:bg-elegant-gray-900"
            />
          </div>

          <div className="grid grid-cols-1 gap-6">
            <MaterialRowsTable
              title={titleCaseTr('Fiyatı Artan Ürünlerin Tamamı')}
              hint={titleCaseTr(
                'Net Değişim İlk Fiyat İle Güncel Fiyat Arasındadır. En Düşük Ve En Yüksek, Aradaki Siparişler Dahil Tüm Noktaları Kapsar'
              )}
              rows={increases}
              tone="up"
              onViewRequest={(id) => router.push(`/dashboard/requests/${id}/offers`)}
            />
            <MaterialRowsTable
              title={titleCaseTr('Fiyatı Azalan Ürünlerin Tamamı')}
              hint={titleCaseTr(
                'Net Değişim İlk Fiyat İle Güncel Fiyat Arasındadır. En Düşük Ve En Yüksek, Aradaki Siparişler Dahil Tüm Noktaları Kapsar'
              )}
              rows={decreases}
              tone="down"
              onViewRequest={(id) => router.push(`/dashboard/requests/${id}/offers`)}
            />
            <MaterialRowsTable
              title={titleCaseTr('Arada Uç Fiyat Girilen Ürünler')}
              hint={titleCaseTr(
                'En Düşük Veya En Yüksek Fiyat İlk Ya Da Son Sipariş Değil. Dönem İçinde Daha Uç Bir Fiyat Girilmiş'
              )}
              rows={swings}
              tone="swing"
              emptyLabel={titleCaseTr('Bu Dönemde İlk Ve Son Fiyatın Dışında Daha Uç Bir Fiyat Girilmemiş')}
              onViewRequest={(id) => router.push(`/dashboard/requests/${id}/offers`)}
            />
          </div>
        </>
      ) : null}
    </div>
  )
}

function CurrencyStatCard({ stat }: { stat: PriceTrendCurrencyStat }) {
  return (
    <div className="rounded-xl border border-elegant-gray-200 bg-white p-4 shadow-sm dark:border-elegant-gray-800 dark:bg-elegant-gray-900">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-elegant-gray-50 text-xs font-bold text-elegant-gray-700 dark:bg-elegant-gray-800 dark:text-elegant-gray-200">
            {stat.currency}
          </span>
          <span className="text-sm font-semibold text-elegant-black dark:text-white">
            {stat.seriesCount.toLocaleString('tr-TR')} {titleCaseTr('Ürün Serisi')}
          </span>
        </div>
        {stat.avgChangePct != null && (
          <span className="text-xs font-semibold text-elegant-gray-500">
            {titleCaseTr('Ort. Değişim')}: {stat.avgChangePct > 0 ? '+' : ''}
            {stat.avgChangePct.toLocaleString('tr-TR')}%
          </span>
        )}
      </div>

      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-elegant-gray-100 dark:bg-elegant-gray-800">
        {stat.upPct > 0 && (
          <div
            className="h-full bg-elegant-black dark:bg-elegant-gray-400"
            style={{ width: `${stat.upPct}%` }}
          />
        )}
        {stat.samePct > 0 && (
          <div
            className="h-full bg-elegant-gray-300 dark:bg-elegant-gray-600"
            style={{ width: `${stat.samePct}%` }}
          />
        )}
        {stat.downPct > 0 && <div className="h-full" style={{ width: `${stat.downPct}%`, backgroundColor: GREEN }} />}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-elegant-gray-600 dark:text-elegant-gray-400">
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full bg-elegant-black dark:bg-elegant-gray-400" />
          {titleCaseTr('Arttı')}: %{stat.upPct.toLocaleString('tr-TR')} ({stat.upCount})
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full" style={{ backgroundColor: GREEN }} />
          {titleCaseTr('Azaldı')}: %{stat.downPct.toLocaleString('tr-TR')} ({stat.downCount})
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full bg-elegant-gray-300 dark:bg-elegant-gray-600" />
          {titleCaseTr('Değişmedi')}: %{stat.samePct.toLocaleString('tr-TR')} ({stat.sameCount})
        </span>
      </div>
    </div>
  )
}

function rowKey(row: PriceTrendMaterialRow): string {
  return `${row.materialName}::${row.unit}::${row.currency}::${row.firstDate}`
}

function isEdgePrice(row: PriceTrendMaterialRow, date: string): boolean {
  return date === row.firstDate || date === row.latestDate
}

function ChangeBadge({ value, tone }: { value: number; tone: 'up' | 'down' | 'same' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold',
        tone === 'down' && 'bg-[#01E884]/15 text-[#00633a]',
        tone === 'same' && 'bg-elegant-gray-100 text-elegant-gray-500 dark:bg-elegant-gray-800 dark:text-elegant-gray-400',
        tone === 'up' && 'bg-elegant-gray-100 text-elegant-black dark:bg-elegant-gray-800 dark:text-white'
      )}
    >
      {tone === 'up' ? <ArrowUpRight className="size-3" /> : tone === 'down' ? <ArrowDownRight className="size-3" /> : null}
      {value > 0 ? '+' : ''}
      {value.toLocaleString('tr-TR')}%
    </span>
  )
}

function PriceCell({
  value,
  currency,
  date,
  emphasize,
  intermediate,
}: {
  value: number
  currency: string
  date: string
  emphasize?: boolean
  intermediate?: boolean
}) {
  return (
    <td className="px-3 py-3 text-right">
      <p
        className={cn(
          'tabular-nums',
          emphasize ? 'font-semibold text-elegant-black dark:text-white' : 'text-elegant-gray-700 dark:text-elegant-gray-300'
        )}
      >
        {formatMoney(value, currency)}
      </p>
      <p className="text-[11px] text-elegant-gray-500">
        {new Date(date).toLocaleDateString('tr-TR')}
        {intermediate ? ` · ${titleCaseTr('Arada')}` : ''}
      </p>
    </td>
  )
}

function MaterialRowsTable({
  title,
  hint,
  rows,
  tone,
  emptyLabel,
  onViewRequest,
}: {
  title: string
  hint: string
  rows: PriceTrendMaterialRow[]
  tone: 'up' | 'down' | 'swing'
  emptyLabel?: string
  onViewRequest: (requestId: string) => void
}) {
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set())

  const toggle = (key: string) => {
    setOpenKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="overflow-hidden rounded-xl border border-elegant-gray-200 bg-white shadow-sm dark:border-elegant-gray-800 dark:bg-elegant-gray-900">
      <div className="border-b border-elegant-gray-100 px-5 py-4 dark:border-elegant-gray-800">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold tracking-tight text-elegant-black dark:text-white">{title}</h3>
          <span className="shrink-0 text-xs font-semibold text-elegant-gray-500">
            {rows.length.toLocaleString('tr-TR')} {titleCaseTr('Ürün')}
          </span>
        </div>
        <p className="mt-0.5 text-sm text-elegant-gray-500">{hint}</p>
      </div>
      <div className="overflow-x-auto">
        {rows.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-elegant-gray-500">
            {emptyLabel || titleCaseTr('Bu Dönemde Kayıt Yok')}
          </p>
        ) : (
          <table className="w-full min-w-[1180px] text-left text-sm">
            <thead>
              <tr className="border-b border-elegant-gray-100 bg-elegant-gray-50/80 text-[11px] font-semibold text-elegant-gray-500 dark:border-elegant-gray-800 dark:bg-elegant-black/40">
                <th className="px-4 py-3">{titleCaseTr('Malzeme')}</th>
                <th className="px-3 py-3 text-right">{titleCaseTr('İlk Fiyat')}</th>
                <th className="px-3 py-3 text-right">{titleCaseTr('En Düşük')}</th>
                <th className="px-3 py-3 text-right">{titleCaseTr('En Yüksek')}</th>
                <th className="px-3 py-3 text-right">{titleCaseTr('Güncel Fiyat')}</th>
                <th className="px-3 py-3 text-right">{titleCaseTr('Net Değişim')}</th>
                <th className="px-3 py-3 text-right">{titleCaseTr('Dalgalanma')}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-elegant-gray-100 dark:divide-elegant-gray-800">
              {rows.map((row) => {
                const key = rowKey(row)
                const open = openKeys.has(key)
                return (
                  <FragmentRow
                    key={key}
                    row={row}
                    open={open}
                    tone={tone}
                    onToggle={() => toggle(key)}
                    onViewRequest={onViewRequest}
                  />
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function FragmentRow({
  row,
  open,
  tone,
  onToggle,
  onViewRequest,
}: {
  row: PriceTrendMaterialRow
  open: boolean
  tone: 'up' | 'down' | 'swing'
  onToggle: () => void
  onViewRequest: (requestId: string) => void
}) {
  const netTone = row.direction === 'same' ? 'same' : row.direction
  return (
    <>
      <tr className="hover:bg-elegant-gray-50/80 dark:hover:bg-elegant-gray-800/50">
        <td className="px-4 py-3.5">
          <p className="font-medium text-elegant-black dark:text-white">{tc(row.materialName)}</p>
          <p className="text-xs text-elegant-gray-500">
            {row.unit}/{row.currency}
            {row.supplierNames.length > 0 ? ` · ${row.supplierNames.join(', ')}` : ''}
          </p>
          <p className="text-[11px] text-elegant-gray-400">
            {row.pointCount.toLocaleString('tr-TR')} {titleCaseTr('Fiyat')} · {row.upStepCount.toLocaleString('tr-TR')}{' '}
            {titleCaseTr('Artış')} · {row.downStepCount.toLocaleString('tr-TR')} {titleCaseTr('Düşüş')}
          </p>
        </td>
        <PriceCell value={row.firstUnitPrice} currency={row.currency} date={row.firstDate} />
        <PriceCell
          value={row.minUnitPrice}
          currency={row.currency}
          date={row.minDate}
          emphasize={tone === 'swing' || !isEdgePrice(row, row.minDate)}
          intermediate={!isEdgePrice(row, row.minDate)}
        />
        <PriceCell
          value={row.maxUnitPrice}
          currency={row.currency}
          date={row.maxDate}
          emphasize={tone === 'swing' || !isEdgePrice(row, row.maxDate)}
          intermediate={!isEdgePrice(row, row.maxDate)}
        />
        <PriceCell value={row.latestUnitPrice} currency={row.currency} date={row.latestDate} emphasize />
        <td className="px-3 py-3.5 text-right">
          <ChangeBadge value={row.changePercent} tone={tone === 'swing' ? netTone : tone === 'up' ? 'up' : 'down'} />
        </td>
        <td className="px-3 py-3.5 text-right tabular-nums text-xs font-semibold text-elegant-gray-700 dark:text-elegant-gray-300">
          %{row.volatilityPct.toLocaleString('tr-TR')}
        </td>
        <td className="px-3 py-3.5">
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onToggle}
              className="h-7 gap-1 border-elegant-gray-300 px-2.5 text-xs dark:bg-elegant-gray-900"
              aria-expanded={open}
            >
              <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
              {titleCaseTr('Adımlar')}
            </Button>
            {row.latestRequestId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onViewRequest(row.latestRequestId as string)}
                className="h-7 gap-1 border-elegant-gray-300 px-2.5 text-xs dark:bg-elegant-gray-900"
              >
                <ExternalLink className="h-3 w-3" />
                {titleCaseTr('Talebi Gör')}
              </Button>
            )}
          </div>
        </td>
      </tr>
      {open && (
        <tr className="bg-elegant-gray-50/70 dark:bg-elegant-black/30">
          <td colSpan={8} className="px-4 py-3">
            <div className="max-h-72 overflow-y-auto rounded-lg border border-elegant-gray-200 bg-white dark:border-elegant-gray-800 dark:bg-elegant-gray-900">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-elegant-gray-100 text-[11px] font-semibold text-elegant-gray-500 dark:border-elegant-gray-800">
                    <th className="px-3 py-2">{titleCaseTr('Tarih')}</th>
                    <th className="px-3 py-2 text-right">{titleCaseTr('Birim Fiyat')}</th>
                    <th className="px-3 py-2 text-right">{titleCaseTr('Önceki Adıma Göre')}</th>
                    <th className="px-3 py-2">{titleCaseTr('Tedarikçi')}</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-elegant-gray-100 dark:divide-elegant-gray-800">
                  {row.steps.map((step, index) => (
                    <tr key={`${step.date}-${index}`}>
                      <td className="px-3 py-2 text-elegant-gray-600 dark:text-elegant-gray-400">
                        {new Date(step.date).toLocaleDateString('tr-TR')}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-elegant-black dark:text-white">
                        {formatMoney(step.unitPrice, row.currency)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {step.changePercent == null || step.direction == null ? (
                          <span className="text-elegant-gray-400">{titleCaseTr('İlk Kayıt')}</span>
                        ) : (
                          <ChangeBadge value={step.changePercent} tone={step.direction} />
                        )}
                      </td>
                      <td className="px-3 py-2 text-elegant-gray-600 dark:text-elegant-gray-400">
                        {step.supplierName || '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {step.requestId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => onViewRequest(step.requestId as string)}
                            className="h-6 px-2 text-[11px]"
                          >
                            {titleCaseTr('Talep')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
