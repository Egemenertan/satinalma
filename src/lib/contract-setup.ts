import type {
  ContractCategory,
  ContractDiscipline,
  ContractOverview,
  ContractPartyKind,
} from '@/lib/contracts'
import {
  QUOTE_COMPARISON_SITE_LABELS,
  type QuoteComparisonSiteKey,
  getQuoteComparisonSiteKey,
} from '@/lib/quoteComparison/projectSites'
import { filterByOrgUnitKind, normalizeLocationName } from '@/lib/site-kind'

export const CONTRACT_DISCIPLINES: Array<{
  id: ContractDiscipline
  label: string
}> = [
  { id: 'insaat', label: 'İnşaat' },
  { id: 'mekanik', label: 'Mekanik' },
  { id: 'elektrik', label: 'Elektrik' },
  { id: 'satinalma', label: 'Satın Alma' },
  { id: 'hizmet_alimi', label: 'Hizmet Alımı' },
]

export function contractDisciplineLabel(
  discipline: ContractDiscipline | null | undefined
): string | null {
  if (!discipline) return null
  return CONTRACT_DISCIPLINES.find((d) => d.id === discipline)?.label ?? null
}

/**
 * Sözleşmenin alt kırılımını (branşını) belirler.
 * Açıkça seçilmişse onu döner; eski kayıtlarda kategori/kalem sınıfından çıkarım yapar.
 */
export function resolveContractDiscipline(
  contract: Pick<ContractOverview, 'contract_discipline' | 'contract_category' | 'items' | 'title'>
): ContractDiscipline | null {
  if (contract.contract_discipline) return contract.contract_discipline

  const combinedText = [
    contract.title || '',
    ...contract.items.map((item) => `${item.material_class || ''} ${item.material_group || ''} ${item.material_item || ''}`),
  ]
    .join(' ')
    .toLocaleLowerCase('tr-TR')

  if (combinedText.includes('elektrik') || combinedText.includes('kablo') || combinedText.includes('aydınlatma')) {
    return 'elektrik'
  }
  if (combinedText.includes('mekanik') || combinedText.includes('tesisat') || combinedText.includes('hvac') || combinedText.includes('sulama')) {
    return 'mekanik'
  }
  if (
    combinedText.includes('inşaat') ||
    combinedText.includes('insaat') ||
    combinedText.includes('mimari') ||
    combinedText.includes('çimento') ||
    combinedText.includes('tuğla') ||
    combinedText.includes('demir') ||
    combinedText.includes('beton')
  ) {
    return 'insaat'
  }
  if (contract.contract_category === 'services') {
    return 'hizmet_alimi'
  }
  if (contract.contract_category === 'goods' || contract.contract_category === 'goods_and_services') {
    return 'satinalma'
  }
  return null
}

/**
 * `/dashboard/sites` sayfasındaki "Şantiyeler" sekmesiyle birebir aynı şantiyeleri filtreler,
 * ancak "Querencia Mock Up" kaydını hariç tutar.
 */
export function filterContractSites<T extends { id: string; name: string }>(sites: T[]): T[] {
  return filterByOrgUnitKind(sites, 'site', (site) => site.name)
    .filter((site) => {
      const normalized = normalizeLocationName(site.name)
      return !normalized.includes('mock up') && !normalized.includes('mockup')
    })
    .map((site) => ({ ...site, name: site.name.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}

/** Sözleşmenin kapsayabileceği projeler, kullanıcının istediği sırayla. */
export const CONTRACT_PROJECT_KEYS: QuoteComparisonSiteKey[] = [
  'courtyard platinum',
  'querencia',
  'natulux',
  'la isla',
  'la casalia',
  'd point',
]

export const CONTRACT_CATEGORIES: Array<{
  id: ContractCategory
  title: string
  description: string
}> = [
  {
    id: 'goods_and_services',
    title: 'Mal ve hizmet alımı',
    description: 'Hem malzeme hem hizmet kalemlerini kapsar',
  },
  {
    id: 'goods',
    title: 'Mal alımı',
    description: 'Yalnızca malzeme ve ürün alımı',
  },
  {
    id: 'services',
    title: 'Hizmet alımı',
    description: 'Yalnızca hizmet ve işçilik',
  },
]

export function contractProjectLabel(_siteId: string, fallbackName?: string | null): string {
  const key = getQuoteComparisonSiteKey(fallbackName)
  if (key) return contractProjectKeyLabel(key)
  return fallbackName?.trim() || 'Proje'
}

export function contractProjectKeyLabel(key: QuoteComparisonSiteKey): string {
  if (key === 'd point') return 'D Point'
  return QUOTE_COMPARISON_SITE_LABELS[key]
}

export function contractCategoryLabel(category: ContractCategory | null | undefined): string | null {
  if (!category) return null
  return CONTRACT_CATEGORIES.find((item) => item.id === category)?.title ?? null
}

export function contractPartyLabel(kind: ContractPartyKind | null | undefined): string {
  return kind === 'subcontractor' ? 'Taşeron' : 'Tedarikçi'
}
