'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  Building2,
  Check,
  FileSpreadsheet,
  FileText,
  FileUp,
  Loader2,
  Paperclip,
  Receipt,
  Trash2,
  X,
} from 'lucide-react'
import {
  TENDER_CURRENCIES,
  formatFileSize,
  formatTenderCurrency,
  type TenderCurrency,
  type TenderFileAttachment,
  type TenderQuoteItemPrice,
  type TenderRequestItem,
  type TenderRequestQuote,
} from '@/types/tender'
import {
  createTenderQuote,
  updateTenderQuote,
} from '@/services/tender-requests.service'

const MAX_QUOTE_FILE_MB = 25

interface AddTenderQuoteModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tenderRequestId: string
  tenderItems: TenderRequestItem[]
  defaultCurrency?: TenderCurrency
  supplierSuggestions: string[]
  editingQuote?: TenderRequestQuote | null
  onSaved: () => void
  showToast: (message: string, type: 'success' | 'error' | 'info') => void
}

export function AddTenderQuoteModal({
  open,
  onOpenChange,
  tenderRequestId,
  tenderItems,
  defaultCurrency = 'TRY',
  supplierSuggestions,
  editingQuote,
  onSaved,
  showToast,
}: AddTenderQuoteModalProps) {
  const [supplierName, setSupplierName] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [totalAmount, setTotalAmount] = useState('')
  const [currency, setCurrency] = useState<TenderCurrency>(defaultCurrency)
  const [vatIncluded, setVatIncluded] = useState(false)
  const [deliveryTime, setDeliveryTime] = useState('')
  const [paymentTerms, setPaymentTerms] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [notes, setNotes] = useState('')

  // Kalem bazlı birim fiyatlar (itemId -> string)
  const [unitPriceMap, setUnitPriceMap] = useState<Record<string, string>>({})

  // Dosyalar
  const [existingFiles, setExistingFiles] = useState<TenderFileAttachment[]>([])
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [isDragging, setIsDragging] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [progressLabel, setProgressLabel] = useState('')

  const fileInputRef = useRef<HTMLInputElement>(null)
  const isEditing = Boolean(editingQuote)

  useEffect(() => {
    if (!open) return
    if (editingQuote) {
      setSupplierName(editingQuote.supplier_name || '')
      setContactPerson(editingQuote.contact_person || '')
      setContactPhone(editingQuote.contact_phone || '')
      setContactEmail(editingQuote.contact_email || '')
      setTotalAmount(String(editingQuote.total_amount ?? ''))
      setCurrency(editingQuote.currency || defaultCurrency)
      setVatIncluded(Boolean(editingQuote.vat_included))
      setDeliveryTime(editingQuote.delivery_time || '')
      setPaymentTerms(editingQuote.payment_terms || '')
      setValidUntil(editingQuote.valid_until || '')
      setNotes(editingQuote.notes || '')
      setExistingFiles(editingQuote.files || [])
      setPendingFiles([])

      const map: Record<string, string> = {}
      for (const ip of editingQuote.item_prices || []) {
        map[ip.item_id] = String(ip.unit_price)
      }
      setUnitPriceMap(map)
    } else {
      setSupplierName('')
      setContactPerson('')
      setContactPhone('')
      setContactEmail('')
      setTotalAmount('')
      setCurrency(defaultCurrency)
      setVatIncluded(false)
      setDeliveryTime('')
      setPaymentTerms('')
      setValidUntil('')
      setNotes('')
      setExistingFiles([])
      setPendingFiles([])
      setUnitPriceMap({})
    }
    setSubmitting(false)
    setProgressLabel('')
  }, [open, editingQuote, defaultCurrency])

  const computedItemsSummary = useMemo(() => {
    const rows: TenderQuoteItemPrice[] = []
    let sum = 0
    for (const item of tenderItems) {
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
  }, [tenderItems, unitPriceMap])

  const handleUnitPriceChange = (itemId: string, val: string) => {
    const nextMap = { ...unitPriceMap, [itemId]: val }
    setUnitPriceMap(nextMap)

    // Kalem fiyatları giriliyorsa toplamı otomatik güncelle
    let sum = 0
    let hasAny = false
    for (const item of tenderItems) {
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

  const handleAddFiles = (files: FileList | File[]) => {
    const valid: File[] = []
    for (const file of Array.from(files)) {
      if (file.size > MAX_QUOTE_FILE_MB * 1024 * 1024) {
        showToast(`${file.name} çok büyük (maks. ${MAX_QUOTE_FILE_MB} MB)`, 'error')
        continue
      }
      valid.push(file)
    }
    if (valid.length > 0) {
      setPendingFiles((prev) => [...prev, ...valid])
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return

    if (!supplierName.trim()) {
      showToast('Lütfen firma / tedarikçi adını girin', 'error')
      return
    }

    const parsedTotal = parseFloat(totalAmount.replace(',', '.'))
    if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
      showToast('Lütfen geçerli bir toplam teklif tutarı girin', 'error')
      return
    }

    setSubmitting(true)
    setProgressLabel('Hazırlanıyor...')

    try {
      const payload = {
        tender_request_id: tenderRequestId,
        supplier_name: supplierName.trim(),
        contact_person: contactPerson.trim() || undefined,
        contact_phone: contactPhone.trim() || undefined,
        contact_email: contactEmail.trim() || undefined,
        total_amount: parsedTotal,
        currency,
        vat_included: vatIncluded,
        delivery_time: deliveryTime.trim() || undefined,
        payment_terms: paymentTerms.trim() || undefined,
        valid_until: validUntil || null,
        item_prices: computedItemsSummary.rows,
        existing_files: existingFiles,
        pending_files: pendingFiles,
        notes: notes.trim() || undefined,
      }

      if (editingQuote) {
        await updateTenderQuote(editingQuote.id, payload, setProgressLabel)
        showToast('Firma teklifi güncellendi', 'success')
      } else {
        await createTenderQuote(payload, setProgressLabel)
        showToast('Firma teklifi eklendi', 'success')
      }

      onSaved()
      onOpenChange(false)
    } catch (err: any) {
      console.error('Teklif kaydetme hatası:', err)
      showToast(err?.message || 'Teklif kaydedilemedi', 'error')
    } finally {
      setSubmitting(false)
      setProgressLabel('')
    }
  }

  const totalFileCount = existingFiles.length + pendingFiles.length

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-black/45 backdrop-blur-xs"
        className="max-w-2xl p-0 gap-0 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-2xl max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100 bg-white">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-neutral-950 text-white flex items-center justify-center shadow-xs">
              <Receipt className="h-4 w-4 text-[#00E676]" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-neutral-950 tracking-tight">
                {isEditing ? 'Firma Teklifini Düzenle' : 'Yeni Firma Fiyat Teklifi Ekle'}
              </DialogTitle>
              <p className="text-xs text-neutral-500 mt-0.5">
                Tedarikçiden gelen fiyat, koşul ve teklif dokümanlarını kaydedin
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className="h-8 w-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Firma Bilgileri */}
          <div className="space-y-3.5">
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Firma / Tedarikçi Adı <span className="text-rose-500">*</span>
              </Label>
              <div className="relative mt-1.5">
                <Building2 className="h-4 w-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  list="tender-supplier-suggestions"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Firma adını yazın veya listeden seçin..."
                  className="pl-10 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm font-medium placeholder:font-light placeholder:text-neutral-400/80"
                  autoFocus
                />
                <datalist id="tender-supplier-suggestions">
                  {supplierSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-medium text-neutral-600">Yetkili Kişi</Label>
                <Input
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Ad Soyad"
                  className="mt-1 h-9 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-neutral-600">Telefon</Label>
                <Input
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="05xx xxx xx xx"
                  className="mt-1 h-9 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-neutral-600">E-posta</Label>
                <Input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="teklif@firma.com"
                  className="mt-1 h-9 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
            </div>
          </div>

          {/* Kalem Bazlı Birim Fiyatlar (Opsiyonel) */}
          {tenderItems.length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-neutral-100">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Kalem Bazlı Birim Fiyatlar (Opsiyonel)
                </Label>
                {computedItemsSummary.rows.length > 0 && (
                  <span className="text-xs font-semibold text-emerald-700">
                    Kalem Toplamı: {formatTenderCurrency(computedItemsSummary.sum, currency)}
                  </span>
                )}
              </div>
              <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/50 divide-y divide-neutral-200/60 overflow-hidden">
                {tenderItems.map((item, idx) => {
                  const rawPrice = unitPriceMap[item.id] ?? ''
                  const parsed = parseFloat(rawPrice.replace(',', '.'))
                  const lineTotal =
                    Number.isFinite(parsed) && parsed >= 0 ? parsed * item.quantity : null

                  return (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white/80"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-neutral-900 truncate">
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
                          className="w-32 h-8 rounded-lg border-neutral-200 bg-neutral-50/60 focus:bg-white text-xs text-right no-scroll-number placeholder:font-light placeholder:text-neutral-400/80"
                        />
                        <span className="w-24 text-right text-xs font-semibold text-neutral-700">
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

          {/* Toplam Tutar, Para Birimi & KDV */}
          <div className="space-y-3.5 pt-3 border-t border-neutral-100">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                    className="h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm font-semibold no-scroll-number placeholder:font-light placeholder:text-neutral-400/80"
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
                      !vatIncluded
                        ? 'bg-white text-neutral-950 shadow-2xs'
                        : 'text-neutral-500 hover:text-neutral-800'
                    )}
                  >
                    + KDV
                  </button>
                  <button
                    type="button"
                    onClick={() => setVatIncluded(true)}
                    className={cn(
                      'rounded-lg text-xs font-semibold transition-all',
                      vatIncluded
                        ? 'bg-white text-neutral-950 shadow-2xs'
                        : 'text-neutral-500 hover:text-neutral-800'
                    )}
                  >
                    KDV Dahil
                  </button>
                </div>
              </div>
            </div>

            {/* Ticari Koşullar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-medium text-neutral-600">Teslim Süresi</Label>
                <Input
                  value={deliveryTime}
                  onChange={(e) => setDeliveryTime(e.target.value)}
                  placeholder="Örn: 15 iş günü"
                  className="mt-1 h-9 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-neutral-600">Ödeme Koşulu</Label>
                <Input
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="Örn: %30 peşin, 30 gün vade"
                  className="mt-1 h-9 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-neutral-600">Geçerlilik Tarihi</Label>
                <Input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="mt-1 h-9 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs"
                />
              </div>
            </div>
          </div>

          {/* Teklif Dosyaları */}
          <div className="space-y-2.5 pt-3 border-t border-neutral-100">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Teklif Dosyaları (PDF, Excel, Proforma, Görsel)
              </Label>
              {totalFileCount > 0 && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  {totalFileCount} dosya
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
                'group cursor-pointer rounded-xl border border-dashed p-4 transition-all flex items-center justify-between gap-4',
                isDragging
                  ? 'border-[#00E676] bg-emerald-50/40'
                  : 'border-neutral-200 hover:border-neutral-400 bg-neutral-50/40 hover:bg-neutral-50'
              )}
            >
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-white border border-neutral-200/80 flex items-center justify-center text-neutral-600 group-hover:text-neutral-950 shadow-2xs">
                  <FileUp className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-neutral-900">
                    Teklif dokümanı yükle
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    PDF, XLSX, DOCX, PNG/JPG veya ZIP • Sürükleyip bırakın (maks. {MAX_QUOTE_FILE_MB} MB)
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
                accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.zip,.rar,.csv"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) handleAddFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>

            {totalFileCount > 0 && (
              <div className="space-y-1.5">
                {existingFiles.map((file, idx) => (
                  <div
                    key={`existing-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200/70"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="h-3.5 w-3.5 text-neutral-500 shrink-0" />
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
                        setExistingFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-neutral-400 hover:text-rose-600 p-1 rounded-md"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {pendingFiles.map((file, idx) => {
                  const isSheet = /\.(xls|xlsx|csv)$/i.test(file.name)
                  return (
                    <div
                      key={`pending-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200/70"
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
                          setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-neutral-400 hover:text-rose-600 p-1 rounded-md"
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
            <Label className="text-xs font-medium text-neutral-600">Teklif Notları</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Garanti, nakliye, montaj dahil/hariç durumu veya revize notları..."
              rows={2}
              className="mt-1 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs resize-none placeholder:font-light placeholder:text-neutral-400/80"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-neutral-100 bg-neutral-50/70">
          <span className="text-xs text-neutral-500">
            {submitting && progressLabel ? progressLabel : 'Yalnızca Satın Alma ekibi görebilir'}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-neutral-600"
            >
              Vazgeç
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-1.5"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#00E676]" />
                  Kaydediliyor...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 text-[#00E676]" />
                  {isEditing ? 'Teklifi Güncelle' : 'Teklifi Kaydet'}
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
