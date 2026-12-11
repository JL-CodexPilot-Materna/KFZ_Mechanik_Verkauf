create table workshop_private.vehicles (
  id uuid primary key,
  revision integer not null default 1,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  price numeric(10,2) not null check (price >= 0 and price <> 'NaN'),
  first_registration date not null check (isfinite(first_registration)),
  mileage integer not null check (mileage >= 0),
  power_kw integer not null check (power_kw > 0),
  fuel text not null check (char_length(btrim(fuel)) between 1 and 60),
  transmission text not null check (char_length(btrim(transmission)) between 1 and 60),
  description text not null check (char_length(btrim(description)) between 1 and 5000),
  published boolean not null,
  removed boolean not null default false,
  cover text,
  photos text[] not null default '{}',
  created_at timestamptz not null default now(),
  check (cardinality(photos) between 0 and 8),
  check ((cover is null) = (cardinality(photos) = 0)),
  check (not published or (not removed and cover is not null))
);
alter table workshop_private.vehicles enable row level security;
revoke all on workshop_private.vehicles from public, anon, authenticated;

alter table workshop_private.appointments add column vehicle_id uuid references workshop_private.vehicles(id);

-- A manual change of vehicle replaces the original association. Rescheduling keeps it.
create function workshop_private.clear_changed_vehicle() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.vehicle is distinct from old.vehicle or new.kind <> 'vehicle_viewing' then
    new.vehicle_id := null;
  end if;
  return new;
end;
$$;
create trigger clear_changed_vehicle before update of vehicle, kind on workshop_private.appointments
for each row execute function workshop_private.clear_changed_vehicle();

create function public.workshop_vehicles(p_manage boolean default false)
returns table (id uuid, revision integer, title text, price numeric, first_registration date,
  mileage integer, power_kw integer, fuel text, transmission text, published boolean, cover text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_manage then perform workshop_private.require_admin(); end if;
  return query select v.id, v.revision, v.title, v.price, v.first_registration, v.mileage,
    v.power_kw, v.fuel, v.transmission, v.published, v.cover
    from workshop_private.vehicles v where not v.removed and (v.published or p_manage)
    order by v.created_at desc, v.id;
end;
$$;

create function public.workshop_vehicle(p_id uuid, p_manage boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_manage then perform workshop_private.require_admin(); end if;
  select to_jsonb(v) - 'removed' - 'created_at' into v_result from workshop_private.vehicles v
    where v.id = p_id and not v.removed and (v.published or p_manage);
  return v_result;
end;
$$;

create function workshop_private.check_vehicle_jpeg(p_image text, p_limit integer) returns void
language plpgsql set search_path = '' as $$
declare
  v_data bytea;
begin
  if p_image is null or length(p_image) > p_limit or left(p_image, 4) <> '/9j/' then
    raise exception 'Bitte verwenden Sie ein gültiges Fahrzeugfoto.' using errcode = '22023';
  end if;
  v_data := decode(p_image, 'base64');
  if right(encode(substring(v_data from greatest(octet_length(v_data) - 1, 1)), 'hex'), 4) <> 'ffd9' then
    raise exception 'Das Fahrzeugfoto ist unvollständig.' using errcode = '22023';
  end if;
end;
$$;

create function public.save_workshop_vehicle(
  p_id uuid, p_revision integer, p_title text, p_price numeric, p_first_registration date,
  p_mileage integer, p_power_kw integer, p_fuel text, p_transmission text, p_description text,
  p_published boolean, p_cover text, p_photos text[]
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_photo text;
begin
  perform workshop_private.require_admin();
  if p_photos is not null then
    if cardinality(p_photos) > 8 then
      raise exception 'Bitte wählen Sie höchstens acht Fotos.' using errcode = '22023';
    end if;
    if cardinality(p_photos) > 0 then perform workshop_private.check_vehicle_jpeg(p_cover, 160000); end if;
    foreach v_photo in array p_photos loop
      perform workshop_private.check_vehicle_jpeg(v_photo, 1000000);
    end loop;
  end if;
  if p_revision = 0 then
    insert into workshop_private.vehicles
      (id, title, price, first_registration, mileage, power_kw, fuel, transmission, description, published, cover, photos)
    values (p_id, btrim(p_title), p_price, p_first_registration, p_mileage, p_power_kw, btrim(p_fuel),
      btrim(p_transmission), btrim(p_description), p_published, p_cover, coalesce(p_photos, '{}'));
  else
    update workshop_private.vehicles set title = btrim(p_title), price = p_price, first_registration = p_first_registration,
      mileage = p_mileage, power_kw = p_power_kw, fuel = btrim(p_fuel), transmission = btrim(p_transmission),
      description = btrim(p_description), published = p_published, revision = revision + 1,
      cover = case when p_photos is null then cover else p_cover end, photos = coalesce(p_photos, photos)
      where id = p_id and revision = p_revision and not removed;
    if not found then
      raise exception 'Das Inserat hat sich geändert. Bitte öffnen Sie es erneut.' using errcode = 'P0002';
    end if;
  end if;
exception
  when check_violation or not_null_violation or numeric_value_out_of_range then
    raise exception 'Bitte prüfen Sie die Fahrzeugdaten. Ein öffentliches Inserat braucht ein Foto.' using errcode = '22023';
  when unique_violation then
    raise exception 'Dieses Inserat existiert bereits. Bitte laden Sie die Übersicht neu.' using errcode = '22023';
end;
$$;

create function public.remove_workshop_vehicle(p_id uuid, p_revision integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform workshop_private.require_admin();
  -- Keep the identity for appointments and booking retries, release the image data.
  update workshop_private.vehicles set removed = true, published = false, photos = '{}', cover = null,
    revision = revision + 1 where id = p_id and revision = p_revision and not removed;
  if not found then raise exception 'Das Inserat hat sich geändert. Bitte laden Sie die Übersicht neu.' using errcode = 'P0002'; end if;
end;
$$;

create function public.book_vehicle_viewing(p_request_id uuid, p_starts_at timestamptz,
  p_vehicle_id uuid, p_customer_name text, p_email text, p_phone text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
  v_existing workshop_private.appointments%rowtype;
begin
  perform pg_advisory_xact_lock(827341, 1);
  select * into v_existing from workshop_private.appointments where id = p_request_id;
  if found then
    if v_existing.vehicle_id is distinct from p_vehicle_id or v_existing.vehicle_id is null
      or v_existing.cancelled_at is not null then
      raise exception 'Diese Buchung ist nicht mehr verfügbar.' using errcode = 'P0002';
    end if;
    v_title := v_existing.vehicle;
  else
    select title into v_title from workshop_private.vehicles
      where id = p_vehicle_id and published and not removed for share;
    if not found then raise exception 'Dieses Fahrzeug wird nicht mehr angeboten.' using errcode = 'P0002'; end if;
  end if;
  perform public.book_workshop_slot(p_request_id, p_starts_at, 'vehicle_viewing', p_customer_name, p_email, p_phone, v_title);
  update workshop_private.appointments set vehicle_id = p_vehicle_id where id = p_request_id and vehicle_id is null;
  return p_starts_at;
end;
$$;

revoke execute on function workshop_private.clear_changed_vehicle(), workshop_private.check_vehicle_jpeg(text, integer),
  public.workshop_vehicles(boolean), public.workshop_vehicle(uuid, boolean),
  public.save_workshop_vehicle(uuid, integer, text, numeric, date, integer, integer, text, text, text, boolean, text, text[]),
  public.remove_workshop_vehicle(uuid, integer), public.book_vehicle_viewing(uuid, timestamptz, uuid, text, text, text)
from public, anon, authenticated;
grant execute on function public.workshop_vehicles(boolean), public.workshop_vehicle(uuid, boolean),
  public.book_vehicle_viewing(uuid, timestamptz, uuid, text, text, text) to anon, authenticated;
grant execute on function public.save_workshop_vehicle(uuid, integer, text, numeric, date, integer, integer, text, text, text, boolean, text, text[]),
  public.remove_workshop_vehicle(uuid, integer) to authenticated;
