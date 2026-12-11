-- Keep the overview small. Full-size photos are fetched on the first gallery interaction.
drop function public.workshop_vehicles(boolean);
create function public.workshop_vehicles(p_manage boolean default false)
returns table (id uuid, revision integer, title text, price numeric, first_registration date,
  mileage integer, power_kw integer, fuel text, transmission text, published boolean, cover text, photo_count integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_manage then perform workshop_private.require_admin(); end if;
  return query select v.id, v.revision, v.title, v.price, v.first_registration, v.mileage,
    v.power_kw, v.fuel, v.transmission, v.published, v.cover, cardinality(v.photos)
    from workshop_private.vehicles v where not v.removed and (v.published or p_manage)
    order by v.created_at desc, v.id;
end;
$$;
revoke all on function public.workshop_vehicles(boolean) from public;
grant execute on function public.workshop_vehicles(boolean) to anon, authenticated;
