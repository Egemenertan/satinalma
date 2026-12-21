-- Excel'den gelen tüm sözleşme detaylarını (firma bilgileri, kapsam, zeyilnameler,
-- vergi/ödeme/avans/teminat/ceza koşulları) eksiksiz saklamak için JSONB kolonu.

ALTER TABLE public.supplier_contracts
  ADD COLUMN IF NOT EXISTS contract_details JSONB NOT NULL DEFAULT '{}'::jsonb;
