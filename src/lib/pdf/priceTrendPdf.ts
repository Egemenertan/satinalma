/**
 * Fiyat performansı raporu — HTML yazdır/PDF (departman harcama raporu ile aynı görsel dil).
 */

import { getPDFStyles } from './styles'
import type { PriceTrendCurrencyStat, PriceTrendMaterialRow } from '@/lib/reports/procurementPriceTrend'

const LOGO_PATH = '/d.png'

export type PriceTrendPdfPayload = {
  docTitle: string
  dateRangeLabel: string
  generatedAtLabel: string
  totalSeriesCount: number
  overall: {
    upPct: number
    downPct: number
    samePct: number
    favorablePct: number
  }
  currencyStats: PriceTrendCurrencyStat[]
  insights: string[]
  increases: PriceTrendMaterialRow[]
  decreases: PriceTrendMaterialRow[]
  swings: PriceTrendMaterialRow[]
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatMoney(value: number, currency: string): string {
  return `${value.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`
}

function formatPct(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toLocaleString('tr-TR')}%`
}

const extraCss = `
<style>
  @page {
    size: A4 landscape;
    margin: 8mm 10mm;
  }
  .pt-accent {
    border-bottom: 2px solid #00E676;
    margin-bottom: 8px;
    padding-bottom: 6px;
  }
  .pt-header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .pt-logo {
    flex-shrink: 0;
    height: 32px;
    width: auto;
    filter: brightness(0);
  }
  .pt-titles { text-align: right; flex: 1; min-width: 0; }
  .pt-main-title {
    font-size: 11.5pt;
    font-weight: 700;
    color: #000;
    letter-spacing: 0.02em;
  }
  .pt-sub-title {
    font-size: 8pt;
    color: #555;
    margin-top: 2px;
    line-height: 1.3;
  }
  .pt-meta-grid {
    display: grid;
    grid-template-columns: 110px 1fr 110px 1fr;
    gap: 3px 12px;
    font-size: 8pt;
    margin-bottom: 8px;
    padding: 7px 10px;
    background: #f9fafb;
    border-radius: 6px;
    border: 1px solid #e5e7eb;
  }
  .pt-meta-k { font-weight: 600; color: #374151; }
  .pt-meta-v { color: #111827; word-break: break-word; }
  .pt-heading {
    font-size: 9pt;
    font-weight: 600;
    margin-bottom: 5px;
    padding-bottom: 3px;
    border-bottom: 1px solid #ddd;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: #000;
    page-break-after: avoid;
  }
  .pt-section { margin-bottom: 10px; page-break-inside: auto; }
  table.pt-cur {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 7.5pt;
    margin-bottom: 4px;
  }
  table.pt-cur th {
    background: #111;
    color: #fff;
    padding: 4px 5px;
    text-align: right;
    font-weight: 600;
    font-size: 6.5pt;
    text-transform: uppercase;
    letter-spacing: 0.25px;
    border: 1px solid #000;
  }
  table.pt-cur th:first-child, table.pt-cur td:first-child { text-align: left; }
  table.pt-cur td {
    padding: 4px 5px;
    text-align: right;
    border: 1px solid #d1d5db;
    font-variant-numeric: tabular-nums;
    color: #1f2937;
  }
  table.pt-cur tr:nth-child(even) td { background: #fafafa; }
  .pt-notes {
    margin: 0 0 6px;
    padding-left: 14px;
    font-size: 7.5pt;
    color: #374151;
    line-height: 1.4;
  }
  .pt-notes li { margin-bottom: 2px; }
  table.pt-data {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 7pt;
  }
  table.pt-data col.c-mat { width: 24%; }
  table.pt-data col.c-price { width: 13%; }
  table.pt-data col.c-chg { width: 12%; }
  table.pt-data col.c-vol { width: 12%; }
  table.pt-data th {
    background: #111;
    color: #fff;
    padding: 4px 4px;
    text-align: left;
    font-weight: 600;
    font-size: 6.3pt;
    text-transform: uppercase;
    border: 1px solid #000;
  }
  table.pt-data th.pt-num, table.pt-data td.pt-num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  table.pt-data td {
    padding: 3.5px 4px;
    border: 1px solid #d1d5db;
    vertical-align: top;
    color: #1f2937;
    word-wrap: break-word;
    overflow-wrap: anywhere;
  }
  table.pt-data tr:nth-child(even) td { background: #fafafa; }
  .pt-up { color: #0A0A0A; font-weight: 700; }
  .pt-down { color: #007944; font-weight: 700; }
  .pt-sub { display: block; color: #6b7280; font-size: 6.3pt; margin-top: 1px; }
  @media print {
    body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    table.pt-data thead, table.pt-cur thead { display: table-header-group; }
    table.pt-data tr { page-break-inside: avoid; break-inside: avoid; }
  }
</style>
`

function buildCurrencyTableHtml(stats: PriceTrendCurrencyStat[]): string {
  if (stats.length === 0) {
    return `<p style="font-size:8pt;color:#6b7280">Karşılaştırılabilir fiyat serisi bulunamadı.</p>`
  }
  const rows = stats
    .map(
      (s) => `<tr>
        <td>${esc(s.currency)}</td>
        <td>${s.seriesCount.toLocaleString('tr-TR')}</td>
        <td>%${s.upPct.toLocaleString('tr-TR')} (${s.upCount})</td>
        <td>%${s.downPct.toLocaleString('tr-TR')} (${s.downCount})</td>
        <td>%${s.samePct.toLocaleString('tr-TR')} (${s.sameCount})</td>
        <td>${s.avgChangePct != null ? formatPct(s.avgChangePct) : '—'}</td>
      </tr>`
    )
    .join('')
  return `
    <table class="pt-cur">
      <thead>
        <tr>
          <th>Para birimi</th>
          <th>Seri sayısı</th>
          <th>Arttı</th>
          <th>Azaldı</th>
          <th>Değişmedi</th>
          <th>Ort. değişim</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`
}

function formatShortDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('tr-TR')
}

function extremeNote(row: PriceTrendMaterialRow, date: string): string {
  const atEdge = date === row.firstDate || date === row.latestDate
  return atEdge ? '' : '<span class="pt-sub">arada</span>'
}

function buildMaterialTableHtml(rows: PriceTrendMaterialRow[], tone: 'up' | 'down' | 'swing', emptyText: string): string {
  if (rows.length === 0) {
    return `<p style="font-size:7.5pt;color:#6b7280;padding:6px 0">${esc(emptyText)}</p>`
  }
  const body = rows
    .map((r) => {
      const suppliers = r.supplierNames.join(', ')
      const meta = `${r.unit}/${r.currency} · ${r.pointCount.toLocaleString('tr-TR')} fiyat · ${r.upStepCount.toLocaleString('tr-TR')} artış · ${r.downStepCount.toLocaleString('tr-TR')} düşüş${suppliers ? ` · ${suppliers}` : ''}`
      const netClass = r.direction === 'down' ? 'pt-down' : r.direction === 'up' ? 'pt-up' : ''
      const changeClass = tone === 'swing' ? netClass : tone === 'up' ? 'pt-up' : 'pt-down'
      return `<tr>
        <td><strong>${esc(r.materialName)}</strong><span class="pt-sub">${esc(meta)}</span></td>
        <td class="pt-num">${esc(formatMoney(r.firstUnitPrice, r.currency))}<span class="pt-sub">${esc(formatShortDate(r.firstDate))}</span></td>
        <td class="pt-num">${esc(formatMoney(r.minUnitPrice, r.currency))}${extremeNote(r, r.minDate)}<span class="pt-sub">${esc(formatShortDate(r.minDate))}</span></td>
        <td class="pt-num">${esc(formatMoney(r.maxUnitPrice, r.currency))}${extremeNote(r, r.maxDate)}<span class="pt-sub">${esc(formatShortDate(r.maxDate))}</span></td>
        <td class="pt-num"><strong>${esc(formatMoney(r.latestUnitPrice, r.currency))}</strong><span class="pt-sub">${esc(formatShortDate(r.latestDate))}</span></td>
        <td class="pt-num ${changeClass}">${esc(formatPct(r.changePercent))}</td>
        <td class="pt-num">%${r.volatilityPct.toLocaleString('tr-TR')}</td>
      </tr>`
    })
    .join('')
  return `
    <table class="pt-data">
      <colgroup>
        <col class="c-mat" /><col class="c-price" /><col class="c-price" /><col class="c-price" /><col class="c-price" /><col class="c-chg" /><col class="c-vol" />
      </colgroup>
      <thead>
        <tr>
          <th>Malzeme</th>
          <th class="pt-num">İlk fiyat</th>
          <th class="pt-num">En düşük</th>
          <th class="pt-num">En yüksek</th>
          <th class="pt-num">Güncel fiyat</th>
          <th class="pt-num">Net değişim</th>
          <th class="pt-num">Dalgalanma</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>`
}

function buildHtml(payload: PriceTrendPdfPayload): string {
  const insightsHtml =
    payload.insights.length > 0
      ? `<ul class="pt-notes">${payload.insights.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`
      : `<p style="font-size:7.5pt;color:#6b7280">Öne çıkan bulgu yok.</p>`

  return `
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(payload.docTitle)}</title>
  ${getPDFStyles()}
  ${extraCss}
</head>
<body>
  <div class="container">
    <div class="pt-accent">
      <div class="pt-header-row">
        <img src="${LOGO_PATH}" alt="Dovec" class="pt-logo" />
        <div class="pt-titles">
          <div class="pt-main-title">FİYAT PERFORMANSI RAPORU</div>
          <div class="pt-sub-title">Dovec Satın Alma — Net değişim ilk ve güncel fiyat arasındadır. En düşük ve en yüksek, aradaki siparişler dahil tüm fiyat noktalarını kapsar.</div>
        </div>
      </div>
    </div>

    <div class="pt-meta-grid">
      <span class="pt-meta-k">Tarih aralığı</span><span class="pt-meta-v">${esc(payload.dateRangeLabel)}</span>
      <span class="pt-meta-k">Rapor tarihi</span><span class="pt-meta-v">${esc(payload.generatedAtLabel)}</span>
      <span class="pt-meta-k">İncelenen seri</span><span class="pt-meta-v">${payload.totalSeriesCount.toLocaleString('tr-TR')}</span>
      <span class="pt-meta-k">Verimlilik skoru</span><span class="pt-meta-v"><strong>%${payload.overall.favorablePct.toLocaleString('tr-TR')}</strong> (fiyatı düşen + değişmeyen)</span>
      <span class="pt-meta-k">Fiyatı artan</span><span class="pt-meta-v">%${payload.overall.upPct.toLocaleString('tr-TR')}</span>
      <span class="pt-meta-k">Fiyatı azalan</span><span class="pt-meta-v">%${payload.overall.downPct.toLocaleString('tr-TR')}</span>
    </div>

    <div class="pt-section">
      <div class="pt-heading">Para birimine göre dağılım</div>
      ${buildCurrencyTableHtml(payload.currencyStats)}
    </div>

    <div class="pt-section">
      <div class="pt-heading">Öne çıkanlar</div>
      ${insightsHtml}
    </div>

    <div class="pt-section">
      <div class="pt-heading">Fiyatı artan ürünlerin tamamı (${payload.increases.length.toLocaleString('tr-TR')})</div>
      ${buildMaterialTableHtml(payload.increases, 'up', 'Bu dönemde fiyatı artan ürün yok.')}
    </div>
    <div class="pt-section">
      <div class="pt-heading">Fiyatı azalan ürünlerin tamamı (${payload.decreases.length.toLocaleString('tr-TR')})</div>
      ${buildMaterialTableHtml(payload.decreases, 'down', 'Bu dönemde fiyatı azalan ürün yok.')}
    </div>
    <div class="pt-section">
      <div class="pt-heading">Arada uç fiyat girilen ürünler (${payload.swings.length.toLocaleString('tr-TR')})</div>
      <p style="font-size:7.5pt;color:#4b5563;margin:0 0 4px">En düşük veya en yüksek fiyat ilk ya da son sipariş değildir. Dönem içinde daha uç bir fiyat girilmiştir.</p>
      ${buildMaterialTableHtml(payload.swings, 'swing', 'Bu dönemde ilk ve son fiyatın dışında daha uç bir fiyat girilmemiş.')}
    </div>

    <p style="margin-top:16px;text-align:center;font-size:8pt;color:#9ca3af">Satın Alma / Raporlar — Dovec</p>
  </div>
</body>
</html>
  `.trim()
}

export async function printPriceTrendPdf(payload: PriceTrendPdfPayload): Promise<void> {
  const htmlContent = buildHtml(payload)
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.top = '-99999px'
  iframe.style.left = '-99999px'
  iframe.style.width = '297mm'
  iframe.style.height = '210mm'
  iframe.style.border = 'none'
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument || iframe.contentWindow?.document
  if (!doc) {
    document.body.removeChild(iframe)
    throw new Error('Iframe document erişilemedi')
  }
  doc.open()
  doc.write(htmlContent)
  doc.close()

  await Promise.race([
    new Promise<void>((resolve) => {
      if (iframe.contentWindow) iframe.contentWindow.onload = () => resolve()
    }),
    new Promise<void>((resolve) => setTimeout(resolve, 350)),
  ])

  const imgs = iframe.contentDocument?.querySelectorAll('img') ?? []
  await Promise.all(
    [...imgs].map(
      (img) =>
        new Promise<void>((res) => {
          if (img.complete && img.naturalWidth > 0) res()
          else {
            img.onload = () => res()
            img.onerror = () => res()
            setTimeout(() => res(), 2500)
          }
        })
    )
  )
  await new Promise((r) => setTimeout(r, 80))

  iframe.contentWindow?.focus()
  iframe.contentWindow?.print()
  setTimeout(() => document.body.removeChild(iframe), 1000)
}
