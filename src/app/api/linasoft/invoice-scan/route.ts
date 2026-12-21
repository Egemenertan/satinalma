import { NextResponse } from 'next/server'
import { requireInvoiceViewer } from '@/lib/linasoft/invoice-auth'
import {
  extractInvoiceFromImage,
  InvoiceOcrError,
  INVOICE_SCAN_MEDIA_TYPES,
  type InvoiceScanMediaType,
} from '@/lib/linasoft/invoice-ocr'
import { loadMatchCatalogs, matchScannedInvoice } from '@/lib/linasoft/invoice-match'
import { choosePriceBasis, invoiceStatement, type PriceBasis } from '@/lib/linasoft/invoice-math'
import { toUserFacingAiErrorMessage } from '@/lib/ai/friendlyError'

export const runtime = 'nodejs'
export const maxDuration = 120

/** Tarayıcı yüklemeden önce küçültüyor; bu yalnızca aşırı büyük dosyaları durdurur. */
const MAX_BYTES = 8 * 1024 * 1024
const DEFAULT_FIRMA_ID = 1
const SCAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

/**
 * POST /api/linasoft/invoice-scan (multipart, alan adı "image")
 *
 * Fatura fotoğrafını Claude ile okur ve Linasoft'un cari/stok kartlarıyla
 * eşleştirir. Hiçbir şey Linasoft'a yazılmaz — sonuç, kullanıcının kontrol
 * edeceği fatura işleme formunu doldurur.
 */
export async function POST(request: Request) {
  const auth = await requireInvoiceViewer()
  if (!auth.viewer) return fail(auth.error || 'Yetkisiz erişim.', auth.status)

  const form = await request.formData().catch(() => null)
  const file = form?.get('image')
  if (!(file instanceof File)) return fail('Fotoğraf bulunamadı.')
  if (file.size === 0) return fail('Fotoğraf boş görünüyor.')
  if (file.size > MAX_BYTES) return fail('Fotoğraf 8 MB\'den büyük olamaz.')
  if (!(INVOICE_SCAN_MEDIA_TYPES as readonly string[]).includes(file.type)) {
    return fail('JPEG, PNG ya da WEBP bir fotoğraf yükleyin.')
  }

  const firmaIdRaw = form?.get('firmaId')
  const firmaId = typeof firmaIdRaw === 'string' && /^\d+$/.test(firmaIdRaw) ? Number(firmaIdRaw) : DEFAULT_FIRMA_ID
  const requestedId = form?.get('scanId')
  const scanId = typeof requestedId === 'string' && SCAN_ID.test(requestedId) ? requestedId : crypto.randomUUID()

  // Okuma bitmeden satır açılır. Açık olan bilgisayar ekranı bu kaydı anında görür.
  await auth.viewer.supabase.from('linasoft_invoice_scans').insert({
    id: scanId,
    created_by: auth.viewer.userId,
    status: 'reading',
    snapshot: {},
  })

  try {
    const data = Buffer.from(await file.arrayBuffer()).toString('base64')
    const catalogsReady = loadMatchCatalogs(firmaId)
    const ocr = await extractInvoiceFromImage({ data, mediaType: file.type as InvoiceScanMediaType })
    await catalogsReady
    const matched = await matchScannedInvoice(ocr.invoice, { firmaId, supabase: auth.viewer.supabase })
    const amountLines = matched.invoice.lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discounts: line.discounts,
      vatRate: line.vatRate,
    }))
    const priceBasis: PriceBasis = choosePriceBasis(amountLines, matched.invoice.totals.grand)
    const grandTotal = invoiceStatement(amountLines, priceBasis, matched.invoice.totals).grand
    const invoiceDate = /^\d{4}-\d{2}-\d{2}$/.test(matched.invoice.invoiceDate) ? matched.invoice.invoiceDate : null

    await auth.viewer.supabase
      .from('linasoft_invoice_scans')
      .update({
        status: 'scanned',
        supplier_name: matched.invoice.supplierName,
        invoice_no: matched.invoice.invoiceNo,
        invoice_date: invoiceDate,
        grand_total: grandTotal,
        price_basis: priceBasis,
        snapshot: { matched, priceBasis, models: ocr.models },
        error_message: null,
      })
      .eq('id', scanId)

    return NextResponse.json({
      matched,
      priceBasis,
      scanId,
      models: ocr.models,
      corrected: ocr.corrected.length,
      unresolved: ocr.unresolved.length,
      seconds: Math.round(ocr.ms / 100) / 10,
    })
  } catch (error) {
    const message = error instanceof InvoiceOcrError
      ? error.message
      : toUserFacingAiErrorMessage(error, 'linasoft-invoice-scan')
    await auth.viewer.supabase
      .from('linasoft_invoice_scans')
      .update({ status: 'failed', error_message: message.slice(0, 500) })
      .eq('id', scanId)
    if (error instanceof InvoiceOcrError) return fail(error.message, 422)
    return fail(message, 502)
  }
}
