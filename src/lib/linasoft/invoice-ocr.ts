import 'server-only'

import Anthropic from '@anthropic-ai/sdk'
import sharp from 'sharp'
import { getAnthropicClient, getAnthropicExtractionModel, getAnthropicModel } from '@/lib/ai/anthropicClient'
import { resolveInvoiceCurrency, type InvoiceCurrencyCode } from '@/lib/linasoft/invoice-currency'
import { invoiceGrandTotal, printedLineAmountOk } from '@/lib/linasoft/invoice-math'

/**
 * Fotoğraflanmış bir tedarikçi faturasını Claude ile okuyup başlık, kalemler
 * ve basılı toplamları düz sayılar olarak döndürür. Linasoft'a burada yazılmaz.
 *
 * Tek fatura okuması yapılır. Yan veya ters duran fotoğraf, o okumadan önce
 * dik konuma çevrilir; aksi halde Miktar ile B.Fiyat sütunları kayar.
 */

export const INVOICE_SCAN_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type InvoiceScanMediaType = (typeof INVOICE_SCAN_MEDIA_TYPES)[number]

export interface ScannedInvoiceLine {
  productCode: string
  description: string
  quantity: number
  unitPrice: number
  discounts: number[]
  vatRate: number
  lineTotal: number
  unsure: boolean
}

export interface ScannedInvoice {
  supplierName: string
  supplierTaxNo: string
  invoiceNo: string
  invoiceDate: string
  dueDate: string
  /** Faturada basılı para birimi. Simge yoksa TRY. */
  currency: InvoiceCurrencyCode
  lines: ScannedInvoiceLine[]
  totals: { gross: number; discount: number; net: number; vat: number; grand: number }
  warnings: string[]
}

export interface InvoiceOcrResult {
  invoice: ScannedInvoice
  models: string[]
  corrected: number[]
  unresolved: number[]
  ms: number
}

export class InvoiceOcrError extends Error {}

const LINE_PROPERTIES = {
  productCode: {
    type: 'string',
    description: 'Ürün kodu/barkod sütunu, basılı olduğu gibi; barkodsa sadece rakam.',
  },
  description: { type: 'string', description: 'Ürün/hizmet açıklaması.' },
  quantity: {
    type: 'number',
    description:
      'Yalnızca Miktar/MİKTAR/Adet sütununun o satırdaki hücresi. B.Fiyat veya KDV% sütunundaki rakamı miktar yapma. Hücrede 1 yazıyorsa 1.',
  },
  unitPrice: {
    type: 'number',
    description:
      'Yalnızca B.Fiyat / B.FİYAT / Birim Fiyat sütunu. 8,40 ise 8.40. Virgülden önceki 8 miktar değildir.',
  },
  discounts: {
    type: 'array',
    items: { type: 'number' },
    description:
      'İskonto oranı. Sütun başlığı IND, İND, IND., İND., IND%, İNDİRİM, INDIRIM, İndirim, indirim, İsk, İskonto veya İsk% olabilir. Başlığın altındaki yüzdeyi yaz: 15 veya %15 ise [15]. Sütun boşsa []. Bu yüzdeyi birim fiyattan düşme.',
  },
  vatRate: {
    type: 'number',
    description:
      'Yalnızca KDV% / K.D.V % sütununun o satırdaki hücresi. Sütunda 8, 10, 16, 18 veya 20 yazıyorsa onu yaz. Sütun doluysa 0 bırakma.',
  },
  lineTotal: { type: 'number', description: 'Yalnızca Tutar sütununun basılı hücresi. Miktar × fiyat diye yeniden üretme.' },
  unsure: { type: 'boolean', description: 'Bu satırda okunması zor bir değer varsa true.' },
} as const

const LINE_REQUIRED = [
  'productCode',
  'description',
  'quantity',
  'unitPrice',
  'discounts',
  'vatRate',
  'lineTotal',
  'unsure',
]

const READ_INVOICE_TOOL: Anthropic.Tool = {
  name: 'read_invoice',
  description:
    'Fotoğraftaki tedarikçi faturasının başlık bilgilerini, HER ürün satırını ve basılı toplamları çıkarır. Satır atlama, gruplama veya özetleme YASAK.',
  input_schema: {
    type: 'object',
    properties: {
      supplierName: {
        type: 'string',
        description:
          'Faturayı kesen satıcının unvanı, basılı olduğu gibi. Genellikle sol üsttedir. Alıcıyı (Sayın / sağ taraf) yazma.',
      },
      supplierTaxNo: { type: 'string', description: 'Satıcının vergi/VKN numarası; basılı değilse boş string.' },
      invoiceNo: { type: 'string', description: 'Fatura numarası (büyük basılı belge numarası).' },
      invoiceDate: { type: 'string', description: 'Fatura tarihi, YYYY-MM-DD biçiminde; okunamıyorsa boş string.' },
      dueDate: { type: 'string', description: 'Vade tarihi, YYYY-MM-DD; basılı değilse boş string.' },
      currency: {
        type: 'string',
        enum: ['TRY', 'USD', 'EUR', 'GBP'],
        description:
          'Faturada basılı para birimi. € veya EUR ise EUR, $ veya USD ise USD, £ / GBP / STG ise GBP. ₺, TL veya simge yoksa TRY. € görüp TRY yazma.',
      },
      lines: {
        type: 'array',
        description: 'Faturadaki HER ürün/hizmet satırı, yukarıdan aşağıya basılı sırayla.',
        items: {
          type: 'object',
          properties: LINE_PROPERTIES,
          required: LINE_REQUIRED,
        },
      },
      totals: {
        type: 'object',
        description: 'Faturanın basılı toplam satırları.',
        properties: {
          gross: { type: 'number', description: 'Brüt tutar; basılı değilse 0.' },
          discount: { type: 'number', description: 'Toplam iskonto; yoksa 0.' },
          net: { type: 'number', description: 'Ara toplam / KDV matrahı; basılı değilse 0.' },
          vat: { type: 'number', description: 'Toplam KDV; basılı değilse 0.' },
          grand: { type: 'number', description: 'Genel toplam; basılı değilse 0.' },
        },
        required: ['gross', 'discount', 'net', 'vat', 'grand'],
      },
      warnings: {
        type: 'array',
        items: { type: 'string' },
        description: 'Net okunamayan noktalar hakkında kısa Türkçe notlar.',
      },
    },
    required: ['supplierName', 'supplierTaxNo', 'invoiceNo', 'invoiceDate', 'dueDate', 'currency', 'lines', 'totals', 'warnings'],
  },
}

const INSTRUCTIONS = `Bu, Türkiye veya Kuzey Kıbrıs'ta bir tedarikçiden gelen faturanın fotoğrafıdır.
Yazı yan veya ters duruyorsa önce sayfayı dik kabul et: tablo başlıkları üstte, satırlar yatay, soldan sağa.
Sonra her ürün satırını yukarıdan aşağıya basılı sırayla oku.

Sütun kuralı — kaydırma yasak. Kalın tablo çizgileri sütun sınırıdır; çizgiyi rakam sanma, komşu sütuna geçme.
Her rakamı yalnızca kendi başlığının altındaki hücreden al:
- Miktar / MİKTAR / Adet → quantity. Hücrede 1 yazıyorsa quantity 1'dir.
- B.Fiyat / B.FİYAT / Birim Fiyat → unitPrice. 8,40 ise 8.40. Bu 8'i miktar yapma. İskontoyu fiyattan düşme.
- İskonto oranı → discounts. Başlık uzun ya da kısa olabilir: IND, İND, IND., İNDİRİM, INDIRIM, İndirim, indirim, İsk, İsk., İskonto, İsk%. Dar bir IND sütununun altındaki sayı iskonto yüzdesidir; atlama. 15, %15 veya 15,00 ise [15]. Sütun gerçekten boşsa []. 0 yazıp geçme.
- KDV% / K.D.V % / K.D.V% → vatRate. Başlığın altındaki yüzdeyi yaz (8, 10, 16, 18, 20). Sütun doluysa 0 yazma. IND sütununu KDV sanma.
- Tutar → lineTotal.
Örnek: Miktar=5, B.Fiyat=26,85, IND=15, K.D.V%=10 ise quantity=5, unitPrice=26.85, discounts=[15], vatRate=10. IND altındaki 15'i boş bırakmak yanlıştır.

- Satıcı unvanı genellikle sol üsttedir. Alıcıyı (Sayın, fatura adresi, sağ blok) tedarikçi sanma.
- Ürün adını faturada yazdığı gibi, kısaltmadan kopyala.
- Sayılar Türkçe biçimde olabilir (16.290,00 = 16290.00); düz sayı olarak döndür.
- El yazısı işaret/çarpı/imzaları yok say; bunlar mağazanın kendi kontrol işaretleridir.
- Para birimi faturadaki simgedir: € veya EUR ise EUR, $ veya USD ise USD, £ / GBP / STG ise GBP. Simge yoksa TRY. € görünüp TRY yazma.
- Birim fiyat bazen KDV dahildir. Çevirme; basılı rakamı yaz.
- Hiçbir şeyi hesaplama. Tutar tutsun diye miktarı veya fiyatı değiştirme. Emin değilsen o satırı unsure=true yap.`

const ORIENT_TOOL: Anthropic.Tool = {
  name: 'page_orientation',
  description: 'Fatura yazısının düz okunması için fotoğrafın saat yönünde kaç derece çevrileceğini söyler.',
  input_schema: {
    type: 'object',
    properties: {
      uprightRotation: {
        type: 'integer',
        enum: [0, 90, 180, 270],
        description:
          'Yazılar yatay, soldan sağa ve tablo başlığı üstteyse 0. Değilse bunu sağlamak için saat yönünde 90, 180 veya 270.',
      },
    },
    required: ['uprightRotation'],
  },
}

function asUprightRotation(value: unknown): 0 | 90 | 180 | 270 {
  const rotation = Number(value)
  if (rotation === 90 || rotation === 180 || rotation === 270) return rotation
  return 0
}

/** Telefonun EXIF çevirisini piksele işler. Zaten düzse dosyaya dokunmaz. */
async function bakeExif(data: string, mediaType: InvoiceScanMediaType): Promise<{ data: string; mediaType: InvoiceScanMediaType }> {
  try {
    const input = Buffer.from(data, 'base64')
    const orientation = (await sharp(input).metadata()).orientation
    if (!orientation || orientation === 1) return { data, mediaType }
    const upright = await sharp(input).rotate().jpeg({ quality: 90 }).toBuffer()
    return { data: upright.toString('base64'), mediaType: 'image/jpeg' }
  } catch {
    return { data, mediaType }
  }
}

async function rotateClockwise(data: string, degrees: 90 | 180 | 270): Promise<string> {
  const turned = await sharp(Buffer.from(data, 'base64')).rotate(degrees).jpeg({ quality: 90 }).toBuffer()
  return turned.toString('base64')
}

async function detectUprightRotation(client: Anthropic, model: string, image: { data: string; mediaType: InvoiceScanMediaType }): Promise<0 | 90 | 180 | 270> {
  try {
    const input = Buffer.from(image.data, 'base64')
    const preview = await sharp(input)
      .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 60 })
      .toBuffer()
    const stream = client.messages.stream({
      model,
      max_tokens: 80,
      tools: [ORIENT_TOOL],
      tool_choice: { type: 'tool', name: ORIENT_TOOL.name },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: preview.toString('base64') } },
            {
              type: 'text',
              text: 'Fatura yazısı yatay ve soldan sağa, tablo başlığı üstte mi? Öyleyse 0. Sayfa yan veya ters duruyorsa, yazı yatay ve soldan sağa gelecek şekilde fotoğrafın saat yönünde kaç derece çevrileceğini söyle: 90, 180 veya 270. Emin değilsen 0.',
            },
          ],
        },
      ],
    })
    const message = await stream.finalMessage()
    const raw = getToolInput<Record<string, unknown>>(message, ORIENT_TOOL.name)
    return asUprightRotation(raw.uprightRotation)
  } catch {
    return 0
  }
}

function discountRates(value: unknown): number[] {
  const raw = Array.isArray(value) ? value : value == null || value === '' ? [] : [value]
  return raw.flatMap((item) => {
    const text = String(item ?? '').trim().replace(/%/g, '').replace(/\s/g, '').replace(',', '.')
    const rate = Number(text)
    return rate > 0 && rate < 100 ? [rate] : []
  })
}

function getToolInput<T>(message: Anthropic.Message, toolName: string): T {
  const block = message.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === toolName
  )
  if (!block) throw new InvoiceOcrError('Fatura okunamadı (model beklenen veriyi döndürmedi).')
  return block.input as T
}

function normalizeInvoice(raw: Record<string, unknown>): ScannedInvoice {
  const lines = Array.isArray(raw.lines) ? (raw.lines as Record<string, unknown>[]) : []
  const totals = (raw.totals as Record<string, unknown>) || {}
  return {
    supplierName: String(raw.supplierName || '').trim(),
    supplierTaxNo: String(raw.supplierTaxNo || '').trim(),
    invoiceNo: String(raw.invoiceNo || '').trim(),
    invoiceDate: String(raw.invoiceDate || '').trim(),
    dueDate: String(raw.dueDate || '').trim(),
    currency: resolveInvoiceCurrency({
      currency: String(raw.currency || ''),
      warnings: Array.isArray(raw.warnings) ? raw.warnings.map((value) => String(value)) : [],
    }),
    lines: lines.map((line) => ({
      productCode: String(line.productCode || '').trim(),
      description: String(line.description || '').trim(),
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      discounts: discountRates(line.discounts),
      vatRate: Number(line.vatRate) || 0,
      lineTotal: Number(line.lineTotal) || 0,
      unsure: Boolean(line.unsure),
    })),
    totals: {
      gross: Number(totals.gross) || 0,
      discount: Number(totals.discount) || 0,
      net: Number(totals.net) || 0,
      vat: Number(totals.vat) || 0,
      grand: Number(totals.grand) || 0,
    },
    warnings: Array.isArray(raw.warnings) ? raw.warnings.map((value) => String(value)) : [],
  }
}

const round2 = (value: number) => Math.round(value * 100) / 100

/** EAN-13 / EAN-8 kontrol hanesi; 12 haneli kodlar burada genelde dahili kod olduğundan kontrol edilmez. */
export function barcodeCheckOk(code: string): boolean | null {
  const trimmed = code.trim()
  if (!/^\d+$/.test(trimmed) || ![8, 13].includes(trimmed.length)) return null
  const body = [...trimmed.slice(0, -1)].map(Number).reverse()
  const sum = body.reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === Number(trimmed[trimmed.length - 1])
}

/**
 * Basılı satır tutarı KDV hariç, KDV dahil, indirim öncesi ya da sonrası olabilir.
 * Birim fiyat KDV dahil basıldıysa tutar, fiyattan KDV düşülmüş matrah da olabilir.
 */
function lineAmountOk(line: ScannedInvoiceLine): boolean {
  return printedLineAmountOk({
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discounts: line.discounts,
    vatRate: line.vatRate,
    lineTotal: line.lineTotal,
  })
}

function lineProblem(line: ScannedInvoiceLine, reread = false): string | null {
  if (barcodeCheckOk(line.productCode) === false) return 'barkod kontrol hanesi tutmuyor'
  if (!(line.quantity > 0) || !(line.unitPrice > 0)) return 'miktar veya birim fiyat eksik'
  if (!lineAmountOk(line)) return 'miktar × birim fiyat, satır tutarına eşit değil'
  if (line.unsure && !reread) return 'ilk okumada belirsiz işaretlendi'
  return null
}

/** Satırlar basılı bir toplamla tutuyor mu (KDV hariç ya da KDV dahil birim fiyat düzeni). */
function totalsOk(invoice: ScannedInvoice): boolean {
  if (invoice.lines.length === 0) return false
  const sum = round2(invoice.lines.reduce((total, line) => total + line.lineTotal, 0))
  const printed = [invoice.totals.gross, invoice.totals.net, invoice.totals.grand].filter((value) => value > 0)
  if (printed.some((value) => Math.abs(sum - value) <= 0.5)) return true
  const inputs = invoice.lines.map((line) => ({
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discounts: line.discounts,
    vatRate: line.vatRate,
  }))
  const grand = invoice.totals.grand
  if (!(grand > 0)) return false
  const exclusive = invoiceGrandTotal(inputs, 'exclusive')
  const inclusive = invoiceGrandTotal(inputs, 'inclusive')
  return Math.abs(exclusive - grand) <= 0.5 || Math.abs(inclusive - grand) <= 0.5
}

/** Tek geçişte güçlü modele gidecek en fazla satır sayısı; fazlası genelde kötü fotoğraf demektir. */
const MAX_REREAD_LINES = 12

const REREAD_TOOL: Anthropic.Tool = {
  name: 'reread_lines',
  description: 'Yalnızca istenen satır numaralarını fotoğraftan yeniden okur.',
  input_schema: {
    type: 'object',
    properties: {
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: { lineNumber: { type: 'integer', description: 'İstenen 1 tabanlı satır numarası.' }, ...LINE_PROPERTIES },
          required: ['lineNumber', ...LINE_REQUIRED],
        },
      },
    },
    required: ['rows'],
  },
}

/**
 * İlk (ucuz) okumada tutmayan satırları güçlü modelle yeniden okur. Yalnızca o
 * satırlar istenir ve geri döner; tüm fatura ikinci kez okunmaz. Yeni okuma
 * ancak satır kontrolünden geçerse kabul edilir.
 */
async function rereadLines(
  client: Anthropic,
  model: string,
  image: { data: string; mediaType: InvoiceScanMediaType },
  invoice: ScannedInvoice,
  indexes: number[]
): Promise<number[]> {
  try {
    const listing = indexes
      .map((index) => {
        const line = invoice.lines[index]
        return `${index + 1}. satır — ilk okuma: kod=${line.productCode} | ${line.description} | miktar=${line.quantity} | b.fiyat=${line.unitPrice} | isk=${line.discounts.join('+') || '-'} | kdv%=${line.vatRate} | tutar=${line.lineTotal}`
      })
      .join('\n')
    const stream = client.messages.stream({
      model,
      max_tokens: 1500,
      tools: [REREAD_TOOL],
      tool_choice: { type: 'tool', name: REREAD_TOOL.name },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
            {
              type: 'text',
              text: `${INSTRUCTIONS}\n\nAşağıdaki satırlar ilk okumada tutmadı. Yalnızca bu satırları, fotoğraftaki yukarıdan aşağıya sıraya göre (ürün satırı 1, 2, 3…) yeniden oku. İlk okumaya güvenme; rakamları hücrelerden tekrar al.\n${listing}`,
            },
          ],
        },
      ],
    })
    const message = await stream.finalMessage()
    const raw = getToolInput<{ rows?: Array<Record<string, unknown>> }>(message, REREAD_TOOL.name)
    const fixed: number[] = []
    for (const row of raw.rows ?? []) {
      const index = Number(row.lineNumber) - 1
      if (!indexes.includes(index)) continue
      const candidate = normalizeInvoice({ lines: [row] }).lines[0]
      if (candidate && lineProblem(candidate, true) === null) {
        invoice.lines[index] = candidate
        fixed.push(index)
      }
    }
    return fixed
  } catch {
    return []
  }
}

async function askInvoice(
  client: Anthropic,
  model: string,
  image: { data: string; mediaType: InvoiceScanMediaType }
): Promise<{ invoice: ScannedInvoice; model: string }> {
  const stream = client.messages.stream({
    model,
    max_tokens: 4000,
    tools: [READ_INVOICE_TOOL],
    tool_choice: { type: 'tool', name: READ_INVOICE_TOOL.name },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
          { type: 'text', text: INSTRUCTIONS },
        ],
      },
    ],
  })
  const message = await stream.finalMessage()
  if (message.stop_reason === 'refusal') throw new InvoiceOcrError('Fatura okunamadı (model isteği reddetti).')
  const raw = getToolInput<Record<string, unknown>>(message, READ_INVOICE_TOOL.name)
  return { invoice: normalizeInvoice(raw), model: message.model }
}

/**
 * Faturayı hızlı modelle okur. Yazı yan duruyorsa fotoğraf önce dik çevrilir
 * ve okuma o kopyayla yapılır; düz fotoğrafta ekstra fatura okuması yoktur.
 * Tutmayan satır uyarı olarak forma düşer.
 */
export async function extractInvoiceFromImage(image: {
  data: string
  mediaType: InvoiceScanMediaType
}): Promise<InvoiceOcrResult> {
  const client = getAnthropicClient()
  if (!client) throw new InvoiceOcrError('ANTHROPIC_API_KEY tanımlı değil.')
  const started = Date.now()
  const reader = getAnthropicExtractionModel()
  const prepared = await bakeExif(image.data, image.mediaType)

  const orientationPromise = detectUprightRotation(client, reader, prepared)
  const firstPromise = askInvoice(client, reader, prepared)
  void firstPromise.catch(() => undefined)
  const rotation = await orientationPromise

  let read = firstPromise
  let turnedRead = false
  if (rotation === 90 || rotation === 180 || rotation === 270) {
    try {
      const turned = await rotateClockwise(prepared.data, rotation)
      read = askInvoice(client, reader, { data: turned, mediaType: 'image/jpeg' })
      turnedRead = true
    } catch {
      read = firstPromise
    }
  }

  let first: { invoice: ScannedInvoice; model: string }
  try {
    first = await read
  } catch (error) {
    if (!turnedRead) throw error
    first = await firstPromise
    turnedRead = false
  }
  const invoice = first.invoice
  if (turnedRead) {
    invoice.warnings = ['Fotoğraf yan duruyordu; okumadan önce dik konuma getirildi.', ...invoice.warnings]
  }

  if (invoice.lines.length === 0) {
    throw new InvoiceOcrError('Fotoğrafta okunabilir bir ürün satırı bulunamadı. Daha net bir fotoğrafla tekrar deneyin.')
  }

  const rowsConfirmed = [invoice.totals.gross, invoice.totals.net, invoice.totals.grand].some(
    (value) => value > 0 && Math.abs(round2(invoice.lines.reduce((total, line) => total + line.lineTotal, 0)) - value) <= 0.5
  )
  const findUnresolved = () =>
    invoice.lines.flatMap((line, index) => {
      const problem = lineProblem(line, corrected.includes(index))
      if (!problem) return []
      if (rowsConfirmed && problem.startsWith('miktar × birim fiyat')) return []
      return [index]
    })
  const corrected: number[] = []
  const models = [first.model]
  let unresolved = findUnresolved()
  if (unresolved.length > 0 && unresolved.length <= MAX_REREAD_LINES) {
    const strong = getAnthropicModel()
    if (strong !== reader) {
      const readImage = turnedRead ? { data: await rotateClockwise(prepared.data, rotation as 90 | 180 | 270), mediaType: 'image/jpeg' as const } : prepared
      const fixed = await rereadLines(client, strong, readImage, invoice, unresolved)
      if (fixed.length > 0) {
        corrected.push(...fixed)
        models.push(strong)
        invoice.warnings = [...invoice.warnings, `Satır ${fixed.map((index) => index + 1).join(', ')} güçlü modelle yeniden okundu.`]
        unresolved = findUnresolved()
      }
    }
  }
  if (!totalsOk(invoice)) {
    invoice.warnings = [...invoice.warnings, 'Satırların toplamı faturadaki toplamla tutmuyor; eksik ya da fazla satır olabilir.']
  }
  for (const index of unresolved) {
    invoice.warnings = [...invoice.warnings, `Satır ${index + 1} doğrulanamadı; elle kontrol edin.`]
  }

  return { invoice, models, corrected, unresolved, ms: Date.now() - started }
}
