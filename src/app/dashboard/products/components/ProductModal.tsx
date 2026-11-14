/**
 * ProductModal Component
 * Modern, ferah modal tasarımı - 5 tab ile
 * Tabs: Ürün Bilgileri, Resimler, Stok Durumu, Stok İşlemleri, Stok Geçmişi
 */

'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/loading'
import {
  Info,
  Image as ImageIcon,
  Package,
  TrendingUp,
  History,
  X,
  TrendingDown,
  AlertCircle,
  Trash2,
  Check,
  Ban,
} from 'lucide-react'
import {
  useProduct,
  usePendingProductDeletionRequest,
  useApproveProductDeletionRequest,
  useRejectProductDeletionRequest,
} from '../hooks'
import { useQuery } from '@tanstack/react-query'
import { fetchStockByProduct, fetchStockMovements } from '@/services/stock.service'
import type { ProductModalTab } from '../hooks/useProductModal'
import { ProductForm } from './ProductForm'
import { StockOperationsForm } from './StockOperationsForm'
import { ProductInfoTab, ProductImagesTab, ProductStockTab, ProductHistoryTab } from './tabs'

interface ProductModalProps {
  isOpen: boolean
  productId: string | null
  activeTab: ProductModalTab
  mode?: 'view' | 'edit' | 'create'
  onClose: () => void
  onTabChange: (tab: ProductModalTab) => void
  onSave?: (data: any) => void
  isSaving?: boolean
  selectedProductIds?: string[]
  defaultWarehouseId?: string
  /** Stok işlemi, geçmiş ve zimmet değiştirme. Kapalıysa yalnızca inceleme. */
  canOperateStock?: boolean
  /** Depo yöneticisi: Stok İşlemleri sekmesinde yalnızca stok girişi. */
  inboundOnly?: boolean
  /** Operasyon rolü: giriş, düzeltme, zimmet ve transfer. */
  depotOperate?: boolean
  /** inboundOnly veya depotOperate iken işlem yapılacak depolar. */
  inboundWarehouseIds?: string[]
  /** Depoya bağlı kullanıcı: stok durumu yalnızca bu depolarla sınırlı */
  scopeWarehouseIds?: string[]
  /** manage yetkili / canManageProducts: bekleyen silme talebini onaylayıp/reddedebilir. */
  canReviewProductDeletion?: boolean
}

export function ProductModal({
  isOpen,
  productId,
  activeTab,
  mode = 'view',
  onClose,
  onTabChange,
  onSave,
  isSaving = false,
  selectedProductIds = [],
  defaultWarehouseId,
  canOperateStock = true,
  inboundOnly = false,
  depotOperate = false,
  inboundWarehouseIds,
  scopeWarehouseIds,
  canReviewProductDeletion = false,
}: ProductModalProps) {
  const { data: product, isLoading } = useProduct(productId)
  const isBulkOperation = selectedProductIds.length > 1

  // Bekleyen silme talebi (operate talep etti, manage onaylar/reddeder)
  const { data: pendingDeletionRequest } = usePendingProductDeletionRequest(
    productId,
    isOpen && mode === 'view' && !isBulkOperation
  )
  const approveDeletionMutation = useApproveProductDeletionRequest()
  const rejectDeletionMutation = useRejectProductDeletionRequest()

  const handleApproveDeletion = () => {
    if (!pendingDeletionRequest) return
    if (!window.confirm('Bu ürünü silmeyi onaylıyor musunuz? Ürün listelerden kaldırılır.')) return
    approveDeletionMutation.mutate(
      { requestId: pendingDeletionRequest.id },
      {
        onSuccess: () => {
          alert('✅ Silme talebi onaylandı. Ürün artık listelerde görünmeyecek.')
          onClose()
        },
        onError: (error) => {
          const message = error instanceof Error ? error.message : 'Talep onaylanamadı'
          alert(`❌ Hata: ${message}`)
        },
      }
    )
  }

  const handleRejectDeletion = () => {
    if (!pendingDeletionRequest) return
    if (!window.confirm('Bu silme talebini reddetmek istediğinize eminsiniz?')) return
    rejectDeletionMutation.mutate(
      { requestId: pendingDeletionRequest.id },
      {
        onSuccess: () => alert('Silme talebi reddedildi.'),
        onError: (error) =>
          alert(`❌ Hata: ${error instanceof Error ? error.message : 'Talep reddedilemedi'}`),
      }
    )
  }

  // Stok verileri
  const { data: stockData, isFetching: stockFetching } = useQuery({
    queryKey: ['product-stock', productId],
    queryFn: () => (productId ? fetchStockByProduct(productId) : null),
    enabled: !!productId && isOpen,
  })

  // Stok hareketleri (info ve history tablarında kullanılıyor)
  const historyWarehouseIds = (inboundWarehouseIds?.length ? inboundWarehouseIds : scopeWarehouseIds)?.filter(Boolean) ?? []
  const canViewHistory = canOperateStock || depotOperate || inboundOnly
  const { data: movementsData } = useQuery({
    queryKey: ['stock-movements', productId, historyWarehouseIds.join(','), canOperateStock],
    queryFn: () =>
      productId
        ? fetchStockMovements(
            {
              productId,
              warehouseIds: !canOperateStock && historyWarehouseIds.length > 0 ? historyWarehouseIds : undefined,
              includeOwnMovements: !canOperateStock,
            },
            1,
            50
          )
        : null,
    enabled: !!productId && canViewHistory && (activeTab === 'history' || activeTab === 'info'),
  })

  // Zimmet kayıtları (history tabında kullanılıyor)
  const { data: inventoryData } = useQuery({
    queryKey: ['product-inventory', productId, historyWarehouseIds.join(','), canOperateStock],
    queryFn: async () => {
      if (!productId) return null
      const supabase = (await import('@/lib/supabase/client')).createClient()
      let query = supabase
        .from('user_inventory')
        .select(`
          *,
          user:profiles!user_inventory_user_id_fkey(id, full_name, email),
          assigned_by_profile:profiles!user_inventory_assigned_by_fkey(id, full_name, email)
        `)
        .eq('product_id', productId)
        .order('assigned_date', { ascending: false })

      if (!canOperateStock && historyWarehouseIds.length > 0) {
        query = query.in('source_warehouse_id', historyWarehouseIds)
      }

      const { data, error } = await query
      
      if (error) throw error
      return data
    },
    enabled: !!productId && canViewHistory && activeTab === 'history',
  })

  // Seri numaraları (info tabında kullanılıyor)
  const { data: serialNumbers } = useQuery({
    queryKey: ['product-serial-numbers', productId],
    queryFn: async () => {
      if (!productId) return null
      const supabase = (await import('@/lib/supabase/client')).createClient()
      
      // Aktif zimmetlerdeki seri numaraları
      const { data: activeSerials, error: activeError } = await supabase
        .from('user_inventory')
        .select('serial_number, user_id, profiles!user_inventory_user_id_fkey(full_name)')
        .eq('product_id', productId)
        .eq('status', 'active')
        .not('serial_number', 'is', null)
      
      if (activeError) throw activeError
      
      // Bekleyen zimmetlerdeki seri numaraları
      const { data: pendingSerials, error: pendingError } = await supabase
        .from('pending_user_inventory')
        .select('serial_number, user_id, profiles!pending_user_inventory_user_id_fkey(full_name)')
        .eq('product_id', productId)
        .not('serial_number', 'is', null)
      
      if (pendingError) throw pendingError
      
      // Veriyi düzgün formata çevir
      const formatSerials = (data: any[]) => {
        return data.map(item => ({
          serial_number: item.serial_number,
          user: item.profiles ? { full_name: item.profiles.full_name } : undefined
        }))
      }
      
      return {
        active: formatSerials(activeSerials || []),
        pending: formatSerials(pendingSerials || [])
      }
    },
    enabled: !!productId && activeTab === 'info',
  })

  // Create modunda productId olması gerekmez
  if (!isOpen) return null

  const warehouseScope = scopeWarehouseIds?.filter(Boolean) ?? []
  const isWarehouseScopedUser = warehouseScope.length > 0
  const scopedProductStocks = (product?.warehouse_stocks || []).filter((stock) => {
    if (!isWarehouseScopedUser) return true
    return Boolean(stock.warehouse_id && warehouseScope.includes(stock.warehouse_id))
  })
  const scopedShelfByWarehouse = new Map<string, number>()
  for (const stock of scopedProductStocks) {
    if (stock.user_id != null || !stock.warehouse_id) continue
    scopedShelfByWarehouse.set(
      stock.warehouse_id,
      (scopedShelfByWarehouse.get(stock.warehouse_id) || 0) + (Number(stock.quantity) || 0)
    )
  }
  const zimmetByWarehouse = product?.zimmet_by_warehouse || {}
  let scopedFreeQty = 0
  for (const [warehouseId, shelf] of scopedShelfByWarehouse) {
    scopedFreeQty += Math.max(0, shelf - (Number(zimmetByWarehouse[warehouseId]) || 0))
  }
  const totalStock = isWarehouseScopedUser
    ? scopedFreeQty
    : product?.available_stock ?? product?.total_stock ?? 0
  const hasLowStock = scopedProductStocks.some(
    (stock) => stock.min_stock_level && stock.quantity <= stock.min_stock_level
  )

  // Stok durumu
  const getStockStatus = () => {
    if (totalStock === 0)
      return { text: 'Stokta Yok', color: 'bg-red-50 text-red-600', icon: AlertCircle }
    if (hasLowStock)
      return { text: 'Düşük Stok', color: 'bg-orange-50 text-orange-600', icon: TrendingDown }
    return { text: 'Stokta Var', color: 'bg-green-50 text-green-600', icon: TrendingUp }
  }

  const stockStatus = getStockStatus()
  const StockIcon = stockStatus.icon
  const showMovements = canOperateStock || inboundOnly || depotOperate
  const showHistory = canViewHistory
  const visibleTab =
    (!showMovements && activeTab === 'movements') || (!showHistory && activeTab === 'history')
      ? 'stock'
      : activeTab

  // Edit veya create modunda form göster
  const showForm = mode === 'edit' || mode === 'create'

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="!max-w-[1200px] !max-h-[90vh] h-[90vh] !bg-white p-0 rounded-3xl w-[90vw] sm:!max-w-[1200px] border border-gray-200 shadow-2xl gap-0"
      >
        {isLoading && mode !== 'create' ? (
          <div className="flex items-center justify-center py-16">
            <Loading size="lg" text="Ürün yükleniyor..." />
          </div>
        ) : (
          <div className="flex flex-col h-full bg-white rounded-3xl overflow-hidden">
            {/* Header */}
            <DialogHeader className="px-8 py-6 border-b border-gray-100 bg-white flex-shrink-0 rounded-t-3xl">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <DialogTitle className="text-3xl font-semibold text-gray-900 mb-1 tracking-tight">
                    {mode === 'create'
                      ? 'Yeni Ürün Ekle'
                      : mode === 'edit'
                      ? 'Ürün Düzenle'
                      : isBulkOperation
                      ? `Toplu Stok İşlemi (${selectedProductIds.length} ürün)`
                      : product?.name}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    {mode === 'create'
                      ? 'Yeni ürün bilgilerini girin'
                      : mode === 'edit'
                      ? 'Ürün bilgilerini düzenleyin'
                      : isBulkOperation
                      ? 'Seçili ürünler için toplu stok işlemi yapın'
                      : 'Ürün detaylarını görüntüleyin'}
                  </DialogDescription>
                  {isBulkOperation && (
                    <div className="mt-2">
                      <Badge className="bg-primary-50 text-primary-700 border-primary-200 rounded-full px-4 py-2">
                        <Package className="w-4 h-4 mr-2" />
                        {selectedProductIds.length} ürün seçili - Toplu işlem modu
                      </Badge>
                    </div>
                  )}
                  {product && mode === 'view' && !isBulkOperation && (
                    <div className="flex items-center gap-2 flex-wrap mt-2">
                      {product.brand && (
                        <Badge variant="secondary" className="bg-gray-100/80 text-gray-700 border-0 rounded-full px-3 py-1">
                          {product.brand.name}
                        </Badge>
                      )}
                      {product.sku && (
                        <span className="text-sm text-gray-500 font-medium">SKU: {product.sku}</span>
                      )}
                      <Badge className={`${stockStatus.color} border-0 rounded-full px-3 py-1`}>
                        <StockIcon className="w-3 h-3 mr-1" />
                        {stockStatus.text}
                      </Badge>
                    </div>
                  )}
                  {(mode === 'create' || mode === 'edit') && (
                    <p className="text-sm text-gray-500 font-normal mt-1">
                      {mode === 'create' ? 'Yeni ürün bilgilerini girin' : 'Ürün bilgilerini düzenleyin'}
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onClose}
                  className="rounded-full h-10 w-10 p-0 hover:bg-gray-100/80 transition-all"
                >
                  <X className="w-5 h-5 text-gray-500" />
                </Button>
              </div>
            </DialogHeader>

            {/* Silme Talebi Banner */}
            {pendingDeletionRequest && !showForm && (
              <div className="px-8 py-4 bg-red-50 border-b border-red-100 flex-shrink-0">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-red-800">
                        {canReviewProductDeletion
                          ? 'Bu ürün için silme talebi var'
                          : 'Silme talebiniz onay bekliyor'}
                      </p>
                      <p className="text-sm text-red-700 mt-0.5">{pendingDeletionRequest.reason}</p>
                      {pendingDeletionRequest.requester?.full_name && (
                        <p className="text-xs text-red-500 mt-1">
                          Talep eden: {pendingDeletionRequest.requester.full_name}
                        </p>
                      )}
                    </div>
                  </div>
                  {canReviewProductDeletion && (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleApproveDeletion}
                        disabled={approveDeletionMutation.isPending || rejectDeletionMutation.isPending}
                        className="rounded-full bg-red-600 hover:bg-red-700 text-white gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        Onayla
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleRejectDeletion}
                        disabled={approveDeletionMutation.isPending || rejectDeletionMutation.isPending}
                        className="rounded-full gap-1.5"
                      >
                        <Ban className="w-4 h-4" />
                        Reddet
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tabs */}
            <Tabs
              value={visibleTab}
              onValueChange={(value) => {
                const next = value as ProductModalTab
                if (!showMovements && next === 'movements') return
                if (!showHistory && next === 'history') return
                onTabChange(next)
              }}
              className="flex-1 flex flex-col min-h-0"
            >
              <TabsList className="w-full justify-start px-8 py-6 bg-gray-50 border-b border-gray-100 gap-3 flex-shrink-0">
                <TabsTrigger 
                  value="info" 
                  className="gap-2.5 data-[state=active]:bg-bordeaux data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:bg-white data-[state=inactive]:hover:bg-gray-100 data-[state=inactive]:border data-[state=inactive]:border-gray-200 rounded-2xl px-6 py-3.5 transition-all duration-200 font-medium text-base min-h-[48px]"
                >
                  <Info className="w-5 h-5" />
                  <span>Bilgiler</span>
                </TabsTrigger>
                <TabsTrigger 
                  value="images" 
                  className="gap-2.5 data-[state=active]:bg-bordeaux data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:bg-white data-[state=inactive]:hover:bg-gray-100 data-[state=inactive]:border data-[state=inactive]:border-gray-200 rounded-2xl px-6 py-3.5 transition-all duration-200 font-medium text-base min-h-[48px] disabled:opacity-40 disabled:cursor-not-allowed" 
                  disabled={showForm}
                >
                  <ImageIcon className="w-5 h-5" />
                  <span>Resimler</span>
                </TabsTrigger>
                <TabsTrigger 
                  value="stock" 
                  className="gap-2.5 data-[state=active]:bg-bordeaux data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:bg-white data-[state=inactive]:hover:bg-gray-100 data-[state=inactive]:border data-[state=inactive]:border-gray-200 rounded-2xl px-6 py-3.5 transition-all duration-200 font-medium text-base min-h-[48px] disabled:opacity-40 disabled:cursor-not-allowed" 
                  disabled={showForm}
                >
                  <Package className="w-5 h-5" />
                  <span>Stok Durumu</span>
                </TabsTrigger>
                {showMovements && (
                  <TabsTrigger 
                    value="movements" 
                    className="gap-2.5 data-[state=active]:bg-bordeaux data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:bg-white data-[state=inactive]:hover:bg-gray-100 data-[state=inactive]:border data-[state=inactive]:border-gray-200 rounded-2xl px-6 py-3.5 transition-all duration-200 font-medium text-base min-h-[48px] disabled:opacity-40 disabled:cursor-not-allowed" 
                    disabled={showForm}
                  >
                    <TrendingUp className="w-5 h-5" />
                    <span>Stok İşlemleri</span>
                  </TabsTrigger>
                )}
                {showHistory && (
                  <TabsTrigger 
                    value="history" 
                    className="gap-2.5 data-[state=active]:bg-bordeaux data-[state=active]:text-white data-[state=active]:shadow-sm data-[state=inactive]:bg-white data-[state=inactive]:hover:bg-gray-100 data-[state=inactive]:border data-[state=inactive]:border-gray-200 rounded-2xl px-6 py-3.5 transition-all duration-200 font-medium text-base min-h-[48px] disabled:opacity-40 disabled:cursor-not-allowed" 
                    disabled={showForm}
                  >
                    <History className="w-5 h-5" />
                    <span>Geçmiş</span>
                  </TabsTrigger>
                )}
              </TabsList>

              <div className="flex-1 overflow-y-auto bg-white min-h-0 rounded-b-3xl">
                {/* Ürün Bilgileri Tab */}
                <TabsContent value="info" className="p-8 space-y-6 m-0">
                  {showForm ? (
                    <ProductForm
                      product={product}
                      onSubmit={onSave!}
                      onCancel={onClose}
                      isSaving={isSaving}
                    />
                  ) : product ? (
                    <ProductInfoTab
                      product={product}
                      movementsData={canViewHistory ? movementsData : null}
                      serialNumbers={serialNumbers}
                    />
                  ) : null}
                </TabsContent>

                {/* Resimler Tab */}
                <TabsContent value="images" className="p-8 m-0 space-y-6">
                  {product && <ProductImagesTab product={product} />}
                </TabsContent>

                {/* Stok Durumu Tab */}
                <TabsContent value="stock" className="p-8 m-0 space-y-6">
                  <ProductStockTab 
                    product={product} 
                    stockData={
                      isWarehouseScopedUser
                        ? (stockData || []).filter(
                            (stock) =>
                              stock.warehouse_id && warehouseScope.includes(stock.warehouse_id)
                          )
                        : stockData || []
                    }
                    stockLoading={stockFetching && !stockData}
                    totalStock={totalStock}
                    readOnly={!canOperateStock}
                    scopeWarehouseIds={isWarehouseScopedUser ? warehouseScope : undefined}
                  />
                </TabsContent>

                {/* Stok İşlemleri Tab */}
                {showMovements && (
                <TabsContent value="movements" className="p-8 m-0">
                  {product ? (
                    <StockOperationsForm
                      productId={product.id}
                      productName={product.name}
                      productUnit={product.unit}
                      productSku={product.sku}
                      productBrand={product.brand?.name}
                      productType={product.product_type}
                      unitPrice={product.unit_price}
                      currency={product.currency}
                      defaultWarehouseId={defaultWarehouseId}
                      allowedOperations={
                        depotOperate
                          ? ['giriş', 'düzeltme', 'zimmet', 'transfer', 'sil']
                          : inboundOnly
                            ? ['giriş', 'zimmet']
                            : undefined
                      }
                      warehouseIds={depotOperate || inboundOnly ? inboundWarehouseIds : undefined}
                      zimmetMode={inboundOnly && !depotOperate ? 'sub' : 'primary'}
                      onSuccess={() => {
                        // Stok güncellendiğinde diğer tabları da yenile
                        onTabChange('stock')
                      }}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center py-16">
                      <div className="w-20 h-20 rounded-full bg-gray-100 flex items-center justify-center mb-4">
                        <TrendingUp className="w-10 h-10 text-gray-400" />
                      </div>
                      <p className="text-gray-500 text-lg font-medium">Ürün yükleniyor...</p>
                    </div>
                  )}
                </TabsContent>
                )}

                {/* Geçmiş Tab */}
                {showHistory && (
                <TabsContent value="history" className="p-8 m-0">
                  <ProductHistoryTab product={product} movementsData={movementsData} inventoryData={inventoryData} />
                </TabsContent>
                )}
              </div>
            </Tabs>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
