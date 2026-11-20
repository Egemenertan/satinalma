import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'

/** Linasoft'a fatura okuma/gönderme işlemlerini yalnızca bu roller yapabilir. */
export const LINASOFT_INVOICE_ALLOWED_ROLES = ['admin', 'purchasing_officer']

export type InvoiceViewer = {
  userId: string
  role: string
  supabase: SupabaseClient
}

/**
 * NOT: Bu tip kasıtlı olarak `{ ok: true }` / `{ ok: false }` ayrımlı birleşim
 * (discriminated union) OLARAK kurulmuyor. Projenin tsconfig'i `strict: false`
 * çalıştığı için (ki bu, mevcut davranışı bozmamak adına değiştirilmiyor),
 * bu TypeScript sürümünde boolean alanlı ayrımlı birleşimlerde tip daraltma
 * hatalı sonuç veriyor. Bunun yerine `viewer` alanının null olup olmamasına
 * göre daraltma yapıyoruz; bu, strict:false altında da güvenilir çalışır.
 */
export type InvoiceAuthResult = {
  viewer: InvoiceViewer | null
  status: number
  error: string | null
}

/** Oturum ve rol kontrolünü tek yerden yapar; tüm Linasoft fatura işleme route'ları bunu kullanır. */
export async function requireInvoiceViewer(): Promise<InvoiceAuthResult> {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return { viewer: null, status: 401, error: 'Oturum bulunamadı. Lütfen tekrar giriş yapın.' }
  }

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (!profile || !LINASOFT_INVOICE_ALLOWED_ROLES.includes(profile.role)) {
    return { viewer: null, status: 403, error: 'Bu özelliğe erişim yetkiniz yok.' }
  }

  return { viewer: { userId: user.id, role: profile.role, supabase }, status: 200, error: null }
}
