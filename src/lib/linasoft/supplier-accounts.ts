/** Linasoft cari kartları, satın alma tedarikçisine bağlı olanlar. */
export type LinasoftSupplierAccount = {
  cariKartId: number
  label: string
}

const YONCA_CEM_SUPPLIER_ID = '1f50a117-e22e-4b2d-bd01-263ddb895506'

const ACCOUNTS_BY_SUPPLIER: Record<string, LinasoftSupplierAccount[]> = {
  [YONCA_CEM_SUPPLIER_ID]: [
    { cariKartId: 542, label: 'YONCA CEM TİCARET LTD.' },
    { cariKartId: 1577, label: 'YONCA CEM TİCARET LTD. (Barter)' },
    { cariKartId: 13629, label: 'YONCA & CEM — La Isla tuğla' },
    { cariKartId: 25256, label: 'YONCA & CEM — Tuğla bağlantı' },
    { cariKartId: 27227, label: 'YONCA & CEM — Mağusa' },
    { cariKartId: 28004, label: 'YONCA & CEM — La Isla yönetim' },
  ],
}

export function linasoftAccountsForSupplier(supplierId: string): LinasoftSupplierAccount[] | null {
  return ACCOUNTS_BY_SUPPLIER[supplierId] ?? null
}
