export type TenderRequestStatus =
  | 'pending'
  | 'in_review'
  | 'in_tender'
  | 'completed'
  | 'cancelled'

export type TenderRequestPriority = 'normal' | 'high' | 'urgent'

export type TenderCurrency = 'TRY' | 'USD' | 'EUR' | 'GBP'

export interface TenderFileAttachment {
  name: string
  url: string
  path: string
  size: number
  type: string
}

export interface TenderPhotoAttachment {
  name: string
  url: string
  path: string
  size?: number
}

export interface TenderRequestItem {
  id: string
  tender_request_id: string
  item_order: number
  product_name: string
  category_label?: string | null
  brand_preference?: string | null
  quantity: number
  unit: string
  estimated_unit_price?: number | null
  technical_specs?: string | null
  spec_files: TenderFileAttachment[]
  photos: TenderPhotoAttachment[]
  created_at: string
  updated_at: string
}

export type TenderActionType = 'created' | 'status_changed' | 'note_added' | 'cancelled'

export interface TenderRequestAction {
  id: string
  tender_request_id: string
  acted_by: string
  actor_name?: string | null
  actor_role: string
  action_type: TenderActionType
  from_status?: TenderRequestStatus | null
  to_status?: TenderRequestStatus | null
  note?: string | null
  created_at: string
}

export interface TenderRequest {
  id: string
  tender_number: string
  title: string
  description?: string | null
  site_id?: string | null
  site_name?: string | null
  requested_by: string
  requester_name?: string | null
  status: TenderRequestStatus
  priority: TenderRequestPriority
  target_delivery_date?: string | null
  estimated_budget?: number | null
  currency: TenderCurrency
  notes?: string | null
  purchasing_notes?: string | null
  assigned_purchasing_officer?: string | null
  last_action_by?: string | null
  last_action_at?: string | null
  created_at: string
  updated_at: string
  items: TenderRequestItem[]
  actions?: TenderRequestAction[]
}

/** Form draft for a custom product before submission */
export interface DraftTenderProduct {
  localId: string
  product_name: string
  category_label: string
  brand_preference: string
  quantity: string
  unit: string
  estimated_unit_price: string
  technical_specs: string
  /** Newly selected files awaiting upload */
  pendingSpecFiles: File[]
  /** Already uploaded spec files (when editing) */
  spec_files: TenderFileAttachment[]
  /** Newly selected photos awaiting upload */
  pendingPhotos: Array<{ file: File; previewUrl: string }>
  /** Already uploaded photos (when editing) */
  photos: TenderPhotoAttachment[]
}

export interface TenderQuoteItemPrice {
  item_id: string
  product_name: string
  quantity: number
  unit: string
  unit_price: number
  line_total: number
}

export interface TenderRequestQuote {
  id: string
  tender_request_id: string
  supplier_name: string
  contact_person?: string | null
  contact_phone?: string | null
  contact_email?: string | null
  total_amount: number
  currency: TenderCurrency
  vat_included: boolean
  delivery_time?: string | null
  payment_terms?: string | null
  valid_until?: string | null
  item_prices: TenderQuoteItemPrice[]
  files: TenderFileAttachment[]
  notes?: string | null
  is_selected: boolean
  source?: 'manual' | 'supplier_link'
  invite_id?: string | null
  created_by: string
  created_by_name?: string | null
  created_at: string
  updated_at: string
}

export interface TenderQuoteInvite {
  id: string
  tender_request_id: string
  label?: string | null
  has_pin: boolean
  allow_multiple: boolean
  max_submissions?: number | null
  submission_count: number
  expires_at: string
  revoked_at?: string | null
  created_by: string
  created_by_name?: string | null
  created_at: string
}

export interface CreateTenderQuoteInput {
  tender_request_id: string
  supplier_name: string
  contact_person?: string
  contact_phone?: string
  contact_email?: string
  total_amount: number
  currency: TenderCurrency
  vat_included: boolean
  delivery_time?: string
  payment_terms?: string
  valid_until?: string | null
  item_prices: TenderQuoteItemPrice[]
  existing_files?: TenderFileAttachment[]
  pending_files: File[]
  notes?: string
}

export interface CreateTenderRequestInput {
  title: string
  description?: string
  site_id?: string | null
  site_name?: string | null
  priority: TenderRequestPriority
  target_delivery_date?: string | null
  estimated_budget?: number | null
  currency: TenderCurrency
  notes?: string
  items: DraftTenderProduct[]
}

export const TENDER_STATUS_META: Record<
  TenderRequestStatus,
  {
    label: string
    dotClass: string
    badgeClass: string
    description: string
  }
> = {
  pending: {
    label: 'Beklemede',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
    description: 'Yeni oluşturuldu, inceleme bekliyor',
  },
  in_review: {
    label: 'İncelemede',
    dotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200/80',
    description: 'Teknik şartname ve kapsam inceleniyor',
  },
  in_tender: {
    label: 'İhalede',
    dotClass: 'bg-violet-500',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200/80',
    description: 'Tedarikçilerden teklif toplanıyor',
  },
  completed: {
    label: 'Tamamlandı',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
    description: 'İhale süreci sonuçlandı',
  },
  cancelled: {
    label: 'İptal',
    dotClass: 'bg-neutral-400',
    badgeClass: 'bg-neutral-100 text-neutral-600 border-neutral-200',
    description: 'Talep iptal edildi',
  },
}

export const TENDER_PRIORITY_META: Record<
  TenderRequestPriority,
  {
    label: string
    badgeClass: string
    dotClass: string
  }
> = {
  normal: {
    label: 'Normal',
    badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-200/80',
    dotClass: 'bg-neutral-400',
  },
  high: {
    label: 'Öncelikli',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
    dotClass: 'bg-amber-500',
  },
  urgent: {
    label: 'Acil',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
    dotClass: 'bg-rose-500',
  },
}

export const TENDER_UNITS = [
  'Adet',
  'Takım',
  'Set',
  'M²',
  'M³',
  'Metre',
  'Kg',
  'Ton',
  'Litre',
  'Paket',
  'Koli',
  'Palet',
  'Lot',
  'Hizmet / İş',
] as const

export const TENDER_CURRENCIES: Array<{ value: TenderCurrency; symbol: string; label: string }> = [
  { value: 'TRY', symbol: '₺', label: 'TRY (₺)' },
  { value: 'USD', symbol: '$', label: 'USD ($)' },
  { value: 'EUR', symbol: '€', label: 'EUR (€)' },
  { value: 'GBP', symbol: '£', label: 'GBP (£)' },
]

export function formatTenderCurrency(amount: number | null | undefined, currency: TenderCurrency = 'TRY'): string {
  if (amount == null || Number.isNaN(amount)) return '—'
  const meta = TENDER_CURRENCIES.find((c) => c.value === currency) ?? TENDER_CURRENCIES[0]
  return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(amount)} ${meta.symbol}`
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
