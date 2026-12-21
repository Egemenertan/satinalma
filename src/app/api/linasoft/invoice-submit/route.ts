import { NextResponse } from 'next/server'
import { requireInvoiceViewer } from '@/lib/linasoft/invoice-auth'
import {
  createFaturaKayit,
  createStokKayit,
  fetchKdvListesi,
  fetchProjeListesi,
  fetchStokBirimListesi,
  LINASOFT_INVOICE_CURRENCIES,
  type StokKayitResult,
} from '@/lib/linasoft/client'
import { barcodeCheckOk } from '@/lib/linasoft/barcode'
import { parseInvoiceDocNo } from '@/lib/linasoft/invoice-doc-no'
import { invalidateMatchCatalog, loadMatchCatalogs } from '@/lib/linasoft/invoice-match'
import { invoiceStatement, unitPriceForLinasoft, type PriceBasis, type PrintedInvoiceTotals } from '@/lib/linasoft/invoice-math'
import { saveRememberedStockMappings, stockMappingKey, type SaveStockMappingEntry } from '@/lib/linasoft/stock-mapping-memory'

export const runtime = 'nodejs'
export const maxDuration = 30

const DEFAULT_FIRMA_ID = 1
/** Linasoft'ta Alış Fatura türü (sondada doğrulanmıştır; 2 = Satış Fatura, burada kullanılmaz). */
const FATURA_TURU_ALIS = 1
/** Linasoft evrak serisi tek karakter ister; LINASOFT_INVOICE_EVRAK_SERI ile değiştirilir. */
const DEFAULT_EVRAK_SERI = 'A'
const MAX_LINES = 60
const DAY = /^\d{4}-\d{2}-\d{2}$/

interface SubmitLine {
  stokId: number
  stokAdi?: string
  scannedDescription?: string
  productCode?: string
  stokBirimId: number
  birimAdi?: string
  miktar: number
  fiyat: number
  discounts?: number[]
  kdvId: number
  aciklama?: string
}

interface SubmitDraft {
  firmaId?: number
  cariKartId: number
  cariUnvani: string
  projeId: number
  faturaSubeId: number
  stokDepoId: number
  paraCinsiId: number
  faturaTarihi: string
  vadeTarihi?: string
  aciklama?: string
  evrakSeri?: string
  evrakNo?: number
  invoiceNo?: string
  lines: SubmitLine[]
  expectedTotal: number
  printedTotals?: PrintedInvoiceTotals
  priceBasis?: PriceBasis
  scanId?: string | null
}

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status })
}

/**
 * POST /api/linasoft/invoice-submit
 *
 * Kullanıcının formda onayladığı faturayı Linasoft'a GERÇEK, KALICI bir
 * kayıt olarak yazar. Linasoft'ta silme/iptal API'si yok — bu yüzden her
 * şey burada yeniden doğrulanır ve sonuç (başarılı ya da başarısız)
 * `linasoft_invoice_submissions` tablosuna denetim kaydı olarak yazılır.
 */
export async function POST(request: Request) {
  const auth = await requireInvoiceViewer()
  if (!auth.viewer) return fail(auth.error || 'Yetkisiz erişim.', auth.status)

  const draft = (await request.json().catch(() => null)) as SubmitDraft | null
  if (!draft) return fail('Geçersiz istek gövdesi.')

  const firmaId = Number.isInteger(draft.firmaId) && draft.firmaId! > 0 ? draft.firmaId! : DEFAULT_FIRMA_ID
  const cariKartId = Number(draft.cariKartId)
  const cariUnvani = String(draft.cariUnvani || '').trim()
  const projeId = Number(draft.projeId)
  const faturaSubeId = Number(draft.faturaSubeId)
  const stokDepoId = Number(draft.stokDepoId)
  const paraCinsiId = Number(draft.paraCinsiId)
  const faturaTarihi = String(draft.faturaTarihi || '').trim()
  const vadeTarihi = String(draft.vadeTarihi || faturaTarihi).trim()
  const aciklama = String(draft.aciklama || '').trim().slice(0, 200)
  const parsedDocNo = draft.invoiceNo ? parseInvoiceDocNo(draft.invoiceNo) : { evrakSeri: undefined, evrakNo: null }
  const evrakSeri = String(draft.evrakSeri || parsedDocNo.evrakSeri || process.env.LINASOFT_INVOICE_EVRAK_SERI || DEFAULT_EVRAK_SERI)
    .trim()
    .toLocaleUpperCase('tr-TR')
  const rawEvrakNo = Number(draft.evrakNo)
  const evrakNo = Number.isInteger(rawEvrakNo) && rawEvrakNo > 0 ? rawEvrakNo : (parsedDocNo.evrakNo ?? 0)
  const lines = Array.isArray(draft.lines) ? draft.lines : []

  if ([...evrakSeri].length !== 1) return fail('Evrak serisi tek karakter olmalıdır. Linasoft seri ayarını kontrol edin.')
  if (!Number.isInteger(evrakNo) || evrakNo <= 0 || evrakNo > 2_147_483_647) {
    return fail('Fatura numarası (evrak no) sıfırdan büyük bir tam sayı olmalıdır.')
  }
  if (!(cariKartId > 0)) return fail('Tedarikçi (cari kart) seçin.')
  if (!cariUnvani) return fail('Cari unvanı eksik.')
  if (!(projeId > 0)) return fail('Proje seçin.')
  if (!(faturaSubeId > 0)) return fail('Fatura şubesi seçin.')
  if (!(stokDepoId > 0)) return fail('Depo seçin.')
  if (!LINASOFT_INVOICE_CURRENCIES.some((currency) => currency.id === paraCinsiId)) return fail('Geçersiz para birimi.')
  if (!DAY.test(faturaTarihi)) return fail('Fatura tarihi geçersiz.')
  if (faturaTarihi > new Date().toISOString().slice(0, 10)) return fail('Fatura tarihi gelecekte olamaz.')
  if (vadeTarihi && (!DAY.test(vadeTarihi) || vadeTarihi < faturaTarihi)) return fail('Vade tarihi fatura tarihinden önce olamaz.')
  if (lines.length === 0) return fail('En az bir ürün satırı ekleyin.')
  if (lines.length > MAX_LINES) return fail(`Bir faturada en fazla ${MAX_LINES} satır olabilir.`)

  let kdvRates: Awaited<ReturnType<typeof fetchKdvListesi>>
  let projeAdi = ''
  let defaultBirimId = 1
  let birimNameById = new Map<number, string>()
  try {
    const [rates, projects, birimler] = await Promise.all([
      fetchKdvListesi(),
      fetchProjeListesi(firmaId),
      fetchStokBirimListesi(firmaId).catch(() => [] as Awaited<ReturnType<typeof fetchStokBirimListesi>>),
    ])
    kdvRates = rates
    projeAdi = projects.find((project) => project.id === projeId)?.adi || ''
    birimNameById = new Map(birimler.map((b) => [b.birimId, b.adi] as const))
    const adet = birimler.find((b) => b.adi.toLocaleUpperCase('tr-TR') === 'ADET')
    defaultBirimId = adet?.birimId ?? birimler[0]?.birimId ?? 1
  } catch {
    return fail('KDV oranları veya proje listesi doğrulanamadı. Tekrar deneyin.', 502)
  }
  if (!projeAdi) return fail('Seçilen proje Linasoft listesinde yok. Sayfayı yenileyip tekrar seçin.')
  const kdvById = new Map(kdvRates.map((rate) => [rate.kdvId, rate.oran]))

  const normalizedLines: SubmitLine[] = []
  for (const [index, line] of lines.entries()) {
    const stokId = Number(line.stokId)
    const stokBirimId = Number(line.stokBirimId)
    const miktar = Number(line.miktar)
    const fiyat = Number(line.fiyat)
    const kdvId = Number(line.kdvId)
    const discounts = Array.isArray(line.discounts) ? line.discounts.filter((value) => Number(value) > 0) : []

    if (!(miktar > 0) || miktar >= 1_000_000) return fail(`${index + 1}. satır: miktar geçersiz.`)
    if (!(fiyat > 0) || fiyat >= 10_000_000) return fail(`${index + 1}. satır: birim fiyat geçersiz.`)
    if (!kdvById.has(kdvId)) return fail(`${index + 1}. satır: KDV oranı geçersiz. Sayfayı yenileyin.`)
    if (discounts.length > 3 || discounts.some((value) => value <= 0 || value >= 100)) {
      return fail(`${index + 1}. satır: iskonto oranı geçersiz.`)
    }
    const stokAdi = String(line.stokAdi || line.aciklama || '').trim()
    if (!(stokId > 0) && !stokAdi) {
      return fail(`${index + 1}. satır: yeni stok kartı oluşturmak için ürün adı gerekli.`)
    }

    normalizedLines.push({
      stokId: stokId > 0 ? stokId : 0,
      stokAdi,
      scannedDescription: String(line.scannedDescription || stokAdi).trim(),
      productCode: String(line.productCode || '').trim(),
      stokBirimId: stokBirimId > 0 ? stokBirimId : defaultBirimId,
      birimAdi: String(line.birimAdi || birimNameById.get(stokBirimId > 0 ? stokBirimId : defaultBirimId) || '').trim(),
      miktar,
      fiyat,
      discounts,
      kdvId,
      aciklama: String(line.aciklama || '').trim().slice(0, 100),
    })
  }

  const priceBasis: PriceBasis = draft.priceBasis === 'inclusive' ? 'inclusive' : 'exclusive'
  const printed = draft.printedTotals
  const printedTotals =
    printed && [printed.gross, printed.discount, printed.vat, printed.grand].every((value) => value == null || Number.isFinite(Number(value)))
      ? {
          gross: Number(printed.gross) || 0,
          discount: Number(printed.discount) || 0,
          vat: Number(printed.vat) || 0,
          grand: Number(printed.grand) || 0,
        }
      : undefined
  const recomputedTotal = invoiceStatement(
    normalizedLines.map((line) => ({
      quantity: line.miktar,
      unitPrice: line.fiyat,
      discounts: line.discounts || [],
      vatRate: kdvById.get(line.kdvId) || 0,
    })),
    priceBasis,
    printedTotals
  ).grand
  if (Math.abs(recomputedTotal - Number(draft.expectedTotal)) > 0.02) {
    return fail('Toplam tutar uyuşmuyor. Satırları kontrol edip tekrar deneyin.')
  }

  const note = aciklama.replace(/^proje:\s*[^·]*·?\s*/i, '').trim()
  const projeAciklama = `Proje: ${projeAdi}${note ? ` · ${note}` : ''}`.slice(0, 200)

  // Stok kartı bağlı olmayan satırlar için Linasoft'ta otomatik stok kartı aç (mükerrer kontrolü ile).
  const createdStocks: StokKayitResult[] = []
  const missingLines = normalizedLines.filter((line) => !(line.stokId > 0))
  if (missingLines.length > 0) {
    const existingByKey = new Map<string, { stokId: number; stokBirimId: number; stokAdi: string; birimAdi: string }>()
    try {
      const { products } = await loadMatchCatalogs(firmaId)
      for (const product of products) {
        const key = stockMappingKey(product.adi)
        if (key && !existingByKey.has(key)) {
          existingByKey.set(key, {
            stokId: product.stokId,
            stokBirimId: product.birimId || defaultBirimId,
            stokAdi: product.adi,
            birimAdi: product.birimAdi,
          })
        }
      }
    } catch {
      // Katalog okunamazsa doğrudan oluşturmaya devam et.
    }

    const createdInBatch = new Map<string, StokKayitResult>()
    for (const line of missingLines) {
      const name = (line.stokAdi || line.aciklama || '').trim()
      const key = stockMappingKey(name)

      const existing = key ? existingByKey.get(key) : undefined
      if (existing) {
        line.stokId = existing.stokId
        line.stokBirimId = existing.stokBirimId
        line.stokAdi = existing.stokAdi
        line.birimAdi = existing.birimAdi
        continue
      }

      const alreadyCreated = key ? createdInBatch.get(key) : undefined
      if (alreadyCreated) {
        line.stokId = alreadyCreated.stokId
        line.stokBirimId = alreadyCreated.birimId
        line.stokAdi = alreadyCreated.adi
        line.birimAdi = alreadyCreated.birimAdi
        continue
      }

      const code = line.productCode || ''
      const validBarcode = barcodeCheckOk(code) === true ? code.replace(/\D/g, '') : ''
      const netUnitPrice = unitPriceForLinasoft(line.fiyat, kdvById.get(line.kdvId) || 0, priceBasis)

      try {
        const created = await createStokKayit({
          firmaId,
          adi: name.toLocaleUpperCase('tr-TR'),
          birim1Id: line.stokBirimId || defaultBirimId,
          paraCinsiId,
          alisFiyati: netUnitPrice,
          alisKdvId: line.kdvId,
          satisKdvId: line.kdvId,
          stokTuru: 5,
          barkod: validBarcode,
          referansKodu: validBarcode ? '' : code,
          aciklama: `Fatura otomasyonu (${cariUnvani})`,
        })
        createdStocks.push(created)
        if (key) createdInBatch.set(key, created)
        line.stokId = created.stokId
        line.stokBirimId = created.birimId
        line.stokAdi = created.adi
        line.birimAdi = created.birimAdi || birimNameById.get(created.birimId) || ''
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Yeni stok kartı oluşturulamadı.'
        return fail(`Stok kartı oluşturulamadı (${name}): ${message}`, 502)
      }
    }

    if (createdStocks.length > 0) {
      invalidateMatchCatalog(firmaId)
    }
  }

  const payload = {
    firmaId,
    faturaTuru: FATURA_TURU_ALIS,
    cariKartId,
    projeId,
    projeAdi,
    faturaSubeId,
    stokDepoId,
    paraCinsiId,
    faturaTarihi: `${faturaTarihi}T00:00:00`,
    vadeTarihi: `${vadeTarihi}T00:00:00`,
    aciklama: projeAciklama,
    evrakSeri,
    evrakNo,
    lines: normalizedLines.map((line) => ({
      stokId: line.stokId,
      stokBirimId: line.stokBirimId,
      miktar: line.miktar,
      fiyat: unitPriceForLinasoft(line.fiyat, kdvById.get(line.kdvId) || 0, priceBasis),
      kdvId: line.kdvId,
      aciklama: line.aciklama,
      iskOran1: line.discounts?.[0] || 0,
      iskOran2: line.discounts?.[1] || 0,
      iskOran3: line.discounts?.[2] || 0,
    })),
  }

  const scanId = typeof draft.scanId === 'string' && /^[0-9a-f-]{36}$/i.test(draft.scanId) ? draft.scanId : null

  const auditBase = {
    created_by: auth.viewer.userId,
    firma_id: firmaId,
    cari_kart_id: cariKartId,
    cari_unvani: cariUnvani,
    para_cinsi_id: paraCinsiId,
    fatura_tarihi: faturaTarihi,
    toplam_tutar: recomputedTotal,
    line_count: normalizedLines.length,
    payload,
  }

  try {
    const result = await createFaturaKayit(payload)
    await auth.viewer.supabase.from('linasoft_invoice_submissions').insert({
      ...auditBase,
      status: 'sent',
      linasoft_fis_no: result.fisNo,
    })
    if (scanId) {
      await auth.viewer.supabase
        .from('linasoft_invoice_scans')
        .update({ status: 'sent', linasoft_fis_no: result.fisNo, error_message: null })
        .eq('id', scanId)
    }
    const mappingEntries: SaveStockMappingEntry[] = normalizedLines
      .filter((line) => line.stokId > 0 && (line.scannedDescription || line.stokAdi))
      .map((line) => ({
        rawDescription: line.scannedDescription || line.stokAdi || '',
        productCode: line.productCode,
        stokId: line.stokId,
        stokAdi: line.stokAdi || line.aciklama || '',
        stokBirimId: line.stokBirimId,
        birimAdi: line.birimAdi,
      }))
    await saveRememberedStockMappings(auth.viewer.supabase, {
      firmaId,
      cariKartId,
      userId: auth.viewer.userId,
      entries: mappingEntries,
    })
    return NextResponse.json({
      ok: true,
      fisNo: result.fisNo,
      cariUnvani: result.cariUnvani,
      createdStockCount: createdStocks.length,
      createdStocks,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Linasoft\'a gönderilemedi.'
    await auth.viewer.supabase.from('linasoft_invoice_submissions').insert({
      ...auditBase,
      status: 'failed',
      error_message: message.slice(0, 500),
    })
    if (scanId) {
      await auth.viewer.supabase
        .from('linasoft_invoice_scans')
        .update({ status: 'failed', error_message: message.slice(0, 500) })
        .eq('id', scanId)
    }
    return fail(message, 502)
  }
}
