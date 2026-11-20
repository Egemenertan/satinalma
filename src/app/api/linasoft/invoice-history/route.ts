import { NextResponse } from 'next/server'
import { requireInvoiceViewer } from '@/lib/linasoft/invoice-auth'

export const runtime = 'nodejs'

const LIST_COLUMNS =
  'id, created_at, supplier_name, invoice_no, invoice_date, grand_total, price_basis, status, linasoft_fis_no'

export async function GET(request: Request) {
  const auth = await requireInvoiceViewer()
  if (!auth.viewer) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const id = new URL(request.url).searchParams.get('id')
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: 'Geçersiz kayıt.' }, { status: 400 })
    }
    const { data, error } = await auth.viewer.supabase
      .from('linasoft_invoice_scans')
      .select(`${LIST_COLUMNS}, error_message, snapshot`)
      .eq('id', id)
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'Geçmiş okunamadı.' }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Fatura bulunamadı.' }, { status: 404 })
    return NextResponse.json({ scan: data })
  }

  const { data, error } = await auth.viewer.supabase
    .from('linasoft_invoice_scans')
    .select(LIST_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(80)

  if (error) return NextResponse.json({ error: 'Geçmiş okunamadı.' }, { status: 500 })
  return NextResponse.json({ scans: data ?? [] })
}
