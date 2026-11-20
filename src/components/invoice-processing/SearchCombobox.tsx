'use client'

import { useEffect, useRef, useState } from 'react'
import { Search, Loader2 } from 'lucide-react'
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
}

/**
 * Genel amaçlı, debounce'lu arama kutusu + açılır sonuç listesi. Tedarikçi ve
 * ürün aramasında (Linasoft cari/stok kartları) ortak kullanılır.
 */
export function SearchCombobox<T>({ placeholder, onSearch, renderOption, getKey, onSelect, className }: SearchComboboxProps<T>) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<T[]>([])
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      void (async () => {
        try {
          const data = await onSearch(trimmed)
          if (!cancelled) setResults(data)
        } finally {
          if (!cancelled) setLoading(false)
        }
      })()
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  // Sorgu çok kısaldığında önceki sonuçları hemen gizle (effect içinde setState
  // tetiklemeden, render sırasında türetilmiş bir değerle).
  const visibleResults = query.trim().length < 2 ? [] : results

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
        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
        <Input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className={`${fieldSmClass} pl-9`}
        />
        {loading && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-neutral-400" />
          </span>
        )}
      </div>
      {open && visibleResults.length > 0 && (
        <div className="absolute z-20 mt-2 max-h-64 w-full overflow-y-auto rounded-2xl bg-white p-1 shadow-[0_12px_40px_rgba(0,0,0,0.12)]">
          {visibleResults.map((item) => (
            <button
              key={getKey(item)}
              type="button"
              className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-neutral-100"
              onClick={() => {
                onSelect(item)
                setQuery('')
                setResults([])
                setOpen(false)
              }}
            >
              {renderOption(item)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
