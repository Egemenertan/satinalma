'use client'

import React, { useEffect, useState } from 'react'
import { History, ChevronRight, TrendingUp, TrendingDown } from 'lucide-react'
import { fetchMaterialPriceHistory } from '@/services/material-price-history.service'
import { getCurrencySymbol } from './types'
import type { MaterialPriceHistory } from '@/lib/material-price-history'

interface MaterialPriceTrendStripProps {
  materialName: string
  unit?: string | null
  onOpenDetails: () => void
}

function formatMoney(value: number, currency: string): string {
  return `${getCurrencySymbol(currency)}${value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatShortDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
}

/**
 * Malzeme kartının üstünde gösterilen kompakt fiyat geçmişi şeridi.
 * Sadece aynı birim+para birimine sahip (karşılaştırılabilir) en güncel
 * seriyi gösterir; farklı birimlerle girilmiş geçmiş varsa bunu ayrıca
 * belirtir ve ayrıntıyı modale bırakır.
 */
export default function MaterialPriceTrendStrip({ materialName, unit, onOpenDetails }: MaterialPriceTrendStripProps) {
  const [loading, setLoading] = useState(true)
  const [history, setHistory] = useState<MaterialPriceHistory | null>(null)

  useEffect(() => {
    if (!materialName) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    fetchMaterialPriceHistory(materialName, unit)
      .then((result) => {
        if (!cancelled) setHistory(result)
      })
      .catch((err) => {
        console.error('Fiyat geçmişi (özet) alınamadı:', err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [materialName, unit])

  if (loading) {
    return (
      <div className="flex items-center gap-2 mb-3 h-10 px-3 rounded-2xl bg-gray-50 border border-gray-200">
        <div className="h-3 w-3 rounded-full bg-gray-300 animate-pulse" />
        <div className="h-3 w-40 rounded-full bg-gray-200 animate-pulse" />
      </div>
    )
  }

  const dominantSeries = history?.series[0]
  const recentPoints = dominantSeries ? dominantSeries.points.slice(-4) : []

  if (!dominantSeries || recentPoints.length === 0) return null

  const overallChange = dominantSeries.changePercent

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onOpenDetails()
      }}
      className="w-full text-left mb-3 bg-gradient-to-r from-gray-50 to-white hover:from-gray-100 hover:to-gray-50 border border-gray-200 hover:border-gray-300 rounded-2xl px-3.5 py-2.5 transition-colors group"
      title="Fiyat geçmişini görüntüle"
    >
      <div className="flex items-center gap-3 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <span className="flex items-center justify-center h-6 w-6 rounded-full bg-navy-100 text-navy-700">
            <History className="h-3.5 w-3.5" />
          </span>
          <span className="text-[11px] font-semibold text-gray-700 whitespace-nowrap">
            Fiyat Geçmişi
            {dominantSeries.unit && (
              <span className="ml-1 font-medium text-gray-500">/{dominantSeries.unit}</span>
            )}
          </span>
        </div>

        {overallChange != null && Math.abs(overallChange) >= 0.05 && (
          <span
            className={`flex items-center gap-0.5 text-[11px] font-bold shrink-0 rounded-full px-2 py-0.5 ${
              overallChange > 0 ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'
            }`}
          >
            {overallChange > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {overallChange > 0 ? '+' : ''}
            {overallChange.toFixed(1)}%
          </span>
        )}

        <div className="h-5 w-px bg-gray-200 shrink-0" />

        <div className="flex items-center gap-1.5 shrink-0">
          {recentPoints.map((point, idx) => (
            <React.Fragment key={point.orderId}>
              {idx > 0 && <div className="w-3 h-px bg-gray-300 shrink-0" />}
              <div className="flex flex-col items-center shrink-0 px-1">
                <span
                  className={`text-xs font-bold whitespace-nowrap ${
                    idx === recentPoints.length - 1 ? 'text-gray-900' : 'text-gray-500'
                  }`}
                >
                  {formatMoney(point.unitPrice as number, point.currency)}
                </span>
                <span className="text-[10px] font-medium text-gray-500 whitespace-nowrap">
                  {formatShortDate(point.date)}
                </span>
              </div>
            </React.Fragment>
          ))}
        </div>

        {history?.hasMixedUnits && (
          <span className="text-[10px] font-medium text-navy-700 shrink-0 bg-navy-50 border border-navy-200 rounded-full px-2 py-0.5 whitespace-nowrap">
            farklı birim var
          </span>
        )}

        <span className="ml-auto flex items-center gap-0.5 text-[11px] font-semibold text-gray-600 group-hover:text-gray-900 shrink-0 pl-2 whitespace-nowrap">
          Daha Fazla
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </button>
  )
}
