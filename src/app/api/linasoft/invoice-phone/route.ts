import os from 'os'
import { NextResponse } from 'next/server'
import { requireInvoiceViewer } from '@/lib/linasoft/invoice-auth'

export const runtime = 'nodejs'

/** Bilgisayarın yerel ağ adresleri. Telefon, localhost yerine bunlardan birini açar. */
export async function GET() {
  const auth = await requireInvoiceViewer()
  if (!auth.viewer) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const hosts: string[] = []
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== 'IPv4') continue
      if (!hosts.includes(entry.address)) hosts.push(entry.address)
    }
  }

  return NextResponse.json({ hosts })
}
