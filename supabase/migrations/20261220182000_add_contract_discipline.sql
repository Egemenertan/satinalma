-- Sözleşmelere şantiye alt kırılımı (branş / alan) kolonu eklenir:
-- inşaat, mekanik, elektrik, satın alma, hizmet alımı

ALTER TABLE public.supplier_contracts
  ADD COLUMN IF NOT EXISTS contract_discipline TEXT
    CHECK (
      contract_discipline IS NULL
      OR contract_discipline IN ('insaat', 'mekanik', 'elektrik', 'satinalma', 'hizmet_alimi')
    );

CREATE INDEX IF NOT EXISTS idx_supplier_contracts_discipline
  ON public.supplier_contracts(contract_discipline);
