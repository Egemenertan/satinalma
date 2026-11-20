import { NextResponse } from 'next/server'
import { requireInvoiceViewer } from '@/lib/linasoft/invoice-auth'
import { searchLinasoftProducts, searchLinasoftSuppliers } from '@/lib/linasoft/invoice-match'

export const runtime = 'nodejs'

const DEFAULT_FIRMA_ID = 1

/**
 * GET /api/linasoft/invoice-search?type=supplier|product&q=...&firmaId=1
 *
 * AI eşleştirmesi yanlış/eksik olduğunda kullanıcının elle arayıp
 * düzeltebilmesi için Linasoft cari/stok kartlarında arama yapar.
 */
export async function GET(request: Request) {
  const auth = await requireInvoiceViewer()
  if (!auth.viewer) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const url = new URL(request.url)
  const type = url.searchParams.get('type')
  const query = url.searchParams.get('q') || ''
  const firmaIdParam = url.searchParams.get('firmaId')
  const firmaId = firmaIdParam && /^\d+$/.test(firmaIdParam) ? Number(firmaIdParam) : DEFAULT_FIRMA_ID

  if (type !== 'supplier' && type !== 'product') {
    return NextResponse.json({ error: 'Geçersiz arama türü.' }, { status: 400 })
  }

  try {
    if (type === 'supplier') {
      const results = await searchLinasoftSuppliers(firmaId, query)
      return NextResponse.json({ results })
    }
    const results = await searchLinasoftProducts(firmaId, query)
    return NextResponse.json({ results })
  } catch {
    return NextResponse.json({ error: 'Linasoft araması başarısız oldu. Tekrar deneyin.' }, { status: 502 })
  }
}
