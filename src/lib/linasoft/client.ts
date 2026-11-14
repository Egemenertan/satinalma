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
