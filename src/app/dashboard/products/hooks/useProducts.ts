/**
 * useProducts Hook
 * React Query ile products data fetching ve cache yönetimi
 */

import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  fetchProducts,
  fetchProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  fetchProductStats,
  fetchProductsInsightsBundle,
  fetchDepotStockSummary,
  fetchZimmetOwnerOptions,
  requestProductDeletion,
  fetchPendingProductDeletionRequest,
  fetchPendingProductDeletionProductIds,
  fetchAllPendingProductDeletionRequests,
  approveProductDeletionRequest,
  rejectProductDeletionRequest,
  type ProductFilters,
} from '@/services/products.service'
import type { Database } from '@/types/database.types'

type ProductInsert = Database['public']['Tables']['products']['Insert']
type ProductUpdate = Database['public']['Tables']['products']['Update']

/**
 * Products listesi için hook
 */
export function useProducts(
  filters?: ProductFilters,
  page = 1,
  pageSize = 20,
  enabled = true
) {
  return useQuery({
    queryKey: ['products', filters, page, pageSize],
    queryFn: () => fetchProducts(filters, page, pageSize),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30000, // 30 saniye
  })
}

/**
 * Tek bir ürün için hook
 */
export function useProduct(id: string | null) {
  return useQuery({
    queryKey: ['product', id],
    queryFn: () => id ? fetchProductById(id) : null,
    enabled: !!id,
    staleTime: 30000,
  })
}

/**
 * Ürün istatistikleri için hook
 */
export function useProductStats(siteId?: string) {
  return useQuery({
    queryKey: ['product-stats', siteId],
    queryFn: () => fetchProductStats(siteId),
    staleTime: 60000, // 1 dakika
  })
}

/** Ürünler sayfası KPI + grafik özeti (depo filtresine göre) */
export function useProductsInsights(siteId?: string, enabled = true) {
  const sid = siteId && siteId.trim() !== '' ? siteId : undefined
  return useQuery({
    queryKey: ['products-insights-bundle', sid ?? 'all'],
    queryFn: () => fetchProductsInsightsBundle(sid),
    enabled,
    staleTime: 60000,
  })
}

/** Depo kartlarındaki ürün sayısı ve adet */
export function useDepotStockSummary(warehouseIds: string[], enabled = true) {
  const key = [...warehouseIds].filter(Boolean).sort().join(',')
  return useQuery({
    // 'products' altında: stok/zimmet işlemleri listeyle birlikte bunu da tazeler
    queryKey: ['products', 'depot-stock-summary', key],
    queryFn: () => fetchDepotStockSummary(key ? key.split(',') : []),
    enabled: enabled && key !== '',
    staleTime: 60000,
  })
}

/** Zimmetli kişi filtresinin seçenekleri. Dialog her açıldığında yeniden yüklenmez. */
export function useZimmetOwnerOptions(warehouseIds?: string[]) {
  const key = (warehouseIds || []).filter(Boolean).sort().join(',')
  return useQuery({
    queryKey: ['products', 'zimmet-owner-options', key],
    queryFn: () => fetchZimmetOwnerOptions(key ? key.split(',') : undefined),
    staleTime: 5 * 60000,
  })
}

/**
 * Ürün oluşturma mutation
 */
export function useCreateProduct() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (product: ProductInsert) => createProduct(product),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['product-stats'] })
      queryClient.invalidateQueries({ queryKey: ['products-insights-bundle'] })
    },
  })
}

/**
 * Ürün güncelleme mutation
 */
export function useUpdateProduct() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: ProductUpdate }) =>
      updateProduct(id, updates),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['product', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['product-stats'] })
      queryClient.invalidateQueries({ queryKey: ['products-insights-bundle'] })
    },
  })
}

/**
 * Ürün silme mutation
 */
export function useDeleteProduct() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, hardDelete = false }: { id: string; hardDelete?: boolean }) =>
      deleteProduct(id, hardDelete),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['product-stats'] })
      queryClient.invalidateQueries({ queryKey: ['products-insights-bundle'] })
    },
  })
}

/** Bir ürün için bekleyen silme talebi (varsa). ProductModal'da banner göstermek için. */
export function usePendingProductDeletionRequest(productId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['product-deletion-request', productId],
    queryFn: () => (productId ? fetchPendingProductDeletionRequest(productId) : null),
    enabled: enabled && !!productId,
    staleTime: 10000,
  })
}

/** Liste sayfasında "silme talebi var" rozeti göstermek için ürün id seti. */
export function usePendingProductDeletionIds(productIds: string[], enabled = true) {
  const key = [...new Set(productIds.filter(Boolean))].sort().join(',')
  return useQuery({
    queryKey: ['product-deletion-request-ids', key],
    queryFn: () => fetchPendingProductDeletionProductIds(key ? key.split(',') : []),
    enabled: enabled && key !== '',
    staleTime: 10000,
  })
}

/**
 * Manage yetkili kullanıcı: tüm bekleyen silme taleplerini (ürün bilgisiyle) toplu görmek için.
 * `allowedWarehouseIds` null = manage-all (tüm talepler); dizi = yalnızca o depolara ait + depo bağımsız talepler.
 */
export function useAllPendingProductDeletionRequests(
  allowedWarehouseIds: string[] | null,
  enabled = true
) {
  const key = allowedWarehouseIds === null ? 'all' : [...allowedWarehouseIds].sort().join(',')
  return useQuery({
    queryKey: ['product-deletion-requests-all', key],
    queryFn: () => fetchAllPendingProductDeletionRequests(allowedWarehouseIds),
    enabled,
    staleTime: 10000,
  })
}

/** Operate yetkili kullanıcı: ürün silme talebi oluşturur. */
export function useRequestProductDeletion() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      productId,
      warehouseId,
      reason,
    }: {
      productId: string
      warehouseId: string | null
      reason: string
    }) => requestProductDeletion(productId, warehouseId, reason),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['product-deletion-request', variables.productId] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-request-ids'] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-requests-all'] })
    },
  })
}

/** Manage yetkili kullanıcı: silme talebini onaylar (ürün soft-delete olur). */
export function useApproveProductDeletionRequest() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ requestId, note }: { requestId: string; note?: string }) =>
      approveProductDeletionRequest(requestId, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-request'] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-request-ids'] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-requests-all'] })
      queryClient.invalidateQueries({ queryKey: ['product-stats'] })
      queryClient.invalidateQueries({ queryKey: ['products-insights-bundle'] })
    },
  })
}

/** Manage yetkili kullanıcı: silme talebini reddeder (ürün etkilenmez). */
export function useRejectProductDeletionRequest() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ requestId, note }: { requestId: string; note?: string }) =>
      rejectProductDeletionRequest(requestId, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product-deletion-request'] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-request-ids'] })
      queryClient.invalidateQueries({ queryKey: ['product-deletion-requests-all'] })
    },
  })
}








