/**
 * useOrderFilters Hook
 * Sipariş filtre state yönetimi
 *
 * Şantiye detayından gelen `?site=Şantiye Adı` bağlantısı filtreyi açar.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import type { OrderFilters } from '../types'

function siteNamesFromSearchParams(searchParams: { getAll: (name: string) => string[] }): string[] {
  return [...new Set(searchParams.getAll('site').map((value) => value.trim()).filter(Boolean))]
}

export function useOrderFilters() {
  const searchParams = useSearchParams()
  const siteFromUrl = useMemo(() => siteNamesFromSearchParams(searchParams), [searchParams])
  const siteFromUrlKey = siteFromUrl.join('\u0001')
  const appliedUrlKey = useRef(siteFromUrlKey)

  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [siteFilter, setSiteFilter] = useState<string[]>(siteFromUrl)
  const [dateRange, setDateRange] = useState<{ from: Date | undefined; to?: Date | undefined }>({
    from: undefined,
    to: undefined,
  })
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 24

  // Şantiye detayından veya başka bir siteden client navigation ile gelince filtreyi güncelle.
  useEffect(() => {
    if (appliedUrlKey.current === siteFromUrlKey) return
    appliedUrlKey.current = siteFromUrlKey
    setSiteFilter(siteFromUrl)
    setCurrentPage(1)
  }, [siteFromUrl, siteFromUrlKey])

  // Debounced search effect
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm)
    }, 500) // 500ms delay

    return () => clearTimeout(timer)
  }, [searchTerm])

  // Tarih filtrelerini temizle
  const clearDateFilters = () => {
    setDateRange({ from: undefined, to: undefined })
  }

  const filters: OrderFilters = {
    page: currentPage,
    pageSize: itemsPerPage,
    searchTerm: debouncedSearchTerm,
    statusFilter,
    siteFilter,
    dateRange,
  }

  return {
    filters,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    siteFilter,
    setSiteFilter,
    dateRange,
    setDateRange,
    clearDateFilters,
    currentPage,
    setCurrentPage,
    itemsPerPage,
  }
}



