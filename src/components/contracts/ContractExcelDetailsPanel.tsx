'use client'

import { formatContractMoney, type ContractExcelDetails } from '@/lib/contracts'
import {
  AlertTriangle,
  Building2,
  Calendar,
  CreditCard,
  FileCheck2,
  FileText,
  Landmark,
  Mail,
  MapPin,
  Phone,
  Scale,
  ShieldCheck,
  User,
} from 'lucide-react'

function hasAnyValue(obj?: Record<string, any> | null): boolean {
  if (!obj) return false
  return Object.values(obj).some((v) => {
    if (Array.isArray(v)) return v.length > 0
    return v !== null && v !== undefined && String(v).trim() !== ''
  })
}

function DetailRow({ label, value }: { label: string; value?: string | null }) {
  if (!value || !String(value).trim()) return null
  return (
    <div className="flex flex-col gap-0.5 py-2 border-b border-neutral-100 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <span className="text-xs font-medium text-neutral-500 shrink-0">{label}</span>
      <span className="text-xs font-semibold text-neutral-900 sm:text-right whitespace-pre-line break-words">
        {value}
      </span>
    </div>
  )
}

export function ContractExcelDetailsPanel({
  details,
}: {
  details?: ContractExcelDetails | null
}) {
  if (!details || !hasAnyValue(details as Record<string, any>)) {
    return null
  }

  const company = details.company
  const taxes = details.taxes_and_logistics
  const payments = details.payments
  const guarantees = details.guarantees_and_penalties
  const addenda = details.addenda || []
  const blockDeadlines = details.block_deadlines || []

  const showCompany = hasAnyValue(company)
  const showTaxes = hasAnyValue(taxes)
  const showPayments = hasAnyValue(payments)
  const showGuarantees = hasAnyValue(guarantees)

  const baseMoney =
    details.base_amount != null
      ? formatContractMoney(details.base_amount, details.base_currency || details.total_currency || 'TRY')
      : details.base_amount_raw || null

  const totalMoney =
    details.total_amount != null
      ? formatContractMoney(details.total_amount, details.total_currency || details.base_currency || 'TRY')
      : details.total_amount_raw || null

  return (
    <div className="space-y-5">
      {/* 1. Sözleşme Kapsam, Bedel & Süre Bilgileri */}
      <div className="rounded-2xl border border-elegant-gray-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-100 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-neutral-700" />
            <h2 className="text-base font-semibold text-neutral-950">
              Sözleşme Detayları & Kapsam
            </h2>
          </div>
          {details.source_sheet && (
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
              {details.source_sheet}
              {details.row_order ? ` · Sıra #${details.row_order}` : ''}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-x-8 gap-y-1 md:grid-cols-2">
          <div>
            <DetailRow label="Yapılacak İş Kalemi" value={details.work_item} />
            <DetailRow label="Malzeme / İşçilik" value={details.material_or_labor} />
            <DetailRow label="Sözleşme Bedel Türü" value={details.price_type} />
            <DetailRow label="Sözleşme Tarihi" value={details.contract_date_raw} />
            <DetailRow label="İş Bitiş Tarihi" value={details.end_date_raw} />
          </div>
          <div>
            <DetailRow label="Sözleşme Bedeli" value={baseMoney} />
            <DetailRow label="Toplam Bedel" value={totalMoney} />
            <DetailRow
              label="İş Süresi (Gün)"
              value={details.duration_days ? `${details.duration_days} gün` : null}
            />
            <DetailRow label="Termin Süresi" value={details.delivery_term} />
          </div>
        </div>

        {details.scope && (
          <div className="rounded-xl bg-neutral-50 border border-neutral-200/70 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-1">
              Kapsam
            </p>
            <p className="text-sm text-neutral-800 whitespace-pre-line leading-relaxed">
              {details.scope}
            </p>
          </div>
        )}

        {blockDeadlines.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              Blok / Etap Bazlı Terminler
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {blockDeadlines.map((bd, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 px-3.5 py-2.5 text-xs"
                >
                  <p className="font-semibold text-neutral-900">{bd.scope || `Etap ${idx + 1}`}</p>
                  <div className="mt-1 flex items-center gap-2 text-neutral-500">
                    {bd.end_date && <span>Bitiş: {bd.end_date}</span>}
                    {bd.duration_days && <span>· {bd.duration_days} gün</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. Zeyilnameler */}
      {addenda.length > 0 && (
        <div className="rounded-2xl border border-elegant-gray-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2 border-b border-neutral-100 pb-3">
            <FileCheck2 className="h-4 w-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-neutral-950">
              Zeyilnameler ({addenda.length})
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/70 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="py-2.5 px-3">Zeyilname</th>
                  <th className="py-2.5 px-3">Numarası</th>
                  <th className="py-2.5 px-3">Tarihi</th>
                  <th className="py-2.5 px-3">Kapsam</th>
                  <th className="py-2.5 px-3">Bitiş / Süre</th>
                  <th className="py-2.5 px-3 text-right">Bedel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {addenda.map((ad, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 font-semibold text-neutral-900 whitespace-nowrap">
                      {ad.name || `Zeyilname ${idx + 1}`}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-neutral-700 whitespace-nowrap">
                      {ad.number || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-neutral-600 whitespace-nowrap">
                      {ad.date || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-neutral-700 whitespace-pre-line min-w-[200px]">
                      {ad.scope || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-neutral-600 whitespace-nowrap">
                      {[ad.end_date, ad.duration_days ? `${ad.duration_days} gün` : null]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                      {ad.amount != null
                        ? formatContractMoney(ad.amount, ad.currency || details.total_currency || 'TRY')
                        : ad.amount_raw || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Firma Bilgileri + Vergi/Ödeme + Teminat/Ceza Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Firma & İletişim */}
        {showCompany && (
          <div className="rounded-2xl border border-elegant-gray-200 bg-white p-5 shadow-sm space-y-2">
            <div className="flex items-center gap-2 border-b border-neutral-100 pb-3 mb-1">
              <Building2 className="h-4 w-4 text-neutral-700" />
              <h3 className="text-sm font-semibold text-neutral-950">Firma & İletişim Bilgileri</h3>
            </div>
            {company?.addresses && company.addresses.length > 0 && (
              <div className="flex items-start gap-2.5 py-2 border-b border-neutral-100 text-xs">
                <MapPin className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-neutral-500 block">Adres</span>
                  <span className="font-medium text-neutral-900 whitespace-pre-line">
                    {company.addresses.join('\n')}
                  </span>
                </div>
              </div>
            )}
            {company?.tax_numbers && company.tax_numbers.length > 0 && (
              <div className="flex items-start gap-2.5 py-2 border-b border-neutral-100 text-xs">
                <Scale className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-neutral-500 block">M.Ş. NO / Vergi No</span>
                  <span className="font-mono font-medium text-neutral-900">
                    {company.tax_numbers.join(' · ')}
                  </span>
                </div>
              </div>
            )}
            {company?.contact_persons && company.contact_persons.length > 0 && (
              <div className="flex items-start gap-2.5 py-2 border-b border-neutral-100 text-xs">
                <User className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-neutral-500 block">İrtibat Personeli</span>
                  <span className="font-medium text-neutral-900">
                    {company.contact_persons.join(', ')}
                  </span>
                </div>
              </div>
            )}
            {company?.phones && company.phones.length > 0 && (
              <div className="flex items-start gap-2.5 py-2 border-b border-neutral-100 text-xs">
                <Phone className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-neutral-500 block">Telefon</span>
                  <span className="font-medium text-neutral-900">
                    {company.phones.join(' / ')}
                  </span>
                </div>
              </div>
            )}
            {company?.emails && company.emails.length > 0 && (
              <div className="flex items-start gap-2.5 py-2 border-b border-neutral-100 text-xs">
                <Mail className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-neutral-500 block">E-Mail / Web</span>
                  <span className="font-medium text-neutral-900 break-all">
                    {company.emails.join(' · ')}
                  </span>
                </div>
              </div>
            )}
            {company?.ibans && company.ibans.length > 0 && (
              <div className="flex items-start gap-2.5 py-2 text-xs">
                <Landmark className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-neutral-500 block">IBAN NO</span>
                  <span className="font-mono font-medium text-neutral-900 whitespace-pre-line">
                    {company.ibans.join('\n')}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Vergi, Lojistik & Ödeme */}
        {(showTaxes || showPayments) && (
          <div className="rounded-2xl border border-elegant-gray-200 bg-white p-5 shadow-sm space-y-1">
            <div className="flex items-center gap-2 border-b border-neutral-100 pb-3 mb-1">
              <CreditCard className="h-4 w-4 text-neutral-700" />
              <h3 className="text-sm font-semibold text-neutral-950">
                Vergi, Ödeme & Avans Koşulları
              </h3>
            </div>
            <DetailRow label="KDV" value={taxes?.vat} />
            <DetailRow label="Gümrük" value={taxes?.customs} />
            <DetailRow label="Stopaj" value={taxes?.withholding_tax} />
            <DetailRow label="Nakliye" value={taxes?.shipping} />
            <DetailRow label="İhzarat Yüzdesi" value={taxes?.ihzarat_rate} />
            <DetailRow label="Barter" value={taxes?.barter} />
            <DetailRow label="Ön Ödeme" value={payments?.prepayment} />
            <DetailRow label="Ara Ödeme" value={payments?.interim_payment} />
            <DetailRow label="Son Ödeme" value={payments?.final_payment} />
            <DetailRow label="Avans" value={payments?.advance} />
            <DetailRow label="Avans Teminat Mektubu Süresi" value={payments?.advance_letter_term} />
            <DetailRow label="Avans Teminat Çeki Süresi" value={payments?.advance_check_term} />
            <DetailRow label="Avans Geri Ödeme Miktarı" value={payments?.advance_repayment} />
          </div>
        )}

        {/* Teminatlar & Gecikme Cezaları */}
        {showGuarantees && (
          <div className="rounded-2xl border border-elegant-gray-200 bg-white p-5 shadow-sm space-y-1 lg:col-span-2">
            <div className="flex items-center gap-2 border-b border-neutral-100 pb-3 mb-1">
              <ShieldCheck className="h-4 w-4 text-neutral-700" />
              <h3 className="text-sm font-semibold text-neutral-950">
                Teminatlar & Gecikme Cezaları
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
              <div>
                <DetailRow label="Kesin Teminat (Performance Guarantee)" value={guarantees?.performance_guarantee} />
                <DetailRow label="Kesin Teminat Süresi" value={guarantees?.performance_guarantee_term} />
                <DetailRow label="Kesin Teminat İadesi" value={guarantees?.performance_guarantee_return} />
                <DetailRow label="Nakit Teminat Kesintisi (Retention)" value={guarantees?.retention_money} />
              </div>
              <div>
                <DetailRow label="Nakit Teminat İadesi (Geçici Kabul)" value={guarantees?.retention_temp_acceptance} />
                <DetailRow label="Nakit Teminat İadesi (Kesin Kabul)" value={guarantees?.retention_final_acceptance} />
                <DetailRow label="Gecikme Cezası" value={guarantees?.delay_penalty} />
                <DetailRow label="Gecikme Cezası Üst Limit" value={guarantees?.delay_penalty_cap} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
