create schema workshop_private;
revoke all on schema workshop_private from public, anon, authenticated;

create table workshop_private.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table workshop_private.booking_hours (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null check (weekday between 1 and 7),
  opens_at time not null,
  closes_at time not null,
  check (opens_at < closes_at),
  check (extract(minute from opens_at) in (0, 30) and extract(second from opens_at) = 0),
  check (extract(minute from closes_at) in (0, 30) and extract(second from closes_at) = 0)
);

create table workshop_private.blocks (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default '' check (char_length(reason) <= 200),
  check (starts_at < ends_at)
);

create table workshop_private.appointments (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind text not null check (kind in ('repair_inspection', 'vehicle_viewing')),
  source text not null check (source in ('online', 'phone', 'email')),
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 40),
  vehicle text not null default '' check (char_length(vehicle) <= 120),
  notes text not null default '' check (char_length(notes) <= 500),
  cancelled_at timestamptz,
  check (ends_at = starts_at + interval '30 minutes'),
  check (source <> 'online' or (email is not null and phone is not null)),
  check (kind <> 'vehicle_viewing' or vehicle <> ''),
  exclude using gist (tstzrange(starts_at, ends_at, '[)') with &&)
    where (cancelled_at is null)
);

alter table workshop_private.admins enable row level security;
alter table workshop_private.booking_hours enable row level security;
alter table workshop_private.blocks enable row level security;
alter table workshop_private.appointments enable row level security;
revoke all on all tables in schema workshop_private from public, anon, authenticated;

create function public.is_workshop_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from workshop_private.admins where user_id = auth.uid());
$$;

create function workshop_private.require_admin() returns void
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_workshop_admin() then
    raise exception 'Kein Zugriff auf die Terminverwaltung.' using errcode = '42501';
  end if;
end;
$$;

create function workshop_private.berlin_time(p_local timestamp) returns timestamptz
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_instant timestamptz := p_local at time zone 'Europe/Berlin';
begin
  if p_local is null or not isfinite(p_local)
    or (v_instant at time zone 'Europe/Berlin') <> p_local then
    raise exception 'Diese Uhrzeit ist in der Werkstatt-Zeitzone ungültig.' using errcode = '22023';
  end if;
  return v_instant;
end;
$$;

create function public.available_workshop_slots(p_from date, p_until date)
returns table (starts_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  if p_from is null or p_until is null or not isfinite(p_from) or not isfinite(p_until)
    or p_until <= p_from or p_until - p_from > 31 then
    raise exception 'Ungültiger Kalenderzeitraum.' using errcode = '22023';
  end if;

  return query
  select distinct slot.utc_start
  from generate_series(
    greatest(p_from, v_today)::timestamp,
    least(p_until - 1, v_today + 59)::timestamp,
    interval '1 day'
  ) day(local_day)
  join workshop_private.booking_hours hours
    on hours.weekday = extract(isodow from day.local_day)
  cross join lateral generate_series(
    day.local_day::date + hours.opens_at,
    day.local_day::date + hours.closes_at - interval '30 minutes',
    interval '30 minutes'
  ) local_slot(local_start)
  cross join lateral (select local_slot.local_start at time zone 'Europe/Berlin' as utc_start) slot
  where slot.utc_start > now()
    and (slot.utc_start at time zone 'Europe/Berlin') = local_slot.local_start
    and not exists (
      select 1 from workshop_private.blocks block
      where tstzrange(block.starts_at, block.ends_at, '[)')
        && tstzrange(slot.utc_start, slot.utc_start + interval '30 minutes', '[)')
    )
    and not exists (
      select 1 from workshop_private.appointments appointment
      where appointment.cancelled_at is null
        and tstzrange(appointment.starts_at, appointment.ends_at, '[)')
          && tstzrange(slot.utc_start, slot.utc_start + interval '30 minutes', '[)')
    )
  order by 1;
end;
$$;

create function public.book_workshop_slot(
  p_request_id uuid, p_starts_at timestamptz, p_kind text, p_customer_name text,
  p_email text, p_phone text, p_vehicle text
) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_day date := (p_starts_at at time zone 'Europe/Berlin')::date;
  v_name text := btrim(p_customer_name);
  v_email text := btrim(p_email);
  v_phone text := btrim(p_phone);
  v_vehicle text := case when p_kind = 'vehicle_viewing' then btrim(coalesce(p_vehicle, '')) else '' end;
begin
  if p_request_id is null or p_starts_at is null or not isfinite(p_starts_at)
    or p_kind is null or p_kind not in ('repair_inspection', 'vehicle_viewing')
    or v_name is null or char_length(v_name) not between 2 and 100
    or v_email is null or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or v_phone is null or char_length(v_phone) > 40 or v_phone !~ '^[+0-9() /.-]+$'
    or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 6 and 20
    or char_length(v_vehicle) > 120 or (p_kind = 'vehicle_viewing' and v_vehicle = '') then
    raise exception 'Bitte prüfen Sie Terminart und Kontaktdaten.' using errcode = '22023';
  end if;

  -- All schedule writers share this lock. The exclusion constraint also protects the table.
  perform pg_advisory_xact_lock(827341, 1);
  if exists (
    select 1 from workshop_private.appointments a
    where a.id = p_request_id and a.source = 'online' and a.cancelled_at is null
      and a.starts_at = p_starts_at and a.kind = p_kind and a.customer_name = v_name
      and a.email = v_email and a.phone = v_phone and a.vehicle = v_vehicle
  ) then
    return p_starts_at;
  end if;
  if not exists (
    select 1 from public.available_workshop_slots(v_day, v_day + 1) s
    where s.starts_at = p_starts_at
  ) then
    raise exception 'Dieser Termin ist nicht mehr frei.' using errcode = 'P0002';
  end if;

  insert into workshop_private.appointments
    (id, starts_at, ends_at, kind, source, customer_name, email, phone, vehicle)
  values
    (p_request_id, p_starts_at, p_starts_at + interval '30 minutes', p_kind, 'online', v_name, v_email, v_phone, v_vehicle);
  return p_starts_at;
exception
  when exclusion_violation or unique_violation then
    raise exception 'Dieser Termin ist nicht mehr frei.' using errcode = 'P0002';
end;
$$;

create function public.workshop_admin_schedule(p_from date, p_until date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from timestamptz;
  v_until timestamptz;
begin
  perform workshop_private.require_admin();
  if p_from is null or p_until is null or not isfinite(p_from) or not isfinite(p_until)
    or p_until <= p_from or p_until - p_from > 31 then
    raise exception 'Ungültiger Kalenderzeitraum.' using errcode = '22023';
  end if;
  v_from := p_from::timestamp at time zone 'Europe/Berlin';
  v_until := p_until::timestamp at time zone 'Europe/Berlin';
  return jsonb_build_object(
    'hours', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.weekday, h.opens_at)
      from workshop_private.booking_hours h
    ), '[]'::jsonb),
    'blocks', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.starts_at) from workshop_private.blocks b
      where b.starts_at < v_until and b.ends_at > v_from
    ), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.starts_at) from workshop_private.appointments a
      where a.cancelled_at is null and a.starts_at < v_until and a.ends_at > v_from
    ), '[]'::jsonb)
  );
end;
$$;

create function public.save_workshop_hours(p_id uuid, p_weekday smallint, p_opens_at time, p_closes_at time)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform workshop_private.require_admin();
  perform pg_advisory_xact_lock(827341, 1);
  if exists (
    select 1 from workshop_private.booking_hours h
    where h.id is distinct from p_id and h.weekday = p_weekday
      and h.opens_at < p_closes_at and h.closes_at > p_opens_at
  ) then
    raise exception 'Die Buchungszeit überschneidet sich mit einem vorhandenen Zeitfenster.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into workshop_private.booking_hours (weekday, opens_at, closes_at) values (p_weekday, p_opens_at, p_closes_at);
  else
    update workshop_private.booking_hours set weekday = p_weekday, opens_at = p_opens_at, closes_at = p_closes_at where id = p_id;
    if not found then raise exception 'Die Buchungszeit wurde nicht gefunden.' using errcode = 'P0002'; end if;
  end if;
end;
$$;

create function public.save_workshop_block(
  p_id uuid, p_local_start timestamp, p_local_end timestamp, p_reason text, p_confirm_conflicts boolean
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_conflicts integer;
begin
  perform workshop_private.require_admin();
  v_start := workshop_private.berlin_time(p_local_start);
  v_end := workshop_private.berlin_time(p_local_end);
  if v_end <= v_start then
    raise exception 'Das Ende der Sperre muss nach dem Beginn liegen.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(827341, 1);
  select count(*) into v_conflicts from workshop_private.appointments a
    where a.cancelled_at is null and a.starts_at < v_end and a.ends_at > v_start;
  if v_conflicts > 0 and p_confirm_conflicts is not true then
    return jsonb_build_object('saved', false, 'conflicts', v_conflicts);
  end if;
  if p_id is null then
    insert into workshop_private.blocks (starts_at, ends_at, reason)
    values (v_start, v_end, btrim(coalesce(p_reason, '')));
  else
    update workshop_private.blocks set starts_at = v_start, ends_at = v_end,
      reason = btrim(coalesce(p_reason, '')) where id = p_id;
    if not found then raise exception 'Die Sperre wurde nicht gefunden.' using errcode = 'P0002'; end if;
  end if;
  return jsonb_build_object('saved', true, 'conflicts', v_conflicts);
end;
$$;

create function public.remove_workshop_schedule_entry(p_type text, p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform workshop_private.require_admin();
  perform pg_advisory_xact_lock(827341, 1);
  case p_type
    when 'hours' then delete from workshop_private.booking_hours where id = p_id;
    when 'block' then delete from workshop_private.blocks where id = p_id;
    when 'appointment' then
      update workshop_private.appointments set cancelled_at = now() where id = p_id and cancelled_at is null;
    else raise exception 'Unbekannter Kalendereintrag.' using errcode = '22023';
  end case;
end;
$$;

create function public.save_workshop_appointment(
  p_id uuid, p_local_start timestamp, p_kind text, p_source text, p_customer_name text,
  p_email text, p_phone text, p_vehicle text, p_notes text
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_existing workshop_private.appointments%rowtype;
  v_vehicle text := case when p_kind = 'vehicle_viewing' then btrim(coalesce(p_vehicle, '')) else '' end;
begin
  perform workshop_private.require_admin();
  v_start := workshop_private.berlin_time(p_local_start);
  v_end := v_start + interval '30 minutes';
  perform pg_advisory_xact_lock(827341, 1);
  if p_id is not null then
    select a.* into v_existing from workshop_private.appointments a where a.id = p_id and a.cancelled_at is null;
    if not found then raise exception 'Der Termin wurde nicht gefunden.' using errcode = 'P0002'; end if;
  elsif p_source is null or p_source not in ('phone', 'email') then
    raise exception 'Bitte wählen Sie Telefon oder E-Mail.' using errcode = '22023';
  end if;
  if v_existing.starts_at is distinct from v_start then
    if v_start <= now() or extract(minute from p_local_start) not in (0, 30) or extract(second from p_local_start) <> 0 then
      raise exception 'Bitte wählen Sie eine zukünftige volle oder halbe Stunde.' using errcode = '22023';
    end if;
    if exists (
      select 1 from workshop_private.blocks b where b.starts_at < v_end and b.ends_at > v_start
    ) then
      raise exception 'Der Zeitraum ist gesperrt.' using errcode = 'P0002';
    end if;
  end if;
  if p_id is null then
    insert into workshop_private.appointments
      (starts_at, ends_at, kind, source, customer_name, email, phone, vehicle, notes)
    values
      (v_start, v_end, p_kind, p_source, btrim(p_customer_name), nullif(btrim(p_email), ''),
       nullif(btrim(p_phone), ''), v_vehicle, btrim(coalesce(p_notes, '')));
  else
    update workshop_private.appointments set starts_at = v_start, ends_at = v_end,
      kind = p_kind, customer_name = btrim(p_customer_name), email = nullif(btrim(p_email), ''),
      phone = nullif(btrim(p_phone), ''), vehicle = v_vehicle, notes = btrim(coalesce(p_notes, ''))
      where id = p_id;
  end if;
exception
  when exclusion_violation then raise exception 'Dieser Zeitraum ist bereits belegt.' using errcode = 'P0002';
end;
$$;

revoke execute on all functions in schema workshop_private from public, anon, authenticated;
revoke execute on function public.is_workshop_admin(),
  public.available_workshop_slots(date, date),
  public.book_workshop_slot(uuid, timestamptz, text, text, text, text, text),
  public.workshop_admin_schedule(date, date),
  public.save_workshop_hours(uuid, smallint, time, time),
  public.save_workshop_block(uuid, timestamp, timestamp, text, boolean),
  public.remove_workshop_schedule_entry(text, uuid),
  public.save_workshop_appointment(uuid, timestamp, text, text, text, text, text, text, text)
from public, anon, authenticated;
grant execute on function public.available_workshop_slots(date, date),
  public.book_workshop_slot(uuid, timestamptz, text, text, text, text, text) to anon, authenticated;
grant execute on function public.is_workshop_admin(),
  public.workshop_admin_schedule(date, date),
  public.save_workshop_hours(uuid, smallint, time, time),
  public.save_workshop_block(uuid, timestamp, timestamp, text, boolean),
  public.remove_workshop_schedule_entry(text, uuid),
  public.save_workshop_appointment(uuid, timestamp, text, text, text, text, text, text, text)
to authenticated;

