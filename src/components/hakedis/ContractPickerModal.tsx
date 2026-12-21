'use client'

import { useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatContractMoney } from '@/lib/contracts'
import { contractDisciplineLabel } from '@/lib/contract-setup'
import type { HakedisContractOption } from '@/types/hakedis'
import { cn } from '@/lib/utils'
import { Building2, Check, FileSpreadsheet, Search, X } from 'lucide-react'

interface SiteOption {
  id: string
  name: string
}

interface ContractPickerModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sites: SiteOption[]
  contracts: HakedisContractOption[]
  selectedSiteId: string
  selectedContractId: string
  onSelect: (contract: HakedisContractOption, siteId: string) => void
}

export function ContractPickerModal({
  open,
  onOpenChange,
  sites,
  contracts,
  selectedSiteId,
  selectedContractId,
  onSelect,
}: ContractPickerModalProps) {
  const [siteFilter, setSiteFilter] = useState<string>(selectedSiteId || 'all')
  const [query, setQuery] = useState('')
  const [onlyWithBoq, setOnlyWithBoq] = useState(false)

  const siteNameById = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of sites) m.set(s.id, s.name)
    return m
  }, [sites])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return contracts
      .filter((c) => {
        if (onlyWithBoq && c.boq_count <= 0) return false
        if (siteFilter !== 'all' && !c.site_ids.includes(siteFilter)) return false
        if (!q) return true
        const hay = [
          c.supplier_name,
          c.contract_no,
          c.title,
          c.contract_discipline,
          ...c.site_ids.map((id) => siteNameById.get(id) || ''),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => {
        if (a.boq_count > 0 && b.boq_count === 0) return -1
        if (b.boq_count > 0 && a.boq_count === 0) return 1
        return a.supplier_name.localeCompare(b.supplier_name, 'tr')
      })
  }, [contracts, siteFilter, query, onlyWithBoq, siteNameById])

  const boqLoadedCount = useMemo(
    () => contracts.filter((c) => c.boq_count > 0).length,
    [contracts]
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[88vh] flex flex-col gap-0 rounded-2xl border-neutral-200 p-0 overflow-hidden">
        {/* Header */}
        <div className="border-b border-neutral-100 px-4 py-3.5 sm:px-5 flex items-center justify-between gap-2">
          <DialogHeader className="text-left space-y-0.5">
            <DialogTitle className="text-base font-semibold text-neutral-950">
              Şantiye ve Taşeron / Sözleşme Seç
            </DialogTitle>
            <p className="text-xs text-neutral-500">
              Firma adı, sözleşme no veya iş kalemine göre arayarak seçin.
            </p>
          </DialogHeader>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search + Site pills */}
        <div className="border-b border-neutral-100 bg-neutral-50/50 px-4 py-3 sm:px-5 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-full bg-white border border-neutral-200/80 pl-3.5 pr-2">
              <Search className="h-4 w-4 shrink-0 text-neutral-400" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Taşeron adı, sözleşme no veya iş kalemi ara..."
                className="w-full border-0 bg-transparent py-2 text-sm text-neutral-900 placeholder:font-light placeholder:text-neutral-400 !outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {boqLoadedCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyWithBoq((v) => !v)}
                className={cn(
                  'shrink-0 h-9 rounded-full px-3 text-xs font-medium border transition-colors whitespace-nowrap',
                  onlyWithBoq
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'
                )}
              >
                Keşifli ({boqLoadedCount})
              </button>
            )}
          </div>

          {/* Site Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setSiteFilter('all')}
              className={cn(
                'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                siteFilter === 'all'
                  ? 'bg-neutral-950 text-white'
                  : 'bg-white border border-neutral-200/80 text-neutral-600 hover:bg-neutral-100'
              )}
            >
              Tüm Şantiyeler
            </button>
            {sites.map((s) => {
              const active = siteFilter === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSiteFilter(s.id)}
                  className={cn(
                    'shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-neutral-950 text-white'
                      : 'bg-white border border-neutral-200/80 text-neutral-600 hover:bg-neutral-100'
                  )}
                >
                  <Building2 className="h-3 w-3 opacity-70" />
                  {s.name}
                </button>
              )
            })}
          </div>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
          {filtered.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-neutral-500">
              Aramanızla eşleşen sözleşme bulunamadı.
            </div>
          ) : (
            filtered.map((c) => {
              const isSelected = c.id === selectedContractId
              const siteLabel =
                c.site_ids.map((id) => siteNameById.get(id)).filter(Boolean).join(', ') ||
                'Genel'
              const discipline = c.contract_discipline
                ? contractDisciplineLabel(c.contract_discipline)
                : null

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    const resolvedSiteId =
                      siteFilter !== 'all'
                        ? siteFilter
                        : c.site_ids[0] || selectedSiteId || ''
                    onSelect(c, resolvedSiteId)
                    onOpenChange(false)
                  }}
                  className={cn(
                    'w-full text-left px-4 py-3 sm:px-5 flex items-start justify-between gap-3 transition-colors',
                    isSelected
                      ? 'bg-emerald-50/70'
                      : 'hover:bg-neutral-50 active:bg-neutral-100'
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-neutral-950">
                        {c.supplier_name}
                      </span>
                      <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-600">
                        {c.party_kind === 'subcontractor' ? 'Taşeron' : 'Tedarikçi'}
                      </span>
                      {c.boq_count > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          <FileSpreadsheet className="h-3 w-3" />
                          {c.boq_count} kalem keşif
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-neutral-600 truncate">
                      {c.contract_no ? (
                        <span className="font-mono text-neutral-500 mr-1.5">{c.contract_no}</span>
                      ) : null}
                      {c.title || 'Sözleşme'}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400">
                      <span>{siteLabel}</span>
                      {discipline && (
                        <>
                          <span>·</span>
                          <span>{discipline}</span>
                        </>
                      )}
                      {c.budget_amount != null && c.budget_amount > 0 && (
                        <>
                          <span>·</span>
                          <span className="font-medium text-neutral-600 tabular-nums">
                            {formatContractMoney(c.budget_amount, c.budget_currency)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 pt-1">
                    {isSelected ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-950 text-[#00E676]">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-neutral-400">Seç</span>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>

        {/* Footer count */}
        <div className="border-t border-neutral-100 bg-neutral-50/50 px-4 py-2 text-[11px] text-neutral-400 flex justify-between">
          <span>{filtered.length} sözleşme listeleniyor</span>
          <span>Keşfi yüklü sözleşmeler üstte gösterilir</span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
