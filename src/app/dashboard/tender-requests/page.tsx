'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loading } from '@/components/ui/loading'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { useCurrentProfile } from '@/lib/auth/current-profile'
import { cn } from '@/lib/utils'
import {
  ArrowUpRight,
  Building2,
  Calendar,
  Camera,
  FileText,
  Gavel,
  LayoutGrid,
  List,
  Package,
  Plus,
  Search,
  User,
} from 'lucide-react'
import {
  TENDER_PRIORITY_META,
  TENDER_STATUS_META,
  formatTenderCurrency,
  type TenderRequest,
  type TenderRequestStatus,
} from '@/types/tender'
import {
  fetchTenderRequests,
  fetchTenderSites,
} from '@/services/tender-requests.service'
import { CreateTenderRequestModal } from '@/components/tender-requests/CreateTenderRequestModal'
import { TenderDetailModal } from '@/components/tender-requests/TenderDetailModal'

const STATUS_TABS: Array<{ value: 'all' | TenderRequestStatus; label: string }> = [
  { value: 'all', label: 'Tümü' },
  { value: 'pending', label: 'Beklemede' },
  { value: 'in_review', label: 'İncelemede' },
  { value: 'in_tender', label: 'İhalede' },
  { value: 'completed', label: 'Tamamlandı' },
]

const PURCHASING_ACTION_ROLES = new Set(['admin', 'purchasing_officer'])
const TENDER_CREATOR_ROLES = new Set(['admin', 'site_manager'])

export default function TenderRequestsPage() {
  const router = useRouter()
  const { showToast } = useToast()
  const { data: profile } = useCurrentProfile()

  const userRole = profile?.role || ''
  const canCreate = TENDER_CREATOR_ROLES.has(userRole)
  const canManageStatus = PURCHASING_ACTION_ROLES.has(userRole)

  const siteManagerAllowedSiteIds = useMemo(() => {
    if (userRole !== 'site_manager' || !profile?.siteId) return null
    return Array.isArray(profile.siteId) ? profile.siteId : [profile.siteId]
  }, [userRole, profile?.siteId])

  const {
    data: requests,
    isLoading,
    error,
    mutate,
  } = useSWR('tender_requests/list', fetchTenderRequests, {
    revalidateOnFocus: false,
    dedupingInterval: 15000,
  })

  const { data: sites = [] } = useSWR(
    profile
      ? ['tender_requests/sites', userRole, siteManagerAllowedSiteIds?.join(',') || 'all']
      : null,
    () => fetchTenderSites(siteManagerAllowedSiteIds),
    {
      revalidateOnFocus: false,
      dedupingInterval: 120000,
    }
  )

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | TenderRequestStatus>('all')
  const [siteFilter, setSiteFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')

  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)

  const allRequests = requests || []

  const selectedRequest = useMemo(
    () => allRequests.find((r) => r.id === selectedRequestId) || null,
    [allRequests, selectedRequestId]
  )

  const stats = useMemo(() => {
    const total = allRequests.length
    const active = allRequests.filter(
      (r) => r.status === 'pending' || r.status === 'in_review'
    ).length
    const inTender = allRequests.filter((r) => r.status === 'in_tender').length
    const completed = allRequests.filter((r) => r.status === 'completed').length
    return { total, active, inTender, completed }
  }, [allRequests])

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR')
    return allRequests.filter((req) => {
      if (statusFilter !== 'all' && req.status !== statusFilter) return false
      if (siteFilter !== 'all' && req.site_id !== siteFilter) return false
      if (!q) return true
      const haystack = [
        req.tender_number,
        req.title,
        req.description,
        req.site_name,
        req.requester_name,
        ...req.items.map((i) => `${i.product_name} ${i.category_label || ''} ${i.brand_preference || ''}`),
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('tr-TR')
      return haystack.includes(q)
    })
  }, [allRequests, search, statusFilter, siteFilter])

  const handleOpenRequest = (id: string) => {
    if (canManageStatus) {
      router.push(`/dashboard/tender-requests/${id}`)
      return
    }
    setSelectedRequestId(id)
  }

  const canDeleteRequest = (req: TenderRequest | null) => {
    if (!req || !profile) return false
    if (profile.role === 'admin') return true
    // Şantiye yöneticisi yalnızca kendi oluşturduğu ve henüz beklemede olan talebi silebilir
    return (
      profile.role === 'site_manager' &&
      req.requested_by === profile.userId &&
      req.status === 'pending'
    )
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <Loading />
      </div>
    )
  }

  return (
    <div className="space-y-7 pb-10">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="inline-block border-b-2 border-[#00E676] pb-2.5 text-3xl sm:text-4xl font-semibold text-neutral-950 tracking-tight">
            İhale Talepleri
          </h1>
          <p className="mt-3 text-sm sm:text-base text-neutral-500 max-w-2xl">
            Özel ürünlerinizi teknik şartnameleri ve fotoğraflarıyla tanımlayarak ihale sürecini başlatın.
          </p>
        </div>

        {canCreate && (
          <Button
            onClick={() => setCreateModalOpen(true)}
            className="h-11 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-2 shadow-sm self-start sm:self-auto"
          >
            <Plus className="h-4 w-4 text-[#00E676]" />
            Yeni İhale Talebi
          </Button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-neutral-200/80 bg-white p-4 shadow-2xs">
          <span className="text-xs font-medium text-neutral-500">Toplam Talep</span>
          <p className="mt-1.5 text-2xl font-semibold text-neutral-950 tracking-tight">
            {stats.total}
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-500">Bekleyen / İncelemede</span>
            <span className="h-2 w-2 rounded-full bg-amber-500" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold text-neutral-950 tracking-tight">
            {stats.active}
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-500">Aktif İhalede</span>
            <span className="h-2 w-2 rounded-full bg-violet-500" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold text-neutral-950 tracking-tight">
            {stats.inTender}
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-500">Tamamlanan</span>
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold text-neutral-950 tracking-tight">
            {stats.completed}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-neutral-200/80 bg-white p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="İhale no, başlık, ürün adı veya proje ara..."
              className="pl-10 h-10 rounded-xl border-neutral-200 bg-neutral-50/60 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Site Filter */}
            <Select value={siteFilter} onValueChange={setSiteFilter}>
              <SelectTrigger className="h-10 w-48 rounded-xl border-neutral-200 bg-neutral-50/60 text-xs font-medium">
                <SelectValue placeholder="Tüm Projeler" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Tüm Projeler / Şantiyeler
                </SelectItem>
                {sites.map((site) => (
                  <SelectItem key={site.id} value={site.id} className="text-xs">
                    {site.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* View Mode Toggle */}
            <div className="inline-flex items-center rounded-xl border border-neutral-200 bg-neutral-50 p-1">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={cn(
                  'h-8 w-8 rounded-lg flex items-center justify-center transition-colors',
                  viewMode === 'grid'
                    ? 'bg-white text-neutral-950 shadow-2xs'
                    : 'text-neutral-400 hover:text-neutral-700'
                )}
                title="Kart Görünümü"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={cn(
                  'h-8 w-8 rounded-lg flex items-center justify-center transition-colors',
                  viewMode === 'list'
                    ? 'bg-white text-neutral-950 shadow-2xs'
                    : 'text-neutral-400 hover:text-neutral-700'
                )}
                title="Liste Görünümü"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Status Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value
            const count =
              tab.value === 'all'
                ? allRequests.length
                : allRequests.filter((r) => r.status === tab.value).length
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 shrink-0',
                  active
                    ? 'bg-neutral-950 text-white shadow-2xs'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950'
                )}
              >
                {tab.label}
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded-md text-[10px]',
                    active ? 'bg-white/15 text-white' : 'bg-neutral-100 text-neutral-500'
                  )}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-700">
          İhale talepleri yüklenirken bir sorun oluştu: {error.message}
        </div>
      )}

      {/* Content */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-neutral-300 bg-white py-16 px-6 flex flex-col items-center justify-center text-center">
          <div className="h-14 w-14 rounded-2xl bg-neutral-950 text-white flex items-center justify-center shadow-sm">
            <Gavel className="h-6 w-6 text-[#00E676]" />
          </div>
          <h3 className="mt-4 text-lg font-semibold text-neutral-950">
            {allRequests.length === 0
              ? 'Henüz ihale talebi oluşturulmadı'
              : 'Filtrelere uygun ihale talebi bulunamadı'}
          </h3>
          <p className="mt-1.5 text-sm text-neutral-500 max-w-md">
            {allRequests.length === 0
              ? 'İlk ihale talebinizi oluşturun; özel ürünlerinizi teknik şartname dosyaları ve fotoğraflarıyla kolayca ekleyin.'
              : 'Arama kriterlerinizi veya durum filtresini değiştirerek tekrar deneyin.'}
          </p>
          {allRequests.length === 0 && canCreate && (
            <Button
              onClick={() => setCreateModalOpen(true)}
              className="mt-6 h-10 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-2"
            >
              <Plus className="h-4 w-4 text-[#00E676]" />
              İlk İhale Talebini Oluştur
            </Button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((req, idx) => {
            const statusMeta = TENDER_STATUS_META[req.status]
            const priorityMeta = TENDER_PRIORITY_META[req.priority]
            const allPhotos = req.items.flatMap((i) => i.photos || [])
            const totalSpecs = req.items.reduce(
              (acc, i) => acc + (i.spec_files?.length || 0),
              0
            )

            return (
              <motion.div
                key={req.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.2) }}
                onClick={() => handleOpenRequest(req.id)}
                className="group cursor-pointer rounded-2xl border border-neutral-200/90 bg-white hover:border-neutral-950/30 hover:shadow-md transition-all p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3.5">
                  {/* Top Badges */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-neutral-100 text-neutral-900">
                      {req.tender_number}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {req.priority !== 'normal' && (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border',
                            priorityMeta.badgeClass
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', priorityMeta.dotClass)} />
                          {priorityMeta.label}
                        </span>
                      )}
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border',
                          statusMeta.badgeClass
                        )}
                      >
                        <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dotClass)} />
                        {statusMeta.label}
                      </span>
                    </div>
                  </div>

                  {/* Title & Site */}
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-neutral-950 group-hover:text-black line-clamp-2 leading-snug">
                        {req.title}
                      </h3>
                      <ArrowUpRight className="h-4 w-4 text-neutral-300 group-hover:text-neutral-950 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0 mt-0.5" />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                      {req.site_name && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 text-neutral-400" />
                          {req.site_name}
                        </span>
                      )}
                      {req.target_delivery_date && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-neutral-400" />
                          {new Date(req.target_delivery_date).toLocaleDateString('tr-TR')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Product Pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {req.items.slice(0, 3).map((item) => (
                      <span
                        key={item.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-50 border border-neutral-200/80 text-xs text-neutral-700 max-w-full"
                      >
                        <span className="truncate max-w-[160px] font-medium">
                          {item.product_name}
                        </span>
                        <span className="text-neutral-400 shrink-0">
                          · {item.quantity} {item.unit}
                        </span>
                      </span>
                    ))}
                    {req.items.length > 3 && (
                      <span className="inline-flex items-center px-2 py-1 rounded-lg bg-neutral-100 text-[11px] font-semibold text-neutral-600">
                        +{req.items.length - 3} ürün
                      </span>
                    )}
                  </div>

                  {/* Photo Preview Strip */}
                  {allPhotos.length > 0 && (
                    <div className="flex items-center gap-2 pt-0.5">
                      {allPhotos.slice(0, 4).map((photo, pIdx) => (
                        <div
                          key={pIdx}
                          className="h-12 w-12 rounded-xl overflow-hidden border border-neutral-200/80 bg-neutral-100 shrink-0"
                        >
                          <img
                            src={photo.url}
                            alt={photo.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ))}
                      {allPhotos.length > 4 && (
                        <div className="h-12 w-12 rounded-xl bg-neutral-100 border border-neutral-200/80 flex items-center justify-center text-xs font-semibold text-neutral-600 shrink-0">
                          +{allPhotos.length - 4}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Footer */}
                <div className="pt-3.5 border-t border-neutral-100 flex items-center justify-between gap-2 text-xs text-neutral-500">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 font-medium text-neutral-700">
                      <Package className="h-3.5 w-3.5 text-neutral-400" />
                      {req.items.length}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 font-medium',
                        totalSpecs > 0 ? 'text-emerald-700' : 'text-neutral-400'
                      )}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {totalSpecs}
                    </span>
                    <span className="inline-flex items-center gap-1 text-neutral-500">
                      <Camera className="h-3.5 w-3.5 text-neutral-400" />
                      {allPhotos.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    {req.estimated_budget != null ? (
                      <span className="font-semibold text-neutral-900">
                        {formatTenderCurrency(req.estimated_budget, req.currency)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="h-3 w-3 text-neutral-400 shrink-0" />
                        <span className="truncate max-w-[110px]">
                          {req.requester_name || 'Kullanıcı'}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </motion.div>
            )
          })}
        </div>
      ) : (
        /* Compact List View */
        <div className="rounded-2xl border border-neutral-200/90 bg-white overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/70 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="py-3 px-4">İhale No</th>
                  <th className="py-3 px-4">Başlık & Proje</th>
                  <th className="py-3 px-4">Ürün / Ekler</th>
                  <th className="py-3 px-4">Tahmini Bütçe</th>
                  <th className="py-3 px-4">Durum</th>
                  <th className="py-3 px-4 text-right">Tarih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-sm">
                {filtered.map((req) => {
                  const statusMeta = TENDER_STATUS_META[req.status]
                  const totalSpecs = req.items.reduce(
                    (acc, i) => acc + (i.spec_files?.length || 0),
                    0
                  )
                  const totalPhotos = req.items.reduce(
                    (acc, i) => acc + (i.photos?.length || 0),
                    0
                  )
                  return (
                    <tr
                      key={req.id}
                      onClick={() => handleOpenRequest(req.id)}
                      className="cursor-pointer hover:bg-neutral-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-neutral-900 whitespace-nowrap">
                        {req.tender_number}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-neutral-950 line-clamp-1">
                          {req.title}
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {req.site_name || 'Genel'} · {req.requester_name || 'Kullanıcı'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3 text-xs text-neutral-600">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Package className="h-3.5 w-3.5 text-neutral-400" />
                            {req.items.length} ürün
                          </span>
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <FileText className="h-3.5 w-3.5" />
                            {totalSpecs}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Camera className="h-3.5 w-3.5 text-neutral-400" />
                            {totalPhotos}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-neutral-900 whitespace-nowrap">
                        {formatTenderCurrency(req.estimated_budget, req.currency)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border',
                            statusMeta.badgeClass
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dotClass)} />
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs text-neutral-500 whitespace-nowrap">
                        {new Date(req.created_at).toLocaleDateString('tr-TR')}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Tender Modal (Sadece site_manager & admin) */}
      {canCreate && (
        <CreateTenderRequestModal
          open={createModalOpen}
          onOpenChange={setCreateModalOpen}
          sites={sites}
          onCreated={() => {
            void mutate()
          }}
          showToast={showToast}
        />
      )}

      {/* Detail Modal (Şantiye Yöneticisi için salt okunur özet) */}
      <TenderDetailModal
        request={selectedRequest}
        open={Boolean(selectedRequest)}
        onOpenChange={(open) => {
          if (!open) setSelectedRequestId(null)
        }}
        canDelete={canDeleteRequest(selectedRequest)}
        onUpdated={() => {
          void mutate()
        }}
        showToast={showToast}
      />
    </div>
  )
}
