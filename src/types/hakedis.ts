import type { ContractDiscipline, ContractExcelDetails, ContractPartyKind } from '@/lib/contracts'

export type ProgressPaymentStatus = 'draft' | 'submitted' | 'approved' | 'paid' | 'cancelled'

export interface HakedisContractOption {
  id: string
  supplier_id: string
  supplier_name: string
  title: string | null
  contract_no: string | null
  status: string
  budget_amount: number | null
  budget_currency: string
  party_kind: ContractPartyKind
  contract_discipline: ContractDiscipline | null
  contract_details: ContractExcelDetails | null
  site_ids: string[]
  boq_count: number
}

export interface ContractBoqItem {
  id: string
  contract_id: string
  row_index: number
  item_no: string | null
  section_name: string | null
  subsection_name: string | null
  group_name: string | null
  description: string
  unit: string
  block_quantities: Record<string, number>
  total_quantity: number
  labor_man_hours: number | null
  labor_unit_price: number | null
  material_unit_price: number | null
  overhead_unit_price: number | null
  profit_unit_price: number | null
  unit_price: number
  total_price: number
  currency: string
  brand: string | null
  model: string | null
  notes: string | null
}

export interface ProgressPaymentItem {
  id: string
  progress_payment_id: string
  boq_item_id: string
  block_name: string
  contracted_quantity: number
  previous_quantity: number
  period_quantity: number
  cumulative_quantity: number
  unit_price: number
  previous_amount: number
  period_amount: number
  cumulative_amount: number
  progress_percent: number
  notes: string | null
  boq_item?: Pick<
    ContractBoqItem,
    'id' | 'row_index' | 'item_no' | 'section_name' | 'group_name' | 'description' | 'unit' | 'brand' | 'currency'
  > | null
}

export interface ProgressPayment {
  id: string
  contract_id: string
  site_id: string | null
  hakedis_no: number
  hakedis_code: string
  title: string | null
  period_start: string | null
  period_end: string | null
  payment_date: string
  block_scope: string
  status: ProgressPaymentStatus
  currency: string
  previous_cumulative_amount: number
  period_amount: number
  cumulative_amount: number
  vat_rate: number
  vat_amount: number
  retention_rate: number
  retention_amount: number
  other_deductions: number
  net_payable_amount: number
  contract_total_amount: number
  completion_percent: number
  notes: string | null
  created_by: string | null
  created_by_name: string | null
  created_at: string
  updated_at: string
  items?: ProgressPaymentItem[]
}

export interface CreateProgressPaymentLineInput {
  boq_item_id: string
  block_name: string
  contracted_quantity: number
  previous_quantity: number
  period_quantity: number
  unit_price: number
  notes?: string | null
}

export interface CreateProgressPaymentInput {
  contract_id: string
  contract_no: string | null
  site_id: string | null
  title?: string | null
  period_start?: string | null
  period_end?: string | null
  payment_date: string
  block_scope: string
  status?: ProgressPaymentStatus
  currency: string
  vat_rate: number
  retention_rate: number
  other_deductions: number
  contract_total_amount: number
  notes?: string | null
  created_by?: string | null
  created_by_name?: string | null
  lines: CreateProgressPaymentLineInput[]
}

export const PROGRESS_PAYMENT_STATUS_META: Record<
  ProgressPaymentStatus,
  { label: string; className: string }
> = {
  draft: { label: 'Taslak', className: 'bg-neutral-100 text-neutral-700 border-neutral-200' },
  submitted: { label: 'Onaya Sunuldu', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  approved: { label: 'Onaylandı', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  paid: { label: 'Ödendi', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  cancelled: { label: 'İptal', className: 'bg-rose-50 text-rose-700 border-rose-200' },
}

export const BLOCK_ORDER = ['A Blok', 'B Blok', 'C Blok', 'D Blok', 'Ortak Alan', 'Genel']

export function extractBlocksFromBoq(items: ContractBoqItem[]): string[] {
  const found = new Set<string>()
  for (const item of items) {
    if (item.block_quantities && typeof item.block_quantities === 'object') {
      for (const [k, v] of Object.entries(item.block_quantities)) {
        if (Number(v) > 0) found.add(k)
      }
    }
  }
  return Array.from(found).sort((a, b) => {
    const ia = BLOCK_ORDER.indexOf(a)
    const ib = BLOCK_ORDER.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.localeCompare(b, 'tr')
  })
}

export function getBlockQuantity(item: ContractBoqItem, blockName: string): number {
  if (blockName === 'Tümü' || blockName === 'Genel') {
    return Number(item.total_quantity) || 0
  }
  const map = item.block_quantities || {}
  return Number(map[blockName]) || 0
}

export function parseRateFromText(raw: string | null | undefined): number {
  if (!raw) return 0
  const m = String(raw).replace(',', '.').match(/(\d+(?:\.\d+)?)/)
  return m ? Number(m[1]) || 0 : 0
}
