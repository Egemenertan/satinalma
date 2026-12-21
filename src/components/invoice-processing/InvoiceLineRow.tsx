'use client'

import { useState } from 'react'
import { CheckCircle2, Link2, Sparkles, Trash2, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchCombobox } from './SearchCombobox'
import { chipClass, fieldSmClass, labelClass } from './surface'
import type { AllocatedLineStatement } from '@/lib/linasoft/invoice-math'
import type { DraftLine, LinasoftKdvRate, LinasoftStokItem } from './types'

const STATUS_META: Record<DraftLine['matchStatus'], { label: string; className: string }> = {
  remembered: { label: 'Önceki eşleşme', className: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  code: { label: 'Kart bağlı', className: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  manual: { label: 'Kart seçildi', className: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  suggested: { label: 'Önerilen kart', className: 'bg-sky-50 text-sky-700 border-sky-200/70' },
  missing: { label: 'Yeni kart açılacak', className: 'bg-amber-50 text-amber-700 border-amber-200/80' },
}

interface InvoiceLineRowProps {
  index: number
  line: DraftLine
  amounts: AllocatedLineStatement
  kdvListesi: LinasoftKdvRate[]
  stokBirimListesi: { birimId: number; adi: string }[]
  onChange: (next: DraftLine) => void
  onRemove: () => void
  onSearchProducts: (query: string) => Promise<LinasoftStokItem[]>
}

function money(value: number) {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function InvoiceLineRow({
  index,
  line,
  amounts,
  kdvListesi,
  stokBirimListesi,
  onChange,
  onRemove,
  onSearchProducts,
}: InvoiceLineRowProps) {
  const [searching, setSearching] = useState(false)
  const status = STATUS_META[line.matchStatus]
  const printed = line.scanned.lineTotal
  const printedMatches = Math.abs(printed - amounts.grand) <= 0.05 || Math.abs(printed - amounts.subtotal) <= 0.05
  const defaultBirim = stokBirimListesi.find((b) => b.adi.toLocaleUpperCase('tr-TR') === 'ADET') ?? stokBirimListesi[0]
  const activeBirimId = line.stokBirimId ?? defaultBirim?.birimId ?? null

  const applyProduct = (product: LinasoftStokItem) => {
    onChange({
      ...line,
      matchStatus: 'manual',
      productName: line.productName || product.adi,
      stokId: product.stokId,
      stokAdi: product.adi,
      stokBirimId: product.birimId,
      birimAdi: product.birimAdi,
    })
    setSearching(false)
  }

  const unlinkProduct = () => {
    onChange({
      ...line,
      matchStatus: 'missing',
      stokId: null,
      stokAdi: '',
      stokBirimId: defaultBirim?.birimId ?? null,
      birimAdi: defaultBirim?.adi ?? '',
    })
    setSearching(false)
  }

  return (
    <div className="border-t border-neutral-100 py-5 first:border-t-0 first:pt-2 last:pb-1">
      <div className="flex items-start gap-3">
        <div className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-medium tabular-nums text-neutral-600">
          {index}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          {/* Üst satır: Durum rozeti + silme */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${status.className}`}>
                {line.stokId ? <CheckCircle2 className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                {status.label}
              </span>
              {line.scanned.productCode && (
                <span className="text-xs text-neutral-400">Kod: {line.scanned.productCode}</span>
              )}
              {line.codeWarning && <span className="text-xs text-amber-600">{line.codeWarning}</span>}
            </div>
            <button
              type="button"
              onClick={onRemove}
              aria-label={`${index}. satırı sil`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sil</span>
            </button>
          </div>

          {/* Alanlar: Ürün + Sayısal değerler */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 lg:grid-cols-12 lg:items-start">
            {/* Ürün adı ve Linasoft stok bağlantısı */}
            <div className="col-span-2 sm:col-span-6 lg:col-span-5 space-y-2">
              <div>
                <label className={labelClass}>Ürün / Hizmet adı</label>
                <Input
                  value={line.productName}
                  onChange={(event) => onChange({ ...line, productName: event.target.value })}
                  placeholder="Ürün veya hizmet açıklaması"
                  className={fieldSmClass}
                />
              </div>

              {/* Stok kartı kontrolü */}
              {line.stokId && !searching ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200/80 bg-neutral-50/80 px-2.5 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center gap-1.5 text-neutral-700">
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span className="truncate" title={line.stokAdi}>
                      {line.stokAdi}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSearching(true)}
                      className="text-xs text-neutral-500 transition-colors hover:text-neutral-900"
                    >
                      Değiştir
                    </button>
                    <button
                      type="button"
                      onClick={unlinkProduct}
                      title="Stok bağlantısını kaldır"
                      aria-label="Stok bağlantısını kaldır"
                      className="rounded p-0.5 text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-neutral-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <SearchCombobox<LinasoftStokItem>
                      autoFocus={searching}
                      placeholder="Mevcut stok kartı ara…"
                      onSearch={onSearchProducts}
                      getKey={(item) => item.stokId}
                      onSelect={applyProduct}
                      className="flex-1"
                      renderOption={(item) => (
                        <div>
                          <div className="text-sm text-neutral-900">{item.adi}</div>
                          <div className="text-xs text-neutral-400">
                            {item.kodu ? `Kod ${item.kodu}` : 'Kodsuz'}
                            {item.birimAdi ? ` · ${item.birimAdi}` : ''}
                            {item.barkod ? ` · ${item.barkod}` : ''}
                          </div>
                        </div>
                      )}
                    />
                    {searching && line.stokId && (
                      <button
                        type="button"
                        onClick={() => setSearching(false)}
                        className="shrink-0 text-xs text-neutral-400 hover:text-neutral-700"
                      >
                        Vazgeç
                      </button>
                    )}
                  </div>
                  {line.candidates.length > 0 && !line.stokId && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-neutral-400">Yakın kartlar:</span>
                      {line.candidates.slice(0, 3).map((candidate) => (
                        <button key={candidate.stokId} type="button" onClick={() => applyProduct(candidate)} className={chipClass}>
                          {candidate.adi}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Miktar + Birim */}
            <div className="col-span-1 sm:col-span-2 lg:col-span-2">
              <label className={labelClass}>Miktar</label>
              <Input
                type="number"
                step="0.001"
                value={line.quantity}
                onChange={(event) => onChange({ ...line, quantity: Number(event.target.value) || 0 })}
                placeholder="0"
                className={`${fieldSmClass} tabular-nums`}
              />
              {line.stokId ? (
                <p className="mt-1 text-[11px] text-neutral-400">{line.birimAdi || 'ADET'}</p>
              ) : stokBirimListesi.length > 0 ? (
                <div className="mt-1.5">
                  <Select
                    value={activeBirimId ? String(activeBirimId) : undefined}
                    onValueChange={(value) => {
                      const birim = stokBirimListesi.find((item) => item.birimId === Number(value))
                      onChange({ ...line, stokBirimId: Number(value), birimAdi: birim?.adi || '' })
                    }}
                  >
                    <SelectTrigger className="h-7 w-full rounded-lg border border-neutral-200 bg-neutral-50 px-2 text-[11px] font-normal text-neutral-700 shadow-none data-[placeholder]:font-normal data-[placeholder]:text-neutral-400">
                      <SelectValue placeholder="Birim" />
                    </SelectTrigger>
                    <SelectContent>
                      {stokBirimListesi.map((birim) => (
                        <SelectItem key={birim.birimId} value={String(birim.birimId)}>
                          {birim.adi}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <p className="mt-1 text-[11px] text-neutral-400">ADET</p>
              )}
            </div>

            {/* Birim fiyat */}
            <div className="col-span-1 sm:col-span-2 lg:col-span-2">
              <label className={labelClass}>Birim fiyat</label>
              <Input
                type="number"
                step="0.01"
                value={line.unitPrice}
                onChange={(event) => onChange({ ...line, unitPrice: Number(event.target.value) || 0 })}
                placeholder="0,00"
                className={`${fieldSmClass} tabular-nums`}
              />
            </div>

            {/* İskonto % */}
            <div className="col-span-1 sm:col-span-1 lg:col-span-1">
              <label className={labelClass}>İsk. %</label>
              <Input
                type="number"
                step="0.01"
                value={line.discount}
                onChange={(event) => onChange({ ...line, discount: Number(event.target.value) || 0 })}
                placeholder="0"
                className={`${fieldSmClass} tabular-nums`}
              />
            </div>

            {/* KDV */}
            <div className="col-span-1 sm:col-span-1 lg:col-span-1">
              <label className={labelClass}>KDV</label>
              <Select
                value={line.vatRate != null ? String(line.vatRate) : undefined}
                onValueChange={(value) => onChange({ ...line, vatRate: Number(value) })}
              >
                <SelectTrigger className={`${fieldSmClass} px-2`}>
                  <SelectValue placeholder="%" />
                </SelectTrigger>
                <SelectContent>
                  {kdvListesi.map((rate) => (
                    <SelectItem key={rate.kdvId} value={String(rate.oran)}>
                      %{rate.oran}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Satır tutarı */}
            <div className="col-span-2 sm:col-span-6 lg:col-span-1 lg:text-right">
              <p className={labelClass}>Tutar</p>
              <p className="pt-1.5 text-sm font-semibold tabular-nums text-neutral-900">
                {money(printedMatches && printed > 0 ? printed : amounts.grand)}
              </p>
              {!printedMatches && printed > 0 && (
                <p className="mt-0.5 text-[11px] text-amber-600">Basılı: {money(printed)}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
