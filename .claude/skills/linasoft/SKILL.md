---
name: linasoft
description: Linasoft muhasebe API entegrasyonu (fatura işleme, cari/stok eşleştirme, FaturaKayit ile fatura yazma). Linasoft, fatura işleme sayfası, evrak serisi, stok kartı eşleştirme veya fatura gönderme hatalarıyla çalışırken kullan.
---

# Linasoft entegrasyonu

Satınalma uygulaması, fatura fotoğrafını okuyup Linasoft'ta **alış faturası** olarak yazar.
Sayfa: `/dashboard/invoice-processing`. Roller: `admin`, `purchasing_officer`
(`src/lib/linasoft/invoice-auth.ts`).

## Akış
1. Fotoğraf yüklenir; tarayıcı uzun kenarı 1600 px'e küçültür (`src/lib/invoiceUpload/shrink.ts`).
2. `POST /api/linasoft/invoice-scan` Claude ile okur (`invoice-ocr.ts`): önce ucuz model, tutmayan satırlar için güçlü model.
3. `invoice-match.ts` cari ve stok kartlarını eşleştirir (`stock-matching.ts` saf puanlama kodu).
4. Kullanıcı formda onaylar (`InvoiceReviewForm`), `POST /api/linasoft/invoice-submit` Linasoft'a yazar.
5. Her tarama `linasoft_invoice_scans`, her gönderim `linasoft_invoice_submissions` tablosuna denetim kaydı olarak düşer.

## Dosyalar
- `src/lib/linasoft/client.ts`: tüm Linasoft çağrıları (giriş, token önbelleği, listeler, `createFaturaKayit`).
- `src/lib/linasoft/invoice-*.ts`: OCR, eşleştirme, tutar matematiği, para birimi.
- `src/app/api/linasoft/*`: `invoice-scan`, `invoice-submit`, `invoice-meta`, `invoice-search`, `invoice-history`, `invoice-phone`.
- `src/components/invoice-processing/*`: arayüz.
- `scripts/linasoft-probe.mjs`: giriş + swagger yol listesi. `scripts/linasoft-test-invoice.mjs`: küçük tutarlı test faturası.

## API gerçekleri
- Taban adres: `LINASOFT_API_BASE_URL` (varsayılan `https://disservis.linasoft.com.tr:1519`). Tüm istekler `POST`, JSON.
- `Menu/Giris`: `LisansKodu`, `ApiKullanici`, `ApiSifre` **header**'ları, gövde `{}`. Yanıt `token` ve `sessionBitisUtc` verir.
- Diğer uçlar hem bu üç header'ı hem `Authorization: Bearer <token>` ister.
- Kullanılan uçlar: `Cari/CariListesi` (cariTuru 1,2,3), `Cari/CariDurum`, `Cari/CariHareket`, `Stok/StokListesi`, `Stok/StokBirimListesi`, `Stok/DepoListesi`, `Stok/StokGrupOku`, `Menu/KdvListesi`, `Fatura/FaturaSubeListesi`, `Fatura/FaturaKayit`.
- Alış faturası `faturaTuru: 1` (2 = satış, kullanılmaz). Para birimi ID'leri: 1 TRY, 2 USD, 3 EUR, 4 GBP.
- Linasoft'ta ayrı **proje alanı yok**. Şantiyeler stok grubu olarak durur (`StokGrupOku`); proje adı fatura açıklamasına `Proje: ...` olarak yazılır.
- Tarih verilmezse cari ekstreleri yalnızca içinde bulunulan yılı döner (`BALANCE_FROM` ile geriye çekilir).
- Giriş yanıtının ve hata gövdesinin biçimi: `geriBildirimDto.aciklama` hata metnini taşır; `linasoftPost` bunu hata mesajına çevirir.
- `Fatura/FaturaSubeListesi` ve `Stok/DepoListesi` bazı API kullanıcılarında yetkisiz olabilir.

## Ortam değişkenleri (yalnızca sunucu; asla `NEXT_PUBLIC_`)
`LINASOFT_LISANS_KODU`, `LINASOFT_API_KULLANICI`, `LINASOFT_API_SIFRE`, `LINASOFT_API_BASE_URL`,
`LINASOFT_INVOICE_EVRAK_SERI` (varsayılan `A`). Değerleri koda, commit'e ya da sohbete yazma.
Kimlik bilgileri `.env.local` ve Vercel'dedir; cloud oturumlarında yoktur.

## Fatura yazma kuralları (önemli)
- `FaturaKayit` **kalıcıdır**; Linasoft'ta silme/iptal API'si yoktur. Hatalı kayıt muhasebenin elle iptaline kalır.
- Her gönderim `invoice-submit` içinde yeniden doğrulanır: cari, proje, şube, depo, para birimi, tarih (gelecek olamaz), KDV, toplam (`±0.02`).
- `evrakSeri` **zorunlu ve tek karakter**dir (Linasoft: "faturaFis.evrakSeri alanı zorunludur. Tek karakter gönderin."). Kod `A` gönderir; seri belge numarasının parçasıdır, muhasebeyle teyit et.
- Test: önce DEMO lisans, sonra canlıda küçük tutar. `scripts/linasoft-test-invoice.mjs` varsayılan olarak **yazmaz** (kuru çalıştırma); `--gonder` ile yazar. KDV'si %0 olan `kdvId` seçilirse 1 TL'lik fatura tam 1 TL olur.
- Hata olunca önce `linasoft_invoice_submissions.error_message` sütununa bak (`status = 'failed'`); Linasoft'un gerçek cevabı oradadır.
- Linasoft HTTP 200 ile hata dönerse `createFaturaKayit` bunu şu an başarı sayabilir (fiş no boş kalır). Gerçek yanıtı görmeden değiştirme: çift kayıt riski var.

## Eşleştirme notları
- Fatura okuması BÜYÜK HARF/ASCII gelir; `fold()` iki tarafı da katlar (ç→c, ş→s, ı/İ→i).
- Nadir kelimeler (marka/tür) sık kelimelerden ağırlıklıdır; boyutlar normalize edilir (1 Lt = 1000ml, 1 kg = 1000g) ve boyut çelişkisi otomatik öneriyi engeller.
- Dahili stok kodu eşleşmesi, ad da biraz benziyorsa "kod" sayılır (tedarikçi kodu çakışmasına karşı).
- Barkodda tek rakam hatasında tek yakın barkod önerilir.

## Bilinen sınırlar / yapılacaklar
- Onaylanan eşleşmeleri hatırlamak (tedarikçi + ürün → stok kartı) henüz yok; ek tablo gerekir.
- Küçük yazılı faturalarda 1600 px küçültme okumayı zorlaştırır.
- Cloud oturumundan Linasoft'a bağlanılamaz (bağlantı sıfırlanır); canlı denemeler kullanıcının bilgisayarından yapılır.
- Henüz `main`'e girmeyen dallar: `claude/invoice-ocr-sonnet-reread`, `claude/invoice-stock-matching`, `claude/linasoft-invoice-test-cap` (`LINASOFT_INVOICE_MAX_TOTAL` tutar tavanı).
