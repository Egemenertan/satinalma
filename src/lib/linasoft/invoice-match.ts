import 'server-only'

import { fetchCariListesi, fetchStokListesi, type LinasoftCariListItem, type LinasoftStokItem } from './client'
import { barcodeCheckOk, type ScannedInvoice, type ScannedInvoiceLine } from './invoice-ocr'

/**
 * Okunan faturayı Linasoft'un cari (tedarikçi) ve stok (ürün) kartlarıyla
 * eşleştirir. Hiçbir şeye karar vermez — her satırın durumunu döndürür,
 * kullanıcı formda onaylar ya da elle düzeltir. market-panel'deki aynı
 * amaçlı modülden (barkod/kod önce, sonra en yakın isim) uyarlanmıştır.
 */

export type LineMatchStatus = 'code' | 'suggested' | 'missing'

export interface LineMatch {
  status: LineMatchStatus
  product: LinasoftStokItem | null
  candidates: LinasoftStokItem[]
}

export interface MatchedLine {
  scanned: ScannedInvoiceLine
  match: LineMatch
  /** Basılı kod bir barkoda benziyor ama kontrol hanesi tutmuyorsa: bir rakam yanlış okunmuş olabilir. */
  codeWarning: string | null
}

export interface MatchedSupplier {
  cariKartId: number
  cariKartKodu: number
  cariUnvani: string
}

export interface MatchedInvoice {
  invoice: ScannedInvoice
  supplier: MatchedSupplier | null
  supplierCandidates: LinasoftCariListItem[]
  lines: MatchedLine[]
}

const digits = (value: string) => value.replace(/\D/g, '')
/** Barkod karşılaştırmasında baştaki sıfırları yok say (tarayıcı/yazıcı eklenip çıkarabiliyor). */
const barcodeKey = (value: string): string => {
  const d = digits(value).replace(/^0+/, '')
  return d.length >= 6 ? d : ''
}

const STOP_WORDS = new Set([
  'ml', 'gr', 'g', 'kg', 'lt', 'l', 'cl', 'adet', 'ad', 'x', 'li', 'lu', 'lı', 'lü', 've',
  'ltd', 'tic', 'san', 'şti', 'sti', 'a.ş', 'as',
])

function tokens(value: string): string[] {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/(\d+)\s*(ml|gr|g|kg|lt|l|cl)\b/g, '$1$2')
    .split(/[^0-9a-zçğıöşü]+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token))
}

/** Fatura metninin, ürün/cari adında geçen kelime oranı. */
function similarity(invoiceText: string[], targetWords: Set<string>): number {
  if (invoiceText.length === 0) return 0
  let hits = 0
  for (const token of invoiceText) {
    if (targetWords.has(token) || [...targetWords].some((word) => word.length >= 4 && (word.startsWith(token) || token.startsWith(word)))) {
      hits++
    }
  }
  return hits / invoiceText.length
}

function matchLine(
  scanned: ScannedInvoiceLine,
  byBarcode: Map<string, LinasoftStokItem>,
  byKodu: Map<number, LinasoftStokItem>,
  named: { product: LinasoftStokItem; words: Set<string> }[]
): MatchedLine {
  const key = barcodeKey(scanned.productCode)
  const codeWarning = barcodeCheckOk(scanned.productCode) === false
    ? `Kod ${scanned.productCode} hatalı okunmuş olabilir (barkod kontrol hanesi tutmuyor).`
    : null

  const byBarcodeHit = key ? byBarcode.get(key) : undefined
  if (byBarcodeHit) return { scanned, match: { status: 'code', product: byBarcodeHit, candidates: [] }, codeWarning }

  const numericCode = Number(digits(scanned.productCode))
  const byKoduHit = Number.isFinite(numericCode) && numericCode > 0 ? byKodu.get(numericCode) : undefined
  if (byKoduHit) return { scanned, match: { status: 'code', product: byKoduHit, candidates: [] }, codeWarning }

  const words = tokens(scanned.description)
  const ranked = named
    .map(({ product, words: productWords }) => ({ product, score: similarity(words, productWords) }))
    .filter((entry) => entry.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
  const candidates = ranked.map((entry) => entry.product)

  if (ranked.length > 0 && ranked[0].score >= 0.75 && (ranked.length === 1 || ranked[0].score - ranked[1].score >= 0.15)) {
    return { scanned, match: { status: 'suggested', product: ranked[0].product, candidates }, codeWarning }
  }
  return { scanned, match: { status: 'missing', product: null, candidates }, codeWarning }
}

function matchSupplier(invoice: ScannedInvoice, accounts: LinasoftCariListItem[]): { supplier: MatchedSupplier | null; candidates: LinasoftCariListItem[] } {
  const words = tokens(invoice.supplierName)
  if (words.length === 0) return { supplier: null, candidates: [] }

  const ranked = accounts
    .map((account) => ({ account, score: similarity(words, new Set(tokens(account.cariUnvani))) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)

  if (ranked.length === 0 || ranked[0].score < 0.34) return { supplier: null, candidates: [] }

  const best = ranked[0].account
  return {
    supplier: { cariKartId: best.cariKartId, cariKartKodu: best.cariKartKodu, cariUnvani: best.cariUnvani },
    candidates: ranked.map((entry) => entry.account),
  }
}

const CATALOG_TTL_MS = 5 * 60 * 1000

interface MatchCatalog {
  accounts: LinasoftCariListItem[]
  products: LinasoftStokItem[]
}

let catalogCache: { firmaId: number; at: number; value: MatchCatalog } | null = null
let catalogFlight: { firmaId: number; promise: Promise<MatchCatalog> } | null = null

/** Cari ve stok listesi okuma sırasında hazırlanır; birkaç dakika bellekte kalır. */
export function loadMatchCatalogs(firmaId: number): Promise<MatchCatalog> {
  if (catalogCache && catalogCache.firmaId === firmaId && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return Promise.resolve(catalogCache.value)
  }
  if (catalogFlight?.firmaId === firmaId) return catalogFlight.promise
  const promise = Promise.all([
    fetchAllAccounts(firmaId),
    fetchStokListesi(firmaId).then((list) => list.filter((product) => !product.pasifMi)),
  ])
    .then(([accounts, products]) => {
      const value = { accounts, products }
      catalogCache = { firmaId, at: Date.now(), value }
      return value
    })
    .finally(() => {
      if (catalogFlight?.promise === promise) catalogFlight = null
    })
  catalogFlight = { firmaId, promise }
  return promise
}

/** Aynı cariKartId birden fazla cari türünde görünebildiği için birleştirip tekilleştiriyoruz. */
async function fetchAllAccounts(firmaId: number): Promise<LinasoftCariListItem[]> {
  const lists = await Promise.all(
    [1, 2, 3].map((cariTuru) => fetchCariListesi({ firmaId, cariTuru }).catch(() => [] as LinasoftCariListItem[]))
  )
  const byId = new Map<number, LinasoftCariListItem>()
  for (const list of lists) {
    for (const account of list) {
      if (account.cariKartId && !byId.has(account.cariKartId)) byId.set(account.cariKartId, account)
    }
  }
  return [...byId.values()]
}

export async function matchScannedInvoice(invoice: ScannedInvoice, options: { firmaId: number }): Promise<MatchedInvoice> {
  const { accounts, products } = await loadMatchCatalogs(options.firmaId)

  const byBarcode = new Map<string, LinasoftStokItem>()
  const byKodu = new Map<number, LinasoftStokItem>()
  for (const product of products) {
    const key = barcodeKey(product.barkod)
    if (key && !byBarcode.has(key)) byBarcode.set(key, product)
    if (product.kodu && !byKodu.has(product.kodu)) byKodu.set(product.kodu, product)
  }
  const named = products.map((product) => ({ product, words: new Set(tokens(product.adi)) }))

  const lines = invoice.lines.map((scanned) => matchLine(scanned, byBarcode, byKodu, named))
  const { supplier, candidates: supplierCandidates } = matchSupplier(invoice, accounts)

  return { invoice, supplier, supplierCandidates, lines }
}

export async function searchLinasoftSuppliers(firmaId: number, query: string): Promise<LinasoftCariListItem[]> {
  const needle = query.trim().toLocaleLowerCase('tr-TR')
  if (needle.length < 2) return []
  const { accounts } = await loadMatchCatalogs(firmaId)
  const words = tokens(needle)
  return accounts
    .filter((account) => account.cariUnvani.toLocaleLowerCase('tr-TR').includes(needle) || similarity(words, new Set(tokens(account.cariUnvani))) >= 0.5)
    .slice(0, 20)
}

export async function searchLinasoftProducts(firmaId: number, query: string): Promise<LinasoftStokItem[]> {
  const needle = query.trim().toLocaleLowerCase('tr-TR')
  if (needle.length < 2) return []
  const { products } = await loadMatchCatalogs(firmaId)
  const digitsNeedle = digits(needle)
  const words = tokens(needle)
  const exact: LinasoftStokItem[] = []
  const partial: LinasoftStokItem[] = []
  for (const product of products) {
    if (product.pasifMi) continue
    if (digitsNeedle && (digits(product.barkod) === digitsNeedle || String(product.kodu) === digitsNeedle)) {
      exact.push(product)
      continue
    }
    const nameLower = product.adi.toLocaleLowerCase('tr-TR')
    if (nameLower.includes(needle) || similarity(words, new Set(tokens(product.adi))) >= 0.5) partial.push(product)
    if (exact.length + partial.length >= 60) break
  }
  return [...exact, ...partial].slice(0, 20)
}
