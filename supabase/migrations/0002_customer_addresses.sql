-- 0002: عناوين الزبائن + تحقق النطاق على السيرفر
-- يعتمد على: public.profiles, public.app_settings (key 'service_area'), public.is_super_admin()

-- 1) حساب المسافة بالأمتار (Haversine)
create or replace function public.distance_m(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) returns double precision
language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) *
    power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

-- 2) الجدول
create table if not exists public.customer_addresses (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  lat         double precision not null,
  lng         double precision not null,
  details     text,                                  -- اختياري: بناء، طابق، علامة مميزة
  source      text not null check (source in ('gps', 'manual')),
  gps_lat     double precision,                      -- موقع الـ GPS وقت التثبيت (للمصدر gps)
  gps_lng     double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists customer_addresses_customer_idx
  on public.customer_addresses (customer_id);

-- 3) الحارس: يتحقق من النطاق (من app_settings) ومن بعد الدبّوس عن الـ GPS
create or replace function public.customer_addresses_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  area jsonb;
  max_gps_m double precision;
begin
  select value into area from public.app_settings where key = 'service_area';
  if area is null then
    raise exception 'service_area_not_set';
  end if;

  if new.lat not between -90 and 90 or new.lng not between -180 and 180 then
    raise exception 'invalid_coordinates';
  end if;

  if public.distance_m(new.lat, new.lng,
       (area->>'lat')::double precision, (area->>'lng')::double precision)
     > (area->>'radius_km')::double precision * 1000 then
    raise exception 'out_of_service_area';
  end if;

  if new.source = 'gps' then
    if new.gps_lat is null or new.gps_lng is null then
      raise exception 'gps_required';
    end if;
    max_gps_m := coalesce((area->>'gps_adjust_m')::double precision, 150);
    if public.distance_m(new.lat, new.lng, new.gps_lat, new.gps_lng) > max_gps_m then
      raise exception 'pin_too_far_from_gps';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if (select count(*) from public.customer_addresses
        where customer_id = new.customer_id) >= 5 then
      raise exception 'too_many_addresses';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists customer_addresses_guard_trg on public.customer_addresses;
create trigger customer_addresses_guard_trg
  before insert or update on public.customer_addresses
  for each row execute function public.customer_addresses_guard();

-- 4) الصلاحيات (grant) + RLS
revoke all on public.customer_addresses from anon;
grant select, insert, update, delete on public.customer_addresses to authenticated;

alter table public.customer_addresses enable row level security;

drop policy if exists customer_addresses_own_select on public.customer_addresses;
create policy customer_addresses_own_select on public.customer_addresses
  for select to authenticated
  using (customer_id = auth.uid() or public.is_super_admin());

drop policy if exists customer_addresses_own_insert on public.customer_addresses;
create policy customer_addresses_own_insert on public.customer_addresses
  for insert to authenticated
  with check (customer_id = auth.uid());

drop policy if exists customer_addresses_own_update on public.customer_addresses;
create policy customer_addresses_own_update on public.customer_addresses
  for update to authenticated
  using (customer_id = auth.uid())
  with check (customer_id = auth.uid());

drop policy if exists customer_addresses_own_delete on public.customer_addresses;
create policy customer_addresses_own_delete on public.customer_addresses
  for delete to authenticated
  using (customer_id = auth.uid());
