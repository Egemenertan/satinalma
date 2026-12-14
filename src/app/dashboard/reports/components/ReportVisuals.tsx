'use client'

import type { LucideIcon } from 'lucide-react'
import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { titleCaseTr } from '@/lib/reports/titleCase'
import type { Trend } from './reportFormat'

const GREEN = '#01E884'

type KpiCardProps = {
  label: string
  value: string
  hint?: string
  icon?: LucideIcon
  trend?: Trend | null
  emphasize?: boolean
}

/** Kurumsal rapor üst özet kartı: başlık, büyük değer, ipucu ve isteğe bağlı dönemsel trend rozeti */
export function KpiCard({ label, value, hint, icon: Icon, trend, emphasize }: KpiCardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border bg-white p-5 shadow-sm dark:bg-elegant-gray-900',
        emphasize
          ? 'border-elegant-black/15 dark:border-elegant-gray-700'
          : 'border-elegant-gray-200 dark:border-elegant-gray-800'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-elegant-gray-500">
          {label}
        </span>
        {Icon && (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-elegant-gray-50 text-elegant-gray-500 dark:bg-elegant-gray-800 dark:text-elegant-gray-400">
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight text-elegant-black dark:text-white">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-elegant-gray-500">{hint}</p>}
      {trend && <TrendChip trend={trend} className="mt-3" />}
    </div>
  )
}

/** Önceki döneme göre artış / azalış / değişim yok rozeti — yalnızca siyah/yeşil/gri */
export function TrendChip({ trend, className }: { trend: Trend; className?: string }) {
  if (trend.direction === 'flat' || trend.pct == null) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full border border-elegant-gray-200 bg-elegant-gray-50 px-2 py-0.5 text-xs font-medium text-elegant-gray-500 dark:border-elegant-gray-700 dark:bg-elegant-gray-800 dark:text-elegant-gray-400',
          className
        )}
      >
        <Minus className="size-3" />
        {titleCaseTr('Önceki Dönemle Aynı')}
      </span>
    )
  }
  const isUp = trend.direction === 'up'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-elegant-gray-200 bg-elegant-gray-50 px-2 py-0.5 text-xs font-semibold text-elegant-gray-700 dark:border-elegant-gray-700 dark:bg-elegant-gray-800 dark:text-elegant-gray-200',
        className
      )}
    >
      {isUp ? (
        <ArrowUp className="size-3" style={{ color: GREEN }} />
      ) : (
        <ArrowDown className="size-3 text-elegant-gray-500" />
      )}
      %{Math.abs(trend.pct).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}
      <span className="font-normal text-elegant-gray-400">{titleCaseTr('Önceki Döneme Göre')}</span>
    </span>
  )
}

type BarMeterProps = {
  value: number
  maxValue: number
  className?: string
  tone?: 'green' | 'gray'
}

/** Kırılım tablolarında büyüklüğü görselleştiren ince çubuk */
export function BarMeter({ value, maxValue, className, tone = 'green' }: BarMeterProps) {
  const pct = maxValue > 0 ? Math.max(0, Math.min(100, Math.round((value / maxValue) * 100))) : 0
  return (
    <div
      className={cn(
        'h-1.5 w-full overflow-hidden rounded-full bg-elegant-gray-100 dark:bg-elegant-gray-800',
        className
      )}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${pct}%`, backgroundColor: tone === 'green' ? GREEN : undefined }}
      />
    </div>
  )
}

type BarRowProps = {
  rank?: number
  label: string
  value: number
  maxValue: number
  valueLabel: string
}

/** Sıralı dağılım satırı (rütbe rozeti + etiket + çubuk + değer) */
export function BarRow({ rank, label, value, maxValue, valueLabel }: BarRowProps) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2">
          {rank != null && (
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-elegant-black text-[10px] font-bold text-white dark:bg-white dark:text-elegant-black">
              {rank}
            </span>
          )}
          <span className="truncate font-medium text-elegant-black dark:text-white">{label}</span>
        </span>
        <span className="shrink-0 font-mono text-xs font-semibold text-elegant-gray-600 dark:text-elegant-gray-300">
          {valueLabel}
        </span>
      </div>
      <BarMeter value={value} maxValue={maxValue} className="mt-1.5" />
    </div>
  )
}

/** Kalıcı renk kuralına uyan nötr uyarı/boş durum kutusu (kırmızı/amber kullanmaz) */
export function ReportNotice({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'error'
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-xl border px-6 py-4 text-sm',
        tone === 'error'
          ? 'border-elegant-black/20 bg-elegant-gray-50 text-elegant-black dark:border-elegant-gray-600 dark:bg-elegant-gray-800/60 dark:text-white'
          : 'border-elegant-gray-200 bg-elegant-gray-50 text-elegant-gray-600 dark:border-elegant-gray-800 dark:bg-elegant-gray-800/40 dark:text-elegant-gray-300'
      )}
    >
      {children}
    </div>
  )
}
