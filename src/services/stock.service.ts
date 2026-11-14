/**
 * Stock Service
 * Stok yönetimi için temiz ve optimize edilmiş Supabase sorguları
 */

import { createClient } from '@/lib/supabase/client'
import { getSessionUser } from '@/lib/auth/session'
import type { Database } from '@/types/database.types'
import { uploadInvoiceImages } from '@/lib/utils/imageUpload'

type WarehouseStock = Database['public']['Tables']['warehouse_stock']['Row']
type WarehouseStockInsert = Database['public']['Tables']['warehouse_stock']['Insert']
type WarehouseStockUpdate = Database['public']['Tables']['warehouse_stock']['Update']
type StockMovement = Database['public']['Tables']['stock_movements']['Row']
type StockMovementInsert = Database['public']['Tables']['stock_movements']['Insert']

export interface StockMovementFilters {
  productId?: string
  warehouseId?: string
  warehouseIds?: string[]
  /** Depo kapsamı varken kullanıcının kendi hareketlerini de getir (ör. transfer hedefi). */
  includeOwnMovements?: boolean
  movementType?: 'giriş' | 'çıkış' | 'transfer' | 'düzeltme'
  startDate?: string
  endDate?: string
}

export interface StockWithDetails extends WarehouseStock {
  product?: {
    id: string
    name: string
    sku: string | null
    unit: string
  }
  warehouse?: {
    id: string
    name: string
  }
}

/**
 * Ürüne ait tüm stokları getir
 */
export async function fetchStockByProduct(productId: string): Promise<StockWithDetails[]> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('warehouse_stock')
    .select(`
      *,
      product:products(id, name, sku, unit),
      warehouse:sites(id, name)
    `)
    .eq('product_id', productId)
    .order('warehouse_id')

  if (error) {
    console.error('Stock fetch by product error:', error)
    throw error
  }

  return data as StockWithDetails[]
}

/**
 * Depoya ait tüm stokları getir
 */
export async function fetchStockByWarehouse(warehouseId: string): Promise<StockWithDetails[]> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('warehouse_stock')
    .select(`
      *,
      product:products(id, name, sku, unit),
      warehouse:sites(id, name)
    `)
    .eq('warehouse_id', warehouseId)
    .order('quantity', { ascending: true })

  if (error) {
    console.error('Stock fetch by warehouse error:', error)
    throw error
  }

  return data as StockWithDetails[]
}

/**
 * Düşük stoklu ürünleri getir
 */
export async function fetchLowStockProducts(): Promise<StockWithDetails[]> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('warehouse_stock')
    .select(`
      *,
      product:products(id, name, sku, unit),
      warehouse:sites(id, name)
    `)
    .filter('quantity', 'lte', 'min_stock_level')
    .order('quantity', { ascending: true })

  if (error) {
    console.error('Low stock fetch error:', error)
    throw error
  }

  return data as StockWithDetails[]
}

/**
 * Stok hareketlerini getir (filtreleme ve pagination ile)
 */
export async function fetchStockMovements(
  filters?: StockMovementFilters,
  page = 1,
  pageSize = 50
) {
  const supabase = createClient()

  let query = supabase
    .from('stock_movements')
    .select(`
      *,
      product:products(id, name, sku),
      warehouse:sites(id, name),
      created_by_profile:profiles(id, full_name)
    `, { count: 'exact' })
    .order('created_at', { ascending: false })

  // Filtreleme
  if (filters?.productId) {
    query = query.eq('product_id', filters.productId)
  }

  if (filters?.warehouseId) {
    query = query.eq('warehouse_id', filters.warehouseId)
  }

  const scopedWarehouseIds = (filters?.warehouseIds || []).filter(Boolean)
  if (scopedWarehouseIds.length > 0) {
    if (filters?.includeOwnMovements) {
      const user = await getSessionUser(supabase)
      if (user?.id) {
        query = query.or(
          `warehouse_id.in.(${scopedWarehouseIds.join(',')}),created_by.eq.${user.id}`
        )
      } else {
        query = query.in('warehouse_id', scopedWarehouseIds)
      }
    } else {
      query = query.in('warehouse_id', scopedWarehouseIds)
    }
  }

  if (filters?.movementType) {
    query = query.eq('movement_type', filters.movementType)
  }

  if (filters?.startDate) {
    query = query.gte('created_at', filters.startDate)
  }

  if (filters?.endDate) {
    query = query.lte('created_at', filters.endDate)
  }

  // Pagination
  const from = (page - 1) * pageSize
  const to = from + pageSize - 1
  query = query.range(from, to)

  const { data, error, count } = await query

  if (error) {
    console.error('Stock movements fetch error:', error)
    throw error
  }

  return {
    movements: data as any[],
    totalCount: count || 0,
    totalPages: Math.ceil((count || 0) / pageSize),
    currentPage: page,
  }
}

/**
 * Stok oluştur veya güncelle
 */
export async function upsertStock(
  productId: string,
  warehouseId: string,
  quantity: number,
  minLevel?: number,
  maxLevel?: number
): Promise<WarehouseStock> {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()

  const stockData: WarehouseStockInsert = {
    product_id: productId,
    warehouse_id: warehouseId,
    quantity,
    min_stock_level: minLevel,
    max_stock_level: maxLevel,
    updated_by: user?.id,
  }

  const { data, error } = await supabase
    .from('warehouse_stock')
    .upsert(stockData, {
      onConflict: 'product_id,warehouse_id',
    })
    .select()
    .single()

  if (error) {
    console.error('Stock upsert error:', error)
    throw error
  }

  return data as WarehouseStock
}

/**
 * Stok güncelle ve hareket kaydı oluştur
 */
export async function updateStockWithMovement(
  productId: string,
  warehouseId: string,
  quantityChange: number,
  movementType: 'giriş' | 'çıkış' | 'transfer' | 'düzeltme',
  reason?: string,
  referenceId?: string,
  referenceType?: string,
  supplierName?: string,
  productCondition?: 'yeni' | 'kullanılmış' | 'arızalı' | 'hek',
  assignedTo?: string,
  unitPrice?: number,
  currency?: string,
  invoiceFiles?: File[],
  serialNumber?: string,
  shelfLocation?: string
): Promise<WarehouseStock> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Aynı ürün + aynı depo satırını bul; yoksa yeni satır açılır.
  // user_id null = depo stoğu (zimmet satırlarıyla karışmasın)
  const { data: currentStock, error: currentStockError } = await supabase
    .from('warehouse_stock')
    .select('id, quantity, condition_breakdown, assigned_breakdown, shelf_location')
    .eq('product_id', productId)
    .eq('warehouse_id', warehouseId)
    .is('user_id', null)
    .maybeSingle()

  if (currentStockError) {
    console.error('Stock lookup error:', currentStockError)
    throw currentStockError
  }

  const previousQuantity = currentStock ? parseFloat(currentStock.quantity.toString()) : 0
  const newQuantity = previousQuantity + quantityChange

  // Condition breakdown güncelle
  const currentBreakdown = (currentStock?.condition_breakdown as any) || {
    yeni: 0,
    kullanılmış: 0,
    hek: 0,
    arızalı: 0,
  }

  // Yeni breakdown hesapla
  const newBreakdown = { ...currentBreakdown }
  if (productCondition) {
    const currentConditionQty = Number(newBreakdown[productCondition] || 0)
    newBreakdown[productCondition] = Math.max(0, currentConditionQty + quantityChange)
  }

  // Assigned breakdown güncelle (sadece zimmetli transfer'lerde)
  const currentAssignedBreakdown = (currentStock?.assigned_breakdown as any) || {}
  const newAssignedBreakdown = { ...currentAssignedBreakdown }
  
  if (assignedTo && productCondition) {
    // Çalışan için mevcut breakdown'ı al
    const employeeBreakdown = newAssignedBreakdown[assignedTo] || {
      yeni: 0,
      kullanılmış: 0,
      hek: 0,
      arızalı: 0,
    }
    
    // Çalışanın condition breakdown'ını güncelle
    const currentEmployeeConditionQty = Number(employeeBreakdown[productCondition] || 0)
    employeeBreakdown[productCondition] = Math.max(0, currentEmployeeConditionQty + quantityChange)
    
    newAssignedBreakdown[assignedTo] = employeeBreakdown
  }

  // Raf konumu: zaten kayıtlıysa üzerine yazılmaz, yalnızca ilk kez giriliyorsa kaydedilir.
  const trimmedShelfLocation = shelfLocation?.trim() || undefined
  const nextShelfLocation = currentStock?.shelf_location
    ? undefined
    : trimmedShelfLocation

  // Stok güncelle
  const stockData: WarehouseStockUpdate = {
    quantity: newQuantity,
    updated_by: user?.id,
    condition_breakdown: newBreakdown as any,
    assigned_breakdown: newAssignedBreakdown as any,
    ...(nextShelfLocation ? { shelf_location: nextShelfLocation } : {}),
  }

  let updatedStock: WarehouseStock | null = null

  if (currentStock?.id) {
    const { data, error: stockError } = await supabase
      .from('warehouse_stock')
      .update(stockData)
      .eq('id', currentStock.id)
      .select()
      .single()

    if (stockError) {
      console.error('Stock update error:', stockError)
      throw stockError
    }
    updatedStock = data as WarehouseStock
  } else {
    const { data, error: stockError } = await supabase
      .from('warehouse_stock')
      .insert({
        product_id: productId,
        warehouse_id: warehouseId,
        user_id: null,
        ...stockData,
      })
      .select()
      .single()

    if (stockError) {
      // Benzersiz kısıt (aynı ürün+depo) varsa mevcut satırı güncelle
      if (stockError.code === '23505') {
        const { data: existing } = await supabase
          .from('warehouse_stock')
          .select('id')
          .eq('product_id', productId)
          .eq('warehouse_id', warehouseId)
          .maybeSingle()

        if (existing?.id) {
          const { data: recovered, error: recoverError } = await supabase
            .from('warehouse_stock')
            .update(stockData)
            .eq('id', existing.id)
            .select()
            .single()

          if (recoverError) {
            console.error('Stock update error:', recoverError)
            throw recoverError
          }
          updatedStock = recovered as WarehouseStock
        } else {
          console.error('Stock insert error:', stockError)
          throw stockError
        }
      } else {
        console.error('Stock insert error:', stockError)
        throw stockError
      }
    } else {
      updatedStock = data as WarehouseStock
    }
  }

  if (!updatedStock) {
    throw new Error('Stok kaydı güncellenemedi')
  }

  // Hareket kaydı oluştur
  const movementData: StockMovementInsert = {
    product_id: productId,
    warehouse_id: warehouseId,
    movement_type: movementType,
    quantity: Math.abs(quantityChange),
    previous_quantity: previousQuantity,
    new_quantity: newQuantity,
    reason,
    reference_id: referenceId,
    reference_type: referenceType,
    created_by: user?.id,
    supplier_name: supplierName,
    product_condition: productCondition,
    assigned_to: assignedTo,
    unit_price: unitPrice,
    currency: currency || 'TRY',
    serial_number: serialNumber?.trim() || null,
  }

  // İlk önce hareketi ekle ve ID'sini al
  const { data: insertedMovement, error: movementError } = await supabase
    .from('stock_movements')
    .insert(movementData)
    .select('id')
    .single()

  if (movementError) {
    console.error('Stock movement create error:', movementError)
    // Hareket kaydı oluşturulamasa bile stok güncellemesi başarılı
    return updatedStock as WarehouseStock
  }

  // Alım fiyatı stok hareketinde durur. Ürün kartındaki birim fiyat boşsa
  // aynı tutarı oraya da yaz; kart, liste ve zimmet raporu bu alanı okur.
  if (
    movementType === 'giriş' &&
    unitPrice != null &&
    Number.isFinite(unitPrice) &&
    unitPrice > 0
  ) {
    const { error: priceError } = await supabase
      .from('products')
      .update({
        unit_price: unitPrice.toFixed(2),
        currency: currency || 'TRY',
      })
      .eq('id', productId)

    if (priceError) {
      console.error('Ürün birim fiyatı güncellenemedi:', priceError)
    }
  }

  // Fatura resimleri varsa yükle ve güncelle
  if (invoiceFiles && invoiceFiles.length > 0 && insertedMovement) {
    try {
      const imageUrls = await uploadInvoiceImages(invoiceFiles, insertedMovement.id)
      
      // Movement kaydını resim URL'leriyle güncelle
      await supabase
        .from('stock_movements')
        .update({ invoice_images: imageUrls })
        .eq('id', insertedMovement.id)
    } catch (uploadError) {
      console.error('Invoice upload error:', uploadError)
      // Upload hatası kritik değil, devam et
    }
  }

  return updatedStock as WarehouseStock
}

/**
 * Ürünün seçili depodaki raf konumunu getirir (örn. "A5"). Hiç girilmemişse null döner.
 */
export async function fetchWarehouseStockShelfLocation(
  productId: string,
  warehouseId: string
): Promise<string | null> {
  if (!productId || !warehouseId) return null
  const supabase = createClient()
  const { data, error } = await supabase
    .from('warehouse_stock')
    .select('shelf_location')
    .eq('product_id', productId)
    .eq('warehouse_id', warehouseId)
    .is('user_id', null)
    .maybeSingle()

  if (error) {
    console.error('Raf konumu okunamadı:', error)
    throw error
  }

  return (data as { shelf_location: string | null } | null)?.shelf_location ?? null
}

/**
 * Stok girişi
 */
export async function addStock(
  productId: string,
  warehouseId: string,
  quantity: number,
  reason?: string,
  referenceId?: string,
  supplierName?: string,
  productCondition?: 'yeni' | 'kullanılmış' | 'arızalı' | 'hek',
  unitPrice?: number,
  currency?: string,
  invoiceFiles?: File[],
  serialNumber?: string,
  shelfLocation?: string
): Promise<WarehouseStock> {
  return await updateStockWithMovement(
    productId,
    warehouseId,
    quantity,
    'giriş',
    reason,
    referenceId,
    'manual',
    supplierName,
    productCondition,
    undefined,
    unitPrice,
    currency,
    invoiceFiles,
    serialNumber,
    shelfLocation
  )
}

/** Operasyon/depo yöneticisi, gördüğü her ürüne yetkili deposuna giriş yapar. */
export async function addStockIntoOperatedWarehouse(
  productId: string,
  warehouseId: string,
  quantity: number,
  reason?: string,
  supplierName?: string,
  productCondition?: 'yeni' | 'kullanılmış' | 'arızalı' | 'hek',
  unitPrice?: number,
  currency?: string,
  invoiceFiles?: File[],
  serialNumber?: string,
  shelfLocation?: string
) {
  const supabase = createClient()
  const { data: movementId, error } = await supabase.rpc('add_stock_into_operated_warehouse', {
    p_product_id: productId,
    p_warehouse_id: warehouseId,
    p_quantity: quantity,
    p_reason: reason ?? null,
    p_supplier_name: supplierName ?? null,
    p_product_condition: productCondition ?? null,
    p_unit_price: unitPrice ?? null,
    p_currency: currency ?? 'TRY',
    p_serial_number: serialNumber ?? null,
    p_shelf_location: shelfLocation?.trim() || null,
  })
  if (error) throw new Error(error.message)

  if (invoiceFiles && invoiceFiles.length > 0 && movementId) {
    try {
      const imageUrls = await uploadInvoiceImages(invoiceFiles, String(movementId))
      await supabase
        .from('stock_movements')
        .update({ invoice_images: imageUrls })
        .eq('id', String(movementId))
    } catch (uploadError) {
      console.error('Invoice upload error:', uploadError)
    }
  }
}

/**
 * Stok çıkışı
 */
export async function removeStock(
  productId: string,
  warehouseId: string,
  quantity: number,
  reason?: string,
  referenceId?: string
): Promise<WarehouseStock> {
  return await updateStockWithMovement(
    productId,
    warehouseId,
    -quantity,
    'çıkış',
    reason,
    referenceId,
    'manual'
  )
}

/**
 * Stok transferi
 */
export async function transferStock(
  productId: string,
  fromWarehouseId: string,
  toWarehouseId: string,
  quantity: number,
  reason?: string,
  assignedTo?: string
): Promise<{ from: WarehouseStock; to: WarehouseStock }> {
  // Kaynak depodan çıkış
  const fromStock = await updateStockWithMovement(
    productId,
    fromWarehouseId,
    -quantity,
    'transfer',
    `Transfer: ${reason || ''}`,
    toWarehouseId,
    'transfer',
    undefined,
    undefined,
    assignedTo
  )

  // Hedef depoya giriş
  const toStock = await updateStockWithMovement(
    productId,
    toWarehouseId,
    quantity,
    'transfer',
    `Transfer: ${reason || ''}`,
    fromWarehouseId,
    'transfer',
    undefined,
    undefined,
    assignedTo
  )

  return { from: fromStock, to: toStock }
}

/** Operasyon rolü, yetkili olduğu depoya başka depodan boş stok çeker. */
export async function transferStockIntoOperatedWarehouse(
  productId: string,
  fromWarehouseId: string,
  toWarehouseId: string,
  quantity: number,
  reason?: string,
  assignedTo?: string
) {
  const supabase = createClient()
  const { error } = await supabase.rpc('transfer_stock_into_operated_warehouse', {
    p_product_id: productId,
    p_from_warehouse_id: fromWarehouseId,
    p_to_warehouse_id: toWarehouseId,
    p_quantity: quantity,
    p_reason: reason ?? null,
    p_assigned_to: assignedTo ?? null,
  })
  if (error) throw new Error(error.message)
}

/**
 * Stok düzeltme
 */
export async function adjustStock(
  productId: string,
  warehouseId: string,
  newQuantity: number,
  reason: string
): Promise<WarehouseStock> {
  const supabase = createClient()

  // Mevcut stok
  const { data: currentStock } = await supabase
    .from('warehouse_stock')
    .select('quantity')
    .eq('product_id', productId)
    .eq('warehouse_id', warehouseId)
    .is('user_id', null)
    .maybeSingle()

  const previousQuantity = currentStock ? parseFloat(currentStock.quantity.toString()) : 0
  const difference = newQuantity - previousQuantity

  return await updateStockWithMovement(
    productId,
    warehouseId,
    difference,
    'düzeltme',
    reason,
    undefined,
    'adjustment'
  )
}

const SANAYI_DEPO_NAME = 'sanayi depo'

function normalizeDepotName(name: string | null | undefined) {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Demirbaş ürün tipi. Yazım farkları (demirbaş, DEMİRBAŞ, demirbas) aynı sayılır. */
export function isDemirbasProductType(value: string | null | undefined) {
  const normalized = (value || '')
    .trim()
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
  return normalized === 'demirbas' || normalized.includes('demirbas')
}

type ConditionBreakdown = Record<string, number>

function readBreakdown(value: unknown): ConditionBreakdown {
  const base: ConditionBreakdown = { yeni: 0, kullanılmış: 0, hek: 0, arızalı: 0 }
  if (!value || typeof value !== 'object') return base
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    base[key] = Number(raw) || 0
  }
  return base
}

function subtractBreakdown(breakdown: ConditionBreakdown, condition: string, amount: number) {
  const next = { ...breakdown }
  let left = amount
  const keys = [condition, ...Object.keys(next).filter((key) => key !== condition)]
  for (const key of keys) {
    if (left <= 0) break
    const current = Number(next[key] || 0)
    const take = Math.min(current, left)
    next[key] = current - take
    left -= take
  }
  return next
}

function addBreakdown(breakdown: ConditionBreakdown, condition: string, amount: number) {
  const next = { ...breakdown }
  next[condition] = Number(next[condition] || 0) + amount
  return next
}

export type CatalogShipmentTransfer = {
  sourceWarehouseId: string
  sourceWarehouseName: string
  destinationWarehouseId: string
  destinationWarehouseName: string
  quantity: number
  moved: boolean
  rollback: () => Promise<void>
}

/**
 * Katalog ürünü gönderimi: yalnızca Sanayi Depo'dan düşer, talebin deposuna eklenir.
 * Sanayi Depo'da yoksa veya yetmiyorsa başka depodan stok alınmaz.
 */
export async function transferCatalogShipmentStock(params: {
  productId: string
  destinationWarehouseId: string
  quantity: number
  condition: 'yeni' | 'kullanılmış' | 'hek'
  reason: string
}): Promise<CatalogShipmentTransfer> {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!(params.quantity > 0)) throw new Error('Geçerli bir miktar girin')
  if (!params.destinationWarehouseId) throw new Error('Talebin hedef deposu yok')

  const { data: siteRows, error: siteError } = await supabase
    .from('sites')
    .select('id, name')

  if (siteError) throw new Error('Depo listesi alınamadı')

  const sanayiSite = (siteRows || []).find(
    (site) => normalizeDepotName(site.name) === SANAYI_DEPO_NAME
  )
  if (!sanayiSite) throw new Error('Sanayi Depo bulunamadı')

  const { data: destinationSite } = await supabase
    .from('sites')
    .select('id, name')
    .eq('id', params.destinationWarehouseId)
    .maybeSingle()

  const { data: sanayiRow, error } = await supabase
    .from('warehouse_stock')
    .select('id, warehouse_id, quantity, condition_breakdown')
    .eq('product_id', params.productId)
    .eq('warehouse_id', sanayiSite.id)
    .is('user_id', null)
    .maybeSingle()

  if (error) throw new Error('Stok bilgisi alınamadı')

  const available = Number(sanayiRow?.quantity) || 0
  if (!sanayiRow || available <= 0) {
    throw new Error("Sanayi Depo'da bu ürün yok")
  }
  if (available < params.quantity) {
    throw new Error(`Sanayi Depo'da yeterli stok yok. Mevcut: ${available}`)
  }

  if (sanayiSite.id === params.destinationWarehouseId) {
    return {
      sourceWarehouseId: sanayiSite.id,
      sourceWarehouseName: sanayiSite.name || 'Sanayi Depo',
      destinationWarehouseId: params.destinationWarehouseId,
      destinationWarehouseName: destinationSite?.name || sanayiSite.name || 'Sanayi Depo',
      quantity: params.quantity,
      moved: false,
      rollback: async () => {},
    }
  }

  const source = {
    id: sanayiRow.id,
    warehouseId: sanayiSite.id,
    name: sanayiSite.name || 'Sanayi Depo',
    quantity: available,
    breakdown: readBreakdown(sanayiRow.condition_breakdown),
  }

  const sourceNextQty = source.quantity - params.quantity
  const sourceNextBreakdown = subtractBreakdown(source.breakdown, params.condition, params.quantity)

  const { error: sourceError } = await supabase
    .from('warehouse_stock')
    .update({
      quantity: sourceNextQty,
      condition_breakdown: sourceNextBreakdown,
      last_updated: new Date().toISOString(),
      updated_by: user?.id,
    })
    .eq('id', source.id)

  if (sourceError) throw new Error('Kaynak depo stoğu düşülemedi')

  const { data: destinationStock, error: destinationLookupError } = await supabase
    .from('warehouse_stock')
    .select('id, quantity, condition_breakdown')
    .eq('product_id', params.productId)
    .eq('warehouse_id', params.destinationWarehouseId)
    .is('user_id', null)
    .maybeSingle()

  if (destinationLookupError) {
    await supabase
      .from('warehouse_stock')
      .update({
        quantity: source.quantity,
        condition_breakdown: source.breakdown,
      })
      .eq('id', source.id)
    throw new Error('Hedef depo stoğu okunamadı')
  }

  const destinationPrevious = Number(destinationStock?.quantity) || 0
  const destinationNext = destinationPrevious + params.quantity
  const destinationBreakdown = addBreakdown(
    readBreakdown(destinationStock?.condition_breakdown),
    params.condition,
    params.quantity
  )

  let destinationStockId = destinationStock?.id
  if (destinationStockId) {
    const { error: destinationError } = await supabase
      .from('warehouse_stock')
      .update({
        quantity: destinationNext,
        condition_breakdown: destinationBreakdown,
        last_updated: new Date().toISOString(),
        updated_by: user?.id,
      })
      .eq('id', destinationStockId)
    if (destinationError) {
      await supabase
        .from('warehouse_stock')
        .update({ quantity: source.quantity, condition_breakdown: source.breakdown })
        .eq('id', source.id)
      throw new Error('Hedef depoya stok eklenemedi')
    }
  } else {
    const { data: inserted, error: insertError } = await supabase
      .from('warehouse_stock')
      .insert({
        product_id: params.productId,
        warehouse_id: params.destinationWarehouseId,
        user_id: null,
        quantity: params.quantity,
        condition_breakdown: destinationBreakdown,
        last_updated: new Date().toISOString(),
        updated_by: user?.id,
      })
      .select('id')
      .single()
    if (insertError || !inserted) {
      await supabase
        .from('warehouse_stock')
        .update({ quantity: source.quantity, condition_breakdown: source.breakdown })
        .eq('id', source.id)
      throw new Error('Hedef depoda stok kartı açılamadı')
    }
    destinationStockId = inserted.id
  }

  await supabase.from('stock_movements').insert([
    {
      product_id: params.productId,
      warehouse_id: source.warehouseId,
      movement_type: 'çıkış',
      quantity: params.quantity,
      previous_quantity: source.quantity,
      new_quantity: sourceNextQty,
      reason: params.reason,
      created_by: user?.id,
      product_condition: params.condition,
    },
    {
      product_id: params.productId,
      warehouse_id: params.destinationWarehouseId,
      movement_type: 'giriş',
      quantity: params.quantity,
      previous_quantity: destinationPrevious,
      new_quantity: destinationNext,
      reason: params.reason,
      created_by: user?.id,
      product_condition: params.condition,
    },
  ])

  return {
    sourceWarehouseId: source.warehouseId,
    sourceWarehouseName: source.name || 'Kaynak depo',
    destinationWarehouseId: params.destinationWarehouseId,
    destinationWarehouseName: destinationSite?.name || 'Hedef depo',
    quantity: params.quantity,
    moved: true,
    rollback: async () => {
      await supabase
        .from('warehouse_stock')
        .update({ quantity: source.quantity, condition_breakdown: source.breakdown })
        .eq('id', source.id)
      if (destinationStock?.id) {
        await supabase
          .from('warehouse_stock')
          .update({
            quantity: destinationPrevious,
            condition_breakdown: readBreakdown(destinationStock.condition_breakdown),
          })
          .eq('id', destinationStock.id)
      } else if (destinationStockId) {
        await supabase.from('warehouse_stock').delete().eq('id', destinationStockId)
      }
    },
  }
}

