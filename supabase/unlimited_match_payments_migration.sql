-- Ejecutar en Supabase para quitar el limite numeric(10,2) de los montos de mesa.
-- No modifica los pagos existentes ni el arancel de referencia de la sede.
alter table public.match_payments
  alter column home_cash type numeric,
  alter column home_transfer type numeric,
  alter column away_cash type numeric,
  alter column away_transfer type numeric;
