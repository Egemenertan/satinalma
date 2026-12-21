import { createClient } from '@/lib/supabase/client'
import type {
  ContractBoqItem,
  CreateProgressPaymentInput,
  HakedisContractOption,
  ProgressPayment,
  ProgressPaymentItem,
  ProgressPaymentStatus,
} from '@/types/hakedis'

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000

export async function fetchHakedisContracts(): Promise<HakedisContractOption[]> {
  const supabase = createClient()
  const [contractsRes, boqRes] = await Promise.all([
    (supabase as any)
      .from('supplier_contracts')
      .select(`
        id,
        supplier_id,
        title,
        contract_no,
        status,
        budget_amount,
        budget_currency,
        party_kind,
        contract_discipline,
        contract_details,
        supplier:suppliers(id, name),
        sites:supplier_contract_sites(site_id)
      `)
      .order('created_at', { ascending: false }),
    (supabase as any)
      .from('contract_boq_items')
      .select('contract_id'),
  ])

  if (contractsRes.error) throw contractsRes.error

  const boqCounts: Record<string, number> = {}
  if (!boqRes.error && Array.isArray(boqRes.data)) {
    for (const row of boqRes.data as Array<{ contract_id: string }>) {
      boqCounts[row.contract_id] = (boqCounts[row.contract_id] || 0) + 1
    }
  }

  return ((contractsRes.data || []) as any[]).map((row) => {
    const supplier = Array.isArray(row.supplier) ? row.supplier[0] : row.supplier
    const siteRows = Array.isArray(row.sites) ? row.sites : []
    return {
      id: row.id,
      supplier_id: row.supplier_id,
      supplier_name:
        supplier?.name || (row.party_kind === 'subcontractor' ? 'Taşeron' : 'Tedarikçi'),
      title: row.title || null,
      contract_no: row.contract_no || null,
      status: row.status || 'active',
      budget_amount: row.budget_amount != null ? Number(row.budget_amount) : null,
      budget_currency: row.budget_currency || 'GBP',
      party_kind: row.party_kind || 'subcontractor',
      contract_discipline: row.contract_discipline || null,
      contract_details: row.contract_details || null,
      site_ids: siteRows.map((s: any) => s.site_id).filter(Boolean),
      boq_count: boqCounts[row.id] || 0,
    }
  })
}

export async function fetchContractBoqItems(contractId: string): Promise<ContractBoqItem[]> {
  const supabase = createClient()
  const { data, error } = await (supabase as any)
    .from('contract_boq_items')
    .select('*')
    .eq('contract_id', contractId)
    .order('row_index', { ascending: true })

  if (error) throw error
  return ((data || []) as any[]).map((row) => ({
    ...row,
    block_quantities: (row.block_quantities && typeof row.block_quantities === 'object')
      ? row.block_quantities
      : {},
    total_quantity: Number(row.total_quantity) || 0,
    labor_man_hours: row.labor_man_hours != null ? Number(row.labor_man_hours) : null,
    labor_unit_price: row.labor_unit_price != null ? Number(row.labor_unit_price) : null,
    material_unit_price: row.material_unit_price != null ? Number(row.material_unit_price) : null,
    overhead_unit_price: row.overhead_unit_price != null ? Number(row.overhead_unit_price) : null,
    profit_unit_price: row.profit_unit_price != null ? Number(row.profit_unit_price) : null,
    unit_price: Number(row.unit_price) || 0,
    total_price: Number(row.total_price) || 0,
  }))
}

export async function fetchContractBoqCounts(): Promise<Record<string, number>> {
  const supabase = createClient()
  const { data, error } = await (supabase as any)
    .from('contract_boq_items')
    .select('contract_id')

  if (error) throw error
  const counts: Record<string, number> = {}
  for (const row of (data || []) as Array<{ contract_id: string }>) {
    counts[row.contract_id] = (counts[row.contract_id] || 0) + 1
  }
  return counts
}

export async function fetchProgressPaymentsByContract(contractId: string): Promise<ProgressPayment[]> {
  const supabase = createClient()
  const { data, error } = await (supabase as any)
    .from('progress_payments')
    .select(`
      *,
      items:progress_payment_items(
        *,
        boq_item:contract_boq_items(id, row_index, item_no, section_name, group_name, description, unit, brand, currency)
      )
    `)
    .eq('contract_id', contractId)
    .order('hakedis_no', { ascending: false })

  if (error) throw error
  return ((data || []) as any[]).map(normalizeProgressPayment)
}

export async function fetchProgressPaymentById(id: string): Promise<ProgressPayment | null> {
  const supabase = createClient()
  const { data, error } = await (supabase as any)
    .from('progress_payments')
    .select(`
      *,
      items:progress_payment_items(
        *,
        boq_item:contract_boq_items(id, row_index, item_no, section_name, group_name, description, unit, brand, currency)
      )
    `)
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  return data ? normalizeProgressPayment(data) : null
}

function normalizeProgressPayment(row: any): ProgressPayment {
  const rawItems = Array.isArray(row.items) ? row.items : []
  const items: ProgressPaymentItem[] = rawItems
    .map((it: any) => ({
      ...it,
      contracted_quantity: Number(it.contracted_quantity) || 0,
      previous_quantity: Number(it.previous_quantity) || 0,
      period_quantity: Number(it.period_quantity) || 0,
      cumulative_quantity: Number(it.cumulative_quantity) || 0,
      unit_price: Number(it.unit_price) || 0,
      previous_amount: Number(it.previous_amount) || 0,
      period_amount: Number(it.period_amount) || 0,
      cumulative_amount: Number(it.cumulative_amount) || 0,
      progress_percent: Number(it.progress_percent) || 0,
      boq_item: Array.isArray(it.boq_item) ? it.boq_item[0] || null : it.boq_item || null,
    }))
    .sort((a: ProgressPaymentItem, b: ProgressPaymentItem) => {
      const ra = a.boq_item?.row_index ?? 999999
      const rb = b.boq_item?.row_index ?? 999999
      if (ra !== rb) return ra - rb
      return a.block_name.localeCompare(b.block_name, 'tr')
    })

  return {
    ...row,
    hakedis_no: Number(row.hakedis_no) || 1,
    previous_cumulative_amount: Number(row.previous_cumulative_amount) || 0,
    period_amount: Number(row.period_amount) || 0,
    cumulative_amount: Number(row.cumulative_amount) || 0,
    vat_rate: Number(row.vat_rate) || 0,
    vat_amount: Number(row.vat_amount) || 0,
    retention_rate: Number(row.retention_rate) || 0,
    retention_amount: Number(row.retention_amount) || 0,
    other_deductions: Number(row.other_deductions) || 0,
    net_payable_amount: Number(row.net_payable_amount) || 0,
    contract_total_amount: Number(row.contract_total_amount) || 0,
    completion_percent: Number(row.completion_percent) || 0,
    items,
  }
}

export async function createProgressPayment(
  input: CreateProgressPaymentInput
): Promise<ProgressPayment> {
  const supabase = createClient()
  const activeLines = input.lines.filter((l) => Number(l.period_quantity) > 0)
  if (activeLines.length === 0) {
    throw new Error('En az bir kalem için yapılan miktar girmelisiniz.')
  }

  // Fetch existing non-cancelled progress payments to determine next hakedis_no and previous cumulative total
  const { data: existingRows, error: exErr } = await (supabase as any)
    .from('progress_payments')
    .select('hakedis_no, period_amount, status')
    .eq('contract_id', input.contract_id)
    .order('hakedis_no', { ascending: false })

  if (exErr) throw exErr

  const existing = (existingRows || []) as Array<{
    hakedis_no: number
    period_amount: number
    status: string
  }>
  const maxNo = existing.reduce((m, r) => Math.max(m, Number(r.hakedis_no) || 0), 0)
  const nextNo = maxNo + 1
  const previousCumulativeAmount = round2(
    existing
      .filter((r) => r.status !== 'cancelled')
      .reduce((sum, r) => sum + (Number(r.period_amount) || 0), 0)
  )

  const periodAmount = round2(
    activeLines.reduce((sum, l) => sum + round2(Number(l.period_quantity) * Number(l.unit_price)), 0)
  )
  const cumulativeAmount = round2(previousCumulativeAmount + periodAmount)
  const vatAmount = round2((periodAmount * (Number(input.vat_rate) || 0)) / 100)
  const retentionAmount = round2((periodAmount * (Number(input.retention_rate) || 0)) / 100)
  const otherDeductions = round2(Number(input.other_deductions) || 0)
  const netPayableAmount = round2(periodAmount + vatAmount - retentionAmount - otherDeductions)
  const contractTotal = Math.max(0, Number(input.contract_total_amount) || 0)
  const completionPercent = contractTotal > 0 ? round4((cumulativeAmount / contractTotal) * 100) : 0

  const prefix = (input.contract_no || 'SZL').replace(/[^A-Za-z0-9-]/g, '')
  const hakedisCode = `HKD-${prefix}-${String(nextNo).padStart(2, '0')}`

  const { data: header, error: headerErr } = await (supabase as any)
    .from('progress_payments')
    .insert({
      contract_id: input.contract_id,
      site_id: input.site_id,
      hakedis_no: nextNo,
      hakedis_code: hakedisCode,
      title: input.title?.trim() || `${nextNo}. Nolu Hakediş`,
      period_start: input.period_start || null,
      period_end: input.period_end || null,
      payment_date: input.payment_date,
      block_scope: input.block_scope || 'Tümü',
      status: input.status || 'approved',
      currency: input.currency || 'GBP',
      previous_cumulative_amount: previousCumulativeAmount,
      period_amount: periodAmount,
      cumulative_amount: cumulativeAmount,
      vat_rate: Number(input.vat_rate) || 0,
      vat_amount: vatAmount,
      retention_rate: Number(input.retention_rate) || 0,
      retention_amount: retentionAmount,
      other_deductions: otherDeductions,
      net_payable_amount: netPayableAmount,
      contract_total_amount: contractTotal,
      completion_percent: completionPercent,
      notes: input.notes?.trim() || null,
      created_by: input.created_by || null,
      created_by_name: input.created_by_name || null,
    })
    .select('*')
    .single()

  if (headerErr) throw headerErr

  const itemRows = activeLines.map((l) => {
    const prevQty = round4(Number(l.previous_quantity) || 0)
    const perQty = round4(Number(l.period_quantity) || 0)
    const cumQty = round4(prevQty + perQty)
    const contractedQty = round4(Number(l.contracted_quantity) || 0)
    const unitPrice = round4(Number(l.unit_price) || 0)
    const prevAmt = round2(prevQty * unitPrice)
    const perAmt = round2(perQty * unitPrice)
    const cumAmt = round2(cumQty * unitPrice)
    const pct = contractedQty > 0 ? round4((cumQty / contractedQty) * 100) : 0

    return {
      progress_payment_id: header.id,
      boq_item_id: l.boq_item_id,
      block_name: l.block_name || 'Genel',
      contracted_quantity: contractedQty,
      previous_quantity: prevQty,
      period_quantity: perQty,
      cumulative_quantity: cumQty,
      unit_price: unitPrice,
      previous_amount: prevAmt,
      period_amount: perAmt,
      cumulative_amount: cumAmt,
      progress_percent: pct,
      notes: l.notes?.trim() || null,
    }
  })

  const { error: itemsErr } = await (supabase as any)
    .from('progress_payment_items')
    .insert(itemRows)

  if (itemsErr) {
    await (supabase as any).from('progress_payments').delete().eq('id', header.id)
    throw itemsErr
  }

  const full = await fetchProgressPaymentById(header.id)
  if (!full) throw new Error('Hakediş kaydedildi ancak tekrar okunamadı.')
  return full
}

export async function updateProgressPaymentStatus(
  id: string,
  status: ProgressPaymentStatus
): Promise<void> {
  const supabase = createClient()
  const { error } = await (supabase as any)
    .from('progress_payments')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (error) throw error
}

export async function deleteProgressPayment(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await (supabase as any).from('progress_payments').delete().eq('id', id)
  if (error) throw error
}
