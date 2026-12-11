-- Both public entry points share validation, the calendar lock and the atomic insert.
create function workshop_private.confirm_online_booking(
  p_request_id uuid, p_starts_at timestamptz, p_kind text, p_customer_name text,
  p_email text, p_phone text, p_vehicle text, p_vehicle_id uuid
) returns timestamptz
language plpgsql security invoker set search_path = ''
as $$
declare
  v_name text := btrim(p_customer_name);
  v_email text := btrim(p_email);
  v_phone text := btrim(p_phone);
  v_title text := case when p_kind = 'vehicle_viewing' then btrim(coalesce(p_vehicle, '')) else '' end;
  v_vehicle_id uuid;
  v_day date := (p_starts_at at time zone 'Europe/Berlin')::date;
  v_existing workshop_private.appointments%rowtype;
begin
  if p_request_id is null or p_starts_at is null or not isfinite(p_starts_at)
    or p_kind is null or p_kind not in ('repair_inspection', 'vehicle_viewing')
    or v_name is null or char_length(v_name) not between 2 and 100
    or v_email is null or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or v_phone is null or char_length(v_phone) > 40 or v_phone !~ '^[+0-9() /.-]+$'
    or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 6 and 20
    or (p_kind = 'vehicle_viewing' and p_vehicle_id is null and char_length(v_title) not between 1 and 120) then
    raise exception 'Bitte prüfen Sie Terminart und Kontaktdaten.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(827341, 1);
  select * into v_existing from workshop_private.appointments where id = p_request_id;
  if found then
    -- Compare with the booked snapshot even if the listing has since been removed.
    if v_existing.source = 'online' and v_existing.cancelled_at is null
      and v_existing.starts_at = p_starts_at and v_existing.kind = p_kind
      and v_existing.customer_name = v_name and v_existing.email = v_email and v_existing.phone = v_phone
      and ((p_vehicle_id is not null and v_existing.vehicle_id = p_vehicle_id)
        or (p_vehicle_id is null and v_existing.vehicle = v_title)) then
      return v_existing.starts_at;
    end if;
    raise exception 'Diese Buchung ist nicht mehr verfügbar.' using errcode = 'P0002';
  end if;

  if p_kind = 'vehicle_viewing' then
    begin
      -- Older clients send a title. Accept it only when it identifies a single active listing.
      select id, title into strict v_vehicle_id, v_title from workshop_private.vehicles
        where published and not removed
          and (id = p_vehicle_id or (p_vehicle_id is null and title = v_title))
        for share;
    exception
      when no_data_found then
        raise exception 'Dieses Fahrzeug wird nicht mehr angeboten.' using errcode = 'P0002';
      when too_many_rows then
        raise exception 'Bitte buchen Sie direkt über das gewünschte Inserat.' using errcode = '22023';
    end;
  end if;

  if not exists (select 1 from public.available_workshop_slots(v_day, v_day + 1) s where s.starts_at = p_starts_at) then
    raise exception 'Dieser Termin ist nicht mehr frei.' using errcode = 'P0002';
  end if;
  insert into workshop_private.appointments
    (id, starts_at, ends_at, kind, source, customer_name, email, phone, vehicle, vehicle_id)
  values
    (p_request_id, p_starts_at, p_starts_at + interval '30 minutes', p_kind, 'online', v_name, v_email, v_phone, v_title, v_vehicle_id);
  return p_starts_at;
exception
  when exclusion_violation or unique_violation then
    raise exception 'Dieser Termin ist nicht mehr frei.' using errcode = 'P0002';
end;
$$;
revoke all on function workshop_private.confirm_online_booking(uuid, timestamptz, text, text, text, text, text, uuid)
from public, anon, authenticated;

create or replace function public.book_workshop_slot(
  p_request_id uuid, p_starts_at timestamptz, p_kind text, p_customer_name text,
  p_email text, p_phone text, p_vehicle text
) returns timestamptz language sql security definer set search_path = ''
as $$
  select workshop_private.confirm_online_booking(p_request_id, p_starts_at, p_kind, p_customer_name,
    p_email, p_phone, p_vehicle, null);
$$;

create or replace function public.book_vehicle_viewing(p_request_id uuid, p_starts_at timestamptz,
  p_vehicle_id uuid, p_customer_name text, p_email text, p_phone text) returns timestamptz
language sql security definer set search_path = ''
as $$
  select workshop_private.confirm_online_booking(p_request_id, p_starts_at, 'vehicle_viewing', p_customer_name,
    p_email, p_phone, null, p_vehicle_id);
$$;
