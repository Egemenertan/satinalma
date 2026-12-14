import { NextRequest, NextResponse } from 'next/server'
import { requireReportsAdmin, type ReportsSupabase } from '@/lib/reports/requireAdmin'
import { fetchAllRows } from '@/lib/reports/fetchAll'
import { normalizeMaterialName } from '@/lib/contracts'
import {
  buildPriceTrendReport,
  resolveReportDateRange,
  type PriceTrendFilters,
  type ResolvedPricePoint,
} from '@/lib/reports/procurementPriceTrend'

export const dynamic = 'force-dynamic'

type Supabase = ReportsSupabase

type ItemRef =
  | { item_name: string | null; material_item_name: string | null; unit: string | null }
  | { item_name: string | null; material_item_name: string | null; unit: string | null }[]
  | null

type SupplierRef = { name: string | null } | { name: string | null }[] | null

type OrderRow = {
  id: string
  quantity: number | string | null
  currency: string | null
  amount: number | string | null
  created_at: string | null
  material_item_id: string | null
  purchase_request_id: string | null
  supplier: SupplierRef
  purchase_request_items: ItemRef
}

type InvoiceRow = {
  id: string
  order_id: string
  amount: number | string | null
  currency: string | null
  invoice_group_id: string | null
  created_at: string | null
}

type InvoiceGroupRow = {
  id: string
  grand_total: number | string | null
  currency: string | null
}

type GroupAllocation = { isSingleMaterial: boolean; totalQuantity: number }

function first<T>(value: T | T[] | null): T | null {
  if (!value) return null
  return Array.isArray(value) ? value[0] ?? null : value
}

function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

function materialNameOf(order: OrderRow): string {
  const item = first(order.purchase_request_items)
  return (item?.item_name || item?.material_item_name || '').trim()
}

/**
 * Tüm siparişleri (tarih filtresi olmadan, satın alma ekibinin bu malzemeyi
 * TÜM zamanlarda hangi fiyattan aldığını bilmemiz gerektiği için) — rapor dönemi
 * aşağıda ayrıca uygulanır.
 */
async function fetchAllOrders(supabase: Supabase): Promise<OrderRow[]> {
  return fetchAllRows<OrderRow>((from, to) =>
    supabase
      .from('orders')
      .select(
        `id, quantity, currency, amount, created_at, material_item_id, purchase_request_id,
         supplier:suppliers(name),
         purchase_request_items!fk_orders_material_item_id(item_name, material_item_name, unit)`
      )
      .not('material_item_id', 'is', null)
      .order('created_at', { ascending: true })
      .range(from, to) as unknown as PromiseLike<{ data: OrderRow[] | null; error: { message: string } | null }>
  )
}

async function fetchAllInvoices(supabase: Supabase): Promise<InvoiceRow[]> {
  return fetchAllRows<InvoiceRow>((from, to) =>
    supabase
      .from('invoices')
      .select('id, order_id, amount, currency, invoice_group_id, created_at')
      .range(from, to)
  )
}

async function fetchAllInvoiceGroups(supabase: Supabase): Promise<InvoiceGroupRow[]> {
  return fetchAllRows<InvoiceGroupRow>((from, to) =>
    supabase.from('invoice_groups').select('id, grand_total, currency').range(from, to)
  )
}

/** Her toplu fatura grubunun TEK bir malzemeyi mi kapsadığını ve toplam miktarını hesaplar. */
function buildGroupAllocation(
  orderById: Map<string, OrderRow>,
  invoices: InvoiceRow[]
): Map<string, GroupAllocation> {
  const ordersByGroup = new Map<string, OrderRow[]>()
  for (const inv of invoices) {
    if (!inv.invoice_group_id) continue
    const order = orderById.get(inv.order_id)
    if (!order) continue
    const list = ordersByGroup.get(inv.invoice_group_id) || []
    list.push(order)
    ordersByGroup.set(inv.invoice_group_id, list)
  }

  const result = new Map<string, GroupAllocation>()
  for (const [groupId, groupOrders] of ordersByGroup) {
    const names = new Set(groupOrders.map((o) => normalizeMaterialName(materialNameOf(o))))
    result.set(groupId, {
      isSingleMaterial: names.size === 1,
      totalQuantity: groupOrders.reduce((sum, o) => sum + toNumber(o.quantity), 0),
    })
  }
  return result
}

/**
 * Bir siparişin nihai (para birimi + toplu fatura güvenli) birim fiyatını çözer.
 * Kurallar src/services/material-price-history.service.ts ile birebir aynıdır:
 * 1) Sipariş birden fazla para biriminde faturalandıysa en son girilenin para birimi esas alınır,
 *    diğer para birimlerindeki satırlar bu sipariş için yok sayılır (asla toplanmaz).
 * 2) Seçilen para biriminde kayıtlı gerçek bir tutar varsa (tekil ya da gruplu fark etmez) o kullanılır.
 * 3) Yoksa ve toplu fatura TEK malzemeyi kapsıyorsa grup toplamı miktara göre bölüştürülür.
 * 4) Karışık malzemeli toplu faturada bu malzemeye özel tutar ayrıştırılamaz → nokta atlanır.
 * 5) Hiç fatura yoksa sipariş tutarı (order.amount) kullanılır.
 */
function resolveOrderPoint(
  order: OrderRow,
  invoicesByOrder: Map<string, InvoiceRow[]>,
  invoiceGroupsById: Map<string, InvoiceGroupRow>,
  groupAllocation: Map<string, GroupAllocation>
): ResolvedPricePoint | null {
  const item = first(order.purchase_request_items)
  const materialName = (item?.item_name || item?.material_item_name || '').trim()
  const unit = (item?.unit || '').trim()
  if (!materialName || !unit) return null

  const quantity = toNumber(order.quantity)
  if (quantity <= 0) return null

  const allOrderInvoices = invoicesByOrder.get(order.id) || []
  const currencyGroups = new Map<string, InvoiceRow[]>()
  for (const inv of allOrderInvoices) {
    const cur = (inv.currency || 'TRY').toUpperCase()
    const list = currencyGroups.get(cur) || []
    list.push(inv)
    currencyGroups.set(cur, list)
  }

  let chosenCurrency: string | null = null
  let latestDateSeen: string | null = null
  for (const [cur, invs] of currencyGroups) {
    const invLatest = invs.reduce<string | null>(
      (acc, inv) => (inv.created_at && (!acc || inv.created_at > acc) ? inv.created_at : acc),
      null
    )
    if (invLatest && (!latestDateSeen || invLatest > latestDateSeen)) {
      latestDateSeen = invLatest
      chosenCurrency = cur
    }
  }

  const orderInvoices = chosenCurrency ? currencyGroups.get(chosenCurrency) || [] : []
  const groupedInvoices = orderInvoices.filter((inv) => inv.invoice_group_id)
  const recordedAmount = orderInvoices.reduce((sum, inv) => sum + toNumber(inv.amount), 0)
  const latestInvoiceDate = orderInvoices.reduce<string | null>(
    (acc, inv) => (inv.created_at && (!acc || inv.created_at > acc) ? inv.created_at : acc),
    null
  )

  let amount: number | null = null
  let currency = chosenCurrency

  if (orderInvoices.length > 0 && recordedAmount > 0) {
    amount = recordedAmount
  } else if (groupedInvoices.length > 0) {
    const groupId = groupedInvoices[0].invoice_group_id as string
    const group = invoiceGroupsById.get(groupId)
    const allocation = groupAllocation.get(groupId)
    if (group && allocation?.isSingleMaterial && allocation.totalQuantity > 0 && group.grand_total != null) {
      const unitPrice = toNumber(group.grand_total) / allocation.totalQuantity
      amount = unitPrice * quantity
      currency = currency || group.currency
    } else {
      return null
    }
  } else if (toNumber(order.amount) > 0) {
    amount = toNumber(order.amount)
    currency = currency || order.currency
  } else {
    return null
  }

  if (amount == null) return null
  const unitPrice = amount / quantity
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return null

  const date = latestInvoiceDate || order.created_at
  if (!date) return null

  const supplier = first(order.supplier)

  return {
    materialName,
    unit,
    currency: (currency || order.currency || 'TRY').toUpperCase(),
    date,
    unitPrice,
    supplierName: supplier?.name || null,
    requestId: order.purchase_request_id || null,
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireReportsAdmin()
    if ('error' in auth && auth.error) return auth.error
    const { supabase } = auth as { supabase: Supabase }

    const sp = request.nextUrl.searchParams
    const filters: PriceTrendFilters = {
      month: sp.get('month'),
      dateFrom: sp.get('dateFrom'),
      dateTo: sp.get('dateTo'),
    }
    const dateRange = resolveReportDateRange(filters)

    const allOrders = await fetchAllOrders(supabase)
    const [allInvoices, invoiceGroups] = await Promise.all([
      fetchAllInvoices(supabase),
      fetchAllInvoiceGroups(supabase),
    ])

    const invoicesByOrder = new Map<string, InvoiceRow[]>()
    for (const inv of allInvoices) {
      const list = invoicesByOrder.get(inv.order_id) || []
      list.push(inv)
      invoicesByOrder.set(inv.order_id, list)
    }
    const invoiceGroupsById = new Map(invoiceGroups.map((g) => [g.id, g]))
    const orderById = new Map(allOrders.map((o) => [o.id, o]))
    const groupAllocation = buildGroupAllocation(orderById, allInvoices)

    const fromMs = new Date(dateRange.dateFrom).getTime()
    const toMs = new Date(dateRange.dateTo).getTime()
    const ordersInRange = allOrders.filter((o) => {
      if (!o.created_at) return false
      const t = new Date(o.created_at).getTime()
      return Number.isFinite(t) && t >= fromMs && t <= toMs
    })

    const points: ResolvedPricePoint[] = []
    for (const order of ordersInRange) {
      const point = resolveOrderPoint(order, invoicesByOrder, invoiceGroupsById, groupAllocation)
      if (point) points.push(point)
    }

    const report = buildPriceTrendReport(points, dateRange)
    return NextResponse.json(report)
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Rapor oluşturulamadı' }, { status: 500 })
  }
}
