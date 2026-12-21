import { createClient } from '@/lib/supabase/client'
import type {
  CreateTenderQuoteInput,
  CreateTenderRequestInput,
  TenderFileAttachment,
  TenderPhotoAttachment,
  TenderRequest,
  TenderRequestAction,
  TenderRequestItem,
  TenderRequestQuote,
  TenderRequestStatus,
} from '@/types/tender'

const STORAGE_BUCKET = 'satinalma'

function sanitizeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120)
}

async function uploadToStorage(
  file: File,
  folder: string
): Promise<{ path: string; url: string }> {
  const supabase = createClient()
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const safeName = sanitizeFileName(file.name)
  const filePath = `tender-requests/${folder}/${unique}-${safeName}`

  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    })

  if (error) {
    throw new Error(`Dosya yüklenemedi (${file.name}): ${error.message}`)
  }

  const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(filePath)
  return { path: filePath, url: data.publicUrl }
}

function normalizeItem(raw: any): TenderRequestItem {
  return {
    id: raw.id,
    tender_request_id: raw.tender_request_id,
    item_order: raw.item_order ?? 0,
    product_name: raw.product_name,
    category_label: raw.category_label ?? null,
    brand_preference: raw.brand_preference ?? null,
    quantity: Number(raw.quantity ?? 1),
    unit: raw.unit || 'Adet',
    estimated_unit_price:
      raw.estimated_unit_price != null ? Number(raw.estimated_unit_price) : null,
    technical_specs: raw.technical_specs ?? null,
    spec_files: Array.isArray(raw.spec_files) ? raw.spec_files : [],
    photos: Array.isArray(raw.photos) ? raw.photos : [],
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  }
}

export async function fetchTenderRequests(): Promise<TenderRequest[]> {
  const supabase = createClient()

  const { data, error } = await supabase
    .from('tender_requests')
    .select(
      `
      *,
      items:tender_request_items(*),
      actions:tender_request_actions(*)
    `
    )
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message || 'İhale talepleri yüklenemedi')
  }

  return (data || []).map((row: any) => ({
    ...row,
    estimated_budget:
      row.estimated_budget != null ? Number(row.estimated_budget) : null,
    items: (Array.isArray(row.items) ? row.items : [])
      .map(normalizeItem)
      .sort((a: TenderRequestItem, b: TenderRequestItem) => a.item_order - b.item_order),
    actions: (Array.isArray(row.actions) ? row.actions : []).sort(
      (a: TenderRequestAction, b: TenderRequestAction) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    ),
  }))
}

export async function fetchTenderSites(
  allowedSiteIds?: string[] | null
): Promise<Array<{ id: string; name: string }>> {
  const supabase = createClient()
  let query = supabase
    .from('sites')
    .select('id, name')
    .order('name', { ascending: true })

  if (allowedSiteIds && allowedSiteIds.length > 0) {
    query = query.in('id', allowedSiteIds)
  }

  const { data, error } = await query

  if (error) {
    console.warn('Şantiyeler yüklenemedi:', error.message)
    return []
  }

  return (data || []).filter((s: any) => s?.id && s?.name)
}

export async function createTenderRequest(
  input: CreateTenderRequestInput,
  onProgress?: (label: string) => void
): Promise<TenderRequest> {
  const supabase = createClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    throw new Error('Oturum doğrulanamadı. Lütfen tekrar giriş yapın.')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, role')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile || (profile.role !== 'site_manager' && profile.role !== 'admin')) {
    throw new Error('Yalnızca Şantiye Yöneticisi rolü ihale talebi oluşturabilir.')
  }

  const requesterName = profile.full_name || profile.email || user.email || 'Kullanıcı'

  onProgress?.('İhale talebi oluşturuluyor...')

  const { data: createdRequest, error: requestError } = await supabase
    .from('tender_requests')
    .insert({
      tender_number: '', // Trigger otomatik IHL-YYYY-XXXX üretir
      title: input.title.trim(),
      description: input.description?.trim() || null,
      site_id: input.site_id || null,
      site_name: input.site_name?.trim() || null,
      requested_by: user.id,
      requester_name: requesterName,
      status: 'pending',
      priority: input.priority,
      target_delivery_date: input.target_delivery_date || null,
      estimated_budget: input.estimated_budget ?? null,
      currency: input.currency,
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single()

  if (requestError || !createdRequest) {
    throw new Error(requestError?.message || 'İhale talebi kaydedilemedi')
  }

  try {
    const itemsPayload = []

    for (let index = 0; index < input.items.length; index++) {
      const draft = input.items[index]
      const folderBase = `${createdRequest.id}/item-${index + 1}`

      const uploadedSpecs: TenderFileAttachment[] = [...(draft.spec_files || [])]
      for (const file of draft.pendingSpecFiles) {
        onProgress?.(`Şartname yükleniyor: ${file.name}`)
        const { path, url } = await uploadToStorage(file, `${folderBase}/specs`)
        uploadedSpecs.push({
          name: file.name,
          url,
          path,
          size: file.size,
          type: file.type || 'application/octet-stream',
        })
      }

      const uploadedPhotos: TenderPhotoAttachment[] = [...(draft.photos || [])]
      for (const photo of draft.pendingPhotos) {
        onProgress?.(`Fotoğraf yükleniyor: ${photo.file.name}`)
        const { path, url } = await uploadToStorage(photo.file, `${folderBase}/photos`)
        uploadedPhotos.push({
          name: photo.file.name,
          url,
          path,
          size: photo.file.size,
        })
      }

      const parsedQty = parseFloat(draft.quantity.replace(',', '.'))
      const parsedPrice = draft.estimated_unit_price.trim()
        ? parseFloat(draft.estimated_unit_price.replace(',', '.'))
        : null

      itemsPayload.push({
        tender_request_id: createdRequest.id,
        item_order: index,
        product_name: draft.product_name.trim(),
        category_label: draft.category_label.trim() || null,
        brand_preference: draft.brand_preference.trim() || null,
        quantity: Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1,
        unit: draft.unit.trim() || 'Adet',
        estimated_unit_price:
          parsedPrice != null && Number.isFinite(parsedPrice) ? parsedPrice : null,
        technical_specs: draft.technical_specs.trim() || null,
        spec_files: uploadedSpecs,
        photos: uploadedPhotos,
      })
    }

    onProgress?.('Ürün kalemleri kaydediliyor...')

    const { data: createdItems, error: itemsError } = await supabase
      .from('tender_request_items')
      .insert(itemsPayload)
      .select('*')

    if (itemsError) {
      throw new Error(itemsError.message || 'Ürün kalemleri kaydedilemedi')
    }

    // İşlem geçmişine oluşturma kaydını düş
    await supabase.from('tender_request_actions').insert({
      tender_request_id: createdRequest.id,
      acted_by: user.id,
      actor_name: requesterName,
      actor_role: profile.role,
      action_type: 'created',
      from_status: null,
      to_status: 'pending',
      note: 'İhale talebi oluşturuldu',
    })

    return {
      ...createdRequest,
      estimated_budget:
        createdRequest.estimated_budget != null
          ? Number(createdRequest.estimated_budget)
          : null,
      items: (createdItems || []).map(normalizeItem),
      actions: [],
    }
  } catch (err) {
    // Kalem kaydı başarısız olursa yetim başlığı temizle
    await supabase.from('tender_requests').delete().eq('id', createdRequest.id)
    throw err
  }
}

export async function performPurchasingAction(params: {
  requestId: string
  fromStatus: TenderRequestStatus
  toStatus?: TenderRequestStatus
  note?: string
}): Promise<void> {
  const supabase = createClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    throw new Error('Oturum doğrulanamadı.')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, role')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile || (profile.role !== 'purchasing_officer' && profile.role !== 'admin')) {
    throw new Error('Bu işlemi yalnızca Satın Alma Sorumlusu veya Admin yapabilir.')
  }

  const actorName = profile.full_name || profile.email || user.email || 'Satın Alma'
  const nextStatus = params.toStatus ?? params.fromStatus
  const statusChanged = nextStatus !== params.fromStatus
  const trimmedNote = params.note?.trim() || null

  if (!statusChanged && !trimmedNote) {
    throw new Error('Lütfen bir durum seçin veya satın alma notu girin.')
  }

  const nowIso = new Date().toISOString()
  const updatePayload: Record<string, any> = {
    last_action_by: user.id,
    last_action_at: nowIso,
    assigned_purchasing_officer: user.id,
  }

  if (statusChanged) {
    updatePayload.status = nextStatus
  }
  if (trimmedNote) {
    updatePayload.purchasing_notes = trimmedNote
  }

  const { error: updateError } = await supabase
    .from('tender_requests')
    .update(updatePayload)
    .eq('id', params.requestId)

  if (updateError) {
    throw new Error(updateError.message || 'İşlem kaydedilemedi')
  }

  const actionType =
    statusChanged && nextStatus === 'cancelled'
      ? 'cancelled'
      : statusChanged
        ? 'status_changed'
        : 'note_added'

  const { error: actionError } = await supabase.from('tender_request_actions').insert({
    tender_request_id: params.requestId,
    acted_by: user.id,
    actor_name: actorName,
    actor_role: profile.role,
    action_type: actionType,
    from_status: params.fromStatus,
    to_status: nextStatus,
    note: trimmedNote,
  })

  if (actionError) {
    console.warn('İşlem geçmişi kaydı eklenemedi:', actionError.message)
  }
}

export async function updateTenderRequestStatus(
  id: string,
  status: TenderRequestStatus
): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase
    .from('tender_requests')
    .update({ status })
    .eq('id', id)

  if (error) {
    throw new Error(error.message || 'Durum güncellenemedi')
  }
}

export async function softDeleteTenderRequest(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase
    .from('tender_requests')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)

  if (error) {
    throw new Error(error.message || 'İhale talebi silinemedi')
  }
}

export async function fetchTenderRequestById(id: string): Promise<TenderRequest | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('tender_requests')
    .select(
      `
      *,
      items:tender_request_items(*),
      actions:tender_request_actions(*)
    `
    )
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) {
    throw new Error(error.message || 'İhale talebi yüklenemedi')
  }

  if (!data) return null

  return {
    ...data,
    estimated_budget:
      data.estimated_budget != null ? Number(data.estimated_budget) : null,
    items: (Array.isArray(data.items) ? data.items : [])
      .map(normalizeItem)
      .sort((a: TenderRequestItem, b: TenderRequestItem) => a.item_order - b.item_order),
    actions: (Array.isArray(data.actions) ? data.actions : []).sort(
      (a: TenderRequestAction, b: TenderRequestAction) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    ),
  }
}

function normalizeQuote(raw: any): TenderRequestQuote {
  return {
    id: raw.id,
    tender_request_id: raw.tender_request_id,
    supplier_name: raw.supplier_name,
    contact_person: raw.contact_person ?? null,
    contact_phone: raw.contact_phone ?? null,
    contact_email: raw.contact_email ?? null,
    total_amount: Number(raw.total_amount ?? 0),
    currency: raw.currency || 'TRY',
    vat_included: Boolean(raw.vat_included),
    delivery_time: raw.delivery_time ?? null,
    payment_terms: raw.payment_terms ?? null,
    valid_until: raw.valid_until ?? null,
    item_prices: Array.isArray(raw.item_prices) ? raw.item_prices : [],
    files: Array.isArray(raw.files) ? raw.files : [],
    notes: raw.notes ?? null,
    is_selected: Boolean(raw.is_selected),
    source: raw.source === 'supplier_link' ? 'supplier_link' : 'manual',
    invite_id: raw.invite_id ?? null,
    created_by: raw.created_by,
    created_by_name: raw.created_by_name ?? null,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  }
}

export async function fetchTenderQuotes(
  tenderRequestId: string
): Promise<TenderRequestQuote[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('tender_request_quotes')
    .select('*')
    .eq('tender_request_id', tenderRequestId)
    .order('is_selected', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message || 'Teklifler yüklenemedi')
  }

  return (data || []).map(normalizeQuote)
}

export async function fetchSupplierNameSuggestions(): Promise<string[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('suppliers')
    .select('name')
    .order('name', { ascending: true })
    .limit(300)

  if (error || !data) return []
  return Array.from(
    new Set(data.map((row: any) => String(row.name || '').trim()).filter(Boolean))
  )
}

export async function createTenderQuote(
  input: CreateTenderQuoteInput,
  onProgress?: (label: string) => void
): Promise<TenderRequestQuote> {
  const supabase = createClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    throw new Error('Oturum doğrulanamadı.')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, role')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile || (profile.role !== 'purchasing_officer' && profile.role !== 'admin')) {
    throw new Error('Yalnızca Satın Alma Sorumlusu teklif ekleyebilir.')
  }

  const actorName = profile.full_name || profile.email || user.email || 'Satın Alma'
  const uploadedFiles: TenderFileAttachment[] = [...(input.existing_files || [])]

  for (const file of input.pending_files) {
    onProgress?.(`Dosya yükleniyor: ${file.name}`)
    const { path, url } = await uploadToStorage(
      file,
      `${input.tender_request_id}/quotes`
    )
    uploadedFiles.push({
      name: file.name,
      url,
      path,
      size: file.size,
      type: file.type || 'application/octet-stream',
    })
  }

  onProgress?.('Teklif kaydediliyor...')

  const { data, error } = await supabase
    .from('tender_request_quotes')
    .insert({
      tender_request_id: input.tender_request_id,
      supplier_name: input.supplier_name.trim(),
      contact_person: input.contact_person?.trim() || null,
      contact_phone: input.contact_phone?.trim() || null,
      contact_email: input.contact_email?.trim() || null,
      total_amount: input.total_amount,
      currency: input.currency,
      vat_included: input.vat_included,
      delivery_time: input.delivery_time?.trim() || null,
      payment_terms: input.payment_terms?.trim() || null,
      valid_until: input.valid_until || null,
      item_prices: input.item_prices,
      files: uploadedFiles,
      notes: input.notes?.trim() || null,
      created_by: user.id,
      created_by_name: actorName,
    })
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(error?.message || 'Teklif kaydedilemedi')
  }

  return normalizeQuote(data)
}

export async function updateTenderQuote(
  quoteId: string,
  input: CreateTenderQuoteInput,
  onProgress?: (label: string) => void
): Promise<TenderRequestQuote> {
  const supabase = createClient()

  const uploadedFiles: TenderFileAttachment[] = [...(input.existing_files || [])]
  for (const file of input.pending_files) {
    onProgress?.(`Dosya yükleniyor: ${file.name}`)
    const { path, url } = await uploadToStorage(
      file,
      `${input.tender_request_id}/quotes`
    )
    uploadedFiles.push({
      name: file.name,
      url,
      path,
      size: file.size,
      type: file.type || 'application/octet-stream',
    })
  }

  onProgress?.('Teklif güncelleniyor...')

  const { data, error } = await supabase
    .from('tender_request_quotes')
    .update({
      supplier_name: input.supplier_name.trim(),
      contact_person: input.contact_person?.trim() || null,
      contact_phone: input.contact_phone?.trim() || null,
      contact_email: input.contact_email?.trim() || null,
      total_amount: input.total_amount,
      currency: input.currency,
      vat_included: input.vat_included,
      delivery_time: input.delivery_time?.trim() || null,
      payment_terms: input.payment_terms?.trim() || null,
      valid_until: input.valid_until || null,
      item_prices: input.item_prices,
      files: uploadedFiles,
      notes: input.notes?.trim() || null,
    })
    .eq('id', quoteId)
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(error?.message || 'Teklif güncellenemedi')
  }

  return normalizeQuote(data)
}

export async function selectWinningTenderQuote(
  tenderRequestId: string,
  quoteId: string | null
): Promise<void> {
  const supabase = createClient()

  // Önce tüm tekliflerin seçimini kaldır
  const { error: resetError } = await supabase
    .from('tender_request_quotes')
    .update({ is_selected: false })
    .eq('tender_request_id', tenderRequestId)

  if (resetError) {
    throw new Error(resetError.message || 'Seçim güncellenemedi')
  }

  if (quoteId) {
    const { error: selectError } = await supabase
      .from('tender_request_quotes')
      .update({ is_selected: true })
      .eq('id', quoteId)

    if (selectError) {
      throw new Error(selectError.message || 'Kazanan teklif seçilemedi')
    }
  }
}

export async function deleteTenderQuote(quoteId: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase
    .from('tender_request_quotes')
    .delete()
    .eq('id', quoteId)

  if (error) {
    throw new Error(error.message || 'Teklif silinemedi')
  }
}
