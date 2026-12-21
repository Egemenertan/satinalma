import { formatContractDate, formatContractMoney } from '@/lib/contracts'
import { PROGRESS_PAYMENT_STATUS_META, type ProgressPayment } from '@/types/hakedis'

interface PrintHakedisMeta {
  contractTitle: string
  contractNo: string | null
  supplierName: string
  siteName: string
}

const escHtml = (value: string | null | undefined) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const fmtQty = (n: number) =>
  n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })

const fmtPct = (n: number) =>
  `%${n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`

export function printHakedisReport(payment: ProgressPayment, meta: PrintHakedisMeta): void {
  const statusMeta = PROGRESS_PAYMENT_STATUS_META[payment.status]
  const items = payment.items || []
  const remainingContractAmount = Math.max(
    0,
    payment.contract_total_amount - payment.cumulative_amount
  )

  const periodText =
    payment.period_start || payment.period_end
      ? `${formatContractDate(payment.period_start)} – ${formatContractDate(payment.period_end)}`
      : '—'

  const rowsHtml = items
    .map((it) => {
      const unit = it.boq_item?.unit || ''
      return `
        <tr>
          <td class="mono center">${escHtml(it.boq_item?.item_no || '—')}</td>
          <td class="nowrap"><span class="pill">${escHtml(it.block_name)}</span></td>
          <td class="desc">
            <div class="desc-title">${escHtml(it.boq_item?.description || 'Kalem')}</div>
            ${it.boq_item?.group_name ? `<div class="desc-sub">${escHtml(it.boq_item.group_name)}</div>` : ''}
          </td>
          <td class="num nowrap">${escHtml(fmtQty(it.contracted_quantity))} ${escHtml(unit)}</td>
          <td class="num nowrap muted">${escHtml(fmtQty(it.previous_quantity))}</td>
          <td class="num nowrap green bold">+${escHtml(fmtQty(it.period_quantity))}</td>
          <td class="num nowrap bold">${escHtml(fmtQty(it.cumulative_quantity))}</td>
          <td class="num nowrap">${escHtml(fmtPct(it.progress_percent))}</td>
          <td class="num nowrap">${escHtml(formatContractMoney(it.unit_price, payment.currency))}</td>
          <td class="num nowrap bold">${escHtml(formatContractMoney(it.period_amount, payment.currency))}</td>
        </tr>
      `
    })
    .join('')

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(payment.hakedis_code)} - Hakediş İcmal Raporu</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm 11mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0a0a0a;
      background: #ffffff;
      font-size: 10px;
      line-height: 1.35;
    }
    .page {
      width: 100%;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 1.5px solid #e5e5e5;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .kicker {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #737373;
      text-transform: uppercase;
    }
    .supplier {
      font-size: 17px;
      font-weight: 700;
      margin: 3px 0 2px;
      color: #0a0a0a;
    }
    .contract-sub {
      font-size: 11px;
      color: #525252;
      margin: 0 0 5px;
    }
    .meta-inline {
      font-size: 10px;
      color: #525252;
    }
    .meta-inline strong {
      color: #171717;
    }
    .info-box {
      min-width: 220px;
      border: 1px solid #e5e5e5;
      background: #fafafa;
      border-radius: 8px;
      padding: 8px 11px;
      font-size: 10px;
    }
    .info-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 3px;
    }
    .info-row:last-child {
      margin-bottom: 0;
      padding-top: 4px;
      margin-top: 4px;
      border-top: 1px solid #e5e5e5;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 12px;
    }
    .card {
      border: 1px solid #e5e5e5;
      border-radius: 8px;
      padding: 10px 12px;
    }
    .card.tinted {
      background: #fafafa;
    }
    .card-title {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #737373;
      text-transform: uppercase;
      margin: 0 0 7px;
    }
    .kv {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 4px;
    }
    .kv.divider {
      border-top: 1px solid #e5e5e5;
      padding-top: 5px;
      margin-top: 5px;
    }
    .kv.net {
      font-size: 12px;
      font-weight: 700;
      color: #0a0a0a;
    }
    .progress-track {
      width: 100%;
      height: 5px;
      background: #e5e5e5;
      border-radius: 999px;
      overflow: hidden;
      margin-top: 6px;
    }
    .progress-fill {
      height: 100%;
      background: #10b981;
      border-radius: 999px;
    }
    .notes-box {
      border: 1px solid #e5e5e5;
      background: #fafafa;
      border-radius: 8px;
      padding: 7px 11px;
      margin-bottom: 12px;
      font-size: 10px;
      color: #404040;
    }
    .section-title {
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: #525252;
      text-transform: uppercase;
      margin: 0 0 6px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      border: 1px solid #e5e5e5;
    }
    thead th {
      background: #f5f5f5;
      border-bottom: 1px solid #d4d4d4;
      padding: 6px 5px;
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #525252;
      text-align: left;
    }
    thead th.num {
      text-align: right;
    }
    thead th.center {
      text-align: center;
    }
    tbody td {
      border-bottom: 1px solid #f0f0f0;
      padding: 5px 5px;
      vertical-align: top;
      font-size: 9.5px;
    }
    tbody tr {
      page-break-inside: avoid;
    }
    tfoot td {
      background: #f5f5f5;
      border-top: 1.5px solid #d4d4d4;
      padding: 7px 5px;
      font-size: 10px;
      font-weight: 700;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .center {
      text-align: center;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 9px;
      color: #525252;
    }
    .nowrap {
      white-space: nowrap;
    }
    .desc {
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    .desc-title {
      font-weight: 600;
      color: #171717;
    }
    .desc-sub {
      font-size: 8.5px;
      color: #737373;
      margin-top: 1px;
    }
    .pill {
      display: inline-block;
      background: #f5f5f5;
      border: 1px solid #e5e5e5;
      border-radius: 4px;
      padding: 1px 5px;
      font-size: 8.5px;
      font-weight: 600;
      color: #404040;
    }
    .green { color: #047857; }
    .red { color: #e11d48; }
    .muted { color: #737373; }
    .bold { font-weight: 700; }
    .signatures {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 18px;
      margin-top: 22px;
      padding-top: 14px;
      border-top: 1px solid #e5e5e5;
      text-align: center;
      page-break-inside: avoid;
    }
    .sig-role {
      font-size: 10px;
      font-weight: 700;
      color: #262626;
      margin-bottom: 34px;
    }
    .sig-line {
      border-top: 1px dashed #a3a3a3;
      padding-top: 4px;
      font-size: 9px;
      color: #737373;
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="header">
      <div>
        <div class="kicker">HAKEDİŞ İCMAL RAPORU · ${escHtml(payment.hakedis_code)} · ${escHtml(statusMeta.label)}</div>
        <div class="supplier">${escHtml(meta.supplierName)}</div>
        <div class="contract-sub">${meta.contractNo ? `${escHtml(meta.contractNo)} · ` : ''}${escHtml(meta.contractTitle)}</div>
        <div class="meta-inline">
          Şantiye: <strong>${escHtml(meta.siteName)}</strong> ·
          Kapsam: <strong>${escHtml(payment.block_scope)}</strong>
          ${payment.created_by_name ? ` · Düzenleyen: <strong>${escHtml(payment.created_by_name)}</strong>` : ''}
        </div>
      </div>

      <div class="info-box">
        <div class="info-row"><span class="muted">Hakediş No</span><span class="bold">${payment.hakedis_no}. Hakediş</span></div>
        <div class="info-row"><span class="muted">Tarih</span><span>${escHtml(formatContractDate(payment.payment_date))}</span></div>
        <div class="info-row"><span class="muted">Dönem</span><span>${escHtml(periodText)}</span></div>
        <div class="info-row"><span class="muted">Genel İlerleme</span><span class="bold green">${escHtml(fmtPct(payment.completion_percent))}</span></div>
      </div>
    </div>

    <div class="summary-grid">
      <div class="card">
        <div class="card-title">Sözleşme &amp; İlerleme Özeti</div>
        <div class="kv"><span class="muted">Sözleşme / Keşif Toplam Bedeli</span><span class="num bold">${escHtml(formatContractMoney(payment.contract_total_amount, payment.currency))}</span></div>
        <div class="kv"><span class="muted">Önceki Hakedişler Toplamı</span><span class="num">${escHtml(formatContractMoney(payment.previous_cumulative_amount, payment.currency))}</span></div>
        <div class="kv"><span class="muted">Bu Dönem Yapılan İş Tutarı</span><span class="num bold green">+ ${escHtml(formatContractMoney(payment.period_amount, payment.currency))}</span></div>
        <div class="kv divider"><span class="bold">Kümülatif Yapılan İş Tutarı</span><span class="num bold">${escHtml(formatContractMoney(payment.cumulative_amount, payment.currency))}</span></div>
        <div class="kv"><span class="muted">Kalan Sözleşme Bakiyesi</span><span class="num muted">${escHtml(formatContractMoney(remainingContractAmount, payment.currency))}</span></div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${Math.min(100, Math.max(0, payment.completion_percent))}%"></div>
        </div>
      </div>

      <div class="card tinted">
        <div class="card-title">Bu Dönem Ödeme Hesabı</div>
        <div class="kv"><span class="muted">Bu Dönem Hakediş Tutarı (KDV Hariç)</span><span class="num bold">${escHtml(formatContractMoney(payment.period_amount, payment.currency))}</span></div>
        <div class="kv"><span class="muted">KDV (%${payment.vat_rate})</span><span class="num">+ ${escHtml(formatContractMoney(payment.vat_amount, payment.currency))}</span></div>
        <div class="kv"><span class="muted">Teminat Kesintisi (%${payment.retention_rate})</span><span class="num red">- ${escHtml(formatContractMoney(payment.retention_amount, payment.currency))}</span></div>
        ${
          payment.other_deductions > 0
            ? `<div class="kv"><span class="muted">Diğer Kesintiler / Avans Mahsubu</span><span class="num red">- ${escHtml(formatContractMoney(payment.other_deductions, payment.currency))}</span></div>`
            : ''
        }
        <div class="kv divider net">
          <span>Net Ödenecek Tutar</span>
          <span class="num">${escHtml(formatContractMoney(payment.net_payable_amount, payment.currency))}</span>
        </div>
      </div>
    </div>

    ${
      payment.notes
        ? `<div class="notes-box"><strong>Kontrol Notu:</strong> ${escHtml(payment.notes)}</div>`
        : ''
    }

    <div class="section-title">Hakedişe Giren İmalat Kalemleri (${items.length} Kalem)</div>
    <table>
      <colgroup>
        <col style="width: 5%" />
        <col style="width: 8%" />
        <col style="width: 27%" />
        <col style="width: 9%" />
        <col style="width: 7%" />
        <col style="width: 8%" />
        <col style="width: 8%" />
        <col style="width: 7%" />
        <col style="width: 10%" />
        <col style="width: 11%" />
      </colgroup>
      <thead>
        <tr>
          <th class="center">Poz</th>
          <th>Blok</th>
          <th>İş Kalemi</th>
          <th class="num">Keşif</th>
          <th class="num">Önceki</th>
          <th class="num">Bu Dönem</th>
          <th class="num">Kümülatif</th>
          <th class="num">İlerleme</th>
          <th class="num">Birim Fiyat</th>
          <th class="num">Bu Dönem Tutar</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="9" class="num">Bu Dönem Toplamı (KDV Hariç)</td>
          <td class="num nowrap">${escHtml(formatContractMoney(payment.period_amount, payment.currency))}</td>
        </tr>
      </tfoot>
    </table>

    <div class="signatures">
      <div><div class="sig-role">Kontrol Mühendisi</div><div class="sig-line">Ad Soyad / İmza</div></div>
      <div><div class="sig-role">Şantiye Şefi</div><div class="sig-line">Ad Soyad / İmza</div></div>
      <div><div class="sig-role">Proje Müdürü</div><div class="sig-line">Ad Soyad / İmza</div></div>
      <div><div class="sig-role">Taşeron Firma Onayı</div><div class="sig-line">Ad Soyad / İmza</div></div>
    </div>
  </div>
</body>
</html>`

  // Print using a dedicated hidden iframe so ONLY the report prints (never the background app!)
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe)
    return
  }

  doc.open()
  doc.write(html)
  doc.close()

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe)
        }
      }, 1000)
    }
  }

  // Wait briefly for layout to settle before opening print dialog
  setTimeout(triggerPrint, 150)
}
