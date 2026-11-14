/**
 * Products Service
 * Ürün yönetimi için temiz ve optimize edilmiş Supabase sorguları
 */

import { format, subDays } from 'date-fns'
import { tr } from 'date-fns/locale'
import { createClient } from '@/lib/supabase/client'
import { ensureFreshSession } from '@/lib/auth/session'
import type { Database } from '@/types/database.types'

type Product = Database['public']['Tables']['products']['Row']
type ProductInsert = Database['public']['Tables']['products']['Insert']
type ProductUpdate = Database['public']['Tables']['products']['Update']
type Brand = Database['public']['Tables']['brands']['Row']
type ProductCategory = Database['public']['Tables']['product_categories']['Row']
type WarehouseStock = Database['public']['Tables']['warehouse_stock']['Row']

export type StatusFilter = 'all' | 'active' | 'inactive' | 'available'

export interface ProductFilters {
  search?: string
  brandId?: string
  siteId?: string
  /** Kısıtlı depo yetkisi: siteId yokken bu depolardaki ürünlerle sınırla */
  allowedWarehouseIds?: string[]
  categoryId?: string
  productType?: string
  isActive?: boolean
  statusFilter?: StatusFilter
  minPrice?: number
  maxPrice?: number
  /**
   * Kısıtlı depo kullanıcısı: listeye o depodaki aktif zimmet ürünleri de girer.
   * Tablodaki adet yöneticide fiziksel stok, görüntülemede zimmet miktarıdır.
   */
  useDepotZimmetQty?: boolean
  /** Seçilen zimmet sahibi. `user:`, `email:` veya `name:` anahtarı. */
  zimmetOwner?: string
  /** Operasyon: henüz hiçbir depoda stoğu olmayan ürünler de listelenir. */
  includeUnstockedCatalog?: boolean
}

export interface ZimmetOwnerOption {
  value: string
  label: string
  email: string | null
}

export interface ProductWithDetails extends Omit<Product, 'category'> {
  brand?: Brand | null
  category?: ProductCategory | null
  total_stock?: number
  /** Raftaki adet eksi aynı depodaki zimmet */
  available_stock?: number
  /** Depo id → aktif zimmet adedi */
  zimmet_by_warehouse?: Record<string, number>
  /** Sorumlu depodaki aktif zimmet adedi */
  depot_quantity?: number
  /** Ana depo / sanayi depoda zimmet düşülmüş boşta adet. Yalnızca tüm depoları gören listede. */
  main_depot_free_qty?: number
  /** Seçili depoda görünen adet: raf, raf sıfırsa o deponun aktif zimmeti. */
  site_shelf_qty?: number
  warehouse_stocks?: WarehouseStock[]
}

function productIdRows(rows: unknown): ProductWithDetails[] {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object' || !('id' in row)) return []
    const id = (row as { id: unknown }).id
    return typeof id === 'string' ? [{ id } as ProductWithDetails] : []
  })
}

type ScopedWarehouseStock = {
  warehouse_id?: string | null
  user_id?: string | null
  quantity?: number | string | null
}

/** Ana depo satırı: user_id boş. Zimmet sorumluluktur, bu satırın miktarını düşürmez. */
function isMainDepotStockRow(stock: ScopedWarehouseStock) {
  return stock.user_id == null || stock.user_id === undefined
}

function sumMainDepotQty(
  stocks: any[] | undefined,
  warehouseId?: string,
  allowedWarehouseIds?: string[]
): number {
  const allowed =
    allowedWarehouseIds && allowedWarehouseIds.length > 0
      ? new Set(allowedWarehouseIds)
      : null
  return (stocks || [])
    .filter((s: any) => {
      if (!isMainDepotStockRow(s)) return false
      if (warehouseId) return s.warehouse_id === warehouseId
      if (allowed) return s.warehouse_id && allowed.has(s.warehouse_id)
      return true
    })
    .reduce((sum: number, s: any) => sum + (parseFloat(s.quantity) || 0), 0)
}

function scopeWarehouseStocks<T extends ScopedWarehouseStock>(
  stocks: T[] | undefined,
  filters?: ProductFilters
): T[] {
  if (!stocks?.length) return []
  if (filters?.siteId) {
    return stocks.filter((s) => s.warehouse_id === filters.siteId)
  }
  if (filters?.allowedWarehouseIds?.length) {
    const allowed = new Set(filters.allowedWarehouseIds)
    return stocks.filter((s) => s.warehouse_id && allowed.has(s.warehouse_id))
  }
  return stocks
}

/**
 * Depoda hâlâ duran zimmet, stok satırına yazılmışsa tekrar eklenmez.
 * Eski kayıtlarda miktar sıfırlandıysa, o deponun zimmet adedi stoğa dahil edilir.
 */
function zimmetQtyMissingFromDepot(
  inventories: { quantity?: number | string | null; source_warehouse_id?: string | null; parent_inventory_id?: string | null }[] | null,
  stocks: any[] | undefined,
  filters?: ProductFilters
): number {
  const stockByWarehouse = new Map<string, number>()
  for (const stock of scopeWarehouseStocks(stocks, filters)) {
    if (!isMainDepotStockRow(stock) || !stock.warehouse_id) continue
    stockByWarehouse.set(
      stock.warehouse_id,
      (stockByWarehouse.get(stock.warehouse_id) || 0) + (Number(stock.quantity) || 0)
    )
  }

  let extra = 0
  for (const inv of inventories || []) {
    if (inv.parent_inventory_id) continue
    const qty = parseFloat(String(inv.quantity ?? 0)) || 0
    if (!(qty > 0)) continue
    const warehouseId = inv.source_warehouse_id || null
    if (filters?.siteId && warehouseId !== filters.siteId) continue
    if (
      !filters?.siteId &&
      filters?.allowedWarehouseIds?.length &&
      (!warehouseId || !filters.allowedWarehouseIds.includes(warehouseId))
    ) {
      continue
    }
    if (!warehouseId) {
      extra += qty
      continue
    }
    if ((stockByWarehouse.get(warehouseId) || 0) <= 0) extra += qty
  }
  return extra
}

/** Sorumlu depodaki aktif zimmet adedi. Eyüp'te 2 zimmet varsa sonuç 2'dir. */
function sumDepotZimmetQty(
  inventories: { quantity?: number | string | null; source_warehouse_id?: string | null; parent_inventory_id?: string | null }[] | null,
  filters?: ProductFilters
): number {
  if (!filters?.useDepotZimmetQty) return 0
  let total = 0
  for (const inv of inventories || []) {
    if (inv.parent_inventory_id) continue
    const qty = parseFloat(String(inv.quantity ?? 0)) || 0
    if (!(qty > 0)) continue
    const warehouseId = inv.source_warehouse_id || null
    if (filters.siteId) {
      if (warehouseId === filters.siteId) total += qty
      continue
    }
    if (
      filters.allowedWarehouseIds?.length &&
      warehouseId &&
      filters.allowedWarehouseIds.includes(warehouseId)
    ) {
      total += qty
    }
  }
  return total
}

function isDepotScopedList(filters?: ProductFilters) {
  return Boolean(filters?.useDepotZimmetQty) || Boolean(filters?.allowedWarehouseIds?.length)
}

/** Bu depoda stok satırı veya herhangi bir stok hareketi olan ürünler. Adet 0 olsa da kalır. */
async function productIdsTouchedInDepot(
  supabase: ReturnType<typeof createClient>,
  warehouseIds: string[]
): Promise<string[]> {
  const ids = warehouseIds.filter(Boolean)
  if (ids.length === 0) return []

  const fromStock = await pagedIds(async (from, to) => {
    let query = supabase.from('warehouse_stock').select('product_id')
    query = ids.length === 1 ? query.eq('warehouse_id', ids[0]) : query.in('warehouse_id', ids)
    const { data, error } = await query.range(from, to)
    if (error) {
      console.error('Depo stok satırları okunamadı:', error)
      return []
    }
    return (data || []).map((row) => row.product_id).filter(Boolean)
  })

  const fromMovements = await pagedIds(async (from, to) => {
    let query = supabase.from('stock_movements').select('product_id')
    query = ids.length === 1 ? query.eq('warehouse_id', ids[0]) : query.in('warehouse_id', ids)
    const { data, error } = await query.range(from, to)
    if (error) {
      console.error('Depo stok hareketleri okunamadı:', error)
      return []
    }
    return (data || []).map((row) => row.product_id).filter(Boolean)
  })

  return [...new Set([...fromStock, ...fromMovements])]
}

const ID_PAGE = 1000
const ID_PAGE_MAX = 20

async function pagedIds(
  fetchPage: (from: number, to: number) => Promise<string[]>
): Promise<string[]> {
  const ids: string[] = []
  for (let page = 0; page < ID_PAGE_MAX; page++) {
    const from = page * ID_PAGE
    const chunk = await fetchPage(from, from + ID_PAGE - 1)
    ids.push(...chunk)
    if (chunk.length < ID_PAGE) break
  }
  return ids
}

type PageResult<T> = { data: T[] | null; error: unknown; count?: number | null }

/**
 * PostgREST tek yanıtta en fazla 1000 satır döner.
 * İlk sayfa toplam sayıyı da getirir, kalan sayfalar paralel çekilir.
 */
async function fetchAllPages<T>(
  fetchPage: (from: number, to: number, withCount: boolean) => PromiseLike<PageResult<T>>
): Promise<T[]> {
  const first = await fetchPage(0, ID_PAGE - 1, true)
  if (first.error) throw first.error
  const rows = [...(first.data || [])]
  const total = Math.min(first.count ?? rows.length, ID_PAGE * ID_PAGE_MAX)
  if (rows.length < ID_PAGE || total <= ID_PAGE) return rows

  const rest = await Promise.all(
    Array.from({ length: Math.ceil(total / ID_PAGE) - 1 }, (_, index) => {
      const from = (index + 1) * ID_PAGE
      return fetchPage(from, from + ID_PAGE - 1, false)
    })
  )
  for (const page of rest) {
    if (page.error) throw page.error
    rows.push(...(page.data || []))
  }
  return rows
}

export interface DepotStockSummary {
  productCount: number
  totalQuantity: number
}

/** Depo kartları: raftaki (zimmet satırı olmayan) adedi sıfırdan büyük ürün sayısı ve toplam adet. */
export async function fetchDepotStockSummary(
  warehouseIds: string[]
): Promise<Record<string, DepotStockSummary>> {
  const ids = warehouseIds.filter(Boolean)
  if (ids.length === 0) return {}
  const supabase = createClient()

  const rows = await fetchAllPages<{ warehouse_id: string | null; product_id: string; quantity: number | null }>(
    (from, to, withCount) =>
      supabase
        .from('warehouse_stock')
        .select('warehouse_id, product_id, quantity', withCount ? { count: 'exact' } : undefined)
        .in('warehouse_id', ids)
        .is('user_id', null)
        .gt('quantity', 0)
        .order('id', { ascending: true })
        .range(from, to)
  )

  const products = new Map<string, Set<string>>()
  const summary: Record<string, DepotStockSummary> = {}
  for (const row of rows) {
    if (!row.warehouse_id) continue
    const current = summary[row.warehouse_id] || { productCount: 0, totalQuantity: 0 }
    current.totalQuantity += Number(row.quantity) || 0
    const seen = products.get(row.warehouse_id) || new Set<string>()
    seen.add(row.product_id)
    products.set(row.warehouse_id, seen)
    current.productCount = seen.size
    summary[row.warehouse_id] = current
  }
  return summary
}

/** Hiçbir depoda stok satırı olmayan ürünler. */
async function productIdsNeverStocked(
  supabase: ReturnType<typeof createClient>
): Promise<string[]> {
  const stocked = new Set(
    await pagedIds(async (from, to) => {
      const { data, error } = await supabase
        .from('warehouse_stock')
        .select('product_id')
        .range(from, to)
      if (error) {
        console.error('Stok satırları okunamadı:', error)
        return []
      }
      return (data || []).map((row) => row.product_id).filter(Boolean)
    })
  )

  return pagedIds(async (from, to) => {
    const { data, error } = await supabase
      .from('products')
      .select('id')
      .is('deleted_at', null)
      .range(from, to)
    if (error) {
      console.error('Stoksuz ürünler okunamadı:', error)
      return []
    }
    return (data || []).map((row) => row.id).filter((id): id is string => Boolean(id) && !stocked.has(id))
  })
}

/**
 * Deponun kendi listesi: bu depoda stoğu, zimmeti veya geçmiş işlemi olanlar.
 * 10 giriş + 10 çıkış sonrası adet 0 olsa da ürün görünür.
 */
async function productIdsInDepot(
  supabase: ReturnType<typeof createClient>,
  warehouseIds: string[],
  includeZimmet: boolean,
  includeUnstocked = false
): Promise<string[]> {
  const touchedIds = await productIdsTouchedInDepot(supabase, warehouseIds)
  const zimmetIds = includeZimmet ? await productIdsZimmettedAt(supabase, warehouseIds) : []
  const unstockedIds = includeUnstocked ? await productIdsNeverStocked(supabase) : []
  return [...new Set([...touchedIds, ...zimmetIds, ...unstockedIds])]
}

async function productIdsZimmettedAt(
  supabase: ReturnType<typeof createClient>,
  warehouseIds: string[]
): Promise<string[]> {
  const ids = warehouseIds.filter(Boolean)
  if (ids.length === 0) return []
  const { data, error } = await supabase
    .from('user_inventory')
    .select('product_id')
    .in('source_warehouse_id', ids)
    .eq('status', 'active')
    .gt('quantity', 0)
  if (error) {
    console.error('Depo zimmet ürünleri okunamadı:', error)
    return []
  }
  return [...new Set((data || []).map((row) => row.product_id).filter(Boolean))]
}

function scopedActiveInventory(
  supabase: ReturnType<typeof createClient>,
  warehouseIds: string[]
) {
  let query = supabase
    .from('user_inventory')
    .select('product_id')
    .eq('status', 'active')
    .gt('quantity', 0)
  if (warehouseIds.length === 1) query = query.eq('source_warehouse_id', warehouseIds[0])
  else if (warehouseIds.length > 1) query = query.in('source_warehouse_id', warehouseIds)
  return query
}

async function productIdsFromInventoryQuery(
  query: ReturnType<typeof scopedActiveInventory>
): Promise<string[]> {
  const { data, error } = await query.limit(3000)
  if (error) {
    console.error('Zimmet sahibi ürünleri okunamadı:', error)
    return []
  }
  return (data || []).map((row) => row.product_id).filter((id): id is string => Boolean(id))
}

/** Seçilen kişinin aktif zimmetindeki ürünler. */
async function productIdsForZimmetOwner(
  supabase: ReturnType<typeof createClient>,
  owner: string,
  warehouseIds?: string[]
): Promise<string[]> {
  const raw = owner.trim()
  if (!raw) return []
  const scope = (warehouseIds || []).filter(Boolean)
  const ids = new Set<string>()

  const add = async (query: ReturnType<typeof scopedActiveInventory>) => {
    for (const id of await productIdsFromInventoryQuery(query)) ids.add(id)
  }

  if (raw.startsWith('user:')) {
    const userId = raw.slice(5)
    if (!userId) return []
    await add(scopedActiveInventory(supabase, scope).eq('user_id', userId))
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', userId)
      .maybeSingle()
    const email = profile?.email?.trim()
    const name = profile?.full_name?.trim()
    if (email) await add(scopedActiveInventory(supabase, scope).ilike('owner_email', email))
    if (name) await add(scopedActiveInventory(supabase, scope).ilike('owner_name', name))
    return [...ids]
  }

  if (raw.startsWith('email:')) {
    const email = decodeURIComponent(raw.slice(6)).trim()
    if (!email) return []
    await add(scopedActiveInventory(supabase, scope).ilike('owner_email', email))
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .limit(5)
    const profileIds = (profiles || []).map((profile) => profile.id).filter(Boolean)
    if (profileIds.length > 0) {
      await add(scopedActiveInventory(supabase, scope).in('user_id', profileIds))
    }
    return [...ids]
  }

  if (raw.startsWith('name:')) {
    const name = decodeURIComponent(raw.slice(5)).trim()
    if (!name) return []
    await add(scopedActiveInventory(supabase, scope).ilike('owner_name', name))
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id')
      .ilike('full_name', name)
      .limit(5)
    const profileIds = (profiles || []).map((profile) => profile.id).filter(Boolean)
    if (profileIds.length > 0) {
      await add(scopedActiveInventory(supabase, scope).in('user_id', profileIds))
    }
    return [...ids]
  }

  const safe = sanitizeSearchTerm(raw)
  if (!safe) return []
  const pattern = `%${safe}%`
  await add(
    scopedActiveInventory(supabase, scope).or(
      `owner_name.ilike."${pattern}",owner_email.ilike."${pattern}"`
    )
  )
  return [...ids]
}

/** Aktif zimmeti olan kişiler. Dropdown bu listeyi gösterir. */
export async function fetchZimmetOwnerOptions(warehouseIds?: string[]): Promise<ZimmetOwnerOption[]> {
  const supabase = createClient()
  const scope = (warehouseIds || []).filter(Boolean)

  const rows = await fetchAllPages<{
    user_id: string | null
    owner_name: string | null
    owner_email: string | null
  }>((from, to, withCount) => {
    let query = supabase
      .from('user_inventory')
      .select('user_id, owner_name, owner_email', withCount ? { count: 'exact' } : undefined)
      .eq('status', 'active')
      .gt('quantity', 0)
    if (scope.length === 1) query = query.eq('source_warehouse_id', scope[0])
    else if (scope.length > 1) query = query.in('source_warehouse_id', scope)
    return query.order('id', { ascending: true }).range(from, to)
  })

  const missingProfileIds = [
    ...new Set(rows.filter((row) => row.user_id && !row.owner_name?.trim()).map((row) => row.user_id as string)),
  ]
  const profiles = new Map<string, { name: string; email: string | null }>()
  const profileChunks = await Promise.all(
    chunkIds(missingProfileIds, 100).map((chunk) =>
      supabase.from('profiles').select('id, full_name, email').in('id', chunk)
    )
  )
  for (const { data } of profileChunks) {
    for (const profile of data || []) {
      profiles.set(profile.id, {
        name: (profile.full_name || '').trim(),
        email: profile.email?.trim() || null,
      })
    }
  }

  const options = new Map<string, ZimmetOwnerOption>()
  for (const row of rows) {
    const profile = row.user_id ? profiles.get(row.user_id) : undefined
    const name = (row.owner_name || profile?.name || '').trim()
    const email = (row.owner_email || profile?.email || '').trim()
    let value = ''
    if (row.user_id) value = `user:${row.user_id}`
    else if (email) value = `email:${encodeURIComponent(email)}`
    else if (name) value = `name:${encodeURIComponent(name)}`
    if (!value) continue

    const current = options.get(value)
    const label = name || email || 'İsimsiz'
    if (!current || (current.label === 'İsimsiz' && label !== 'İsimsiz')) {
      options.set(value, { value, label, email: email || current?.email || null })
    }
  }

  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label, 'tr'))
}

function collectZimmetByWarehouse(
  inventories: { quantity?: number | string | null; source_warehouse_id?: string | null; parent_inventory_id?: string | null }[] | null
) {
  const zimmetByWarehouse = new Map<string, number>()
  for (const inv of inventories || []) {
    if (inv.parent_inventory_id) continue
    const qty = parseFloat(String(inv.quantity ?? 0)) || 0
    if (!(qty > 0)) continue
    const warehouseId = inv.source_warehouse_id || null
    if (!warehouseId) continue
    zimmetByWarehouse.set(warehouseId, (zimmetByWarehouse.get(warehouseId) || 0) + qty)
  }
  return zimmetByWarehouse
}

const ANA_DEPO_NAME_CANDIDATES = ['ana depo', 'sanayi depo']

function normalizeWarehouseName(name: string | null | undefined) {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function stockWarehouseName(stock: {
  warehouse?: { name?: string | null } | { name?: string | null }[] | null
  warehouses?: { name?: string | null } | null
}) {
  const warehouse = Array.isArray(stock.warehouse) ? stock.warehouse[0] : stock.warehouse
  return warehouse?.name || stock.warehouses?.name || ''
}

/** Ana depodaki raftan, aynı depodaki zimmet düşülür. Liste “Ana depo” kolonu buna bakar. */
function mainDepotFreeQty(
  stocks: (Parameters<typeof stockWarehouseName>[0] & {
    warehouse_id?: string | null
    user_id?: string | null
    quantity?: number | string | null
  })[] | undefined,
  zimmetByWarehouse: Map<string, number>
) {
  const shelf = (stocks || []).filter((stock) => stock.user_id == null || stock.user_id === undefined)
  for (const candidate of ANA_DEPO_NAME_CANDIDATES) {
    const match = shelf.filter((stock) => normalizeWarehouseName(stockWarehouseName(stock)) === candidate)
    if (match.length === 0) continue
    const raw = match.reduce((sum, stock) => sum + (Number(stock.quantity) || 0), 0)
    const warehouseIds = new Set(match.map((stock) => stock.warehouse_id).filter(Boolean))
    let assigned = 0
    for (const warehouseId of warehouseIds) {
      assigned += zimmetByWarehouse.get(warehouseId as string) || 0
    }
    return Math.max(0, raw - assigned)
  }
  return 0
}

/** Seçili deponun raftaki adedi. */
function siteShelfQty(
  stocks: { warehouse_id?: string | null; user_id?: string | null; quantity?: number | string | null }[] | undefined,
  siteId: string
) {
  return (stocks || [])
    .filter(
      (stock) =>
        stock.warehouse_id === siteId && (stock.user_id == null || stock.user_id === undefined)
    )
    .reduce((sum, stock) => sum + (Number(stock.quantity) || 0), 0)
}

/**
 * Ürün detayında görünen depo adedi.
 * Raf doluysa raf geçerlidir. Eski kayıtlarda raf sıfırlanıp adet zimmete yazıldıysa zimmet gösterilir.
 */
function siteVisibleQty(
  stocks: { warehouse_id?: string | null; user_id?: string | null; quantity?: number | string | null }[] | undefined,
  inventories: { quantity?: number | string | null; source_warehouse_id?: string | null; parent_inventory_id?: string | null }[] | null,
  siteId: string
) {
  const shelf = siteShelfQty(stocks, siteId)
  const zimmet = collectZimmetByWarehouse(inventories).get(siteId) || 0
  return Math.max(shelf, zimmet)
}

/** Raftaki adetten, aynı depodaki zimmet düşülür. 4 adetten 1’i zimmetliyse stokta 3 kalır. */
function availableStockQty(
  product: any,
  inventories: { quantity?: number | string | null; source_warehouse_id?: string | null; parent_inventory_id?: string | null }[] | null,
  filters?: ProductFilters
) {
  const shelfByWarehouse = new Map<string, number>()
  for (const stock of scopeWarehouseStocks(product.warehouse_stocks, filters)) {
    if (!isMainDepotStockRow(stock) || !stock.warehouse_id) continue
    const qty = Number(stock.quantity) || 0
    shelfByWarehouse.set(stock.warehouse_id, (shelfByWarehouse.get(stock.warehouse_id) || 0) + qty)
  }

  const zimmetByWarehouse = collectZimmetByWarehouse(inventories)

  let free = 0
  for (const [warehouseId, shelf] of shelfByWarehouse) {
    if (filters?.siteId && warehouseId !== filters.siteId) continue
    if (
      !filters?.siteId &&
      filters?.allowedWarehouseIds?.length &&
      !filters.allowedWarehouseIds.includes(warehouseId)
    ) {
      continue
    }
    free += Math.max(0, shelf - (zimmetByWarehouse.get(warehouseId) || 0))
  }
  return free
}
function totalStockForProductList(
  product: any,
  inventories: { quantity?: number | string | null; source_warehouse_id?: string | null; parent_inventory_id?: string | null }[] | null,
  filters?: ProductFilters
) {
  const scopedStocks = scopeWarehouseStocks(product.warehouse_stocks, filters)
  const warehouseScoped = sumMainDepotQty(
    scopedStocks,
    filters?.siteId,
    filters?.allowedWarehouseIds
  )
  if (filters?.statusFilter === 'available') {
    return warehouseScoped
  }
  return warehouseScoped + zimmetQtyMissingFromDepot(inventories, product.warehouse_stocks, filters)
}

const PRODUCT_LIST_SELECT = `
  *,
  brand:brands(*),
  category:product_categories(*),
  warehouse_stocks:warehouse_stock(
    *,
    warehouse:sites(id, name)
  )
`

function sanitizeSearchTerm(value: string) {
  return value.replace(/[%_,()"]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Türkçe ı/I/İ ve diğer karakterleri ASCII'ye katlar — tırmık ↔ TIRMIK */
function foldTurkishSearch(value: string) {
  return value
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/[şŞ]/g, 's')
    .replace(/[ğĞ]/g, 'g')
    .replace(/[üÜ]/g, 'u')
    .replace(/[öÖ]/g, 'o')
    .replace(/[çÇ]/g, 'c')
    .toLocaleLowerCase('en-US')
}

function productSearchOrFilter(term: string) {
  const variants = [...new Set([term, foldTurkishSearch(term)].filter(Boolean))]
  return variants
    .flatMap((value) => [`name.ilike."%${value}%"`, `sku.ilike."%${value}%"`])
    .join(',')
}

function emptyProductPage(page: number, totalCount = 0) {
  return {
    products: [] as ProductWithDetails[],
    totalCount,
    totalPages: Math.ceil(totalCount / 20),
    currentPage: page,
  }
}

const PRODUCT_IN_CHUNK = 80

function chunkIds(ids: string[], size = PRODUCT_IN_CHUNK) {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size))
  return chunks
}

function applyProductCatalogFilters<
  T extends { eq: Function; gte: Function; lte: Function; is: Function }
>(query: T, filters?: ProductFilters): T {
  let next = query
  // Silme talebi onaylanmış ürünler (soft delete) hiçbir listede/raporda gözükmez.
  next = next.is('deleted_at', null)
  if (filters?.brandId) next = next.eq('brand_id', filters.brandId)
  if (filters?.categoryId) next = next.eq('category_id', filters.categoryId)
  if (filters?.productType) next = next.eq('product_type', filters.productType)
  if (filters?.statusFilter === 'available') next = next.eq('is_active', true)
  else if (filters?.isActive !== undefined) next = next.eq('is_active', filters.isActive)
  if (filters?.minPrice !== undefined) next = next.gte('unit_price', filters.minPrice)
  if (filters?.maxPrice !== undefined) next = next.lte('unit_price', filters.maxPrice)
  return next
}

async function fetchWarehouseScopeProductPage(
  supabase: ReturnType<typeof createClient>,
  filters: ProductFilters | undefined,
  page: number,
  pageSize: number,
  idsOnly: boolean,
  searchTerm?: string
) {
  const warehouseIds = (filters?.siteId
    ? [filters.siteId]
    : filters?.allowedWarehouseIds || []
  ).filter(Boolean)
  if (warehouseIds.length === 0) return emptyProductPage(page)

  const search = sanitizeSearchTerm(searchTerm || filters?.search || '')
  const includeNever =
    Boolean(filters?.includeUnstockedCatalog) &&
    filters?.statusFilter !== 'available' &&
    !filters?.zimmetOwner?.trim()

  const { data, error } = await supabase.rpc('warehouse_scope_product_page', {
    p_warehouse_ids: warehouseIds,
    p_include_never_stocked: includeNever,
    p_search: search || null,
    p_is_active:
      filters?.statusFilter === 'available' ? true : filters?.isActive ?? null,
    p_brand_id: filters?.brandId || null,
    p_product_type: filters?.productType || null,
    p_offset: Math.max(0, (page - 1) * pageSize),
    p_limit: Math.max(1, pageSize),
  })

  if (error) {
    console.error('Depo ürün listesi okunamadı:', error)
    throw error
  }

  const rows = data || []
  const totalCount = Number(rows[0]?.total_count || 0)
  const pageIds = rows.map((row) => row.product_id).filter(Boolean)
  if (pageIds.length === 0) {
    return {
      products: [] as ProductWithDetails[],
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize) || 0,
      currentPage: page,
    }
  }

  if (idsOnly) {
    return {
      products: pageIds.map((id) => ({ id }) as ProductWithDetails),
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
      currentPage: page,
    }
  }

  const { data: products, error: productsError } = await supabase
    .from('products')
    .select(PRODUCT_LIST_SELECT)
    .in('id', pageIds)
    .is('deleted_at', null)
  if (productsError) {
    console.error('Ürün sayfası okunamadı:', productsError)
    throw productsError
  }

  const byId = new Map((products || []).map((row: { id: string }) => [row.id, row]))
  const ordered = pageIds.map((id) => byId.get(id)).filter(Boolean)
  const withTotals = await attachInventoryTotals(supabase, ordered, filters)
  return {
    products: withTotals as ProductWithDetails[],
    totalCount,
    totalPages: Math.ceil(totalCount / pageSize),
    currentPage: page,
  }
}

async function fetchProductsPageByIds(
  supabase: ReturnType<typeof createClient>,
  ids: string[],
  filters: ProductFilters | undefined,
  page: number,
  pageSize: number,
  idsOnly: boolean,
  searchTerm?: string
) {
  const uniqueIds = [...new Set(ids.filter(Boolean))]
  if (uniqueIds.length === 0) return emptyProductPage(page)

  const safe = searchTerm ? sanitizeSearchTerm(searchTerm) : ''
  const meta: { id: string; created_at: string | null }[] = []

  for (const chunk of chunkIds(uniqueIds)) {
    let query = supabase.from('products').select('id, created_at').in('id', chunk)
    query = applyProductCatalogFilters(query, filters)
    if (safe) query = query.or(productSearchOrFilter(safe))
    const { data, error } = await query
    if (error) {
      console.error('Ürün kimlikleri okunamadı:', error)
      throw error
    }
    meta.push(...((data || []) as { id: string; created_at: string | null }[]))
  }

  meta.sort((a, b) => {
    const left = a.created_at ? Date.parse(a.created_at) : 0
    const right = b.created_at ? Date.parse(b.created_at) : 0
    return right - left
  })

  const totalCount = meta.length
  const from = (page - 1) * pageSize
  const pageIds = meta.slice(from, from + pageSize).map((row) => row.id)
  if (pageIds.length === 0) {
    return {
      products: [] as ProductWithDetails[],
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
      currentPage: page,
    }
  }

  if (idsOnly) {
    return {
      products: pageIds.map((id) => ({ id }) as ProductWithDetails),
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
      currentPage: page,
    }
  }

  const { data, error } = await supabase
    .from('products')
    .select(PRODUCT_LIST_SELECT)
    .in('id', pageIds)
    .is('deleted_at', null)
  if (error) {
    console.error('Ürün sayfası okunamadı:', error)
    throw error
  }

  const byId = new Map((data || []).map((row: { id: string }) => [row.id, row]))
  const ordered = pageIds.map((id) => byId.get(id)).filter(Boolean)
  const products = await attachInventoryTotals(supabase, ordered, filters)
  return {
    products: products as ProductWithDetails[],
    totalCount,
    totalPages: Math.ceil(totalCount / pageSize),
    currentPage: page,
  }
}

async function attachInventoryTotals(
  supabase: ReturnType<typeof createClient>,
  products: any[],
  filters?: ProductFilters
) {
  if (products.length === 0) return []
  const ids = products.map((product) => product.id).filter(Boolean)
  const { data: inventories } = await supabase
    .from('user_inventory')
    .select('product_id, quantity, source_warehouse_id, parent_inventory_id')
    .in('product_id', ids)
    .eq('status', 'active')

  const byProduct = new Map<string, NonNullable<typeof inventories>>()
  for (const row of inventories || []) {
    if (!row.product_id) continue
    const list = byProduct.get(row.product_id) || []
    list.push(row)
    byProduct.set(row.product_id, list)
  }

  return products.map((product) => {
    const productInventories = byProduct.get(product.id) || []
    const zimmetByWarehouse = collectZimmetByWarehouse(productInventories)
    const seesAllWarehouses = !filters?.allowedWarehouseIds?.length && !filters?.useDepotZimmetQty
    return {
      ...product,
      warehouse_stocks: scopeWarehouseStocks(product.warehouse_stocks, filters),
      total_stock: totalStockForProductList(product, productInventories, filters),
      available_stock: availableStockQty(product, productInventories, filters),
      zimmet_by_warehouse: Object.fromEntries(zimmetByWarehouse),
      depot_quantity: sumDepotZimmetQty(productInventories, filters),
      ...(seesAllWarehouses
        ? { main_depot_free_qty: mainDepotFreeQty(product.warehouse_stocks, zimmetByWarehouse) }
        : {}),
      ...(filters?.siteId
        ? {
            site_shelf_qty: siteVisibleQty(
              product.warehouse_stocks,
              productInventories,
              filters.siteId
            ),
          }
        : {}),
    }
  })
}

/**
 * Ad veya SKU araması tek sorguda, sayfa boyutunda döner.
 * Eşleşen tüm kimlikleri çekip sonra filtrelemek yerine veritabanı sınırlar.
 */
async function fetchProductsByTextSearch(
  supabase: ReturnType<typeof createClient>,
  filters: ProductFilters | undefined,
  searchTerm: string,
  page: number,
  pageSize: number,
  idsOnly = false
) {
  const safe = sanitizeSearchTerm(searchTerm)
  if (!safe) return emptyProductPage(page)

  const orParts = productSearchOrFilter(safe)

  const warehouseIds = filters?.siteId
    ? [filters.siteId]
    : filters?.allowedWarehouseIds || []

  if (isDepotScopedList(filters) && !filters?.zimmetOwner?.trim()) {
    return fetchWarehouseScopeProductPage(
      supabase,
      filters,
      page,
      pageSize,
      idsOnly,
      searchTerm
    )
  }

  const constrainStock =
    !filters?.zimmetOwner?.trim() &&
    (warehouseIds.length > 0 || filters?.statusFilter === 'available')
  const select = idsOnly
    ? constrainStock
      ? 'id, warehouse_stocks:warehouse_stock!inner(warehouse_id)'
      : 'id'
    : constrainStock
      ? PRODUCT_LIST_SELECT.replace('warehouse_stock(', 'warehouse_stock!inner(')
      : PRODUCT_LIST_SELECT

  let query = supabase
    .from('products')
    .select(select, { count: 'exact' })
    .is('deleted_at', null)
    .or(orParts)
    .order('created_at', { ascending: false })

  if (warehouseIds.length === 1) {
    query = query.eq('warehouse_stocks.warehouse_id', warehouseIds[0])
  } else if (warehouseIds.length > 1) {
    query = query.in('warehouse_stocks.warehouse_id', warehouseIds)
  }

  if (filters?.statusFilter === 'available') {
    query = query.is('warehouse_stocks.user_id', null).gt('warehouse_stocks.quantity', 0)
  }

  if (filters?.zimmetOwner?.trim()) {
    const ownerIds = await productIdsForZimmetOwner(
      supabase,
      filters.zimmetOwner,
      warehouseIds
    )
    if (ownerIds.length === 0) return emptyProductPage(page)
    query = query.in('id', ownerIds)
  }

  if (filters?.brandId) query = query.eq('brand_id', filters.brandId)
  if (filters?.categoryId) query = query.eq('category_id', filters.categoryId)
  if (filters?.productType) query = query.eq('product_type', filters.productType)
  if (filters?.statusFilter === 'available') {
    query = query.eq('is_active', true)
  } else if (filters?.isActive !== undefined) {
    query = query.eq('is_active', filters.isActive)
  }
  if (filters?.minPrice !== undefined) query = query.gte('unit_price', filters.minPrice)
  if (filters?.maxPrice !== undefined) query = query.lte('unit_price', filters.maxPrice)

  const from = (page - 1) * pageSize
  const to = from + pageSize - 1
  const { data, error, count } = await query.range(from, to)

  if (error) {
    console.error('Ürün araması başarısız:', error)
    throw error
  }

  if (idsOnly) {
    return {
      products: productIdRows(data),
      totalCount: count || 0,
      totalPages: Math.ceil((count || 0) / pageSize),
      currentPage: page,
    }
  }

  const products = await attachInventoryTotals(supabase, data || [], filters)
  return {
    products: products as ProductWithDetails[],
    totalCount: count || 0,
    totalPages: Math.ceil((count || 0) / pageSize),
    currentPage: page,
  }
}

/**
 * Ürünleri listele (filtreleme ve pagination ile)
 */
export async function fetchProducts(
  filters?: ProductFilters,
  page = 1,
  pageSize = 20,
  idsOnly = false
) {
  const supabase = createClient()
  const searchTerm = filters?.search?.trim()

  // Depoya bağlı kullanıcı henüz depo seçmeden tüm kataloğu görmesin.
  if (
    filters?.useDepotZimmetQty &&
    !filters.siteId &&
    Array.isArray(filters.allowedWarehouseIds) &&
    filters.allowedWarehouseIds.length === 0
  ) {
    return { products: [], totalCount: 0, totalPages: 0, currentPage: page }
  }
  
  if (
    isDepotScopedList(filters) &&
    !filters?.zimmetOwner?.trim() &&
    filters?.statusFilter !== 'available'
  ) {
    return fetchWarehouseScopeProductPage(
      supabase,
      filters,
      page,
      pageSize,
      idsOnly,
      searchTerm
    )
  }

  if (searchTerm) {
    return fetchProductsByTextSearch(supabase, filters, searchTerm, page, pageSize, idsOnly)
  }

  let ownerProductIds: string[] | null = null
  if (filters?.zimmetOwner?.trim()) {
    ownerProductIds = await productIdsForZimmetOwner(
      supabase,
      filters.zimmetOwner,
      filters.siteId ? [filters.siteId] : filters.allowedWarehouseIds
    )
    if (ownerProductIds.length === 0) {
      return { products: [], totalCount: 0, totalPages: 0, currentPage: page }
    }
  }

  // Kişi filtresi varsa liste yalnızca o zimmetten gelir. Depo kapsamı sorguya zaten uygulanır.
  let siteProductIds: string[] | null = null
  if (ownerProductIds) {
    siteProductIds = ownerProductIds
  } else if (filters?.siteId && isDepotScopedList(filters)) {
    siteProductIds = await productIdsInDepot(
      supabase,
      [filters.siteId],
      Boolean(filters.useDepotZimmetQty),
      Boolean(filters.includeUnstockedCatalog) && filters.statusFilter !== 'available'
    )
    if (siteProductIds.length === 0) {
      return { products: [], totalCount: 0, totalPages: 0 }
    }
  } else if (filters?.siteId) {
    const { data: stockProducts } = await supabase
      .from('warehouse_stock')
      .select('product_id')
      .eq('warehouse_id', filters.siteId)

    siteProductIds = stockProducts?.map((s) => s.product_id) || []
    if (siteProductIds.length === 0) {
      return { products: [], totalCount: 0, totalPages: 0 }
    }
  } else if (filters?.allowedWarehouseIds?.length) {
    siteProductIds = await productIdsInDepot(
      supabase,
      filters.allowedWarehouseIds,
      Boolean(filters.useDepotZimmetQty),
      Boolean(filters.includeUnstockedCatalog) && filters.statusFilter !== 'available'
    )
    if (siteProductIds.length === 0) {
      return { products: [], totalCount: 0, totalPages: 0 }
    }
  }
  
  // "Mevcut Olanlar": depoda fiziksel miktarı olan ürünler (zimmet depodan düşülmez)
  let availableProductIds: string[] | null = null
  if (filters?.statusFilter === 'available') {
    let stockQuery = supabase
      .from('warehouse_stock')
      .select('product_id')
      .is('user_id', null)
      .gt('quantity', 0)

    if (filters?.siteId) {
      stockQuery = stockQuery.eq('warehouse_id', filters.siteId)
    } else if (filters?.allowedWarehouseIds?.length) {
      stockQuery = stockQuery.in('warehouse_id', filters.allowedWarehouseIds)
    }

    const { data: stockData } = await stockQuery

    if (!stockData || stockData.length === 0) {
      return { products: [], totalCount: 0, totalPages: 0 }
    }

    availableProductIds = [...new Set(stockData.map((s) => s.product_id))]

    console.log('🏷️ Mevcut Olanlar filtresi:', {
      serbest_urun_sayisi: availableProductIds.length,
    })

    if (siteProductIds) {
      siteProductIds = siteProductIds.filter((id) => availableProductIds!.includes(id))
    } else {
      siteProductIds = availableProductIds
    }

    if (siteProductIds.length === 0) {
      return { products: [], totalCount: 0, totalPages: 0 }
    }
  }

  if (siteProductIds) {
    return fetchProductsPageByIds(
      supabase,
      siteProductIds,
      filters,
      page,
      pageSize,
      idsOnly
    )
  }

  let query = supabase
    .from('products')
    .select(
      idsOnly
        ? 'id'
        : `
      *,
      brand:brands(*),
      category:product_categories(*),
      warehouse_stocks:warehouse_stock(
        *,
        warehouse:sites(id, name)
      )
    `,
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })

  query = applyProductCatalogFilters(query, filters)

  // Pagination
  const from = (page - 1) * pageSize
  const to = from + pageSize - 1
  query = query.range(from, to)

  const { data, error, count } = await query

  if (error) {
    console.error('Products fetch error:', error)
    throw error
  }

  if (idsOnly) {
    return {
      products: productIdRows(data),
      totalCount: count || 0,
      totalPages: Math.ceil((count || 0) / pageSize),
      currentPage: page,
    }
  }

  const productsWithStock = await attachInventoryTotals(supabase, data || [], filters)

  return {
    products: productsWithStock as ProductWithDetails[],
    totalCount: count || 0,
    totalPages: Math.ceil((count || 0) / pageSize),
    currentPage: page,
  }
}

/** Filtreye uyan tüm ürün kimlikleri. Sayfa sınırı yoktur. */
export async function fetchAllFilteredProductIds(filters?: ProductFilters): Promise<string[]> {
  const ids: string[] = []
  const pageSize = 500
  for (let page = 1; page <= 20; page += 1) {
    const result = await fetchProducts(filters, page, pageSize, true)
    for (const product of result.products) {
      if (product.id) ids.push(product.id)
    }
    if (page >= result.totalPages || result.products.length === 0) break
  }
  return [...new Set(ids)]
}

/**
 * Tek bir ürünü ID ile getir (tüm detaylarıyla)
 */
export async function fetchProductById(id: string): Promise<ProductWithDetails | null> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('products')
    .select(`
      *,
      brand:brands(*),
      category:product_categories(*),
      warehouse_stocks:warehouse_stock(
        *,
        warehouse:sites(id, name)
      )
    `)
    .eq('id', id)
    .single()

  if (error) {
    console.error('Product fetch by ID error:', error)
    throw error
  }

  const { data: inventories } = await supabase
    .from('user_inventory')
    .select('quantity, source_warehouse_id, parent_inventory_id')
    .eq('product_id', id)
    .eq('status', 'active')

  const totalStock = totalStockForProductList(data, inventories)
  const availableStock = availableStockQty(data, inventories)
  const zimmetByWarehouse = Object.fromEntries(collectZimmetByWarehouse(inventories))

  return {
    ...data,
    total_stock: totalStock,
    available_stock: availableStock,
    zimmet_by_warehouse: zimmetByWarehouse,
  } as ProductWithDetails
}

/**
 * Yeni ürün oluştur
 */
export async function createProduct(product: ProductInsert): Promise<Product> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('products')
    .insert(product)
    .select()
    .single()

  if (error) {
    console.error('Product create error:', error)
    throw error
  }

  return data as Product
}

/**
 * Ürün güncelle
 */
export async function updateProduct(
  id: string,
  updates: ProductUpdate
): Promise<Product> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('products')
    .update(updates)
    .eq('id', id)
    .select()
    .single()

  if (error) {
    console.error('Product update error:', error)
    throw error
  }

  return data as Product
}

/**
 * Ürün sil (soft delete)
 */
export async function deleteProduct(id: string, hardDelete = false): Promise<void> {
  const supabase = createClient()

  if (hardDelete) {
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Product hard delete error:', error)
      throw error
    }
  } else {
    const { error } = await supabase
      .from('products')
      .update({ is_active: false })
      .eq('id', id)

    if (error) {
      console.error('Product soft delete error:', error)
      throw error
    }
  }
}

// ============================================================
// Ürün silme talebi (operate talep eder → manage onaylar/reddeder)
// ============================================================

export type ProductDeletionRequestStatus = 'pending' | 'approved' | 'rejected'

export interface ProductDeletionRequest {
  id: string
  product_id: string
  warehouse_id: string | null
  requested_by: string
  reason: string
  status: ProductDeletionRequestStatus
  resolved_by: string | null
  resolved_at: string | null
  resolution_note: string | null
  created_at: string
  requester?: { full_name: string | null; email: string | null } | null
}

/**
 * Operate yetkili kullanıcı bir ürün için silme talebi oluşturur.
 * Manage yetkili kullanıcılara otomatik bildirim gider (DB trigger'ları gibi RPC içinde).
 */
export async function requestProductDeletion(
  productId: string,
  warehouseId: string | null,
  reason: string
): Promise<ProductDeletionRequest> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('request_product_deletion', {
    p_product_id: productId,
    p_warehouse_id: warehouseId,
    p_reason: reason,
  })
  if (error) {
    console.error('Ürün silme talebi oluşturulamadı:', error)
    throw error
  }
  return data as unknown as ProductDeletionRequest
}

/** Bir ürün için bekleyen (pending) silme talebini getirir, yoksa null döner. */
export async function fetchPendingProductDeletionRequest(
  productId: string
): Promise<ProductDeletionRequest | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('product_deletion_requests')
    .select('*, requester:profiles!product_deletion_requests_requested_by_fkey(full_name, email)')
    .eq('product_id', productId)
    .eq('status', 'pending')
    .maybeSingle()
  if (error) {
    console.error('Silme talebi okunamadı:', error)
    throw error
  }
  return (data as unknown as ProductDeletionRequest) || null
}

/** Verilen ürün id'lerinden hangilerinin bekleyen silme talebi olduğunu döner. */
export async function fetchPendingProductDeletionProductIds(
  productIds: string[]
): Promise<Set<string>> {
  const uniqueIds = [...new Set(productIds.filter(Boolean))]
  if (uniqueIds.length === 0) return new Set()

  const supabase = createClient()
  const result = new Set<string>()
  for (const chunk of chunkIds(uniqueIds)) {
    const { data, error } = await supabase
      .from('product_deletion_requests')
      .select('product_id')
      .eq('status', 'pending')
      .in('product_id', chunk)
    if (error) {
      console.error('Bekleyen silme talepleri okunamadı:', error)
      throw error
    }
    for (const row of data || []) result.add((row as { product_id: string }).product_id)
  }
  return result
}

export interface ProductDeletionRequestWithProduct extends ProductDeletionRequest {
  product?: { id: string; name: string; images: string[] | null } | null
}

/**
 * Manage yetkili kullanıcı için tüm bekleyen silme taleplerini (ürün bilgisiyle) getirir.
 * `allowedWarehouseIds` null ise (manage-all) tüm talepler döner; aksi halde yalnızca
 * depo bağımsız (warehouse_id null) veya kullanıcının gerçekten yönettiği depolara ait
 * talepler döner — onay/red RPC'lerindeki yetki kontrolüyle aynı mantık.
 */
export async function fetchAllPendingProductDeletionRequests(
  allowedWarehouseIds: string[] | null
): Promise<ProductDeletionRequestWithProduct[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('product_deletion_requests')
    .select(
      '*, requester:profiles!product_deletion_requests_requested_by_fkey(full_name, email), product:products(id, name, images)'
    )
    .eq('status', 'pending')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Bekleyen silme talepleri (toplu) okunamadı:', error)
    throw error
  }

  const rows = (data as unknown as ProductDeletionRequestWithProduct[]) || []
  if (allowedWarehouseIds === null) return rows

  const allowed = new Set(allowedWarehouseIds)
  return rows.filter((row) => row.warehouse_id === null || allowed.has(row.warehouse_id))
}

/** Manage yetkili kullanıcı talebi onaylar: ürün soft-delete olur (deleted_at), DB'den silinmez. */
export async function approveProductDeletionRequest(
  requestId: string,
  note?: string
): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.rpc('approve_product_deletion_request', {
    p_request_id: requestId,
    p_note: note || null,
  })
  if (error) {
    console.error('Silme talebi onaylanamadı:', error)
    throw error
  }
}

/** Manage yetkili kullanıcı talebi reddeder; ürün etkilenmez. */
export async function rejectProductDeletionRequest(
  requestId: string,
  note?: string
): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.rpc('reject_product_deletion_request', {
    p_request_id: requestId,
    p_note: note || null,
  })
  if (error) {
    console.error('Silme talebi reddedilemedi:', error)
    throw error
  }
}

function asImageUrlList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

/** Ürün görsellerini kaydet (operate / depo yönetici dahil). */
export async function saveProductImages(productId: string, images: string[]): Promise<string[]> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('save_product_images', {
    p_product_id: productId,
    p_images: images,
  })

  if (error) {
    console.error('Product images save error:', error)
    throw error
  }

  return asImageUrlList(data)
}

/**
 * Ürün görseli upload et
 */
export async function uploadProductImage(
  file: File,
  productId: string
): Promise<string> {
  const supabase = createClient()

  const fileExt = file.name.split('.').pop()
  const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`
  const filePath = `product-images/${productId}/${fileName}`

  const { error: uploadError } = await supabase.storage
    .from('satinalma')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
    })

  if (uploadError) {
    console.error('Product image upload error:', uploadError)
    throw uploadError
  }

  const { data: { publicUrl } } = supabase.storage
    .from('satinalma')
    .getPublicUrl(filePath)

  return publicUrl
}

/**
 * Ürün görsellerini toplu upload et
 */
export async function uploadProductImages(
  files: File[],
  productId: string
): Promise<string[]> {
  const uploadPromises = files.map(file => uploadProductImage(file, productId))
  return await Promise.all(uploadPromises)
}

/**
 * Ürün görselini sil
 */
export async function deleteProductImage(imageUrl: string): Promise<void> {
  const supabase = createClient()

  // URL'den path'i çıkar
  const path = imageUrl.split('/satinalma/')[1]
  if (!path) return

  const { error } = await supabase.storage
    .from('satinalma')
    .remove([path])

  if (error) {
    console.error('Product image delete error:', error)
    throw error
  }
}

/**
 * Kategoriye göre bir sonraki stok kodunu oluştur
 */
export async function generateNextSKU(categoryId: string): Promise<string> {
  const supabase = createClient()

  // Kategorideki tüm ürünlerin SKU'larını al
  const { data: products, error } = await supabase
    .from('products')
    .select('sku')
    .eq('category_id', categoryId)
    .not('sku', 'is', null)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('SKU fetch error:', error)
    throw error
  }

  // Eğer kategoride hiç ürün yoksa, başlangıç SKU'su oluştur
  if (!products || products.length === 0) {
    return '6500000001'
  }

  // Sadece sayısal SKU'ları filtrele ve en yüksek olanı bul
  const numericSKUs = products
    .map(p => p.sku)
    .filter(sku => sku && /^\d+$/.test(sku.trim())) // Sadece rakamlardan oluşan SKU'lar
    .map(sku => parseInt(sku, 10))
    .filter(num => !isNaN(num))
    .sort((a, b) => b - a) // Büyükten küçüğe sırala

  // En yüksek sayısal SKU'yu bul
  let nextNumber: number
  if (numericSKUs.length > 0) {
    nextNumber = numericSKUs[0] + 1
  } else {
    // Hiç sayısal SKU yoksa, başlangıç değeri
    nextNumber = 6500000001
  }

  // 10 haneli formatta döndür
  return nextNumber.toString().padStart(10, '0')
}

/**
 * Ürün istatistikleri getir
 */
export async function fetchProductStats(siteId?: string) {
  const supabase = createClient()

  // Site filtresine göre ürün ID'lerini al
  let productIds: string[] | undefined = undefined
  if (siteId) {
    const { data: stockProducts } = await supabase
      .from('warehouse_stock')
      .select('product_id')
      .eq('warehouse_id', siteId)
    
    productIds = stockProducts?.map(s => s.product_id) || []
    
    // Site'da hiç ürün yoksa boş istatistik dön
    if (productIds.length === 0) {
      return {
        totalProducts: 0,
        lowStockCount: 0,
        totalValue: 0,
        topProducts: [],
      }
    }
  }

  // Toplam ürün sayısı
  let productCountQuery = supabase
    .from('products')
    .select('*', { count: 'exact', head: true })
    .eq('is_active', true)
    .is('deleted_at', null)
  
  if (productIds) {
    productCountQuery = productCountQuery.in('id', productIds)
  }
  
  const { count: totalProducts } = await productCountQuery

  // Düşük stoklu ürünler
  let lowStockQuery = supabase
    .from('warehouse_stock')
    .select('product_id, quantity, min_stock_level')
  
  if (siteId) {
    lowStockQuery = lowStockQuery.eq('warehouse_id', siteId)
  }
  
  const { data: allStocks } = await lowStockQuery
  const lowStockProducts = allStocks?.filter((stock: any) => {
    const minLevel = stock.min_stock_level || 10
    return stock.quantity < minLevel
  }) || []

  // Toplam stok değeri
  let productsQuery = supabase
    .from('products')
    .select('id, unit_price, warehouse_stock(quantity, warehouse_id)')
    .eq('is_active', true)
    .is('deleted_at', null)
  
  if (productIds) {
    productsQuery = productsQuery.in('id', productIds)
  }
  
  const { data: products } = await productsQuery

  let totalValue = 0
  if (products) {
    products.forEach((product: any) => {
      const price = parseFloat(product.unit_price || 0)
      let stocks = product.warehouse_stock || []
      
      // Eğer siteId varsa sadece o site'nin stoklarını hesapla
      if (siteId) {
        stocks = stocks.filter((s: any) => s.warehouse_id === siteId)
      }
      
      const totalQuantity = stocks.reduce(
        (sum: number, stock: any) => sum + parseFloat(stock.quantity || 0),
        0
      )
      totalValue += price * totalQuantity
    })
  }

  // En çok stoklu 100 ürün
  let topProductsQuery = supabase
    .from('products')
    .select('id, name, warehouse_stock(quantity, warehouse_id)')
    .eq('is_active', true)
    .is('deleted_at', null)
  
  if (productIds) {
    topProductsQuery = topProductsQuery.in('id', productIds)
  }
  
  const { data: allProducts } = await topProductsQuery
  
  // Her ürün için toplam stok hesapla
  const productsWithStock = (allProducts || []).map((product: any) => {
    let stocks = product.warehouse_stock || []
    
    // Eğer siteId varsa sadece o site'nin stoklarını hesapla
    if (siteId) {
      stocks = stocks.filter((s: any) => s.warehouse_id === siteId)
    }
    
    const totalStock = stocks.reduce(
      (sum: number, stock: any) => sum + parseFloat(stock.quantity || 0),
      0
    )
    
    return {
      name: product.name,
      count: Math.round(totalStock)
    }
  })
  
  // En çok stoklu 100 ürünü seç
  const topProducts = productsWithStock
    .filter(p => p.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 100)

  return {
    totalProducts: totalProducts || 0,
    lowStockCount: lowStockProducts?.length || 0,
    totalValue: Math.round(totalValue * 100) / 100,
    topProducts
  }
}

/** Günlük grafik serisi (ürünler sayfası özet) */
export interface ProductsDailyPoint {
  dayKey: string
  label: string
  newProducts: number
  stockInQty: number
}

export interface ProductsInsightsBundle {
  stats: {
    totalProducts: number
    lowStockCount: number
    totalValue: number
    totalStockUnits: number
  }
  dailyPoints: ProductsDailyPoint[]
}

function productsDayKeyFromIso(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim())
  if (m) return m[1]
  return format(new Date(iso), 'yyyy-MM-dd')
}

function buildProductsDailyShell(): ProductsDailyPoint[] {
  const out: ProductsDailyPoint[] = []
  for (let i = 29; i >= 0; i--) {
    const d = subDays(new Date(), i)
    const dayKey = format(d, 'yyyy-MM-dd')
    out.push({
      dayKey,
      label: format(d, 'd MMM', { locale: tr }),
      newProducts: 0,
      stockInQty: 0,
    })
  }
  return out
}

function mergeProductTrendRows(
  shell: ProductsDailyPoint[],
  creations: { created_at: string }[] | null,
  movements: { created_at: string; quantity: number | null }[] | null
): ProductsDailyPoint[] {
  const map = new Map(shell.map(d => [d.dayKey, { ...d }]))
  for (const c of creations || []) {
    const k = productsDayKeyFromIso(c.created_at)
    const row = map.get(k)
    if (row) row.newProducts += 1
  }
  for (const m of movements || []) {
    const k = productsDayKeyFromIso(m.created_at)
    const row = map.get(k)
    if (row) row.stockInQty += Math.abs(Number(m.quantity) || 0)
  }
  return shell.map(d => map.get(d.dayKey)!)
}

/**
 * Ürünler dashboard kartları + 30 günlük trend + top stok
 */
export async function fetchProductsInsightsBundle(siteId?: string): Promise<ProductsInsightsBundle> {
  const supabaseAuth = createClient()
  const session = await ensureFreshSession(supabaseAuth)
  if (!session) {
    throw new Error('Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın.')
  }

  const statsBase = await fetchProductStats(siteId)
  const shell = buildProductsDailyShell()
  const supabase = createClient()

  let productIds: string[] | undefined
  if (siteId) {
    const { data: stockProducts } = await supabase
      .from('warehouse_stock')
      .select('product_id')
      .eq('warehouse_id', siteId)
    productIds = [...new Set((stockProducts || []).map(s => s.product_id))]
    if (productIds.length === 0) {
      return {
        stats: {
          totalProducts: 0,
          lowStockCount: 0,
          totalValue: 0,
          totalStockUnits: 0,
        },
        dailyPoints: shell,
      }
    }
  }

  const windowStart = format(subDays(new Date(), 29), 'yyyy-MM-dd')

  let pq = supabase
    .from('products')
    .select('created_at')
    .eq('is_active', true)
    .is('deleted_at', null)
    .gte('created_at', `${windowStart}T00:00:00`)
  if (productIds) pq = pq.in('id', productIds)
  const { data: recentCreations } = await pq

  let mq = supabase
    .from('stock_movements')
    .select('created_at, quantity')
    .eq('movement_type', 'giriş')
    .gte('created_at', `${windowStart}T00:00:00`)
  if (siteId) mq = mq.eq('warehouse_id', siteId)
  const { data: movements } = await mq

  let sq = supabase.from('warehouse_stock').select('quantity')
  if (siteId) sq = sq.eq('warehouse_id', siteId)
  const { data: stocks } = await sq
  const totalStockUnits = Math.round((stocks || []).reduce((s, r) => s + Number(r.quantity || 0), 0))

  const dailyPoints = mergeProductTrendRows(shell, recentCreations, movements)

  return {
    stats: {
      totalProducts: statsBase.totalProducts,
      lowStockCount: statsBase.lowStockCount,
      totalValue: statsBase.totalValue,
      totalStockUnits,
    },
    dailyPoints,
  }
}

