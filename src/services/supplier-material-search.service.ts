/**
 * Supplier Material Search Service
 * Tedarikçi/taşeron listesinde malzeme adına göre arama yapabilmek için
 * geçmişte verilmiş siparişleri (orders + purchase_request_items) tedarikçi
 * bazında toplar. "15 15 tuğla" gibi bir metin yazıldığında bu malzemeyi
 * daha önce sipariş almış tedarikçileri bulmak için kullanılır.
 */

import { createClient } from '@/lib/supabase/client'

export interface SupplierMaterialOrder {
  supplierId: string
  materialName: string
}

type OrderMaterialRow = {
  supplier_id: string | null
  purchase_request_items:
    | { item_name: string | null; material_item_name: string | null }
    | { item_name: string | null; material_item_name: string | null }[]
    | null
}

/**
 * Tüm tedarikçilerin sipariş geçmişindeki malzeme adlarını tek seferde çeker.
 * Veri seti küçük olduğundan (birkaç bin satır) client tarafında SWR ile
 * cache'lenip arama kutusunda anlık filtrelenir.
 */
export async function fetchSupplierMaterialOrders(): Promise<SupplierMaterialOrder[]> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('orders')
    .select(
      `
      supplier_id,
      purchase_request_items!fk_orders_material_item_id (
        item_name,
        material_item_name
      )
    `
    )
    .not('supplier_id', 'is', null)

  if (error) throw error

  const rows: SupplierMaterialOrder[] = []
  for (const row of (data || []) as OrderMaterialRow[]) {
    if (!row.supplier_id) continue
    const item = Array.isArray(row.purchase_request_items)
      ? row.purchase_request_items[0]
      : row.purchase_request_items
    const materialName = (item?.material_item_name || item?.item_name || '').trim()
    if (!materialName) continue
    rows.push({ supplierId: row.supplier_id, materialName })
  }

  return rows
}
