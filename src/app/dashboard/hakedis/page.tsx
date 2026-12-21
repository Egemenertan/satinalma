'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import useSWR from 'swr'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/loading'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { useCurrentProfile } from '@/lib/auth/current-profile'
import { fetchContractFilterSites } from '@/services/contracts.service'
import {
  createProgressPayment,
  deleteProgressPayment,
  fetchContractBoqItems,
  fetchHakedisContracts,
  fetchProgressPaymentsByContract,
} from '@/services/hakedis.service'
import { formatContractDate, formatContractMoney } from '@/lib/contracts'
import {
  extractBlocksFromBoq,
  getBlockQuantity,
  parseRateFromText,
  PROGRESS_PAYMENT_STATUS_META,
  type ContractBoqItem,
  type HakedisContractOption,
  type ProgressPayment,
  type ProgressPaymentStatus,
} from '@/types/hakedis'
import { ContractPickerModal } from '@/components/hakedis/ContractPickerModal'
import { HakedisReportModal } from '@/components/hakedis/HakedisReportModal'
import { cn } from '@/lib/utils'
import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  FileSpreadsheet,
  History,
  Layers,
  Search,
  Trash2,
  X,
} from 'lucide-react'

const fmtQty = (n: number) =>
  n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })

const fmtPct = (n: number) =>
  `%${n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

function HakedisPageInner() {
  const searchParams = useSearchParams()
  const initialContractId = searchParams.get('contractId')
  const { showToast } = useToast()
  const { data: profile } = useCurrentProfile()

  const { data: sites, isLoading: sitesLoading } = useSWR(
    'hakedis/sites',
    fetchContractFilterSites,
    { revalidateOnFocus: false }
  )
  const {
    data: contracts,
    isLoading: contractsLoading,
    error: contractsError,
  } = useSWR('hakedis/contracts-fast', fetchHakedisContracts, {
    revalidateOnFocus: false,
  })

  const [selectedSiteId, setSelectedSiteId] = useState<string>('')
  const [selectedContractId, setSelectedContractId] = useState<string>(initialContractId || '')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'entry' | 'history'>('entry')

  // Auto-select initial contract & site
  useEffect(() => {
    if (!contracts || contracts.length === 0) return

    if (initialContractId) {
      const target = contracts.find((c) => c.id === initialContractId)
      if (target) {
        setSelectedContractId(target.id)
        if (target.site_ids.length > 0 && !selectedSiteId) {
          setSelectedSiteId(target.site_ids[0])
        }
        return
      }
    }

    if (!selectedContractId) {
      const withBoq = contracts.find((c) => c.boq_count > 0) || contracts[0]
      if (withBoq) {
        setSelectedContractId(withBoq.id)
        if (withBoq.site_ids.length > 0) {
          setSelectedSiteId(withBoq.site_ids[0])
        }
      }
    }
  }, [contracts, initialContractId, selectedContractId, selectedSiteId])

  const selectedContract = useMemo(
    () => (contracts || []).find((c) => c.id === selectedContractId) || null,
    [contracts, selectedContractId]
  )

  const selectedSiteName = useMemo(() => {
    const found = (sites || []).find((s) => s.id === selectedSiteId)
    if (found) return found.name
    const byContract = (sites || []).find((s) =>
      (selectedContract?.site_ids || []).includes(s.id)
    )
    return byContract?.name || 'Şantiye'
  }, [sites, selectedSiteId, selectedContract])

  // Fetch BOQ items & saved progress payments for selected contract
  const { data: boqItems, isLoading: boqLoading } = useSWR(
    selectedContractId ? `contract_boq_items/${selectedContractId}` : null,
    () => fetchContractBoqItems(selectedContractId),
    { revalidateOnFocus: false }
  )

  const {
    data: payments,
    isLoading: paymentsLoading,
    mutate: mutatePayments,
  } = useSWR(
    selectedContractId ? `progress_payments/${selectedContractId}` : null,
    () => fetchProgressPaymentsByContract(selectedContractId),
    { revalidateOnFocus: false }
  )

  // Block & filter state
  const blocks = useMemo(() => extractBlocksFromBoq(boqItems || []), [boqItems])
  const [selectedBlock, setSelectedBlock] = useState<string>('A Blok')
  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('all')
  const [onlyWithQty, setOnlyWithQty] = useState(true)
  const [onlyEntered, setOnlyEntered] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 40

  useEffect(() => {
    if (blocks.length > 0 && !blocks.includes(selectedBlock) && selectedBlock !== 'Tümü') {
      setSelectedBlock(blocks[0])
    } else if (blocks.length === 0) {
      setSelectedBlock('Genel')
    }
    setPage(1)
  }, [blocks, selectedContractId])

  // Draft inputs: key = `${boqItemId}::${blockName}`
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({})

  useEffect(() => {
    setDraftInputs({})
    setGroupFilter('all')
    setSearch('')
    setOnlyEntered(false)
  }, [selectedContractId])

  const previousQtyMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of payments || []) {
      if (p.status === 'cancelled') continue
      for (const it of p.items || []) {
        const key = `${it.boq_item_id}::${it.block_name}`
        map.set(key, (map.get(key) || 0) + (Number(it.period_quantity) || 0))
      }
    }
    return map
  }, [payments])

  const getPreviousForItemInBlock = (itemId: string, blockName: string): number => {
    if (blockName === 'Tümü') {
      let sum = 0
      for (const [k, v] of previousQtyMap.entries()) {
        if (k.startsWith(`${itemId}::`)) sum += v
      }
      return sum
    }
    return previousQtyMap.get(`${itemId}::${blockName}`) || 0
  }

  const groups = useMemo(() => {
    const set = new Set<string>()
    for (const it of boqItems || []) {
      if (it.group_name) set.add(it.group_name)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'))
  }, [boqItems])

  const activeBlockKey = selectedBlock === 'Tümü' ? 'Genel' : selectedBlock

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (boqItems || []).filter((it) => {
      const qty = getBlockQuantity(it, selectedBlock)
      if (onlyWithQty && qty <= 0) return false
      if (selectedBlock !== 'Tümü' && selectedBlock !== 'Genel' && qty <= 0) return false
      if (groupFilter !== 'all' && it.group_name !== groupFilter) return false
      if (onlyEntered) {
        const key = `${it.id}::${activeBlockKey}`
        const val = Number((draftInputs[key] || '').replace(',', '.'))
        if (!Number.isFinite(val) || val <= 0) return false
      }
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
  }, [
    boqItems,
    selectedBlock,
    onlyWithQty,
    groupFilter,
    onlyEntered,
    search,
    draftInputs,
    activeBlockKey,
  ])

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageItems = useMemo(
    () => filteredItems.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredItems, safePage]
  )

  const boqById = useMemo(() => {
    const m = new Map<string, ContractBoqItem>()
    for (const it of boqItems || []) m.set(it.id, it)
    return m
  }, [boqItems])

  const enteredLines = useMemo(() => {
    const result: Array<{
      boqItem: ContractBoqItem
      blockName: string
      contractedQty: number
      previousQty: number
      periodQty: number
      cumulativeQty: number
      unitPrice: number
      periodAmount: number
    }> = []

    for (const [key, raw] of Object.entries(draftInputs)) {
      const parsed = Number(String(raw).replace(',', '.'))
      if (!Number.isFinite(parsed) || parsed <= 0) continue
      const [boqItemId, blockName] = key.split('::')
      const item = boqById.get(boqItemId)
      if (!item) continue
      const contractedQty = getBlockQuantity(item, blockName)
      const previousQty = previousQtyMap.get(key) || 0
      const periodAmount = round2(parsed * item.unit_price)
      result.push({
        boqItem: item,
        blockName,
        contractedQty,
        previousQty,
        periodQty: parsed,
        cumulativeQty: previousQty + parsed,
        unitPrice: item.unit_price,
        periodAmount,
      })
    }

    return result.sort((a, b) => a.boqItem.row_index - b.boqItem.row_index)
  }, [draftInputs, boqById, previousQtyMap])

  const contractBoqTotal = useMemo(() => {
    const sumBoq = (boqItems || []).reduce((s, i) => s + (Number(i.total_price) || 0), 0)
    if (sumBoq > 0) return round2(sumBoq)
    return Number(selectedContract?.budget_amount) || 0
  }, [boqItems, selectedContract])

  const previousCumulativeAmount = useMemo(() => {
    return round2(
      (payments || [])
        .filter((p) => p.status !== 'cancelled')
        .reduce((s, p) => s + (Number(p.period_amount) || 0), 0)
    )
  }, [payments])

  const draftPeriodAmount = useMemo(
    () => round2(enteredLines.reduce((s, l) => s + l.periodAmount, 0)),
    [enteredLines]
  )

  const draftCumulativeAmount = round2(previousCumulativeAmount + draftPeriodAmount)
  const draftCompletionPct =
    contractBoqTotal > 0 ? (draftCumulativeAmount / contractBoqTotal) * 100 : 0

  const enteredCountByBlock = useMemo(() => {
    const map: Record<string, number> = {}
    for (const l of enteredLines) {
      map[l.blockName] = (map[l.blockName] || 0) + 1
    }
    return map
  }, [enteredLines])

  // Save Modal state
  const [saveOpen, setSaveOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [hakedisTitle, setHakedisTitle] = useState('')
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [vatRate, setVatRate] = useState('16')
  const [retentionRate, setRetentionRate] = useState('5')
  const [otherDeductions, setOtherDeductions] = useState('0')
  const [statusValue, setStatusValue] = useState<ProgressPaymentStatus>('approved')
  const [notes, setNotes] = useState('')

  // Report Modal state
  const [reportPayment, setReportPayment] = useState<ProgressPayment | null>(null)
  const [reportOpen, setReportOpen] = useState(false)

  const openSaveDialog = () => {
    if (enteredLines.length === 0) {
      showToast('Önce en az bir kalem için yapılan miktar girin.', 'error')
      return
    }
    const nextNo = ((payments || []).reduce((m, p) => Math.max(m, p.hakedis_no), 0) || 0) + 1
    setHakedisTitle(`${nextNo}. Nolu Hakediş`)
    const details = selectedContract?.contract_details
    const parsedVat = parseRateFromText(details?.taxes_and_logistics?.vat)
    const parsedRetention = parseRateFromText(details?.guarantees_and_penalties?.retention_money)
    setVatRate(String(parsedVat || 0))
    setRetentionRate(String(parsedRetention || 0))
    setOtherDeductions('0')
    setStatusValue('approved')
    setNotes('')
    setSaveOpen(true)
  }

  const modalVatAmount = round2((draftPeriodAmount * (Number(vatRate) || 0)) / 100)
  const modalRetentionAmount = round2((draftPeriodAmount * (Number(retentionRate) || 0)) / 100)
  const modalOtherDeductions = round2(Number(otherDeductions) || 0)
  const modalNetPayable = round2(
    draftPeriodAmount + modalVatAmount - modalRetentionAmount - modalOtherDeductions
  )

  const handleSaveHakedis = async () => {
    if (!selectedContract) return
    setSaving(true)
    try {
      const uniqueBlocks = Array.from(new Set(enteredLines.map((l) => l.blockName)))
      const blockScopeLabel =
        uniqueBlocks.length === 1 ? uniqueBlocks[0] : uniqueBlocks.join(', ')

      const created = await createProgressPayment({
        contract_id: selectedContract.id,
        contract_no: selectedContract.contract_no,
        site_id: selectedSiteId || selectedContract.site_ids[0] || null,
        title: hakedisTitle,
        period_start: periodStart || null,
        period_end: periodEnd || null,
        payment_date: paymentDate,
        block_scope: blockScopeLabel,
        status: statusValue,
        currency: selectedContract.budget_currency || 'GBP',
        vat_rate: Number(vatRate) || 0,
        retention_rate: Number(retentionRate) || 0,
        other_deductions: Number(otherDeductions) || 0,
        contract_total_amount: contractBoqTotal,
        notes,
        created_by: profile?.userId || null,
        created_by_name: profile?.fullName || profile?.email || null,
        lines: enteredLines.map((l) => ({
          boq_item_id: l.boqItem.id,
          block_name: l.blockName,
          contracted_quantity: l.contractedQty,
          previous_quantity: l.previousQty,
          period_quantity: l.periodQty,
          unit_price: l.unitPrice,
        })),
      })

      setDraftInputs({})
      setSaveOpen(false)
      await mutatePayments()
      setReportPayment(created)
      setReportOpen(true)
      showToast(`${created.hakedis_code} kaydedildi ve hakediş raporu oluşturuldu.`, 'success')
    } catch (err: any) {
      showToast(err?.message || 'Hakediş kaydedilirken hata oluştu.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePayment = async (p: ProgressPayment) => {
    if (!window.confirm(`${p.hakedis_code} kaydını silmek istediğinize emin misiniz?`)) return
    try {
      await deleteProgressPayment(p.id)
      await mutatePayments()
      showToast('Hakediş kaydı silindi.', 'success')
    } catch (err: any) {
      showToast(err?.message || 'Hakediş silinemedi.', 'error')
    }
  }

  const setLineValue = (boqItemId: string, value: string) => {
    const key = `${boqItemId}::${activeBlockKey}`
    setDraftInputs((prev) => {
      if (value === '') {
        const next = { ...prev }
        delete next[key]
        return next
      }
      return { ...prev, [key]: value }
    })
  }

  const handleSelectContract = (contract: HakedisContractOption, siteId: string) => {
    setSelectedContractId(contract.id)
    if (siteId) setSelectedSiteId(siteId)
  }

  const currency = selectedContract?.budget_currency || 'GBP'

  if (sitesLoading || contractsLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loading size="md" text="Hakediş ekranı yükleniyor..." />
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-28 sm:pb-24">
      {/* Header + Segmented Tab */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-950">
            Hakediş
          </h1>
          <p className="mt-0.5 text-xs text-neutral-500">
            Şantiye, taşeron ve blok seçerek keşif üzerinden anlık ilerleme girin ve hakediş raporu oluşturun.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:inline-flex rounded-xl border border-neutral-200 bg-white p-0.5 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab('entry')}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors',
              activeTab === 'entry'
                ? 'bg-neutral-950 text-white'
                : 'text-neutral-600 hover:text-neutral-950'
            )}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>Hakediş Girişi</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors',
              activeTab === 'history'
                ? 'bg-neutral-950 text-white'
                : 'text-neutral-600 hover:text-neutral-950'
            )}
          >
            <History className="h-3.5 w-3.5" />
            <span>Kayıtlı ({(payments || []).length})</span>
          </button>
        </div>
      </div>

      {contractsError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          Sözleşme listesi yüklenirken hata oluştu. Sayfayı yenilemeyi deneyin.
        </div>
      )}

      {/* Active Project & Subcontractor Selector Card */}
      <div className="rounded-2xl border border-neutral-200/80 bg-white p-3.5 sm:p-4 shadow-2xs">
        {selectedContract ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700">
                  <Building2 className="h-3 w-3 text-neutral-500" />
                  {selectedSiteName}
                </span>
                {selectedContract.contract_no && (
                  <span className="font-mono text-[11px] text-neutral-400">
                    {selectedContract.contract_no}
                  </span>
                )}
                {selectedContract.boq_count > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <FileSpreadsheet className="h-3 w-3" />
                    {selectedContract.boq_count} kalem keşif
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="text-base sm:text-lg font-semibold text-neutral-950 truncate">
                  {selectedContract.supplier_name}
                </h2>
                <span className="text-xs text-neutral-500 truncate">
                  {selectedContract.title || 'Sözleşme'}
                </span>
              </div>

              {/* Compact Progress Strip */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 pt-0.5">
                <span>
                  Keşif:{' '}
                  <strong className="font-semibold text-neutral-900 tabular-nums">
                    {formatContractMoney(contractBoqTotal, currency)}
                  </strong>
                </span>
                <span className="text-neutral-300">·</span>
                <span>
                  Kümülatif:{' '}
                  <strong className="font-semibold text-emerald-700 tabular-nums">
                    {formatContractMoney(draftCumulativeAmount, currency)} ({fmtPct(draftCompletionPct)})
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPickerOpen(true)}
                className="flex-1 sm:flex-none h-9 rounded-xl border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-900 text-xs font-semibold gap-1.5 px-3.5"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Taşeron / Şantiye Değiştir
              </Button>
              <Link
                href={`/dashboard/contracts/${selectedContract.id}`}
                title="Sözleşme Detayı"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950"
              >
                <ExternalLink className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="w-full flex items-center justify-between gap-3 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 px-4 py-3.5 text-left hover:bg-neutral-100/70 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-950 text-[#00E676]">
                <Search className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-neutral-950">
                  Şantiye ve Taşeron Seçin
                </p>
                <p className="text-xs text-neutral-500">
                  Arama yaparak hakediş girişi yapacağınız sözleşmeyi bulun
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-neutral-400" />
          </button>
        )}
      </div>

      {/* Filters & Block Pills (Entry tab) */}
      {activeTab === 'entry' && selectedContract && (boqItems || []).length > 0 && (
        <div className="rounded-2xl border border-neutral-200/80 bg-white p-3 space-y-2.5 shadow-2xs">
          {/* Search + Group + Quick Toggles */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex flex-1 items-center gap-1.5 rounded-full bg-[#f2f4f7] pl-3.5 pr-2">
              <Search className="h-4 w-4 shrink-0 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
                placeholder="İşçilik, malzeme, poz no, grup veya marka ara..."
                className="w-full border-0 bg-transparent py-2 text-sm text-neutral-900 placeholder:font-light placeholder:text-neutral-400 !outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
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

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
              <Select
                value={groupFilter}
                onValueChange={(v) => {
                  setGroupFilter(v)
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 min-w-[140px] sm:w-44 rounded-full border-neutral-200 bg-white text-xs font-medium">
                  <SelectValue placeholder="Tüm Gruplar" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="all" className="text-xs">
                    Tüm Gruplar ({groups.length})
                  </SelectItem>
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
                  'shrink-0 h-9 rounded-full px-3 text-xs font-medium border transition-colors whitespace-nowrap',
                  onlyWithQty
                    ? 'border-neutral-900 bg-neutral-900 text-white'
                    : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'
                )}
              >
                Metrajlılar
              </button>

              <button
                type="button"
                onClick={() => {
                  setOnlyEntered((v) => !v)
                  setPage(1)
                }}
                className={cn(
                  'shrink-0 h-9 rounded-full px-3 text-xs font-medium border transition-colors whitespace-nowrap',
                  onlyEntered
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'
                )}
              >
                Girilenler ({enteredLines.length})
              </button>
            </div>
          </div>

          {/* Horizontal Scrollable Block Pills */}
          <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-neutral-400 mr-0.5 shrink-0">
                <Layers className="h-3.5 w-3.5" />
                Blok:
              </span>
              {[...blocks, 'Tümü'].map((blk) => {
                const active = selectedBlock === blk
                const countInBlk =
                  blk === 'Tümü' ? enteredLines.length : enteredCountByBlock[blk] || 0
                return (
                  <button
                    key={blk}
                    type="button"
                    onClick={() => {
                      setSelectedBlock(blk)
                      setPage(1)
                    }}
                    className={cn(
                      'shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 sm:py-1 text-xs font-medium transition-colors whitespace-nowrap',
                      active
                        ? 'bg-neutral-950 text-white'
                        : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70'
                    )}
                  >
                    <span>{blk}</span>
                    {countInBlk > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 text-[10px] font-semibold',
                          active
                            ? 'bg-[#00E676] text-neutral-950'
                            : 'bg-emerald-100 text-emerald-800'
                        )}
                      >
                        {countInBlk}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            <span className="hidden sm:inline text-[11px] text-neutral-400 tabular-nums shrink-0">
              {filteredItems.length} kalem
            </span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {!selectedContract ? null : activeTab === 'entry' ? (
        boqLoading ? (
          <div className="flex min-h-[30vh] items-center justify-center rounded-2xl border border-neutral-200/80 bg-white">
            <Loading size="md" text="Keşif kalemleri yükleniyor..." />
          </div>
        ) : !boqItems || boqItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-200 bg-white py-12 px-4 text-center space-y-3">
            <FileSpreadsheet className="mx-auto h-8 w-8 text-neutral-300" />
            <div>
              <p className="text-sm font-medium text-neutral-800">
                Bu sözleşme için henüz keşif (BOQ) yüklenmemiş.
              </p>
              <p className="mt-1 text-xs text-neutral-400">
                Keşfi yüklü bir taşeron sözleşmesi seçmek için aşağıdan arama yapabilirsiniz.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPickerOpen(true)}
              className="rounded-xl text-xs gap-1.5"
            >
              <Search className="h-3.5 w-3.5" />
              Keşifli Sözleşme Seç
            </Button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-200 bg-white py-12 px-4 text-center text-xs text-neutral-500">
            Seçili filtrelerle eşleşen keşif kalemi bulunamadı.
          </div>
        ) : (
          <>
            {/* MOBILE VIEW: Touch-Friendly Cards (< md) */}
            <div className="md:hidden space-y-2.5">
              {pageItems.map((it) => {
                const contractedQty = getBlockQuantity(it, selectedBlock)
                const prevQty = getPreviousForItemInBlock(it.id, selectedBlock)
                const key = `${it.id}::${activeBlockKey}`
                const rawVal = draftInputs[key] ?? ''
                const periodQty = Number(rawVal.replace(',', '.'))
                const validPeriodQty =
                  Number.isFinite(periodQty) && periodQty > 0 ? periodQty : 0
                const cumQty = prevQty + validPeriodQty
                const remainingQty = Math.max(0, contractedQty - prevQty)
                const pct = contractedQty > 0 ? (cumQty / contractedQty) * 100 : 0
                const isOver = contractedQty > 0 && cumQty > contractedQty + 0.0001
                const periodAmount = round2(validPeriodQty * it.unit_price)

                return (
                  <div
                    key={it.id}
                    className={cn(
                      'rounded-2xl border bg-white p-3.5 space-y-3 shadow-2xs transition-colors',
                      validPeriodQty > 0
                        ? 'border-emerald-300 bg-emerald-50/25'
                        : 'border-neutral-200/80'
                    )}
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {it.item_no && (
                          <span className="font-mono text-[11px] font-semibold text-neutral-400">
                            #{it.item_no}
                          </span>
                        )}
                        {it.group_name && (
                          <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">
                            {it.group_name}
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-semibold tabular-nums text-neutral-700 shrink-0">
                        {formatContractMoney(it.unit_price, it.currency)} / {it.unit}
                      </span>
                    </div>

                    {/* Description */}
                    <div>
                      <p className="text-xs font-medium text-neutral-950 leading-snug">
                        {it.description}
                      </p>
                      {it.brand && (
                        <p className="mt-0.5 text-[10px] text-neutral-400 truncate">
                          {it.brand}
                        </p>
                      )}
                    </div>

                    {/* 3-stat strip */}
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-neutral-50 px-2.5 py-2 text-[11px]">
                      <div>
                        <p className="text-[10px] text-neutral-400">Keşif ({selectedBlock})</p>
                        <p className="font-semibold text-neutral-900 tabular-nums">
                          {fmtQty(contractedQty)} {it.unit}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-neutral-400">Önceki</p>
                        <p className="font-medium text-neutral-700 tabular-nums">
                          {fmtQty(prevQty)} {it.unit}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-neutral-400">Kalan</p>
                        <p className="font-medium text-neutral-700 tabular-nums">
                          {fmtQty(remainingQty)} {it.unit}
                        </p>
                      </div>
                    </div>

                    {/* Progress Entry Input + Quick % Buttons */}
                    <div className="flex items-center gap-2">
                      <div
                        className={cn(
                          'flex flex-1 items-center rounded-xl border bg-white px-3 h-10',
                          isOver
                            ? 'border-amber-400 bg-amber-50/40'
                            : validPeriodQty > 0
                            ? 'border-emerald-400'
                            : 'border-neutral-200'
                        )}
                      >
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={rawVal}
                          onChange={(e) => setLineValue(it.id, e.target.value)}
                          placeholder="Yapılan miktar..."
                          className="no-scroll-number w-full border-0 bg-transparent text-sm font-semibold text-neutral-950 placeholder:font-light placeholder:text-neutral-400 !outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
                        />
                        <span className="ml-1.5 text-xs text-neutral-400 shrink-0">
                          {it.unit}
                        </span>
                      </div>

                      {remainingQty > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setLineValue(it.id, String(Math.round((remainingQty / 2) * 100) / 100))
                            }
                            className="h-10 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 text-xs font-medium text-neutral-700 active:bg-neutral-900 active:text-white"
                          >
                            %50
                          </button>
                          <button
                            type="button"
                            onClick={() => setLineValue(it.id, String(remainingQty))}
                            className="h-10 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 text-xs font-semibold text-neutral-900 active:bg-neutral-900 active:text-white"
                          >
                            %100
                          </button>
                        </>
                      )}
                    </div>

                    {/* Live Progress Bar & Amount */}
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center justify-between text-[10px] tabular-nums">
                          <span
                            className={cn(
                              pct > 0 ? 'font-semibold text-emerald-700' : 'text-neutral-400'
                            )}
                          >
                            İlerleme {fmtPct(pct)}
                          </span>
                          {isOver && (
                            <span className="font-medium text-amber-600">Keşif aşımı</span>
                          )}
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              isOver ? 'bg-amber-500' : 'bg-emerald-500'
                            )}
                            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                          />
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[10px] text-neutral-400">Bu Dönem</p>
                        <p className="text-xs font-bold tabular-nums text-neutral-950">
                          {periodAmount > 0
                            ? formatContractMoney(periodAmount, it.currency)
                            : '—'}
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* DESKTOP VIEW: Clean Minimal Table (md+) */}
            <div className="hidden md:block rounded-2xl border border-neutral-200/80 bg-white shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200/80 bg-neutral-50/80 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      <th className="py-2.5 pl-4 pr-2 w-14">Poz</th>
                      <th className="py-2.5 px-2 min-w-[260px]">İş Kalemi / Grup</th>
                      <th className="py-2.5 px-2 text-right whitespace-nowrap">
                        Keşif ({selectedBlock})
                      </th>
                      <th className="py-2.5 px-2 text-right whitespace-nowrap">Önceki</th>
                      <th className="py-2.5 px-2 text-right w-48 whitespace-nowrap">
                        Bu Dönem Yapılan
                      </th>
                      <th className="py-2.5 px-2 w-32 whitespace-nowrap">İlerleme</th>
                      <th className="py-2.5 px-2 text-right whitespace-nowrap">Birim Fiyat</th>
                      <th className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                        Bu Dönem Tutar
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 text-xs">
                    {pageItems.map((it) => {
                      const contractedQty = getBlockQuantity(it, selectedBlock)
                      const prevQty = getPreviousForItemInBlock(it.id, selectedBlock)
                      const key = `${it.id}::${activeBlockKey}`
                      const rawVal = draftInputs[key] ?? ''
                      const periodQty = Number(rawVal.replace(',', '.'))
                      const validPeriodQty =
                        Number.isFinite(periodQty) && periodQty > 0 ? periodQty : 0
                      const cumQty = prevQty + validPeriodQty
                      const remainingQty = Math.max(0, contractedQty - prevQty)
                      const pct = contractedQty > 0 ? (cumQty / contractedQty) * 100 : 0
                      const isOver = contractedQty > 0 && cumQty > contractedQty + 0.0001
                      const periodAmount = round2(validPeriodQty * it.unit_price)

                      return (
                        <tr
                          key={it.id}
                          className={cn(
                            'transition-colors',
                            validPeriodQty > 0
                              ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                              : 'hover:bg-neutral-50/70'
                          )}
                        >
                          <td className="py-2.5 pl-4 pr-2 font-mono text-[11px] text-neutral-500">
                            {it.item_no || '—'}
                          </td>
                          <td className="py-2.5 px-2">
                            <p className="font-medium text-neutral-900 leading-snug">
                              {it.description}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-neutral-400">
                              {it.group_name && (
                                <span className="rounded bg-neutral-100 px-1.5 py-0.2 font-medium text-neutral-600">
                                  {it.group_name}
                                </span>
                              )}
                              {it.brand && (
                                <span className="truncate max-w-[220px]">{it.brand}</span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-medium text-neutral-800">
                            {contractedQty > 0 ? `${fmtQty(contractedQty)} ${it.unit}` : '—'}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-500">
                            {prevQty > 0 ? `${fmtQty(prevQty)} ${it.unit}` : '0'}
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex items-center justify-end gap-1">
                              <div
                                className={cn(
                                  'flex items-center rounded-lg border bg-white px-2 h-8 w-28',
                                  isOver
                                    ? 'border-amber-400 bg-amber-50/40'
                                    : validPeriodQty > 0
                                    ? 'border-emerald-400'
                                    : 'border-neutral-200'
                                )}
                              >
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={rawVal}
                                  onChange={(e) => setLineValue(it.id, e.target.value)}
                                  placeholder="0"
                                  className="no-scroll-number w-full border-0 bg-transparent text-right text-xs font-semibold text-neutral-950 placeholder:font-light placeholder:text-neutral-300 !outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
                                />
                                <span className="ml-1 text-[10px] text-neutral-400 shrink-0">
                                  {it.unit}
                                </span>
                              </div>
                              {remainingQty > 0 && (
                                <button
                                  type="button"
                                  title={`Kalanın tamamını doldur (${fmtQty(remainingQty)} ${it.unit})`}
                                  onClick={() => setLineValue(it.id, String(remainingQty))}
                                  className="h-8 rounded-lg border border-neutral-200 bg-neutral-50 px-1.5 text-[10px] font-medium text-neutral-600 hover:bg-neutral-900 hover:text-white hover:border-neutral-900 transition-colors"
                                >
                                  %100
                                </button>
                              )}
                            </div>
                            {isOver && (
                              <p className="mt-0.5 text-right text-[10px] font-medium text-amber-600">
                                Keşif aşımı
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px] tabular-nums">
                                <span
                                  className={cn(
                                    pct > 0 ? 'font-semibold text-emerald-700' : 'text-neutral-400'
                                  )}
                                >
                                  {fmtPct(pct)}
                                </span>
                                <span className="text-neutral-400">
                                  {fmtQty(cumQty)}/{fmtQty(contractedQty)}
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                                <div
                                  className={cn(
                                    'h-full rounded-full transition-all',
                                    isOver ? 'bg-amber-500' : 'bg-emerald-500'
                                  )}
                                  style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-neutral-600">
                            {formatContractMoney(it.unit_price, it.currency)}
                          </td>
                          <td className="py-2.5 pl-2 pr-4 text-right tabular-nums whitespace-nowrap font-semibold text-neutral-950">
                            {periodAmount > 0
                              ? formatContractMoney(periodAmount, it.currency)
                              : '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between rounded-xl border border-neutral-200/80 bg-white px-4 py-2.5 text-xs text-neutral-500">
                <span>
                  Sayfa {safePage} / {totalPages} · {filteredItems.length} kalem
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-lg text-xs"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Önceki
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-lg text-xs"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Sonraki
                  </Button>
                </div>
              </div>
            )}
          </>
        )
      ) : (
        /* KAYITLI HAKEDİŞLER (Mobile Cards + Desktop Table) */
        <>
          {paymentsLoading ? (
            <div className="flex min-h-[24vh] items-center justify-center rounded-2xl border border-neutral-200/80 bg-white">
              <Loading size="sm" text="Kayıtlı hakedişler yükleniyor..." />
            </div>
          ) : !payments || payments.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200/80 bg-white py-14 px-4 text-center space-y-2.5">
              <History className="mx-auto h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-700">
                Bu sözleşme için henüz kaydedilmiş hakediş bulunmuyor.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab('entry')}
                className="rounded-xl text-xs"
              >
                İlk Hakedişi Oluştur
              </Button>
            </div>
          ) : (
            <>
              {/* Mobile History Cards */}
              <div className="md:hidden space-y-2.5">
                {payments.map((p) => {
                  const st = PROGRESS_PAYMENT_STATUS_META[p.status]
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        setReportPayment(p)
                        setReportOpen(true)
                      }}
                      className="rounded-2xl border border-neutral-200/80 bg-white p-4 space-y-3 shadow-2xs active:bg-neutral-50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-neutral-950">
                            {p.title || `${p.hakedis_no}. Nolu Hakediş`}
                          </p>
                          <p className="font-mono text-[11px] text-neutral-400">
                            {p.hakedis_code} · {formatContractDate(p.payment_date)}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium shrink-0',
                            st.className
                          )}
                        >
                          {st.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-neutral-50 p-2.5 text-xs">
                        <div>
                          <p className="text-[10px] text-neutral-400">Bu Dönem (KDV Hariç)</p>
                          <p className="font-semibold text-emerald-700 tabular-nums">
                            {formatContractMoney(p.period_amount, p.currency)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] text-neutral-400">Net Ödenecek</p>
                          <p className="font-bold text-neutral-950 tabular-nums">
                            {formatContractMoney(p.net_payable_amount, p.currency)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-neutral-500">
                        <span>
                          {p.block_scope} · {(p.items || []).length} kalem · İlerleme{' '}
                          <strong className="text-neutral-800">{fmtPct(p.completion_percent)}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDeletePayment(p)
                          }}
                          className="p-1.5 rounded-lg text-neutral-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Desktop History Table */}
              <div className="hidden md:block rounded-2xl border border-neutral-200/80 bg-white shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200/80 bg-neutral-50/80 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                        <th className="py-3 pl-4 pr-2">Durum</th>
                        <th className="py-3 px-2">Hakediş No / Kodu</th>
                        <th className="py-3 px-2">Tarih & Kapsam</th>
                        <th className="py-3 px-2 text-right">Bu Dönem (KDV Hariç)</th>
                        <th className="py-3 px-2 text-right">Kümülatif & İlerleme</th>
                        <th className="py-3 px-2 text-right">Net Ödenecek</th>
                        <th className="py-3 pl-2 pr-4 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 text-xs">
                      {payments.map((p) => {
                        const st = PROGRESS_PAYMENT_STATUS_META[p.status]
                        return (
                          <tr
                            key={p.id}
                            onClick={() => {
                              setReportPayment(p)
                              setReportOpen(true)
                            }}
                            className="cursor-pointer hover:bg-neutral-50/80 transition-colors"
                          >
                            <td className="py-3 pl-4 pr-2 whitespace-nowrap">
                              <span
                                className={cn(
                                  'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
                                  st.className
                                )}
                              >
                                {st.label}
                              </span>
                            </td>
                            <td className="py-3 px-2">
                              <p className="font-semibold text-neutral-950">
                                {p.title || `${p.hakedis_no}. Nolu Hakediş`}
                              </p>
                              <p className="font-mono text-[11px] text-neutral-400">
                                {p.hakedis_code} · {(p.items || []).length} kalem
                              </p>
                            </td>
                            <td className="py-3 px-2 whitespace-nowrap text-neutral-600">
                              <p className="font-medium text-neutral-800">
                                {formatContractDate(p.payment_date)}
                              </p>
                              <p className="text-[11px] text-neutral-400">{p.block_scope}</p>
                            </td>
                            <td className="py-3 px-2 text-right tabular-nums whitespace-nowrap font-semibold text-emerald-700">
                              {formatContractMoney(p.period_amount, p.currency)}
                            </td>
                            <td className="py-3 px-2 text-right tabular-nums whitespace-nowrap">
                              <p className="font-medium text-neutral-900">
                                {formatContractMoney(p.cumulative_amount, p.currency)}
                              </p>
                              <p className="text-[11px] text-neutral-500">
                                {fmtPct(p.completion_percent)}
                              </p>
                            </td>
                            <td className="py-3 px-2 text-right tabular-nums whitespace-nowrap font-bold text-neutral-950">
                              {formatContractMoney(p.net_payable_amount, p.currency)}
                            </td>
                            <td
                              className="py-3 pl-2 pr-4 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setReportPayment(p)
                                    setReportOpen(true)
                                  }}
                                  className="h-7 rounded-lg text-[11px]"
                                >
                                  Raporu Gör
                                </Button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePayment(p)}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-400 hover:bg-rose-50 hover:text-rose-600"
                                  title="Hakedişi Sil"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Mobile-Responsive Sticky Bottom Summary Bar */}
      {activeTab === 'entry' && enteredLines.length > 0 && selectedContract && (
        <div className="fixed bottom-3 left-3 right-3 lg:left-[272px] z-30">
          <div className="mx-auto max-w-6xl rounded-2xl border border-neutral-800 bg-neutral-950/95 backdrop-blur px-4 py-3 text-white shadow-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center justify-between sm:justify-start gap-4 sm:gap-6 text-xs">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-neutral-400">
                  {enteredLines.length} Kalem · Bu Dönem
                </p>
                <p className="text-sm font-bold text-[#00E676] tabular-nums">
                  {formatContractMoney(draftPeriodAmount, currency)}
                </p>
              </div>
              <div className="text-right sm:text-left">
                <p className="text-[10px] uppercase tracking-wider text-neutral-400">
                  Kümülatif İlerleme
                </p>
                <p className="font-semibold text-white tabular-nums">
                  {fmtPct(draftCompletionPct)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDraftInputs({})}
                className="h-9 rounded-xl text-xs text-neutral-300 hover:bg-neutral-800 hover:text-white"
              >
                Temizle
              </Button>
              <Button
                type="button"
                onClick={openSaveDialog}
                className="flex-1 sm:flex-none h-9 rounded-xl bg-[#00E676] hover:bg-[#00c864] text-neutral-950 font-semibold text-xs px-4 gap-1.5"
              >
                <CheckCircle2 className="h-4 w-4" />
                Hakedişi Kaydet & Rapor
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Searchable Site + Subcontractor/Contract Picker Modal */}
      <ContractPickerModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        sites={sites || []}
        contracts={contracts || []}
        selectedSiteId={selectedSiteId}
        selectedContractId={selectedContractId}
        onSelect={handleSelectContract}
      />

      {/* Save Hakediş Modal */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border-neutral-200 p-5 sm:p-6 space-y-4">
          <DialogHeader className="text-left">
            <DialogTitle className="text-base font-semibold text-neutral-950">
              Hakedişi Kaydet ve Rapor Oluştur
            </DialogTitle>
            <p className="text-xs text-neutral-500">
              {selectedContract?.supplier_name} · {enteredLines.length} kalem ilerleme girişi
            </p>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2 space-y-1">
              <label className="font-medium text-neutral-700">Hakediş Başlığı</label>
              <input
                type="text"
                value={hakedisTitle}
                onChange={(e) => setHakedisTitle(e.target.value)}
                placeholder="Örn: 1. Nolu Hakediş"
                className="w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs placeholder:font-light placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-neutral-700">Hakediş Tarihi</label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-neutral-700">Durum</label>
              <Select
                value={statusValue}
                onValueChange={(v) => setStatusValue(v as ProgressPaymentStatus)}
              >
                <SelectTrigger className="h-9 rounded-xl border-neutral-200 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="approved" className="text-xs">Onaylandı</SelectItem>
                  <SelectItem value="submitted" className="text-xs">Onaya Sunuldu</SelectItem>
                  <SelectItem value="draft" className="text-xs">Taslak</SelectItem>
                  <SelectItem value="paid" className="text-xs">Ödendi</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="font-medium text-neutral-700">Dönem Başlangıç</label>
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-neutral-700">Dönem Bitiş</label>
              <input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-neutral-700">KDV (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
                className="no-scroll-number w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-neutral-700">Teminat Kesintisi (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={retentionRate}
                onChange={(e) => setRetentionRate(e.target.value)}
                className="no-scroll-number w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="font-medium text-neutral-700">
                Diğer Kesintiler / Avans Mahsubu ({currency})
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={otherDeductions}
                onChange={(e) => setOtherDeductions(e.target.value)}
                className="no-scroll-number w-full h-9 rounded-xl border border-neutral-200 px-3 text-xs focus:outline-none focus:border-neutral-900"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="font-medium text-neutral-700">Kontrol Notu</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Saha kontrolü veya hakedişle ilgili açıklama..."
                className="w-full rounded-xl border border-neutral-200 p-2.5 text-xs placeholder:font-light placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
              />
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-neutral-600">Bu Dönem Hakediş Tutarı</span>
              <span className="font-semibold tabular-nums">
                {formatContractMoney(draftPeriodAmount, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">KDV (%{vatRate || 0})</span>
              <span className="tabular-nums">+{formatContractMoney(modalVatAmount, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Teminat Kesintisi (%{retentionRate || 0})</span>
              <span className="tabular-nums text-rose-600">
                -{formatContractMoney(modalRetentionAmount, currency)}
              </span>
            </div>
            {modalOtherDeductions > 0 && (
              <div className="flex justify-between">
                <span className="text-neutral-500">Diğer Kesintiler</span>
                <span className="tabular-nums text-rose-600">
                  -{formatContractMoney(modalOtherDeductions, currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-neutral-200 pt-2 text-sm font-bold text-neutral-950">
              <span>Net Ödenecek</span>
              <span className="tabular-nums">{formatContractMoney(modalNetPayable, currency)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveOpen(false)}
              className="h-9 rounded-xl text-xs"
            >
              Vazgeç
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={handleSaveHakedis}
              className="h-9 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold px-4"
            >
              {saving ? 'Kaydediliyor...' : 'Kaydet ve Raporu Aç'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Printable / Exportable Hakediş Report Modal */}
      <HakedisReportModal
        open={reportOpen}
        onOpenChange={setReportOpen}
        payment={reportPayment}
        contractTitle={selectedContract?.title || 'Sözleşme'}
        contractNo={selectedContract?.contract_no || null}
        supplierName={selectedContract?.supplier_name || ''}
        siteName={selectedSiteName}
        onStatusUpdated={async () => {
          const updated = await mutatePayments()
          if (reportPayment && updated) {
            const refreshed = updated.find((x) => x.id === reportPayment.id)
            if (refreshed) setReportPayment(refreshed)
          }
        }}
      />
    </div>
  )
}

export default function HakedisPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center">
          <Loading size="md" text="Hakediş sayfası yükleniyor..." />
        </div>
      }
    >
      <HakedisPageInner />
    </Suspense>
  )
}
