const MAX_INT32 = 2_147_483_647

export interface ParsedInvoiceDocNo {
  /** Tek karakterlik evrak serisi; faturada tek harfli önek yoksa undefined (sunucu varsayılanı kullanılır). */
  evrakSeri?: string
  /** Linasoft `faturaFis.evrakNo` için pozitif 32-bit tam sayı; geçerli rakam yoksa null. */
  evrakNo: number | null
}

/**
 * Fatura numarası metninden (`A-004521`, `B 12345`, `001234`, `GIB2026000001234` vb.)
 * Linasoft'un beklediği `evrakSeri` (tek karakter) ve pozitif tam sayı `evrakNo` değerlerini çıkarır.
 */
export function parseInvoiceDocNo(raw: string | number | null | undefined): ParsedInvoiceDocNo {
  const text = String(raw ?? '').trim()
  if (!text) return { evrakNo: null }

  const singlePrefix = text.match(/^([A-Za-z])[\s\-/.:_]*(\d+)$/)
  let evrakSeri: string | undefined
  let digits: string

  if (singlePrefix) {
    evrakSeri = singlePrefix[1].toUpperCase()
    digits = singlePrefix[2]
  } else {
    digits = text.replace(/\D/g, '')
  }

  if (!digits) return { evrakSeri, evrakNo: null }

  const stripped = digits.replace(/^0+/, '')
  if (!stripped) return { evrakSeri, evrakNo: null }

  let num = Number(stripped)
  if (!Number.isSafeInteger(num) || num > MAX_INT32) {
    const tail = stripped.slice(-9).replace(/^0+/, '')
    num = tail ? Number(tail) : 0
  }

  if (!Number.isInteger(num) || num <= 0 || num > MAX_INT32) {
    return { evrakSeri, evrakNo: null }
  }

  return { evrakSeri, evrakNo: num }
}
