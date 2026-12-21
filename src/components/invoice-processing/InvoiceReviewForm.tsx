'use client'

import { AlertCircle, CheckCircle2, Loader2, Plus, Send, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchCombobox } from './SearchCombobox'
import { InvoiceLineRow } from './InvoiceLineRow'
import { chipClass, fieldClass, labelClass, panelClass, primaryButtonClass, quietButtonClass } from './surface'
import { parseInvoiceDocNo } from '@/lib/linasoft/invoice-doc-no'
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
  const parsedDocNo = parseInvoiceDocNo(header.invoiceNo)
  const matchedStockCount = lines.filter((line) => Boolean(line.stokId)).length
  const newStockCount = lines.length - matchedStockCount
  const missingProductName = lines.some((line) => !line.stokId && !line.productName.trim())
  const currencyCode = CURRENCY_OPTIONS.find((c) => c.id === header.paraCinsiId)?.code ?? 'TRY'

  const submitBlockers = [
    header.cariKartId == null ? 'Linasoft cari kartı seçilmedi.' : null,
    header.projeId == null ? (projects.length === 0 ? 'Proje listesi alınamadı.' : 'Proje seçilmedi.') : null,
    header.faturaSubeId == null ? 'Fatura şubesi seçilmedi.' : null,
    header.stokDepoId == null ? 'Depo seçilmedi.' : null,
    parsedDocNo.evrakNo == null ? 'Fatura numarası eksik veya geçersiz (sıfırdan büyük sayı olmalı).' : null,
    header.invoiceDate.length !== 10 ? 'Fatura tarihi eksik.' : null,
    lines.length === 0 ? 'En az bir satır gerekli.' : null,
    missingProductName ? 'Yeni stok kartı açılacak satırlarda ürün adı boş olamaz.' : null,
  ].filter((item): item is string => Boolean(item))
  const canSubmit = !submitting && submitBlockers.length === 0

  const updateLine = (key: string, next: DraftLine) => {
    onLinesChange(lines.map((line) => (line.key === key ? next : line)))
  }
  const removeLine = (key: string) => {
    onLinesChange(lines.filter((line) => line.key !== key))
  }
  const addLine = () => {
    const defaultBirim = meta.stokBirimListesi.find((b) => b.adi.toLocaleUpperCase('tr-TR') === 'ADET') ?? meta.stokBirimListesi[0]
    const defaultVat = meta.kdvListesi.find((r) => r.oran === 16 || r.oran === 20)?.oran ?? meta.kdvListesi[0]?.oran ?? 0
    onLinesChange([
      ...lines,
      {
        key: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scanned: {
          productCode: '',
          description: '',
          quantity: 1,
          unitPrice: 0,
          discounts: [],
          vatRate: defaultVat,
          lineTotal: 0,
          unsure: false,
        },
        matchStatus: 'missing',
        codeWarning: null,
        candidates: [],
        productName: '',
        stokId: null,
        stokAdi: '',
        stokBirimId: defaultBirim?.birimId ?? null,
        birimAdi: defaultBirim?.adi ?? '',
        quantity: 1,
        unitPrice: 0,
        discount: 0,
        vatRate: defaultVat,
      },
    ])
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
      {/* Üst kontrol özeti */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-neutral-200/80 bg-neutral-50/70 px-4 py-3 text-xs">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium ${
            header.cariKartId ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {header.cariKartId ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          {header.cariKartId ? 'Cari bağlı' : 'Cari seçilmeli'}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium ${
            header.projeId ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {header.projeId ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          {header.projeId ? 'Proje seçili' : 'Proje seçilmeli'}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium ${
            parsedDocNo.evrakNo != null ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {parsedDocNo.evrakNo != null ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          {parsedDocNo.evrakNo != null
            ? `Evrak: ${parsedDocNo.evrakSeri ? `${parsedDocNo.evrakSeri}-` : ''}${parsedDocNo.evrakNo}`
            : 'Evrak no eksik'}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-neutral-600 ring-1 ring-neutral-200/70">
          {matchedStockCount}/{lines.length} kart bağlı
          {newStockCount > 0 && <span className="text-amber-700">· {newStockCount} yeni kart</span>}
        </span>
        {printedTotal > 0 && (
          <span
            className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium ${
              totalMismatch ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {totalMismatch ? <AlertCircle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {totalMismatch ? `Basılı toplamla fark var (${money(printedTotal)})` : 'Toplam tutar uyumlu'}
          </span>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="space-y-1 rounded-2xl border border-amber-200/80 bg-amber-50/60 px-4 py-3 text-xs leading-relaxed text-amber-900">
          {warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}

      {/* Fatura Başlık Bilgileri */}
      <section className={panelClass}>
        <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-neutral-900">Fatura Bilgileri</h2>
            <p className="mt-0.5 text-xs text-neutral-500">Tedarikçi, proje ve belge bilgilerini doğrulayın.</p>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          {/* Taraf & Proje */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label className={labelClass}>Tedarikçi (faturada yazan)</label>
              <Input
                value={header.printedSupplierName}
                onChange={(event) => onHeaderChange({ ...header, printedSupplierName: event.target.value })}
                placeholder="Tedarikçi unvanı"
                className={fieldClass}
              />
            </div>

            <div>
              <label className={labelClass}>Linasoft cari kartı</label>
              {header.cariKartId ? (
                <div className="flex h-10 items-center justify-between rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3 text-sm">
                  <span className="truncate text-neutral-900">{header.cariUnvani}</span>
                  <button
                    type="button"
                    className="ml-3 shrink-0 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900"
                    onClick={() => onHeaderChange({ ...header, cariKartId: null, cariUnvani: '' })}
                  >
                    Değiştir
                  </button>
                </div>
              ) : (
                <SearchCombobox<LinasoftCariListItem>
                  placeholder="Cari unvanı ile ara…"
                  onSearch={onSearchSuppliers}
                  getKey={(item) => item.cariKartId}
                  onSelect={(item) => onHeaderChange({ ...header, cariKartId: item.cariKartId, cariUnvani: item.cariUnvani })}
                  renderOption={(item) => <span className="text-sm text-neutral-900">{item.cariUnvani}</span>}
                />
              )}
              {otherSuppliers.length > 0 && !header.cariKartId && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {otherSuppliers.slice(0, 4).map((candidate) => (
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

          {/* Belge ve Muhasebe Alanları */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className={labelClass}>Proje / Şantiye</label>
              <Select
                value={header.projeId ? String(header.projeId) : undefined}
                onValueChange={(value) => onHeaderChange({ ...header, projeId: Number(value) })}
                disabled={projects.length === 0}
              >
                <SelectTrigger className={fieldClass}>
                  <SelectValue placeholder={projects.length === 0 ? 'Proje listesi alınamadı' : 'Proje seçin'} />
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
              <Input
                value={header.invoiceNo}
                onChange={(event) => onHeaderChange({ ...header, invoiceNo: event.target.value })}
                placeholder="Örn. A-12345"
                className={fieldClass}
              />
              {parsedDocNo.evrakNo != null && (
                <p className="mt-1 text-[11px] text-neutral-400">
                  Linasoft belge no: {parsedDocNo.evrakSeri ? `${parsedDocNo.evrakSeri}-` : ''}
                  {parsedDocNo.evrakNo}
                </p>
              )}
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
              <Input
                type="date"
                value={header.invoiceDate}
                onChange={(event) => onHeaderChange({ ...header, invoiceDate: event.target.value })}
                className={fieldClass}
              />
            </div>

            <div>
              <label className={labelClass}>Vade tarihi</label>
              <Input
                type="date"
                value={header.dueDate}
                onChange={(event) => onHeaderChange({ ...header, dueDate: event.target.value })}
                className={fieldClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>
                  Şube {!meta.faturaSubeAvailable && <span className="font-normal text-neutral-400">(elle)</span>}
                </label>
                {meta.faturaSubeAvailable ? (
                  <Select
                    value={header.faturaSubeId ? String(header.faturaSubeId) : undefined}
                    onValueChange={(value) => onHeaderChange({ ...header, faturaSubeId: Number(value) })}
                  >
                    <SelectTrigger className={fieldClass}>
                      <SelectValue placeholder="Seçin" />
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
                    placeholder="Şube no"
                    value={header.faturaSubeId ?? ''}
                    onChange={(event) => onHeaderChange({ ...header, faturaSubeId: Number(event.target.value) || null })}
                    className={fieldClass}
                  />
                )}
              </div>

              <div>
                <label className={labelClass}>
                  Depo {!meta.depoAvailable && <span className="font-normal text-neutral-400">(elle)</span>}
                </label>
                {meta.depoAvailable ? (
                  <Select
                    value={header.stokDepoId ? String(header.stokDepoId) : undefined}
                    onValueChange={(value) => onHeaderChange({ ...header, stokDepoId: Number(value) })}
                  >
                    <SelectTrigger className={fieldClass}>
                      <SelectValue placeholder="Seçin" />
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
                    placeholder="Depo no"
                    value={header.stokDepoId ?? ''}
                    onChange={(event) => onHeaderChange({ ...header, stokDepoId: Number(event.target.value) || null })}
                    className={fieldClass}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Açıklama */}
          <div>
            <label className={labelClass}>Açıklama</label>
            <Textarea
              value={header.aciklama}
              onChange={(event) => onHeaderChange({ ...header, aciklama: event.target.value })}
              placeholder="İsteğe bağlı fatura açıklaması veya notu…"
              className={`${fieldClass} min-h-[68px] py-2.5`}
              maxLength={200}
            />
          </div>
        </div>
      </section>

      {/* Kalemler */}
      <section className={panelClass}>
        <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-neutral-900">Fatura Kalemleri</h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              {lines.length} kalem · Eşleşmeyen ürünler gönderimde otomatik stok kartı olarak açılır.
            </p>
          </div>
          <Button type="button" onClick={addLine} className={`${quietButtonClass} gap-1.5 text-xs`}>
            <Plus className="h-3.5 w-3.5" />
            Satır ekle
          </Button>
        </div>

        <div className="mt-2">
          {lines.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-neutral-500">Henüz kalem yok.</p>
              <Button type="button" onClick={addLine} className={`${quietButtonClass} mt-3 gap-1.5 text-xs`}>
                <Plus className="h-3.5 w-3.5" />
                İlk satırı ekle
              </Button>
            </div>
          ) : (
            lines.map((line, index) => (
              <InvoiceLineRow
                key={line.key}
                index={index + 1}
                line={line}
                amounts={lineStatements[index] ?? { subtotal: 0, discount: 0, vat: 0, grand: 0 }}
                kdvListesi={meta.kdvListesi}
                stokBirimListesi={meta.stokBirimListesi}
                onChange={(next) => updateLine(line.key, next)}
                onRemove={() => removeLine(line.key)}
                onSearchProducts={onSearchProducts}
              />
            ))
          )}
        </div>
      </section>

      {/* Özet & Gönderim */}
      <section className={`${panelClass} flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between`}>
        <div className="min-w-[280px] space-y-4">
          <div className="inline-flex rounded-xl bg-neutral-100 p-1">
            <button
              type="button"
              onClick={() => onPriceBasisChange('exclusive')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                priceBasis === 'exclusive' ? 'bg-white text-neutral-950 shadow-xs' : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              KDV hariç fiyat
            </button>
            <button
              type="button"
              onClick={() => onPriceBasisChange('inclusive')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                priceBasis === 'inclusive' ? 'bg-white text-neutral-950 shadow-xs' : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              KDV dahil fiyat
            </button>
          </div>

          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-10 text-neutral-500">
              <dt>Ara toplam</dt>
              <dd className="tabular-nums text-neutral-800">{money(statement.subtotal)} {currencyCode}</dd>
            </div>
            {statement.discount > 0 && (
              <div className="flex justify-between gap-10 text-neutral-500">
                <dt>İndirim</dt>
                <dd className="tabular-nums text-neutral-800">−{money(statement.discount)} {currencyCode}</dd>
              </div>
            )}
            <div className="flex justify-between gap-10 text-neutral-500">
              <dt>KDV</dt>
              <dd className="tabular-nums text-neutral-800">{money(statement.vat)} {currencyCode}</dd>
            </div>
            <div className="flex justify-between gap-10 border-t border-neutral-100 pt-2.5 text-base">
              <dt className="font-semibold text-neutral-900">Genel toplam</dt>
              <dd className="font-semibold tabular-nums text-emerald-700">
                {money(statement.grand)} {currencyCode}
              </dd>
            </div>
          </dl>
          {printedTotal > 0 && (
            <p className={`text-xs ${totalMismatch ? 'text-amber-700' : 'text-neutral-400'}`}>
              Faturada basılı: {money(printedTotal)} {currencyCode}
              {totalMismatch ? ' · KDV dahil/hariç seçeneğini kontrol edin' : ''}
            </p>
          )}
        </div>

        <div className="flex flex-col items-stretch gap-3 lg:items-end">
          {submitError && (
            <div className="max-w-md rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {submitError}
            </div>
          )}

          {canSubmit && newStockCount > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-800">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{newStockCount} ürün için Linasoft&apos;ta yeni stok kartı otomatik açılacak.</span>
            </div>
          )}

          {!canSubmit && submitBlockers.length > 0 && (
            <div className="max-w-md space-y-1 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs text-neutral-600">
              <p className="font-medium text-neutral-800">Göndermeden önce tamamlayın:</p>
              {submitBlockers.map((blocker) => (
                <p key={blocker}>• {blocker}</p>
              ))}
            </div>
          )}

          <Button onClick={onSubmit} disabled={!canSubmit} className={`${primaryButtonClass} gap-2 px-6`}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {submitting ? 'Gönderiliyor…' : 'Linasoft\'a gönder'}
          </Button>
        </div>
      </section>
    </div>
  )
}
