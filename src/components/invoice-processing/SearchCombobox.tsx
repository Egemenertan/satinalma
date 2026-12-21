'use client'

import { useEffect, useRef, useState } from 'react'
import { Search, Loader2, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { fieldSmClass } from './surface'

export interface SearchComboboxProps<T> {
  placeholder: string
  onSearch: (query: string) => Promise<T[]>
  renderOption: (item: T) => React.ReactNode
  getKey: (item: T) => string | number
  onSelect: (item: T) => void
  className?: string
  autoFocus?: boolean
}

/**
 * Debounce'lu arama kutusu + açılır sonuç listesi.
 * Linasoft cari ve stok kartı aramalarında ortak kullanılır.
 */
export function SearchCombobox<T>({
  placeholder,
  onSearch,
  renderOption,
  getKey,
  onSelect,
  className,
  autoFocus,
}: SearchComboboxProps<T>) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [searchedQuery, setSearchedQuery] = useState('')
  const [results, setResults] = useState<T[]>([])
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setLoading(false)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      void (async () => {
        try {
          const data = await onSearch(trimmed)
          if (!cancelled) {
            setResults(data)
            setSearchedQuery(trimmed)
          }
        } finally {
          if (!cancelled) setLoading(false)
        }
      })()
    }, 260)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const trimmed = query.trim()
  const visibleResults = trimmed.length < 2 ? [] : results
  const showEmpty = open && !loading && trimmed.length >= 2 && searchedQuery === trimmed && visibleResults.length === 0

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
        <Input
          autoFocus={autoFocus}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className={`${fieldSmClass} pl-8 pr-8`}
        />
        {loading ? (
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-neutral-400" />
          </span>
        ) : query ? (
          <button
            type="button"
            aria-label="Aramayı temizle"
            onClick={() => {
              setQuery('')
              setResults([])
              setOpen(false)
            }}
            className="absolute inset-y-0 right-2 flex items-center text-neutral-400 hover:text-neutral-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {open && (visibleResults.length > 0 || showEmpty) && (
        <div className="absolute z-30 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1 shadow-lg">
          {showEmpty ? (
            <p className="px-3 py-2.5 text-xs text-neutral-400">Eşleşen kayıt bulunamadı.</p>
          ) : (
            visibleResults.map((item) => (
              <button
                key={getKey(item)}
                type="button"
                className="w-full rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-neutral-100"
                onClick={() => {
                  onSelect(item)
                  setQuery('')
                  setResults([])
                  setOpen(false)
                }}
              >
                {renderOption(item)}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
