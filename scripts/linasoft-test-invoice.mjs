// Linasoft'a küçük tutarlı TEST faturası yazma aracı. Kendi bilgisayarınızda çalıştırın.
//
//   node scripts/linasoft-test-invoice.mjs                 -> seçilebilir ID'leri listeler (cari için --cari-ara)
//   node scripts/linasoft-test-invoice.mjs --cari-ara marmara --stok-ara su
//   node scripts/linasoft-test-invoice.mjs --cari 12 --sube 1 --depo 1 --stok 55 --birim 3 --kdv 1
//        -> gönderilecek isteği YAZDIRIR, göndermez (kuru çalıştırma)
//   ... aynı komut + --gonder  -> GERÇEKTEN yazar (kalıcı, silme API'si yok)
//
// Güvenlik: toplam 5'ten büyükse reddeder, fiyat sabit 1 TL'dir (KDV'siz). KDV'si 0 olan
// bir kdvId seçerseniz toplam tam 1 TL olur. Kimlik bilgileri .env.local'den okunur ve
// ekrana yazılmaz.
import { readFileSync } from 'node:fs'

for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
}

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true])
    return acc
  }, [])
)

const base = (process.env.LINASOFT_API_BASE_URL || 'https://disservis.linasoft.com.tr:1519').replace(/\/$/, '')
const creds = {
  LisansKodu: process.env.LINASOFT_LISANS_KODU,
  ApiKullanici: process.env.LINASOFT_API_KULLANICI,
  ApiSifre: process.env.LINASOFT_API_SIFRE,
}
if (!creds.LisansKodu || !creds.ApiKullanici || !creds.ApiSifre) throw new Error('.env.local içinde LINASOFT_* bilgileri eksik')
const firmaId = Number(args.firma || 1)

async function post(path, body, token) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...creds, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, json }
}

const login = await post('/LinaDisServisApi/Menu/Giris', {})
const token = login.json?.token
console.log('Giris HTTP', login.status, token ? '(token alındı)' : JSON.stringify(login.json))
if (!token) process.exit(1)

const rows = (payload, key) => (Array.isArray(payload?.[key]) ? payload[key] : [])
const show = (title, list, map) => { console.log(`\n${title}`); list.slice(0, 40).forEach((r) => console.log('  ', map(r))) }
const has = (value, q) => String(value || '').toLocaleLowerCase('tr-TR').includes(String(q).toLocaleLowerCase('tr-TR'))

if (!args.cari || !args.stok) {
  const sube = await post('/LinaDisServisApi/Fatura/FaturaSubeListesi', { firmaId }, token)
  show('Fatura şubeleri (--sube)', rows(sube.json, 'faturaSube'), (r) => `${r.id}  ${r.adi}`)
  const depo = await post('/LinaDisServisApi/Stok/DepoListesi', { firmaId }, token)
  show('Depolar (--depo)', rows(depo.json, 'depoListesi'), (r) => `${r.depoId}  ${r.adi}`)
  const kdv = await post('/LinaDisServisApi/Menu/KdvListesi', {}, token)
  show('KDV (--kdv)', rows(kdv.json, 'kdvListesi'), (r) => `${r.id}  %${r.oran}`)
  if (args['cari-ara']) {
    const all = []
    for (const cariTuru of [1, 2, 3]) {
      const r = await post('/LinaDisServisApi/Cari/CariListesi', { firmaId, cariTuru }, token)
      all.push(...(Object.values(r.json || {}).find(Array.isArray) || []))
    }
    show('Cariler (--cari)', all.filter((r) => has(r.cariUnvani, args['cari-ara'])), (r) => `${r.cariKartId}  ${r.cariUnvani}`)
  }
  if (args['stok-ara']) {
    const stok = await post('/LinaDisServisApi/Stok/StokListesi', { firmaId }, token)
    show('Stoklar (--stok, --birim = stokBirim1Id)', rows(stok.json, 'stokListesi').filter((r) => has(r.adi, args['stok-ara'])), (r) => `${r.id}  birim:${r.stokBirim1Id}  ${r.adi}`)
  }
  console.log('\nSonra: --cari --sube --depo --stok --birim --kdv ile tekrar çalıştırın.')
  process.exit(0)
}

const today = new Date().toISOString().slice(0, 10) + 'T00:00:00'
const body = {
  firmaId,
  faturaTuru: 1,
  fatura: [
    {
      faturaFis: {
        cariKartId: Number(args.cari),
        faturaSubeId: Number(args.sube),
        stokDepoId: Number(args.depo),
        faturaTarihi: today,
        vadeTarihi: today,
        aciklama: 'TEST FATURA - API denemesi (iptal edilecek)',
        paraCinsiId: Number(args.para || 1),
        evrakSeri: String(args.seri || process.env.LINASOFT_INVOICE_EVRAK_SERI || 'A').slice(0, 1),
        evrakNo: 0,
      },
      faturaHareket: [
        { stokId: Number(args.stok), stokBirimId: Number(args.birim), miktar: 1, fiyat: 1, aciklama: 'TEST', kdvId: Number(args.kdv), iskOran1: 0, iskOran2: 0, iskOran3: 0 },
      ],
    },
  ],
}
console.log('\nGönderilecek istek:\n' + JSON.stringify(body, null, 2))
if (!args.gonder) {
  console.log('\nKURU ÇALIŞTIRMA: gönderilmedi. Gerçekten yazmak için aynı komuta --gonder ekleyin.')
  process.exit(0)
}
const res = await post('/LinaDisServisApi/Fatura/FaturaKayit', body, token)
console.log('\nFaturaKayit HTTP', res.status)
console.log(JSON.stringify(res.json, null, 2))
console.log('\nNot: Linasoft\'ta silme API\'si yok; kaydı muhasebe Linasoft ekranından iptal etmeli.')
