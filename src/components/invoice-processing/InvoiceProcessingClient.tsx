'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, FileImage, Loader2, RotateCcw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/loading'
import { panelClass, primaryButtonClass, quietButtonClass } from './surface'
import { useToast } from '@/components/ui/toast'
import { useCurrentProfile } from '@/lib/auth/current-profile'
import { createClient } from '@/lib/supabase/client'
import { uploadableInvoiceImage } from '@/lib/invoiceUpload/shrink'
import { InvoicePhoneLink } from './InvoicePhoneLink'
import { resolveInvoiceCurrency } from '@/lib/linasoft/invoice-currency'
import { parseInvoiceDocNo } from '@/lib/linasoft/invoice-doc-no'
import { invoiceStatement, type PriceBasis } from '@/lib/linasoft/invoice-math'
import { InvoiceHistoryDialog } from './InvoiceHistoryDialog'
import { InvoiceReviewForm, type InvoiceHeaderState } from './InvoiceReviewForm'
import {
  CURRENCY_OPTIONS,
  type DraftLine,
  type InvoiceMetaResponse,
  type LinasoftCariListItem,
  type LinasoftStokItem,
  type MatchedInvoice,
  type ScanApiResponse,
} from './types'

const FIRMA_ID = 1
const ALLOWED_ROLES = ['admin', 'purchasing_officer']

function currencyId(invoice: MatchedInvoice['invoice']): number {
  const code = resolveInvoiceCurrency(invoice)
  return CURRENCY_OPTIONS.find((item) => item.code === code)?.id ?? 1
}

function emptyHeader(): InvoiceHeaderState {
  return {
    printedSupplierName: '',
    cariKartId: null,
    cariUnvani: '',
    invoiceNo: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    paraCinsiId: 1,
    projeId: null,
    faturaSubeId: null,
    stokDepoId: null,
    aciklama: '',
  }
}

function toDraftLines(matched: MatchedInvoice): DraftLine[] {
  return matched.lines.map((line, index) => ({
    key: `${index}-${line.scanned.productCode || line.scanned.description}`,
    scanned: line.scanned,
    matchStatus: line.match.status,
    codeWarning: line.codeWarning,
    candidates: line.match.candidates,
    productName: line.scanned.description,
    stokId: line.match.product?.stokId ?? null,
    stokAdi: line.match.product?.adi ?? '',
    stokBirimId: line.match.product?.birimId ?? null,
    birimAdi: line.match.product?.birimAdi ?? '',
    quantity: line.scanned.quantity,
    unitPrice: line.scanned.unitPrice,
    discount: line.scanned.discounts[0] ?? 0,
    vatRate: line.scanned.vatRate,
  }))
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error((payload && payload.error) || 'İstek başarısız oldu.')
  }
  return payload as T
}

export function InvoiceProcessingClient() {
  const { data: profile, isLoading: profileLoading } = useCurrentProfile()
  const { showToast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [scanning, setScanning] = useState(false)
  const [scanResult, setScanResult] = useState<ScanApiResponse | null>(null)
  const [meta, setMeta] = useState<InvoiceMetaResponse | null>(null)
  const [header, setHeader] = useState<InvoiceHeaderState>(emptyHeader())
  const [lines, setLines] = useState<DraftLine[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submittedFisNo, setSubmittedFisNo] = useState<number | null>(null)
  const [submittedCreatedStocks, setSubmittedCreatedStocks] = useState<number>(0)
  const [isDragging, setIsDragging] = useState(false)
  const [priceBasis, setPriceBasis] = useState<PriceBasis>('exclusive')
  const [scanId, setScanId] = useState<string | null>(null)
  const [remoteScanning, setRemoteScanning] = useState(false)
  const [incomingScanId, setIncomingScanId] = useState<string | null>(null)
  const ownScanRef = useRef<string | null>(null)
  const reviewLockRef = useRef(false)
  const metaRef = useRef<InvoiceMetaResponse | null>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    reviewLockRef.current = Boolean(scanResult && submittedFisNo === null)
    metaRef.current = meta
  })

  useEffect(() => {
    if (!meta || meta.projeListesi) return
    let cancelled = false
    fetchJson<InvoiceMetaResponse>(`/api/linasoft/invoice-meta?firmaId=${FIRMA_ID}`)
      .then((next) => {
        if (!cancelled) setMeta(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meta])

  const reset = () => {
    setScanResult(null)
    setMeta(null)
    setHeader(emptyHeader())
    setLines([])
    setSubmitError(null)
    setSubmittedFisNo(null)
    setSubmittedCreatedStocks(0)
    setPriceBasis('exclusive')
    setScanId(null)
    setRemoteScanning(false)
    setIncomingScanId(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleFile = useCallback(
    async (file: File) => {
      setScanning(true)
      setSubmittedFisNo(null)
      try {
        const image = await uploadableInvoiceImage(file)
        const localId = crypto.randomUUID()
        ownScanRef.current = localId
        const form = new FormData()
        form.append('image', image, 'fatura.jpg')
        form.append('firmaId', String(FIRMA_ID))
        form.append('scanId', localId)

        const [scan, metaResponse] = await Promise.all([
          fetchJson<ScanApiResponse>('/api/linasoft/invoice-scan', { method: 'POST', body: form }),
          fetchJson<InvoiceMetaResponse>(`/api/linasoft/invoice-meta?firmaId=${FIRMA_ID}`),
        ])

        setScanResult(scan)
        setMeta(metaResponse)
        setPriceBasis(scan.priceBasis || 'exclusive')
        setScanId(scan.scanId)
        setLines(toDraftLines(scan.matched))
        setHeader({
          ...emptyHeader(),
          printedSupplierName: scan.matched.invoice.supplierName,
          cariKartId: scan.matched.supplier?.cariKartId ?? null,
          cariUnvani: scan.matched.supplier?.cariUnvani ?? scan.matched.invoice.supplierName,
          invoiceNo: scan.matched.invoice.invoiceNo,
          invoiceDate: scan.matched.invoice.invoiceDate || new Date().toISOString().slice(0, 10),
          dueDate: scan.matched.invoice.dueDate,
          paraCinsiId: currencyId(scan.matched.invoice),
          faturaSubeId: metaResponse.faturaSubeListesi[0]?.faturaSubeId ?? null,
          stokDepoId: metaResponse.depoListesi[0]?.depoId ?? null,
        })
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Fatura okunamadı.', 'error')
      } finally {
        setScanning(false)
      }
    },
    [showToast]
  )

  const onFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) void handleFile(file)
    event.target.value = ''
  }

  const onDropFile = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (scanning || remoteScanning) return
    const file = event.dataTransfer.files?.[0]
    if (file && file.type.startsWith('image/')) void handleFile(file)
  }

  const openRemoteScan = useCallback(async (id: string) => {
    const [detail, metaResponse] = await Promise.all([
      fetchJson<{ scan: { id: string; price_basis: PriceBasis; snapshot: { matched?: MatchedInvoice; models?: string[] } | null } }>(
        `/api/linasoft/invoice-history?id=${id}`
      ),
      metaRef.current
        ? Promise.resolve(metaRef.current)
        : fetchJson<InvoiceMetaResponse>(`/api/linasoft/invoice-meta?firmaId=${FIRMA_ID}`),
    ])
    const matched = detail.scan.snapshot?.matched
    if (!matched?.invoice) throw new Error('Bu kaydın okunan satırları durmuyor.')
    setMeta(metaResponse)
    setScanResult({
      matched,
      priceBasis: detail.scan.price_basis || 'exclusive',
      scanId: detail.scan.id,
      models: detail.scan.snapshot?.models || [],
      corrected: 0,
      unresolved: 0,
      seconds: 0,
    })
    setPriceBasis(detail.scan.price_basis || 'exclusive')
    setScanId(detail.scan.id)
    setLines(toDraftLines(matched))
    setHeader({
      ...emptyHeader(),
      printedSupplierName: matched.invoice.supplierName,
      cariKartId: matched.supplier?.cariKartId ?? null,
      cariUnvani: matched.supplier?.cariUnvani ?? matched.invoice.supplierName,
      invoiceNo: matched.invoice.invoiceNo,
      invoiceDate: matched.invoice.invoiceDate || new Date().toISOString().slice(0, 10),
      dueDate: matched.invoice.dueDate,
      paraCinsiId: currencyId(matched.invoice),
      faturaSubeId: metaResponse.faturaSubeListesi[0]?.faturaSubeId ?? null,
      stokDepoId: metaResponse.depoListesi[0]?.depoId ?? null,
    })
    setSubmitError(null)
    setSubmittedFisNo(null)
    setSubmittedCreatedStocks(0)
    setRemoteScanning(false)
    setIncomingScanId(null)
  }, [])

  const liveUserId = profile?.userId
  useEffect(() => {
    if (!liveUserId) return
    const supabase = createClient()
    const channel = supabase
      .channel(`invoice-live-${liveUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'linasoft_invoice_scans',
          filter: `created_by=eq.${liveUserId}`,
        },
        (payload) => {
          const row = payload.new as { id?: string; status?: string; error_message?: string | null }
          if (!row?.id || row.id === ownScanRef.current) return
          if (row.status === 'reading') {
            if (reviewLockRef.current) setIncomingScanId(row.id)
            else setRemoteScanning(true)
            return
          }
          if (row.status === 'failed') {
            setRemoteScanning(false)
            showToast(row.error_message || 'Telefondaki fatura okunamadı.', 'error')
            return
          }
          if (row.status === 'scanned') {
            if (reviewLockRef.current) {
              setRemoteScanning(false)
              setIncomingScanId(row.id)
              return
            }
            void openRemoteScan(row.id).catch(() => {
              showToast('Telefondaki fatura açılamadı.', 'error')
            })
          }
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [liveUserId, openRemoteScan, showToast])

  const searchSuppliers = useCallback(async (query: string): Promise<LinasoftCariListItem[]> => {
    const data = await fetchJson<{ results: LinasoftCariListItem[] }>(
      `/api/linasoft/invoice-search?type=supplier&q=${encodeURIComponent(query)}&firmaId=${FIRMA_ID}`
    )
    return data.results
  }, [])

  const searchProducts = useCallback(async (query: string): Promise<LinasoftStokItem[]> => {
    const data = await fetchJson<{ results: LinasoftStokItem[] }>(
      `/api/linasoft/invoice-search?type=product&q=${encodeURIComponent(query)}&firmaId=${FIRMA_ID}`
    )
    return data.results
  }, [])

  const handleSubmit = async () => {
    if (!meta || !scanResult) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const payloadLines = lines.map((line) => {
        const kdv = meta.kdvListesi.find((rate) => rate.oran === line.vatRate)
        return {
          stokId: line.stokId,
          stokAdi: line.productName || line.stokAdi,
          scannedDescription: line.scanned.description,
          productCode: line.scanned.productCode,
          stokBirimId: line.stokBirimId,
          birimAdi: line.birimAdi,
          miktar: line.quantity,
          fiyat: line.unitPrice,
          discounts: line.discount > 0 ? [line.discount] : [],
          kdvId: kdv?.kdvId ?? 0,
          aciklama: (line.productName || line.scanned.description).slice(0, 100),
        }
      })

      const amountInputs = lines.map((line) => ({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discounts: line.discount > 0 ? [line.discount] : [],
        vatRate: line.vatRate,
      }))
      const printed = scanResult.matched.invoice.totals
      const linesUntouched =
        lines.length === scanResult.matched.invoice.lines.length &&
        lines.every((line) => {
          const scannedDiscount = line.scanned.discounts[0] ?? 0
          return (
            line.quantity === line.scanned.quantity &&
            line.unitPrice === line.scanned.unitPrice &&
            line.discount === scannedDiscount &&
            line.vatRate === line.scanned.vatRate
          )
        })
      const expectedTotal = invoiceStatement(amountInputs, priceBasis, linesUntouched ? printed : undefined).grand

      const parsedDocNo = parseInvoiceDocNo(header.invoiceNo)
      const result = await fetchJson<{ ok: true; fisNo: number | null; createdStockCount?: number }>('/api/linasoft/invoice-submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firmaId: FIRMA_ID,
          cariKartId: header.cariKartId,
          cariUnvani: header.cariUnvani,
          projeId: header.projeId,
          faturaSubeId: header.faturaSubeId,
          stokDepoId: header.stokDepoId,
          paraCinsiId: header.paraCinsiId,
          faturaTarihi: header.invoiceDate,
          vadeTarihi: header.dueDate || header.invoiceDate,
          aciklama: header.aciklama || header.printedSupplierName || scanResult.matched.invoice.invoiceNo,
          invoiceNo: header.invoiceNo,
          evrakSeri: parsedDocNo.evrakSeri,
          evrakNo: parsedDocNo.evrakNo ?? 0,
          lines: payloadLines,
          expectedTotal,
          printedTotals: linesUntouched ? printed : undefined,
          priceBasis,
          scanId,
        }),
      })

      const createdCount = result.createdStockCount || 0
      setSubmittedFisNo(result.fisNo)
      setSubmittedCreatedStocks(createdCount)
      showToast(
        createdCount > 0
          ? `Fatura Linasoft'a gönderildi (${createdCount} yeni stok kartı oluşturuldu).`
          : 'Fatura Linasoft\'a gönderildi.',
        'success'
      )
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Linasoft\'a gönderilemedi.')
    } finally {
      setSubmitting(false)
    }
  }

  if (profileLoading) return <Loading />

  if (!profile || !ALLOWED_ROLES.includes(profile.role)) {
    return <div className={`${panelClass} text-center text-sm text-neutral-500`}>Bu sayfaya erişim yetkiniz yok.</div>
  }

  const currentStep = submittedFisNo !== null ? 3 : scanResult ? 2 : 1

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Fatura İşleme</h1>
          <p className="mt-1 max-w-xl text-sm text-neutral-500">
            Alış faturasını okutun, kalemleri doğrulayın ve doğrudan Linasoft&apos;a aktarın.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-1.5 rounded-xl border border-neutral-200/80 bg-white px-3 py-1.5 text-xs sm:flex">
            {[
              { step: 1, label: 'Yükle' },
              { step: 2, label: 'Kontrol et' },
              { step: 3, label: 'Gönderildi' },
            ].map((item, idx) => (
              <span key={item.step} className="inline-flex items-center gap-1.5">
                {idx > 0 && <span className="text-neutral-300">/</span>}
                <span
                  className={
                    currentStep === item.step
                      ? 'font-medium text-emerald-700'
                      : currentStep > item.step
                        ? 'text-neutral-600'
                        : 'text-neutral-400'
                  }
                >
                  {item.step}. {item.label}
                </span>
              </span>
            ))}
          </div>
          <InvoiceHistoryDialog
            onOpen={async (id) => {
              ownScanRef.current = id
              await openRemoteScan(id)
            }}
          />
        </div>
      </div>
      {incomingScanId && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-neutral-950 px-4 py-3 text-sm text-white">
          <span>Telefondan yeni bir fatura geldi.</span>
          <Button size="sm" onClick={() => void openRemoteScan(incomingScanId)} className={quietButtonClass}>
            İncele
          </Button>
        </div>
      )}

      {!scanResult && (
        <div
          onDragOver={(event) => {
            event.preventDefault()
            if (!isDragging) setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDropFile}
          className={`${panelClass} py-14 transition-colors ${
            isDragging ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/20' : ''
          }`}
        >
          <div className="flex flex-col items-center justify-center text-center">
            {scanning || remoteScanning ? (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                </div>
                <p className="mt-4 text-base font-medium text-neutral-950">
                  {remoteScanning ? 'Telefondaki fatura okunuyor…' : 'Fatura okunuyor ve eşleştiriliyor…'}
                </p>
                <p className="mt-1 text-xs text-neutral-500">Kalemler, cari ve stok kartları otomatik hazırlanıyor.</p>
              </>
            ) : (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100">
                  <FileImage className="h-5 w-5 text-neutral-700" />
                </div>
                <p className="mt-4 text-base font-medium text-neutral-950">Alış faturası fotoğrafı yükleyin</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-neutral-500">
                  Fotoğrafı buraya sürükleyip bırakın, bilgisayardan seçin veya kamera ile çekin.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <Button onClick={() => fileInputRef.current?.click()} className={`${primaryButtonClass} gap-2`}>
                    <Upload className="h-4 w-4" />
                    Fotoğraf seç
                  </Button>
                  <Button onClick={() => cameraInputRef.current?.click()} className={`${quietButtonClass} h-10 gap-2`}>
                    <Camera className="h-4 w-4" />
                    Kamerayla çek
                  </Button>
                </div>
                <InvoicePhoneLink />
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onFileSelected}
              disabled={scanning}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={onFileSelected}
              disabled={scanning}
            />
          </div>
        </div>
      )}

      {scanResult && meta && submittedFisNo === null && (
        <>
          <div className="flex items-center justify-between">
            <p className="text-xs text-neutral-400">
              {scanResult.seconds > 0 ? `${scanResult.seconds} sn` : 'Kayıtlı okuma'}
            </p>
            <Button onClick={reset} className={`${quietButtonClass} gap-1.5`}>
              <RotateCcw className="h-3.5 w-3.5" />
              Yeni fatura
            </Button>
          </div>
          <InvoiceReviewForm
            matched={scanResult.matched}
            meta={meta}
            header={header}
            onHeaderChange={setHeader}
            lines={lines}
            priceBasis={priceBasis}
            onPriceBasisChange={setPriceBasis}
            onLinesChange={setLines}
            onSearchSuppliers={searchSuppliers}
            onSearchProducts={searchProducts}
            onSubmit={handleSubmit}
            submitting={submitting}
            submitError={submitError}
          />
        </>
      )}

      {submittedFisNo !== null && (
        <div className={`${panelClass} flex flex-col items-center py-16 text-center`}>
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50">
            <CheckCircle2 className="h-7 w-7 text-emerald-600" />
          </div>
          <p className="mt-5 text-base font-medium text-neutral-950">
            Fatura Linasoft&apos;a gönderildi{submittedFisNo ? ` · fiş ${submittedFisNo}` : ''}
          </p>
          {submittedCreatedStocks > 0 && (
            <p className="mt-1 text-sm text-neutral-500">
              {submittedCreatedStocks} yeni stok kartı Linasoft&apos;ta oluşturuldu.
            </p>
          )}
          <Button onClick={reset} className={`${primaryButtonClass} mt-6 gap-2`}>
            <Upload className="h-4 w-4" />
            Yeni fatura işle
          </Button>
        </div>
      )}
    </div>
  )
}
