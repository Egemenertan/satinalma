'use client'

import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchCombobox } from './SearchCombobox'
import { chipClass, fieldSmClass, labelClass } from './surface'
import type { AllocatedLineStatement } from '@/lib/linasoft/invoice-math'
import type { DraftLine, LinasoftKdvRate, LinasoftStokItem } from './types'

const STATUS_LABEL: Record<DraftLine['matchStatus'], { label: string; tone: 'green' | 'muted' }> = {
  code: { label: 'Kart bağlı', tone: 'green' },
  suggested: { label: 'Kart önerildi', tone: 'muted' },
  manual: { label: 'Kart seçildi', tone: 'green' },
  missing: { label: 'Kart yok', tone: 'muted' },
}

interface InvoiceLineRowProps {
  index: number
  line: DraftLine
  amounts: AllocatedLineStatement
  kdvListesi: LinasoftKdvRate[]
  onChange: (next: DraftLine) => void
  onRemove: () => void
  onSearchProducts: (query: string) => Promise<LinasoftStokItem[]>
}

function money(value: number) {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function InvoiceLineRow({ index, line, amounts, kdvListesi, onChange, onRemove, onSearchProducts }: InvoiceLineRowProps) {
  const status = STATUS_LABEL[line.matchStatus]
  const printed = line.scanned.lineTotal
  const printedMatches = Math.abs(printed - amounts.grand) <= 0.05 || Math.abs(printed - amounts.subtotal) <= 0.05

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
  }

  return (
    <div className="flex gap-4 border-t border-neutral-200 py-6 first:border-t-0">
      <div className="w-8 shrink-0 pt-1 text-sm font-semibold tabular-nums text-emerald-600">{index}.</div>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-4 lg:grid-cols-12 lg:items-start">
      <div className="col-span-2 sm:col-span-4 lg:col-span-4">
        <div className="mb-2 flex items-center gap-2">
          <span className={status.tone === 'green' ? 'text-xs font-medium text-emerald-600' : 'text-xs font-medium text-neutral-400'}>
            {status.label}
          </span>
          {line.codeWarning && <span className="text-xs text-neutral-400">{line.codeWarning}</span>}
        </div>
        <Input
          value={line.productName}
          onChange={(event) => onChange({ ...line, productName: event.target.value })}
          className={`${fieldSmClass} font-medium`}
        />
        <p className="mt-1.5 text-xs text-neutral-400">
          {line.stokId ? line.stokAdi : 'Stok kartı bağlı değil'}
          {line.scanned.productCode ? ` · ${line.scanned.productCode}` : ''}
        </p>
        <div className="mt-2">
          <SearchCombobox<LinasoftStokItem>
            placeholder="Stok kartı bağla"
            onSearch={onSearchProducts}
            getKey={(item) => item.stokId}
            onSelect={applyProduct}
            renderOption={(item) => (
              <div>
                <div className="font-medium text-neutral-950">{item.adi}</div>
                <div className="text-xs text-neutral-400">{item.kodu || 'Kodsuz'} · {item.barkod || 'barkod yok'}</div>
              </div>
            )}
          />
        </div>
        {line.candidates.length > 0 && line.matchStatus === 'missing' && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {line.candidates.slice(0, 3).map((candidate) => (
              <button key={candidate.stokId} type="button" onClick={() => applyProduct(candidate)} className={chipClass}>
                {candidate.adi}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="lg:col-span-2">
        <label className={labelClass}>Miktar</label>
        <Input
          type="number"
          step="0.001"
          value={line.quantity}
          onChange={(event) => onChange({ ...line, quantity: Number(event.target.value) || 0 })}
          className={fieldSmClass}
        />
        <p className="mt-1 text-[11px] text-neutral-400">{line.birimAdi || 'Birim yok'}</p>
      </div>
      <div className="lg:col-span-2">
        <label className={labelClass}>Birim fiyat</label>
        <Input
          type="number"
          step="0.01"
          value={line.unitPrice}
          onChange={(event) => onChange({ ...line, unitPrice: Number(event.target.value) || 0 })}
          className={fieldSmClass}
        />
      </div>
      <div>
        <label className={labelClass}>İskonto</label>
        <Input
          type="number"
          step="0.01"
          value={line.discount}
          onChange={(event) => onChange({ ...line, discount: Number(event.target.value) || 0 })}
          className={fieldSmClass}
        />
      </div>
      <div>
        <label className={labelClass}>KDV</label>
        <Select value={line.vatRate ? String(line.vatRate) : undefined} onValueChange={(value) => onChange({ ...line, vatRate: Number(value) })}>
          <SelectTrigger className={fieldSmClass}>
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
      <div className="col-span-2 flex items-start justify-between gap-3 sm:col-span-4 lg:col-span-2">
        <div>
          <p className={labelClass}>Tutar</p>
          <p className="text-sm font-semibold tabular-nums text-neutral-950">
            {money(printedMatches && printed > 0 ? printed : amounts.grand)}
          </p>
          <p className="mt-0.5 text-[11px] tabular-nums text-neutral-400">
            {money(amounts.subtotal)} − {money(amounts.discount)} + {money(amounts.vat)}
          </p>
          {!printedMatches && printed > 0 && (
            <p className="mt-0.5 text-[11px] text-neutral-500">Faturada {money(printed)}</p>
          )}
        </div>
        <button type="button" onClick={onRemove} className="mt-6 text-xs font-medium text-neutral-400 hover:text-emerald-700">
          Sil
        </button>
      </div>
    </div>
    </div>
  )
}
