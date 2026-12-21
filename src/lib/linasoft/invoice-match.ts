import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchCariListesi, fetchStokListesi, type LinasoftCariListItem, type LinasoftStokItem } from './client'
import { barcodeCheckOk } from './barcode'
import type { ScannedInvoice, ScannedInvoiceLine } from './invoice-ocr'
import { loadRememberedStockMappings, stockMappingKey } from './stock-mapping-memory'
import {
  barcodeKey,
  buildProductIndex,
  digits,
  fold,
  nearBarcodeMatches,
  scoreProducts,
  tokenize,
  wordCoverage,
  type ProductIndex,
} from './stock-matching'

/**
 * Okunan faturayı Linasoft'un cari (tedarikçi) ve stok (ürün) kartlarıyla
 * eşleştirir. Hiçbir şeye karar vermez — her satırın durumunu döndürür,
 * kullanıcı formda onaylar ya da elle düzeltir. market-panel'deki aynı
 * amaçlı modülden (barkod/kod önce, sonra en yakın isim) uyarlanmıştır.
 */

export type LineMatchStatus = 'remembered' | 'code' | 'suggested' | 'missing'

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

/** Bu eşiğin üstünde ve rakiplerinden belirgin ayrışan aday otomatik önerilir. */
const SUGGEST_SCORE = 0.72
const SUGGEST_GAP = 0.12
const CANDIDATE_SCORE = 0.45
/** Dahili stok koduyla tutan ama adı hiç benzemeyen kart, tedarikçi kodu çakışması sayılır. */
const CODE_NAME_MIN_SCORE = 0.3

function matchLine(
  scanned: ScannedInvoiceLine,
  index: ProductIndex,
  byId: Map<number, LinasoftStokItem>,
  byBarcode: Map<string, LinasoftStokItem>,
  byKodu: Map<number, LinasoftStokItem>,
  rememberedByKey: Map<string, number>
): MatchedLine {
  const key = barcodeKey(scanned.productCode)
  const barcodeBad = barcodeCheckOk(scanned.productCode) === false
  let codeWarning = barcodeBad
    ? `Kod ${scanned.productCode} hatalı okunmuş olabilir (barkod kontrol hanesi tutmuyor).`
    : null

  const memKey = stockMappingKey(scanned.description)
  const rememberedStokId = memKey ? rememberedByKey.get(memKey) : undefined
  const rememberedHit = rememberedStokId ? byId.get(rememberedStokId) : undefined
  if (rememberedHit) {
    return { scanned, match: { status: 'remembered', product: rememberedHit, candidates: [] }, codeWarning }
  }

  const byBarcodeHit = key ? byBarcode.get(key) : undefined
  if (byBarcodeHit) return { scanned, match: { status: 'code', product: byBarcodeHit, candidates: [] }, codeWarning }

  const scored = scoreProducts(index, scanned.description)
  const scoreOf = new Map(scored.map((entry) => [entry.index, entry.score]))

  const numericCode = Number(digits(scanned.productCode))
  const byKoduHit = Number.isFinite(numericCode) && numericCode > 0 ? byKodu.get(numericCode) : undefined
  if (byKoduHit) {
    const hitIndex = index.entries.findIndex((entry) => entry.product === byKoduHit)
    const nameScore = scoreOf.get(hitIndex) ?? 0
    // Açıklama yoksa kod tek kanıttır; varsa ad da en azından uzaktan benzemeli.
    if (!scanned.description.trim() || nameScore >= CODE_NAME_MIN_SCORE) {
      return { scanned, match: { status: 'code', product: byKoduHit, candidates: [] }, codeWarning }
    }
  }

  const candidates = scored
    .filter((entry) => entry.score >= CANDIDATE_SCORE)
    .slice(0, 5)
    .map((entry) => index.entries[entry.index].product)

  // Bir rakamı yanlış okunmuş barkod: tek adayı öner, kullanıcı onaylasın.
  if (!byBarcodeHit && key) {
    const near = nearBarcodeMatches(index, scanned.productCode)
    if (near.length === 1) {
      const product = index.entries[near[0]].product
      codeWarning = `Kod ${scanned.productCode} stokta birebir yok; bir rakamı farklı olan ${product.adi} önerildi.`
      return {
        scanned,
        match: { status: 'suggested', product, candidates: [product, ...candidates.filter((candidate) => candidate !== product)].slice(0, 5) },
        codeWarning,
      }
    }
  }

  const top = scored[0]
  const second = scored[1]
  if (
    top &&
    top.score >= SUGGEST_SCORE &&
    !top.sizeConflict &&
    (!second || top.score - second.score >= SUGGEST_GAP)
  ) {
    return { scanned, match: { status: 'suggested', product: index.entries[top.index].product, candidates }, codeWarning }
  }
  return { scanned, match: { status: 'missing', product: null, candidates }, codeWarning }
}

function matchSupplier(invoice: ScannedInvoice, accounts: LinasoftCariListItem[]): { supplier: MatchedSupplier | null; candidates: LinasoftCariListItem[] } {
  const words = tokenize(invoice.supplierName).words
  if (words.length === 0) return { supplier: null, candidates: [] }

  const ranked = accounts
    .map((account) => ({ account, score: wordCoverage(words, new Set(tokenize(account.cariUnvani).words)) }))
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
  index: ProductIndex
}

let catalogCache: { firmaId: number; at: number; value: MatchCatalog } | null = null
let catalogFlight: { firmaId: number; promise: Promise<MatchCatalog> } | null = null

/** Yeni stok kartı oluşturulduğunda bellek içi katalog önbelleğini temizler. */
export function invalidateMatchCatalog(firmaId?: number): void {
  if (firmaId == null || catalogCache?.firmaId === firmaId) catalogCache = null
}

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
      const value = { accounts, products, index: buildProductIndex(products) }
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

export async function matchScannedInvoice(
  invoice: ScannedInvoice,
  options: { firmaId: number; supabase?: SupabaseClient }
): Promise<MatchedInvoice> {
  const { accounts, products, index } = await loadMatchCatalogs(options.firmaId)

  const { supplier, candidates: supplierCandidates } = matchSupplier(invoice, accounts)
  const rememberedByKey =
    options.supabase && supplier?.cariKartId
      ? await loadRememberedStockMappings(options.supabase, options.firmaId, supplier.cariKartId)
      : new Map<string, number>()

  const byId = new Map<number, LinasoftStokItem>()
  const byBarcode = new Map<string, LinasoftStokItem>()
  const byKodu = new Map<number, LinasoftStokItem>()
  for (const product of products) {
    if (product.stokId && !byId.has(product.stokId)) byId.set(product.stokId, product)
    const key = barcodeKey(product.barkod)
    if (key && !byBarcode.has(key)) byBarcode.set(key, product)
    if (product.kodu && !byKodu.has(product.kodu)) byKodu.set(product.kodu, product)
  }
  const lines = invoice.lines.map((scanned) => matchLine(scanned, index, byId, byBarcode, byKodu, rememberedByKey))

  return { invoice, supplier, supplierCandidates, lines }
}

export async function searchLinasoftSuppliers(firmaId: number, query: string): Promise<LinasoftCariListItem[]> {
  const needle = fold(query.trim())
  if (needle.length < 2) return []
  const { accounts } = await loadMatchCatalogs(firmaId)
  const words = tokenize(needle).words
  return accounts
    .filter((account) => fold(account.cariUnvani).includes(needle) || wordCoverage(words, new Set(tokenize(account.cariUnvani).words)) >= 0.5)
    .slice(0, 20)
}

export async function searchLinasoftProducts(firmaId: number, query: string): Promise<LinasoftStokItem[]> {
  const needle = fold(query.trim())
  if (needle.length < 2) return []
  const { products, index } = await loadMatchCatalogs(firmaId)
  const digitsNeedle = digits(needle)
  const exact: LinasoftStokItem[] = []
  const contains: LinasoftStokItem[] = []
  for (const product of products) {
    if (product.pasifMi) continue
    if (digitsNeedle && (digits(product.barkod) === digitsNeedle || String(product.kodu) === digitsNeedle)) {
      exact.push(product)
    } else if (fold(product.adi).includes(needle)) {
      contains.push(product)
    }
  }
  const ranked = scoreProducts(index, needle)
    .filter((entry) => entry.score >= CANDIDATE_SCORE)
    .map((entry) => index.entries[entry.index].product)
  const seen = new Set<LinasoftStokItem>()
  return [...exact, ...contains, ...ranked]
    .filter((product) => !product.pasifMi && !seen.has(product) && seen.add(product))
    .slice(0, 20)
}
