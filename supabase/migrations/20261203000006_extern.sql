-- ============================================================
-- Bestand aus dem Händlerprogramm (DMS): mobile.de-Exportdatei importieren
-- external_id = "interne Nummer" des Fahrzeugs im DMS, source = Herkunft des Inserats
-- ============================================================
alter table public.listings
  add column if not exists external_id text check (external_id is null or char_length(external_id) between 1 and 40),
  add column if not exists source text not null default 'manuell' check (source in ('manuell', 'tabelle', 'mobilede')),
  add column if not exists defects_in_description boolean not null default false;

-- Jede interne Nummer gibt es pro Händler nur einmal
create unique index if not exists listings_dealer_external_idx
  on public.listings (dealer_id, external_id) where external_id is not null;
