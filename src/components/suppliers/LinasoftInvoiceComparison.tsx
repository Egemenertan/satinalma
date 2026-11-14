'use client'

import { useEffect, useState } from 'react'

type CurrencyTotal = {
  currency: string
  amount: number
}

type OtherMovementRow = {
  cariKartId: number
  label: string
  currency: string
  date: string | null
  type: string
  description: string
  amount: number
  kind: 'fatura' | 'odeme' | 'duzeltme'
}

type MovementGroup = {
  invoiceCount: number
  totals: CurrencyTotal[]
  paid: CurrencyTotal[]
  adjustments: CurrencyTotal[]
  rows: OtherMovementRow[]
}

type ComparisonAccount = {
  cariKartId: number
  label: string
  purchase: MovementGroup
  other: MovementGroup
  debt: { totals: CurrencyTotal[] }
}

type ComparisonResponse = {
  matched: boolean
  from: string | null
  to: string
  system: { invoiceCount: number; totals: CurrencyTotal[] }
  purchase: MovementGroup
  other: MovementGroup
  debt: { totals: CurrencyTotal[] }
  accounts: ComparisonAccount[]
}

function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`
}

function formatDay(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return value
  return new Date(year, month - 1, day).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function amountFor(totals: CurrencyTotal[] | undefined, currency: string): number {
  return totals?.find((row) => row.currency === currency)?.amount ?? 0
}

function formatTotals(totals: CurrencyTotal[]): string {
  if (totals.length === 0) return '—'
  return totals.map((total) => formatMoney(total.amount, total.currency)).join(' · ')
}

function CurrencyCard({
  title,
  hint,
  rows,
  variant = 'plain',
}: {
  title: string
  hint?: string
  rows: { currency: string; amount: number }[]
  variant?: 'plain' | 'diff'
}) {
  return (
    <div className="rounded-xl border border-elegant-gray-200 bg-white p-4 shadow-sm">
      <p className="text-sm font-semibold text-elegant-gray-500">{title}</p>
      <div className="mt-2 space-y-1">
        {rows.map((row) => {
          const isDiff = variant === 'diff'
          const sign = isDiff && row.amount > 0 ? '+' : ''
          const color = isDiff ? (row.amount === 0 ? 'text-elegant-gray-500' : row.amount > 0 ? 'text-bordeaux' : 'text-emerald-700') : 'text-elegant-black'
          return (
            <p key={row.currency} className={`text-base font-bold tabular-nums ${color}`}>
              {sign}
              {formatMoney(row.amount, row.currency)}
            </p>
          )
        })}
      </div>
      {hint && <p className="mt-2 text-xs text-elegant-gray-500">{hint}</p>}
    </div>
  )
}

function formatMovementDate(value: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function LinasoftInvoiceComparison({ supplierId }: { supplierId: string }) {
  const [data, setData] = useState<ComparisonResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [hidden, setHidden] = useState(false)
  const [otherExpanded, setOtherExpanded] = useState(false)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const response = await fetch(`/api/suppliers/${supplierId}/linasoft-comparison`)
        const payload = await response.json()
        if (!active) return
        if (response.status === 200 && payload?.matched === false) {
          setHidden(true)
          return
        }
        if (!response.ok) {
          setError(payload?.error || 'Linasoft karşılaştırması alınamadı')
          return
        }
        setData(payload as ComparisonResponse)
      } catch {
        if (active) setError('Linasoft karşılaştırması alınamadı')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [supplierId])

  if (hidden) return null

  const purchaseCardCurrencies = data
    ? currenciesOf([...data.system.totals, ...data.purchase.totals, ...data.purchase.paid, ...data.debt.totals])
    : []

  return (
    <section className="rounded-xl border border-elegant-gray-200 bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-elegant-black">Linasoft&apos;tan gelen veriler</h2>
          <p className="mt-1 text-sm text-elegant-gray-600">
            {data?.from
              ? `${formatDay(data.from)} tarihinden bugüne. Karşılaştırma, sistemde bu tedarikçiye kaydedilen ilk fatura gününden başlar.`
              : 'Sistemdeki fatura kayıtlarıyla Linasoft cari hareketi yan yana.'}
          </p>
        </div>
      </div>

      {loading && (
        <div className="mt-5 flex items-center gap-3 text-sm text-elegant-gray-600">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-elegant-gray-200 border-t-elegant-black" />
          Linasoft fatura tutarları alınıyor
        </div>
      )}

      {error && <p className="mt-5 text-sm text-red-700">{error}</p>}

      {data && !data.from && (
        <p className="mt-5 text-sm text-elegant-gray-600">Bu tedarikçiye henüz fatura kaydı yok. Linasoft aralığı bu yüzden açılmadı.</p>
      )}

      {data?.from && (
        <div className="mt-5 space-y-6">
          {/* Alış faturası: sistemle doğrudan karşılaştırılabilir tek kalem, her kolon ayrı kart */}
          <div>
            <h3 className="text-sm font-semibold text-elegant-black">Alış faturası</h3>
            <p className="mt-0.5 text-xs text-elegant-gray-500">
              Sistemde yalnızca malzeme alım faturası tutulur; bu yüzden karşılaştırma Linasoft&apos;un alış faturası kalemiyle yapılır.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <CurrencyCard
                title="Sistem"
                hint={`${data.system.invoiceCount.toLocaleString('tr-TR')} fatura`}
                rows={purchaseCardCurrencies.map((currency) => ({ currency, amount: amountFor(data.system.totals, currency) }))}
              />
              <CurrencyCard
                title="Linasoft fatura"
                hint={`${data.purchase.invoiceCount.toLocaleString('tr-TR')} satır`}
                rows={purchaseCardCurrencies.map((currency) => ({ currency, amount: amountFor(data.purchase.totals, currency) }))}
              />
              <CurrencyCard
                title="Fark"
                hint="Linasoft − Sistem"
                variant="diff"
                rows={purchaseCardCurrencies.map((currency) => ({
                  currency,
                  amount: amountFor(data.purchase.totals, currency) - amountFor(data.system.totals, currency),
                }))}
              />
              <CurrencyCard
                title="Linasoft ödenen"
                hint="Bu dönemde yapılan ödeme"
                rows={purchaseCardCurrencies.map((currency) => ({ currency, amount: amountFor(data.purchase.paid, currency) }))}
              />
              <CurrencyCard
                title="Kalan borç"
                hint="Kartın tüm geçmişi"
                rows={purchaseCardCurrencies.map((currency) => ({ currency, amount: amountFor(data.debt.totals, currency) }))}
              />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-elegant-gray-500">
              Sistem, Linasoft fatura, Fark ve Linasoft ödenen {formatDay(data.from)} – {formatDay(data.to)} dönemini kapsar. Fark, Linasoft eksi
              sistemdir. Ödenen, önceki döneme ait faturaların ödemesini de içerebilir. Kalan borç ise döneme bakmaz, cari kartın bugünkü bakiyesidir
              ve alacak bakiyesi tedarikçiye borcumuzdur.
            </p>
          </div>

          {/* Diğer: sistemde karşılığı olmayan gider/tediye hareketleri */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-elegant-black">Diğer (gider, tediye, cari düzeltme)</h3>
                <p className="mt-0.5 text-xs text-elegant-gray-500">
                  Gider faturası, gider ödemesi ve cari tediye gibi malzeme alımı dışındaki hareketler. Sistemde karşılığı yoktur.
                </p>
              </div>
              {data.other.rows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOtherExpanded((v) => !v)}
                  className="shrink-0 rounded-md border border-elegant-gray-200 px-3 py-1.5 text-xs font-medium text-elegant-gray-700 transition hover:bg-elegant-gray-50"
                >
                  {otherExpanded ? 'Kalemleri gizle' : `Kalem kalem göster (${data.other.rows.length.toLocaleString('tr-TR')})`}
                </button>
              )}
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-elegant-gray-200 text-elegant-gray-500">
                    <th className="py-2 pr-4 font-semibold">Para</th>
                    <th className="py-2 pr-4 font-semibold">Gider faturası</th>
                    <th className="py-2 pr-4 font-semibold">Ödeme / tediye</th>
                    <th className="py-2 font-semibold">Cari düzeltme</th>
                  </tr>
                </thead>
                <tbody>
                  {currenciesOf([...data.other.totals, ...data.other.paid, ...data.other.adjustments]).map((currency) => (
                    <tr key={currency} className="border-b border-elegant-gray-100">
                      <td className="py-3 pr-4 font-semibold text-elegant-black">{currency}</td>
                      <td className="py-3 pr-4 tabular-nums text-elegant-black">{formatMoney(amountFor(data.other.totals, currency), currency)}</td>
                      <td className="py-3 pr-4 tabular-nums text-elegant-black">{formatMoney(amountFor(data.other.paid, currency), currency)}</td>
                      <td className="py-3 tabular-nums text-elegant-black">{formatMoney(amountFor(data.other.adjustments, currency), currency)}</td>
                    </tr>
                  ))}
                  {data.other.totals.length === 0 && data.other.paid.length === 0 && data.other.adjustments.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-3 text-elegant-gray-500">
                        Bu dönemde gider/tediye/düzeltme hareketi yok.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-elegant-gray-500">
              Cari düzeltme, nakit hareketi değildir — ör. &quot;Cari Tahsilat&quot; burada tahsil ettiğimiz bir para değil, barter anlaşması
              gereği fatura tutarının bir kısmının ayrı bir para biriminde (GBP) cari hesaba alacak yazılmasıdır.
            </p>

            {otherExpanded && data.other.rows.length > 0 && (
              <div className="mt-3 max-h-80 overflow-auto rounded-md border border-elegant-gray-200">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="sticky top-0 bg-elegant-gray-50">
                    <tr className="border-b border-elegant-gray-200 text-elegant-gray-500">
                      <th className="py-2 pl-3 pr-4 font-semibold">Tarih</th>
                      <th className="py-2 pr-4 font-semibold">Cari</th>
                      <th className="py-2 pr-4 font-semibold">Hareket tipi</th>
                      <th className="py-2 pr-4 font-semibold">Açıklama</th>
                      <th className="py-2 pr-3 font-semibold">Tutar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.other.rows.map((row, index) => (
                      <tr key={`${row.cariKartId}-${row.date}-${index}`} className="border-b border-elegant-gray-100">
                        <td className="py-2 pl-3 pr-4 text-elegant-gray-700 whitespace-nowrap">{formatMovementDate(row.date)}</td>
                        <td className="py-2 pr-4 text-elegant-gray-700">{row.label}</td>
                        <td className="py-2 pr-4 text-elegant-gray-700">
                          {row.type || '—'}
                          {row.kind === 'duzeltme' && (
                            <span className="ml-1.5 rounded bg-elegant-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-elegant-gray-500">
                              nakit değil
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-4 text-elegant-gray-700">{row.description || '—'}</td>
                        <td className="py-2 pr-3 tabular-nums font-medium text-elegant-black whitespace-nowrap">
                          {formatMoney(row.amount, row.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {data.accounts.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {data.accounts.map((account) => (
                <div key={account.cariKartId} className="rounded-lg border border-elegant-gray-200 bg-elegant-gray-50 px-4 py-3">
                  <p className="text-sm font-semibold text-elegant-black">{account.label}</p>
                  <p className="mt-1 text-sm tabular-nums text-elegant-gray-700">Alış faturası {formatTotals(account.purchase.totals)}</p>
                  <p className="mt-1 text-sm tabular-nums text-elegant-gray-700">Alış ödemesi {formatTotals(account.purchase.paid)}</p>
                  {(account.other.totals.length > 0 || account.other.paid.length > 0 || account.other.adjustments.length > 0) && (
                    <>
                      <p className="mt-1 text-sm tabular-nums text-elegant-gray-700">Gider faturası {formatTotals(account.other.totals)}</p>
                      <p className="mt-1 text-sm tabular-nums text-elegant-gray-700">Ödeme / tediye {formatTotals(account.other.paid)}</p>
                      <p className="mt-1 text-sm tabular-nums text-elegant-gray-700">Cari düzeltme {formatTotals(account.other.adjustments)}</p>
                    </>
                  )}
                  <p className="mt-1 text-sm tabular-nums text-elegant-gray-700">Güncel borç {formatTotals(account.debt.totals)}</p>
                  <p className="mt-1 text-xs text-elegant-gray-500">{account.purchase.invoiceCount.toLocaleString('tr-TR')} alış fatura satırı</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function currenciesOf(rows: CurrencyTotal[]): string[] {
  const seen = new Set<string>()
  for (const row of rows) seen.add(row.currency)
  const order = ['TRY', 'USD', 'EUR', 'GBP']
  return [...seen].sort((a, b) => {
    const ai = order.indexOf(a)
    const bi = order.indexOf(b)
    if (ai === -1 && bi === -1) return a.localeCompare(b, 'tr')
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })
}
