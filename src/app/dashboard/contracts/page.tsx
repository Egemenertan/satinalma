'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/loading'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  formatContractDate,
  formatContractMoney,
  isContractCurrentlyActive,
  type ContractDiscipline,
  type ContractOverview,
} from '@/lib/contracts'
import {
  fetchContractFilterSites,
  fetchContractInclusionsMap,
  fetchContractOverviews,
} from '@/services/contracts.service'
import { fetchSupplierPurchaseHistory } from '@/services/supplier-purchase-history.service'
import { enrichContractWithHistory } from '@/lib/supplier-purchase-history'
import { CreateContractWizard } from '@/components/contracts/CreateContractWizard'
import {
  CONTRACT_DISCIPLINES,
  contractCategoryLabel,
  contractDisciplineLabel,
  contractPartyLabel,
  resolveContractDiscipline,
} from '@/lib/contract-setup'
import { useToast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import {
  ChevronRight,
  FileText,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'

const fetcher = () => fetchContractOverviews()

export default function ContractsPage() {
  const router = useRouter()
  const { showToast } = useToast()
  const { data, isLoading, error, mutate } = useSWR('supplier_contracts/overview', fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 30000,
  })
  const { data: constructionSites = [] } = useSWR(
    'supplier_contracts/construction_sites',
    fetchContractFilterSites,
    {
      revalidateOnFocus: false,
      dedupingInterval: 120000,
    }
  )

  const [selectedSiteId, setSelectedSiteId] = useState<string>('all')
  const [selectedDiscipline, setSelectedDiscipline] = useState<'all' | ContractDiscipline>('all')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | 'active' | 'expired'>('all')
  const [partyFilter, setPartyFilter] = useState<'all' | 'supplier' | 'subcontractor'>('all')
  const [createOpen, setCreateOpen] = useState(false)

  const rawContracts = data || []
  const supplierIds = useMemo(
    () => Array.from(new Set(rawContracts.map((contract) => contract.supplier_id).filter(Boolean))),
    [rawContracts]
  )
  const { data: histories } = useSWR(
    supplierIds.length ? `supplier_purchase_history/list/${supplierIds.join(',')}` : null,
    async () => {
      const entries = await Promise.all(
        supplierIds.map(async (supplierId) => {
          const history = await fetchSupplierPurchaseHistory(supplierId)
          return [supplierId, history] as const
        })
      )
      return Object.fromEntries(entries)
    },
    { revalidateOnFocus: false, dedupingInterval: 30000 }
  )
  const { data: inclusions } = useSWR(
    rawContracts.length
      ? `supplier_contracts/inclusions/${rawContracts.map((row) => row.id).join(',')}`
      : null,
    () => fetchContractInclusionsMap(rawContracts.map((row) => row.id)),
    { revalidateOnFocus: false }
  )

  const contracts = useMemo(
    () =>
      rawContracts.map((contract) =>
        enrichContractWithHistory(
          contract,
          histories?.[contract.supplier_id],
          inclusions?.[contract.id] || []
        )
      ),
    [rawContracts, histories, inclusions]
  )

  const siteCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const contract of contracts) {
      for (const sid of contract.site_ids) {
        counts.set(sid, (counts.get(sid) || 0) + 1)
      }
    }
    return counts
  }, [contracts])

  const siteScopedContracts = useMemo(() => {
    if (selectedSiteId === 'all') return contracts
    return contracts.filter((contract) => contract.site_ids.includes(selectedSiteId))
  }, [contracts, selectedSiteId])

  const disciplineCounts = useMemo(() => {
    const counts: Record<ContractDiscipline, number> = {
      insaat: 0,
      mekanik: 0,
      elektrik: 0,
      satinalma: 0,
      hizmet_alimi: 0,
    }
    for (const contract of siteScopedContracts) {
      const resolved = resolveContractDiscipline(contract)
      if (resolved) counts[resolved] += 1
    }
    return counts
  }, [siteScopedContracts])

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR')
    return siteScopedContracts.filter((contract) => {
      if (selectedDiscipline !== 'all') {
        const resolved = resolveContractDiscipline(contract)
        if (resolved !== selectedDiscipline) return false
      }

      const active = isContractCurrentlyActive(contract)
      if (status === 'active' && !active) return false
      if (status === 'expired' && active) return false

      if (partyFilter !== 'all' && contract.party_kind !== partyFilter) return false

      if (!q) return true
      const resolvedDiscipline = resolveContractDiscipline(contract)
      const d = contract.contract_details
      const hay = [
        contract.supplier_name,
        contract.title,
        contract.contract_no,
        contractCategoryLabel(contract.contract_category),
        contractDisciplineLabel(resolvedDiscipline),
        contractPartyLabel(contract.party_kind),
        d?.work_item,
        d?.scope,
        d?.price_type,
        d?.material_or_labor,
        ...(d?.company?.contact_persons || []),
        ...(d?.company?.phones || []),
        ...(d?.company?.tax_numbers || []),
        ...(d?.addenda || []).map((a) => `${a.number || ''} ${a.scope || ''}`),
        ...contract.site_labels,
        ...contract.items.map((item) => item.material_item),
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('tr-TR')
      return hay.includes(q)
    })
  }, [siteScopedContracts, selectedDiscipline, search, status, partyFilter])

  const stats = useMemo(() => {
    const subcontractors = filtered.filter((c) => c.party_kind === 'subcontractor').length
    const suppliers = filtered.filter((c) => c.party_kind !== 'subcontractor').length
    const expired = filtered.filter((c) => c.is_expired).length
    return { total: filtered.length, subcontractors, suppliers, expired }
  }, [filtered])

  const selectedSiteName = useMemo(() => {
    if (selectedSiteId === 'all') return null
    return constructionSites.find((s) => s.id === selectedSiteId)?.name || null
  }, [selectedSiteId, constructionSites])

  const hasActiveFilters =
    selectedSiteId !== 'all' ||
    selectedDiscipline !== 'all' ||
    status !== 'all' ||
    partyFilter !== 'all' ||
    search.trim().length > 0

  const resetFilters = () => {
    setSelectedSiteId('all')
    setSelectedDiscipline('all')
    setStatus('all')
    setPartyFilter('all')
    setSearch('')
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loading />
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-10">
      {/* Compact Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="inline-block border-b-2 border-[#00E676] pb-1.5 text-2xl sm:text-3xl font-semibold text-neutral-950 tracking-tight">
            Sözleşmeler
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
            <span>
              <strong className="font-semibold text-neutral-900">{stats.total}</strong> sözleşme
            </span>
            <span className="text-neutral-300">·</span>
            <span>
              <strong className="font-semibold text-neutral-800">{stats.subcontractors}</strong> taşeron
            </span>
            <span className="text-neutral-300">·</span>
            <span>
              <strong className="font-semibold text-neutral-800">{stats.suppliers}</strong> tedarikçi
            </span>
            {stats.expired > 0 && (
              <>
                <span className="text-neutral-300">·</span>
                <span className="text-rose-600 font-medium">{stats.expired} pasif</span>
              </>
            )}
          </div>
        </div>

        <Button
          type="button"
          className="h-10 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-4 text-xs font-semibold gap-1.5 shadow-xs self-start sm:self-auto"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4 text-[#00E676]" />
          Sözleşme Oluştur
        </Button>
      </div>

      {error && (
        <p className="text-sm text-rose-600">Sözleşmeler yüklenirken bir hata oluştu.</p>
      )}

      {/* Compact Toolbar (PurchaseRequestsTable style) */}
      <div className="rounded-2xl border border-neutral-200/80 bg-white p-3 space-y-2.5 shadow-2xs">
        {/* Satır 1: Arama + Taraf + Durum + Temizle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-1 min-w-[220px] items-center gap-1.5 rounded-full bg-[#f2f4f7] pl-3.5 pr-2">
            <Search className="h-4 w-4 shrink-0 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                selectedSiteName
                  ? `${selectedSiteName} içinde firma, sözleşme no veya iş kalemi ara...`
                  : 'Firma, sözleşme no, iş kalemi veya kapsam ara...'
              }
              className="w-full border-0 bg-transparent py-2 text-sm text-neutral-900 placeholder:font-light placeholder:text-neutral-400 !outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-white hover:text-neutral-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <Select
            value={partyFilter}
            onValueChange={(v) => setPartyFilter(v as 'all' | 'supplier' | 'subcontractor')}
          >
            <SelectTrigger className="h-9 w-32 rounded-full border-neutral-200 bg-white text-xs font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">Tüm Taraflar</SelectItem>
              <SelectItem value="subcontractor" className="text-xs">Taşeron</SelectItem>
              <SelectItem value="supplier" className="text-xs">Tedarikçi</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={status}
            onValueChange={(v) => setStatus(v as 'all' | 'active' | 'expired')}
          >
            <SelectTrigger className="h-9 w-32 rounded-full border-neutral-200 bg-white text-xs font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">Tüm Durumlar</SelectItem>
              <SelectItem value="active" className="text-xs">Aktif</SelectItem>
              <SelectItem value="expired" className="text-xs">Pasif</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950 transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              Temizle
            </button>
          )}
        </div>

        {/* Satır 2: Şantiyeler (Tek satır yatay kaydırılabilir) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedSiteId('all')}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all',
              selectedSiteId === 'all'
                ? 'bg-neutral-950 text-white'
                : 'bg-neutral-100/80 text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950'
            )}
          >
            <span>Tümü</span>
            <span
              className={cn(
                'text-[10px]',
                selectedSiteId === 'all' ? 'text-[#00E676] font-semibold' : 'text-neutral-400'
              )}
            >
              {contracts.length}
            </span>
          </button>

          {constructionSites.map((site) => {
            const active = selectedSiteId === site.id
            const count = siteCounts.get(site.id) || 0
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => setSelectedSiteId(site.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all',
                  active
                    ? 'bg-neutral-950 text-white'
                    : 'bg-neutral-100/80 text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950'
                )}
              >
                <span>{site.name}</span>
                <span
                  className={cn(
                    'text-[10px]',
                    active ? 'text-[#00E676] font-semibold' : 'text-neutral-400'
                  )}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Satır 3: Alt Kırılım (İnşaat, Mekanik, Elektrik, Satın Alma, Hizmet Alımı) */}
        <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-2">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedDiscipline('all')}
              className={cn(
                'shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-all',
                selectedDiscipline === 'all'
                  ? 'bg-emerald-50 text-emerald-900 font-semibold ring-1 ring-emerald-200'
                  : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
              )}
            >
              Tümü <span className="text-[10px] opacity-70">{siteScopedContracts.length}</span>
            </button>

            {CONTRACT_DISCIPLINES.map((disc) => {
              const active = selectedDiscipline === disc.id
              const count = disciplineCounts[disc.id] || 0
              return (
                <button
                  key={disc.id}
                  type="button"
                  onClick={() => setSelectedDiscipline(disc.id)}
                  className={cn(
                    'shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-all',
                    active
                      ? 'bg-emerald-50 text-emerald-900 font-semibold ring-1 ring-emerald-200'
                      : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
                  )}
                >
                  {disc.label} <span className="text-[10px] opacity-70">{count}</span>
                </button>
              )
            })}
          </div>

          <span className="hidden sm:inline shrink-0 text-xs text-neutral-400">
            {filtered.length} sonuç
          </span>
        </div>
      </div>

      {/* Table View (PurchaseRequestsTable aesthetic) */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200/80 bg-white p-12 text-center shadow-2xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100">
            <FileText className="h-5 w-5 text-neutral-400" />
          </div>
          <h2 className="text-sm font-semibold text-neutral-900">
            {hasActiveFilters ? 'Filtrelere uygun sözleşme bulunamadı' : 'Henüz sözleşme yok'}
          </h2>
          <p className="mt-1 text-xs text-neutral-500">
            {hasActiveFilters
              ? 'Farklı bir şantiye, branş veya arama terimi deneyin.'
              : 'Yeni bir sözleşme oluşturarak başlayabilirsiniz.'}
          </p>
          {hasActiveFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="mt-4 rounded-xl text-xs"
            >
              Filtreleri Temizle
            </Button>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-neutral-200/80 bg-white overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/70 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="py-3 pl-4 pr-3">Durum</th>
                  <th className="py-3 px-3">Sözleşme No</th>
                  <th className="py-3 px-3">Firma / Paydaş</th>
                  <th className="py-3 px-3">İş Kalemi & Kapsam</th>
                  <th className="py-3 px-3">Şantiye & Branş</th>
                  <th className="py-3 px-3 text-right">Bedel & KDV</th>
                  <th className="py-3 pl-3 pr-4 text-right">Tarih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-sm">
                {filtered.map((contract) => (
                  <ContractTableRow
                    key={contract.id}
                    contract={contract}
                    onClick={() => router.push(`/dashboard/contracts/${contract.id}`)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CreateContractWizard
        open={createOpen}
        onOpenChange={setCreateOpen}
        showToast={showToast}
        onCreated={() => mutate()}
      />
    </div>
  )
}

function ContractTableRow({
  contract,
  onClick,
}: {
  contract: ContractOverview
  onClick: () => void
}) {
  const details = contract.contract_details
  const discipline = contractDisciplineLabel(resolveContractDiscipline(contract))
  const addendaCount = details?.addenda?.length || 0
  const vat = details?.taxes_and_logistics?.vat
  const isActive = isContractCurrentlyActive(contract)

  return (
    <tr
      onClick={onClick}
      className="group cursor-pointer hover:bg-neutral-50/90 transition-colors"
    >
      {/* Durum */}
      <td className="py-3.5 pl-4 pr-3 whitespace-nowrap align-top">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
            isActive
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-neutral-100 text-neutral-500'
          )}
        >
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              isActive ? 'bg-emerald-500' : 'bg-neutral-400'
            )}
          />
          {isActive ? 'Aktif' : 'Pasif'}
        </span>
      </td>

      {/* Sözleşme No */}
      <td className="py-3.5 px-3 whitespace-nowrap align-top">
        <span className="font-mono text-xs font-semibold text-neutral-900">
          {contract.contract_no || '—'}
        </span>
        {addendaCount > 0 && (
          <span className="mt-1 block w-fit rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            +{addendaCount} Zeyilname
          </span>
        )}
      </td>

      {/* Firma */}
      <td className="py-3.5 px-3 align-top max-w-[220px]">
        <p className="font-semibold text-neutral-950 text-xs sm:text-sm leading-snug line-clamp-1">
          {contract.supplier_name}
        </p>
        <span className="mt-0.5 inline-block text-[11px] text-neutral-400">
          {contractPartyLabel(contract.party_kind)}
        </span>
      </td>

      {/* İş Kalemi & Kapsam */}
      <td className="py-3.5 px-3 align-top max-w-[300px]">
        <p className="text-xs sm:text-sm font-medium text-neutral-900 leading-snug line-clamp-1">
          {contract.title || 'Toplu alım sözleşmesi'}
        </p>
        {(details?.scope || details?.price_type) && (
          <p className="mt-0.5 text-[11px] text-neutral-500 line-clamp-1">
            {details?.scope || details?.price_type}
          </p>
        )}
      </td>

      {/* Şantiye & Branş */}
      <td className="py-3.5 px-3 align-top whitespace-nowrap">
        <div className="flex flex-wrap items-center gap-1">
          {contract.site_labels.slice(0, 2).map((label) => (
            <span
              key={label}
              className="rounded-md bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700"
            >
              {label}
            </span>
          ))}
          {discipline && (
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              {discipline}
            </span>
          )}
        </div>
      </td>

      {/* Bedel & KDV */}
      <td className="py-3.5 px-3 text-right whitespace-nowrap align-top">
        <p className="text-xs sm:text-sm font-semibold text-neutral-950 tabular-nums">
          {contract.budget_amount != null
            ? formatContractMoney(contract.budget_amount, contract.budget_currency)
            : details?.price_type || '—'}
        </p>
        {vat && (
          <span className="text-[11px] text-neutral-400">KDV: {vat}</span>
        )}
      </td>

      {/* Tarih + Chevron */}
      <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap align-top">
        <div className="inline-flex items-center gap-2">
          <div className="text-right">
            <p className="text-xs text-neutral-700 tabular-nums">
              {contract.start_date ? formatContractDate(contract.start_date) : '—'}
            </p>
            {contract.end_date && (
              <p className="text-[10px] text-neutral-400 tabular-nums">
                → {formatContractDate(contract.end_date)}
              </p>
            )}
          </div>
          <ChevronRight className="h-4 w-4 text-neutral-300 group-hover:text-neutral-900 group-hover:translate-x-0.5 transition-all" />
        </div>
      </td>
    </tr>
  )
}
