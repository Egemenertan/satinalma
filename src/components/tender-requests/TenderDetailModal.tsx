'use client'

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Building2,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Gavel,
  Loader2,
  Package,
  Trash2,
  User,
  Wallet,
  X,
  ZoomIn,
} from 'lucide-react'
import {
  TENDER_PRIORITY_META,
  TENDER_STATUS_META,
  formatFileSize,
  formatTenderCurrency,
  type TenderPhotoAttachment,
  type TenderRequest,
} from '@/types/tender'
import { softDeleteTenderRequest } from '@/services/tender-requests.service'

interface TenderDetailModalProps {
  request: TenderRequest | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canDelete: boolean
  onUpdated: () => void
  showToast: (message: string, type: 'success' | 'error' | 'info') => void
}

export function TenderDetailModal({
  request,
  open,
  onOpenChange,
  canDelete,
  onUpdated,
  showToast,
}: TenderDetailModalProps) {
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [lightbox, setLightbox] = useState<{
    photos: TenderPhotoAttachment[]
    index: number
  } | null>(null)

  useEffect(() => {
    if (request) {
      setConfirmDelete(false)
    }
  }, [request?.id])

  if (!request) return null

  const statusMeta = TENDER_STATUS_META[request.status]
  const priorityMeta = TENDER_PRIORITY_META[request.priority]

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await softDeleteTenderRequest(request.id)
      showToast('İhale talebi silindi', 'success')
      setConfirmDelete(false)
      onOpenChange(false)
      onUpdated()
    } catch (err: any) {
      showToast(err?.message || 'Silme işlemi başarısız', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const totalSpecs = request.items.reduce((acc, i) => acc + (i.spec_files?.length || 0), 0)
  const totalPhotos = request.items.reduce((acc, i) => acc + (i.photos?.length || 0), 0)

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) setConfirmDelete(false)
          onOpenChange(next)
        }}
      >
        <DialogContent
          showCloseButton={false}
          overlayClassName="bg-black/45 backdrop-blur-xs"
          className="max-w-4xl p-0 gap-0 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-2xl max-h-[92vh] flex flex-col"
        >
          {/* Header */}
          <div className="px-6 py-5 border-b border-neutral-100 bg-white">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-950 text-white font-mono text-xs font-semibold tracking-tight">
                    <Gavel className="h-3 w-3 text-[#00E676]" />
                    {request.tender_number}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border',
                      statusMeta.badgeClass
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dotClass)} />
                    {statusMeta.label}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border',
                      priorityMeta.badgeClass
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', priorityMeta.dotClass)} />
                    {priorityMeta.label}
                  </span>
                </div>
                <DialogTitle className="text-xl font-semibold text-neutral-950 tracking-tight leading-snug">
                  {request.title}
                </DialogTitle>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="h-9 w-9 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors"
                  aria-label="Kapat"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Metadata Strip */}
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-neutral-50/80 border border-neutral-200/70 p-3.5 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-white border border-neutral-200/80 flex items-center justify-center shrink-0">
                  <Building2 className="h-3.5 w-3.5 text-neutral-600" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] text-neutral-400 block">Proje / Şantiye</span>
                  <span className="font-semibold text-neutral-900 truncate block">
                    {request.site_name || 'Genel'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-white border border-neutral-200/80 flex items-center justify-center shrink-0">
                  <User className="h-3.5 w-3.5 text-neutral-600" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] text-neutral-400 block">Talep Eden</span>
                  <span className="font-semibold text-neutral-900 truncate block">
                    {request.requester_name || 'Kullanıcı'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-white border border-neutral-200/80 flex items-center justify-center shrink-0">
                  <Calendar className="h-3.5 w-3.5 text-neutral-600" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] text-neutral-400 block">Hedef Termin</span>
                  <span className="font-semibold text-neutral-900 truncate block">
                    {request.target_delivery_date
                      ? new Date(request.target_delivery_date).toLocaleDateString('tr-TR')
                      : 'Belirtilmedi'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-white border border-neutral-200/80 flex items-center justify-center shrink-0">
                  <Wallet className="h-3.5 w-3.5 text-neutral-600" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] text-neutral-400 block">Tahmini Bütçe</span>
                  <span className="font-semibold text-neutral-900 truncate block">
                    {formatTenderCurrency(request.estimated_budget, request.currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 bg-[#fafafa]/60">
            {(request.description || request.notes) && (
              <div className="rounded-2xl border border-neutral-200/80 bg-white p-4 space-y-2.5">
                {request.description && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      İhale Kapsamı
                    </p>
                    <p className="mt-1 text-sm text-neutral-700 whitespace-pre-line leading-relaxed">
                      {request.description}
                    </p>
                  </div>
                )}
                {request.notes && (
                  <div className={cn(request.description && 'pt-2.5 border-t border-neutral-100')}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      Ek Not
                    </p>
                    <p className="mt-1 text-sm text-neutral-600">{request.notes}</p>
                  </div>
                )}
              </div>
            )}

            {/* Products Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Özel Ürün Kalemleri ({request.items.length})
                </h3>
                <div className="flex items-center gap-3 text-xs text-neutral-500">
                  <span className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5" />
                    {totalSpecs} şartname
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Camera className="h-3.5 w-3.5" />
                    {totalPhotos} fotoğraf
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {request.items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-neutral-200/90 bg-white overflow-hidden shadow-2xs"
                  >
                    {/* Product Header */}
                    <div className="px-5 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="h-7 w-7 rounded-lg bg-neutral-950 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-base font-semibold text-neutral-950">
                              {item.product_name}
                            </h4>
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

                      <div className="flex items-center gap-2">
                        <span className="px-3 py-1.5 rounded-xl bg-neutral-100 text-neutral-900 text-xs font-semibold">
                          {item.quantity} {item.unit}
                        </span>
                        {item.estimated_unit_price != null && (
                          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-xs font-semibold">
                            ~{formatTenderCurrency(item.estimated_unit_price, request.currency)} /{' '}
                            {item.unit}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Product Details Body */}
                    <div className="p-5 space-y-5">
                      {/* Technical Specs Text */}
                      {item.technical_specs && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-1.5">
                            Teknik Özellikler & Şartlar
                          </p>
                          <div className="rounded-xl bg-neutral-50/80 border border-neutral-200/70 p-3.5 text-sm text-neutral-700 whitespace-pre-line leading-relaxed">
                            {item.technical_specs}
                          </div>
                        </div>
                      )}

                      {/* Technical Spec Files */}
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                          Teknik Şartname Dosyaları ({item.spec_files?.length || 0})
                        </p>
                        {item.spec_files && item.spec_files.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {item.spec_files.map((file, fIdx) => (
                              <a
                                key={fIdx}
                                href={file.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-neutral-200/90 bg-white hover:border-neutral-950 hover:bg-neutral-50/50 transition-all"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                                    <FileText className="h-4 w-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-neutral-900 truncate">
                                      {file.name}
                                    </p>
                                    <p className="text-[11px] text-neutral-400">
                                      {formatFileSize(file.size)}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 text-neutral-400 group-hover:text-neutral-950 shrink-0">
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </div>
                              </a>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-neutral-400 italic">
                            Ekli teknik şartname dosyası bulunmuyor.
                          </p>
                        )}
                      </div>

                      {/* Photos */}
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                          Ürün Fotoğrafları ({item.photos?.length || 0})
                        </p>
                        {item.photos && item.photos.length > 0 ? (
                          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                            {item.photos.map((photo, pIdx) => (
                              <button
                                key={pIdx}
                                type="button"
                                onClick={() =>
                                  setLightbox({ photos: item.photos, index: pIdx })
                                }
                                className="group relative aspect-square rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#00E676]"
                              >
                                <img
                                  src={photo.url}
                                  alt={photo.name}
                                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                                  <ZoomIn className="h-5 w-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                </div>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-neutral-400 italic">
                            <Package className="h-3.5 w-3.5" />
                            Fotoğraf yüklenmedi.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 border-t border-neutral-100 bg-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-xs text-neutral-400">
              <Clock className="h-3.5 w-3.5" />
              Oluşturuldu:{' '}
              {new Date(request.created_at).toLocaleString('tr-TR', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>

            <div className="flex items-center gap-2">
              {canDelete && !confirmDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                  className="rounded-xl text-rose-600 hover:text-rose-700 hover:bg-rose-50 gap-1.5 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Talebi Sil
                </Button>
              )}

              {canDelete && confirmDelete && (
                <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1">
                  <span className="text-xs font-medium text-rose-700">Emin misiniz?</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={deleting}
                    onClick={handleDelete}
                    className="h-7 rounded-lg text-xs px-2.5"
                  >
                    {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Evet, Sil'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="h-7 rounded-lg text-xs px-2"
                  >
                    İptal
                  </Button>
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="rounded-xl border-neutral-200 text-xs"
              >
                Kapat
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Lightbox Modal for Photos */}
      {lightbox && (
        <Dialog open={Boolean(lightbox)} onOpenChange={() => setLightbox(null)}>
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-black/85 backdrop-blur-md"
            className="max-w-5xl p-0 border-0 bg-transparent shadow-none flex flex-col items-center justify-center"
          >
            <DialogTitle className="sr-only">Ürün Fotoğrafı Önizleme</DialogTitle>
            <div className="relative w-full flex items-center justify-center">
              <img
                src={lightbox.photos[lightbox.index]?.url}
                alt={lightbox.photos[lightbox.index]?.name || 'Ürün görseli'}
                className="max-h-[82vh] max-w-full rounded-2xl object-contain shadow-2xl"
              />

              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="absolute top-3 right-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center backdrop-blur-xs transition-colors"
                aria-label="Kapat"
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
                                (prev.index - 1 + prev.photos.length) % prev.photos.length,
                            }
                          : null
                      )
                    }
                    className="absolute left-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center backdrop-blur-xs transition-colors"
                    aria-label="Önceki"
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
                    className="absolute right-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center backdrop-blur-xs transition-colors"
                    aria-label="Sonraki"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            <div className="mt-3 flex items-center gap-4 text-xs text-white/80 bg-black/60 px-4 py-2 rounded-full backdrop-blur-xs">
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
    </>
  )
}
