import { NextResponse, type NextRequest } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { tryCreateServiceRoleClient } from '@/lib/supabase/server'
import {
  INVITE_MAX_FILES,
  checkRateLimit,
  getClientIp,
  hashInviteToken,
  sanitizeUploadFilename,
  validateSupplierFile,
} from '@/lib/tender-invite-security'
import type { TenderFileAttachment, TenderQuoteItemPrice } from '@/types/tender'

const STORAGE_BUCKET = 'satinalma'
const VALID_CURRENCIES = new Set(['TRY', 'USD', 'EUR', 'GBP'])

function getPublicServerSupabaseClient(): any {
  const serviceClient = tryCreateServiceRoleClient()
  if (serviceClient) return serviceClient as any

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null

  return createSupabaseClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

function statusCodeForRpcError(code?: string): number {
  switch (code) {
    case 'INVALID_PIN':
      return 403
    case 'REVOKED':
    case 'EXPIRED':
    case 'ALREADY_USED':
    case 'LIMIT_REACHED':
    case 'TENDER_CLOSED':
      return 410
    case 'VALIDATION':
      return 400
    default:
      return 404
  }
}

/**
 * GET /api/public/tender-invite/[token]
 * SECURITY DEFINER RPC üzerinden dış tedarikçiye YALNIZCA ihale kapsamı,
 * ürün kalemleri, teknik şartname ve fotoğrafları döner.
 * Service role key gerektirmez ve anon'a tablo izni açmaz.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params
  const ip = getClientIp(request)

  const readRate = checkRateLimit(`invite-get:${ip}`, 60, 15 * 60 * 1000)
  if (!readRate.allowed) {
    return NextResponse.json(
      { error: 'Çok fazla istek gönderildi. Lütfen birkaç dakika sonra tekrar deneyin.' },
      { status: 429 }
    )
  }

  if (!token || token.length < 24 || token.length > 128) {
    return NextResponse.json(
      { error: 'Geçersiz teklif bağlantısı', code: 'INVALID_TOKEN' },
      { status: 404 }
    )
  }

  const supabase = getPublicServerSupabaseClient()
  if (!supabase) {
    return NextResponse.json(
      { error: 'Sunucu bağlantı yapılandırması eksik' },
      { status: 503 }
    )
  }

  const tokenHash = hashInviteToken(token)
  const providedPin = request.headers.get('x-invite-pin')?.trim() || null

  if (providedPin) {
    const pinRate = checkRateLimit(`invite-pin:${ip}:${tokenHash.slice(0, 16)}`, 8, 15 * 60 * 1000)
    if (!pinRate.allowed) {
      return NextResponse.json(
        { error: 'Çok fazla hatalı erişim kodu denemesi. Lütfen 15 dakika sonra tekrar deneyin.' },
        { status: 429 }
      )
    }
  }

  const { data: rpcResult, error: rpcError } = await supabase.rpc(
    'get_tender_invite_payload',
    {
      p_token_hash: tokenHash,
      p_pin: providedPin,
    }
  )

  if (rpcError || !rpcResult) {
    console.error('get_tender_invite_payload error:', rpcError)
    return NextResponse.json(
      { error: 'Teklif bağlantısı doğrulanamadı' },
      { status: 500 }
    )
  }

  if (!rpcResult.ok) {
    return NextResponse.json(
      {
        error: rpcResult.error || 'Bağlantı kullanılamıyor',
        code: rpcResult.code,
        requiresPin: Boolean(rpcResult.requiresPin),
      },
      { status: statusCodeForRpcError(rpcResult.code) }
    )
  }

  if (rpcResult.requiresPin) {
    return NextResponse.json({
      requiresPin: true,
      tenderSummary: rpcResult.tenderSummary,
    })
  }

  return NextResponse.json({
    requiresPin: false,
    invite: rpcResult.invite,
    tender: rpcResult.tender,
  })
}

/**
 * POST /api/public/tender-invite/[token]
 * Dış tedarikçinin teklifini ve dosyalarını sunucu tarafında doğrulayıp
 * atomik SECURITY DEFINER RPC ile kaydeder.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params
  const ip = getClientIp(request)

  const submitRate = checkRateLimit(`invite-post:${ip}`, 6, 60 * 60 * 1000)
  if (!submitRate.allowed) {
    return NextResponse.json(
      { error: 'Çok fazla teklif gönderimi yaptınız. Lütfen daha sonra tekrar deneyin.' },
      { status: 429 }
    )
  }

  if (!token || token.length < 24 || token.length > 128) {
    return NextResponse.json(
      { error: 'Geçersiz teklif bağlantısı' },
      { status: 404 }
    )
  }

  const supabase = getPublicServerSupabaseClient()
  if (!supabase) {
    return NextResponse.json(
      { error: 'Sunucu bağlantı yapılandırması eksik' },
      { status: 503 }
    )
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Geçersiz form verisi' }, { status: 400 })
  }

  // Bot honeypot kontrolü
  const honeypot = String(formData.get('website') || '').trim()
  if (honeypot) {
    return NextResponse.json({ success: true })
  }

  const tokenHash = hashInviteToken(token)
  const providedPin =
    String(formData.get('pin') || request.headers.get('x-invite-pin') || '').trim() || null

  // Önce daveti & PIN'i doğrula (dosya yüklemeden önce!)
  const { data: preCheck, error: preCheckError } = await supabase.rpc(
    'get_tender_invite_payload',
    {
      p_token_hash: tokenHash,
      p_pin: providedPin,
    }
  )

  if (preCheckError || !preCheck) {
    return NextResponse.json({ error: 'Bağlantı doğrulanamadı' }, { status: 500 })
  }

  if (!preCheck.ok || preCheck.requiresPin) {
    return NextResponse.json(
      { error: preCheck.error || 'Erişim kodu doğrulanamadı' },
      { status: preCheck.requiresPin ? 403 : statusCodeForRpcError(preCheck.code) }
    )
  }

  // Form alanlarını doğrula
  const supplierName = String(formData.get('supplier_name') || '').trim().slice(0, 160)
  const contactPerson = String(formData.get('contact_person') || '').trim().slice(0, 120) || null
  const contactPhone = String(formData.get('contact_phone') || '').trim().slice(0, 60) || null
  const contactEmail = String(formData.get('contact_email') || '').trim().slice(0, 160) || null
  const rawTotal = String(formData.get('total_amount') || '').trim().replace(',', '.')
  const totalAmount = parseFloat(rawTotal)
  const currency = String(formData.get('currency') || 'TRY').trim().toUpperCase()
  const vatIncluded = String(formData.get('vat_included') || 'false') === 'true'
  const deliveryTime = String(formData.get('delivery_time') || '').trim().slice(0, 120) || null
  const paymentTerms = String(formData.get('payment_terms') || '').trim().slice(0, 160) || null
  const validUntilRaw = String(formData.get('valid_until') || '').trim()
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(validUntilRaw) ? validUntilRaw : null
  const notes = String(formData.get('notes') || '').trim().slice(0, 2000) || null

  if (!supplierName || supplierName.length < 2) {
    return NextResponse.json({ error: 'Lütfen firma adını girin' }, { status: 400 })
  }

  if (!Number.isFinite(totalAmount) || totalAmount < 0 || totalAmount > 999_999_999_999) {
    return NextResponse.json(
      { error: 'Lütfen geçerli bir toplam teklif tutarı girin' },
      { status: 400 }
    )
  }

  if (!VALID_CURRENCIES.has(currency)) {
    return NextResponse.json({ error: 'Geçersiz para birimi' }, { status: 400 })
  }

  let itemPrices: TenderQuoteItemPrice[] = []
  const rawItemPrices = formData.get('item_prices')
  if (typeof rawItemPrices === 'string' && rawItemPrices.trim()) {
    try {
      const parsed = JSON.parse(rawItemPrices)
      if (Array.isArray(parsed)) {
        itemPrices = parsed
          .slice(0, 100)
          .filter(
            (row: any) =>
              row &&
              typeof row.item_id === 'string' &&
              typeof row.product_name === 'string' &&
              Number.isFinite(Number(row.unit_price)) &&
              Number(row.unit_price) >= 0
          )
          .map((row: any) => ({
            item_id: String(row.item_id),
            product_name: String(row.product_name).slice(0, 200),
            quantity: Number(row.quantity || 1),
            unit: String(row.unit || 'Adet').slice(0, 32),
            unit_price: Number(row.unit_price),
            line_total: Number((Number(row.unit_price) * Number(row.quantity || 1)).toFixed(2)),
          }))
      }
    } catch {
      return NextResponse.json({ error: 'Kalem fiyat verisi geçersiz' }, { status: 400 })
    }
  }

  const rawFiles = formData
    .getAll('files')
    .filter((v): v is File => v instanceof File && v.size > 0)

  if (rawFiles.length > INVITE_MAX_FILES) {
    return NextResponse.json(
      { error: `En fazla ${INVITE_MAX_FILES} dosya yükleyebilirsiniz` },
      { status: 400 }
    )
  }

  for (const file of rawFiles) {
    const fileError = validateSupplierFile(file)
    if (fileError) {
      return NextResponse.json({ error: fileError }, { status: 400 })
    }
  }

  // Dosyaları tokenHash klasörü altına yükle (Storage politikası tokenHash geçerliliğini doğrular)
  const uploadedFiles: TenderFileAttachment[] = []
  for (const file of rawFiles) {
    const buffer = Buffer.from(await file.arrayBuffer())
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const safeName = sanitizeUploadFilename(file.name)
    const filePath = `tender-external-quotes/${tokenHash}/${unique}-${safeName}`

    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(filePath, buffer, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || 'application/octet-stream',
      })

    if (uploadError) {
      console.error('External quote file upload error:', uploadError)
      return NextResponse.json(
        { error: `Dosya yüklenemedi (${file.name})` },
        { status: 500 }
      )
    }

    const { data: urlData } = supabase.storage
      .from(STORAGE_BUCKET)
      .getPublicUrl(filePath)

    uploadedFiles.push({
      name: file.name,
      url: urlData.publicUrl,
      path: filePath,
      size: file.size,
      type: file.type || 'application/octet-stream',
    })
  }

  // Atomik SECURITY DEFINER RPC ile teklifi kaydet
  const { data: submitResult, error: submitError } = await supabase.rpc(
    'submit_tender_invite_quote',
    {
      p_token_hash: tokenHash,
      p_pin: providedPin,
      p_supplier_name: supplierName,
      p_contact_person: contactPerson,
      p_contact_phone: contactPhone,
      p_contact_email: contactEmail,
      p_total_amount: totalAmount,
      p_currency: currency,
      p_vat_included: vatIncluded,
      p_delivery_time: deliveryTime,
      p_payment_terms: paymentTerms,
      p_valid_until: validUntil,
      p_item_prices: itemPrices,
      p_files: uploadedFiles,
      p_notes: notes,
      p_submitted_ip: ip,
    }
  )

  if (submitError || !submitResult) {
    console.error('submit_tender_invite_quote error:', submitError)
    return NextResponse.json(
      { error: 'Teklif kaydedilemedi. Lütfen tekrar deneyin.' },
      { status: 500 }
    )
  }

  if (!submitResult.ok) {
    return NextResponse.json(
      { error: submitResult.error || 'Teklif kaydedilemedi' },
      { status: statusCodeForRpcError(submitResult.code) }
    )
  }

  return NextResponse.json({
    success: true,
    referenceId: String(submitResult.id || '').slice(0, 8).toUpperCase(),
    submittedAt: submitResult.created_at,
  })
}
