/**
 * ProductDeletionRequestsPanel
 * Manage yetkili kullanıcıya tüm bekleyen ürün silme taleplerini tek bir yerden
 * toplu olarak gösterir; her satırdan doğrudan onayla/reddet yapılabilir.
 */

'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/loading'
import { Check, Ban, Trash2, Package } from 'lucide-react'
import Image from 'next/image'
import {
  useAllPendingProductDeletionRequests,
  useApproveProductDeletionRequest,
  useRejectProductDeletionRequest,
} from '../hooks'

interface ProductDeletionRequestsPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null = manage-all (tüm talepler); dizi = yalnızca bu depolara + depo bağımsız talepler. */
  allowedWarehouseIds: string[] | null
  onProductClick?: (productId: string) => void
}

function formatRequestDate(value: string) {
  return new Date(value).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function ProductDeletionRequestsPanel({
  open,
  onOpenChange,
  allowedWarehouseIds,
  onProductClick,
}: ProductDeletionRequestsPanelProps) {
  const { data: requests, isLoading } = useAllPendingProductDeletionRequests(
    allowedWarehouseIds,
    open
  )
  const approveMutation = useApproveProductDeletionRequest()
  const rejectMutation = useRejectProductDeletionRequest()
  const isMutating = approveMutation.isPending || rejectMutation.isPending

  const handleApprove = (requestId: string, productName: string) => {
    if (!window.confirm(`"${productName}" ürününü silmeyi onaylıyor musunuz? Ürün listelerden kaldırılır.`)) {
      return
    }
    approveMutation.mutate(
      { requestId },
      {
        onError: (error) => {
          alert(`❌ Hata: ${error instanceof Error ? error.message : 'Talep onaylanamadı'}`)
        },
      }
    )
  }

  const handleReject = (requestId: string) => {
    if (!window.confirm('Bu silme talebini reddetmek istediğinize eminsiniz?')) return
    rejectMutation.mutate(
      { requestId },
      {
        onError: (error) => {
          alert(`❌ Hata: ${error instanceof Error ? error.message : 'Talep reddedilemedi'}`)
        },
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-100 flex-shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg">
            <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center">
              <Trash2 className="w-4 h-4 text-red-600" />
            </div>
            Silme Talepleri
          </DialogTitle>
          <DialogDescription>
            Operate yetkili kullanıcıların oluşturduğu, onayınızı bekleyen ürün silme talepleri.
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-y-auto px-6 py-4 flex-1">
          {isLoading ? (
            <Loading size="sm" text="Talepler yükleniyor..." className="py-10" />
          ) : !requests || requests.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
              <Package className="w-8 h-8 text-gray-300" />
              <p className="text-sm text-gray-500">Bekleyen silme talebi bulunmuyor.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((request) => {
                const productName = request.product?.name || 'Ürün'
                const primaryImage = request.product?.images?.[0]
                return (
                  <div
                    key={request.id}
                    className="rounded-xl border border-red-100 bg-red-50/60 p-4"
                  >
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-white flex items-center justify-center border border-gray-200 flex-shrink-0">
                          {primaryImage ? (
                            <Image src={primaryImage} alt={productName} fill className="object-cover" sizes="48px" />
                          ) : (
                            <Package className="w-5 h-5 text-gray-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          {onProductClick ? (
                            <button
                              type="button"
                              onClick={() => onProductClick(request.product_id)}
                              className="text-sm font-semibold text-gray-900 hover:underline text-left"
                            >
                              {productName}
                            </button>
                          ) : (
                            <p className="text-sm font-semibold text-gray-900">{productName}</p>
                          )}
                          <p className="text-sm text-red-700 mt-0.5">{request.reason}</p>
                          <p className="text-xs text-gray-500 mt-1">
                            {request.requester?.full_name && (
                              <>Talep eden: {request.requester.full_name} · </>
                            )}
                            {formatRequestDate(request.created_at)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleApprove(request.id, productName)}
                          disabled={isMutating}
                          className="rounded-full bg-red-600 hover:bg-red-700 text-white gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          Onayla
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleReject(request.id)}
                          disabled={isMutating}
                          className="rounded-full gap-1.5"
                        >
                          <Ban className="w-4 h-4" />
                          Reddet
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
