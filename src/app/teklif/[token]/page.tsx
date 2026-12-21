'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileUp,
  Gavel,
  KeyRound,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react'
import {
  TENDER_CURRENCIES,
  formatFileSize,
  formatTenderCurrency,
  type TenderCurrency,
  type TenderFileAttachment,
  type TenderPhotoAttachment,
} from '@/types/tender'

interface PublicTenderItem {
  id: string
  product_name: string
  category_label?: string | null
  brand_preference?: string | null
  quantity: number
  unit: string
  technical_specs?: string | null
  spec_files: TenderFileAttachment[]
  photos: TenderPhotoAttachment[]
}

interface PublicTenderPayload {
  tender_number: string
  title: string
  description?: string | null
  site_name?: string | null
  target_delivery_date?: string | null
  currency: TenderCurrency
  items: PublicTenderItem[]
}

const MAX_FILES = 5
const MAX_FILE_MB = 15

export default function ExternalSupplierQuotePage() {
  const params = useParams<{ token: string }>()
  const token = params?.token || ''

  const [loading, setLoading] = useState(true)
  const [fatalError, setFatalError] = useState<string | null>(null)

  // PIN gate
  const [requiresPin, setRequiresPin] = useState(false)
  const [pinSummary, setPinSummary] = useState<{
    tender_number: string
    title: string
    expires_at: string
  } | null>(null)
  const [pinInput, setPinInput] = useState('')
  const [verifiedPin, setVerifiedPin] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [verifyingPin, setVerifyingPin] = useState(false)

  // Loaded tender
  const [tender, setTender] = useState<PublicTenderPayload | null>(null)
  const [expiresAt, setExpiresAt] = useState<string | null>(null)

  // Quote Form
  const [supplierName, setSupplierName] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [unitPriceMap, setUnitPriceMap] = useState<Record<string, string>>({})
  const [totalAmount, setTotalAmount] = useState('')
  const [currency, setCurrency] = useState<TenderCurrency>('TRY')
  const [vatIncluded, setVatIncluded] = useState(false)
  const [deliveryTime, setDeliveryTime] = useState('')
  const [paymentTerms, setPaymentTerms] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [notes, setNotes] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [honeypot, setHoneypot] = useState('')

  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    referenceId: string
    submittedAt: string
  } | null>(null)

  const [lightbox, setLightbox] = useState<{
    photos: TenderPhotoAttachment[]
    index: number
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadInvite = useCallback(
    async (pinToUse?: string) => {
      if (!token) {
        setFatalError('Geçersiz bağlantı')
        setLoading(false)
        return
      }

      try {
        const headers: HeadersInit = {}
        if (pinToUse) headers['x-invite-pin'] = pinToUse

        const res = await fetch(`/api/public/tender-invite/${encodeURIComponent(token)}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        })
        const data = await res.json().catch(() => ({}))

        if (!res.ok) {
          if (res.status === 403 && data?.requiresPin) {
            setPinError(data.error || 'Erişim kodu hatalı')
            setVerifyingPin(false)
            return
          }
          setFatalError(data?.error || 'Bu teklif bağlantısı kullanılamıyor')
          setLoading(false)
          setVerifyingPin(false)
          return
        }

        if (data?.requiresPin) {
          setRequiresPin(true)
          setPinSummary(data.tenderSummary || null)
          setLoading(false)
          setVerifyingPin(false)
          return
        }

        setRequiresPin(false)
        setPinError(null)
        if (pinToUse) setVerifiedPin(pinToUse)
        setTender(data.tender)
        setCurrency(data.tender?.currency || 'TRY')
        setExpiresAt(data.invite?.expires_at || null)
        setLoading(false)
        setVerifyingPin(false)
      } catch {
        setFatalError('Bağlantı yüklenirken bir ağ hatası oluştu')
        setLoading(false)
        setVerifyingPin(false)
      }
    },
    [token]
  )

  useEffect(() => {
    void loadInvite()
  }, [loadInvite])

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pinInput.trim()) {
      setPinError('Lütfen erişim kodunu girin')
      return
    }
    setPinError(null)
    setVerifyingPin(true)
    await loadInvite(pinInput.trim())
  }

  const computedItemsSummary = useMemo(() => {
    if (!tender) return { rows: [], sum: 0 }
    const rows: Array<{
      item_id: string
      product_name: string
      quantity: number
      unit: string
      unit_price: number
      line_total: number
    }> = []
    let sum = 0
    for (const item of tender.items) {
      const raw = unitPriceMap[item.id]?.trim()
      if (!raw) continue
      const unitPrice = parseFloat(raw.replace(',', '.'))
      if (Number.isFinite(unitPrice) && unitPrice >= 0) {
        const lineTotal = Number((unitPrice * item.quantity).toFixed(2))
        sum += lineTotal
        rows.push({
          item_id: item.id,
          product_name: item.product_name,
          quantity: item.quantity,
          unit: item.unit,
          unit_price: unitPrice,
          line_total: lineTotal,
        })
      }
    }
    return { rows, sum: Number(sum.toFixed(2)) }
  }, [tender, unitPriceMap])

  const handleUnitPriceChange = (itemId: string, val: string) => {
    const nextMap = { ...unitPriceMap, [itemId]: val }
    setUnitPriceMap(nextMap)

    if (!tender) return
    let sum = 0
    let hasAny = false
    for (const item of tender.items) {
      const raw = nextMap[item.id]?.trim()
      if (!raw) continue
      const parsed = parseFloat(raw.replace(',', '.'))
      if (Number.isFinite(parsed) && parsed >= 0) {
        hasAny = true
        sum += parsed * item.quantity
      }
    }
    if (hasAny) {
      setTotalAmount(String(Number(sum.toFixed(2))))
    }
  }

  const handleAddFiles = (incoming: FileList | File[]) => {
    setFormError(null)
    const list = Array.from(incoming)
    const next = [...files]
    for (const file of list) {
      if (next.length >= MAX_FILES) {
        setFormError(`En fazla ${MAX_FILES} dosya yükleyebilirsiniz`)
        break
      }
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        setFormError(`${file.name} çok büyük (maks. ${MAX_FILE_MB} MB)`)
        continue
      }
      next.push(file)
    }
    setFiles(next)
  }

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !tender) return

    setFormError(null)

    if (!supplierName.trim() || supplierName.trim().length < 2) {
      setFormError('Lütfen firma adınızı girin')
      return
    }

    const parsedTotal = parseFloat(totalAmount.replace(',', '.'))
    if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
      setFormError('Lütfen geçerli bir toplam teklif tutarı girin')
      return
    }

    setSubmitting(true)

    try {
      const fd = new FormData()
      fd.append('supplier_name', supplierName.trim())
      if (contactPerson.trim()) fd.append('contact_person', contactPerson.trim())
      if (contactPhone.trim()) fd.append('contact_phone', contactPhone.trim())
      if (contactEmail.trim()) fd.append('contact_email', contactEmail.trim())
      fd.append('total_amount', String(parsedTotal))
      fd.append('currency', currency)
      fd.append('vat_included', String(vatIncluded))
      if (deliveryTime.trim()) fd.append('delivery_time', deliveryTime.trim())
      if (paymentTerms.trim()) fd.append('payment_terms', paymentTerms.trim())
      if (validUntil) fd.append('valid_until', validUntil)
      if (notes.trim()) fd.append('notes', notes.trim())
      if (verifiedPin) fd.append('pin', verifiedPin)
      fd.append('website', honeypot)
      fd.append('item_prices', JSON.stringify(computedItemsSummary.rows))

      for (const file of files) {
        fd.append('files', file)
      }

      const res = await fetch(`/api/public/tender-invite/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: fd,
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setFormError(data?.error || 'Teklif gönderilemedi. Lütfen tekrar deneyin.')
        setSubmitting(false)
        return
      }

      setSubmittedReceipt({
        referenceId: data.referenceId || 'ALINDI',
        submittedAt: data.submittedAt || new Date().toISOString(),
      })
    } catch {
      setFormError('Ağ hatası oluştu. Lütfen internet bağlantınızı kontrol edip tekrar deneyin.')
    } finally {
      setSubmitting(false)
    }
  }

  // 1. Loading
  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex flex-col items-center justify-center p-6">
        <Loader2 className="h-7 w-7 animate-spin text-neutral-900" />
        <p className="mt-3 text-sm text-neutral-500">İhale bilgileri yükleniyor...</p>
      </div>
    )
  }

  // 2. Invalid / Expired / Revoked
  if (fatalError) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-neutral-200/90 bg-white p-8 text-center shadow-sm space-y-4">
          <div className="h-12 w-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-neutral-950">
            Bağlantı Kullanılamıyor
          </h1>
          <p className="text-sm text-neutral-500 leading-relaxed">{fatalError}</p>
          <p className="text-xs text-neutral-400 pt-2">
            Yeni bir teklif bağlantısı için lütfen satın alma sorumlusu ile iletişime geçin.
          </p>
        </div>
      </div>
    )
  }

  // 3. PIN Gate
  if (requiresPin) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-neutral-200/90 bg-white p-7 shadow-sm space-y-6">
          <div className="text-center space-y-2.5">
            <div className="h-12 w-12 rounded-2xl bg-neutral-950 text-white flex items-center justify-center mx-auto">
              <Lock className="h-5 w-5 text-[#00E676]" />
            </div>
            {pinSummary?.tender_number && (
              <span className="inline-block font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-neutral-100 text-neutral-800">
                {pinSummary.tender_number}
              </span>
            )}
            <h1 className="text-lg font-semibold text-neutral-950">
              {pinSummary?.title || 'Güvenli Teklif Portalı'}
            </h1>
            <p className="text-xs text-neutral-500">
              İhale dokümanlarını görüntülemek ve teklif vermek için size paylaşılan erişim kodunu girin.
            </p>
          </div>

          <form onSubmit={handlePinSubmit} className="space-y-4">
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Erişim Kodu (PIN)
              </Label>
              <div className="relative mt-1.5">
                <KeyRound className="h-4 w-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="6 haneli kod"
                  className="pl-10 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-center text-base tracking-[0.25em] font-semibold placeholder:tracking-normal placeholder:font-light placeholder:text-neutral-400/80"
                  autoFocus
                />
              </div>
              {pinError && (
                <p className="mt-2 text-xs text-rose-600 font-medium">{pinError}</p>
              )}
            </div>

            <Button
              type="submit"
              disabled={verifyingPin || !pinInput.trim()}
              className="w-full h-11 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white gap-2"
            >
              {verifyingPin ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#00E676]" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-[#00E676]" />
              )}
              Doğrula ve Devam Et
            </Button>
          </form>
        </div>
      </div>
    )
  }

  // 4. Submitted Receipt
  if (submittedReceipt && tender) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-3xl border border-neutral-200/90 bg-white p-8 text-center shadow-sm space-y-5">
          <div className="h-14 w-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200/80">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold text-neutral-950">
              Teklifiniz Başarıyla Alındı
            </h1>
            <p className="text-sm text-neutral-500">
              <span className="font-semibold text-neutral-800">{tender.tender_number}</span>{' '}
              numaralı ihale için teklifiniz satın alma birimine güvenli şekilde iletildi.
            </p>
          </div>

          <div className="rounded-2xl bg-neutral-50 border border-neutral-200/80 p-4 text-xs space-y-2 text-left">
            <div className="flex justify-between">
              <span className="text-neutral-500">Referans Kodu</span>
              <span className="font-mono font-semibold text-neutral-950">
                #{submittedReceipt.referenceId}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Firma</span>
              <span className="font-semibold text-neutral-900">{supplierName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Toplam Tutar</span>
              <span className="font-semibold text-neutral-900">
                {formatTenderCurrency(parseFloat(totalAmount.replace(',', '.')), currency)}{' '}
                ({vatIncluded ? 'KDV Dahil' : '+ KDV'})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Gönderim Zamanı</span>
              <span className="text-neutral-700">
                {new Date(submittedReceipt.submittedAt).toLocaleString('tr-TR')}
              </span>
            </div>
          </div>

          <p className="text-xs text-neutral-400">
            Bu sayfayı güvenle kapatabilirsiniz.
          </p>
        </div>
      </div>
    )
  }

  if (!tender) return null

  return (
    <div className="min-h-screen bg-[#fafafa] text-neutral-950">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-neutral-200/80 bg-white/85 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-neutral-950 text-white flex items-center justify-center">
              <Gavel className="h-4 w-4 text-[#00E676]" />
            </div>
            <div>
              <p className="text-sm font-semibold text-neutral-950 leading-none">
                İhale Teklif Portalı
              </p>
              <p className="text-[11px] text-neutral-500 mt-1 font-mono">
                {tender.tender_number}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-medium">
              <ShieldCheck className="h-3.5 w-3.5" />
              Güvenli Bağlantı
            </span>
            {expiresAt && (
              <span className="hidden sm:inline-flex items-center gap-1 text-neutral-500">
                <Clock className="h-3.5 w-3.5 text-neutral-400" />
                Son geçerlilik: {new Date(expiresAt).toLocaleDateString('tr-TR')}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* 1. İhale Özeti */}
        <section className="rounded-3xl border border-neutral-200/90 bg-white p-6 sm:p-7 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-neutral-950 text-white">
              {tender.tender_number}
            </span>
            {tender.site_name && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-100 text-xs font-medium text-neutral-700">
                <Building2 className="h-3.5 w-3.5 text-neutral-500" />
                {tender.site_name}
              </span>
            )}
            {tender.target_delivery_date && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-100 text-xs font-medium text-neutral-700">
                <Calendar className="h-3.5 w-3.5 text-neutral-500" />
                Hedef Termin: {new Date(tender.target_delivery_date).toLocaleDateString('tr-TR')}
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl font-semibold text-neutral-950 tracking-tight">
            {tender.title}
          </h1>

          {tender.description && (
            <p className="text-sm text-neutral-600 whitespace-pre-line leading-relaxed">
              {tender.description}
            </p>
          )}
        </section>

        {/* 2. Talep Edilen Ürünler, Teknik Şartnameler & Fotoğraflar */}
        <section className="space-y-3.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 px-1">
            Talep Edilen Ürünler & Teknik Şartnameler ({tender.items.length})
          </h2>

          <div className="space-y-4">
            {tender.items.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-2xl border border-neutral-200/90 bg-white overflow-hidden shadow-2xs"
              >
                <div className="px-5 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-7 w-7 rounded-lg bg-neutral-950 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-neutral-950">
                          {item.product_name}
                        </h3>
                        {item.category_label && (
                          <span className="px-2 py-0.5 rounded-md bg-neutral-100 text-[11px] font-medium text-neutral-600">
                            {item.category_label}
                          </span>
                        )}
                      </div>
                      {item.brand_preference && (
                        <p className="text-xs text-neutral-500 mt-0.5">
                          Marka / Model Tercihi:{' '}
                          <span className="font-medium text-neutral-700">
                            {item.brand_preference}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-neutral-100 text-neutral-900 text-xs font-semibold">
                    {item.quantity} {item.unit}
                  </span>
                </div>

                <div className="p-5 space-y-4">
                  {item.technical_specs && (
                    <div className="rounded-xl bg-neutral-50/80 border border-neutral-200/70 p-3.5 text-sm text-neutral-700 whitespace-pre-line leading-relaxed">
                      {item.technical_specs}
                    </div>
                  )}

                  {item.spec_files && item.spec_files.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                        Teknik Şartname Dosyaları
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {item.spec_files.map((file, fIdx) => (
                          <a
                            key={fIdx}
                            href={file.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-white hover:border-neutral-950 transition-all"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FileText className="h-4 w-4 text-emerald-700 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-neutral-900 truncate">
                                  {file.name}
                                </p>
                                <p className="text-[11px] text-neutral-400">
                                  {formatFileSize(file.size)}
                                </p>
                              </div>
                            </div>
                            <ExternalLink className="h-3.5 w-3.5 text-neutral-400 group-hover:text-neutral-950 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {item.photos && item.photos.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                        Referans Fotoğraflar
                      </p>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                        {item.photos.map((photo, pIdx) => (
                          <button
                            key={pIdx}
                            type="button"
                            onClick={() => setLightbox({ photos: item.photos, index: pIdx })}
                            className="group relative aspect-square rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100"
                          >
                            <img
                              src={photo.url}
                              alt={photo.name}
                              className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                            />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                              <ZoomIn className="h-5 w-5 text-white opacity-0 group-hover:opacity-100" />
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Teklif Formu */}
        <section className="rounded-3xl border border-neutral-200/90 bg-white p-6 sm:p-7 shadow-2xs">
          <div className="pb-5 border-b border-neutral-100">
            <h2 className="text-lg font-semibold text-neutral-950">
              Fiyat Teklifinizi Gönderin
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Bilgileriniz doğrudan satın alma birimine iletilir ve diğer tedarikçilerle paylaşılmaz.
            </p>
          </div>

          <form onSubmit={handleSubmitQuote} className="pt-5 space-y-6">
            {/* Bot honeypot (gizli) */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              className="hidden"
              aria-hidden="true"
            />

            {/* Firma & İletişim */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Firma Ünvanı / Adı <span className="text-rose-500">*</span>
                </Label>
                <Input
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Örn: ABC Mühendislik ve Yapı Malzemeleri A.Ş."
                  className="mt-1.5 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm font-medium placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-neutral-600">Yetkili Ad Soyad</Label>
                <Input
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Ad Soyad"
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-medium text-neutral-600">Telefon</Label>
                  <Input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="05xx xxx xx xx"
                    className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-neutral-600">E-posta</Label>
                  <Input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="teklif@firma.com"
                    className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                  />
                </div>
              </div>
            </div>

            {/* Kalem Bazlı Fiyatlandırma */}
            {tender.items.length > 0 && (
              <div className="space-y-2.5 pt-4 border-t border-neutral-100">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                    Kalem Bazlı Birim Fiyatlar (Opsiyonel)
                  </Label>
                  {computedItemsSummary.rows.length > 0 && (
                    <span className="text-xs font-semibold text-emerald-700">
                      Toplam: {formatTenderCurrency(computedItemsSummary.sum, currency)}
                    </span>
                  )}
                </div>
                <div className="rounded-xl border border-neutral-200/80 divide-y divide-neutral-100 overflow-hidden">
                  {tender.items.map((item, idx) => {
                    const rawPrice = unitPriceMap[item.id] ?? ''
                    const parsed = parseFloat(rawPrice.replace(',', '.'))
                    const lineTotal =
                      Number.isFinite(parsed) && parsed >= 0 ? parsed * item.quantity : null
                    return (
                      <div
                        key={item.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-neutral-50/40"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-neutral-900">
                            {idx + 1}. {item.product_name}
                          </p>
                          <p className="text-[11px] text-neutral-500">
                            {item.quantity} {item.unit}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Input
                            type="number"
                            step="any"
                            min="0"
                            value={rawPrice}
                            onChange={(e) => handleUnitPriceChange(item.id, e.target.value)}
                            placeholder="Birim fiyat"
                            className="w-36 h-9 rounded-lg border-neutral-200 bg-white text-xs text-right no-scroll-number placeholder:font-light placeholder:text-neutral-400/80"
                          />
                          <span className="w-28 text-right text-xs font-semibold text-neutral-800">
                            {lineTotal != null
                              ? formatTenderCurrency(lineTotal, currency)
                              : '—'}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Toplam Tutar & KDV */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-neutral-100">
              <div className="sm:col-span-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Toplam Teklif Tutarı <span className="text-rose-500">*</span>
                </Label>
                <div className="mt-1.5 flex gap-2">
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-base font-semibold no-scroll-number placeholder:font-light placeholder:text-neutral-400/80"
                  />
                  <Select
                    value={currency}
                    onValueChange={(v) => setCurrency(v as TenderCurrency)}
                  >
                    <SelectTrigger className="w-28 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TENDER_CURRENCIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  KDV Durumu
                </Label>
                <div className="mt-1.5 grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-100 border border-neutral-200/70 h-11">
                  <button
                    type="button"
                    onClick={() => setVatIncluded(false)}
                    className={cn(
                      'rounded-lg text-xs font-semibold transition-all',
                      !vatIncluded ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-500'
                    )}
                  >
                    + KDV
                  </button>
                  <button
                    type="button"
                    onClick={() => setVatIncluded(true)}
                    className={cn(
                      'rounded-lg text-xs font-semibold transition-all',
                      vatIncluded ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-500'
                    )}
                  >
                    KDV Dahil
                  </button>
                </div>
              </div>
            </div>

            {/* Koşullar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <Label className="text-xs font-medium text-neutral-600">Teslim Süresi</Label>
                <Input
                  value={deliveryTime}
                  onChange={(e) => setDeliveryTime(e.target.value)}
                  placeholder="Örn: 15 iş günü"
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-neutral-600">Ödeme Koşulu</Label>
                <Input
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="Örn: %30 peşin, 30 gün vade"
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-neutral-600">Teklif Geçerlilik Tarihi</Label>
                <Input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm"
                />
              </div>
            </div>

            {/* Dosya Yükleme */}
            <div className="space-y-2.5 pt-4 border-t border-neutral-100">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Teklif Dosyaları (PDF, Excel, Proforma, Katalog)
                </Label>
                {files.length > 0 && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                    {files.length} / {MAX_FILES} dosya
                  </span>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDragging(false)
                  if (e.dataTransfer.files?.length) handleAddFiles(e.dataTransfer.files)
                }}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'group cursor-pointer rounded-xl border border-dashed p-5 transition-all flex items-center justify-between gap-4',
                  isDragging
                    ? 'border-[#00E676] bg-emerald-50/40'
                    : 'border-neutral-200 hover:border-neutral-400 bg-neutral-50/40 hover:bg-neutral-50'
                )}
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-white border border-neutral-200/80 flex items-center justify-center text-neutral-600 shadow-2xs">
                    <FileUp className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-neutral-900">
                      Kaşeli / imzalı teklif dosyanızı yükleyin
                    </p>
                    <p className="text-xs text-neutral-500">
                      PDF, XLSX, DOCX, PNG/JPG veya ZIP • En fazla {MAX_FILES} dosya, dosya başı maks. {MAX_FILE_MB} MB
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg text-xs shrink-0 pointer-events-none border-neutral-200"
                >
                  Dosya Seç
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.zip,.rar"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) handleAddFiles(e.target.files)
                    e.target.value = ''
                  }}
                />
              </div>

              {files.length > 0 && (
                <div className="space-y-1.5">
                  {files.map((file, idx) => {
                    const isSheet = /\.(xls|xlsx|csv)$/i.test(file.name)
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-neutral-50 border border-neutral-200/70"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isSheet ? (
                            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-neutral-600 shrink-0" />
                          )}
                          <span className="text-xs font-medium text-neutral-800 truncate">
                            {file.name}
                          </span>
                          <span className="text-[11px] text-neutral-400 shrink-0">
                            {formatFileSize(file.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-neutral-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Notlar */}
            <div>
              <Label className="text-xs font-medium text-neutral-600">
                Açıklama / Özel Koşullar (Opsiyonel)
              </Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Garanti süresi, nakliye, montaj dahil/hariç durumu veya teknik notlarınız..."
                rows={3}
                className="mt-1 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm resize-none placeholder:font-light placeholder:text-neutral-400/80"
              />
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs font-medium text-rose-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {formError}
              </div>
            )}

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-neutral-400">
                Gönderdiğiniz teklif otomatik olarak satın alma sistemine kaydedilir.
              </p>
              <Button
                type="submit"
                disabled={submitting}
                className="h-11 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-7 gap-2"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#00E676]" />
                    Gönderiliyor...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4 text-[#00E676]" />
                    Teklifi Gönder
                  </>
                )}
              </Button>
            </div>
          </form>
        </section>
      </main>

      {/* Lightbox */}
      {lightbox && (
        <Dialog open={Boolean(lightbox)} onOpenChange={() => setLightbox(null)}>
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-black/85 backdrop-blur-md"
            className="max-w-5xl p-0 border-0 bg-transparent shadow-none flex flex-col items-center justify-center"
          >
            <DialogTitle className="sr-only">Fotoğraf Önizleme</DialogTitle>
            <div className="relative w-full flex items-center justify-center">
              <img
                src={lightbox.photos[lightbox.index]?.url}
                alt={lightbox.photos[lightbox.index]?.name || 'Görsel'}
                className="max-h-[82vh] max-w-full rounded-2xl object-contain shadow-2xl"
              />
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="absolute top-3 right-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
              {lightbox.photos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index:
                                (prev.index - 1 + prev.photos.length) %
                                prev.photos.length,
                            }
                          : null
                      )
                    }
                    className="absolute left-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? { ...prev, index: (prev.index + 1) % prev.photos.length }
                          : null
                      )
                    }
                    className="absolute right-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
            <div className="mt-3 flex items-center gap-4 text-xs text-white/80 bg-black/60 px-4 py-2 rounded-full">
              <span className="truncate max-w-xs">
                {lightbox.photos[lightbox.index]?.name}
              </span>
              <span>
                {lightbox.index + 1} / {lightbox.photos.length}
              </span>
              <a
                href={lightbox.photos[lightbox.index]?.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#00E676] hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                Aç
              </a>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
