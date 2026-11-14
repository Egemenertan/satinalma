import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { effectiveInvoiceAmount } from '@/lib/site-invoice-aggregation'
import { fetchAllRows } from '@/lib/reports/fetchAll'
import {
  LINASOFT_INVOICE_CURRENCIES,
  fetchCariDurum,
  fetchCariHareket,
} from '@/lib/linasoft/client'
import {
  addCurrency,
  classifyMovement,
  currencyTotals,
  debtAmount,
  linasoftCurrencyCode,
  istanbulDate,
  movementAmount,
} from '@/lib/linasoft/invoice-comparison'
import { linasoftAccountsForSupplier } from '@/lib/linasoft/supplier-accounts'

export const runtime = 'nodejs'
export const maxDuration = 60

type InvoiceRow = {
  amount: number | string | null
  grand_total: number | string | null
  currency: string | null
  created_at: string | null
  parent_invoice_id: string | null
}

type OtherMovementRow = {
  cariKartId: number
  label: string
  currency: string
  date: string | null
  type: string
  description: string
  amount: number
  kind: 'fatura' | 'odeme' | 'duzeltme'
}

type MovementGroup = {
  invoiceCount: number
  totals: Map<string, number>
  paidTotals: Map<string, number>
  adjustmentTotals: Map<string, number>
  rows: OtherMovementRow[]
}

function emptyGroup(): MovementGroup {
  return { invoiceCount: 0, totals: new Map(), paidTotals: new Map(), adjustmentTotals: new Map(), rows: [] }
}

function groupResult(group: MovementGroup) {
  return {
    invoiceCount: group.invoiceCount,
    totals: currencyTotals(group.totals),
    paid: currencyTotals(group.paidTotals),
    adjustments: currencyTotals(group.adjustmentTotals),
    rows: group.rows,
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: supplierId } = await params
  const accounts = linasoftAccountsForSupplier(supplierId)
  if (!accounts) {
    return NextResponse.json({ matched: false })
  }

  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Oturum bulunamadı' }, { status: 401 })
  }

  let orders: { id: string }[]
  try {
    orders = await fetchAllRows<{ id: string }>((from, to) =>
      supabase.from('orders').select('id').eq('supplier_id', supplierId).order('id').range(from, to)
    )
  } catch {
    return NextResponse.json({ error: 'Siparişler okunamadı' }, { status: 500 })
  }

  const orderIds = orders.map((order) => order.id).filter(Boolean)
  const invoices: InvoiceRow[] = []
  try {
    for (let index = 0; index < orderIds.length; index += 150) {
      const chunk = orderIds.slice(index, index + 150)
      const rows = await fetchAllRows<InvoiceRow>((from, to) =>
        supabase
          .from('invoices')
          .select('id, amount, grand_total, currency, created_at, parent_invoice_id')
          .in('order_id', chunk)
          .is('parent_invoice_id', null)
          .order('id')
          .range(from, to)
      )
      invoices.push(...rows)
    }
  } catch {
    return NextResponse.json({ error: 'Faturalar okunamadı' }, { status: 500 })
  }

  const recorded = invoices.filter((invoice) => invoice.created_at)
  if (recorded.length === 0) {
    return NextResponse.json({
      matched: true,
      from: null,
      to: istanbulDate(new Date()),
      system: { invoiceCount: 0, totals: [] },
      purchase: { invoiceCount: 0, totals: [], paid: [] },
      other: { invoiceCount: 0, totals: [], paid: [], adjustments: [], rows: [] },
      debt: { totals: [] },
      accounts: [],
    })
  }

  const from = recorded
    .map((invoice) => invoice.created_at as string)
    .sort()[0]
  const fromDate = istanbulDate(from)
  const toDate = istanbulDate(new Date())

  const systemTotals = new Map<string, number>()
  let systemCount = 0
  for (const invoice of recorded) {
    if (istanbulDate(invoice.created_at as string) < fromDate) continue
    const amount = effectiveInvoiceAmount(invoice)
    if (amount <= 0) continue
    systemCount += 1
    addCurrency(systemTotals, (invoice.currency || 'TRY').trim() || 'TRY', amount)
  }

  try {
    const accountResults = await Promise.all(
      accounts.map(async (account) => {
        const purchase = emptyGroup()
        const other = emptyGroup()
        const debtTotals = new Map<string, number>()

        const [movements, balances] = await Promise.all([
          Promise.all(
            LINASOFT_INVOICE_CURRENCIES.map(async (currency) => ({
              currency: currency.code,
              rows: await fetchCariHareket({
                cariKartId: account.cariKartId,
                paraCinsiId: currency.id,
                from: fromDate,
                to: toDate,
              }),
            }))
          ),
          fetchCariDurum(account.cariKartId),
        ])

        for (const bucket of movements) {
          for (const row of bucket.rows) {
            const kind = classifyMovement(row)
            if (!kind) continue
            const amount = movementAmount(kind, row)
            if (amount === 0) continue
            if (kind === 'alisFatura') {
              purchase.invoiceCount += 1
              addCurrency(purchase.totals, bucket.currency, amount)
            } else if (kind === 'alisOdeme') {
              addCurrency(purchase.paidTotals, bucket.currency, amount)
            } else if (kind === 'digerFatura') {
              other.invoiceCount += 1
              addCurrency(other.totals, bucket.currency, amount)
              other.rows.push({
                cariKartId: account.cariKartId,
                label: account.label,
                currency: bucket.currency,
                date: row.islemTarihi,
                type: row.islemTurAdi || '',
                description: row.aciklama || '',
                amount,
                kind: 'fatura',
              })
            } else if (kind === 'digerOdeme') {
              addCurrency(other.paidTotals, bucket.currency, amount)
              other.rows.push({
                cariKartId: account.cariKartId,
                label: account.label,
                currency: bucket.currency,
                date: row.islemTarihi,
                type: row.islemTurAdi || '',
                description: row.aciklama || '',
                amount,
                kind: 'odeme',
              })
            } else {
              addCurrency(other.adjustmentTotals, bucket.currency, amount)
              other.rows.push({
                cariKartId: account.cariKartId,
                label: account.label,
                currency: bucket.currency,
                date: row.islemTarihi,
                type: row.islemTurAdi || '',
                description: row.aciklama || '',
                amount,
                kind: 'duzeltme',
              })
            }
          }
        }

        for (const balance of balances) {
          const debt = debtAmount(balance.balance, balance.kind)
          if (debt == null) continue
          addCurrency(debtTotals, linasoftCurrencyCode(balance.currency), debt)
        }

        return {
          cariKartId: account.cariKartId,
          label: account.label,
          purchase: groupResult(purchase),
          other: groupResult(other),
          debt: { totals: currencyTotals(debtTotals) },
        }
      })
    )

    const purchaseTotals = new Map<string, number>()
    const purchasePaid = new Map<string, number>()
    const otherTotals = new Map<string, number>()
    const otherPaid = new Map<string, number>()
    const otherAdjustments = new Map<string, number>()
    const debtTotals = new Map<string, number>()
    const otherRows: OtherMovementRow[] = []
    let purchaseCount = 0
    let otherCount = 0
    for (const account of accountResults) {
      purchaseCount += account.purchase.invoiceCount
      otherCount += account.other.invoiceCount
      for (const total of account.purchase.totals) addCurrency(purchaseTotals, total.currency, total.amount)
      for (const total of account.purchase.paid) addCurrency(purchasePaid, total.currency, total.amount)
      for (const total of account.other.totals) addCurrency(otherTotals, total.currency, total.amount)
      for (const total of account.other.paid) addCurrency(otherPaid, total.currency, total.amount)
      for (const total of account.other.adjustments) addCurrency(otherAdjustments, total.currency, total.amount)
      for (const total of account.debt.totals) addCurrency(debtTotals, total.currency, total.amount)
      otherRows.push(...account.other.rows)
    }
    otherRows.sort((a, b) => (b.date || '').localeCompare(a.date || ''))

    return NextResponse.json({
      matched: true,
      from: fromDate,
      to: toDate,
      system: { invoiceCount: systemCount, totals: currencyTotals(systemTotals) },
      purchase: { invoiceCount: purchaseCount, totals: currencyTotals(purchaseTotals), paid: currencyTotals(purchasePaid) },
      other: {
        invoiceCount: otherCount,
        totals: currencyTotals(otherTotals),
        paid: currencyTotals(otherPaid),
        adjustments: currencyTotals(otherAdjustments),
        rows: otherRows,
      },
      debt: { totals: currencyTotals(debtTotals) },
      accounts: accountResults.filter(
        (account) =>
          account.purchase.invoiceCount > 0 ||
          account.purchase.totals.length > 0 ||
          account.purchase.paid.length > 0 ||
          account.other.invoiceCount > 0 ||
          account.other.totals.length > 0 ||
          account.other.paid.length > 0 ||
          account.other.adjustments.length > 0 ||
          account.debt.totals.length > 0
      ),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Linasoft verisi alınamadı'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
