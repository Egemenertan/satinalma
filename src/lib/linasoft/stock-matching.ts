import type { LinasoftStokItem } from './client'

/**
 * Fatura satırı açıklamasını Linasoft stok kartlarıyla eşleştiren saf (yan etkisiz)
 * yardımcılar. Fatura okuması genelde BÜYÜK HARF ve çoğunlukla ASCII ("SUT", "COCA COLA"),
 * stok kartları ise Türkçe karakterli olabilir; bu yüzden iki taraf da aynı biçime katlanır.
 */

export const digits = (value: string) => value.replace(/\D/g, '')

/** Barkod karşılaştırmasında baştaki sıfırları yok say (tarayıcı/yazıcı eklenip çıkarabiliyor). */
export const barcodeKey = (value: string): string => {
  const d = digits(value).replace(/^0+/, '')
  return d.length >= 6 ? d : ''
}

const FOLD: Record<string, string> = { ı: 'i', ğ: 'g', ü: 'u', ş: 's', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' }

/** Küçük harfe çevirir ve Türkçe karakterleri ASCII karşılığına katlar (İ/I/ı hepsi i). */
export function fold(value: string): string {
  return value.toLocaleLowerCase('tr-TR').replace(/[ığüşöçâîû]/g, (ch) => FOLD[ch] ?? ch)
}

const STOP_WORDS = new Set([
  'ml', 'gr', 'g', 'kg', 'lt', 'l', 'cl', 'adet', 'ad', 'x', 'li', 'lu', 've',
  'ltd', 'tic', 'san', 'sti', 'as', 'a', 's',
])

const SIZE_PATTERN = /(\d+(?:[.,]\d+)?)\s*(ml|cl|litre|lt|l|gram|gr|g|kilo|kg)(?![a-z])/g

/** 1l → 1000ml, 1kg → 1000g: farklı yazılışlar aynı boyuta iner. */
function canonicalSize(amount: string, unit: string): string {
  const value = Number(amount.replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return ''
  if (unit === 'ml') return `${value}ml`
  if (unit === 'cl') return `${value * 10}ml`
  if (unit === 'l' || unit === 'lt' || unit === 'litre') return `${value * 1000}ml`
  if (unit === 'g' || unit === 'gr' || unit === 'gram') return `${value}g`
  return `${value * 1000}g`
}

export interface TokenizedText {
  words: string[]
  sizes: string[]
}

export function tokenize(value: string): TokenizedText {
  const sizes: string[] = []
  const text = fold(value).replace(SIZE_PATTERN, (_match, amount: string, unit: string) => {
    const size = canonicalSize(amount, unit)
    if (size) sizes.push(size)
    return ' '
  })
  const words = text
    .split(/[^0-9a-z]+/)
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word))
  return { words, sizes }
}

export interface ProductEntry {
  product: LinasoftStokItem
  words: Set<string>
  sizes: Set<string>
  weight: number
}

export interface ProductIndex {
  entries: ProductEntry[]
  byToken: Map<string, number[]>
  vocab: string[]
  idf: Map<string, number>
  rareIdf: number
  barcodes: Array<{ key: string; index: number }>
}

export function buildProductIndex(products: LinasoftStokItem[]): ProductIndex {
  const entries: ProductEntry[] = []
  const byToken = new Map<string, number[]>()
  for (const product of products) {
    const { words, sizes } = tokenize(product.adi)
    const entry: ProductEntry = { product, words: new Set(words), sizes: new Set(sizes), weight: 0 }
    const index = entries.push(entry) - 1
    for (const word of entry.words) {
      const list = byToken.get(word)
      if (list) list.push(index)
      else byToken.set(word, [index])
    }
  }

  const total = Math.max(entries.length, 1)
  const idf = new Map<string, number>()
  for (const [word, list] of byToken) idf.set(word, Math.log(1 + total / list.length))
  for (const entry of entries) {
    entry.weight = [...entry.words].reduce((sum, word) => sum + (idf.get(word) ?? 0), 0)
  }

  const barcodes: Array<{ key: string; index: number }> = []
  entries.forEach((entry, index) => {
    const key = barcodeKey(entry.product.barkod)
    if (key) barcodes.push({ key, index })
  })

  return { entries, byToken, vocab: [...byToken.keys()], idf, rareIdf: Math.log(1 + total), barcodes }
}

export interface ScoredProduct {
  index: number
  score: number
  /** Her iki tarafta da boyut (500ml, 1kg…) var ve hiçbiri tutmuyor: büyük ihtimalle farklı ürün. */
  sizeConflict: boolean
}

/** Önek eşleşmesi (KOLA ~ KOLALI): kısa kelime en az 4 harf, uzunluk oranı en az 0.6. */
function prefixRelated(a: string, b: string): boolean {
  const shorter = a.length <= b.length ? a : b
  const longer = a.length <= b.length ? b : a
  return shorter.length >= 4 && shorter.length / longer.length >= 0.6 && longer.startsWith(shorter)
}

/**
 * Metni stok kartlarına karşı puanlar (0..1). Nadir kelimeler (marka/tür) sık geçen
 * kelimelerden (kutu, adet) daha çok sayılır; boyut çelişkisi puanı keser.
 */
export function scoreProducts(index: ProductIndex, text: string): ScoredProduct[] {
  const { words, sizes } = tokenize(text)
  if (words.length === 0) return []

  const weights = words.map((word) => (index.idf.get(word) ?? index.rareIdf * 0.5))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  if (totalWeight <= 0) return []

  // Ürün başına, her fatura kelimesi için en iyi eşleşme çarpanı.
  const best = new Map<number, number[]>()
  const note = (productIndex: number, wordIndex: number, factor: number) => {
    let row = best.get(productIndex)
    if (!row) {
      row = new Array(words.length).fill(0)
      best.set(productIndex, row)
    }
    if (factor > row[wordIndex]) row[wordIndex] = factor
  }

  words.forEach((word, wordIndex) => {
    for (const productIndex of index.byToken.get(word) ?? []) note(productIndex, wordIndex, 1)
    if (word.length >= 4) {
      for (const token of index.vocab) {
        if (token !== word && prefixRelated(word, token)) {
          for (const productIndex of index.byToken.get(token) ?? []) note(productIndex, wordIndex, 0.8)
        }
      }
    }
  })

  const scored: ScoredProduct[] = []
  for (const [productIndex, row] of best) {
    const entry = index.entries[productIndex]
    const matched = row.reduce((sum, factor, wordIndex) => sum + factor * weights[wordIndex], 0)
    const recall = matched / totalWeight
    const precision = entry.weight > 0 ? Math.min(1, matched / entry.weight) : 0
    let score = recall * 0.7 + precision * 0.3

    let sizeConflict = false
    if (sizes.length > 0 && entry.sizes.size > 0) {
      if (sizes.some((size) => entry.sizes.has(size))) score = Math.min(1, score + 0.08)
      else {
        sizeConflict = true
        score *= 0.5
      }
    } else if (sizes.length > 0) {
      score *= 0.92
    }
    scored.push({ index: productIndex, score, sizeConflict })
  }
  return scored.sort((a, b) => b.score - a.score)
}

/** Fatura kelimelerinin hedef metinde geçme oranı (cari unvanı eşleştirmesi için). */
export function wordCoverage(invoiceWords: string[], target: Set<string>): number {
  if (invoiceWords.length === 0) return 0
  let hits = 0
  for (const word of invoiceWords) {
    if (target.has(word) || [...target].some((candidate) => prefixRelated(word, candidate))) hits++
  }
  return hits / invoiceWords.length
}

function hammingAtMostOne(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let differences = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i] && ++differences > 1) return false
  }
  return differences === 1
}

/** Okunan barkodun tek rakamı yanlışsa, aynı uzunlukta ve bir rakam farklı stok barkodlarını bulur. */
export function nearBarcodeMatches(index: ProductIndex, code: string): number[] {
  const d = digits(code)
  if (d.length !== 8 && d.length !== 13) return []
  return index.barcodes
    .filter((entry) => hammingAtMostOne(entry.key.padStart(d.length, '0'), d))
    .map((entry) => entry.index)
}
