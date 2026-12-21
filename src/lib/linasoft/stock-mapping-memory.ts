import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { fold } from './stock-matching'

/**
 * Tedarikçi + ürün açıklamasını eşleştirme hafızası için normalize eder.
 * Küçük/büyük harf, Türkçe karakter ve noktalama farklarını yok sayar.
 */
export function stockMappingKey(description: string): string {
  return fold(description)
    .replace(/[^0-9a-z]+/g, ' ')
    .trim()
}

export async function loadRememberedStockMappings(
  supabase: SupabaseClient,
  firmaId: number,
  cariKartId: number
): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  if (!(cariKartId > 0)) return map
  try {
    const { data, error } = await supabase
      .from('linasoft_stock_mappings')
      .select('normalized_key, stok_id')
      .eq('firma_id', firmaId)
      .eq('cari_kart_id', cariKartId)
    if (error || !Array.isArray(data)) return map
    for (const row of data) {
      const key = typeof row.normalized_key === 'string' ? row.normalized_key : ''
      const stokId = Number(row.stok_id) || 0
      if (key && stokId > 0) map.set(key, stokId)
    }
  } catch {
    // Tablo henüz uygulanmamışsa veya ağ hatası olursa fatura okuma akışını bozma.
  }
  return map
}

export interface SaveStockMappingEntry {
  rawDescription: string
  productCode?: string
  stokId: number
  stokKodu?: number
  stokAdi: string
  stokBirimId: number
  birimAdi?: string
}

export async function saveRememberedStockMappings(
  supabase: SupabaseClient,
  input: {
    firmaId: number
    cariKartId: number
    userId: string
    entries: SaveStockMappingEntry[]
  }
): Promise<void> {
  if (!(input.cariKartId > 0) || input.entries.length === 0) return
  const deduped = new Map<string, SaveStockMappingEntry>()
  for (const entry of input.entries) {
    const key = stockMappingKey(entry.rawDescription)
    if (!key || !(entry.stokId > 0)) continue
    deduped.set(key, entry)
  }
  if (deduped.size === 0) return

  const now = new Date().toISOString()
  const rows = [...deduped.entries()].map(([normalizedKey, entry]) => ({
    firma_id: input.firmaId,
    cari_kart_id: input.cariKartId,
    normalized_key: normalizedKey,
    product_code: String(entry.productCode || '').trim().slice(0, 64),
    raw_description: entry.rawDescription.trim().slice(0, 200),
    stok_id: entry.stokId,
    stok_kodu: entry.stokKodu || 0,
    stok_adi: entry.stokAdi.trim().slice(0, 200),
    stok_birim_id: entry.stokBirimId > 0 ? entry.stokBirimId : 1,
    birim_adi: String(entry.birimAdi || '').trim().slice(0, 40),
    created_by: input.userId,
    updated_at: now,
  }))

  try {
    await supabase
      .from('linasoft_stock_mappings')
      .upsert(rows, { onConflict: 'firma_id,cari_kart_id,normalized_key' })
  } catch {
    // Hafıza kaydı başarısız olsa bile gönderilmiş faturayı hata gibi gösterme.
  }
}
