'use client'

import { useEffect, useRef, useState } from 'react'
import { Smartphone } from 'lucide-react'

/**
 * Telefon, bilgisayarın localhost adresini göremez. Aynı Wi-Fi'deki
 * yerel adresi gösterir; kullanıcı telefonda bu sayfayı açıp fotoğraf çeker.
 */
export function InvoicePhoneLink() {
  const [url, setUrl] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const port = window.location.port || (window.location.protocol === 'https:' ? '443' : '80')
    const path = '/dashboard/invoice-processing'
    void fetch('/api/linasoft/invoice-phone')
      .then(async (response) => {
        const payload = await response.json().catch(() => null)
        const host = payload?.hosts?.[0]
        if (response.ok && host) setUrl(`${window.location.protocol}//${host}:${port}${path}`)
      })
      .catch(() => setUrl(null))
  }, [])

  if (!url) return null

  return (
    <div className="mt-8 max-w-md text-center">
      <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-neutral-500">
        <Smartphone className="h-3.5 w-3.5" />
        Telefonda aynı hesapla açın
      </div>
      <button
        type="button"
        className="mt-1 break-all text-xs font-medium text-neutral-950"
        onClick={() => void navigator.clipboard?.writeText(url)}
      >
        {url}
      </button>
      <p className="mt-1 text-[11px] text-neutral-400">Adrese dokununca kopyalanır. Telefonda localhost bu bilgisayar değildir.</p>
    </div>
  )
}
