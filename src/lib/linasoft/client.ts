const DEFAULT_BASE_URL = 'https://disservis.linasoft.com.tr:1519'

export type LinasoftCurrency = {
  id: number
  code: 'TRY' | 'USD' | 'EUR' | 'GBP'
}

export const LINASOFT_INVOICE_CURRENCIES: LinasoftCurrency[] = [
  { id: 1, code: 'TRY' },
  { id: 2, code: 'USD' },
  { id: 3, code: 'EUR' },
  { id: 4, code: 'GBP' },
]

export type LinasoftMovement = {
  islemTarihi: string | null
  islemTurAdi: string | null
  aciklama: string | null
  belgeNo: string | null
  borc: number
  alacak: number
}

export type LinasoftBalance = {
  currency: string
  debit: number
  credit: number
  balance: number
  kind: string
}

/** Tarih verilmezse Linasoft yalnızca içinde bulunulan yılı döndürür. */
const BALANCE_FROM = '2000-01-01T00:00:00'

type TokenCache = {
  token: string
  refreshAt: number
}

let tokenCache: TokenCache | null = null

function baseUrl(): string {
  return (process.env.LINASOFT_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '')
}

function credentials() {
  const lisansKodu = process.env.LINASOFT_LISANS_KODU
  const apiKullanici = process.env.LINASOFT_API_KULLANICI
  const apiSifre = process.env.LINASOFT_API_SIFRE
  if (!lisansKodu || !apiKullanici || !apiSifre) {
    throw new Error('Linasoft bağlantı bilgileri eksik')
  }
  return { lisansKodu, apiKullanici, apiSifre }
}

function feedbackMessage(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const feedback = (payload as { geriBildirimDto?: { aciklama?: string; Aciklama?: string } }).geriBildirimDto
  return feedback?.aciklama || feedback?.Aciklama || ''
}

async function linasoftPost<T>(path: string, body: unknown, extraHeaders: Record<string, string>): Promise<T> {
  const response = await fetch(`${baseUrl()}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  })

  const payload = (await response.json().catch(() => null)) as T | null
  if (!response.ok) {
    const message = feedbackMessage(payload) || `Linasoft yanıtı alınamadı (${response.status})`
    const error = new Error(message) as Error & { status?: number }
    error.status = response.status
    throw error
  }
  if (!payload) throw new Error('Linasoft boş yanıt döndü')
  return payload
}

async function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.refreshAt > Date.now()) return tokenCache.token

  const { lisansKodu, apiKullanici, apiSifre } = credentials()
  const login = await linasoftPost<{
    token?: string | null
    sessionBitisUtc?: string
    geriBildirimDto?: { aciklama?: string }
  }>(
    '/LinaDisServisApi/Menu/Giris',
    {},
    {
      LisansKodu: lisansKodu,
      ApiKullanici: apiKullanici,
      ApiSifre: apiSifre,
    }
  )

  if (!login.token) {
    throw new Error(login.geriBildirimDto?.aciklama || 'Linasoft oturumu açılamadı')
  }

  const sessionEnd = login.sessionBitisUtc ? Date.parse(login.sessionBitisUtc) : Date.now() + 60 * 60 * 1000
  tokenCache = {
    token: login.token,
    refreshAt: Math.min(sessionEnd, Date.now() + 30 * 60 * 1000) - 60 * 1000,
  }
  return login.token
}

function authHeaders(token: string): Record<string, string> {
  const { lisansKodu, apiKullanici, apiSifre } = credentials()
  return {
    LisansKodu: lisansKodu,
    ApiKullanici: apiKullanici,
    ApiSifre: apiSifre,
    Authorization: `Bearer ${token}`,
  }
}

export async function fetchCariDurum(cariKartId: number): Promise<LinasoftBalance[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    cariDurum?: Array<{
      paraCinsi?: string | null
      borc?: number
      alacak?: number
      bakiye?: number
      bakiyeTuru?: string | null
    }> | null
  }>(
    '/LinaDisServisApi/Cari/CariDurum',
    { cariKartId, bslTarihi: BALANCE_FROM },
    authHeaders(token)
  )

  return (payload.cariDurum ?? [])
    .map((row) => ({
      currency: (row.paraCinsi || '').trim(),
      debit: Number(row.borc) || 0,
      credit: Number(row.alacak) || 0,
      balance: Number(row.bakiye) || 0,
      kind: (row.bakiyeTuru || '').trim(),
    }))
    .filter((row) => row.currency)
}

export type LinasoftCariListItem = {
  cariKartId: number
  cariKartKodu: number
  cariUnvani: string
  referansKodu: string
}

/** Cari kart arama (tedarikçi/alıcı eşleştirme için). Büyük listeler döner; çağıran taraf filtreler. */
export async function fetchCariListesi(input: { firmaId: number; cariTuru: number }): Promise<LinasoftCariListItem[]> {
  const token = await accessToken()
  const payload = await linasoftPost<Record<string, unknown>>(
    '/LinaDisServisApi/Cari/CariListesi',
    { firmaId: input.firmaId, cariTuru: input.cariTuru },
    authHeaders(token)
  )
  const list = Object.values(payload).find((value) => Array.isArray(value)) as
    | Array<Record<string, unknown>>
    | undefined
  return (list ?? []).map((row) => ({
    cariKartId: Number(row.cariKartId) || 0,
    cariKartKodu: Number(row.cariKartKodu) || 0,
    cariUnvani: String(row.cariUnvani || '').trim(),
    referansKodu: String(row.referansKodu || '').trim(),
  }))
}

export type LinasoftStokItem = {
  stokId: number
  kodu: number
  adi: string
  barkod: string
  birimId: number
  birimAdi: string
  pasifMi: boolean
}

/** Stok kartları (ürün eşleştirme için). */
export async function fetchStokListesi(firmaId: number): Promise<LinasoftStokItem[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    stokListesi?: Array<{
      id?: number
      kodu?: number
      adi?: string | null
      barkod?: string | null
      stokBirim1Id?: number
      stokBirim1Adi?: string | null
      pasifMi?: number
    }> | null
  }>('/LinaDisServisApi/Stok/StokListesi', { firmaId }, authHeaders(token))

  return (payload.stokListesi ?? []).map((row) => ({
    stokId: Number(row.id) || 0,
    kodu: Number(row.kodu) || 0,
    adi: String(row.adi || '').trim(),
    barkod: String(row.barkod || '').trim(),
    birimId: Number(row.stokBirim1Id) || 0,
    birimAdi: String(row.stokBirim1Adi || '').trim(),
    pasifMi: Number(row.pasifMi) !== 0,
  }))
}

export type LinasoftKdvRate = {
  kdvId: number
  oran: number
}

/** KDV oranları (0, 5, 10, 16, 20 vb.) — fatura kalemlerinde kullanılacak kdvId'yi bulmak için. */
export async function fetchKdvListesi(): Promise<LinasoftKdvRate[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    kdvListesi?: Array<{ id?: number; oran?: number }> | null
  }>('/LinaDisServisApi/Menu/KdvListesi', {}, authHeaders(token))
  return (payload.kdvListesi ?? []).map((row) => ({
    kdvId: Number(row.id) || 0,
    oran: Number(row.oran) || 0,
  }))
}

export type LinasoftStokBirim = {
  birimId: number
  adi: string
}

export async function fetchStokBirimListesi(firmaId: number): Promise<LinasoftStokBirim[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    stokBirim?: Array<{ id?: number; adi?: string | null }> | null
  }>('/LinaDisServisApi/Stok/StokBirimListesi', { firmaId }, authHeaders(token))
  return (payload.stokBirim ?? []).map((row) => ({
    birimId: Number(row.id) || 0,
    adi: String(row.adi || '').trim(),
  }))
}

export type LinasoftFaturaSube = {
  faturaSubeId: number
  adi: string
}

/** Fatura hangi şubeye kesilecek. Bazı API kullanıcılarında bu uç yetkisiz olabilir. */
export async function fetchFaturaSubeListesi(firmaId: number): Promise<LinasoftFaturaSube[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    faturaSube?: Array<{ id?: number; adi?: string | null }> | null
  }>('/LinaDisServisApi/Fatura/FaturaSubeListesi', { firmaId }, authHeaders(token))
  return (payload.faturaSube ?? []).map((row) => ({
    faturaSubeId: Number(row.id) || 0,
    adi: String(row.adi || '').trim(),
  }))
}

export type LinasoftDepo = {
  depoId: number
  adi: string
}

/** Stok depoları. Bazı API kullanıcılarında bu uç yetkisiz olabilir. */
export async function fetchDepoListesi(firmaId: number): Promise<LinasoftDepo[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    depoListesi?: Array<{ depoId?: number; adi?: string | null }> | null
  }>('/LinaDisServisApi/Stok/DepoListesi', { firmaId }, authHeaders(token))
  return (payload.depoListesi ?? []).map((row) => ({
    depoId: Number(row.depoId) || 0,
    adi: String(row.adi || '').trim(),
  }))
}

export type LinasoftProje = {
  id: number
  adi: string
}

/**
 * Linasoft fatura kaydında ayrı bir proje alanı yok. Şantiyeler
 * (Courtyard, Courtyard Platinum, Querencia…) stok grubu olarak duruyor.
 */
export async function fetchProjeListesi(firmaId: number): Promise<LinasoftProje[]> {
  const token = await accessToken()
  const payload = await linasoftPost<{
    stokGrup?: Array<{ id?: number; adi?: string | null }> | null
  }>('/LinaDisServisApi/Stok/StokGrupOku', { firmaId }, authHeaders(token))
  return (payload.stokGrup ?? [])
    .map((group) => ({ id: Number(group.id) || 0, adi: String(group.adi || '').trim() }))
    .filter((group) => group.id > 0 && group.adi)
    .sort((a, b) => a.adi.localeCompare(b.adi, 'tr'))
}

export type StokKayitInput = {
  firmaId: number
  adi: string
  birim1Id: number
  paraCinsiId: number
  alisFiyati: number
  alisKdvId: number
  satisKdvId?: number
  /** Linasoft StokTuru (1=HAMMADDE, 2=YARIMAMUL, 4=MAMUL, 5=MALZEME, 6=DEPOZITOLU, 8=YANMAMUL). */
  stokTuru?: number
  barkod?: string
  referansKodu?: string
  aciklama?: string
}

export type StokKayitResult = {
  stokId: number
  kodu: number
  adi: string
  birimId: number
  birimAdi: string
}

/**
 * Linasoft'ta yeni bir stok kartı oluşturur (kalıcıdır).
 * Alış faturasında eşleşmeyen ürün için fatura kaydından hemen önce kullanılır.
 */
export async function createStokKayit(input: StokKayitInput): Promise<StokKayitResult> {
  const adi = input.adi.trim().slice(0, 120)
  if (!adi) throw new Error('Stok kartı adı boş olamaz.')
  const birim1Id = Number(input.birim1Id) || 1
  const barkod = String(input.barkod || '').trim()
  const barkodTuru = barkod.length === 8 ? 1 : barkod.length === 13 ? 2 : 11
  const token = await accessToken()
  const payload = await linasoftPost<{
    geriBildirimDto?: { kodu?: number; aciklama?: string; Aciklama?: string }
    stokKart?: Array<{
      id?: number
      kodu?: number
      adi?: string | null
      stokBirim1Id?: number
      stokBirim1Adi?: string | null
    }> | null
  }>(
    '/LinaDisServisApi/Stok/StokKayit',
    {
      firmaId: input.firmaId,
      stokKart: [
        {
          adi,
          referansKodu: String(input.referansKodu || '').trim().slice(0, 40),
          aciklama: String(input.aciklama || '').trim().slice(0, 150),
          barkod,
          barkodTuru,
          barkodBirimi: 1,
          stokTuru: input.stokTuru ?? 5,
          paraCinsiId: input.paraCinsiId,
          birim1Id,
          alisFiyati: input.alisFiyati,
          satisFiyati: 0,
          alisKdvId: input.alisKdvId,
          satisKdvId: input.satisKdvId ?? input.alisKdvId,
        },
      ],
    },
    authHeaders(token)
  )

  const created = payload.stokKart?.[0]
  if (!created || !(Number(created.id) > 0)) {
    throw new Error(feedbackMessage(payload) || `Linasoft stok kartı oluşturulamadı (${adi}).`)
  }
  return {
    stokId: Number(created.id),
    kodu: Number(created.kodu) || 0,
    adi: String(created.adi || adi).trim(),
    birimId: Number(created.stokBirim1Id) || birim1Id,
    birimAdi: String(created.stokBirim1Adi || '').trim(),
  }
}

export type FaturaKayitLine = {
  stokId: number
  stokBirimId: number
  miktar: number
  fiyat: number
  aciklama?: string
  kdvId: number
  iskOran1?: number
  iskOran2?: number
  iskOran3?: number
}

export type FaturaKayitInput = {
  firmaId: number
  /** Linasoft'taki fatura türü kodu (ör. 1 = Alış Fatura). */
  faturaTuru: number
  cariKartId: number
  faturaSubeId: number
  stokDepoId: number
  paraCinsiId: number
  faturaTarihi: string
  vadeTarihi?: string
  aciklama?: string
  evrakSeri?: string
  evrakNo?: number
  lines: FaturaKayitLine[]
}

export type FaturaKayitResult = {
  fisNo: number | null
  cariUnvani: string | null
  faturaTarihi: string | null
  paraCinsi: string | null
}

/**
 * Linasoft'a GERÇEK, KALICI bir fatura kaydı yazar. Geri alma (silme) endpoint'i
 * yok — hatalı bir çağrı muhasebe kayıtlarına kalıcı olarak işler. Çağırmadan
 * önce mutlaka kullanıcıya önizleme gösterilip onay alınmalı.
 */
export async function createFaturaKayit(input: FaturaKayitInput): Promise<FaturaKayitResult> {
  const evrakSeri = String(input.evrakSeri || process.env.LINASOFT_INVOICE_EVRAK_SERI || 'A').trim()
  if ([...evrakSeri].length !== 1) throw new Error('Evrak serisi tek karakter olmalıdır.')
  const evrakNo = Number(input.evrakNo) || 0
  if (input.faturaTuru === 1 && (!Number.isInteger(evrakNo) || evrakNo <= 0)) {
    throw new Error('Alış faturasında evrak numarası (evrakNo) sıfırdan büyük olmalıdır.')
  }
  const token = await accessToken()
  const payload = await linasoftPost<{
    geriBildirimDto?: { aciklama?: string }
    fatura?: Array<{
      faturaFis?: {
        fisNo?: number
        cariUnvani?: string | null
        faturaTarihi?: string | null
        paraCinsi?: string | null
      }
    }> | null
  }>(
    '/LinaDisServisApi/Fatura/FaturaKayit',
    {
      firmaId: input.firmaId,
      faturaTuru: input.faturaTuru,
      fatura: [
        {
          faturaFis: {
            cariKartId: input.cariKartId,
            faturaSubeId: input.faturaSubeId,
            stokDepoId: input.stokDepoId,
            faturaTarihi: input.faturaTarihi,
            vadeTarihi: input.vadeTarihi || input.faturaTarihi,
            aciklama: input.aciklama || '',
            paraCinsiId: input.paraCinsiId,
            evrakSeri,
            evrakNo,
          },
          faturaHareket: input.lines.map((line) => ({
            stokId: line.stokId,
            stokBirimId: line.stokBirimId,
            miktar: line.miktar,
            fiyat: line.fiyat,
            aciklama: line.aciklama || '',
            kdvId: line.kdvId,
            iskOran1: line.iskOran1 || 0,
            iskOran2: line.iskOran2 || 0,
            iskOran3: line.iskOran3 || 0,
          })),
        },
      ],
    },
    authHeaders(token)
  )

  const fis = payload.fatura?.[0]?.faturaFis
  return {
    fisNo: fis?.fisNo ?? null,
    cariUnvani: fis?.cariUnvani ?? null,
    faturaTarihi: fis?.faturaTarihi ?? null,
    paraCinsi: fis?.paraCinsi ?? null,
  }
}

export async function fetchCariHareket(input: {
  cariKartId: number
  paraCinsiId: number
  from: string
  to: string
}): Promise<LinasoftMovement[]> {
  const token = await accessToken()
  try {
    const payload = await linasoftPost<{ cariHareketListesi?: LinasoftMovement[] | null }>(
      '/LinaDisServisApi/Cari/CariHareket',
      {
        cariKartId: input.cariKartId,
        paraCinsiId: input.paraCinsiId,
        bslTarihi: `${input.from}T00:00:00`,
        btsTarihi: `${input.to}T23:59:59`,
      },
      authHeaders(token)
    )
    return payload.cariHareketListesi ?? []
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.toLocaleLowerCase('tr-TR').includes('para cinsi')) return []
    throw error
  }
}
