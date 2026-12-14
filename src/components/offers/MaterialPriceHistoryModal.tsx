'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TrendingUp, TrendingDown, Minus, History, AlertCircle, Package, ExternalLink } from 'lucide-react'
import { fetchMaterialPriceHistory } from '@/services/material-price-history.service'
import { getCurrencySymbol } from './types'
import type { MaterialPriceHistory } from '@/lib/material-price-history'

interface MaterialPriceHistoryModalProps {
  isOpen: boolean
  onClose: () => void
  materialName: string | null
  unit?: string | null
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatMoney(value: number, currency: string): string {
  return `${getCurrencySymbol(currency)}${value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function MaterialPriceHistoryModal({
  isOpen,
  onClose,
  materialName,
  unit,
}: MaterialPriceHistoryModalProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<MaterialPriceHistory | null>(null)

  useEffect(() => {
    if (!isOpen || !materialName) return

    let cancelled = false
    setLoading(true)
    setError(null)

    fetchMaterialPriceHistory(materialName, unit)
      .then((result) => {
        if (!cancelled) setHistory(result)
      })
      .catch((err) => {
        console.error('Fiyat geçmişi alınamadı:', err)
        if (!cancelled) setError('Fiyat geçmişi yüklenirken bir hata oluştu.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isOpen, materialName, unit])

  const points = history?.points || []
  const series = history?.series || []

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-5 w-5 text-gray-700" />
            Fiyat Geçmişi
          </DialogTitle>
          {materialName && (
            <p className="text-sm font-medium text-gray-600 mt-1">{materialName}</p>
          )}
        </DialogHeader>

        {loading && (
          <div className="py-10 text-center text-sm font-medium text-gray-600">Fiyat geçmişi yükleniyor...</div>
        )}

        {!loading && error && (
          <div className="py-10 text-center text-sm font-medium text-red-700 flex flex-col items-center gap-2">
            <AlertCircle className="h-6 w-6" />
            {error}
          </div>
        )}

        {!loading && !error && points.length === 0 && (
          <div className="py-10 text-center text-sm font-medium text-gray-600 flex flex-col items-center gap-2">
            <Package className="h-6 w-6 text-gray-400" />
            Bu malzeme için geçmiş sipariş/fatura kaydı bulunamadı.
          </div>
        )}

        {!loading && !error && points.length > 0 && (
          <div className="space-y-5">
            {history?.hasMixedUnits && (
              <div className="flex items-start gap-2 bg-navy-50 border border-navy-200 rounded-xl p-3 text-xs font-medium text-navy-800">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Bu malzeme farklı dönemlerde farklı birimlerle sipariş edilmiş ({series.map((s) => s.unit || 'birim').join(', ')}).
                  Farklı birimler fiyat olarak birbiriyle karşılaştırılamayacağından her birim kendi serisinde
                  ayrı değerlendirilmiştir.
                </span>
              </div>
            )}

            {/* Özet — her birim/para birimi kendi kartında, asla karıştırılmaz */}
            <div className={`grid gap-3 ${series.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
              {series.map((s) => (
                <div key={s.key} className="bg-gray-50 rounded-xl p-3.5 border border-gray-200">
                  <div className="text-xs font-semibold text-gray-600 mb-2.5 flex items-center justify-between">
                    <span>Birim: {s.unit || 'birim'}</span>
                    {s.points.length > 1 && (
                      <span
                        className={`flex items-center gap-1 font-bold rounded-full px-1.5 py-0.5 ${
                          s.changePercent == null
                            ? 'text-gray-600'
                            : s.changePercent > 0
                            ? 'bg-red-50 text-red-700'
                            : s.changePercent < 0
                            ? 'bg-green-50 text-green-700'
                            : 'text-gray-600'
                        }`}
                      >
                        {s.changePercent != null && s.changePercent > 0 && <TrendingUp className="h-3 w-3" />}
                        {s.changePercent != null && s.changePercent < 0 && <TrendingDown className="h-3 w-3" />}
                        {s.changePercent != null ? `${s.changePercent > 0 ? '+' : ''}${s.changePercent.toFixed(1)}%` : '-'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div>
                      <div className="text-[11px] font-medium text-gray-600">İlk</div>
                      <div className="text-sm font-bold text-gray-900">
                        {formatMoney(s.firstUnitPrice, s.currency)}
                        <span className="text-[11px] font-medium text-gray-600">/{s.unit || 'birim'}</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-gray-600">Güncel</div>
                      <div className="text-sm font-bold text-gray-900">
                        {formatMoney(s.latestUnitPrice, s.currency)}
                        <span className="text-[11px] font-medium text-gray-600">/{s.unit || 'birim'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {(history?.unresolvedCount ?? 0) > 0 && (
              <div className="flex items-start gap-2 bg-bordeaux-50 border border-bordeaux-200 rounded-xl p-3 text-xs font-medium text-bordeaux-800">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {history?.unresolvedCount} kayıtta tutar bilgisi bulunamadı (çoğunlukla farklı malzemeleri
                  içeren toplu faturalardan kaynaklanır). Bu kayıtlar ortalama/değişim hesaplamalarına dahil
                  edilmedi.
                </span>
              </div>
            )}

            {/* Zaman çizelgesi */}
            <div className="relative pl-6">
              <div className="absolute left-[7px] top-2 bottom-2 w-px bg-gray-200" />
              <div className="space-y-4">
                {points.map((point) => (
                  <div key={point.orderId} className="relative">
                    <div
                      className={`absolute -left-6 top-1 w-3.5 h-3.5 rounded-full border-2 border-white shadow ${
                        point.changeDirection === 'up'
                          ? 'bg-red-600'
                          : point.changeDirection === 'down'
                          ? 'bg-green-600'
                          : 'bg-gray-400'
                      }`}
                    />
                    <div className="bg-white border border-gray-200 rounded-xl p-3.5 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-medium text-gray-600">{formatDate(point.date)}</div>
                          <div className="text-lg font-bold text-gray-900 mt-0.5">
                            {point.unitPrice != null ? (
                              <>
                                {formatMoney(point.unitPrice, point.currency)}
                                <span className="text-xs font-medium text-gray-600">
                                  {' '}/ {point.unit || 'birim'}
                                </span>
                              </>
                            ) : (
                              '-'
                            )}
                          </div>
                        </div>
                        {point.changePercent != null && point.changeDirection !== 'same' && (
                          <Badge
                            variant="outline"
                            className={`flex items-center gap-1 shrink-0 font-semibold ${
                              point.changeDirection === 'up'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : 'bg-green-50 text-green-700 border-green-200'
                            }`}
                          >
                            {point.changeDirection === 'up' ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {point.changePercent > 0 ? '+' : ''}
                            {point.changePercent.toFixed(1)}%
                          </Badge>
                        )}
                        {point.changeDirection === 'same' && (
                          <Badge variant="outline" className="flex items-center gap-1 shrink-0 bg-gray-50 text-gray-600 border-gray-200 font-semibold">
                            <Minus className="h-3 w-3" />
                            Değişmedi
                          </Badge>
                        )}
                      </div>

                      <div className="mt-2.5 pt-2.5 border-t border-gray-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-gray-600">
                        <span>
                          Miktar: <strong className="text-gray-800">{point.quantity.toLocaleString('tr-TR')} {point.unit}</strong>
                        </span>
                        {point.totalAmount != null && (
                          <span>
                            Toplam: <strong className="text-gray-800">{formatMoney(point.totalAmount, point.currency)}</strong>
                          </span>
                        )}
                        {point.supplierName && (
                          <span>
                            Tedarikçi: <strong className="text-gray-800">{point.supplierName}</strong>
                          </span>
                        )}
                        {point.orderNumber && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onClose()
                              router.push(`/dashboard/orders?search=${encodeURIComponent(point.orderNumber as string)}`)
                            }}
                            className="h-6 gap-1 border-gray-300 px-2 text-[11px] font-semibold"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Siparişi Gör ({point.orderNumber})
                          </Button>
                        )}
                        {point.amountSource === 'order' && (
                          <span className="text-bordeaux-700 font-semibold">Fatura girilmedi, sipariş tutarına göre hesaplandı</span>
                        )}
                        {point.amountSource === 'invoice_group' && point.unitPrice != null && (
                          <span className="text-navy-700 font-semibold">Toplu fatura - miktara göre bölüştürüldü</span>
                        )}
                        {point.unavailableReason && (
                          <span className="text-red-700 font-semibold">{point.unavailableReason}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
