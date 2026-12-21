'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Loading } from '@/components/ui/loading'
import { useToast } from '@/components/ui/toast'
import { useCurrentProfile } from '@/lib/auth/current-profile'
import { cn } from '@/lib/utils'
import {
  ArrowLeft,
  Award,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Gavel,
  Globe,
  History,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Package,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Send,
  ShieldCheck,
  ShieldOff,
  Trash2,
  User,
  Wallet,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react'
import {
  TENDER_PRIORITY_META,
  TENDER_STATUS_META,
  formatFileSize,
  formatTenderCurrency,
  type TenderPhotoAttachment,
  type TenderQuoteInvite,
  type TenderRequestQuote,
  type TenderRequestStatus,
} from '@/types/tender'
import {
  deleteTenderQuote,
  fetchSupplierNameSuggestions,
  fetchTenderQuotes,
  fetchTenderRequestById,
  performPurchasingAction,
  selectWinningTenderQuote,
} from '@/services/tender-requests.service'
import { AddTenderQuoteModal } from '@/components/tender-requests/AddTenderQuoteModal'
import { CreateTenderInviteModal } from '@/components/tender-requests/CreateTenderInviteModal'

const ALLOWED_DETAIL_ROLES = new Set(['purchasing_officer', 'admin'])

export default function TenderRequestDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const { showToast } = useToast()
  const { data: profile, isLoading: profileLoading } = useCurrentProfile()

  const requestId = params?.id || ''
  const isAuthorized = Boolean(profile?.role && ALLOWED_DETAIL_ROLES.has(profile.role))

  // site_manager veya yetkisiz rol URL'yi doğrudan açarsa listeye döndür
  useEffect(() => {
    if (!profileLoading && profile && !isAuthorized) {
      router.replace('/dashboard/tender-requests')
    }
  }, [profileLoading, profile, isAuthorized, router])

  const {
    data: request,
    isLoading: requestLoading,
    error: requestError,
    mutate: mutateRequest,
  } = useSWR(
    isAuthorized && requestId ? ['tender_request/detail', requestId] : null,
    () => fetchTenderRequestById(requestId),
    { revalidateOnFocus: false }
  )

  const {
    data: quotes = [],
    isLoading: quotesLoading,
    mutate: mutateQuotes,
  } = useSWR(
    isAuthorized && requestId ? ['tender_request/quotes', requestId] : null,
    () => fetchTenderQuotes(requestId),
    { revalidateOnFocus: false }
  )

  const { data: supplierSuggestions = [] } = useSWR(
    isAuthorized ? 'tender_request/supplier_suggestions' : null,
    fetchSupplierNameSuggestions,
    { revalidateOnFocus: false, dedupingInterval: 300000 }
  )

  const { data: invites = [], mutate: mutateInvites } = useSWR<TenderQuoteInvite[]>(
    isAuthorized && requestId ? ['tender_request/invites', requestId] : null,
    async () => {
      const res = await fetch(
        `/api/tender-invites?tenderRequestId=${encodeURIComponent(requestId)}`,
        { cache: 'no-store' }
      )
      if (!res.ok) return []
      const data = await res.json().catch(() => ({}))
      return Array.isArray(data?.invites) ? data.invites : []
    },
    { revalidateOnFocus: false }
  )

  // Satın alma işlem paneli state
  const [selectedNextStatus, setSelectedNextStatus] =
    useState<TenderRequestStatus | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [submittingAction, setSubmittingAction] = useState(false)

  // Davet linki modal & revoke state
  const [inviteModalOpen, setInviteModalOpen] = useState(false)
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null)

  // Teklif modal & silme state
  const [quoteModalOpen, setQuoteModalOpen] = useState(false)
  const [editingQuote, setEditingQuote] = useState<TenderRequestQuote | null>(null)
  const [busyQuoteId, setBusyQuoteId] = useState<string | null>(null)
  const [confirmDeleteQuoteId, setConfirmDeleteQuoteId] = useState<string | null>(null)

  // Fotoğraf lightbox
  const [lightbox, setLightbox] = useState<{
    photos: TenderPhotoAttachment[]
    index: number
  } | null>(null)

  useEffect(() => {
    if (request) {
      setSelectedNextStatus(request.status)
    }
  }, [request?.id, request?.status])

  // Aynı para birimindeki en düşük teklifi bul
  const lowestQuoteId = useMemo(() => {
    if (quotes.length < 2) return null
    const currencies = new Set(quotes.map((q) => q.currency))
    if (currencies.size > 1) return null
    let best = quotes[0]
    for (const q of quotes) {
      if (q.total_amount < best.total_amount) best = q
    }
    return best.id
  }, [quotes])

  const selectedQuote = useMemo(
    () => quotes.find((q) => q.is_selected) || null,
    [quotes]
  )

  if (profileLoading || !isAuthorized || requestLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loading />
      </div>
    )
  }

  if (requestError || !request) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-neutral-100 flex items-center justify-center mx-auto">
          <Gavel className="h-5 w-5 text-neutral-500" />
        </div>
        <h2 className="text-lg font-semibold text-neutral-950">
          İhale talebi bulunamadı
        </h2>
        <p className="text-sm text-neutral-500">
          {requestError?.message || 'Talep silinmiş veya erişim yetkiniz bulunmuyor olabilir.'}
        </p>
        <Button
          variant="outline"
          onClick={() => router.push('/dashboard/tender-requests')}
          className="rounded-xl gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          İhale Taleplerine Dön
        </Button>
      </div>
    )
  }

  const statusMeta = TENDER_STATUS_META[request.status]
  const priorityMeta = TENDER_PRIORITY_META[request.priority]
  const effectiveTargetStatus = selectedNextStatus ?? request.status
  const hasActionChanges =
    effectiveTargetStatus !== request.status || actionNote.trim().length > 0

  const handlePurchasingAction = async () => {
    if (!hasActionChanges || submittingAction) return
    setSubmittingAction(true)
    try {
      await performPurchasingAction({
        requestId: request.id,
        fromStatus: request.status,
        toStatus: effectiveTargetStatus,
        note: actionNote.trim() || undefined,
      })
      const statusChanged = effectiveTargetStatus !== request.status
      showToast(
        statusChanged
          ? `Durum "${TENDER_STATUS_META[effectiveTargetStatus].label}" olarak güncellendi`
          : 'Satın alma notu kaydedildi',
        'success'
      )
      setActionNote('')
      void mutateRequest()
    } catch (err: any) {
      showToast(err?.message || 'İşlem kaydedilemedi', 'error')
    } finally {
      setSubmittingAction(false)
    }
  }

  const handleToggleSelectWinner = async (quote: TenderRequestQuote) => {
    setBusyQuoteId(quote.id)
    try {
      await selectWinningTenderQuote(
        request.id,
        quote.is_selected ? null : quote.id
      )
      showToast(
        quote.is_selected
          ? 'Kazanan teklif seçimi kaldırıldı'
          : `${quote.supplier_name} kazanan teklif olarak seçildi`,
        'success'
      )
      void mutateQuotes()
    } catch (err: any) {
      showToast(err?.message || 'Seçim güncellenemedi', 'error')
    } finally {
      setBusyQuoteId(null)
    }
  }

  const handleDeleteQuote = async (quoteId: string) => {
    setBusyQuoteId(quoteId)
    try {
      await deleteTenderQuote(quoteId)
      showToast('Firma teklifi silindi', 'success')
      setConfirmDeleteQuoteId(null)
      void mutateQuotes()
    } catch (err: any) {
      showToast(err?.message || 'Teklif silinemedi', 'error')
    } finally {
      setBusyQuoteId(null)
    }
  }

  const handleRevokeInvite = async (inviteId: string) => {
    setRevokingInviteId(inviteId)
    try {
      const res = await fetch('/api/tender-invites', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteId }),
      })
      if (!res.ok) throw new Error('Bağlantı iptal edilemedi')
      showToast('Tedarikçi bağlantısı iptal edildi', 'success')
      void mutateInvites()
    } catch (err: any) {
      showToast(err?.message || 'Bağlantı iptal edilemedi', 'error')
    } finally {
      setRevokingInviteId(null)
    }
  }

  const totalSpecs = request.items.reduce(
    (acc, i) => acc + (i.spec_files?.length || 0),
    0
  )
  const totalPhotos = request.items.reduce(
    (acc, i) => acc + (i.photos?.length || 0),
    0
  )

  return (
    <div className="space-y-6 pb-12">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2.5 min-w-0">
          <button
            type="button"
            onClick={() => router.push('/dashboard/tender-requests')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-950 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            İhale Taleplerine Dön
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-950 text-white font-mono text-xs font-semibold">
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

          <h1 className="text-2xl sm:text-3xl font-semibold text-neutral-950 tracking-tight leading-snug">
            {request.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start">
          <Button
            type="button"
            variant="outline"
            onClick={() => setInviteModalOpen(true)}
            className="h-11 rounded-xl border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-900 px-4 gap-2"
          >
            <Link2 className="h-4 w-4 text-emerald-600" />
            Tedarikçi Linki Oluştur
          </Button>
          <Button
            onClick={() => {
              setEditingQuote(null)
              setQuoteModalOpen(true)
            }}
            className="h-11 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-2 shadow-sm"
          >
            <Plus className="h-4 w-4 text-[#00E676]" />
            Firma Teklifi Ekle
          </Button>
        </div>
      </div>

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Main Column (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Firma Fiyat Teklifleri Bölümü */}
          <section className="rounded-2xl border border-neutral-200/90 bg-white shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-neutral-950 text-white flex items-center justify-center">
                  <Receipt className="h-4 w-4 text-[#00E676]" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-neutral-950">
                    Firma Fiyat Teklifleri & Dosyalar
                  </h2>
                  <p className="text-xs text-neutral-500">
                    {quotes.length > 0
                      ? `${quotes.length} firmadan teklif kaydedildi${selectedQuote ? ` · Seçilen: ${selectedQuote.supplier_name}` : ''}`
                      : 'Tedarikçilerden gelen fiyat tekliflerini ve teklif dosyalarını buraya ekleyin'}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingQuote(null)
                  setQuoteModalOpen(true)
                }}
                className="rounded-xl border-neutral-200 text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Teklif Ekle
              </Button>
            </div>

            <div className="p-5">
              {quotesLoading ? (
                <div className="py-8 flex justify-center">
                  <Loading />
                </div>
              ) : quotes.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingQuote(null)
                    setQuoteModalOpen(true)
                  }}
                  className="w-full group rounded-2xl border border-dashed border-neutral-300 hover:border-neutral-950 bg-neutral-50/50 hover:bg-neutral-50 transition-all py-10 px-6 flex flex-col items-center justify-center text-center"
                >
                  <div className="h-11 w-11 rounded-2xl bg-white border border-neutral-200 flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
                    <Plus className="h-5 w-5 text-neutral-800" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-neutral-900">
                    Henüz firma teklifi girilmedi
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 max-w-sm">
                    Firmalardan gelen fiyat tekliflerini, teslim/ödeme koşullarını ve PDF/Excel teklif dosyalarını yükleyin.
                  </p>
                </button>
              ) : (
                <div className="space-y-4">
                  {quotes.map((quote) => {
                    const isLowest = lowestQuoteId === quote.id
                    const isBusy = busyQuoteId === quote.id

                    return (
                      <div
                        key={quote.id}
                        className={cn(
                          'rounded-2xl border p-4 sm:p-5 transition-all space-y-4',
                          quote.is_selected
                            ? 'border-emerald-400 bg-emerald-50/25 ring-1 ring-emerald-400/30'
                            : 'border-neutral-200/90 bg-white hover:border-neutral-300'
                        )}
                      >
                        {/* Quote Top Row */}
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-semibold text-neutral-950">
                                {quote.supplier_name}
                              </h3>
                              {quote.is_selected && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-semibold">
                                  <Award className="h-3 w-3" />
                                  Seçilen Teklif
                                </span>
                              )}
                              {isLowest && !quote.is_selected && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                  En Düşük Fiyat
                                </span>
                              )}
                              {quote.source === 'supplier_link' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200/80 text-[11px] font-medium">
                                  <Globe className="h-3 w-3" />
                                  Tedarikçi Linki
                                </span>
                              )}
                            </div>

                            {/* Contact Info */}
                            {(quote.contact_person ||
                              quote.contact_phone ||
                              quote.contact_email) && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                                {quote.contact_person && (
                                  <span className="inline-flex items-center gap-1">
                                    <User className="h-3 w-3 text-neutral-400" />
                                    {quote.contact_person}
                                  </span>
                                )}
                                {quote.contact_phone && (
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="h-3 w-3 text-neutral-400" />
                                    {quote.contact_phone}
                                  </span>
                                )}
                                {quote.contact_email && (
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="h-3 w-3 text-neutral-400" />
                                    {quote.contact_email}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Price */}
                          <div className="sm:text-right shrink-0">
                            <p className="text-xl font-bold text-neutral-950 tracking-tight">
                              {formatTenderCurrency(quote.total_amount, quote.currency)}
                            </p>
                            <span className="text-[11px] font-medium text-neutral-500">
                              {quote.vat_included ? 'KDV Dahil' : '+ KDV Hariç'}
                            </span>
                          </div>
                        </div>

                        {/* Commercial Terms */}
                        {(quote.delivery_time ||
                          quote.payment_terms ||
                          quote.valid_until) && (
                          <div className="flex flex-wrap gap-2 text-xs">
                            {quote.delivery_time && (
                              <span className="px-2.5 py-1 rounded-lg bg-neutral-100/90 text-neutral-700 font-medium">
                                Teslim: {quote.delivery_time}
                              </span>
                            )}
                            {quote.payment_terms && (
                              <span className="px-2.5 py-1 rounded-lg bg-neutral-100/90 text-neutral-700 font-medium">
                                Ödeme: {quote.payment_terms}
                              </span>
                            )}
                            {quote.valid_until && (
                              <span className="px-2.5 py-1 rounded-lg bg-neutral-100/90 text-neutral-700 font-medium">
                                Geçerlilik:{' '}
                                {new Date(quote.valid_until).toLocaleDateString('tr-TR')}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Kalem Bazlı Fiyatlar */}
                        {quote.item_prices && quote.item_prices.length > 0 && (
                          <div className="rounded-xl border border-neutral-200/70 bg-neutral-50/70 overflow-hidden">
                            <div className="divide-y divide-neutral-200/60 text-xs">
                              {quote.item_prices.map((ip, idx) => (
                                <div
                                  key={`${ip.item_id}-${idx}`}
                                  className="px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <span className="text-neutral-700 font-medium truncate">
                                    {ip.product_name}{' '}
                                    <span className="text-neutral-400 font-normal">
                                      ({ip.quantity} {ip.unit})
                                    </span>
                                  </span>
                                  <span className="text-neutral-900 font-semibold shrink-0">
                                    {formatTenderCurrency(ip.unit_price, quote.currency)} / {ip.unit}
                                    <span className="text-neutral-400 font-normal ml-2">
                                      = {formatTenderCurrency(ip.line_total, quote.currency)}
                                    </span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Notes */}
                        {quote.notes && (
                          <p className="text-xs text-neutral-600 leading-relaxed bg-neutral-50/70 rounded-xl px-3.5 py-2.5 border border-neutral-200/60">
                            {quote.notes}
                          </p>
                        )}

                        {/* Quote Files */}
                        {quote.files && quote.files.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {quote.files.map((file, fIdx) => (
                              <a
                                key={fIdx}
                                href={file.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-neutral-200 bg-white hover:border-neutral-950 transition-all text-xs"
                              >
                                <FileText className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                                <span className="font-medium text-neutral-800 max-w-[180px] truncate">
                                  {file.name}
                                </span>
                                <span className="text-[11px] text-neutral-400">
                                  {formatFileSize(file.size)}
                                </span>
                                <ExternalLink className="h-3 w-3 text-neutral-400 group-hover:text-neutral-950" />
                              </a>
                            ))}
                          </div>
                        )}

                        {/* Quote Actions Footer */}
                        <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-neutral-400">
                            {quote.created_by_name || 'Satın Alma'} ·{' '}
                            {new Date(quote.created_at).toLocaleDateString('tr-TR')}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant={quote.is_selected ? 'outline' : 'default'}
                              disabled={isBusy}
                              onClick={() => handleToggleSelectWinner(quote)}
                              className={cn(
                                'h-8 rounded-lg text-xs gap-1.5',
                                !quote.is_selected &&
                                  'bg-neutral-950 hover:bg-neutral-800 text-white'
                              )}
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Award className="h-3.5 w-3.5 text-[#00E676]" />
                              )}
                              {quote.is_selected ? 'Seçimi Kaldır' : 'Kazanan Seç'}
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingQuote(quote)
                                setQuoteModalOpen(true)
                              }}
                              className="h-8 w-8 p-0 rounded-lg text-neutral-500 hover:text-neutral-950"
                              title="Düzenle"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>

                            {confirmDeleteQuoteId === quote.id ? (
                              <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-0.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteQuote(quote.id)}
                                  className="h-6 rounded text-[11px] px-2"
                                >
                                  Sil
                                </Button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteQuoteId(null)}
                                  className="text-[11px] text-neutral-500 px-1"
                                >
                                  Vazgeç
                                </button>
                              </div>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteQuoteId(quote.id)}
                                className="h-8 w-8 p-0 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50"
                                title="Sil"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 2. Özel Ürün Kalemleri, Teknik Şartnameler & Fotoğraflar */}
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Özel Ürün Kalemleri ({request.items.length})
              </h2>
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

                  <div className="p-5 space-y-5">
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
                              <ExternalLink className="h-3.5 w-3.5 text-neutral-400 group-hover:text-neutral-950 shrink-0" />
                            </a>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-neutral-400 italic">
                          Ekli teknik şartname dosyası bulunmuyor.
                        </p>
                      )}
                    </div>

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
          </section>
        </div>

        {/* Right Sticky Column (4 cols) */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          {/* Satın Alma İşlem Paneli */}
          <div className="rounded-2xl border border-neutral-900/15 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-neutral-950 text-white flex items-center justify-center">
                <ShieldCheck className="h-4 w-4 text-[#00E676]" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-neutral-950">
                  Satın Alma İşlem Paneli
                </h2>
                <p className="text-[11px] text-neutral-500">
                  Durumu güncelleyin veya karar notu ekleyin
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { status: 'pending', label: 'Beklemede' },
                  { status: 'in_review', label: 'İncelemeye Al' },
                  { status: 'in_tender', label: 'İhaleye Çık' },
                  { status: 'completed', label: 'Tamamla' },
                  { status: 'cancelled', label: 'İptal / Reddet' },
                ] as Array<{ status: TenderRequestStatus; label: string }>
              ).map((opt) => {
                const active = effectiveTargetStatus === opt.status
                const meta = TENDER_STATUS_META[opt.status]
                return (
                  <button
                    key={opt.status}
                    type="button"
                    disabled={submittingAction}
                    onClick={() => setSelectedNextStatus(opt.status)}
                    className={cn(
                      'px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all border inline-flex items-center gap-1.5',
                      active
                        ? opt.status === 'cancelled'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                          : 'bg-neutral-950 text-white border-neutral-950 shadow-2xs'
                        : 'bg-neutral-50/70 text-neutral-600 border-neutral-200 hover:border-neutral-400 hover:text-neutral-950'
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        active && opt.status === 'cancelled' ? 'bg-white' : meta.dotClass
                      )}
                    />
                    {opt.label}
                  </button>
                )
              })}
            </div>

            <div className="space-y-2.5">
              <Textarea
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder="Karar gerekçesi veya satın alma notu ekleyin (opsiyonel)..."
                rows={3}
                className="rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs resize-none placeholder:font-light placeholder:text-neutral-400/80"
              />
              <Button
                type="button"
                disabled={!hasActionChanges || submittingAction}
                onClick={handlePurchasingAction}
                className="w-full h-10 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs gap-1.5"
              >
                {submittingAction ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00E676]" />
                ) : (
                  <Send className="h-3.5 w-3.5 text-[#00E676]" />
                )}
                İşlemi Kaydet
              </Button>
            </div>
          </div>

          {/* Dış Tedarikçi Teklif Linkleri */}
          <div className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-2xs space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-emerald-600" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-700">
                  Tedarikçi Linkleri ({invites.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInviteModalOpen(true)}
                className="h-7 rounded-lg text-[11px] px-2.5 border-neutral-200 gap-1"
              >
                <Plus className="h-3 w-3" />
                Yeni Link
              </Button>
            </div>

            {invites.length === 0 ? (
              <p className="text-xs text-neutral-500 leading-relaxed">
                Firmalara giriş yapmadan teklif gönderebilecekleri güvenli bir bağlantı oluşturun.
              </p>
            ) : (
              <div className="space-y-2">
                {invites.map((inv) => {
                  const isRevoked = Boolean(inv.revoked_at)
                  const isExpired = new Date(inv.expires_at).getTime() < Date.now()
                  const isExhausted =
                    !inv.allow_multiple && inv.submission_count >= (inv.max_submissions || 1)
                  const isActive = !isRevoked && !isExpired && !isExhausted

                  return (
                    <div
                      key={inv.id}
                      className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-neutral-900 truncate">
                            {inv.label || (inv.allow_multiple ? 'Çoklu Tedarikçi Linki' : 'Tek Kullanımlık Link')}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-neutral-500">
                            <span>{inv.submission_count} teklif geldi</span>
                            <span>·</span>
                            <span>
                              Son: {new Date(inv.expires_at).toLocaleDateString('tr-TR')}
                            </span>
                            {inv.has_pin && (
                              <span className="inline-flex items-center gap-0.5 text-neutral-700 font-medium">
                                · <KeyRound className="h-2.5 w-2.5" /> PIN
                              </span>
                            )}
                          </div>
                        </div>

                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0',
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : isRevoked
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-neutral-100 text-neutral-500 border-neutral-200'
                          )}
                        >
                          {isActive
                            ? 'Aktif'
                            : isRevoked
                              ? 'İptal'
                              : isExhausted
                                ? 'Kullanıldı'
                                : 'Süresi Doldu'}
                        </span>
                      </div>

                      {isActive && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            disabled={revokingInviteId === inv.id}
                            onClick={() => handleRevokeInvite(inv.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                          >
                            {revokingInviteId === inv.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ShieldOff className="h-3 w-3" />
                            )}
                            Bağlantıyı İptal Et
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* İhale Bilgileri Kartı */}
          <div className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-2xs space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Talep Bilgileri
            </h3>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-neutral-400" />
                  Proje / Şantiye
                </span>
                <span className="font-semibold text-neutral-900 text-right">
                  {request.site_name || 'Genel'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-neutral-400" />
                  Talep Eden
                </span>
                <span className="font-semibold text-neutral-900 text-right">
                  {request.requester_name || 'Kullanıcı'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-neutral-400" />
                  Hedef Termin
                </span>
                <span className="font-semibold text-neutral-900">
                  {request.target_delivery_date
                    ? new Date(request.target_delivery_date).toLocaleDateString('tr-TR')
                    : 'Belirtilmedi'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 flex items-center gap-1.5">
                  <Wallet className="h-3.5 w-3.5 text-neutral-400" />
                  Tahmini Bütçe
                </span>
                <span className="font-semibold text-neutral-900">
                  {formatTenderCurrency(request.estimated_budget, request.currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-neutral-400" />
                  Oluşturulma
                </span>
                <span className="font-medium text-neutral-700">
                  {new Date(request.created_at).toLocaleDateString('tr-TR')}
                </span>
              </div>
            </div>

            {(request.description || request.notes) && (
              <div className="pt-3 border-t border-neutral-100 space-y-2.5 text-xs">
                {request.description && (
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                      İhale Kapsamı
                    </span>
                    <p className="text-neutral-700 leading-relaxed whitespace-pre-line">
                      {request.description}
                    </p>
                  </div>
                )}
                {request.notes && (
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                      Talep Eden Notu
                    </span>
                    <p className="text-neutral-600">{request.notes}</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* İşlem Geçmişi */}
          {request.actions && request.actions.length > 0 && (
            <div className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-2xs space-y-3">
              <div className="flex items-center gap-2">
                <History className="h-3.5 w-3.5 text-neutral-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  İşlem Geçmişi ({request.actions.length})
                </h3>
              </div>
              <div className="divide-y divide-neutral-100 -mx-1">
                {request.actions.map((act) => {
                  const toMeta = act.to_status
                    ? TENDER_STATUS_META[act.to_status]
                    : null
                  const isCancel = act.action_type === 'cancelled'
                  return (
                    <div key={act.id} className="py-2.5 px-1 flex items-start gap-2.5 text-xs">
                      {isCancel ? (
                        <XCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-neutral-900">
                            {act.actor_name || 'Kullanıcı'}
                          </span>
                          {toMeta && act.action_type !== 'note_added' && (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border',
                                toMeta.badgeClass
                              )}
                            >
                              {toMeta.label}
                            </span>
                          )}
                        </div>
                        {act.note && (
                          <p className="mt-0.5 text-neutral-600 leading-relaxed">
                            {act.note}
                          </p>
                        )}
                        <span className="text-[10px] text-neutral-400 block mt-1">
                          {new Date(act.created_at).toLocaleString('tr-TR', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Supplier Quote Modal */}
      <AddTenderQuoteModal
        open={quoteModalOpen}
        onOpenChange={setQuoteModalOpen}
        tenderRequestId={request.id}
        tenderItems={request.items}
        defaultCurrency={request.currency}
        supplierSuggestions={supplierSuggestions}
        editingQuote={editingQuote}
        onSaved={() => {
          void mutateQuotes()
        }}
        showToast={showToast}
      />

      {/* Create External Supplier Invite Link Modal */}
      <CreateTenderInviteModal
        open={inviteModalOpen}
        onOpenChange={setInviteModalOpen}
        tenderRequestId={request.id}
        tenderNumber={request.tender_number}
        tenderTitle={request.title}
        onCreated={() => {
          void mutateInvites()
        }}
        showToast={showToast}
      />

      {/* Lightbox Modal */}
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
                className="absolute top-3 right-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center backdrop-blur-xs"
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
                                (prev.index - 1 + prev.photos.length) %
                                prev.photos.length,
                            }
                          : null
                      )
                    }
                    className="absolute left-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center backdrop-blur-xs"
                    aria-label="Önceki"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index + 1) % prev.photos.length,
                            }
                          : null
                      )
                    }
                    className="absolute right-3 h-10 w-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center backdrop-blur-xs"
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
    </div>
  )
}
