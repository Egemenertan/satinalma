/**
 * Request Submitted PDF Components
 * Sadece talep bilgileri ve malzemeler için basit PDF
 */

import type { PDFRequestData } from './types'

/**
 * Format date to Turkish locale
 */
const formatDate = (dateString: string): string => {
  try {
    return new Date(dateString).toLocaleDateString('tr-TR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
  } catch {
    return dateString
  }
}

/**
 * Escape HTML special characters
 */
const escapeHtml = (value?: string | null): string => {
  if (!value) return ''
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Format quantity to Turkish locale (no trailing decimals for integers)
 */
const formatQuantity = (num: number): string => {
  const safe = Number.isFinite(num) ? num : 0
  const isInteger = Math.abs(safe - Math.round(safe)) < 1e-9
  return safe.toLocaleString('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: isInteger ? 0 : 2
  })
}

/**
 * Request Material Item Interface
 */
export interface RequestMaterialItem {
  id: string
  item_name: string
  quantity: number
  requested_quantity: number
  shipped_quantity: number
  remaining_quantity: number
  unit: string
  brand?: string
  specifications?: string
  purpose?: string
  delivery_date?: string
  material_class?: string
  material_group?: string
}

/**
 * Request Submitted PDF Data
 */
export interface RequestSubmittedPDFData {
  request: PDFRequestData
  materials: RequestMaterialItem[]
  generatedBy: {
    name: string
    email: string
  }
}

/**
 * Header Component - Simple with Logo
 */
export const buildRequestHeader = (request: PDFRequestData): string => `
  <div class="header">
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px;">
      <img src="/d.png" alt="Logo" style="height: 50px; width: auto; filter: brightness(0);" />
      <div style="text-align: right;">
        <div style="font-size: 10pt; color: #666;">
          ${formatDate(new Date().toISOString())}
        </div>
      </div>
    </div>
  </div>
`

/**
 * Request Info Component
 */
export const buildRequestDetails = (request: PDFRequestData & { request_number?: string }): string => `
  <div class="section">
    <div class="section-title">Talep Bilgileri</div>
    <div class="info-grid">
      ${request.request_number ? `
        <div class="info-item">
          <span class="info-label">Talep No:</span>
          <span class="info-value">${escapeHtml(request.request_number)}</span>
        </div>
      ` : ''}
      <div class="info-item">
        <span class="info-label">Talep Başlığı:</span>
        <span class="info-value">${escapeHtml(request.title)}</span>
      </div>
      <div class="info-item">
        <span class="info-label">Talep Edilen Yer:</span>
        <span class="info-value">${escapeHtml(request.site_name || 'Belirtilmemiş')}</span>
      </div>
      <div class="info-item">
        <span class="info-label">Oluşturulma Tarihi:</span>
        <span class="info-value">${formatDate(request.created_at)}</span>
      </div>
      <div class="info-item">
        <span class="info-label">Malzeme Sınıfı:</span>
        <span class="info-value">${escapeHtml(request.material_class || 'Belirtilmemiş')}</span>
      </div>
    </div>
    ${request.description ? `
      <div style="margin-top: 16px; padding: 12px; background: #f9fafb; border-radius: 6px; border-left: 3px solid #111;">
        <strong style="color: #111;">Açıklama:</strong>
        <div style="margin-top: 4px; color: #374151;">${escapeHtml(request.description)}</div>
      </div>
    ` : ''}
  </div>
`

/**
 * Materials List Component
 */
export const buildMaterialsList = (materials: RequestMaterialItem[]): string => {
  if (!materials || materials.length === 0) {
    return '<div class="section"><div class="section-title">Talep Edilen Malzemeler</div><div class="no-data">Malzeme bulunamadı</div></div>'
  }

  const fullyShippedCount = materials.filter(
    (m) => m.shipped_quantity > 0 && m.remaining_quantity <= 0
  ).length
  const partiallyShippedCount = materials.filter(
    (m) => m.shipped_quantity > 0 && m.remaining_quantity > 0
  ).length
  const pendingCount = materials.length - fullyShippedCount - partiallyShippedCount

  return `
    <div class="section">
      <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px; border-bottom: 1px solid #ddd; padding-bottom: 5px; margin-bottom: 10px;">
        <div style="font-size: 12pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">
          Talep Edilen Malzemeler (${materials.length})
        </div>
        <div style="font-size: 8.5pt; color: #4b5563;">
          ${fullyShippedCount > 0 ? `<span style="margin-left: 10px; color: #065f46; font-weight: 600;">Tamamı Gönderildi: ${fullyShippedCount}</span>` : ''}
          ${partiallyShippedCount > 0 ? `<span style="margin-left: 10px; color: #92400e; font-weight: 600;">Kısmen Gönderildi: ${partiallyShippedCount}</span>` : ''}
          ${pendingCount > 0 ? `<span style="margin-left: 10px; color: #6b7280;">Bekleyen: ${pendingCount}</span>` : ''}
        </div>
      </div>
      <table class="materials-table">
        <thead>
          <tr>
            <th style="width: 5%; text-align: center;">#</th>
            <th style="width: 29%;">Malzeme Adı</th>
            <th style="width: 13%; text-align: right;">Talep Edilen</th>
            <th style="width: 13%; text-align: right;">Gönderilen</th>
            <th style="width: 11%; text-align: right;">Kalan</th>
            <th style="width: 11%;">Marka</th>
            <th style="width: 18%;">Kullanım Amacı</th>
          </tr>
        </thead>
        <tbody>
          ${materials.map((material, index) => {
            const unit = escapeHtml(material.unit || 'adet')
            const hasShipped = material.shipped_quantity > 0
            const hasRemaining = material.remaining_quantity > 0
            return `
            <tr>
              <td style="text-align: center; font-weight: 600; color: #6b7280;">${index + 1}</td>
              <td>
                <div style="font-weight: 600; color: #111; margin-bottom: 2px;">${escapeHtml(material.item_name)}</div>
                ${material.material_group ? `
                  <div style="font-size: 8.5pt; color: #6b7280;">
                    ${escapeHtml(material.material_group)}${material.material_class ? ` → ${escapeHtml(material.material_class)}` : ''}
                  </div>
                ` : ''}
              </td>
              <td style="text-align: right; font-weight: 600; color: #111; white-space: nowrap; font-variant-numeric: tabular-nums;">
                ${formatQuantity(material.requested_quantity)} <span style="font-weight: 400; color: #6b7280; font-size: 8.5pt;">${unit}</span>
              </td>
              <td style="text-align: right; font-weight: 700; color: ${hasShipped ? '#065f46' : '#9ca3af'}; white-space: nowrap; font-variant-numeric: tabular-nums;">
                ${formatQuantity(material.shipped_quantity)} <span style="font-weight: 400; color: ${hasShipped ? '#047857' : '#9ca3af'}; font-size: 8.5pt;">${unit}</span>
              </td>
              <td style="text-align: right; font-weight: 600; color: ${hasRemaining ? '#b45309' : '#6b7280'}; white-space: nowrap; font-variant-numeric: tabular-nums;">
                ${formatQuantity(material.remaining_quantity)} <span style="font-weight: 400; color: #6b7280; font-size: 8.5pt;">${unit}</span>
              </td>
              <td style="color: #374151;">
                ${escapeHtml(material.brand) || '-'}
              </td>
              <td style="color: #374151;">
                ${escapeHtml(material.purpose) || '-'}
                ${material.delivery_date ? `
                  <div style="font-size: 8.5pt; color: #6b7280; margin-top: 4px;">
                    Gerekli: ${formatDate(material.delivery_date)}
                  </div>
                ` : ''}
              </td>
            </tr>
            ${material.specifications ? `
              <tr>
                <td colspan="7" style="background: #f9fafb; padding: 8px 12px; border-top: none;">
                  <div style="font-size: 9pt; color: #6b7280;">
                    <strong>Teknik Özellikler:</strong> ${escapeHtml(material.specifications)}
                  </div>
                </td>
              </tr>
            ` : ''}
          `
          }).join('')}
        </tbody>
      </table>
    </div>
  `
}

/**
 * Footer Component with Signature Lines
 */
export const buildRequestFooter = (requesterName: string, requesterEmail: string, generatedByName: string, generatedByEmail: string): string => `
  <div class="footer" style="margin-top: 40px; padding-top: 40px; border-top: 2px solid #e5e7eb;">
    <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px;">
      <!-- Sol: Talep Karşılayan -->
      <div style="width: 45%; text-align: center;">
        <div style="border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 8px; min-height: 60px;">
        </div>
        <div style="font-size: 10pt; color: #111; font-weight: 600; margin-bottom: 4px;">
          ${escapeHtml(generatedByName || generatedByEmail || 'Sistem Kullanıcısı')}
        </div>
        <div style="font-size: 9pt; color: #6b7280;">
          Talep Karşılayan
        </div>
        <div style="font-size: 8pt; color: #9ca3af; margin-top: 2px;">
          ${formatDate(new Date().toISOString())}
        </div>
      </div>
      
      <!-- Sağ: Talep Eden -->
      <div style="width: 45%; text-align: center;">
        <div style="border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 8px; min-height: 60px;">
        </div>
        <div style="font-size: 10pt; color: #111; font-weight: 600; margin-bottom: 4px;">
          ${escapeHtml(requesterName || requesterEmail || 'Bilinmiyor')}
        </div>
        <div style="font-size: 9pt; color: #6b7280;">
          Talep Eden
        </div>
      </div>
    </div>
    
    <div style="text-align: center; color: #9ca3af; font-size: 8pt; padding-top: 20px; border-top: 1px solid #e5e7eb;">
      Bu belge sistem tarafından otomatik olarak oluşturulmuştur.
    </div>
  </div>
`

