'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import useSWR, { mutate } from 'swr'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Loading } from '@/components/ui/loading'
import { 
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { createClient } from '@/lib/supabase/client'
import { invalidatePurchaseRequestsCache } from '@/lib/cache'
import {
  canSoftDeletePurchaseRequest,
  softDeletePurchaseRequest,
} from '@/lib/softDeletePurchaseRequest'
import {
  isProfileDepartmentIt,
  fetchPurchaseRequestIdsVisibleToItWarehouseManager
} from '@/lib/warehouse-it-material-filter'
import {
  canSeeItWorkflowTab,
  departmentsMatch,
  isItPurchasingSenderEmail,
  isItWorkflowElevatedRole,
  isPazarlamaDepartment,
  IT_STATUS_ONAYLANDI
} from '@/lib/it-workflow'
import { purchaseRequestHasItMaterialClass, routeItClassAwayFromPurchasing } from '@/lib/it-class-routing'
import { isSentToPurchasingStatus } from '@/lib/request-process'
import {
  excludeRequestedByUsers,
  fetchSantiyeDepoSiparisUserIds,
  shouldApplyProfileDepartmentFilter,
  siteManagerRequestOrFilter,
} from '@/lib/request-list-scope'
import { deliveryCountdown, fetchLateDeliveryRequestIds, isHeadOfficeRequest } from '@/lib/order-delivery'
import { SlidingSegmentTabs } from '@/components/SlidingSegmentTabs'
import {
  clearReturningFromRequestCreate,
  isReturningFromRequestCreate,
  readRequestsNavigationState,
  resetRequestsNavigationState,
  writeRequestsNavigationState,
} from '@/lib/request-list-navigation-state'

import { 
  Search, 
  FileText, 
  Building2, 
  Calendar,
  AlertTriangle,
  Clock,
  Target,
  Package,
  TrendingUp,
  User,
  ArrowUpDown,
  Check,
  Truck,
  Bell,
  RotateCcw,
  MoreVertical,
  Trash2,
  ChevronDown,
  Filter,
  X
} from 'lucide-react'

interface PurchaseRequest {
  id: string
  request_number: string
  title: string
  description?: string
  site_name: string
  site_id: string
  urgency_level: 'low' | 'normal' | 'high' | 'critical'
  status: string // Basitleştirdik - artık database'den ne geliyorsa onu kullanıyoruz
  requested_by: string
  approved_by?: string
  approved_at?: string
  rejection_reason?: string
  delivery_date?: string
  supplier_id?: string
  created_at: string
  updated_at: string
  sent_quantity?: number
  notifications?: string[] // Bildirimler: ["iade var", "acil"] gibi
  unordered_materials_count?: number // Siparişi verilmemiş malzeme sayısı
  overdue_deliveries_count?: number // Teslim alınmamış sipariş sayısı
  it_workflow_applies?: boolean
  department?: string | null
  material_names?: string[]
  // Relations
  sites?: Array<{
    name: string
  }>
  profiles?: {
    full_name: string
    email: string
  }
}

interface Filters {
  search: string
  status: string
  sortBy: string
  sortOrder: 'asc' | 'desc'
}

function isGenericMultiMaterialTitle(title?: string | null) {
  return /^çoklu malzeme talebi/i.test((title || '').trim())
}

function displayMaterialNames(request: PurchaseRequest): string[] {
  if (request.material_names && request.material_names.length > 0) {
    return request.material_names
  }
  const title = request.title?.trim()
  if (!title || isGenericMultiMaterialTitle(title)) return []
  return [title]
}

/** Tabloda görünen kısa talep no: sondan bir önceki parçanın son 2 karakteri + son parça. Örn. REQ-20260916-CUB2QW-3955 → QW-3955 */
function formatVisibleRequestNumber(requestNumber?: string | null, fallbackId?: string): string {
  if (!requestNumber) {
    return fallbackId ? `REQ-${fallbackId.slice(-6)}` : ''
  }
  const parts = requestNumber.split('-')
  if (parts.length >= 2) {
    const lastPart = parts[parts.length - 1]
    const secondLastPart = parts[parts.length - 2]
    return `${secondLastPart.slice(-2)}-${lastPart}`
  }
  return requestNumber
}

function sanitizeRequestSearch(value: string) {
  return value.replace(/[%_,()"]/g, ' ').replace(/\s+/g, ' ').trim()
}

async function searchPurchaseRequestIds(
  supabase: ReturnType<typeof createClient>,
  searchTerm: string
): Promise<string[]> {
  const raw = sanitizeRequestSearch(searchTerm)
  if (!raw) return []

  const pattern = `%${raw}%`
  const compact = raw.replace(/[\s-]/g, '')
  const ids = new Set<string>()

  const requestOr = [
    `request_number.ilike."${pattern}"`,
    `title.ilike."${pattern}"`,
    `description.ilike."${pattern}"`,
    `site_name.ilike."${pattern}"`,
  ]
  if (compact.length >= 3 && compact !== raw) {
    requestOr.push(`request_number.ilike."%${compact}%"`)
  }

  const [{ data: requests, error: requestError }, { data: items, error: itemError }, { data: people, error: peopleError }] =
    await Promise.all([
      supabase
        .from('purchase_requests')
        .select('id')
        .is('deleted_at', null)
        .or(requestOr.join(','))
        .limit(400),
      supabase
        .from('purchase_request_items')
        .select('purchase_request_id')
        .ilike('item_name', pattern)
        .limit(400),
      supabase
        .from('profiles')
        .select('id')
        .or(`full_name.ilike."${pattern}",email.ilike."${pattern}"`)
        .limit(40),
    ])

  if (requestError) throw new Error(requestError.message)
  if (itemError) throw new Error(itemError.message)
  if (peopleError) console.warn('Talep araması (kişi):', peopleError)

  for (const row of requests || []) ids.add(row.id)
  for (const row of items || []) {
    if (row.purchase_request_id) ids.add(row.purchase_request_id)
  }

  if (people?.length) {
    const { data: byUser, error: byUserError } = await supabase
      .from('purchase_requests')
      .select('id')
      .is('deleted_at', null)
      .in('requested_by', people.map((person) => person.id))
      .limit(400)
    if (byUserError) console.warn('Talep araması (talep eden):', byUserError)
    for (const row of byUser || []) ids.add(row.id)
  }

  return [...ids]
}

function RequestMaterialsCell({
  names,
  expanded,
  onToggle,
}: {
  names: string[]
  expanded: boolean
  onToggle: (event: React.MouseEvent) => void
}) {
  const preview = names.slice(0, 2)
  const overflowCount = Math.max(names.length - 2, 0)

  if (preview.length === 0) {
    return <span className="text-sm text-gray-400">—</span>
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <div className="min-w-0 flex-1">
        {preview.map((name, index) => (
          <div
            key={`${name}-${index}`}
            className="truncate text-sm leading-5 text-gray-800"
            title={name}
          >
            {name}
          </div>
        ))}
      </div>
      {overflowCount > 0 && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={expanded ? 'Diğer malzemeleri gizle' : `${overflowCount} malzeme daha`}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 py-1 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-200 ${expanded ? 'rotate-0' : '-rotate-90'}`}
          />
          <span className="text-xs font-medium tabular-nums text-gray-600">+{overflowCount}</span>
        </button>
      )}
    </div>
  )
}

async function withMaterialNames(supabase: ReturnType<typeof createClient>, requests: PurchaseRequest[]) {
  if (requests.length === 0) return requests

  const { data, error } = await supabase
    .from('purchase_request_items')
    .select('purchase_request_id, item_name, created_at')
    .in('purchase_request_id', requests.map((request) => request.id))
    .order('created_at', { ascending: true })

  if (error) {
    console.warn('Talep malzemeleri yüklenemedi:', error.message)
    return requests.map((request) => ({ ...request, material_names: request.material_names || [] }))
  }

  const namesByRequest = new Map<string, string[]>()
  for (const item of data || []) {
    const name = String(item.item_name || '').trim()
    if (!name || !item.purchase_request_id) continue
    const list = namesByRequest.get(item.purchase_request_id) || []
    list.push(name)
    namesByRequest.set(item.purchase_request_id, list)
  }

  return requests.map((request) => ({
    ...request,
    material_names: namesByRequest.get(request.id) || [],
  }))
}

// SWR fetcher fonksiyonu - Optimize edildi, sadece user bilgisi çekiliyor
const fetcherWithAuth = async (url: string) => {
  const supabase = createClient()
  
  // Çerezdeki oturum. getUser() her seferinde auth sunucusuna gider ve
  // listeyi ilk satırdan önce bekletir.
  const { data: { session } } = await supabase.auth.getSession()
  const user = session?.user
  if (!user) {
    throw new Error('Kullanıcı oturumu bulunamadı')
  }

  // Profile bilgisini çek (site_id ve department için gerekli)
  const { data: profile } = await supabase
    .from('profiles')
    .select('site_id, department, role')
    .eq('id', user.id)
    .single()

  return { user, profile, supabase }
}

// Siparişi verilmemiş malzeme sayısını hesapla
const fetchUnorderedMaterialsCount = async (requestIds: string[], supabase: any) => {
  if (requestIds.length === 0) return {}
  
  try {
    // Her request_id için siparişi olmayan purchase_request_items sayısını hesapla
    const { data, error } = await supabase.rpc('get_unordered_materials_count', {
      request_ids: requestIds
    })
    
    if (error) {
      console.error('Unordered materials count fetch error:', error)
      // RPC yoksa fallback olarak manuel hesaplama yap
      return await fetchUnorderedMaterialsCountManual(requestIds, supabase)
    }
    
    // { request_id: count } formatına çevir
    const countMap: { [key: string]: number } = {}
    data?.forEach((row: any) => {
      countMap[row.request_id] = row.unordered_count || 0
    })
    
    return countMap
  } catch (err) {
    console.error('Unordered materials count error:', err)
    return await fetchUnorderedMaterialsCountManual(requestIds, supabase)
  }
}

// Manuel hesaplama (fallback)
const fetchUnorderedMaterialsCountManual = async (requestIds: string[], supabase: any) => {
  try {
    // Tüm purchase_request_items'ları çek
    const { data: items, error: itemsError } = await supabase
      .from('purchase_request_items')
      .select('id, purchase_request_id')
      .in('purchase_request_id', requestIds)
    
    if (itemsError) throw itemsError
    
    // Tüm orders'ları çek
    const { data: orders, error: ordersError } = await supabase
      .from('orders')
      .select('material_item_id')
      .in('purchase_request_id', requestIds)
      .not('material_item_id', 'is', null)
    
    if (ordersError) throw ordersError
    
    // Order'ı olan material_item_id'leri set'e koy
    const orderedMaterialIds = new Set(orders?.map((o: any) => o.material_item_id) || [])
    
    // Her request için siparişi olmayan malzeme sayısını hesapla
    const countMap: { [key: string]: number } = {}
    items?.forEach((item: any) => {
      if (!countMap[item.purchase_request_id]) {
        countMap[item.purchase_request_id] = 0
      }
      if (!orderedMaterialIds.has(item.id)) {
        countMap[item.purchase_request_id]++
      }
    })
    
    return countMap
  } catch (err) {
    console.error('Manual unordered materials count error:', err)
    return {}
  }
}

// Purchase requests fetcher - gelişmiş arama ve filtreleme ile
const fetchPurchaseRequests = async (
  key: string, 
  userRole?: string, 
  searchTerm?: string, 
  statusFilter?: string, 
  locationFilter?: string,
  unorderedOnly?: boolean,
  overdueOnly?: boolean,
  overdueRequestIds?: string[],
  lateDeliveryOnly?: boolean,
  onlyMine?: boolean
) => {
  const segments = key.split('/')
  const page = parseInt(segments[1] || '1', 10)
  const size = parseInt(segments[2] || '20', 10)
  const listView: 'main' | 'it' = segments[3] === 'it' ? 'it' : 'main'
  
  const { user, profile, supabase } = await fetcherWithAuth('auth')
  const effectiveRole = profile?.role || userRole || 'user'

  if (listView === 'it') {
    if (!canSeeItWorkflowTab({ role: effectiveRole, department: profile?.department })) {
      return { requests: [], totalCount: 0 }
    }
  }

  const isItWarehouseManager =
    effectiveRole === 'warehouse_manager' && isProfileDepartmentIt(profile?.department)

  const excludedPurchasingRequesterIds =
    effectiveRole === 'purchasing_officer'
      ? await fetchSantiyeDepoSiparisUserIds(supabase)
      : []
  
  // Özel site ID'si için ek statuslar
  const SPECIAL_SITE_ID = '18e8e316-1291-429d-a591-5cec97d235b7'
  
  let matchingRequestIds: string[] | null = null
  if (searchTerm && searchTerm.trim().length > 0) {
    matchingRequestIds = await searchPurchaseRequestIds(supabase, searchTerm)
  }
  
  // Departman filtresi: department_head / purchasing_officer / site_manager kendi
  // site kapsamlarında uygulanır. Profildeki "ozan" gibi kişisel değer şantiye
  // taleplerini (Genel) gizlemesin.
  const userDepartment: string | null =
    profile?.department &&
    shouldApplyProfileDepartmentFilter(effectiveRole, {
      isItWarehouseManager,
      isElevated: isItWorkflowElevatedRole(effectiveRole),
    })
      ? profile.department
      : null

  // Siparişi olmayan talepler filtresi - önce bunları bulalım
  let unorderedRequestIds: string[] | null = null
  if (unorderedOnly && effectiveRole === 'purchasing_officer') {
    try {
      // İlk önce kullanıcının görebileceği tüm talepleri al
      let tempQuery = supabase
        .from('purchase_requests')
        .select('id')
        .is('deleted_at', null)
      
      const baseStatuses = ['satın almaya gönderildi', 'sipariş verildi', 'eksik malzemeler talep edildi', 'kısmen teslim alındı', 'teslim alındı', 'iade var', 'iade nedeniyle sipariş', 'ordered']
      
      const userSiteIds = Array.isArray(profile.site_id) ? profile.site_id : (profile.site_id ? [profile.site_id] : [])
      
      if (userSiteIds.length > 0) {
        // Kendi sitelerine ait belirli statuslardaki talepler VEYA kendi oluşturduğu talepler
        tempQuery = tempQuery.or(
          `and(site_id.in.(${userSiteIds.join(',')}),status.in.(${baseStatuses.join(',')})),` +
          `and(site_id.eq.${SPECIAL_SITE_ID},status.in.(kısmen gönderildi,depoda mevcut değil)),` +
          `requested_by.eq.${user.id}`
        )
      } else {
        // Site ID'si yoksa sadece kendi oluşturduğu talepleri göster
        tempQuery = tempQuery.eq('requested_by', user.id)
      }
      tempQuery = excludeRequestedByUsers(tempQuery, excludedPurchasingRequesterIds)

      // Departman filtresi
      if (userDepartment) {
        tempQuery = tempQuery.eq('department', userDepartment)
      }
      
      const { data: allRequests } = await tempQuery
      
      if (allRequests && allRequests.length > 0) {
        const allRequestIds = allRequests.map(r => r.id)
        
        // RPC ile siparişi olmayan talepleri bul
        const { data: unorderedData } = await supabase.rpc('get_unordered_materials_count', {
          request_ids: allRequestIds
        })
        
        // 0'dan büyük olanları filtrele
        unorderedRequestIds = unorderedData
          ?.filter((item: any) => item.unordered_count > 0)
          .map((item: any) => item.request_id) || []
        
        if (unorderedRequestIds.length === 0) {
          // Hiç siparişi olmayan talep yok
          return { requests: [], totalCount: 0 }
        }
      } else {
        return { requests: [], totalCount: 0 }
      }
    } catch (err) {
      console.error('Unordered requests filter error:', err)
      unorderedRequestIds = []
    }
  }
  
  let lateDeliveryFilterIds: string[] | null = null
  if (lateDeliveryOnly && effectiveRole === 'purchasing_officer') {
    try {
      const userSiteIds = Array.isArray(profile?.site_id) ? profile.site_id : (profile?.site_id ? [profile.site_id] : [])
      lateDeliveryFilterIds = await fetchLateDeliveryRequestIds(supabase, user.id, userSiteIds)
      if (lateDeliveryFilterIds.length === 0) {
        return { requests: [], totalCount: 0 }
      }
    } catch (err) {
      console.error('Late delivery filter error:', err)
      return { requests: [], totalCount: 0 }
    }
  }

  // Teslim alınmamış siparişler filtresi
  let overdueFilterIds: string[] | null = null
  if (overdueOnly && overdueRequestIds && overdueRequestIds.length > 0) {
    overdueFilterIds = overdueRequestIds
    if (overdueFilterIds.length === 0) {
      // Hiç gecikmiş sipariş yok
      return { requests: [], totalCount: 0 }
    }
  }

  /** IT WM: izin verilen malzeme gruplarındaki kalemleri olan talepler */
  let itWarehouseScopedIds: string[] | null = null
  if (isItWarehouseManager && !onlyMine) {
    itWarehouseScopedIds = await fetchPurchaseRequestIdsVisibleToItWarehouseManager(supabase)
    if (!itWarehouseScopedIds.length) {
      return { requests: [], totalCount: 0 }
    }
  }

  /** Arama / IT WM / sıra dışı / gecikme filtreleri tek id kümesinde birleştirilir */
  let mergedRequestIdFilter: string[] | null = itWarehouseScopedIds

  if (matchingRequestIds !== null) {
    if (!matchingRequestIds.length) return { requests: [], totalCount: 0 }
    if (!mergedRequestIdFilter) mergedRequestIdFilter = [...matchingRequestIds]
    else {
      const m = new Set(matchingRequestIds)
      mergedRequestIdFilter = mergedRequestIdFilter.filter((id) => m.has(id))
    }
    if (!mergedRequestIdFilter.length) return { requests: [], totalCount: 0 }
  }

  if (unorderedRequestIds !== null) {
    if (!mergedRequestIdFilter) mergedRequestIdFilter = [...unorderedRequestIds]
    else {
      const u = new Set(unorderedRequestIds)
      mergedRequestIdFilter = mergedRequestIdFilter.filter((id) => u.has(id))
    }
    if (!mergedRequestIdFilter.length) return { requests: [], totalCount: 0 }
  }

  if (overdueFilterIds !== null) {
    if (!mergedRequestIdFilter) mergedRequestIdFilter = [...overdueFilterIds]
    else {
      const o = new Set(overdueFilterIds)
      mergedRequestIdFilter = mergedRequestIdFilter.filter((id) => o.has(id))
    }
    if (!mergedRequestIdFilter.length) return { requests: [], totalCount: 0 }
  }

  if (lateDeliveryFilterIds !== null) {
    if (!mergedRequestIdFilter) mergedRequestIdFilter = [...lateDeliveryFilterIds]
    else {
      const late = new Set(lateDeliveryFilterIds)
      mergedRequestIdFilter = mergedRequestIdFilter.filter((id) => late.has(id))
    }
    if (!mergedRequestIdFilter.length) return { requests: [], totalCount: 0 }
  }
  
  if (listView === 'it') {
    let itCountQuery = supabase
      .from('purchase_requests')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('it_workflow_applies', true)

    if (effectiveRole === 'site_manager' && isPazarlamaDepartment(profile?.department)) {
      itCountQuery = itCountQuery.eq('status', IT_STATUS_ONAYLANDI)
    }

    if (onlyMine) {
      itCountQuery = itCountQuery.eq('requested_by', user.id)
    }

    if (mergedRequestIdFilter !== null) {
      itCountQuery = itCountQuery.in('id', mergedRequestIdFilter)
    }
    if (statusFilter && statusFilter !== 'all') {
      itCountQuery = itCountQuery.eq('status', statusFilter)
    }
    if (locationFilter && locationFilter !== 'all') {
      itCountQuery = itCountQuery.eq('site_id', locationFilter)
    }

    const { count: itCount, error: itCountError } = await itCountQuery
    if (itCountError) {
      throw new Error(itCountError.message)
    }

    const fromIt = (page - 1) * size
    const toIt = fromIt + size - 1

    let itRequestsQuery = supabase
      .from('purchase_requests')
      .select(`
      id,
      request_number,
      title,
      status,
      urgency_level,
      created_at,
      delivery_date,
      requested_by,
      site_name,
      site_id,
      sent_quantity,
      notifications,
      department,
      it_workflow_applies,
      sites:site_id (
        name
      ),
      profiles:requested_by (
        full_name,
        email
      )
    `)
      .eq('it_workflow_applies', true)
      .is('deleted_at', null)
      .range(fromIt, toIt)
      .order('created_at', { ascending: false })

    if (effectiveRole === 'site_manager' && isPazarlamaDepartment(profile?.department)) {
      itRequestsQuery = itRequestsQuery.eq('status', IT_STATUS_ONAYLANDI)
    }

    if (onlyMine) {
      itRequestsQuery = itRequestsQuery.eq('requested_by', user.id)
    }

    if (mergedRequestIdFilter !== null) {
      itRequestsQuery = itRequestsQuery.in('id', mergedRequestIdFilter)
    }
    if (statusFilter && statusFilter !== 'all') {
      itRequestsQuery = itRequestsQuery.eq('status', statusFilter)
    }
    if (locationFilter && locationFilter !== 'all') {
      itRequestsQuery = itRequestsQuery.eq('site_id', locationFilter)
    }

    const { data: itRequests, error: itReqError } = await itRequestsQuery
    if (itReqError) {
      console.error('IT workflow requests fetch error:', itReqError)
      throw new Error(
        `IT talepleri yüklenirken hata oluştu: ${itReqError?.message || 'Bilinmeyen hata'}`
      )
    }

    const formattedIt = (itRequests || []).map((request: Record<string, unknown>) => {
      let processedProfiles = request.profiles as unknown
      if (Array.isArray(processedProfiles) && processedProfiles.length > 0) {
        processedProfiles = processedProfiles[0]
      }
      return {
        ...request,
        sites: request.sites as unknown,
        profiles: processedProfiles
      }
    })

    return {
      requests: await withMaterialNames(supabase, formattedIt as unknown as PurchaseRequest[]),
      totalCount: itCount || 0,
    }
  }

  let countQuery = supabase
    .from('purchase_requests')
    .select('id', { count: 'exact', head: true })
    .is('deleted_at', null)
  
  if (onlyMine) {
    countQuery = countQuery.eq('requested_by', user.id)
  } else {
  // Rol bazlı filtreleme (admin/manager/super_admin: site/departmana göre daraltma yok)
  if (!isItWorkflowElevatedRole(effectiveRole)) {
  if (effectiveRole === 'purchasing_officer') {
    // Purchasing officer:
    // 1. Kendi sitelerine ait VE belirli statuslardaki talepler
    // 2. VEYA kendi oluşturduğu tüm talepler
    const baseStatuses = ['satın almaya gönderildi', 'sipariş verildi', 'eksik malzemeler talep edildi', 'kısmen teslim alındı', 'teslim alındı', 'iade var', 'iade nedeniyle sipariş', 'ordered']
    
    const userSiteIds = Array.isArray(profile.site_id) ? profile.site_id : (profile.site_id ? [profile.site_id] : [])
    
    if (userSiteIds.length > 0) {
      // Kendi sitelerine ait belirli statuslardaki talepler VEYA kendi oluşturduğu talepler
      countQuery = countQuery.or(
        `and(site_id.in.(${userSiteIds.join(',')}),status.in.(${baseStatuses.join(',')})),` +
        `and(site_id.eq.${SPECIAL_SITE_ID},status.in.(kısmen gönderildi,depoda mevcut değil)),` +
        `requested_by.eq.${user.id}`
      )
    } else {
      // Site ID'si yoksa sadece kendi oluşturduğu talepleri göster
      countQuery = countQuery.eq('requested_by', user.id)
    }
    countQuery = excludeRequestedByUsers(countQuery, excludedPurchasingRequesterIds)
  } else if (effectiveRole === 'site_personnel' || effectiveRole === 'santiye_depo_siparis') {
    // Site personnel ve şantiye depo (sipariş) sadece kendi oluşturduğu talepleri görebilir
    countQuery = countQuery.eq('requested_by', user.id)
  } else if (effectiveRole === 'department_head') {
    // Department head: Kendi oluşturduğu tüm talepler + GMO departman talepleri
    const GMO_SITE_ID = '18e8e316-1291-429d-a591-5cec97d235b7'
    const headDepartment = profile?.department || 'Genel'
    countQuery = countQuery.or(
      `requested_by.eq.${user.id},` +
      `and(site_id.eq.${GMO_SITE_ID},department.eq.${headDepartment})`
    )
  } else if (effectiveRole === 'warehouse_manager') {
    // Warehouse Manager: departman_onayı_bekliyor statusunu görmesin
    countQuery = countQuery.neq('status', 'departman_onayı_bekliyor')
  } else if (effectiveRole === 'santiye_depo') {
    // Santiye depo kullanıcıları kendi sitelerinin taleplerini görebilir ama 'onay_bekliyor' statusundakileri görmez
    if (profile?.site_id) {
      countQuery = countQuery
        .in('site_id', Array.isArray(profile.site_id) ? profile.site_id : [profile.site_id])
        .neq('status', 'onay_bekliyor')
    }
  } else if (effectiveRole === 'site_manager') {
    const userSiteIds = Array.isArray(profile?.site_id) ? profile.site_id : (profile?.site_id ? [profile.site_id] : [])
    if (userSiteIds.length > 0) {
      countQuery = countQuery
        .or(siteManagerRequestOrFilter(user.id, userSiteIds, profile?.department))
        .neq('status', 'beklemede')
    } else {
      countQuery = countQuery.eq('requested_by', user.id)
    }
  } else {
    // Diğer roller (santiye_depo_yonetici) sadece kendi sitelerinin taleplerini görebilir
    if (profile?.site_id) {
      // site_id artık array olduğu için, kullanıcının sitelerinden herhangi biriyle eşleşenleri getir
      countQuery = countQuery.in('site_id', Array.isArray(profile.site_id) ? profile.site_id : [profile.site_id])
    }
    if (effectiveRole === 'santiye_depo_yonetici') {
      countQuery = countQuery.or(`status.neq.beklemede,requested_by.eq.${user.id}`)
    }
  }
  }

  // Departman filtresi: profilde department doluysa, sadece o departmana ait talepler.
  // department_head rolü kendi mantığında zaten uyguluyor, dışarıda bırakılır.
  if (userDepartment) {
    countQuery = countQuery.eq('department', userDepartment)
  }

  if (listView === 'main' && !isItWorkflowElevatedRole(effectiveRole)) {
    const itOr = `requested_by.eq.${user.id},it_workflow_applies.eq.false,and(it_workflow_applies.eq.true,status.not.in.(it_incelemesinde,it_onaylandi))`
    countQuery = countQuery.or(itOr)
  }
  }
  
  if (mergedRequestIdFilter !== null) {
    countQuery = countQuery.in('id', mergedRequestIdFilter)
  }
  
  // Status filtresi
  if (statusFilter && statusFilter !== 'all') {
    countQuery = countQuery.eq('status', statusFilter)
  }
  
  // Lokasyon filtresi
  if (locationFilter && locationFilter !== 'all') {
    countQuery = countQuery.eq('site_id', locationFilter)
  }
  
  // Sayfa sorgusu sayımla aynı filtreleri kullanır; ikisi birlikte gider.
  const from = (page - 1) * size
  const to = from + size - 1
  
  let requestsQuery = supabase
    .from('purchase_requests')
    .select(`
      id,
      request_number,
      title,
      status,
      urgency_level,
      created_at,
      delivery_date,
      requested_by,
      site_name,
      site_id,
      sent_quantity,
      notifications,
      department,
      it_workflow_applies,
      sites:site_id (
        name
      ),
      profiles:requested_by (
        full_name,
        email
      )
    `)
    .is('deleted_at', null)
    .range(from, to)
    .order('created_at', { ascending: false })
  
  if (onlyMine) {
    requestsQuery = requestsQuery.eq('requested_by', user.id)
  } else {
  // Rol bazlı filtreleme (aynı mantık)
  if (!isItWorkflowElevatedRole(effectiveRole)) {
  if (effectiveRole === 'purchasing_officer') {
    // Purchasing officer:
    // 1. Kendi sitelerine ait VE belirli statuslardaki talepler
    // 2. VEYA kendi oluşturduğu tüm talepler
    const baseStatuses = ['satın almaya gönderildi', 'sipariş verildi', 'eksik malzemeler talep edildi', 'kısmen teslim alındı', 'teslim alındı', 'iade var', 'iade nedeniyle sipariş', 'ordered']
    
    const userSiteIds = Array.isArray(profile.site_id) ? profile.site_id : (profile.site_id ? [profile.site_id] : [])
    
    if (userSiteIds.length > 0) {
      // Kendi sitelerine ait belirli statuslardaki talepler VEYA kendi oluşturduğu talepler
      requestsQuery = requestsQuery.or(
        `and(site_id.in.(${userSiteIds.join(',')}),status.in.(${baseStatuses.join(',')})),` +
        `and(site_id.eq.${SPECIAL_SITE_ID},status.in.(kısmen gönderildi,depoda mevcut değil)),` +
        `requested_by.eq.${user.id}`
      )
    } else {
      // Site ID'si yoksa sadece kendi oluşturduğu talepleri göster
      requestsQuery = requestsQuery.eq('requested_by', user.id)
    }
    requestsQuery = excludeRequestedByUsers(requestsQuery, excludedPurchasingRequesterIds)
  } else if (effectiveRole === 'site_personnel' || effectiveRole === 'santiye_depo_siparis') {
    // Site personnel ve şantiye depo (sipariş) sadece kendi oluşturduğu talepleri görebilir
    requestsQuery = requestsQuery.eq('requested_by', user.id)
  } else if (effectiveRole === 'department_head') {
    // Department head: Kendi oluşturduğu tüm talepler + GMO departman talepleri
    const GMO_SITE_ID = '18e8e316-1291-429d-a591-5cec97d235b7'
    const headDepartment = profile?.department || 'Genel'
    requestsQuery = requestsQuery.or(
      `requested_by.eq.${user.id},` +
      `and(site_id.eq.${GMO_SITE_ID},department.eq.${headDepartment})`
    )
  } else if (effectiveRole === 'warehouse_manager') {
    // Warehouse Manager: departman_onayı_bekliyor statusunu görmesin
    requestsQuery = requestsQuery.neq('status', 'departman_onayı_bekliyor')
  } else if (effectiveRole === 'santiye_depo') {
    // Santiye depo kullanıcıları kendi sitelerinin taleplerini görebilir ama 'onay_bekliyor' statusundakileri görmez
    if (profile?.site_id) {
      requestsQuery = requestsQuery
        .in('site_id', Array.isArray(profile.site_id) ? profile.site_id : [profile.site_id])
        .neq('status', 'onay_bekliyor')
    }
  } else if (effectiveRole === 'site_manager') {
    const userSiteIds = Array.isArray(profile?.site_id) ? profile.site_id : (profile?.site_id ? [profile.site_id] : [])
    if (userSiteIds.length > 0) {
      requestsQuery = requestsQuery
        .or(siteManagerRequestOrFilter(user.id, userSiteIds, profile?.department))
        .neq('status', 'beklemede')
    } else {
      requestsQuery = requestsQuery.eq('requested_by', user.id)
    }
  } else {
    // Diğer roller (santiye_depo_yonetici) sadece kendi sitelerinin taleplerini görebilir
    if (profile?.site_id) {
      // site_id artık array olduğu için, kullanıcının sitelerinden herhangi biriyle eşleşenleri getir
      requestsQuery = requestsQuery.in('site_id', Array.isArray(profile.site_id) ? profile.site_id : [profile.site_id])
    }
    if (effectiveRole === 'santiye_depo_yonetici') {
      requestsQuery = requestsQuery.or(`status.neq.beklemede,requested_by.eq.${user.id}`)
    }
  }
  }

  // Departman filtresi: profilde department doluysa, sadece o departmana ait talepler.
  // department_head rolü kendi mantığında zaten uyguluyor, dışarıda bırakılır.
  if (userDepartment) {
    requestsQuery = requestsQuery.eq('department', userDepartment)
  }

  if (listView === 'main' && !isItWorkflowElevatedRole(effectiveRole)) {
    const itOrR = `requested_by.eq.${user.id},it_workflow_applies.eq.false,and(it_workflow_applies.eq.true,status.not.in.(it_incelemesinde,it_onaylandi))`
    requestsQuery = requestsQuery.or(itOrR)
  }
  }
  
  // Gelişmiş arama filtresi
  if (mergedRequestIdFilter !== null) {
    requestsQuery = requestsQuery.in('id', mergedRequestIdFilter)
  }

  // Status filtresi
  if (statusFilter && statusFilter !== 'all') {
    requestsQuery = requestsQuery.eq('status', statusFilter)
  }
  
  // Lokasyon filtresi
  if (locationFilter && locationFilter !== 'all') {
    requestsQuery = requestsQuery.eq('site_id', locationFilter)
  }
  
  const [countResult, listResult] = await Promise.all([countQuery, requestsQuery])
  const count = countResult.count
  const countError = countResult.error
  const requests = listResult.data
  const error = listResult.error

  if (countError) {
    throw new Error(countError.message)
  }
  
  if (error) {
    console.error('Purchase requests fetch error:', {
      error,
      message: error?.message,
      details: error?.details,
      hint: error?.hint,
      code: error?.code
    })
    throw new Error(`Satın alma talepleri yüklenirken hata oluştu: ${error?.message || 'Bilinmeyen hata'}`)
  }

  // Profile bilgileri artık JOIN ile geliyor, sadece format işlemleri yap
  const formattedRequests = (requests || []).map(request => {
    // Profile bilgisi JOIN'den geldi - Supabase bazen array döndürebilir, kontrol et
    let processedProfiles = request.profiles as any
    
    // Eğer array dönerse ilk elemanı al
    if (Array.isArray(processedProfiles) && processedProfiles.length > 0) {
      processedProfiles = processedProfiles[0]
    }
    
    // Debug log - sadece eksik olanları göster (development modunda ve verbose mode açıksa)
    if ((!processedProfiles || !processedProfiles.full_name) && process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_VERBOSE_LOGS === 'true') {
      console.log('ℹ️ Profile bilgisi eksik (fallback kullanılacak):', {
        requestId: request.id.slice(0, 8),
        requested_by: request.requested_by?.slice(0, 8),
        hasProfile: !!processedProfiles,
        hasFullName: !!processedProfiles?.full_name,
        hasEmail: !!processedProfiles?.email
      })
    }
    
    if (processedProfiles && (processedProfiles.full_name || processedProfiles.email)) {
      // Eğer full_name boş ise email'den isim oluştur
      let displayName = processedProfiles.full_name
      
      if (!displayName || displayName.trim() === '') {
        // Email'den isim oluştur
        if (processedProfiles.email) {
          displayName = processedProfiles.email.split('@')[0]
            .replace(/[._-]/g, ' ')
            .split(' ')
            .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
            .join(' ')
          
          // Veritabanındaki full_name'i de güncelle (arka planda, sessizce)
          if (request.requested_by && process.env.NODE_ENV === 'development') {
            supabase
              .from('profiles')
              .update({ 
                full_name: displayName,
                updated_at: new Date().toISOString()
              })
              .eq('id', request.requested_by)
              .then(({ error }) => {
                if (error && process.env.NEXT_PUBLIC_VERBOSE_LOGS === 'true') {
                  console.error('⚠️ Profile güncelleme hatası:', error)
                }
                // Başarı logu kaldırıldı - gereksiz
              })
          }
        } else {
          displayName = 'İsimsiz Kullanıcı'
        }
      }
      
      processedProfiles = {
        full_name: displayName,
        email: processedProfiles.email
      }
    } else {
      // Profile bilgisi yoksa fallback
      processedProfiles = { 
        full_name: request.requested_by ? 'Kullanıcı bulunamadı' : 'Bilinmiyor', 
        email: '' 
      }
    }
    
    // Sadece database'den gelen status'u kullan - Supabase trigger'ları otomatik güncelliyor
    return {
      ...request,
      profiles: processedProfiles,
      request_number: formatVisibleRequestNumber(request.request_number, request.id),
      updated_at: request.created_at
    }
  }) as PurchaseRequest[]

  // "Sipariş verildi" statusundaki talepler için orders'ı ayrı query ile çek
  const orderedRequestIds = formattedRequests
    .filter(r => r.status === 'sipariş verildi' || r.status === 'ordered')
    .map(r => r.id)
  
  const allRequestIds = formattedRequests.map(r => r.id)
  const [ordersOutcome, unorderedMaterialsCounts] = await Promise.all([
    (async () => {
      if (orderedRequestIds.length === 0) return null
      try {
        const { data: ordersData, error: ordersError } = await supabase
          .from('orders')
          .select('id, purchase_request_id, material_item_id, status, quantity, delivered_quantity, delivery_date')
          .in('purchase_request_id', orderedRequestIds)

        if (ordersError) {
          console.warn('Orders fetch error (non-critical):', ordersError.message)
          return null
        }
        return ordersData
      } catch (err) {
        console.warn('Orders fetch failed (non-critical):', err)
        return null
      }
    })(),
    (async () => {
      if (effectiveRole !== 'purchasing_officer' || allRequestIds.length === 0) return {}
      try {
        return await fetchUnorderedMaterialsCount(allRequestIds, supabase)
      } catch (err) {
        console.warn('Unordered materials count failed (non-critical):', err)
        return {}
      }
    })(),
  ])

  if (ordersOutcome) {
    formattedRequests.forEach((request: any) => {
      if (request.status === 'sipariş verildi' || request.status === 'ordered') {
        request.orders = ordersOutcome.filter(o => o.purchase_request_id === request.id)
      }
    })
  }

  if (effectiveRole === 'purchasing_officer') {
    formattedRequests.forEach((request: any) => {
      request.unordered_materials_count = unorderedMaterialsCounts[request.id] || 0
    })
  }
  
  // Teslim alınmamış sipariş sayılarını hesapla (santiye_depo, santiye_depo_yonetici için)
  let overdueDeliveriesCounts: { [key: string]: number } = {}
  
  if ((effectiveRole === 'santiye_depo' || effectiveRole === 'santiye_depo_siparis' || effectiveRole === 'santiye_depo_yonetici' || effectiveRole === 'site_manager') && allRequestIds.length > 0 && overdueRequestIds && overdueRequestIds.length > 0) {
    try {
      // overdueRequestIds array'inden request_id ve overdue_orders_count'u al
      // overdueRequestIds prop'u zaten count bilgisini içermiyor, sadece ID'leri içeriyor
      // Bu yüzden RPC'yi tekrar çağırmalıyız
      const userSiteIds = Array.isArray(profile?.site_id) ? profile.site_id : (profile?.site_id ? [profile.site_id] : [])
      
      if (userSiteIds.length > 0) {
        const { data: overdueData } = await supabase.rpc('get_overdue_deliveries_count', {
          user_site_ids: userSiteIds
        })
        
        if (overdueData) {
          overdueData.forEach((item: any) => {
            overdueDeliveriesCounts[item.request_id] = item.overdue_orders_count || 0
          })
          
          // Her request'e overdue_deliveries_count ekle
          formattedRequests.forEach((request: any) => {
            request.overdue_deliveries_count = overdueDeliveriesCounts[request.id] || 0
          })
        }
      }
    } catch (err) {
      console.warn('Overdue deliveries count failed (non-critical):', err)
    }
  }

  return {
    requests: await withMaterialNames(supabase, formattedRequests),
    totalCount: count || 0,
  }
}

interface PurchaseRequestsTableProps {
  userRole?: string // Layout'tan gelen role prop'u
  listView?: 'main' | 'it'
  showUnorderedOnly?: boolean // Siparişi verilmemiş talepleri göster
  onUnorderedFilterChange?: (active: boolean) => void // Filtre değişikliğini parent'a bildir
  showOverdueOnly?: boolean // Teslim alınmamış siparişleri göster
  onOverdueFilterChange?: (active: boolean) => void // Filtre değişikliğini parent'a bildir
  overdueRequestIds?: string[] // Teslim alınmamış taleplerin ID'leri
  showLateDeliveryOnly?: boolean
  onLateDeliveryFilterChange?: (active: boolean) => void
}

export default function PurchaseRequestsTable({ 
  userRole: propUserRole, 
  listView: propListView = 'main',
  showUnorderedOnly = false,
  onUnorderedFilterChange,
  showOverdueOnly = false,
  onOverdueFilterChange,
  overdueRequestIds = [],
  showLateDeliveryOnly = false,
  onLateDeliveryFilterChange
}: PurchaseRequestsTableProps = {}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { showToast } = useToast()
  // Talep detayına girip "Geri", "İptal", "Taleplere Dön" veya Sidebar ile dönünce
  // aynı sayfada ve filtrelerde kalınsın diye hem URL (?page=) hem sessionStorage
  // senkron tutulur. Yeni talep oluşturmadan dönüşte 1. sayfadan başlar.
  const [currentPage, setCurrentPage] = useState(() => {
    if (isReturningFromRequestCreate()) return 1
    const fromUrl = parseInt(searchParams.get('page') || '', 10)
    if (Number.isFinite(fromUrl) && fromUrl > 0) return fromUrl
    const saved = readRequestsNavigationState()
    return saved?.page && saved.page > 0 ? saved.page : 1
  })
  const [pageSize] = useState(20)
  const [approving, setApproving] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<string>(() => {
    // localStorage'dan son seçilen filtreyi al, yoksa 'approval_pending' kullan
    if (typeof window !== 'undefined') {
      return localStorage.getItem('purchase_requests_active_tab') || 'approval_pending'
    }
    return 'approval_pending'
  })

  const [filters, setFilters] = useState<Filters>({
    search: '',
    status: 'all',
    sortBy: 'created_at',
    sortOrder: 'desc'
  })
  
  // Yeni filtreleme state'leri
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    if (isReturningFromRequestCreate()) return 'all'
    return readRequestsNavigationState()?.statusFilter ?? 'all'
  })
  const [locationFilter, setLocationFilter] = useState<string>(() => {
    if (isReturningFromRequestCreate()) return 'all'
    return readRequestsNavigationState()?.locationFilter ?? 'all'
  })
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState<string>(() => {
    if (isReturningFromRequestCreate()) return 'all'
    return readRequestsNavigationState()?.deliveryStatusFilter ?? 'all'
  }) // Teslimat durumu filtresi
  const [onlyMineFilter, setOnlyMineFilter] = useState<boolean>(() => {
    if (isReturningFromRequestCreate()) return false
    return readRequestsNavigationState()?.onlyMine ?? false
  })
  const pendingRestoreScrollYRef = useRef<number | null>(null)
  if (pendingRestoreScrollYRef.current === null) {
    pendingRestoreScrollYRef.current = isReturningFromRequestCreate()
      ? 0
      : (readRequestsNavigationState()?.scrollY ?? 0)
  }
  const [unorderedOnlyFilter, setUnorderedOnlyFilter] = useState<boolean>(() => {
    // localStorage'dan filtreyi oku
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('unordered_filter_active')
      return saved === 'true' || showUnorderedOnly
    }
    return showUnorderedOnly
  })
  const [overdueOnlyFilter, setOverdueOnlyFilter] = useState<boolean>(() => {
    // localStorage'dan filtreyi oku
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('overdue_filter_active')
      return saved === 'true' || showOverdueOnly
    }
    return showOverdueOnly
  })
  const [lateDeliveryOnlyFilter, setLateDeliveryOnlyFilter] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('late_delivery_filter_active')
      return saved === 'true' || showLateDeliveryOnly
    }
    return showLateDeliveryOnly
  })
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false)
  const [isLocationDropdownOpen, setIsLocationDropdownOpen] = useState(false)
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false) // Mobile filter dropdown

  const [expandedMaterialRows, setExpandedMaterialRows] = useState<Record<string, boolean>>({})
  
  // Dropdown state'leri
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null)
  
  // Delete modal state'leri
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [requestToDelete, setRequestToDelete] = useState<PurchaseRequest | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  
  // Kullanıcı site bilgisi
  const [userSiteIds, setUserSiteIds] = useState<string[]>([])
  const [viewerDepartment, setViewerDepartment] = useState<string | null>(null)
  const [viewerEmail, setViewerEmail] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  // Kullanıcı site bilgisini çek
  useEffect(() => {
    const fetchUserSites = async () => {
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (user) {
          setCurrentUserId(user.id)
          setViewerEmail(user.email ?? null)
          const { data: profile } = await supabase
            .from('profiles')
            .select('site_id, department, email')
            .eq('id', user.id)
            .single()
          
          if (profile?.site_id) {
            setUserSiteIds(Array.isArray(profile.site_id) ? profile.site_id : [profile.site_id])
          }
          setViewerDepartment(
            profile?.department != null && String(profile.department).trim() !== ''
              ? String(profile.department).trim()
              : null
          )
          if (profile?.email) setViewerEmail(profile.email)
        }
      } catch (error) {
        console.error('Kullanıcı site bilgisi alınamadı:', error)
      }
    }
    fetchUserSites()
  }, [])

  // activeTab değiştiğinde localStorage'a kaydet
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('purchase_requests_active_tab', activeTab)
    }
  }, [activeTab])

  // Yeni talep oluşturma sonrası dönüş bayrağını ilk mount sonrasında temizle
  useEffect(() => {
    if (isReturningFromRequestCreate()) {
      clearReturningFromRequestCreate()
      resetRequestsNavigationState()
    }
  }, [])

  // currentPage değiştiğinde URL'i (?page=...) hafif şekilde güncelle ve diğer query
  // parametrelerini koru. window.history.replaceState Next.js App Router tarafından
  // senkronize edilir ve tam router.replace navigasyonuna göre yarış koşullarını önler.
  const prevSearchParamsRef = useRef(searchParams.toString())
  const pendingUrlPageRef = useRef<number | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const rawPage = params.get('page')
    const parsedPage = rawPage ? parseInt(rawPage, 10) : 1
    const urlPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1

    if (urlPage === currentPage) return

    if (currentPage > 1) {
      params.set('page', String(currentPage))
    } else {
      params.delete('page')
    }
    const nextQuery = params.toString()
    const nextUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname
    pendingUrlPageRef.current = currentPage
    window.history.replaceState(null, '', nextUrl)
  }, [currentPage, pathname])

  // Component mount'lu iken URL dışarıdan değişirse (ör. aynı sayfadayken Sidebar'dan
  // "Talepler" linkine tıklama veya tarayıcı ileri/geri) state'i URL ile eşitle.
  useEffect(() => {
    const currentSearch = searchParams.toString()
    if (currentSearch === prevSearchParamsRef.current) return
    prevSearchParamsRef.current = currentSearch

    const rawPage = searchParams.get('page')
    const parsedPage = rawPage ? parseInt(rawPage, 10) : 1
    const urlPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1

    if (pendingUrlPageRef.current !== null && urlPage === pendingUrlPageRef.current) {
      pendingUrlPageRef.current = null
      return
    }
    pendingUrlPageRef.current = null

    if (urlPage !== currentPage) {
      setCurrentPage(urlPage)
    }
  }, [searchParams, currentPage])

  // Önceki prop değerlerini tut: React StrictMode çift effect çalıştırmasında
  // geri yüklenen sayfa numarası yanlışlıkla 1'e sıfırlanmasın.
  const prevListViewRef = useRef(propListView)
  const prevShowUnorderedRef = useRef(showUnorderedOnly)
  const prevShowOverdueRef = useRef(showOverdueOnly)
  const prevShowLateDeliveryRef = useRef(showLateDeliveryOnly)

  useEffect(() => {
    if (prevListViewRef.current === propListView) return
    prevListViewRef.current = propListView
    setCurrentPage(1)
  }, [propListView])

  // showUnorderedOnly prop'u değiştiğinde state'i güncelle
  useEffect(() => {
    if (prevShowUnorderedRef.current === showUnorderedOnly) return
    prevShowUnorderedRef.current = showUnorderedOnly
    setUnorderedOnlyFilter(showUnorderedOnly)
    if (showUnorderedOnly) {
      setCurrentPage(1) // Filtre aktif olunca ilk sayfaya dön
    }
  }, [showUnorderedOnly])

  // showOverdueOnly prop'u değiştiğinde state'i güncelle
  useEffect(() => {
    if (prevShowOverdueRef.current === showOverdueOnly) return
    prevShowOverdueRef.current = showOverdueOnly
    setOverdueOnlyFilter(showOverdueOnly)
    if (showOverdueOnly) {
      setCurrentPage(1) // Filtre aktif olunca ilk sayfaya dön
    }
  }, [showOverdueOnly])

  useEffect(() => {
    if (prevShowLateDeliveryRef.current === showLateDeliveryOnly) return
    prevShowLateDeliveryRef.current = showLateDeliveryOnly
    setLateDeliveryOnlyFilter(showLateDeliveryOnly)
    if (showLateDeliveryOnly) {
      setCurrentPage(1)
    }
  }, [showLateDeliveryOnly])

  // unorderedOnlyFilter değiştiğinde localStorage'a kaydet
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('unordered_filter_active', unorderedOnlyFilter.toString())
    }
  }, [unorderedOnlyFilter])
  
  // overdueOnlyFilter değiştiğinde localStorage'a kaydet
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('overdue_filter_active', overdueOnlyFilter.toString())
    }
  }, [overdueOnlyFilter])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('late_delivery_filter_active', lateDeliveryOnlyFilter.toString())
    }
  }, [lateDeliveryOnlyFilter])

  // Role prop'tan veya fallback olarak 'user' kullan
  const userRole = propUserRole || 'user'

  /** Satırda "Satın Almaya Gönder" / Onayla: klasik depo onayı veya IT onayı sonrası (Pazarlama site manager). */
  const showSendToPurchasingInRow = (request: PurchaseRequest) => {
    const standardStatuses =
      request.status === 'onay_bekliyor' ||
      request.status === 'kısmen gönderildi' ||
      request.status === 'depoda mevcut değil' ||
      request.status === 'ana depoda yok'

    if (
      (userRole === 'site_manager' || userRole === 'santiye_depo_yonetici') &&
      standardStatuses
    ) {
      if (
        request.status === 'ana depoda yok' &&
        userRole === 'site_manager' &&
        !departmentsMatch(viewerDepartment, request.department)
      ) {
        return false
      }
      return true
    }

    if (
      isItPurchasingSenderEmail(viewerEmail) &&
      request.it_workflow_applies === true &&
      request.status === IT_STATUS_ONAYLANDI
    ) {
      return true
    }

    return false
  }

  // Arama state'i
  const [searchTerm, setSearchTerm] = useState(() => {
    if (isReturningFromRequestCreate()) return ''
    return readRequestsNavigationState()?.searchTerm ?? ''
  })
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(() => {
    if (isReturningFromRequestCreate()) return ''
    return readRequestsNavigationState()?.searchTerm ?? ''
  })
  const prevSearchTermRef = useRef(searchTerm)

  // Debounce search term
  useEffect(() => {
    // Yalnızca arama değeri gerçekten değiştiğinde (StrictMode çift mount hariç)
    // debounce çalıştırıp sayfayı 1'e döndür.
    if (prevSearchTermRef.current === searchTerm) {
      return
    }
    prevSearchTermRef.current = searchTerm
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm)
      setCurrentPage(1) // Arama değişince ilk sayfaya dön
    }, 500)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // Sayfa, sekme ve filtre durumunu sessionStorage'da sakla
  useEffect(() => {
    writeRequestsNavigationState({
      page: currentPage,
      listView: propListView,
      searchTerm: debouncedSearchTerm,
      statusFilter,
      locationFilter,
      deliveryStatusFilter,
      onlyMine: onlyMineFilter,
    })
  }, [currentPage, propListView, debouncedSearchTerm, statusFilter, locationFilter, deliveryStatusFilter, onlyMineFilter])
  
  // Dropdown'ları dışarı tıklandığında kapat
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      
      // Dropdown içine tıklandıysa kapat
      const isInsideDropdown = target.closest('[data-dropdown]')
      const isDropdownButton = target.closest('button')?.hasAttribute('data-dropdown-trigger')
      
      if (!isInsideDropdown && !isDropdownButton) {
        setIsStatusDropdownOpen(false)
        setIsLocationDropdownOpen(false)
        setIsMobileFilterOpen(false)
      }
    }
    
    if (isStatusDropdownOpen || isLocationDropdownOpen || isMobileFilterOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isStatusDropdownOpen, isLocationDropdownOpen, isMobileFilterOpen])
  
  // SWR ile cache'li veri çekme - Gelişmiş arama ve filtreleme ile
  const { data, error, isLoading, mutate: refreshData } = useSWR(
    `purchase_requests/${currentPage}/${pageSize}/${propListView}/${debouncedSearchTerm}/${statusFilter}/${locationFilter}/${unorderedOnlyFilter}/${overdueOnlyFilter}/${overdueOnlyFilter ? JSON.stringify(overdueRequestIds) : ''}/${lateDeliveryOnlyFilter}/${onlyMineFilter}`,
    () => fetchPurchaseRequests(
    `purchase_requests/${currentPage}/${pageSize}/${propListView}`,
      userRole,
      debouncedSearchTerm,
      statusFilter,
      locationFilter,
      unorderedOnlyFilter,
      overdueOnlyFilter,
      overdueRequestIds,
      lateDeliveryOnlyFilter,
      onlyMineFilter
    ),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: true,
      dedupingInterval: 15000,
      errorRetryCount: 2,
    }
  )

  const requests = data?.requests || []
  const totalCount = data?.totalCount || 0

  // Geri yüklenen sayfa artık mevcut değilse (ör. veri azaldıysa) son geçerli sayfaya çek
  useEffect(() => {
    if (!data) return
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [data, totalCount, pageSize, currentPage])

  // Talep detayından geri dönüldüğünde önceki scroll pozisyonunu geri yükle
  useEffect(() => {
    if (isLoading || !data) return
    const targetY = pendingRestoreScrollYRef.current
    if (!targetY || targetY <= 0) return
    pendingRestoreScrollYRef.current = 0
    writeRequestsNavigationState({ scrollY: 0 })
    const rafId = window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'auto' })
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [isLoading, data])

  // Malzeme teslimat durumu hesaplama fonksiyonu
  const calculateMaterialDeliveryStatus = (request: any) => {
    // Talebin tüm siparişlerini kontrol et
    const orders = request.orders || []
    
    if (orders.length === 0) return null
    
    // Her malzeme için benzersiz order'ları al
    const materialOrders = new Map()
    orders.forEach((order: any) => {
      const materialId = order.material_item_id
      if (!materialOrders.has(materialId)) {
        materialOrders.set(materialId, [])
      }
      materialOrders.get(materialId).push(order)
    })
    
    let totalMaterials = materialOrders.size
    let deliveredMaterials = 0
    let partialMaterials = 0
    
    // Her malzeme için teslimat durumunu kontrol et
    materialOrders.forEach((orders: any[], materialId: string) => {
      const allDelivered = orders.every((o: any) => 
        o.status === 'teslim alındı' || 
        (o.delivered_quantity && o.quantity && Number(o.delivered_quantity) >= Number(o.quantity))
      )
      
      const someDelivered = orders.some((o: any) => 
        (o.delivered_quantity && Number(o.delivered_quantity) > 0) || 
        o.status === 'teslim alındı' || 
        o.status === 'kısmen teslim alındı'
      )
      
      if (allDelivered) {
        deliveredMaterials++
      } else if (someDelivered) {
        partialMaterials++
      }
    })
    
    // Sonuç hesapla
    if (deliveredMaterials === totalMaterials) {
      return { type: 'full', label: 'Tamamı Teslim Alındı', className: 'text-white', style: { backgroundColor: '#0A0A0A' }, rounded: 'rounded-xl' }
    } else if (deliveredMaterials > 0 || partialMaterials > 0) {
      // Kısmen teslim alınan = hâlâ beklemede sayılır, uygulamanın her yerinde olduğu gibi sarı gösterilmeli
      return { type: 'partial', label: 'Kısmen Teslim Alındı', className: 'bg-yellow-100 text-yellow-800', rounded: 'rounded-full' }
    }
    
    return null
  }

  const renderDeliveryCountdown = (request: {
    status?: string
    site_id?: string | null
    site_name?: string | null
    orders?: Parameters<typeof deliveryCountdown>[0]
  }) => {
    if (userRole !== 'purchasing_officer') return null
    if (request.status !== 'sipariş verildi' && request.status !== 'ordered') return null
    const countdown = deliveryCountdown(request.orders || [])
    if (!countdown) return null
    if (countdown.kind === 'overdue' && isHeadOfficeRequest(request.site_id, request.site_name)) return null
    const overdue = countdown.kind === 'overdue'
    return (
      <p className={`max-w-[14rem] text-[11px] leading-snug ${overdue ? 'font-medium text-red-600' : 'text-gray-600'}`}>
        {countdown.label}
      </p>
    )
  }
  
  // Teslimat durumu filtrelemesi - Frontend'de yapılıyor
  const filteredByDeliveryStatus = requests.filter(request => {
    if (deliveryStatusFilter === 'all') return true
    
    // Sadece "sipariş verildi" statusundaki talepler için teslimat durumu kontrolü
    if (request.status !== 'sipariş verildi') return false
    
    const deliveryStatus = calculateMaterialDeliveryStatus(request)
    
    if (deliveryStatusFilter === 'tamami_teslim_alindi') {
      return deliveryStatus?.type === 'full'
    } else if (deliveryStatusFilter === 'kismen_teslim_alindi') {
      return deliveryStatus?.type === 'partial'
    } else if (deliveryStatusFilter === 'siparis_verildi_sadece') {
      // Teslimat durumu badge'i olmayan "sipariş verildi" talepleri
      return !deliveryStatus
    }
    
    return true
  })
  
  // Unique status ve location listeleri
  const uniqueStatuses = [...new Set(requests.map(r => r.status).filter(Boolean))]
  
  // Lokasyonları unique hale getir - site_id'ye göre
  const locationMap = new Map()
  requests.forEach(r => {
    if (r.site_id && !locationMap.has(r.site_id)) {
      locationMap.set(r.site_id, {
        id: r.site_id,
        name: r.sites?.[0]?.name || r.site_name || 'Belirtilmemiş'
      })
    }
  })
  const uniqueLocations = Array.from(locationMap.values())

  // Real-time updates için subscription - Optimize edildi
  useEffect(() => {
    const supabase = createClient()
    
    // Purchase requests tablosundaki değişiklikleri dinle
    const subscription = supabase
      .channel('purchase_requests_changes')
      .on('postgres_changes', 
        { 
          event: '*', 
          schema: 'public', 
          table: 'purchase_requests' 
        }, 
        (payload) => {
          console.log('📡 Real-time update received:', payload)
          
          // Sadece ilgili cache'i temizle - tüm cache'leri temizlemeye gerek yok
          // Global cache invalidation kullan
          invalidatePurchaseRequestsCache()
          
          // Sadece bu sayfanın cache'ini yenile - gereksiz global yenilemeleri kaldır
          mutate(`purchase_requests/${currentPage}/${pageSize}/${userRole}`)
          
          console.log('✅ PurchaseRequestsTable cache temizlendi ve veri yenilendi')
        }
      )
      .subscribe()

    return () => {
      subscription.unsubscribe()
    }
  }, [currentPage, pageSize, userRole])

  // Türkçe karakterleri normalize et
  const normalizeTurkish = (text: string): string => {
    return text
      .toLowerCase()
      .replace(/ı/g, 'i')
      .replace(/İ/g, 'i')
      .replace(/ş/g, 's')
      .replace(/Ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/Ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/Ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/Ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/Ç/g, 'c')
  }

  // Filter uygulaması
  const filteredRequests = filteredByDeliveryStatus.filter((req: any) => {
    // Site manager için tab bazlı filtreleme
    if (
      userRole === 'site_manager' &&
      activeTab === 'approval_pending' &&
      propListView !== 'it' &&
      !onlyMineFilter
    ) {
      const approvalPendingStatuses = ['kısmen gönderildi', 'depoda mevcut değil', 'ana depoda yok']
      if (!approvalPendingStatuses.includes(req.status)) {
        return false
      }
    }
    
    // Siparişi verilmemiş talep filtresi - Backend'de yapılıyor, frontend'de tekrar filtrelemeye gerek yok
    
    if (filters.status !== 'all' && req.status !== filters.status) return false
    if (filters.search) {
      const searchTerm = normalizeTurkish(filters.search)
      return (
        normalizeTurkish(req.request_number || '').includes(searchTerm) ||
        normalizeTurkish(req.title || '').includes(searchTerm) ||
        normalizeTurkish(req.description || '').includes(searchTerm)
      )
    }
    return true
  }).sort((a: any, b: any) => {
    // Siparişi verilmemiş filtre aktifse, önce en çok eksiği olanları göster
    if (unorderedOnlyFilter && userRole === 'purchasing_officer') {
      const aCount = a.unordered_materials_count || 0
      const bCount = b.unordered_materials_count || 0
      if (aCount !== bCount) {
        return bCount - aCount // Büyükten küçüğe
      }
    }
    
    const aVal = a[filters.sortBy] || ''
    const bVal = b[filters.sortBy] || ''
    
    if (filters.sortOrder === 'asc') {
      return aVal > bVal ? 1 : -1
    } else {
      return aVal < bVal ? 1 : -1
    }
  })

  const getStatusBadge = (status: string, notifications?: string[], requestSiteId?: string) => {
    const SPECIAL_SITE_ID = '18e8e316-1291-429d-a591-5cec97d235b7'
    const isSpecialSiteUser = userSiteIds.includes(SPECIAL_SITE_ID)
    
    // Genel Merkez: pending durumu ana depo tarafından kontrol ediliyor demektir.
    // Herkese (talep sahibi dahil depo yöneticisine) aynı, anlaşılır etiket gösterilir.
    if (isSpecialSiteUser && status === 'pending') {
      return (
        <div className="flex flex-col gap-1">
          <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-0 rounded-full text-xs font-medium px-2 py-1">
            Ana Depo Kontrolü
          </Badge>
        {notifications && notifications.includes('iade var') && (
          <div className="flex flex-wrap gap-1">
            <Badge 
              variant="outline" 
              className="text-red-700 border-red-200 rounded-full text-xs font-medium px-1 py-0.5"
            >
              <span className="flex items-center gap-1">
                <RotateCcw className="w-3 h-3 text-red-600" />
                İade Var
              </span>
            </Badge>
          </div>
        )}
        </div>
      )
    }
    
    // Purchasing officer için özel görünüm
    if (userRole === 'purchasing_officer') {
      // satın almaya gönderildi ve eksik malzemeler -> "Beklemede"
      if (status === 'satın almaya gönderildi' || status === 'eksik malzemeler talep edildi') {
        return (
          <div className="flex flex-col gap-1">
            <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-0 rounded-full text-xs font-medium px-2 py-1">
              Beklemede
            </Badge>
          {notifications && notifications.includes('iade var') && (
            <div className="flex flex-wrap gap-1">
              <Badge 
                variant="outline" 
                className=" text-red-700 border-0 rounded-full text-xs font-medium px-1 py-0.5"
              >
                <span className="flex items-center gap-1">
                  <RotateCcw className="w-3 h-3 text-red-600" />
                  İade Var
                </span>
              </Badge>
            </div>
          )}
          </div>
        )
      }
      
      // kısmen gönderildi -> "Beklemede"
      // depoda mevcut değil -> gerçek status'u göster (artık mapping yok)
      if (status === 'kısmen gönderildi') {
        return (
          <div className="flex flex-col gap-1">
            <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-0 rounded-full text-xs font-medium px-2 py-1">
              Beklemede
            </Badge>
          {notifications && notifications.includes('iade var') && (
            <div className="flex flex-wrap gap-1">
              <Badge 
                variant="outline" 
                className=" text-red-700 border-0 rounded-full text-xs font-medium px-1 py-0.5"
              >
                <span className="flex items-center gap-1">
                  <RotateCcw className="w-3 h-3 text-red-600" />
                  İade Var
                </span>
              </Badge>
            </div>
          )}
          </div>
        )
      }
    }

    const statusConfig = {
      draft: { label: 'Taslak', className: 'bg-gray-100 text-gray-700 border-0' },
      pending: { label: 'Beklemede', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      beklemede: { label: 'Ana depo kontrolü yapılıyor', className: 'bg-[#FACC15] text-[#422006] border-0' },
      bekliyor: { label: 'Ana depo kontrolü yapılıyor', className: 'bg-[#FACC15] text-[#422006] border-0' },
      'onay bekliyor': { label: 'Onay Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'onay_bekliyor': { label: 'Onay Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'departman_onayı_bekliyor': { label: '🔔 Departman Onayı Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'it_incelemesinde': { label: 'IT Yönetim — İncelemede', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'it_onaylandi': { label: 'IT Yönetim — Onaylandı (Satın almaya hazır)', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'teklif bekliyor': { label: 'Teklif Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'onaylandı': { label: 'Onaylandı', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'satın almaya gönderildi': { label: 'Satın Almaya Gönderildi', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'sipariş verildi': { label: 'Sipariş Verildi', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'ordered': { label: 'Sipariş Verildi', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'gönderildi': { label: 'Ana depoda mevcut', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'kısmen gönderildi': { label: 'Kısmen Gönderildi', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'kısmen teslim alındı': { label: 'Kısmen Teslim Alındı', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'depoda mevcut değil': { label: 'Depoda Mevcut Değil', className: 'bg-[#FECACA] text-[#7F1D1D] border-0' },
      'ana depoda yok': { label: 'Ana Depoda Yok', className: 'bg-[#FECACA] text-[#7F1D1D] border-0' },
      'teslim alındı': { label: 'Teslim Alındı', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'iade var': { label: 'İade Var', className: 'bg-[#FECACA] text-[#7F1D1D] border-0' },
      'iade nedeniyle sipariş': { label: 'İade Nedeniyle Sipariş', className: 'bg-[#FECACA] text-[#7F1D1D] border-0' },
      'reddedildi': { label: 'Reddedildi', className: 'bg-[#FECACA] text-[#7F1D1D] border-0' },
      rejected: { label: 'Reddedildi', className: 'bg-[#FECACA] text-[#7F1D1D] border-0' },
      cancelled: { label: 'İptal Edildi', className: 'bg-gray-100 text-gray-600 border-0' },
      'şantiye şefi onayladı': { label: 'Onay Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      awaiting_offers: { label: 'Teklif Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      approved: { label: 'Onaylandı', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      delivered: { label: 'Teslim Alındı', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'eksik onaylandı': { label: 'Onay Bekliyor', className: 'bg-[#FEF08A] text-[#713F12] border-0' },
      'alternatif onaylandı': { label: 'Onaylandı', className: 'bg-[#86EFAC] text-[#052E16] border-0' },
      'eksik malzemeler talep edildi': { label: 'Satın Almaya Gönderildi', className: 'bg-[#86EFAC] text-[#052E16] border-0' }
    }

    // Database'den gelen status'u direkt kullan - trigger zaten doğru güncelliyor
    // Bilinmeyen bir status için "Taslak"a düşmek yanıltıcı olur (ör. eşleşmesi unutulan bir status
    // "Taslak" gibi görünür) - bunun yerine ham status metnini göster.
    const config = statusConfig[status as keyof typeof statusConfig] || {
      label: status || 'Taslak',
      className: 'bg-gray-100 text-gray-700 border-0'
    }

    return (
      <div className="flex flex-col gap-1">
        <Badge variant="outline" className={`${config.className} rounded-full text-xs font-medium px-2 py-1`}>
          {config.label}
        </Badge>
        {notifications && notifications.includes('iade var') && (
          <div className="flex flex-wrap gap-1">
            <Badge 
              variant="outline" 
              className="border-red-300 text-red-700 border rounded-full text-xs font-medium px-1 py-0.5"
            >
              <span className="flex items-center gap-1">
                <RotateCcw className="w-3 h-3 text-red-600" />
                İade Var
              </span>
            </Badge>
          </div>
        )}
      </div>
    )
  }

  const getUrgencyBadge = (urgency: string) => {
    const urgencyConfig = {
      critical: { 
        label: 'Kritik', 
        className: 'bg-red-100 text-red-800 border-0',
        icon: <AlertTriangle className="w-3 h-3" />
      },
      high: { 
        label: 'Yüksek', 
        className: 'bg-red-100 text-red-800 border-0',
        icon: <AlertTriangle className="w-3 h-3" />
      },
      normal: { 
        label: 'Normal', 
        className: 'bg-yellow-100 text-yellow-800 border-0',
        icon: <Clock className="w-3 h-3" />
      },
      low: { 
        label: 'Düşük', 
        className: 'bg-green-100 text-green-800 border-0',
        icon: <Target className="w-3 h-3" />
      }
    }

    const config = urgencyConfig[urgency as keyof typeof urgencyConfig] || urgencyConfig.normal

    return (
      <Badge variant="outline" className={`${config.className} rounded-full text-xs font-medium px-2 py-1 flex items-center gap-1`}>
        {config.icon}
        {config.label}
      </Badge>
    )
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const handleSort = (field: string) => {
    setFilters(prev => ({
      ...prev,
      sortBy: field,
      sortOrder: prev.sortBy === field && prev.sortOrder === 'asc' ? 'desc' : 'asc'
    }))
  }

  const handleRequestClick = (request: PurchaseRequest) => {
    // Purchasing officer için "depoda mevcut değil" statusundaki taleplere erişim engeli
    if (userRole === 'purchasing_officer' && request.status === 'depoda mevcut değil') {
      showToast('Bu talep henüz onaylanmadı. Öncelikle yönetici tarafından onaylanması gerekmektedir.', 'info')
      return
    }
    
    // Tüm status'lardaki taleplere gidilebilir (draft, cancelled, rejected hariç)
    // Reddedildi talepler de görüntülenebilir (reddedilme nedeni görmek için)
    if (request.status !== 'draft' && request.status !== 'cancelled' && request.status !== 'rejected') {
      writeRequestsNavigationState({
        page: currentPage,
        listView: propListView,
        searchTerm,
        statusFilter,
        locationFilter,
        deliveryStatusFilter,
        onlyMine: onlyMineFilter,
        scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      })
      router.push(`/dashboard/requests/${request.id}/offers`)
    }
  }

  const toggleMaterialRow = (requestId: string, event: React.MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setExpandedMaterialRows((prev) => ({
      ...prev,
      [requestId]: !prev[requestId],
    }))
  }

  // Dropdown toggle fonksiyonu
  const toggleDropdown = (requestId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setOpenDropdownId(openDropdownId === requestId ? null : requestId)
  }

  // Dropdown dışına tıklandığında kapat
  useEffect(() => {
    const handleClickOutside = () => {
      setOpenDropdownId(null)
    }
    
    if (openDropdownId) {
      document.addEventListener('click', handleClickOutside)
      return () => document.removeEventListener('click', handleClickOutside)
    }
  }, [openDropdownId])

  // Delete modal açma fonksiyonu
  const openDeleteModal = (request: PurchaseRequest, e: React.MouseEvent) => {
    e.stopPropagation() // Satır tıklamasını engelle
    
    console.log('📋 Delete modal açılıyor:', {
      requestId: request.id,
      status: request.status,
      title: request.title,
      canDelete: canDeleteRequest(request)
    })
    
    setRequestToDelete(request)
    setShowDeleteModal(true)
    setOpenDropdownId(null) // Dropdown'ı kapat
  }

  // Delete modal kapatma fonksiyonu
  const closeDeleteModal = () => {
    setShowDeleteModal(false)
    setRequestToDelete(null)
    setIsDeleting(false)
  }

  // Talep silme fonksiyonu
  const handleDeleteRequest = async () => {
    console.log('🚀 handleDeleteRequest çağrıldı')
    
    if (!requestToDelete) {
      console.log('⚠️ requestToDelete null, işlem iptal')
      return
    }

    console.log('🗑️ Talep siliniyor:', {
      id: requestToDelete.id,
      status: requestToDelete.status,
      title: requestToDelete.title
    })

    setIsDeleting(true)

    try {
      const supabase = createClient()

      // Kullanıcı yetkisini kontrol et
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError || !user) {
        console.error('❌ Kullanıcı oturumu bulunamadı:', userError)
        throw new Error('Kullanıcı oturumu bulunamadı')
      }

      console.log('✅ Kullanıcı oturumu doğrulandı:', user.id)

      console.log('🎯 Talep soft-delete (gizleniyor, veri silinmiyor)...')
      const result = await softDeletePurchaseRequest(supabase, {
        requestId: requestToDelete.id,
        userId: user.id,
        reason: 'Talep listeden kaldırıldı',
      })

      if (result.ok === false) {
        throw new Error(result.message)
      }

      console.log('✅ Talep soft-delete tamamlandı')

      // Modal'ı hemen kapat
      closeDeleteModal()
      
      // Başarı toast'ı göster
      showToast('Talep listeden kaldırıldı', 'success')

      // Cache'i agresif şekilde temizle
      invalidatePurchaseRequestsCache()
      
      // Tüm purchase_requests key'lerini temizle
      await mutate(
        (key) => typeof key === 'string' && key.includes('purchase_requests'),
        undefined,
        { revalidate: true }
      )
      
      // Stats cache'ini temizle
      await mutate('purchase_requests_stats', undefined, { revalidate: true })
      await mutate('pending_requests_count', undefined, { revalidate: true })
      
      // Sayfayı yeniden yükle (en garantili yöntem)
      await refreshData()
      
      // Next.js router'ı ile server-side verisini de yenile
      router.refresh()
      
      console.log('✅ Cache temizlendi ve sayfa yenilendi')
      
    } catch (error: any) {
      console.error('❌ Talep silme hatası:', error)
      showToast(`Talep kaldırılırken hata oluştu: ${error.message}`, 'error')
      
      // Modal'ı kapat ve state'leri resetle
      closeDeleteModal()
    } finally {
      // Her durumda isDeleting'i false yap
      setIsDeleting(false)
    }
  }

  // Soft-delete: PO her talebi gizleyebilir; diğerleri yalnızca kendi talebi ("satın almaya gönderildi" hariç)
  const canDeleteRequest = (request: PurchaseRequest) => {
    return canSoftDeletePurchaseRequest({
      status: request.status,
      requestedBy: request.requested_by,
      currentUserId,
      userRole,
    })
  }

  // Delivery confirmation functions
  // Delivery fonksiyonları kaldırıldı - artık offers sayfasında yönetiliyor

  const handleSiteManagerApproval = async (requestId: string, e: React.MouseEvent) => {
    e.stopPropagation() // Tıklamanın satır tıklamasına etki etmesini engelle
    
    try {
      setApproving(requestId)
      
      const supabase = createClient()
      
      // Kullanıcı bilgisini al
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError || !user) {
        throw new Error('Kullanıcı oturumu bulunamadı.')
      }
      
      // Kullanıcı rolünü al
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()
      
      const currentUserRole = profile?.role || 'Site Manager'
      const roleLabel = currentUserRole === 'santiye_depo_yonetici' 
        ? 'Şantiye Depo Yöneticisi' 
        : 'Site Manager'
      
      // Request bilgisini al (site_id ve status için)
      const { data: requestData, error: requestError } = await supabase
        .from('purchase_requests')
        .select('site_id, status')
        .eq('id', requestId)
        .single()
      
      if (requestError || !requestData) {
        throw new Error('Talep bilgisi alınamadı.')
      }

      if (isSentToPurchasingStatus(requestData.status)) {
        showToast('Talep zaten satın almaya gönderildi.', 'success')
        return
      }

      if (requestData.status === 'ana depoda yok') {
        let newStatus = 'satın almaya gönderildi'
        let successMessage = 'Talep satın almaya gönderildi!'
        let historyComment = `${roleLabel} tarafından satın almaya gönderildi (Ana depoda yok)`

        const hasItClass = await purchaseRequestHasItMaterialClass(supabase, requestId)
        const routed = routeItClassAwayFromPurchasing(
          { newStatus, successMessage, historyComment },
          hasItClass,
          requestData.status
        )
        newStatus = routed.newStatus
        successMessage = routed.successMessage
        historyComment = routed.historyComment

        const optimisticUpdate = data
          ? {
              ...data,
              requests: data.requests.map((req: any) =>
                req.id === requestId ? { ...req, status: newStatus } : req
              ),
            }
          : null

        if (optimisticUpdate) {
          mutate(`purchase_requests/${currentPage}/${pageSize}`, optimisticUpdate, false)
        }

        const { error } = await supabase
          .from('purchase_requests')
          .update({
            status: newStatus,
            ...(routed.itWorkflowApplies ? { it_workflow_applies: true } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', requestId)

        if (error) throw error

        await supabase.from('approval_history').insert({
          purchase_request_id: requestId,
          action: 'approved',
          performed_by: user.id,
          comments: historyComment,
        })

        try {
          const { handlePurchaseRequestStatusChange } = await import('../lib/teams-webhook')
          await handlePurchaseRequestStatusChange(requestId, newStatus, 'ana depoda yok')
        } catch {
          /* non-blocking */
        }

        invalidatePurchaseRequestsCache()
        mutate('purchase_requests_stats')
        mutate('pending_requests_count')
        setTimeout(() => refreshData(), 100)
        setTimeout(() => refreshData(), 300)
        showToast(successMessage, 'success')
        return
      }

      if (requestData.status === IT_STATUS_ONAYLANDI) {
        if (!isItPurchasingSenderEmail(user.email) && !isItPurchasingSenderEmail(viewerEmail)) {
          throw new Error('IT malzemelerini satın almaya yalnızca Fatih Keskin gönderebilir.')
        }
        const newStatus = 'satın almaya gönderildi'
        const successMessage = 'Talep satın almaya gönderildi!'
        const historyComment = 'Pazarlama site manager — IT onayı sonrası satın almaya gönderildi'

        const optimisticUpdate = data
          ? {
              ...data,
              requests: data.requests.map((req: any) =>
                req.id === requestId ? { ...req, status: newStatus } : req
              ),
            }
          : null

        if (optimisticUpdate) {
          mutate(`purchase_requests/${currentPage}/${pageSize}`, optimisticUpdate, false)
        }

        const { error } = await supabase
          .from('purchase_requests')
          .update({
            status: newStatus,
            updated_at: new Date().toISOString(),
          })
          .eq('id', requestId)

        if (error) throw error

        await supabase.from('approval_history').insert({
          purchase_request_id: requestId,
          action: 'approved',
          performed_by: user.id,
          comments: historyComment,
        })

        try {
          const { handlePurchaseRequestStatusChange } = await import('../lib/teams-webhook')
          await handlePurchaseRequestStatusChange(requestId, newStatus, IT_STATUS_ONAYLANDI)
        } catch {
          /* non-blocking */
        }

        invalidatePurchaseRequestsCache()
        mutate('purchase_requests_stats')
        mutate('pending_requests_count')
        setTimeout(() => refreshData(), 100)
        setTimeout(() => refreshData(), 300)
        showToast(successMessage, 'success')
        return
      }

      // Ana depoda stok kontrolü yap
      console.log('🔍 Ana depoda stok kontrolü yapılıyor...')
      const { data: stockCheckData, error: stockCheckError } = await supabase
        .rpc('check_main_warehouse_stock', { request_id_param: requestId })
      
      if (stockCheckError) {
        console.error('❌ Stok kontrolü hatası:', stockCheckError)
        throw new Error('Stok kontrolü yapılamadı: ' + stockCheckError.message)
      }

      // Tüm ürünlerin stokta olup olmadığını kontrol et
      const allItemsInStock = stockCheckData && stockCheckData.length > 0 
        ? stockCheckData.every((item: any) => item.has_stock === true)
        : false

      console.log('📊 Stok Kontrol Sonucu:', {
        totalItems: stockCheckData?.length || 0,
        allItemsInStock,
        details: stockCheckData
      })

      // Özel site ID'si kontrolü
      const SPECIAL_SITE_ID = '18e8e316-1291-429d-a591-5cec97d235b7'
      const isSpecialSite = requestData.site_id === SPECIAL_SITE_ID
      const isAwaitingApproval = requestData.status === 'onay_bekliyor'
      
      let newStatus = 'satın almaya gönderildi'
      let successMessage = 'Talep satın almaya gönderildi!'
      let historyComment = `${roleLabel} tarafından satın almaya gönderildi`
      
      // Genel Merkez Ofisi için stok kontrolü yaparak karar ver
      if (isSpecialSite && isAwaitingApproval) {
        // Özel site (Genel Merkez Ofisi) için stok kontrolüne göre karar ver
        if (allItemsInStock) {
          newStatus = 'onaylandı'
          successMessage = 'Talep onaylandı! Ürünler ana depoda mevcut.'
          historyComment = `${roleLabel} tarafından onaylandı (Ana depoda stok mevcut)`
          console.log('🔐 Genel Merkez Ofisi - Ana depoda stok mevcut, status: onaylandı')
        } else {
          // Ana depoda stok yoksa direkt satın almaya gönderildi
          newStatus = 'satın almaya gönderildi'
          successMessage = 'Talep satın almaya gönderildi! (Ana depoda stok yok)'
          historyComment = `${roleLabel} tarafından satın almaya gönderildi (Genel Merkez Ofisi - Ana depoda stok yok)`
          console.log('🔐 Genel Merkez Ofisi - Ana depoda stok yok, direkt satın almaya gönderiliyor')
        }
      } else {
        // Normal durum (diğer siteler): Stok kontrolüne göre karar ver
        if (allItemsInStock) {
          newStatus = 'onaylandı'
          successMessage = 'Talep onaylandı! Ürünler ana depoda mevcut.'
          historyComment = `${roleLabel} tarafından onaylandı (Ana depoda stok mevcut)`
          console.log('✅ Ana depoda stok mevcut, status: onaylandı')
        } else {
          // Stok yoksa direkt satın almaya gönderildi
          newStatus = 'satın almaya gönderildi'
          successMessage = 'Talep satın almaya gönderildi! (Ana depoda stok yok)'
          historyComment = `${roleLabel} tarafından satın almaya gönderildi (Ana depoda stok yok)`
          console.log('⚠️ Ana depoda stok yok, direkt satın almaya gönderiliyor')
        }
      }

      const hasItClass = await purchaseRequestHasItMaterialClass(supabase, requestId)
      const routed = routeItClassAwayFromPurchasing(
        { newStatus, successMessage, historyComment },
        hasItClass,
        requestData.status
      )
      newStatus = routed.newStatus
      successMessage = routed.successMessage
      historyComment = routed.historyComment
      
      // Optimistic update - UI'ı hemen güncelle
      const optimisticUpdate = data ? {
        ...data,
        requests: data.requests.map((req: any) => 
          req.id === requestId 
            ? { ...req, status: newStatus }
            : req
        )
      } : null
      
      if (optimisticUpdate) {
        mutate(`purchase_requests/${currentPage}/${pageSize}`, optimisticUpdate, false)
      }
      
      const { error } = await supabase
        .from('purchase_requests')
        .update({ 
          status: newStatus,
          ...(routed.itWorkflowApplies ? { it_workflow_applies: true } : {}),
          updated_at: new Date().toISOString()
        })
        .eq('id', requestId)
      
      if (error) throw error
      
      // Approval history kaydı ekle
      const { error: historyError } = await supabase
        .from('approval_history')
        .insert({
          purchase_request_id: requestId,
          action: 'approved',
          performed_by: user.id,
          comments: historyComment
        })

      if (historyError) {
        console.error('⚠️ Approval history kaydı eklenirken hata:', historyError)
      }
      
      // Teams bildirimi gönder
      try {
        const { handlePurchaseRequestStatusChange } = await import('../lib/teams-webhook')
        await handlePurchaseRequestStatusChange(requestId, newStatus)
      } catch (webhookError) {
        console.error('⚠️ Teams bildirimi gönderilemedi:', webhookError)
        // Webhook hatası ana işlemi etkilemesin
      }
      
      // Agresif cache temizleme ve veri yenileme
      invalidatePurchaseRequestsCache()
      
      // Tüm ilgili cache'leri manuel temizle
      mutate('purchase_requests_stats')
      mutate('pending_requests_count')
      
      // SWR cache'ini birden fazla kez yenile
      setTimeout(() => {
        refreshData()
      }, 100)
      
      setTimeout(() => {
        refreshData()
      }, 300)
      
      // Başarı mesajını göster
      showToast(successMessage, 'success')
      
    } catch (error: any) {
      console.error('❌ Site Manager Onay Hatası:', {
        error,
        message: error?.message,
        details: error?.details,
        hint: error?.hint,
        code: error?.code,
        requestId
      })
      
      // Hata durumunda kullanıcıyı bilgilendir (console'da detay var)
    } finally {
      setApproving(null)
    }
  }



  return (
    <Card className="gap-0 bg-transparent border-transparent py-0 shadow-none">
      <CardContent className="p-0">
        {userRole === 'site_manager' && propListView !== 'it' && (
          <div className="mb-5">
            <SlidingSegmentTabs
              ariaLabel="Talep durumu"
              value={activeTab === 'all' ? 'all' : 'approval_pending'}
              onChange={setActiveTab}
              items={[
                { value: 'approval_pending', label: 'Onay Bekleyenler' },
                { value: 'all', label: 'Tümü' },
              ]}
            />
          </div>
        )}

        {/* Tablo */}
        <div className="space-y-3">
          {/* Header - Desktop Only */}
          {/* Gelişmiş Arama ve Filtre Bölümü */}
          <div className="bg-white rounded-2xl p-4 mb-4">
            <div className="flex items-center gap-3 flex-wrap">
              {/* Arama */}
              <div className="flex flex-1 min-w-[200px] items-center gap-1.5 rounded-full bg-brand-grayBg pl-3 pr-2">
                <Search className="h-4 w-4 shrink-0 text-brand-subtext" />
                <input
                  type="text"
                  placeholder="Talep ara... (malzeme adı, başlık, talep no)"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full rounded-full bg-transparent px-2 py-2.5 text-sm text-brand-dark placeholder-brand-subtext outline-none"
                />
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm('')}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-brand-subtext transition-colors hover:bg-white hover:text-brand-dark"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Kendi Taleplerim Filtresi */}
              <button
                type="button"
                onClick={() => {
                  setOnlyMineFilter((prev) => !prev)
                  setCurrentPage(1)
                }}
                aria-pressed={onlyMineFilter}
                className={`inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-medium border transition-colors shrink-0 ${
                  onlyMineFilter
                    ? 'bg-brand-dark text-white border-brand-dark hover:bg-brand-dark/90'
                    : 'bg-white text-brand-dark border-brand-border hover:bg-brand-grayBg'
                }`}
              >
                <User className="w-4 h-4" />
                <span>Kendi Taleplerim</span>
              </button>
              
              {/* Mobile Filtre Butonu */}
              <div className="md:hidden relative">
                <Button
                  data-dropdown-trigger
                  variant="outline"
                  size="sm"
                  onClick={() => setIsMobileFilterOpen(!isMobileFilterOpen)}
                  className="flex items-center gap-2 h-10 bg-white"
                >
                  <Filter className="w-4 h-4" />
                  Filtrele
                  {(statusFilter !== 'all' || locationFilter !== 'all' || deliveryStatusFilter !== 'all') && (
                    <span className="w-2 h-2 bg-blue-500 rounded-full"></span>
                  )}
                  <ChevronDown className={`w-4 h-4 transition-transform ${isMobileFilterOpen ? 'rotate-180' : ''}`} />
                </Button>
                
                {/* Mobile Dropdown - Apple Style */}
                {isMobileFilterOpen && (
                  <div data-dropdown className="absolute top-full right-0 mt-2 w-80 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden">
                    <div className="p-4 space-y-4 max-h-[70vh] overflow-y-auto">
                      {/* Teslimat Durumu */}
                      <div>
                        <div className="text-xs font-semibold text-gray-500 mb-3">Teslimat Durumu</div>
                        <div className="space-y-2">
                          <button
                            onClick={() => {
                              setStatusFilter('all')
                              setDeliveryStatusFilter('all')
                              setIsMobileFilterOpen(false)
                            }}
                            className={`w-full text-left px-4 py-3 rounded-xl transition-all ${
               statusFilter === 'all' && deliveryStatusFilter === 'all'
                                ? 'bg-gray-100'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="font-medium text-sm">Tümü</div>
                          </button>
                          
                          <button
                            onClick={() => {
                              setStatusFilter('sipariş verildi')
                              setDeliveryStatusFilter('tamami_teslim_alindi')
                              setIsMobileFilterOpen(false)
                            }}
                            className={`w-full text-left px-4 py-3 rounded-xl transition-all ${
               deliveryStatusFilter === 'tamami_teslim_alindi'
                                ? 'bg-gray-100'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#0A0A0A' }}></span>
                              <span className="font-medium text-sm">Tamamı Teslim Alındı</span>
                            </div>
                          </button>
                          
                          <button
                            onClick={() => {
                              setStatusFilter('sipariş verildi')
                              setDeliveryStatusFilter('kismen_teslim_alindi')
                              setIsMobileFilterOpen(false)
                            }}
                            className={`w-full text-left px-4 py-3 rounded-xl transition-all ${
               deliveryStatusFilter === 'kismen_teslim_alindi'
                                ? 'bg-gray-100'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full bg-red-500"></span>
                              <span className="font-medium text-sm">Kısmen Teslim Alındı</span>
                            </div>
                          </button>
                          
                          <button
                            onClick={() => {
                              setStatusFilter('sipariş verildi')
                              setDeliveryStatusFilter('siparis_verildi_sadece')
                              setIsMobileFilterOpen(false)
                            }}
                            className={`w-full text-left px-4 py-3 rounded-xl transition-all ${
               deliveryStatusFilter === 'siparis_verildi_sadece'
                                ? 'bg-gray-100'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full bg-green-400"></span>
                              <span className="font-medium text-sm">Sipariş Verildi</span>
                            </div>
                          </button>
                        </div>
                      </div>
                      
                      {/* Diğer Durumlar */}
                      <div>
                        <div className="text-xs font-semibold text-gray-500 mb-3">Diğer Durumlar</div>
                        <div className="space-y-1">
                          {uniqueStatuses.map(status => (
                            <button
                              key={status}
                              onClick={() => {
                                setStatusFilter(status)
                                setDeliveryStatusFilter('all')
                                setIsMobileFilterOpen(false)
                              }}
                              className={`w-full text-left px-4 py-2.5 rounded-xl text-sm transition-all ${
                statusFilter === status && deliveryStatusFilter === 'all'
                                  ? 'bg-gray-100 font-medium'
                                  : 'hover:bg-gray-50'
                              }`}
                            >
                              {status}
                            </button>
                          ))}
                        </div>
                      </div>
                      
                      {/* Lokasyon */}
                      <div>
                        <div className="text-xs font-semibold text-gray-500 mb-3">Lokasyon</div>
                        <div className="space-y-1">
                          <button
                            onClick={() => {
                              setLocationFilter('all')
                              setIsMobileFilterOpen(false)
                            }}
                            className={`w-full text-left px-4 py-2.5 rounded-xl text-sm transition-all ${
               locationFilter === 'all'
                                ? 'bg-gray-100 font-medium'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            Tüm Lokasyonlar
                          </button>
                          {uniqueLocations.map(location => (
                            <button
                              key={location.id}
                              onClick={() => {
                                setLocationFilter(location.id)
                                setIsMobileFilterOpen(false)
                              }}
                              className={`w-full text-left px-4 py-2.5 rounded-xl text-sm transition-all ${
                locationFilter === location.id
                                  ? 'bg-gray-100 font-medium'
                                  : 'hover:bg-gray-50'
                              }`}
                            >
                              {location.name}
                            </button>
                          ))}
                        </div>
                      </div>
                      
                      {/* Temizle Butonu */}
                      {(statusFilter !== 'all' || locationFilter !== 'all' || deliveryStatusFilter !== 'all') && (
                        <button
                          onClick={() => {
                            setStatusFilter('all')
                            setLocationFilter('all')
                            setDeliveryStatusFilter('all')
                          }}
                          className="w-full px-4 py-2.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-sm font-medium text-gray-700 transition-colors"
                        >
                          Filtreleri Temizle
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              
              {/* Aktif Filtreler */}
              {(statusFilter !== 'all' || locationFilter !== 'all' || deliveryStatusFilter !== 'all' || unorderedOnlyFilter || overdueOnlyFilter || lateDeliveryOnlyFilter || onlyMineFilter) && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-gray-500">Filtreler:</span>

                  {onlyMineFilter && (
                    <Badge
                      variant="outline"
                      className="bg-brand-dark text-white border-0 gap-1 cursor-pointer hover:bg-brand-dark/90"
                      onClick={() => {
                        setOnlyMineFilter(false)
                        setCurrentPage(1)
                      }}
                    >
                      Kendi Taleplerim
                      <X className="w-3 h-3" />
                    </Badge>
                  )}
                  
                  {/* Siparişi Verilmemiş Filtresi */}
                  {unorderedOnlyFilter && (
                    <Badge 
                      variant="outline" 
                      className="bg-red-600 text-white border-0 gap-1 cursor-pointer hover:bg-red-700 animate-pulse"
                      onClick={() => {
                        setUnorderedOnlyFilter(false)
                        if (onUnorderedFilterChange) {
                          onUnorderedFilterChange(false)
                        }
                      }}
                    >
                      Siparişi Verilmemiş Talepler
                      <X className="w-3 h-3" />
                    </Badge>
                  )}
                  
                  {lateDeliveryOnlyFilter && (
                    <Badge
                      variant="outline"
                      className="cursor-pointer gap-1 border-red-200 bg-white text-red-700 hover:bg-red-50"
                      onClick={() => {
                        setLateDeliveryOnlyFilter(false)
                        onLateDeliveryFilterChange?.(false)
                      }}
                    >
                      Teslimat tarihi geçen talepler
                      <X className="w-3 h-3" />
                    </Badge>
                  )}

                  {/* Teslim Alınmamış Siparişler Filtresi */}
                  {overdueOnlyFilter && (
                    <Badge 
                      variant="outline" 
                      className="bg-red-600 text-white border-0 gap-1 cursor-pointer hover:bg-red-700 animate-pulse"
                      onClick={() => {
                        setOverdueOnlyFilter(false)
                        if (onOverdueFilterChange) {
                          onOverdueFilterChange(false)
                        }
                      }}
                    >
                      Teslim Alınmamış Siparişler
                      <X className="w-3 h-3" />
                    </Badge>
                  )}
                  
                  {deliveryStatusFilter !== 'all' && (
                    <Badge 
                      variant="outline" 
                      className="gap-1 cursor-pointer hover:bg-gray-100"
                      style={{ 
                        backgroundColor: deliveryStatusFilter === 'tamami_teslim_alindi' ? '#0A0A0A' :
                                       deliveryStatusFilter === 'kismen_teslim_alindi' ? '#FF5E5B' : '#007944',
                        color: deliveryStatusFilter === 'kismen_teslim_alindi' ? '#0A0A0A' : 'white',
                        borderColor: 'transparent'
                      }}
                      onClick={() => {
                        setDeliveryStatusFilter('all')
                        setStatusFilter('all')
                      }}
                    >
                      {deliveryStatusFilter === 'tamami_teslim_alindi' ? 'Tamamı Teslim Alındı' :
                       deliveryStatusFilter === 'kismen_teslim_alindi' ? 'Kısmen Teslim Alındı' :
                       'Sipariş Verildi'}
                      <X className="w-3 h-3" />
                    </Badge>
                  )}
                  {statusFilter !== 'all' && deliveryStatusFilter === 'all' && (
                    <Badge 
                      variant="outline" 
                      className="bg-blue-50 text-blue-700 border-blue-200 gap-1 cursor-pointer hover:bg-blue-100"
                      onClick={() => setStatusFilter('all')}
                    >
                      {statusFilter}
                      <X className="w-3 h-3" />
                    </Badge>
                  )}
                  {locationFilter !== 'all' && (
                    <Badge 
                      variant="outline" 
                      className="bg-blue-50 text-blue-700 border-blue-200 gap-1 cursor-pointer hover:bg-blue-100"
                      onClick={() => setLocationFilter('all')}
                    >
                      {uniqueLocations.find(l => l.id === locationFilter)?.name}
                      <X className="w-3 h-3" />
                    </Badge>
                  )}
                  <button
                    onClick={() => {
                      setStatusFilter('all')
                      setLocationFilter('all')
                      setDeliveryStatusFilter('all')
                      setOnlyMineFilter(false)
                      setUnorderedOnlyFilter(false)
                      setCurrentPage(1)
                      if (onUnorderedFilterChange) {
                        onUnorderedFilterChange(false)
                      }
                    }}
                    className="text-xs text-gray-500 hover:text-gray-700 underline"
                  >
                    Tümünü Temizle
                  </button>
                </div>
              )}
              
              {/* Sonuç Sayısı */}
              <div className="text-sm text-gray-500 ml-auto">
                {totalCount} sonuç
              </div>
            </div>
          </div>

          <div className="hidden md:grid gap-4 px-4 py-3 bg-white rounded-2xl border border-gray-200" style={{gridTemplateColumns: '1fr 2fr 1.5fr 1.5fr 1.2fr 1fr 200px'}}>
            {/* Durum - Dropdown Filter */}
            <div className="relative">
              <button
                data-dropdown-trigger
                onClick={() => setIsStatusDropdownOpen(!isStatusDropdownOpen)}
                className="flex items-center gap-1 text-xs font-medium text-black hover:text-gray-600 transition-colors"
              >
                Durum
                <ChevronDown className="w-3 h-3" />
                {(statusFilter !== 'all' || deliveryStatusFilter !== 'all') && (
                  <span className="ml-1 w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                )}
              </button>
              {isStatusDropdownOpen && (
                <div data-dropdown className="absolute top-full left-0 mt-2 w-64 bg-white rounded-lg shadow-lg border border-gray-200 z-50 max-h-96 overflow-y-auto">
                  <div className="p-2">
                    <button
                      onClick={() => {
                        setStatusFilter('all')
                        setDeliveryStatusFilter('all')
                        setIsStatusDropdownOpen(false)
                      }}
                      className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 ${statusFilter === 'all' && deliveryStatusFilter === 'all' ? 'bg-gray-100 font-medium' : ''}`}
                    >
                      Tümü
                    </button>
                    
                    {/* Teslimat Durumları - Özel Seçenekler */}
                    <div className="mt-2 pt-2 border-t border-gray-200">
                      <div className="px-3 py-1 text-xs font-semibold text-gray-500 ">Teslimat Durumu</div>
                      <button
                        onClick={() => {
                          setStatusFilter('sipariş verildi')
                          setDeliveryStatusFilter('tamami_teslim_alindi')
                          setIsStatusDropdownOpen(false)
                        }}
                        className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 flex items-center gap-2 ${deliveryStatusFilter === 'tamami_teslim_alindi' ? 'bg-gray-100 font-medium' : ''}`}
                      >
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#0A0A0A' }}></span>
                        Tamamı Teslim Alındı
                      </button>
                      <button
                        onClick={() => {
                          setStatusFilter('sipariş verildi')
                          setDeliveryStatusFilter('kismen_teslim_alindi')
                          setIsStatusDropdownOpen(false)
                        }}
                        className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 flex items-center gap-2 ${deliveryStatusFilter === 'kismen_teslim_alindi' ? 'bg-gray-100 font-medium' : ''}`}
                      >
                        <span className="w-2 h-2 rounded-full bg-red-500"></span>
                        Kısmen Teslim Alındı
                      </button>
                      <button
                        onClick={() => {
                          setStatusFilter('sipariş verildi')
                          setDeliveryStatusFilter('siparis_verildi_sadece')
                          setIsStatusDropdownOpen(false)
                        }}
                        className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 flex items-center gap-2 ${deliveryStatusFilter === 'siparis_verildi_sadece' ? 'bg-gray-100 font-medium' : ''}`}
                      >
                        <span className="w-2 h-2 rounded-full bg-green-400"></span>
                        Sipariş Verildi (Teslimat Yok)
                      </button>
                    </div>
                    
                    {/* Normal Statuslar */}
                    <div className="mt-2 pt-2 border-t border-gray-200">
                      <div className="px-3 py-1 text-xs font-semibold text-gray-500 ">Diğer Durumlar</div>
                      {uniqueStatuses.map(status => (
                        <button
                          key={status}
                          onClick={() => {
                            setStatusFilter(status)
                            setDeliveryStatusFilter('all')
                            setIsStatusDropdownOpen(false)
                          }}
                          className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 ${statusFilter === status && deliveryStatusFilter === 'all' ? 'bg-gray-100 font-medium' : ''}`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            
            <div className="text-xs font-medium text-black">Malzemeler</div>
            
            {/* Lokasyon - Dropdown Filter */}
            <div className="relative">
              <button
                data-dropdown-trigger
                onClick={() => setIsLocationDropdownOpen(!isLocationDropdownOpen)}
                className="flex items-center gap-1 text-xs font-medium text-black hover:text-gray-600 transition-colors"
              >
                Lokasyon
                <ChevronDown className="w-3 h-3" />
                {locationFilter !== 'all' && (
                  <span className="ml-1 w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                )}
              </button>
              {isLocationDropdownOpen && (
                <div data-dropdown className="absolute top-full left-0 mt-2 w-56 bg-white rounded-lg shadow-lg border border-gray-200 z-50 max-h-64 overflow-y-auto">
                  <div className="p-2">
                    <button
                      onClick={() => {
                        setLocationFilter('all')
                        setIsLocationDropdownOpen(false)
                      }}
                      className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 ${locationFilter === 'all' ? 'bg-gray-100 font-medium' : ''}`}
                    >
                      Tümü
                    </button>
                    {uniqueLocations.map(location => (
                      <button
                        key={location.id}
                        onClick={() => {
                          setLocationFilter(location.id)
                          setIsLocationDropdownOpen(false)
                        }}
                        className={`w-full text-left px-3 py-2 rounded-md text-sm hover:bg-gray-100 ${locationFilter === location.id ? 'bg-gray-100 font-medium' : ''}`}
                      >
                        {location.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            
            <div className="text-xs font-medium text-black">Talep Eden</div>
            <div className="text-xs font-medium text-black">Oluşturma Tarihi</div>
            <div className="text-xs font-medium text-black">Talep No</div>
            <div className="text-xs font-medium text-black text-right">İşlemler</div>
          </div>

          {/* Satırlar */}
          <div className="space-y-2">
            {isLoading ? (
              <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center">
                <Loading size="md" text="Yükleniyor..." />
              </div>
            ) : error ? (
              <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center text-red-600">
                <div className="flex flex-col items-center gap-2">
                  <AlertTriangle className="w-8 h-8 text-red-500/80" />
                  <span>Veriler yüklenirken hata oluştu</span>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => refreshData()}
                    className="mt-2"
                  >
                    Tekrar Dene
                  </Button>
                </div>
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center text-gray-500">
                <div className="flex flex-col items-center gap-2">
                  <Package className="w-8 h-8 text-gray-300" />
                  <span>
                    {searchTerm.trim() || statusFilter !== 'all' || locationFilter !== 'all' || onlyMineFilter
                      ? onlyMineFilter && !searchTerm.trim() && statusFilter === 'all' && locationFilter === 'all'
                        ? 'Henüz oluşturduğunuz bir talep bulunamadı'
                        : 'Aramanıza uygun talep bulunamadı'
                      : 'Henüz talep bulunamadı'
                    }
                  </span>
                </div>
              </div>
            ) : (
              filteredRequests.map((request, index) => {
                // Purchasing officer için "depoda mevcut değil" statusunda tıklanamaz
                const isClickable = (request.status !== 'draft' && request.status !== 'cancelled' && request.status !== 'rejected') &&
                                   !(userRole === 'purchasing_officer' && request.status === 'depoda mevcut değil')
                const materialNames = displayMaterialNames(request)
                const overflowNames = materialNames.slice(2)
                const materialsExpanded = !!expandedMaterialRows[request.id]
                
                return (
                <div 
                  key={request.id}
                  className={`bg-white rounded-3xl border border-gray-200 p-4 transition-all duration-200 relative ${
          isClickable
                      ? 'cursor-pointer hover:border-gray-300 hover:shadow-md' 
                      : userRole === 'purchasing_officer' && request.status === 'depoda mevcut değil'
                      ? 'cursor-not-allowed opacity-75'
                      : 'cursor-default'
                  }`}
                  onClick={() => handleRequestClick(request)}
                >
                  {/* Desktop Layout */}
                  <div className="hidden md:grid gap-4 items-center" style={{gridTemplateColumns: '1fr 2fr 1.5fr 1.5fr 1.2fr 1fr 200px'}}>
                    {/* Durum */}
                    <div className="flex flex-col gap-1">
                      {request.status === 'sipariş verildi' && (() => {
                        const deliveryStatus = calculateMaterialDeliveryStatus(request)
                        if (deliveryStatus) {
                          // Teslimat durumu badge'i varsa sadece onu göster
                          return (
                            <Badge 
                              className={`${deliveryStatus.className} border-0 ${deliveryStatus.rounded || 'rounded-full'} text-xs font-medium px-2 py-1`}
                              style={deliveryStatus.style}
                            >
                              {deliveryStatus.label}
                            </Badge>
                          )
                        }
                        // Teslimat durumu yoksa normal status badge'i göster
                        return getStatusBadge(request.status, request.notifications, request.site_id)
                      })()}
                      {request.status !== 'sipariş verildi' && getStatusBadge(request.status, request.notifications, request.site_id)}
                      {renderDeliveryCountdown(request)}
                    </div>

                    {/* Malzemeler */}
                    <RequestMaterialsCell
                      names={materialNames}
                      expanded={materialsExpanded}
                      onToggle={(event) => toggleMaterialRow(request.id, event)}
                    />
                    
                    {/* Lokasyon */}
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-gray-100 rounded-2xl">
                          <Building2 className="w-3 h-3 text-gray-600" />
                        </div>
                        <div>
                          <div className="font-medium text-sm text-gray-800">
                            {request.sites?.[0]?.name || request.site_name || 'Atanmamış'}
                          </div>
                          {request.site_id && (
                            <div className="text-xs text-gray-500">
                              ID: {request.site_id.slice(0, 8)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    {/* Talep Eden */}
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-blue-100 rounded-2xl">
                          <User className="w-3 h-3 text-blue-600" />
                        </div>
                        <div>
                          <div className="font-medium text-sm text-gray-800">
                            {request.profiles?.full_name || 'Kullanıcı bulunamadı'}
                          </div>
                          {request.profiles?.email && (
                            <div className="text-xs text-gray-500">
                              {request.profiles.email}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    {/* Oluşturma Tarihi */}
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-gray-100 rounded-2xl">
                          <Calendar className="w-3 h-3 text-black" />
                        </div>
                        <div className="text-sm">
                          <div className="font-medium text-gray-800">{formatDate(request.created_at)}</div>
                        </div>
                      </div>
                    </div>
                    
                    {/* Talep No */}
                    <div>
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-gray-100 rounded-2xl">
                          <FileText className="w-4 h-4 text-black" />
                        </div>
                        <span className="font-semibold text-gray-800">{request.request_number}</span>
                        {/* Siparişi verilmemiş malzeme uyarısı - sadece purchasing_officer için */}
                        {userRole === 'purchasing_officer' && Number(request.unordered_materials_count) > 0 ? (
                          <Badge 
                            variant="outline" 
                            className="bg-red-600 text-white border-0 rounded-full text-xs font-bold px-2 py-0.5 animate-pulse"
                            title={`${request.unordered_materials_count} malzemenin siparişi verilmedi!`}
                          >
                            {request.unordered_materials_count}
                          </Badge>
                        ) : null}
                        {/* Teslim alınmamış sipariş uyarısı - santiye_depo ve santiye_depo_yonetici için */}
                        {(userRole === 'santiye_depo' || userRole === 'santiye_depo_siparis' || userRole === 'santiye_depo_yonetici' || userRole === 'site_manager') && Number(request.overdue_deliveries_count) > 0 ? (
                          <Badge 
                            variant="outline" 
                            className="bg-red-600 text-white border-0 rounded-full text-xs font-bold px-2 py-0.5 animate-pulse"
                            title={`${request.overdue_deliveries_count} siparişin teslim tarihi geçti!`}
                          >
                            {request.overdue_deliveries_count}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    
                    {/* Actions - Site Manager ve Santiye Depo Yöneticisi için özel buton + Kebab Menu */}
                    <div className="relative flex justify-center items-center gap-2">
                      {/* Site Manager ve Santiye Depo Yöneticisi için Satın Almaya Gönder / Onayla butonu */}
                      {showSendToPurchasingInRow(request) && (
                        <Button
                          onClick={(e) => handleSiteManagerApproval(request.id, e)}
                          disabled={approving === request.id}
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-1.5 rounded-lg whitespace-nowrap"
                        >
                          {approving === request.id ? (
                            <>
                              <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white mr-1.5"></div>
                              {request.status === 'onay_bekliyor' ? 'Onaylanıyor...' : 'Gönderiliyor...'}
                            </>
                          ) : (
                            <>
                              <Check className="h-3 w-3 mr-1.5" />
                              {request.status === 'onay_bekliyor'
                                ? 'Onayla'
                                : 'Satın Almaya Gönder'}
                            </>
                          )}
                        </Button>
                      )}
                      
                      {/* Kebab Menu */}
                      <Button
                        variant="ghost"
                        className="h-8 w-8 p-0 hover:bg-gray-100 relative z-10"
                        onClick={(e) => toggleDropdown(request.id, e)}
                      >
                        <MoreVertical className="h-4 w-4 text-gray-500" />
                      </Button>
                      
                      {openDropdownId === request.id && (
                        <div className="absolute right-0 top-8 w-48 bg-white border border-gray-200 rounded-md shadow-lg z-50 py-1">
                          {canDeleteRequest(request) ? (
                            <button
                              onClick={(e) => openDeleteModal(request, e)}
                              className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                            >
                              <Trash2 className="w-4 h-4" />
                              Kaldır
                            </button>
                          ) : (
                            <button
                              disabled
                              className="w-full text-left px-3 py-2 text-sm text-gray-400 cursor-not-allowed flex items-center gap-2"
                            >
                              <Trash2 className="w-4 h-4" />
                              Kaldır (İzin yok)
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Mobile Layout */}
                  <div className="md:hidden space-y-3">
                    {/* Header Row - Status & Title */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <RequestMaterialsCell
                          names={materialNames}
                          expanded={materialsExpanded}
                          onToggle={(event) => toggleMaterialRow(request.id, event)}
                        />
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <div className="flex flex-col gap-1">
                          {request.status === 'sipariş verildi' && (() => {
                            const deliveryStatus = calculateMaterialDeliveryStatus(request)
                            if (deliveryStatus) {
                              // Teslimat durumu badge'i varsa sadece onu göster
                              return (
                                <Badge 
                                  className={`${deliveryStatus.className} border-0 ${deliveryStatus.rounded || 'rounded-full'} text-xs font-medium px-2 py-1`}
                                  style={deliveryStatus.style}
                                >
                                  {deliveryStatus.label}
                                </Badge>
                              )
                            }
                            // Teslimat durumu yoksa normal status badge'i göster
                            return getStatusBadge(request.status, request.notifications, request.site_id)
                          })()}
                          {request.status !== 'sipariş verildi' && getStatusBadge(request.status, request.notifications, request.site_id)}
                          {renderDeliveryCountdown(request)}
                        </div>
                        
                        {/* Kebab Menu */}
                        <div className="relative">
                          <Button
                            variant="ghost"
                            className="h-8 w-8 p-0 hover:bg-gray-100 relative z-10"
                            onClick={(e) => toggleDropdown(request.id, e)}
                          >
                            <MoreVertical className="h-4 w-4 text-gray-500" />
                          </Button>
                          
                          {openDropdownId === request.id && (
                            <div className="absolute right-0 top-8 w-48 bg-white border border-gray-200 rounded-md shadow-lg z-50 py-1">
                              {canDeleteRequest(request) ? (
                                <button
                                  onClick={(e) => openDeleteModal(request, e)}
                                  className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                                >
                                  <Trash2 className="w-4 h-4" />
                                  Kaldır
                                </button>
                              ) : (
                                <button
                                  disabled
                                  className="w-full text-left px-3 py-2 text-sm text-gray-400 cursor-not-allowed flex items-center gap-2"
                                >
                                  <Trash2 className="w-4 h-4" />
                                  Kaldır (İzin yok)
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    {/* Site Manager: depo onayı veya IT onayı sonrası satın almaya gönder — Mobile */}
                    {showSendToPurchasingInRow(request) && (
                      <div className="pt-2">
                        <Button
                          onClick={(e) => handleSiteManagerApproval(request.id, e)}
                          disabled={approving === request.id}
                          size="sm"
                          className="w-full bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-5 rounded-xl"
                        >
                          {approving === request.id ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                              {request.status === 'onay_bekliyor' ? 'Onaylanıyor...' : 'Gönderiliyor...'}
                            </>
                          ) : (
                            <>
                              <Check className="h-4 w-4 mr-2" />
                              {request.status === 'onay_bekliyor' ? 'Onayla' : 'Satın Almaya Gönder'}
                            </>
                          )}
                        </Button>
                      </div>
                    )}

                    {/* Info Grid */}
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      {/* Lokasyon */}
                      <div>
                        <div className="text-xs text-gray-500 mb-1">Lokasyon</div>
                        <div className="flex items-center gap-2">
                          <div className="p-1 bg-gray-100 rounded-lg">
                            <Building2 className="w-3 h-3 text-gray-600" />
                          </div>
                          <span className="font-medium text-gray-800 text-xs">
                            {request.sites?.[0]?.name || request.site_name || 'Atanmamış'}
                          </span>
                        </div>
                      </div>

                      {/* Talep Eden */}
                      <div>
                        <div className="text-xs text-gray-500 mb-1">Talep Eden</div>
                        <div className="flex items-center gap-2">
                          <div className="p-1 bg-blue-100 rounded-lg">
                            <User className="w-3 h-3 text-blue-600" />
                          </div>
                          <span className="font-medium text-gray-800 text-xs">
                            {request.profiles?.full_name || 'Bilinmiyor'}
                          </span>
                        </div>
                      </div>

                      {/* Tarih */}
                      <div>
                        <div className="text-xs text-gray-500 mb-1">Tarih</div>
                        <div className="flex items-center gap-2">
                          <div className="p-1 bg-gray-100 rounded-lg">
                            <Calendar className="w-3 h-3 text-black" />
                          </div>
                          <span className="font-medium text-gray-800 text-xs">
                            {formatDate(request.created_at)}
                          </span>
                        </div>
                      </div>

                      {/* Talep No */}
                      <div>
                        <div className="text-xs text-gray-500 mb-1">Talep No</div>
                        <div className="flex items-center gap-2">
                          <div className="p-1 bg-gray-100 rounded-lg">
                            <FileText className="w-3 h-3 text-black" />
                          </div>
                          <span className="font-medium text-gray-800 text-xs">
                            {request.request_number}
                          </span>
                          {/* Siparişi verilmemiş malzeme uyarısı - sadece purchasing_officer için */}
                          {userRole === 'purchasing_officer' && Number(request.unordered_materials_count) > 0 ? (
                            <Badge 
                              variant="outline" 
                              className="bg-red-500 text-black border-0 rounded-full text-xs font-bold px-2 py-0.5 animate-pulse"
                              title={`${request.unordered_materials_count} malzemenin siparişi verilmedi!`}
                            >
                              {request.unordered_materials_count}
                            </Badge>
                          ) : null}
                          {/* Teslim alınmamış sipariş uyarısı - santiye_depo ve santiye_depo_yonetici için */}
                          {(userRole === 'santiye_depo' || userRole === 'santiye_depo_siparis' || userRole === 'santiye_depo_yonetici' || userRole === 'site_manager') && Number(request.overdue_deliveries_count) > 0 ? (
                            <Badge 
                              variant="outline" 
                              className="bg-red-500 text-black border-0 rounded-full text-xs font-bold px-2 py-0.5 animate-pulse"
                              title={`${request.overdue_deliveries_count} siparişin teslim tarihi geçti!`}
                            >
                              {request.overdue_deliveries_count}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                  {materialsExpanded && overflowNames.length > 0 && (
                    <div
                      className="mt-3 flex flex-wrap gap-2 border-t border-gray-100 pt-3"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {overflowNames.map((name, nameIndex) => (
                        <span
                          key={`${request.id}-extra-${nameIndex}`}
                          className="rounded-lg bg-gray-50 px-2.5 py-1 text-sm text-gray-800"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )})
            )}
          </div>
        </div>

        {/* Pagination */}
        {totalCount > pageSize && (
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-sm text-gray-600 order-2 sm:order-1">
              {filteredRequests.length} / {totalCount} kayıt - Sayfa {currentPage} / {Math.ceil(totalCount / pageSize)}
            </div>
            <div className="flex items-center gap-2 order-1 sm:order-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="rounded-xl"
              >
                Önceki
              </Button>
              
              {/* Sayfa numaraları */}
              <div className="flex items-center gap-1">
                {(() => {
                  const totalPages = Math.ceil(totalCount / pageSize)
                  const pages: (number | string)[] = []
                  
                  if (totalPages <= 7) {
                    // 7 veya daha az sayfa varsa hepsini göster
                    for (let i = 1; i <= totalPages; i++) {
                      pages.push(i)
                    }
                  } else {
                    // İlk sayfa her zaman göster
                    pages.push(1)
                    
                    if (currentPage <= 3) {
                      // Başta isek: 1, 2, 3, 4, 5, ..., son
                      for (let i = 2; i <= 5; i++) {
                        pages.push(i)
                      }
                      pages.push('...')
                      pages.push(totalPages)
                    } else if (currentPage >= totalPages - 2) {
                      // Sonda isek: 1, ..., son-4, son-3, son-2, son-1, son
                      pages.push('...')
                      for (let i = totalPages - 4; i <= totalPages; i++) {
                        pages.push(i)
                      }
                    } else {
                      // Ortada isek: 1, ..., current-1, current, current+1, ..., son
                      pages.push('...')
                      pages.push(currentPage - 1)
                      pages.push(currentPage)
                      pages.push(currentPage + 1)
                      pages.push('...')
                      pages.push(totalPages)
                    }
                  }
                  
                  return pages.map((page, index) => {
                    if (page === '...') {
                      return (
                        <span key={`ellipsis-${index}`} className="px-2 text-gray-400">
                          ...
                        </span>
                      )
                    }
                    
                    const pageNum = page as number
                    return (
                      <Button
                        key={pageNum}
                        variant={currentPage === pageNum ? "default" : "outline"}
                        size="sm"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`w-8 h-8 p-0 rounded-xl ${
             currentPage === pageNum 
                            ? 'bg-brand-green text-white' 
                            : 'border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        {pageNum}
                      </Button>
                    )
                  })
                })()}
              </div>
              
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(prev => Math.min(Math.ceil(totalCount / pageSize), prev + 1))}
                disabled={currentPage >= Math.ceil(totalCount / pageSize)}
                className="rounded-xl"
              >
                Sonraki
              </Button>
            </div>
          </div>
        )}
        
      </CardContent>

      {/* Delete Confirmation Modal */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent className="sm:max-w-md bg-white rounded-2xl border-0 shadow-xl">
          <DialogHeader className="text-center pb-2">
            <DialogTitle className="flex items-center justify-center gap-2 text-gray-800 text-lg font-medium">
              <Trash2 className="w-5 h-5 text-red-600" />
              Talebi Kaldır
            </DialogTitle>
            <DialogDescription className="text-gray-500 text-sm mt-2">
              Talep listeden kaldırılacak (gizlenecek). Veritabanından silinmez; kayıt arşivde kalır.
            </DialogDescription>
          </DialogHeader>
          
          {requestToDelete && (
            <div className="py-3">
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <div className="text-center">
                  <div className="text-sm text-gray-600 mb-1">Talep No</div>
                  <div className="font-medium text-gray-900">
                    {requestToDelete.request_number ? 
                      (() => {
                        const parts = requestToDelete.request_number.split('-')
                        if (parts.length >= 2) {
                          const lastPart = parts[parts.length - 1]
                          const secondLastPart = parts[parts.length - 2]
                          const lastTwoChars = secondLastPart.slice(-2)
                          return `${lastTwoChars}-${lastPart}`
                        }
                        return requestToDelete.request_number
                      })() :
                      `REQ-${requestToDelete.id.slice(-6)}`
                    }
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-sm text-gray-600 mb-1">Başlık</div>
                  <div className="font-medium text-gray-900 truncate">
                    {requestToDelete.title}
                  </div>
                </div>
              </div>
            </div>
          )}
          
          <DialogFooter className="flex flex-row gap-3 pt-2 sm:justify-stretch">
            <Button
              variant="outline"
              onClick={closeDeleteModal}
              disabled={isDeleting}
              className="flex-1 rounded-xl border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            >
              İptal
            </Button>
            <Button
              onClick={handleDeleteRequest}
              disabled={isDeleting}
              className="flex-1 rounded-xl border-0 bg-red-600 text-white hover:bg-red-700 hover:text-white focus-visible:ring-red-600 disabled:bg-red-400 disabled:text-white"
            >
              {isDeleting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                  Kaldırılıyor...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2 text-white" />
                  Kaldır
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delivery Confirmation Modal - Artık orders'a ihtiyaç yok, direkt order bilgisi geçiliyor */}
    </Card>
  )
}
