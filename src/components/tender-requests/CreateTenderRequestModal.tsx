'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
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
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Camera,
  Check,
  FileText,
  Gavel,
  Loader2,
  Package,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  TENDER_CURRENCIES,
  TENDER_PRIORITY_META,
  formatTenderCurrency,
  type DraftTenderProduct,
  type TenderCurrency,
  type TenderRequestPriority,
} from '@/types/tender'
import { createTenderRequest } from '@/services/tender-requests.service'
import { TenderProductFormModal } from './TenderProductFormModal'

const STEPS = [
  { id: 1, label: 'İhale Bilgileri', desc: 'Proje ve kapsam' },
  { id: 2, label: 'Özel Ürünler', desc: 'Şartname & fotoğraf' },
  { id: 3, label: 'Önizleme', desc: 'Kontrol & gönder' },
] as const

interface CreateTenderRequestModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sites: Array<{ id: string; name: string }>
  onCreated: () => void
  showToast: (message: string, type: 'success' | 'error' | 'info') => void
}

export function CreateTenderRequestModal({
  open,
  onOpenChange,
  sites,
  onCreated,
  showToast,
}: CreateTenderRequestModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [submitting, setSubmitting] = useState(false)
  const [progressLabel, setProgressLabel] = useState('')

  // Step 1 fields
  const [title, setTitle] = useState('')
  const [siteId, setSiteId] = useState<string>('')
  const [priority, setPriority] = useState<TenderRequestPriority>('normal')
  const [targetDate, setTargetDate] = useState('')
  const [estimatedBudget, setEstimatedBudget] = useState('')
  const [currency, setCurrency] = useState<TenderCurrency>('TRY')
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')

  // Step 2 custom products
  const [products, setProducts] = useState<DraftTenderProduct[]>([])
  const [productModalOpen, setProductModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<DraftTenderProduct | null>(null)

  useEffect(() => {
    if (!open) {
      // Cleanup object URLs
      products.forEach((p) => {
        p.pendingPhotos.forEach((ph) => URL.revokeObjectURL(ph.previewUrl))
      })
      setStep(1)
      setTitle('')
      setSiteId('')
      setPriority('normal')
      setTargetDate('')
      setEstimatedBudget('')
      setCurrency('TRY')
      setDescription('')
      setNotes('')
      setProducts([])
      setEditingProduct(null)
      setSubmitting(false)
      setProgressLabel('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const selectedSite = sites.find((s) => s.id === siteId) || null

  const canGoNextStep1 = title.trim().length >= 3
  const canGoNextStep2 = products.length > 0

  const handleSaveProduct = (saved: DraftTenderProduct) => {
    setProducts((prev) => {
      const exists = prev.some((p) => p.localId === saved.localId)
      if (exists) {
        return prev.map((p) => (p.localId === saved.localId ? saved : p))
      }
      return [...prev, saved]
    })
    setEditingProduct(null)
  }

  const handleDeleteProduct = (localId: string) => {
    setProducts((prev) => {
      const target = prev.find((p) => p.localId === localId)
      target?.pendingPhotos.forEach((ph) => URL.revokeObjectURL(ph.previewUrl))
      return prev.filter((p) => p.localId !== localId)
    })
  }

  const handleNext = () => {
    if (step === 1) {
      if (!canGoNextStep1) {
        showToast('Lütfen ihale başlığını girin (en az 3 karakter)', 'error')
        return
      }
      setStep(2)
    } else if (step === 2) {
      if (!canGoNextStep2) {
        showToast('Devam etmek için en az bir özel ürün oluşturmalısınız', 'error')
        return
      }
      setStep(3)
    }
  }

  const handleSubmit = async () => {
    if (submitting) return
    if (!title.trim() || products.length === 0) {
      showToast('Başlık ve en az bir ürün gereklidir', 'error')
      return
    }

    setSubmitting(true)
    setProgressLabel('Hazırlanıyor...')

    try {
      const parsedBudget = estimatedBudget.trim()
        ? parseFloat(estimatedBudget.replace(',', '.'))
        : null

      await createTenderRequest(
        {
          title: title.trim(),
          description: description.trim() || undefined,
          site_id: selectedSite?.id || null,
          site_name: selectedSite?.name || null,
          priority,
          target_delivery_date: targetDate || null,
          estimated_budget:
            parsedBudget != null && Number.isFinite(parsedBudget) ? parsedBudget : null,
          currency,
          notes: notes.trim() || undefined,
          items: products,
        },
        (label) => setProgressLabel(label)
      )

      showToast('İhale talebi başarıyla oluşturuldu', 'success')
      onCreated()
      onOpenChange(false)
    } catch (err: any) {
      console.error('İhale talebi oluşturma hatası:', err)
      showToast(err?.message || 'İhale talebi oluşturulurken hata oluştu', 'error')
    } finally {
      setSubmitting(false)
      setProgressLabel('')
    }
  }

  const totalSpecCount = products.reduce(
    (acc, p) => acc + p.spec_files.length + p.pendingSpecFiles.length,
    0
  )
  const totalPhotoCount = products.reduce(
    (acc, p) => acc + p.photos.length + p.pendingPhotos.length,
    0
  )

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
        <DialogContent
          showCloseButton={false}
          overlayClassName="bg-black/45 backdrop-blur-xs"
          className="max-w-3xl p-0 gap-0 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-2xl max-h-[90vh] flex flex-col"
        >
          {/* Top Header */}
          <div className="px-6 pt-5 pb-4 border-b border-neutral-100 bg-white">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-neutral-950 text-white flex items-center justify-center shadow-xs">
                  <Gavel className="h-4.5 w-4.5 text-[#00E676]" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-semibold text-neutral-950 tracking-tight">
                    Yeni İhale Talebi
                  </DialogTitle>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Özel ürün tanımlayın, teknik şartnameleri ve görselleri ekleyin
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
                className="h-8 w-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors disabled:opacity-40"
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Minimal Stepper */}
            <div className="mt-5 grid grid-cols-3 gap-2">
              {STEPS.map((s) => {
                const isActive = step === s.id
                const isDone = step > s.id
                const canJump =
                  !submitting &&
                  (s.id < step ||
                    (s.id === 2 && canGoNextStep1) ||
                    (s.id === 3 && canGoNextStep1 && canGoNextStep2))

                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!canJump}
                    onClick={() => canJump && setStep(s.id)}
                    className={cn(
                      'group text-left rounded-xl px-3 py-2.5 border transition-all',
                      isActive
                        ? 'border-neutral-950 bg-neutral-950 text-white shadow-xs'
                        : isDone
                          ? 'border-emerald-200 bg-emerald-50/60 text-neutral-900 hover:border-emerald-300'
                          : 'border-neutral-200/80 bg-neutral-50/50 text-neutral-400',
                      canJump && !isActive && 'cursor-pointer'
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'h-5 w-5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0',
                          isActive
                            ? 'bg-[#00E676] text-neutral-950'
                            : isDone
                              ? 'bg-emerald-500 text-white'
                              : 'bg-neutral-200/80 text-neutral-500'
                        )}
                      >
                        {isDone ? <Check className="h-3 w-3" /> : s.id}
                      </span>
                      <span className="text-xs font-semibold truncate">{s.label}</span>
                    </div>
                    <p
                      className={cn(
                        'text-[11px] mt-1 pl-7 truncate',
                        isActive ? 'text-neutral-300' : 'text-neutral-500'
                      )}
                    >
                      {s.desc}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Step Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div
                  key="step-1"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  <div>
                    <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      İhale Talep Başlığı <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Örn: D-Point A Blok Cephe Doğrama & Cam İhalesi"
                      className="mt-1.5 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm font-medium placeholder:font-light placeholder:text-neutral-400/80"
                      autoFocus
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                        Proje / Şantiye
                      </Label>
                      <Select value={siteId} onValueChange={setSiteId}>
                        <SelectTrigger className="mt-1.5 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white data-[placeholder]:text-neutral-400/80 data-[placeholder]:font-light">
                          <SelectValue placeholder="Proje veya birim seçin (opsiyonel)" />
                        </SelectTrigger>
                        <SelectContent>
                          {sites.map((site) => (
                            <SelectItem key={site.id} value={site.id}>
                              {site.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                        Hedef Teslim / Termin Tarihi
                      </Label>
                      <Input
                        type="date"
                        value={targetDate}
                        onChange={(e) => setTargetDate(e.target.value)}
                        className="mt-1.5 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm"
                      />
                    </div>
                  </div>

                  {/* Öncelik & Tahmini Bütçe */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                        Öncelik Seviyesi
                      </Label>
                      <div className="mt-1.5 grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-neutral-100/90 border border-neutral-200/70">
                        {(['normal', 'high', 'urgent'] as TenderRequestPriority[]).map((level) => {
                          const active = priority === level
                          const meta = TENDER_PRIORITY_META[level]
                          return (
                            <button
                              key={level}
                              type="button"
                              onClick={() => setPriority(level)}
                              className={cn(
                                'h-9 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5',
                                active
                                  ? 'bg-white text-neutral-950 shadow-xs'
                                  : 'text-neutral-500 hover:text-neutral-800'
                              )}
                            >
                              <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
                              {meta.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                        Tahmini Toplam Bütçe
                      </Label>
                      <div className="mt-1.5 flex gap-2">
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          value={estimatedBudget}
                          onChange={(e) => setEstimatedBudget(e.target.value)}
                          placeholder="Opsiyonel"
                          className="h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm no-scroll-number placeholder:font-light placeholder:text-neutral-400/80"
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
                  </div>

                  <div>
                    <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      İhale Kapsamı & Genel Açıklama
                    </Label>
                    <Textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="İhalenin amacı, teslimat koşulları, ödeme/montaj beklentileri veya tedarikçilerin bilmesi gereken genel notlar..."
                      rows={3}
                      className="mt-1.5 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm resize-none placeholder:font-light placeholder:text-neutral-400/80"
                    />
                  </div>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="step-2"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-4"
                >
                  {/* Info Banner */}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-neutral-200/80 bg-neutral-50/80 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                        <Sparkles className="h-4 w-4 text-emerald-600" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-neutral-900">
                          Özel Ürün Tanımlama Alanı
                        </p>
                        <p className="text-xs text-neutral-500">
                          Bu sayfada hazır katalog yerine her ürünü şartnamesi ve fotoğraflarıyla kendiniz oluşturursunuz.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      onClick={() => {
                        setEditingProduct(null)
                        setProductModalOpen(true)
                      }}
                      className="rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs h-9 px-3.5 gap-1.5 shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#00E676]" />
                      Ürün Oluştur
                    </Button>
                  </div>

                  {/* Empty State or Product List */}
                  {products.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProduct(null)
                        setProductModalOpen(true)
                      }}
                      className="w-full group rounded-2xl border border-dashed border-neutral-300 hover:border-neutral-950 bg-neutral-50/40 hover:bg-neutral-50 transition-all py-12 px-6 flex flex-col items-center justify-center text-center"
                    >
                      <div className="h-12 w-12 rounded-2xl bg-white border border-neutral-200 flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
                        <Plus className="h-5 w-5 text-neutral-800" />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-neutral-900">
                        İlk özel ürününüzü oluşturun
                      </p>
                      <p className="mt-1 text-xs text-neutral-500 max-w-sm">
                        Ürün adı, miktar, teknik şartname dosyaları (PDF, DOCX, XLSX, DWG) ve ürün fotoğraflarını ekleyin.
                      </p>
                    </button>
                  ) : (
                    <div className="space-y-2.5">
                      {products.map((item, idx) => {
                        const coverPhoto =
                          item.photos[0]?.url || item.pendingPhotos[0]?.previewUrl || null
                        const specCount = item.spec_files.length + item.pendingSpecFiles.length
                        const photoCount = item.photos.length + item.pendingPhotos.length

                        return (
                          <div
                            key={item.localId}
                            className="group rounded-2xl border border-neutral-200/90 bg-white hover:border-neutral-300 p-3.5 transition-all flex items-center gap-4"
                          >
                            {/* Thumbnail */}
                            <div className="h-16 w-16 rounded-xl bg-neutral-100 border border-neutral-200/70 overflow-hidden shrink-0 flex items-center justify-center">
                              {coverPhoto ? (
                                <img
                                  src={coverPhoto}
                                  alt={item.product_name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <Package className="h-5 w-5 text-neutral-400" />
                              )}
                            </div>

                            {/* Details */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-mono font-semibold text-neutral-400">
                                  #{idx + 1}
                                </span>
                                <h4 className="text-sm font-semibold text-neutral-950 truncate">
                                  {item.product_name}
                                </h4>
                                {item.category_label && (
                                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-neutral-100 text-[11px] font-medium text-neutral-600 shrink-0">
                                    {item.category_label}
                                  </span>
                                )}
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                                <span className="font-semibold text-neutral-800">
                                  {item.quantity} {item.unit}
                                </span>
                                {item.brand_preference && (
                                  <span>Marka: {item.brand_preference}</span>
                                )}
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1',
                                    specCount > 0 ? 'text-emerald-700 font-medium' : 'text-neutral-400'
                                  )}
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  {specCount} şartname
                                </span>
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1',
                                    photoCount > 0 ? 'text-neutral-700 font-medium' : 'text-neutral-400'
                                  )}
                                >
                                  <Camera className="h-3.5 w-3.5" />
                                  {photoCount} fotoğraf
                                </span>
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProduct(item)
                                  setProductModalOpen(true)
                                }}
                                className="h-8 w-8 rounded-lg flex items-center justify-center text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 transition-colors"
                                title="Düzenle"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(item.localId)}
                                className="h-8 w-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                title="Kaldır"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )
                      })}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingProduct(null)
                          setProductModalOpen(true)
                        }}
                        className="w-full rounded-xl border border-dashed border-neutral-200 hover:border-neutral-400 py-3 text-xs font-semibold text-neutral-600 hover:text-neutral-950 transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Başka Bir Özel Ürün Ekle
                      </button>
                    </div>
                  )}
                </motion.div>
              )}

              {step === 3 && (
                <motion.div
                  key="step-3"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  {/* Summary Header Card */}
                  <div className="rounded-2xl border border-neutral-200/90 bg-neutral-50/70 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                          İhale Özeti
                        </p>
                        <h3 className="text-base font-semibold text-neutral-950 mt-0.5">
                          {title}
                        </h3>
                      </div>
                      <span
                        className={cn(
                          'px-2.5 py-1 rounded-full text-[11px] font-semibold border',
                          TENDER_PRIORITY_META[priority].badgeClass
                        )}
                      >
                        {TENDER_PRIORITY_META[priority].label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-neutral-200/70 text-xs">
                      <div>
                        <span className="text-neutral-400 block">Proje / Şantiye</span>
                        <span className="font-medium text-neutral-900 mt-0.5 flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">{selectedSite?.name || 'Belirtilmedi'}</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-neutral-400 block">Hedef Tarih</span>
                        <span className="font-medium text-neutral-900 mt-0.5 flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                          {targetDate
                            ? new Date(targetDate).toLocaleDateString('tr-TR')
                            : 'Belirtilmedi'}
                        </span>
                      </div>
                      <div>
                        <span className="text-neutral-400 block">Tahmini Bütçe</span>
                        <span className="font-medium text-neutral-900 mt-0.5 block">
                          {estimatedBudget.trim()
                            ? formatTenderCurrency(
                                parseFloat(estimatedBudget.replace(',', '.')),
                                currency
                              )
                            : 'Belirtilmedi'}
                        </span>
                      </div>
                      <div>
                        <span className="text-neutral-400 block">Toplam Ek</span>
                        <span className="font-medium text-neutral-900 mt-0.5 block">
                          {products.length} ürün • {totalSpecCount} şartname • {totalPhotoCount} fotoğraf
                        </span>
                      </div>
                    </div>

                    {description.trim() && (
                      <p className="text-xs text-neutral-600 pt-2 border-t border-neutral-200/70 leading-relaxed">
                        {description}
                      </p>
                    )}
                  </div>

                  {/* Products Preview */}
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      İhale Kalemleri ({products.length})
                    </p>
                    {products.map((item, idx) => {
                      const cover =
                        item.photos[0]?.url || item.pendingPhotos[0]?.previewUrl || null
                      const allSpecs = [
                        ...item.spec_files.map((f) => f.name),
                        ...item.pendingSpecFiles.map((f) => f.name),
                      ]
                      return (
                        <div
                          key={item.localId}
                          className="rounded-xl border border-neutral-200/80 bg-white p-3.5 flex items-start gap-3.5"
                        >
                          <div className="h-12 w-12 rounded-lg bg-neutral-100 border border-neutral-200/70 overflow-hidden shrink-0 flex items-center justify-center">
                            {cover ? (
                              <img
                                src={cover}
                                alt={item.product_name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Package className="h-4 w-4 text-neutral-400" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-neutral-950 truncate">
                                {idx + 1}. {item.product_name}
                              </p>
                              <span className="text-xs font-semibold text-neutral-800 shrink-0">
                                {item.quantity} {item.unit}
                              </span>
                            </div>
                            {item.technical_specs && (
                              <p className="text-xs text-neutral-500 mt-1 line-clamp-2">
                                {item.technical_specs}
                              </p>
                            )}
                            {allSpecs.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mt-2">
                                {allSpecs.map((name, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-[11px] font-medium"
                                  >
                                    <FileText className="h-3 w-3" />
                                    <span className="max-w-[180px] truncate">{name}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Additional Note */}
                  <div>
                    <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      Ek Not (Opsiyonel)
                    </Label>
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Satın alma ekibine iletmek istediğiniz kısa not..."
                      className="mt-1.5 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-neutral-100 bg-neutral-50/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {step > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="rounded-xl text-neutral-600 gap-1.5"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Geri
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => onOpenChange(false)}
                  className="rounded-xl text-neutral-600"
                >
                  Vazgeç
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {submitting && progressLabel && (
                <span className="text-xs text-neutral-500 hidden sm:inline">
                  {progressLabel}
                </span>
              )}

              {step < 3 ? (
                <Button
                  type="button"
                  onClick={handleNext}
                  disabled={(step === 1 && !canGoNextStep1) || (step === 2 && !canGoNextStep2)}
                  className="rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-1.5"
                >
                  Devam Et
                  <ArrowRight className="h-4 w-4 text-[#00E676]" />
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-6 gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#00E676]" />
                      Gönderiliyor...
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4 text-[#00E676]" />
                      İhale Talebini Oluştur
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Secondary Modal: Custom Product Editor */}
      <TenderProductFormModal
        open={productModalOpen}
        onOpenChange={setProductModalOpen}
        initialProduct={editingProduct}
        onSave={handleSaveProduct}
        showToast={showToast}
      />
    </>
  )
}
