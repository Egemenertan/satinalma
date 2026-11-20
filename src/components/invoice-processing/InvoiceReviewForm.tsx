'use client'

import { Loader2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchCombobox } from './SearchCombobox'
import { InvoiceLineRow } from './InvoiceLineRow'
import { chipClass, fieldClass, labelClass, panelClass, primaryButtonClass } from './surface'
import { invoiceStatement, lineOwnStatement, printedLineAmountOk, type PriceBasis } from '@/lib/linasoft/invoice-math'
import { CURRENCY_OPTIONS, type DraftLine, type InvoiceMetaResponse, type LinasoftCariListItem, type LinasoftStokItem, type MatchedInvoice } from './types'

export interface InvoiceHeaderState {
  printedSupplierName: string
  cariKartId: number | null
  cariUnvani: string
  invoiceNo: string
  invoiceDate: string
  dueDate: string
  paraCinsiId: number
  projeId: number | null
  faturaSubeId: number | null
  stokDepoId: number | null
  aciklama: string
}

interface InvoiceReviewFormProps {
  matched: MatchedInvoice
  meta: InvoiceMetaResponse
  header: InvoiceHeaderState
  onHeaderChange: (next: InvoiceHeaderState) => void
  lines: DraftLine[]
  priceBasis: PriceBasis
  onPriceBasisChange: (next: PriceBasis) => void
  onLinesChange: (next: DraftLine[]) => void
  onSearchSuppliers: (query: string) => Promise<LinasoftCariListItem[]>
  onSearchProducts: (query: string) => Promise<LinasoftStokItem[]>
  onSubmit: () => void
  submitting: boolean
  submitError: string | null
}

function toAmountInputs(lines: DraftLine[]) {
  return lines.map((line) => ({
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discounts: line.discount > 0 ? [line.discount] : [],
    vatRate: line.vatRate,
  }))
}

export function InvoiceReviewForm({
  matched,
  meta,
  header,
  onHeaderChange,
  lines,
  priceBasis,
  onPriceBasisChange,
  onLinesChange,
  onSearchSuppliers,
  onSearchProducts,
  onSubmit,
  submitting,
  submitError,
}: InvoiceReviewFormProps) {
  const amountInputs = toAmountInputs(lines)
  const linesUntouched =
    lines.length === matched.invoice.lines.length &&
    lines.every((line) => {
      const scannedDiscount = line.scanned.discounts[0] ?? 0
      return (
        line.quantity === line.scanned.quantity &&
        line.unitPrice === line.scanned.unitPrice &&
        line.discount === scannedDiscount &&
        line.vatRate === line.scanned.vatRate
      )
    })
  const printedForLines = linesUntouched ? matched.invoice.totals : undefined
  const statement = invoiceStatement(amountInputs, priceBasis, printedForLines)
  const lineStatements = amountInputs.map((line) => lineOwnStatement(line, priceBasis))
  const printedTotal = matched.invoice.totals.grand || 0
  const totalMismatch = printedTotal > 0 && Math.abs(statement.grand - printedTotal) > Math.max(1, printedTotal * 0.01)
  const otherSuppliers = matched.supplierCandidates.filter((candidate) => candidate.cariKartId !== header.cariKartId)
  const projects = meta.projeListesi ?? []

  const submitBlockers = [
    header.cariKartId == null ? 'Linasoft cari kartı seçilmedi.' : null,
    header.projeId == null ? (projects.length === 0 ? 'Proje listesi alınamadı.' : 'Proje seçilmedi.') : null,
    header.faturaSubeId == null ? 'Fatura şubesi seçilmedi.' : null,
    header.stokDepoId == null ? 'Depo seçilmedi.' : null,
    header.invoiceDate.length !== 10 ? 'Fatura tarihi eksik.' : null,
    lines.length === 0 ? 'En az bir satır gerekli.' : null,
  ].filter((item): item is string => Boolean(item))
  const canSubmit = !submitting && submitBlockers.length === 0

  const updateLine = (key: string, next: DraftLine) => {
    onLinesChange(lines.map((line) => (line.key === key ? next : line)))
  }
  const removeLine = (key: string) => {
    onLinesChange(lines.filter((line) => line.key !== key))
  }

  const money = (value: number) => value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const lineTotalSum = lines.reduce((total, line) => total + (line.scanned.lineTotal || 0), 0)
  const rowsConfirmed = [matched.invoice.totals.gross, matched.invoice.totals.net, matched.invoice.totals.grand].some(
    (value) => value > 0 && Math.abs(lineTotalSum - value) <= 0.5
  )
  const warnings = matched.invoice.warnings.filter((warning) => {
    const match = warning.match(/^Satır (\d+) doğrulanamadı/)
    if (!match) return true
    const line = lines[Number(match[1]) - 1]
    if (!line) return false
    const amountOk = printedLineAmountOk({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discounts: line.discount > 0 ? [line.discount] : [],
      vatRate: line.vatRate,
      lineTotal: line.scanned.lineTotal,
    })
    return !amountOk && !rowsConfirmed
  })

  return (
    <div className="space-y-4">
      {warnings.length > 0 && (
        <div className="space-y-1 rounded-[28px] bg-neutral-100 px-5 py-4 text-sm leading-relaxed text-neutral-700">
          {warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}

      <section className={panelClass}>
        <h2 className="text-lg font-semibold tracking-tight text-neutral-950">Fatura</h2>
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">
            <label className={labelClass}>Tedarikçi, faturada yazdığı gibi</label>
            <Input
              value={header.printedSupplierName}
              onChange={(event) => onHeaderChange({ ...header, printedSupplierName: event.target.value })}
              className={fieldClass}
            />
            <div className="mt-4">
              <div className={labelClass}>Linasoft cari</div>
              {header.cariKartId ? (
                <div className="flex items-center justify-between rounded-2xl bg-neutral-100 px-3.5 py-2.5 text-sm">
                  <span className="truncate text-neutral-950">{header.cariUnvani}</span>
                  <button
                    type="button"
                    className="ml-3 shrink-0 text-xs font-medium text-neutral-500 hover:text-neutral-950"
                    onClick={() => onHeaderChange({ ...header, cariKartId: null, cariUnvani: '' })}
                  >
                    Değiştir
                  </button>
                </div>
              ) : (
                <SearchCombobox<LinasoftCariListItem>
                  placeholder="Tüm carilerde ara…"
                  onSearch={onSearchSuppliers}
                  getKey={(item) => item.cariKartId}
                  onSelect={(item) => onHeaderChange({ ...header, cariKartId: item.cariKartId, cariUnvani: item.cariUnvani })}
                  renderOption={(item) => <span>{item.cariUnvani}</span>}
                />
              )}
              {otherSuppliers.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {otherSuppliers.slice(0, 5).map((candidate) => (
                    <button
                      key={candidate.cariKartId}
                      type="button"
                      onClick={() => onHeaderChange({ ...header, cariKartId: candidate.cariKartId, cariUnvani: candidate.cariUnvani })}
                      className={chipClass}
                    >
                      {candidate.cariUnvani}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className={labelClass}>Proje</label>
            <Select
              value={header.projeId ? String(header.projeId) : undefined}
              onValueChange={(value) => onHeaderChange({ ...header, projeId: Number(value) })}
              disabled={projects.length === 0}
            >
              <SelectTrigger className={fieldClass}>
                <SelectValue placeholder={projects.length === 0 ? 'Proje listesi alınamadı' : 'Courtyard, Platinum…'} />
              </SelectTrigger>
              <SelectContent>
                {projects.map((proje) => (
                  <SelectItem key={proje.id} value={String(proje.id)}>
                    {proje.adi}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className={labelClass}>Fatura no</label>
            <Input value={header.invoiceNo} onChange={(event) => onHeaderChange({ ...header, invoiceNo: event.target.value })} className={fieldClass} />
          </div>

          <div>
            <label className={labelClass}>Para birimi</label>
            <Select value={String(header.paraCinsiId)} onValueChange={(value) => onHeaderChange({ ...header, paraCinsiId: Number(value) })}>
              <SelectTrigger className={fieldClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCY_OPTIONS.map((currency) => (
                  <SelectItem key={currency.id} value={String(currency.id)}>
                    {currency.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className={labelClass}>Fatura tarihi</label>
            <Input type="date" value={header.invoiceDate} onChange={(event) => onHeaderChange({ ...header, invoiceDate: event.target.value })} className={fieldClass} />
          </div>

          <div>
            <label className={labelClass}>Vade tarihi</label>
            <Input type="date" value={header.dueDate} onChange={(event) => onHeaderChange({ ...header, dueDate: event.target.value })} className={fieldClass} />
          </div>

          <div>
            <label className={labelClass}>
              Fatura şubesi {!meta.faturaSubeAvailable && <span className="font-normal text-neutral-400">· elle girin</span>}
            </label>
            {meta.faturaSubeAvailable ? (
              <Select
                value={header.faturaSubeId ? String(header.faturaSubeId) : undefined}
                onValueChange={(value) => onHeaderChange({ ...header, faturaSubeId: Number(value) })}
              >
                <SelectTrigger className={fieldClass}>
                  <SelectValue placeholder="Şube seçin" />
                </SelectTrigger>
                <SelectContent>
                  {meta.faturaSubeListesi.map((sube) => (
                    <SelectItem key={sube.faturaSubeId} value={String(sube.faturaSubeId)}>
                      {sube.adi}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                type="number"
                placeholder="Şube numarası"
                value={header.faturaSubeId ?? ''}
                onChange={(event) => onHeaderChange({ ...header, faturaSubeId: Number(event.target.value) || null })}
                className={fieldClass}
              />
            )}
          </div>

          <div>
            <label className={labelClass}>
              Depo {!meta.depoAvailable && <span className="font-normal text-neutral-400">· elle girin</span>}
            </label>
            {meta.depoAvailable ? (
              <Select
                value={header.stokDepoId ? String(header.stokDepoId) : undefined}
                onValueChange={(value) => onHeaderChange({ ...header, stokDepoId: Number(value) })}
              >
                <SelectTrigger className={fieldClass}>
                  <SelectValue placeholder="Depo seçin" />
                </SelectTrigger>
                <SelectContent>
                  {meta.depoListesi.map((depo) => (
                    <SelectItem key={depo.depoId} value={String(depo.depoId)}>
                      {depo.adi}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                type="number"
                placeholder="Depo numarası"
                value={header.stokDepoId ?? ''}
                onChange={(event) => onHeaderChange({ ...header, stokDepoId: Number(event.target.value) || null })}
                className={fieldClass}
              />
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className={labelClass}>Açıklama</label>
            <Textarea
              value={header.aciklama}
              onChange={(event) => onHeaderChange({ ...header, aciklama: event.target.value })}
              className={`${fieldClass} min-h-24 py-3`}
              maxLength={200}
            />
          </div>
        </div>
      </section>

      <section className={panelClass}>
        <h2 className="text-lg font-semibold tracking-tight text-neutral-950">Satırlar</h2>
        <p className="mt-1 text-sm text-neutral-500">{lines.length} kalem</p>
        <div className="mt-6 space-y-0">
          {lines.map((line, index) => (
            <InvoiceLineRow
              key={line.key}
              index={index + 1}
              line={line}
              amounts={lineStatements[index] ?? { subtotal: 0, discount: 0, vat: 0, grand: 0 }}
              kdvListesi={meta.kdvListesi}
              onChange={(next) => updateLine(line.key, next)}
              onRemove={() => removeLine(line.key)}
              onSearchProducts={onSearchProducts}
            />
          ))}
        </div>
      </section>

      <section className={`${panelClass} flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between`}>
        <div className="min-w-[260px]">
          <div className="inline-flex rounded-full bg-neutral-100 p-1">
            <button
              type="button"
              onClick={() => onPriceBasisChange('exclusive')}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${priceBasis === 'exclusive' ? 'bg-emerald-600 text-white' : 'text-neutral-500'}`}
            >
              KDV hariç
            </button>
            <button
              type="button"
              onClick={() => onPriceBasisChange('inclusive')}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${priceBasis === 'inclusive' ? 'bg-emerald-600 text-white' : 'text-neutral-500'}`}
            >
              KDV dahil
            </button>
          </div>
          <dl className="mt-4 space-y-1.5 text-sm">
            <div className="flex justify-between gap-8 text-neutral-500">
              <dt>Ara toplam</dt>
              <dd className="tabular-nums text-neutral-950">{money(statement.subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-8 text-neutral-500">
              <dt>İndirim</dt>
              <dd className="tabular-nums text-neutral-950">{money(statement.discount)}</dd>
            </div>
            <div className="flex justify-between gap-8 text-neutral-500">
              <dt>KDV</dt>
              <dd className="tabular-nums text-neutral-950">{money(statement.vat)}</dd>
            </div>
            <div className="flex justify-between gap-8 pt-2 text-base">
              <dt className="font-medium text-neutral-950">Genel toplam</dt>
              <dd className="font-semibold tabular-nums text-emerald-700">{money(statement.grand)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-neutral-400">Ara toplam − indirim + KDV</p>
          {printedTotal > 0 && (
            <p className="mt-1 text-xs text-neutral-500">
              Faturada basılı {money(printedTotal)}
              {totalMismatch ? ' · fark var, diğer düzeni deneyin' : ''}
            </p>
          )}
        </div>
        <div className="flex flex-col items-stretch gap-2 lg:items-end">
          {submitError && <p className="max-w-md text-right text-sm text-neutral-950">{submitError}</p>}
          {!canSubmit && submitBlockers.length > 0 && (
            <div className="max-w-md space-y-0.5 text-right text-xs text-neutral-500">
              {submitBlockers.map((blocker) => (
                <p key={blocker}>{blocker}</p>
              ))}
            </div>
          )}
          <Button onClick={onSubmit} disabled={!canSubmit} className={`${primaryButtonClass} gap-2`}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Linasoft&apos;a gönder
          </Button>
        </div>
      </section>
    </div>
  )
}
