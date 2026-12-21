'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { fetchContractBoqItems } from '@/services/hakedis.service'
import { extractBlocksFromBoq, getBlockQuantity } from '@/types/hakedis'
import { formatContractMoney } from '@/lib/contracts'
import { cn } from '@/lib/utils'
import { ArrowUpRight, ClipboardCheck, Layers, Search, X } from 'lucide-react'

interface ContractBoqSectionProps {
  contractId: string
  currency: string
}

const fmtQty = (n: number) =>
  n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })

export function ContractBoqSection({ contractId, currency }: ContractBoqSectionProps) {
  const { data: items, isLoading } = useSWR(
    `contract_boq_items/${contractId}`,
    () => fetchContractBoqItems(contractId),
    { revalidateOnFocus: false }
  )

  const [search, setSearch] = useState('')
  const [blockFilter, setBlockFilter] = useState('Tümü')
  const [groupFilter, setGroupFilter] = useState('all')
  const [onlyWithQty, setOnlyWithQty] = useState(true)
  const [page, setPage] = useState(1)
  const pageSize = 40

  const blocks = useMemo(() => extractBlocksFromBoq(items || []), [items])

  const groups = useMemo(() => {
    const set = new Set<string>()
    for (const it of items || []) {
      if (it.group_name) set.add(it.group_name)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'))
  }, [items])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (items || []).filter((it) => {
      const qty = getBlockQuantity(it, blockFilter)
      if (onlyWithQty && qty <= 0) return false
      if (blockFilter !== 'Tümü' && qty <= 0) return false
      if (groupFilter !== 'all' && it.group_name !== groupFilter) return false
      if (!q) return true
      const hay = [
        it.item_no,
        it.group_name,
        it.section_name,
        it.subsection_name,
        it.description,
        it.brand,
        it.model,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [items, search, blockFilter, groupFilter, onlyWithQty])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage]
  )

  const summary = useMemo(() => {
    const all = items || []
    const totalAmount = filtered.reduce((sum, it) => {
      const qty = getBlockQuantity(it, blockFilter)
      return sum + (blockFilter === 'Tümü' ? it.total_price : qty * it.unit_price)
    }, 0)
    return {
      totalCount: all.length,
      activeCount: all.filter((i) => i.total_quantity > 0).length,
      filteredCount: filtered.length,
      filteredAmount: totalAmount,
    }
  }, [items, filtered, blockFilter])

  if (isLoading) return null
  if (!items || items.length === 0) return null

  return (
    <section className="rounded-2xl border border-neutral-200/80 bg-white p-5 shadow-2xs space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-neutral-700" />
            <h2 className="text-base font-semibold text-neutral-950">
              Sözleşme Keşfi (BOQ)
            </h2>
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-700">
              {summary.totalCount} kalem · {summary.activeCount} metrajlı
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Blok bazlı metrajlar, işçilik, malzeme, genel gider, kâr ve birim fiyat kırılımı.
          </p>
        </div>

        <Link href={`/dashboard/hakedis?contractId=${contractId}`}>
          <Button
            type="button"
            className="h-9 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-3.5 text-xs font-semibold gap-1.5"
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-[#00E676]" />
            Hakediş Girişi Yap
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>

      {/* Filtre barı */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 min-w-[220px] items-center gap-1.5 rounded-full bg-[#f2f4f7] pl-3.5 pr-2">
          <Search className="h-4 w-4 shrink-0 text-neutral-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Keşif kalemi, grup, poz no veya marka ara..."
            className="w-full border-0 bg-transparent py-2 text-xs text-neutral-900 placeholder:font-light placeholder:text-neutral-400 !outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setPage(1)
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-white hover:text-neutral-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Select
          value={groupFilter}
          onValueChange={(v) => {
            setGroupFilter(v)
            setPage(1)
          }}
        >
          <SelectTrigger className="h-8 w-44 rounded-full border-neutral-200 bg-white text-xs font-medium">
            <SelectValue placeholder="Tüm Gruplar" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">Tüm Gruplar ({groups.length})</SelectItem>
            {groups.map((g) => (
              <SelectItem key={g} value={g} className="text-xs">
                {g}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <button
          type="button"
          onClick={() => {
            setOnlyWithQty((v) => !v)
            setPage(1)
          }}
          className={cn(
            'h-8 rounded-full px-3 text-xs font-medium border transition-colors',
            onlyWithQty
              ? 'border-neutral-900 bg-neutral-900 text-white'
              : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'
          )}
        >
          Sadece Metrajlılar
        </button>
      </div>

      {/* Blok sekmeleri */}
      {blocks.length > 0 && (
        <div className="flex items-center justify-between gap-2 flex-wrap border-t border-neutral-100 pt-2.5">
          <div className="flex items-center gap-1 overflow-x-auto">
            {['Tümü', ...blocks].map((blk) => {
              const active = blockFilter === blk
              return (
                <button
                  key={blk}
                  type="button"
                  onClick={() => {
                    setBlockFilter(blk)
                    setPage(1)
                  }}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap',
                    active
                      ? 'bg-neutral-950 text-white'
                      : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70'
                  )}
                >
                  {blk}
                </button>
              )
            })}
          </div>
          <div className="text-xs text-neutral-500 tabular-nums">
            <strong className="font-semibold text-neutral-900">{summary.filteredCount}</strong> kalem ·{' '}
            <strong className="font-semibold text-neutral-900">
              {formatContractMoney(summary.filteredAmount, currency)}
            </strong>
          </div>
        </div>
      )}

      {/* Tablo */}
      <div className="overflow-x-auto rounded-xl border border-neutral-200/80">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-neutral-200/80 bg-neutral-50/80 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
              <th className="py-2.5 pl-3 pr-2 w-12">Poz</th>
              <th className="py-2.5 px-2 w-32">Grup</th>
              <th className="py-2.5 px-2 min-w-[260px]">Yapılacak İş & Marka</th>
              <th className="py-2.5 px-2 text-right">Metraj</th>
              <th className="py-2.5 px-2 text-right">İşçilik</th>
              <th className="py-2.5 px-2 text-right">Malzeme</th>
              <th className="py-2.5 px-2 text-right">Birim Fiyat</th>
              <th className="py-2.5 pl-2 pr-3 text-right">Toplam</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 text-xs">
            {pageRows.map((it) => {
              const qty = getBlockQuantity(it, blockFilter)
              const rowTotal = blockFilter === 'Tümü' ? it.total_price : qty * it.unit_price
              return (
                <tr key={it.id} className="hover:bg-neutral-50/70">
                  <td className="py-2.5 pl-3 pr-2 font-mono text-[11px] text-neutral-500">
                    {it.item_no || '—'}
                  </td>
                  <td className="py-2.5 px-2">
                    {it.group_name ? (
                      <span className="inline-block rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">
                        {it.group_name}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-2">
                    <p className="font-medium text-neutral-900 leading-snug">{it.description}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-neutral-400">
                      {it.section_name && <span className="truncate max-w-[260px]">{it.section_name}</span>}
                      {it.brand && (
                        <>
                          <span>·</span>
                          <span className="text-neutral-500">Marka: {it.brand}</span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-medium text-neutral-800">
                    {qty > 0 ? `${fmtQty(qty)} ${it.unit}` : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-500">
                    {it.labor_unit_price != null ? formatContractMoney(it.labor_unit_price, it.currency) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-500">
                    {it.material_unit_price != null ? formatContractMoney(it.material_unit_price, it.currency) : '—'}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-medium text-neutral-800">
                    {it.unit_price > 0 ? formatContractMoney(it.unit_price, it.currency) : '—'}
                  </td>
                  <td className="py-2.5 pl-2 pr-3 text-right tabular-nums whitespace-nowrap font-semibold text-neutral-950">
                    {rowTotal > 0 ? formatContractMoney(rowTotal, it.currency) : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Sayfalama */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-neutral-500">
          <span>
            Sayfa {safePage} / {totalPages} ({filtered.length} kalem)
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-lg text-xs"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Önceki
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-lg text-xs"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Sonraki
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
