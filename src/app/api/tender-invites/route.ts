import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  generateInviteToken,
  generateNumericPin,
  hashInviteToken,
  hashPin,
} from '@/lib/tender-invite-security'

const ALLOWED_ROLES = new Set(['purchasing_officer', 'admin'])

async function requirePurchasingAuth() {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return { error: NextResponse.json({ error: 'Oturum doğrulanamadı' }, { status: 401 }) }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, full_name, email, role')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile || !ALLOWED_ROLES.has(String(profile.role))) {
    return {
      error: NextResponse.json(
        { error: 'Bu işlem için yalnızca Satın Alma Sorumlusu veya Admin yetkilidir' },
        { status: 403 }
      ),
    }
  }

  return { supabase, user, profile }
}

/** GET /api/tender-invites?tenderRequestId=... */
export async function GET(request: NextRequest) {
  const auth = await requirePurchasingAuth()
  if ('error' in auth) return auth.error

  const tenderRequestId = request.nextUrl.searchParams.get('tenderRequestId')?.trim()
  if (!tenderRequestId) {
    return NextResponse.json({ error: 'tenderRequestId gerekli' }, { status: 400 })
  }

  const { data, error } = await auth.supabase
    .from('tender_quote_invites')
    .select(
      'id, tender_request_id, label, has_pin, allow_multiple, max_submissions, submission_count, expires_at, revoked_at, created_by, created_by_name, created_at'
    )
    .eq('tender_request_id', tenderRequestId)
    .order('created_at', { ascending: false })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ invites: data || [] })
}

/** POST /api/tender-invites — Yeni güvenli tedarikçi davet linki üretir */
export async function POST(request: NextRequest) {
  const auth = await requirePurchasingAuth()
  if ('error' in auth) return auth.error

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Geçersiz istek gövdesi' }, { status: 400 })
  }

  const tenderRequestId = String(body?.tenderRequestId || '').trim()
  if (!tenderRequestId) {
    return NextResponse.json({ error: 'tenderRequestId gerekli' }, { status: 400 })
  }

  const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 120) : null
  const allowMultiple = body?.allowMultiple !== false
  const expiresInDays = Math.min(90, Math.max(1, Number(body?.expiresInDays || 7)))
  const requirePin = Boolean(body?.requirePin)
  const customPin =
    typeof body?.customPin === 'string' ? body.customPin.trim() : ''

  let plainPin: string | null = null
  let pinSalt: string | null = null
  let pinHash: string | null = null

  if (requirePin) {
    if (customPin && !/^\d{4,8}$/.test(customPin)) {
      return NextResponse.json(
        { error: 'Erişim kodu 4 ile 8 hane arasında yalnızca rakam olmalıdır' },
        { status: 400 }
      )
    }
    plainPin = customPin || generateNumericPin(6)
    const hashed = hashPin(plainPin)
    pinSalt = hashed.salt
    pinHash = hashed.hash
  }

  const rawToken = generateInviteToken()
  const tokenHash = hashInviteToken(rawToken)
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString()
  const maxSubmissions = allowMultiple ? null : 1

  const actorName =
    auth.profile.full_name || auth.profile.email || auth.user.email || 'Satın Alma'

  const { data: invite, error } = await auth.supabase
    .from('tender_quote_invites')
    .insert({
      tender_request_id: tenderRequestId,
      token_hash: tokenHash,
      label: label || null,
      has_pin: requirePin,
      pin_salt: pinSalt,
      pin_hash: pinHash,
      allow_multiple: allowMultiple,
      max_submissions: maxSubmissions,
      expires_at: expiresAt,
      created_by: auth.user.id,
      created_by_name: actorName,
    })
    .select(
      'id, tender_request_id, label, has_pin, allow_multiple, max_submissions, submission_count, expires_at, revoked_at, created_by, created_by_name, created_at'
    )
    .single()

  if (error || !invite) {
    return NextResponse.json(
      { error: error?.message || 'Davet linki oluşturulamadı' },
      { status: 500 }
    )
  }

  const origin =
    request.headers.get('origin') ||
    process.env.NEXT_PUBLIC_APP_URL ||
    new URL(request.url).origin
  const shareUrl = `${origin.replace(/\/$/, '')}/teklif/${rawToken}`

  return NextResponse.json({
    invite,
    shareUrl,
    pin: plainPin,
  })
}

/** PATCH /api/tender-invites — Aktif bir davet linkini iptal eder (revoke) */
export async function PATCH(request: NextRequest) {
  const auth = await requirePurchasingAuth()
  if ('error' in auth) return auth.error

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Geçersiz istek gövdesi' }, { status: 400 })
  }

  const inviteId = String(body?.inviteId || '').trim()
  if (!inviteId) {
    return NextResponse.json({ error: 'inviteId gerekli' }, { status: 400 })
  }

  const { error } = await auth.supabase
    .from('tender_quote_invites')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', inviteId)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
