'use client'

import { useState } from 'react'
import * as XLSX from 'xlsx'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  PROGRESS_PAYMENT_STATUS_META,
  type ProgressPayment,
  type ProgressPaymentStatus,
} from '@/types/hakedis'
import { formatContractDate, formatContractMoney } from '@/lib/contracts'
import { printHakedisReport } from '@/lib/print-hakedis-report'
import { updateProgressPaymentStatus } from '@/services/hakedis.service'
import { cn } from '@/lib/utils'
import { CheckCircle2, Download, Printer, X } from 'lucide-react'

interface HakedisReportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  payment: ProgressPayment | null
  contractTitle: string
  contractNo: string | null
  supplierName: string
  siteName: string
  onStatusUpdated?: () => void
}

const fmtQty = (n: number) =>
  n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })

const fmtPct = (n: number) =>
  `%${n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`

export function HakedisReportModal({
  open,
  onOpenChange,
  payment,
  contractTitle,
  contractNo,
  supplierName,
  siteName,
  onStatusUpdated,
}: HakedisReportModalProps) {
  const [updatingStatus, setUpdatingStatus] = useState(false)

  if (!payment) return null

  const statusMeta = PROGRESS_PAYMENT_STATUS_META[payment.status]
  const items = payment.items || []
  const remainingContractAmount = Math.max(
    0,
    payment.contract_total_amount - payment.cumulative_amount
  )

  const handlePrint = () => {
    printHakedisReport(payment, {
      contractTitle,
      contractNo,
      supplierName,
      siteName,
    })
  }

  const handleExportExcel = () => {
    const summaryRows = [
      ['HAKEDİŞ RAPORU ÖZETİ', ''],
      ['Hakediş Kodu', payment.hakedis_code],
      ['Hakediş No', `${payment.hakedis_no}. Nolu Hakediş`],
      ['Şantiye', siteName],
      ['Taşeron / Firma', supplierName],
      ['Sözleşme', `${contractNo || ''} ${contractTitle}`.trim()],
      ['Blok Kapsamı', payment.block_scope],
      ['Hakediş Tarihi', formatContractDate(payment.payment_date)],
      ['Dönem', `${formatContractDate(payment.period_start)} - ${formatContractDate(payment.period_end)}`],
      ['Sözleşme / Keşif Bedeli', payment.contract_total_amount],
      ['Önceki Hakedişler Toplamı', payment.previous_cumulative_amount],
      ['Bu Dönem Yapılan İş Tutarı', payment.period_amount],
      ['Kümülatif Yapılan İş Tutarı', payment.cumulative_amount],
      ['Genel İlerleme (%)', Number(payment.completion_percent.toFixed(2))],
      [`KDV (%${payment.vat_rate})`, payment.vat_amount],
      [`Teminat Kesintisi (%${payment.retention_rate})`, payment.retention_amount],
      ['Diğer Kesintiler', payment.other_deductions],
      ['Bu Dönem Net Ödenecek', payment.net_payable_amount],
      ['Para Birimi', payment.currency],
    ]

    const detailHeader = [
      'Poz No',
      'Blok',
      'Grup',
      'Yapılacak İş',
      'Birim',
      'Keşif Metrajı',
      'Önceki Yapılan',
      'Bu Dönem Yapılan',
      'Kümülatif Yapılan',
      'İlerleme (%)',
      `Birim Fiyat (${payment.currency})`,
      `Bu Dönem Tutar (${payment.currency})`,
      `Kümülatif Tutar (${payment.currency})`,
    ]

    const detailRows = items.map((it) => [
      it.boq_item?.item_no || '',
      it.block_name,
      it.boq_item?.group_name || '',
      it.boq_item?.description || '',
      it.boq_item?.unit || '',
      it.contracted_quantity,
      it.previous_quantity,
      it.period_quantity,
      it.cumulative_quantity,
      Number(it.progress_percent.toFixed(2)),
      it.unit_price,
      it.period_amount,
      it.cumulative_amount,
    ])

    const wb = XLSX.utils.book_new()
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows)
    const wsDetail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows])
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Hakediş Özeti')
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Kalem Detayları')
    XLSX.writeFile(wb, `${payment.hakedis_code}.xlsx`)
  }

  const handleStatusChange = async (nextStatus: ProgressPaymentStatus) => {
    setUpdatingStatus(true)
    try {
      await updateProgressPaymentStatus(payment.id, nextStatus)
      onStatusUpdated?.()
    } finally {
      setUpdatingStatus(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl border-neutral-200 p-0 print:w-full print:max-w-none print:max-h-none print:border-0 print:shadow-none">
        {/* Top Action Bar (hidden on print) */}
        <div className="sticky top-0 z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 border-b border-neutral-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3.5 print:hidden">
          <div className="flex items-start justify-between gap-2">
            <DialogHeader className="space-y-0.5 text-left">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-sm sm:text-base font-semibold text-neutral-950">
                  {payment.title || `${payment.hakedis_no}. Nolu Hakediş Raporu`}
                </DialogTitle>
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-medium',
                    statusMeta.className
                  )}
                >
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-xs text-neutral-500 font-mono">{payment.hakedis_code}</p>
            </DialogHeader>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="sm:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {payment.status === 'approved' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={updatingStatus}
                onClick={() => handleStatusChange('paid')}
                className="h-8 rounded-lg text-xs gap-1.5 border-sky-200 text-sky-700 hover:bg-sky-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Ödendi
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              className="h-8 rounded-lg text-xs gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              Excel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handlePrint}
              className="h-8 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs gap-1.5"
            >
              <Printer className="h-3.5 w-3.5" />
              Yazdır / PDF
            </Button>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Report Body */}
        <div className="p-6 space-y-6 bg-white">
          {/* Header Block */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-neutral-200 pb-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                HAKEDİŞ İCMAL RAPORU
              </p>
              <h2 className="mt-1 text-xl font-semibold text-neutral-950">
                {supplierName}
              </h2>
              <p className="mt-0.5 text-sm text-neutral-600">
                {contractNo ? `${contractNo} · ` : ''}
                {contractTitle}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                <span>Şantiye: <strong className="text-neutral-800">{siteName}</strong></span>
                <span>·</span>
                <span>Kapsam: <strong className="text-neutral-800">{payment.block_scope}</strong></span>
                {payment.created_by_name && (
                  <>
                    <span>·</span>
                    <span>Düzenleyen: <strong className="text-neutral-800">{payment.created_by_name}</strong></span>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 px-4 py-3 text-xs space-y-1 min-w-[210px]">
              <div className="flex justify-between gap-4">
                <span className="text-neutral-500">Hakediş No</span>
                <span className="font-semibold text-neutral-950">{payment.hakedis_no}. Hakediş</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-neutral-500">Tarih</span>
                <span className="font-medium text-neutral-800">{formatContractDate(payment.payment_date)}</span>
              </div>
              {(payment.period_start || payment.period_end) && (
                <div className="flex justify-between gap-4">
                  <span className="text-neutral-500">Dönem</span>
                  <span className="font-medium text-neutral-800">
                    {formatContractDate(payment.period_start)} – {formatContractDate(payment.period_end)}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-4 pt-1 border-t border-neutral-200/80">
                <span className="text-neutral-500">Genel İlerleme</span>
                <span className="font-semibold text-emerald-700">{fmtPct(payment.completion_percent)}</span>
              </div>
            </div>
          </div>

          {/* Financial Summary Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Sözleşme & Kümülatif İlerleme */}
            <div className="rounded-xl border border-neutral-200/80 p-4 space-y-2.5 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Sözleşme & İlerleme Özeti
              </p>
              <div className="flex justify-between">
                <span className="text-neutral-600">Sözleşme / Keşif Toplam Bedeli</span>
                <span className="font-semibold tabular-nums text-neutral-950">
                  {formatContractMoney(payment.contract_total_amount, payment.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Önceki Hakedişler Toplamı</span>
                <span className="font-medium tabular-nums text-neutral-800">
                  {formatContractMoney(payment.previous_cumulative_amount, payment.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Bu Dönem Yapılan İş Tutarı</span>
                <span className="font-semibold tabular-nums text-emerald-700">
                  + {formatContractMoney(payment.period_amount, payment.currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-neutral-100 pt-2">
                <span className="font-semibold text-neutral-800">Kümülatif Yapılan İş Tutarı</span>
                <span className="font-semibold tabular-nums text-neutral-950">
                  {formatContractMoney(payment.cumulative_amount, payment.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Kalan Sözleşme Bakiyesi</span>
                <span className="font-medium tabular-nums text-neutral-600">
                  {formatContractMoney(remainingContractAmount, payment.currency)}
                </span>
              </div>
              <div className="pt-1">
                <div className="h-2 w-full rounded-full bg-neutral-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, payment.completion_percent))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Bu Dönem Ödeme Hesabı */}
            <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/50 p-4 space-y-2.5 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Bu Dönem Ödeme Hesabı
              </p>
              <div className="flex justify-between">
                <span className="text-neutral-600">Bu Dönem Hakediş Tutarı (KDV Hariç)</span>
                <span className="font-semibold tabular-nums text-neutral-950">
                  {formatContractMoney(payment.period_amount, payment.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">KDV (%{payment.vat_rate})</span>
                <span className="font-medium tabular-nums text-neutral-800">
                  + {formatContractMoney(payment.vat_amount, payment.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Teminat Kesintisi (%{payment.retention_rate})</span>
                <span className="font-medium tabular-nums text-rose-600">
                  - {formatContractMoney(payment.retention_amount, payment.currency)}
                </span>
              </div>
              {payment.other_deductions > 0 && (
                <div className="flex justify-between">
                  <span className="text-neutral-600">Diğer Kesintiler / Avans Mahsubu</span>
                  <span className="font-medium tabular-nums text-rose-600">
                    - {formatContractMoney(payment.other_deductions, payment.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-baseline border-t border-neutral-200 pt-2.5">
                <span className="text-sm font-semibold text-neutral-950">Net Ödenecek Tutar</span>
                <span className="text-base font-bold tabular-nums text-neutral-950">
                  {formatContractMoney(payment.net_payable_amount, payment.currency)}
                </span>
              </div>
            </div>
          </div>

          {payment.notes && (
            <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 px-4 py-3 text-xs text-neutral-700">
              <span className="font-semibold text-neutral-900">Kontrol Notu: </span>
              {payment.notes}
            </div>
          )}

          {/* Line Items Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Hakedişe Giren İmalat Kalemleri ({items.length} kalem)
              </h3>
            </div>
            <div className="overflow-x-auto rounded-xl border border-neutral-200/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50/80 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                    <th className="py-2.5 pl-3 pr-2">Poz</th>
                    <th className="py-2.5 px-2">Blok</th>
                    <th className="py-2.5 px-2 min-w-[220px]">İş Kalemi</th>
                    <th className="py-2.5 px-2 text-right">Keşif</th>
                    <th className="py-2.5 px-2 text-right">Önceki</th>
                    <th className="py-2.5 px-2 text-right">Bu Dönem</th>
                    <th className="py-2.5 px-2 text-right">Kümülatif</th>
                    <th className="py-2.5 px-2 text-right">İlerleme</th>
                    <th className="py-2.5 px-2 text-right">Birim Fiyat</th>
                    <th className="py-2.5 pl-2 pr-3 text-right">Bu Dönem Tutar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-xs">
                  {items.map((it) => {
                    const unit = it.boq_item?.unit || ''
                    return (
                      <tr key={it.id}>
                        <td className="py-2.5 pl-3 pr-2 font-mono text-[11px] text-neutral-500">
                          {it.boq_item?.item_no || '—'}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">
                            {it.block_name}
                          </span>
                        </td>
                        <td className="py-2.5 px-2">
                          <p className="font-medium text-neutral-900 leading-snug">
                            {it.boq_item?.description || 'Kalem'}
                          </p>
                          {it.boq_item?.group_name && (
                            <p className="text-[10px] text-neutral-400">{it.boq_item.group_name}</p>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-600">
                          {fmtQty(it.contracted_quantity)} {unit}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-500">
                          {fmtQty(it.previous_quantity)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-semibold text-emerald-700">
                          +{fmtQty(it.period_quantity)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-medium text-neutral-900">
                          {fmtQty(it.cumulative_quantity)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-700">
                          {fmtPct(it.progress_percent)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-600">
                          {formatContractMoney(it.unit_price, payment.currency)}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 text-right tabular-nums whitespace-nowrap font-semibold text-neutral-950">
                          {formatContractMoney(it.period_amount, payment.currency)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-neutral-200 bg-neutral-50/80 text-xs font-semibold text-neutral-950">
                    <td colSpan={9} className="py-2.5 pl-3 pr-2 text-right">
                      Bu Dönem Toplamı (KDV Hariç)
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-right tabular-nums whitespace-nowrap">
                      {formatContractMoney(payment.period_amount, payment.currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Signature Blocks */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-neutral-200 text-center text-xs">
            {['Kontrol Mühendisi', 'Şantiye Şefi', 'Proje Müdürü', 'Taşeron Firma Onayı'].map(
              (role) => (
                <div key={role} className="space-y-8">
                  <p className="font-semibold text-neutral-700">{role}</p>
                  <div className="border-t border-dashed border-neutral-300 pt-1.5 text-[11px] text-neutral-400">
                    Ad Soyad / İmza
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
