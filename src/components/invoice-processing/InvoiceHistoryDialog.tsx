'use client'

import { useState } from 'react'
import { History, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { quietButtonClass } from './surface'
import type { InvoiceScanListItem } from './types'

const STATUS_META: Record<InvoiceScanListItem['status'], { label: string; className: string }> = {
  reading: { label: 'Okunuyor', className: 'bg-sky-50 text-sky-700' },
  scanned: { label: 'Okundu', className: 'bg-neutral-100 text-neutral-600' },
  sent: { label: 'Gönderildi', className: 'bg-emerald-50 text-emerald-700' },
  failed: { label: 'Gönderilemedi', className: 'bg-red-50 text-red-700' },
}

function money(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

interface InvoiceHistoryDialogProps {
  onOpen: (id: string) => Promise<void>
}

export function InvoiceHistoryDialog({ onOpen }: InvoiceHistoryDialogProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [scans, setScans] = useState<InvoiceScanListItem[]>([])
  const [error, setError] = useState<string | null>(null)

  const loadHistory = () => {
    setOpen(true)
    setLoading(true)
    setError(null)
    void fetch('/api/linasoft/invoice-history')
      .then(async (response) => {
        const payload = await response.json().catch(() => null)
        if (!response.ok) throw new Error(payload?.error || 'Geçmiş alınamadı.')
        setScans(payload.scans || [])
      })
      .catch((reason) => {
        setError(reason instanceof Error ? reason.message : 'Geçmiş alınamadı.')
      })
      .finally(() => setLoading(false))
  }

  const choose = async (scan: InvoiceScanListItem) => {
    if (scan.status === 'reading') return
    setOpeningId(scan.id)
    setError(null)
    try {
      await onOpen(scan.id)
      setOpen(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Fatura açılamadı.')
    } finally {
      setOpeningId(null)
    }
  }

  return (
    <>
      <Button onClick={loadHistory} className={`${quietButtonClass} shrink-0 gap-1.5`}>
        <History className="h-3.5 w-3.5" />
        Geçmiş
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-hidden rounded-[28px] border-0 bg-white shadow-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold tracking-tight">Geçmiş faturalar</DialogTitle>
            <DialogDescription className="text-neutral-500">Seçtiğiniz fatura bu ekranda açılır.</DialogDescription>
          </DialogHeader>
          {error && <p className="text-sm text-neutral-950">{error}</p>}
          <div className="max-h-[60vh] overflow-y-auto">
            {loading && (
              <div className="flex justify-center p-8">
                <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
              </div>
            )}
            {!loading && scans.length === 0 && <p className="px-1 py-6 text-sm text-neutral-500">Henüz okunmuş fatura yok.</p>}
            {scans.map((scan) => {
              const st = STATUS_META[scan.status]
              return (
                <button
                  key={scan.id}
                  type="button"
                  disabled={scan.status === 'reading' || openingId === scan.id}
                  onClick={() => void choose(scan)}
                  className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-neutral-50 disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-neutral-900">
                      {scan.supplier_name || 'Tedarikçi okunamadı'}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-400">
                      <span>{scan.invoice_no || 'No yok'}</span>
                      <span>·</span>
                      <span>{scan.invoice_date || scan.created_at.slice(0, 10)}</span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${st.className}`}>
                        {st.label}
                        {scan.linasoft_fis_no ? ` #${scan.linasoft_fis_no}` : ''}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-medium tabular-nums text-neutral-900">{money(scan.grand_total)}</span>
                </button>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
