import { createClient } from '@/lib/supabase/client'
import {
  buildMaterialPriceHistory,
  materialNameMatches,
  normalizeMaterialName,
  type MaterialPriceHistory,
  type PriceAmountSource,
  type RawPriceHistoryOrder,
} from '@/lib/material-price-history'

type SupplierRef = { id: string; name: string } | { id: string; name: string }[] | null
type RequestRef = { id: string; request_number: string | null } | { id: string; request_number: string | null }[] | null
type ItemRef =
  | { id: string; item_name: string | null; material_item_name: string | null; unit: string | null }
  | { id: string; item_name: string | null; material_item_name: string | null; unit: string | null }[]
  | null

const BULK_INVOICE_MIXED_REASON = 'Toplu fatura - bu malzemeye özel tutar ayrıştırılamadı'
const NO_AMOUNT_REASON = 'Fatura/tutar girilmedi'

function first<T>(value: T | T[] | null): T | null {
  if (!value) return null
  return Array.isArray(value) ? value[0] ?? null : value
}

function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

/** `%`, `_` ve `\` karakterlerini escape ederek ilike'ı eşit karşılaştırma gibi kullanır. */
function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

/**
 * PostgREST'in varsayılan satır limitini (genelde 1000) aşan sorgularda eski
 * kayıtların sessizce kesilmesini önlemek için sayfalayarak çeker.
 */
async function fetchAllPages<T>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
  maxRows = 10000
): Promise<T[]> {
  const rows: T[] = []
  let from = 0
  while (rows.length < maxRows) {
    const to = from + pageSize - 1
    const { data, error } = await buildQuery(from, to)
    if (error) throw error
    const page = data || []
    rows.push(...page)
    if (page.length < pageSize) break
    from += pageSize
  }
  return rows
}

type OrderWithItemRow = {
  id: string
  order_number: string | null
  quantity: number | null
  amount: number | null
  currency: string | null
  created_at: string | null
  supplier: SupplierRef
  purchase_request: RequestRef
  purchase_request_items: ItemRef
}

type InvoiceRow = {
  id: string
  order_id: string
  amount: number | null
  grand_total: number | null
  currency: string | null
  created_at: string | null
  invoice_group_id: string | null
}

type InvoiceGroupRow = {
  id: string
  grand_total: number | null
  currency: string | null
  created_at: string | null
}

type SiblingItemRef =
  | { item_name: string | null; material_item_name: string | null }
  | { item_name: string | null; material_item_name: string | null }[]
  | null

type SiblingOrderRow = {
  id: string
  quantity: number | null
  purchase_request_items: SiblingItemRef
}

/**
 * Bir malzemenin tüm geçmiş siparişlerindeki (tüm talepler genelinde) birim
 * fiyat geçmişini getirir.
 *
 * Önemli: Faturaların ~%65'i "toplu fatura" (invoice_groups) olarak birden çok
 * siparişi tek kalemde kapsıyor ve o satırlardaki invoices.amount alanı 0'dır
 * — gerçek tutar invoice_groups.grand_total'da. Bu fonksiyon, bir grup SADECE
 * tek bir malzemeyi kapsıyorsa (örn. aynı malzemenin parçalı teslimatları)
 * grand_total'ı miktara göre bölüştürür; grup farklı malzemeleri karışık
 * içeriyorsa (çoğunlukla "Toplu Fatura" ile girilen karma siparişler) o
 * malzemeye özel tutar ayrıştırılamaz ve bu açıkça "tutar ayrıştırılamadı"
 * olarak işaretlenir — 0 TL gibi yanıltıcı bir değer asla üretilmez.
 */
export async function fetchMaterialPriceHistory(
  materialName: string,
  unit?: string | null
): Promise<MaterialPriceHistory> {
  const supabase = createClient()
  const pattern = escapeIlikePattern(materialName.trim())

  if (!pattern) {
    return buildMaterialPriceHistory(materialName, unit, [])
  }

  // 1) Bu malzeme adına ait purchase_request_items satırlarını bul (tüm talepler genelinde).
  const [byItemName, byMaterialItemName] = await Promise.all([
    fetchAllPages<{ id: string; item_name: string | null; material_item_name: string | null; unit: string | null }>(
      (from, to) =>
        supabase
          .from('purchase_request_items')
          .select('id, item_name, material_item_name, unit')
          .ilike('item_name', pattern)
          .range(from, to)
    ),
    fetchAllPages<{ id: string; item_name: string | null; material_item_name: string | null; unit: string | null }>(
      (from, to) =>
        supabase
          .from('purchase_request_items')
          .select('id, item_name, material_item_name, unit')
          .ilike('material_item_name', pattern)
          .range(from, to)
    ),
  ])

  const itemsById = new Map<string, { item_name: string | null; material_item_name: string | null; unit: string | null }>()
  for (const row of [...byItemName, ...byMaterialItemName]) {
    if (materialNameMatches(row.item_name, row.material_item_name, materialName)) {
      itemsById.set(row.id, row)
    }
  }

  const itemIds = [...itemsById.keys()]
  if (itemIds.length === 0) {
    return buildMaterialPriceHistory(materialName, unit, [])
  }

  // 2) Bu malzeme kalemlerine bağlı TÜM siparişler (sayfalanarak — 1000 satır limitine takılmasın).
  const orders = await fetchAllPages<OrderWithItemRow>((from, to) =>
    supabase
      .from('orders')
      .select(
        `
        id,
        order_number,
        quantity,
        amount,
        currency,
        created_at,
        supplier:suppliers(id, name),
        purchase_request:purchase_requests!orders_purchase_request_id_fkey(id, request_number),
        purchase_request_items!fk_orders_material_item_id(
          id, item_name, material_item_name, unit
        )
      `
      )
      .in('material_item_id', itemIds)
      .order('created_at', { ascending: true })
      .range(from, to)
  )

  if (orders.length === 0) {
    return buildMaterialPriceHistory(materialName, unit, [])
  }

  const orderIds = orders.map((order) => order.id)

  // 3) Bu siparişlerin faturaları.
  const invoices = await fetchAllPages<InvoiceRow>((from, to) =>
    supabase
      .from('invoices')
      .select('id, order_id, amount, grand_total, currency, created_at, invoice_group_id')
      .in('order_id', orderIds)
      .range(from, to)
  )

  const invoicesByOrder = new Map<string, InvoiceRow[]>()
  for (const invoice of invoices) {
    const list = invoicesByOrder.get(invoice.order_id) || []
    list.push(invoice)
    invoicesByOrder.set(invoice.order_id, list)
  }

  const groupIds = [...new Set(invoices.map((inv) => inv.invoice_group_id).filter((id): id is string => !!id))]

  const invoiceGroupsById = new Map<string, InvoiceGroupRow>()
  // groupId -> { isSingleMaterial, totalQuantity }
  const groupAllocation = new Map<string, { isSingleMaterial: boolean; totalQuantity: number }>()

  if (groupIds.length > 0) {
    const [groupRows, siblingInvoiceRows] = await Promise.all([
      fetchAllPages<InvoiceGroupRow>((from, to) =>
        supabase.from('invoice_groups').select('id, grand_total, currency, created_at').in('id', groupIds).range(from, to)
      ),
      fetchAllPages<{ order_id: string; invoice_group_id: string | null }>((from, to) =>
        supabase.from('invoices').select('order_id, invoice_group_id').in('invoice_group_id', groupIds).range(from, to)
      ),
    ])

    for (const group of groupRows) {
      invoiceGroupsById.set(group.id, group)
    }

    const siblingOrderIdsByGroup = new Map<string, Set<string>>()
    for (const row of siblingInvoiceRows) {
      if (!row.invoice_group_id) continue
      const set = siblingOrderIdsByGroup.get(row.invoice_group_id) || new Set<string>()
      set.add(row.order_id)
      siblingOrderIdsByGroup.set(row.invoice_group_id, set)
    }

    const allSiblingOrderIds = [...new Set([...siblingInvoiceRows.map((r) => r.order_id)])]

    const siblingOrders = allSiblingOrderIds.length
      ? await fetchAllPages<SiblingOrderRow>((from, to) =>
          supabase
            .from('orders')
            .select('id, quantity, purchase_request_items!fk_orders_material_item_id(item_name, material_item_name)')
            .in('id', allSiblingOrderIds)
            .range(from, to)
        )
      : []

    const siblingOrdersById = new Map<string, SiblingOrderRow>()
    for (const row of siblingOrders) siblingOrdersById.set(row.id, row)

    for (const [groupId, orderIdSet] of siblingOrderIdsByGroup.entries()) {
      const names = new Set<string>()
      let totalQuantity = 0
      for (const siblingOrderId of orderIdSet) {
        const siblingOrder = siblingOrdersById.get(siblingOrderId)
        const item = first(siblingOrder?.purchase_request_items ?? null)
        names.add(normalizeMaterialName(item?.material_item_name || item?.item_name))
        totalQuantity += toNumber(siblingOrder?.quantity)
      }
      groupAllocation.set(groupId, {
        isSingleMaterial: names.size === 1,
        totalQuantity,
      })
    }
  }

  // 4) Her sipariş için nihai tutarı çöz.
  const rawOrders: RawPriceHistoryOrder[] = orders.map((order) => {
    const item = first(order.purchase_request_items)
    const supplier = first(order.supplier)
    const request = first(order.purchase_request)
    const quantity = toNumber(order.quantity)
    const allOrderInvoices = invoicesByOrder.get(order.id) || []

    // ÖNEMLİ: Bir siparişin faturaları birden fazla para biriminde girilmiş
    // olabilir (gözlemlenen gerçek vaka: aynı siparişe önce 94 EUR'luk tekil
    // fatura, iki gün sonra 4000 TL'lik bir toplu fatura düzeltmesi girilmiş).
    // Bunları ASLA toplamıyoruz (94+4000 gibi anlamsız, kur çevrimi olmayan bir
    // "tutar" — fiyat geçmişinde %binlerce sahte artış/düşüş olarak görünür).
    // Birden fazla para birimi varsa en son girilen faturanın para birimi esas
    // alınır (genelde önceki hatalı/eksik kaydın üzerine girilen düzeltmedir);
    // o para birimine ait olmayan satırlar bu sipariş için yok sayılır.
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
    const standaloneInvoices = orderInvoices.filter((inv) => !inv.invoice_group_id)
    const groupedInvoices = orderInvoices.filter((inv) => inv.invoice_group_id)

    let amount: number | null = null
    let amountSource: PriceAmountSource = 'none'
    let unavailableReason: string | null = null
    let date: string | null = order.created_at

    // Seçilen (tek) para birimindeki fatura satırlarının kayıtlı "amount" toplamı
    // — grup içi dahi olsa sistem bu siparişe özel bir tutar kaydetmişse (çoğu
    // grup için geçerli), önce o gerçek kayıt kullanılır. Sadece bu toplam tam
    // olarak 0 ise (satınalma ekibi bu siparişe özel tutarı hiç girmemiş) grup
    // bazlı tahmine geçilir.
    const recordedAmount = orderInvoices.reduce((sum, inv) => sum + toNumber(inv.amount), 0)
    const latestInvoiceDate = orderInvoices.reduce<string | null>(
      (acc, inv) => (inv.created_at && (!acc || inv.created_at > acc) ? inv.created_at : acc),
      null
    )

    if (orderInvoices.length > 0 && recordedAmount > 0) {
      // Sistemde bu sipariş için zaten gerçek/girilmiş bir tutar var (fatura tekilse
      // doğrudan o fatura, gruplu ise grup içinde bu siparişe ayrılmış pay).
      amount = recordedAmount
      amountSource = standaloneInvoices.length > 0 ? 'invoice' : 'invoice_group'
      date = latestInvoiceDate || date
    } else if (groupedInvoices.length > 0) {
      // Bu siparişin fatura satırı tutarı 0: toplu faturada bu siparişe özel
      // pay hiç girilmemiş. Grup TEK bir malzemeyi kapsıyorsa (örn. aynı
      // malzemenin parçalı teslimatları) grup toplamını miktara göre
      // bölüştürerek güvenilir bir birim fiyat türetebiliriz. Grup karışık
      // malzeme içeriyorsa bu malzemeye özel tutar ayrıştırılamaz.
      const groupId = groupedInvoices[0].invoice_group_id as string
      const group = invoiceGroupsById.get(groupId)
      const allocation = groupAllocation.get(groupId)
      date = latestInvoiceDate || group?.created_at || date

      if (group && allocation?.isSingleMaterial && allocation.totalQuantity > 0 && group.grand_total != null) {
        const unitPrice = toNumber(group.grand_total) / allocation.totalQuantity
        amount = unitPrice * quantity
        amountSource = 'invoice_group'
      } else {
        amount = null
        amountSource = 'invoice_group'
        unavailableReason = BULK_INVOICE_MIXED_REASON
      }
    } else if (toNumber(order.amount) > 0) {
      amount = toNumber(order.amount)
      amountSource = 'order'
    } else {
      amount = null
      amountSource = 'none'
      unavailableReason = NO_AMOUNT_REASON
    }

    const groupCurrency =
      groupedInvoices.length > 0 ? invoiceGroupsById.get(groupedInvoices[0].invoice_group_id as string)?.currency : null

    return {
      id: order.id,
      order_number: order.order_number,
      quantity: order.quantity,
      currency: chosenCurrency || groupCurrency || order.currency,
      date,
      unit: item?.unit ?? null,
      supplierName: supplier?.name ?? null,
      requestNumber: request?.request_number ?? null,
      amount,
      amountSource,
      unavailableReason,
    }
  })

  return buildMaterialPriceHistory(materialName, unit, rawOrders)
}
