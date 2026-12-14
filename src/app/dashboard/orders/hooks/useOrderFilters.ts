/**
 * useOrderFilters Hook
 * Sipariş filtre state yönetimi
 *
 * Şantiye detayından gelen `?site=Şantiye Adı` bağlantısı filtreyi açar.
 * Teklif sayfasından gelen `?search=TLP-0001` bağlantısı arama kutusunu doldurur.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import type { OrderFilters } from '../types'

function siteNamesFromSearchParams(searchParams: { getAll: (name: string) => string[] }): string[] {
  return [...new Set(searchParams.getAll('site').map((value) => value.trim()).filter(Boolean))]
}

function searchTermFromSearchParams(searchParams: { get: (name: string) => string | null }): string {
  return (searchParams.get('search') || '').trim()
}

export function useOrderFilters() {
  const searchParams = useSearchParams()
  const siteFromUrl = useMemo(() => siteNamesFromSearchParams(searchParams), [searchParams])
  const siteFromUrlKey = siteFromUrl.join('\u0001')
  const appliedUrlKey = useRef(siteFromUrlKey)

  const searchFromUrl = useMemo(() => searchTermFromSearchParams(searchParams), [searchParams])
  const appliedSearchUrlKey = useRef(searchFromUrl)

  const [searchTerm, setSearchTerm] = useState(searchFromUrl)
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(searchFromUrl)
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

  // Teklif/talep sayfasından `?search=...` ile client navigation ile gelince arama kutusunu güncelle.
  useEffect(() => {
    if (appliedSearchUrlKey.current === searchFromUrl) return
    appliedSearchUrlKey.current = searchFromUrl
    setSearchTerm(searchFromUrl)
    setDebouncedSearchTerm(searchFromUrl)
    setCurrentPage(1)
  }, [searchFromUrl])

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



