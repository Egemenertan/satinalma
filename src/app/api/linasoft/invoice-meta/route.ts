import { NextResponse } from 'next/server'
import { requireInvoiceViewer } from '@/lib/linasoft/invoice-auth'
import { fetchDepoListesi, fetchFaturaSubeListesi, fetchKdvListesi, fetchProjeListesi, fetchStokBirimListesi } from '@/lib/linasoft/client'

export const runtime = 'nodejs'

const DEFAULT_FIRMA_ID = 1

/**
 * GET /api/linasoft/invoice-meta?firmaId=1
 *
 * Fatura formunun ihtiyaç duyduğu referans listeleri: KDV oranları, stok
 * birimleri ve (varsa yetki) fatura şubesi / depo listesi. Şube ve depo
 * listesi API kullanıcısında yetkisiz olabilir; bu durumda boş dizi ve
 * `available: false` döner, form elle giriş alanına düşer.
 */
export async function GET(request: Request) {
  const auth = await requireInvoiceViewer()
  if (!auth.viewer) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const url = new URL(request.url)
  const firmaIdParam = url.searchParams.get('firmaId')
  const firmaId = firmaIdParam && /^\d+$/.test(firmaIdParam) ? Number(firmaIdParam) : DEFAULT_FIRMA_ID

  const [kdv, birim, projeler, subeResult, depoResult] = await Promise.all([
    fetchKdvListesi().catch(() => []),
    fetchStokBirimListesi(firmaId).catch(() => []),
    fetchProjeListesi(firmaId).catch(() => []),
    fetchFaturaSubeListesi(firmaId).then((data) => ({ available: true, data })).catch(() => ({ available: false, data: [] as Awaited<ReturnType<typeof fetchFaturaSubeListesi>> })),
    fetchDepoListesi(firmaId).then((data) => ({ available: true, data })).catch(() => ({ available: false, data: [] as Awaited<ReturnType<typeof fetchDepoListesi>> })),
  ])

  return NextResponse.json({
    kdvListesi: kdv,
    stokBirimListesi: birim,
    projeListesi: projeler,
    faturaSubeListesi: subeResult.data,
    faturaSubeAvailable: subeResult.available,
    depoListesi: depoResult.data,
    depoAvailable: depoResult.available,
  })
}
