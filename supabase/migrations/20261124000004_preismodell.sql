-- ============================================================
-- Preismodell: Gründerplätze 12 Monate kostenlos, danach Gründerpreis per Abo
-- ============================================================

alter table public.dealers add column if not exists founding_free_until timestamptz;
-- (Händler dürfen diese Spalte nicht schreiben: Die Spaltenrechte aus dem Grundschema nennen sie nicht.)

-- Bestehende Gründer: 12 Monate ab Freischaltung
update public.dealers
  set founding_free_until = coalesce(approved_at, now()) + interval '12 months'
  where is_founding and founding_free_until is null;

-- Zugang: freigegeben und (Admin oder Gründer in der Gratiszeit oder laufendes Abo)
create or replace function public.has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from dealers d
    left join dealer_private p on p.dealer_id = d.id
    where d.id = auth.uid()
      and d.status = 'freigegeben'
      and (
        d.is_admin
        or (d.is_founding and d.founding_free_until > now())
        or p.subscription_status in ('active', 'trialing')
      )
  );
$$;

-- Freigabe: vergibt Gründerplätze samt 12 Monaten Gratiszeit, ohne Doppelvergabe
create or replace function public.admin_set_dealer_status(
  p_dealer uuid, p_status text, p_reason text default null, p_total int default 100
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
  v_cur record;
begin
  if not is_admin() then raise exception 'Nur für Administratoren'; end if;
  if p_status not in ('freigegeben', 'abgelehnt', 'gesperrt', 'ausstehend') then
    raise exception 'Ungültiger Status';
  end if;
  perform pg_advisory_xact_lock(471100);
  select * into v_cur from dealers where id = p_dealer for update;
  if not found then raise exception 'Händler nicht gefunden'; end if;

  if p_status = 'freigegeben' then
    if not v_cur.is_founding then
      select count(*) into v_count from dealers where is_founding;
      if v_count < p_total then
        update dealers set is_founding = true,
          founding_number = (select coalesce(max(founding_number), 0) + 1 from dealers),
          founding_free_until = now() + interval '12 months'
        where id = p_dealer;
      end if;
    end if;
    update dealers set status = 'freigegeben', rejection_reason = null,
      approved_at = coalesce(approved_at, now()) where id = p_dealer;
  else
    update dealers set status = p_status, rejection_reason = p_reason where id = p_dealer;
  end if;
end;
$$;
