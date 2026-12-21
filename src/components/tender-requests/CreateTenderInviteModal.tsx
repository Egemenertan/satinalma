'use client'

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Users,
  UserCheck,
  X,
} from 'lucide-react'

interface CreateTenderInviteModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tenderRequestId: string
  tenderNumber: string
  tenderTitle: string
  onCreated: () => void
  showToast: (message: string, type: 'success' | 'error' | 'info') => void
}

const EXPIRY_OPTIONS = [
  { days: 3, label: '3 Gün' },
  { days: 7, label: '7 Gün' },
  { days: 14, label: '14 Gün' },
  { days: 30, label: '30 Gün' },
] as const

export function CreateTenderInviteModal({
  open,
  onOpenChange,
  tenderRequestId,
  tenderNumber,
  tenderTitle,
  onCreated,
  showToast,
}: CreateTenderInviteModalProps) {
  const [label, setLabel] = useState('')
  const [allowMultiple, setAllowMultiple] = useState(true)
  const [expiresInDays, setExpiresInDays] = useState(7)
  const [requirePin, setRequirePin] = useState(false)
  const [customPin, setCustomPin] = useState('')

  const [creating, setCreating] = useState(false)
  const [result, setResult] = useState<{
    shareUrl: string
    pin: string | null
    expiresAt: string
  } | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [copiedMsg, setCopiedMsg] = useState(false)

  useEffect(() => {
    if (!open) {
      setLabel('')
      setAllowMultiple(true)
      setExpiresInDays(7)
      setRequirePin(false)
      setCustomPin('')
      setCreating(false)
      setResult(null)
      setCopiedUrl(false)
      setCopiedMsg(false)
    }
  }, [open])

  const handleCreate = async () => {
    if (creating) return
    if (requirePin && customPin.trim() && !/^\d{4,8}$/.test(customPin.trim())) {
      showToast('Erişim kodu 4-8 haneli yalnızca rakam olmalıdır', 'error')
      return
    }

    setCreating(true)
    try {
      const res = await fetch('/api/tender-invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenderRequestId,
          label: label.trim() || undefined,
          allowMultiple,
          expiresInDays,
          requirePin,
          customPin: customPin.trim() || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        throw new Error(data?.error || 'Bağlantı oluşturulamadı')
      }

      setResult({
        shareUrl: data.shareUrl,
        pin: data.pin || null,
        expiresAt: data.invite?.expires_at,
      })
      onCreated()
      showToast('Güvenli tedarikçi teklif linki oluşturuldu', 'success')
    } catch (err: any) {
      showToast(err?.message || 'Bağlantı oluşturulamadı', 'error')
    } finally {
      setCreating(false)
    }
  }

  const copyToClipboard = async (text: string, type: 'url' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text)
      if (type === 'url') {
        setCopiedUrl(true)
        setTimeout(() => setCopiedUrl(false), 2000)
      } else {
        setCopiedMsg(true)
        setTimeout(() => setCopiedMsg(false), 2000)
      }
      showToast('Panoya kopyalandı', 'success')
    } catch {
      showToast('Kopyalama başarısız oldu', 'error')
    }
  }

  const shareMessage = result
    ? [
        `Merhaba,`,
        `${tenderNumber} - "${tenderTitle}" ihale talebimiz için teknik şartnameleri inceleyip fiyat teklifinizi aşağıdaki güvenli bağlantıdan iletebilirsiniz:`,
        ``,
        result.shareUrl,
        result.pin ? `Erişim Kodu (PIN): ${result.pin}` : null,
        result.expiresAt
          ? `Son Geçerlilik: ${new Date(result.expiresAt).toLocaleDateString('tr-TR')}`
          : null,
      ]
        .filter((line) => line !== null)
        .join('\n')
    : ''

  return (
    <Dialog open={open} onOpenChange={(next) => !creating && onOpenChange(next)}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-black/45 backdrop-blur-xs"
        className="max-w-lg p-0 gap-0 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-neutral-950 text-white flex items-center justify-center">
              <Link2 className="h-4 w-4 text-[#00E676]" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-neutral-950">
                {result ? 'Tedarikçi Linki Hazır' : 'Tedarikçi Teklif Linki Oluştur'}
              </DialogTitle>
              <p className="text-xs text-neutral-500 mt-0.5">
                {tenderNumber} · Giriş yapmadan güvenli teklif toplama
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={() => onOpenChange(false)}
            className="h-8 w-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        {!result ? (
          <div className="p-6 space-y-5">
            {/* Kullanım Tipi */}
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Bağlantı Kullanım Modu
              </Label>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAllowMultiple(true)}
                  className={cn(
                    'text-left rounded-xl p-3 border transition-all',
                    allowMultiple
                      ? 'border-neutral-950 bg-neutral-950 text-white shadow-2xs'
                      : 'border-neutral-200 bg-neutral-50/50 text-neutral-700 hover:border-neutral-300'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Users
                      className={cn(
                        'h-4 w-4',
                        allowMultiple ? 'text-[#00E676]' : 'text-neutral-500'
                      )}
                    />
                    <span className="text-xs font-semibold">Çoklu Tedarikçi</span>
                  </div>
                  <p
                    className={cn(
                      'text-[11px] mt-1 leading-snug',
                      allowMultiple ? 'text-neutral-300' : 'text-neutral-500'
                    )}
                  >
                    Aynı linki 10+ firmaya gönderin, hepsi ayrı teklif girsin
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setAllowMultiple(false)}
                  className={cn(
                    'text-left rounded-xl p-3 border transition-all',
                    !allowMultiple
                      ? 'border-neutral-950 bg-neutral-950 text-white shadow-2xs'
                      : 'border-neutral-200 bg-neutral-50/50 text-neutral-700 hover:border-neutral-300'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <UserCheck
                      className={cn(
                        'h-4 w-4',
                        !allowMultiple ? 'text-[#00E676]' : 'text-neutral-500'
                      )}
                    />
                    <span className="text-xs font-semibold">Tek Kullanımlık</span>
                  </div>
                  <p
                    className={cn(
                      'text-[11px] mt-1 leading-snug',
                      !allowMultiple ? 'text-neutral-300' : 'text-neutral-500'
                    )}
                  >
                    Tek bir firma teklif gönderdiğinde link otomatik kilitlenir
                  </p>
                </button>
              </div>
            </div>

            {/* Geçerlilik Süresi */}
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Geçerlilik Süresi
              </Label>
              <div className="mt-2 grid grid-cols-4 gap-2">
                {EXPIRY_OPTIONS.map((opt) => {
                  const active = expiresInDays === opt.days
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setExpiresInDays(opt.days)}
                      className={cn(
                        'h-9 rounded-xl text-xs font-semibold border transition-all',
                        active
                          ? 'bg-neutral-950 text-white border-neutral-950'
                          : 'bg-neutral-50/60 text-neutral-600 border-neutral-200 hover:border-neutral-400'
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Opsiyonel PIN */}
            <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="h-4 w-4 text-neutral-600" />
                  <div>
                    <p className="text-xs font-semibold text-neutral-900">
                      6 Haneli Erişim Kodu (PIN) Ekle
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      Opsiyonel ek güvenlik katmanı — link açılsa bile PIN sorar
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRequirePin((v) => !v)}
                  className={cn(
                    'h-6 w-11 rounded-full transition-colors p-0.5 shrink-0',
                    requirePin ? 'bg-neutral-950' : 'bg-neutral-300'
                  )}
                  aria-pressed={requirePin}
                >
                  <span
                    className={cn(
                      'block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
                      requirePin ? 'translate-x-5' : 'translate-x-0'
                    )}
                  />
                </button>
              </div>

              {requirePin && (
                <Input
                  value={customPin}
                  onChange={(e) => setCustomPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Boş bırakırsanız otomatik 6 haneli kod üretilir"
                  className="h-9 rounded-xl border-neutral-200 bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
                />
              )}
            </div>

            {/* Etiket */}
            <div>
              <Label className="text-xs font-medium text-neutral-600">
                Link Etiketi (Opsiyonel)
              </Label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Örn: 1. Tur Teklif Toplama veya X Firması"
                className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-xs placeholder:font-light placeholder:text-neutral-400/80"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={creating}
                onClick={() => onOpenChange(false)}
                className="rounded-xl text-neutral-600"
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                disabled={creating}
                onClick={handleCreate}
                className="rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-1.5"
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#00E676]" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-[#00E676]" />
                )}
                Güvenli Link Oluştur
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-6 space-y-5">
            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                <ShieldCheck className="h-4 w-4" />
                Bu bağlantı yalnızca bir kez tam haliyle gösterilir — şimdi kopyalayın.
              </div>

              <div className="rounded-xl bg-white border border-neutral-200 px-3 py-2.5 text-xs font-mono text-neutral-800 break-all select-all">
                {result.shareUrl}
              </div>

              {result.pin && (
                <div className="flex items-center justify-between rounded-xl bg-white border border-neutral-200 px-3.5 py-2.5">
                  <span className="text-xs text-neutral-500">Erişim Kodu (PIN)</span>
                  <span className="font-mono text-base font-bold tracking-[0.2em] text-neutral-950">
                    {result.pin}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Button
                type="button"
                onClick={() => copyToClipboard(result.shareUrl, 'url')}
                className="h-10 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs gap-1.5"
              >
                {copiedUrl ? (
                  <Check className="h-3.5 w-3.5 text-[#00E676]" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#00E676]" />
                )}
                {copiedUrl ? 'Link Kopyalandı' : 'Linki Kopyala'}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => copyToClipboard(shareMessage, 'msg')}
                className="h-10 rounded-xl border-neutral-200 text-xs gap-1.5"
              >
                {copiedMsg ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5" />
                )}
                {copiedMsg ? 'Mesaj Kopyalandı' : 'Davet Mesajını Kopyala'}
              </Button>
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                className="rounded-xl text-xs text-neutral-600"
              >
                Kapat
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
