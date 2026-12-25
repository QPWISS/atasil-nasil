-- 0004: الأقسام والمتاجر والمنتجات والطلبات (+ دوال الإدارة)
-- يعتمد على: 0002 (customer_addresses, distance_m) و 0003 و 0001 (profiles, user_roles, app_settings)

-- ============ الجداول ============
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  description text,
  phone text,
  delivery_fee numeric(10,2) not null default 0 check (delivery_fee >= 0),
  min_order numeric(10,2) not null default 0 check (min_order >= 0),
  is_open boolean not null default true,
  is_active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.store_staff (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  description text,
  price numeric(10,2) not null check (price >= 0),
  is_available boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists products_store_idx on public.products (store_id);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no bigint generated always as identity,
  customer_id uuid not null references public.profiles(id),
  store_id uuid not null references public.stores(id),
  driver_id uuid references public.profiles(id),
  status text not null default 'pending'
    check (status in ('pending','accepted','preparing','ready','on_the_way','delivered','cancelled','rejected')),
  customer_name text not null default '',
  customer_phone text not null default '',
  lat double precision not null,
  lng double precision not null,
  address_details text,
  address_source text not null check (address_source in ('gps','manual')),
  items_total numeric(10,2) not null,
  delivery_fee numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  payment_method text not null default 'cash' check (payment_method in ('cash')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid')),
  notes text,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_customer_idx on public.orders (customer_id, created_at desc);
create index if not exists orders_store_idx on public.orders (store_id, status);
create index if not exists orders_status_idx on public.orders (status);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  price numeric(10,2) not null,
  qty int not null check (qty > 0)
);
create index if not exists order_items_order_idx on public.order_items (order_id);

create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  by_user uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id);

-- ============ دوال مساعدة (تُستخدم داخل سياسات RLS) ============
create or replace function public.auth_has_role(p_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = p_role);
$$;

create or replace function public.auth_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and role in ('admin'::public.app_role, 'super_admin'::public.app_role)
  );
$$;

create or replace function public.auth_is_staff_of(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.store_staff where store_id = p_store and user_id = auth.uid());
$$;

create or replace function public.in_service_area(p_lat double precision, p_lng double precision)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare area jsonb;
begin
  select value into area from public.app_settings where key = 'service_area';
  if area is null then return false; end if;
  return public.distance_m(p_lat, p_lng, (area->>'lat')::double precision, (area->>'lng')::double precision)
         <= (area->>'radius_km')::double precision * 1000;
end;
$$;

-- ============ الصلاحيات و RLS ============
revoke all on public.categories, public.stores, public.store_staff, public.products,
              public.orders, public.order_items, public.order_events from anon, authenticated;

grant select on public.categories, public.stores, public.products to anon, authenticated;
grant insert, update, delete on public.categories, public.stores, public.products to authenticated;
grant select, insert, update, delete on public.store_staff to authenticated;
grant select on public.orders, public.order_items, public.order_events to authenticated;

alter table public.categories enable row level security;
alter table public.stores enable row level security;
alter table public.store_staff enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;

-- categories
drop policy if exists categories_read on public.categories;
create policy categories_read on public.categories for select to anon, authenticated
  using (is_active or public.auth_is_admin());
drop policy if exists categories_admin_write on public.categories;
create policy categories_admin_write on public.categories for all to authenticated
  using (public.auth_is_admin()) with check (public.auth_is_admin());

-- stores
drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select to anon, authenticated
  using (is_active or public.auth_is_admin() or public.auth_is_staff_of(id));
drop policy if exists stores_admin_write on public.stores;
create policy stores_admin_write on public.stores for all to authenticated
  using (public.auth_is_admin()) with check (public.auth_is_admin());

-- store_staff
drop policy if exists store_staff_read on public.store_staff;
create policy store_staff_read on public.store_staff for select to authenticated
  using (user_id = auth.uid() or public.auth_is_admin());
drop policy if exists store_staff_admin_write on public.store_staff;
create policy store_staff_admin_write on public.store_staff for all to authenticated
  using (public.auth_is_admin()) with check (public.auth_is_admin());

-- products
drop policy if exists products_read on public.products;
create policy products_read on public.products for select to anon, authenticated
  using (is_available or public.auth_is_admin() or public.auth_is_staff_of(store_id));
drop policy if exists products_staff_write on public.products;
create policy products_staff_write on public.products for all to authenticated
  using (public.auth_is_admin() or public.auth_is_staff_of(store_id))
  with check (public.auth_is_admin() or public.auth_is_staff_of(store_id));

-- orders (قراءة فقط من الواجهة؛ كل التعديلات عبر الدوال)
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select to authenticated
  using (
    customer_id = auth.uid()
    or public.auth_is_admin()
    or public.auth_is_staff_of(store_id)
    or (public.auth_has_role('driver')
        and (driver_id = auth.uid() or (status = 'ready' and driver_id is null)))
  );

drop policy if exists order_items_read on public.order_items;
create policy order_items_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

drop policy if exists order_events_read on public.order_events;
create policy order_events_read on public.order_events for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

-- ============ إنشاء الطلب (الأسعار والمجاميع تُحسب بالسيرفر) ============
create or replace function public.place_order(
  p_store uuid, p_address uuid, p_items jsonb, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_store public.stores%rowtype;
  v_addr public.customer_addresses%rowtype;
  v_product public.products%rowtype;
  v_item jsonb;
  v_qty int;
  v_count int;
  v_order uuid;
  v_items_total numeric(10,2) := 0;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.blocked then raise exception 'account_blocked'; end if;

  select * into v_store from public.stores where id = p_store and is_active;
  if not found then raise exception 'store_not_found'; end if;
  if not v_store.is_open then raise exception 'store_closed'; end if;

  select * into v_addr from public.customer_addresses where id = p_address and customer_id = v_uid;
  if not found then raise exception 'address_required'; end if;
  if not public.in_service_area(v_addr.lat, v_addr.lng) then raise exception 'out_of_service_area'; end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_cart';
  end if;
  if jsonb_array_length(p_items) > 40 then raise exception 'cart_too_large'; end if;

  select count(*) into v_count from public.orders where customer_id = v_uid and status = 'pending';
  if v_count >= 3 then raise exception 'too_many_pending'; end if;

  select count(*) into v_count from public.order_events
   where by_user = v_uid and status = 'cancelled' and created_at > now() - interval '24 hours';
  if v_count >= 3 then raise exception 'too_many_cancelled'; end if;

  insert into public.orders (
    customer_id, store_id, customer_name, customer_phone, lat, lng,
    address_details, address_source, items_total, delivery_fee, total, notes
  ) values (
    v_uid, p_store, coalesce(v_profile.full_name, ''), coalesce(v_profile.phone, ''),
    v_addr.lat, v_addr.lng, v_addr.details, v_addr.source,
    0, v_store.delivery_fee, 0,
    nullif(left(trim(coalesce(p_notes, '')), 300), '')
  ) returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'qty')::int, 0);
    if v_qty < 1 or v_qty > 50 then raise exception 'invalid_quantity'; end if;
    select * into v_product from public.products
     where id = (v_item->>'product_id')::uuid and store_id = p_store and is_available;
    if not found then raise exception 'product_unavailable'; end if;
    insert into public.order_items (order_id, product_id, name, price, qty)
    values (v_order, v_product.id, v_product.name, v_product.price, v_qty);
    v_items_total := v_items_total + v_product.price * v_qty;
  end loop;

  if v_items_total < v_store.min_order then raise exception 'below_min_order'; end if;

  update public.orders
     set items_total = v_items_total, total = v_items_total + v_store.delivery_fee
   where id = v_order;
  insert into public.order_events (order_id, status, by_user) values (v_order, 'pending', v_uid);
  return v_order;
end;
$$;

-- ============ تغيير حالة الطلب (مصفوفة صلاحيات) ============
create or replace function public.set_order_status(
  p_order uuid, p_status text, p_reason text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
  v_admin boolean;
  v_staff boolean;
  v_driver boolean;
  v_ok boolean := false;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from public.profiles where id = v_uid and blocked) then
    raise exception 'account_blocked';
  end if;
  if p_status not in ('pending','accepted','preparing','ready','on_the_way','delivered','cancelled','rejected') then
    raise exception 'not_allowed';
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'order_not_found'; end if;

  v_admin := public.auth_is_admin();
  v_staff := public.auth_is_staff_of(o.store_id);
  v_driver := public.auth_has_role('driver');

  if v_admin then
    v_ok := true;
  elsif o.customer_id = v_uid and o.status = 'pending' and p_status = 'cancelled' then
    v_ok := true;
  elsif v_staff and (
       (o.status = 'pending'   and p_status in ('accepted','rejected'))
    or (o.status = 'accepted'  and p_status in ('preparing','ready','cancelled'))
    or (o.status = 'preparing' and p_status in ('ready','cancelled'))
  ) then
    v_ok := true;
  elsif v_driver and o.status = 'ready' and o.driver_id is null and p_status = 'on_the_way' then
    v_ok := true;
  elsif v_driver and o.status = 'on_the_way' and o.driver_id = v_uid and p_status = 'delivered' then
    v_ok := true;
  end if;
  if not v_ok then raise exception 'not_allowed'; end if;

  update public.orders set
    status = p_status,
    driver_id = case when p_status = 'on_the_way' and v_driver then coalesce(driver_id, v_uid) else driver_id end,
    payment_status = case when p_status = 'delivered' then 'paid' else payment_status end,
    cancel_reason = case when p_status in ('cancelled','rejected')
                         then nullif(left(trim(coalesce(p_reason, '')), 200), '') else cancel_reason end,
    updated_at = now()
  where id = p_order;

  insert into public.order_events (order_id, status, by_user, note)
  values (p_order, p_status, v_uid, nullif(left(trim(coalesce(p_reason, '')), 200), ''));
end;
$$;

-- فتح/إغلاق المتجر (لطاقم المتجر أو الإدارة)
create or replace function public.set_store_open(p_store uuid, p_open boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.auth_is_admin() or public.auth_is_staff_of(p_store)) then
    raise exception 'not_allowed';
  end if;
  update public.stores set is_open = p_open where id = p_store;
end;
$$;

-- ============ دوال الإدارة ============
create or replace function public.admin_find_user(p_phone text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_phone text; r jsonb;
begin
  if not public.auth_is_admin() then raise exception 'not_allowed'; end if;
  v_phone := public.normalize_phone(p_phone);
  select jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'phone', p.phone, 'blocked', p.blocked,
    'roles', coalesce((select jsonb_agg(ur.role::text) from public.user_roles ur where ur.user_id = p.id), '[]'::jsonb)
  ) into r from public.profiles p where p.phone = v_phone;
  return r;
end;
$$;

create or replace function public.admin_set_role(p_phone text, p_role public.app_role, p_grant boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_target uuid;
begin
  if not public.auth_is_admin() then raise exception 'not_allowed'; end if;
  if p_role in ('admin'::public.app_role, 'super_admin'::public.app_role)
     and not public.auth_has_role('super_admin') then
    raise exception 'not_allowed';
  end if;
  if p_role = 'customer'::public.app_role and not p_grant then raise exception 'not_allowed'; end if;

  select id into v_target from public.profiles where phone = public.normalize_phone(p_phone);
  if v_target is null then raise exception 'user_not_found'; end if;
  if p_role = 'super_admin'::public.app_role and not p_grant and v_target = v_uid then
    raise exception 'not_allowed';
  end if;

  if p_grant then
    insert into public.user_roles (user_id, role, granted_by)
    select v_target, p_role, v_uid
    where not exists (select 1 from public.user_roles where user_id = v_target and role = p_role);
  else
    delete from public.user_roles where user_id = v_target and role = p_role;
  end if;
end;
$$;

create or replace function public.admin_set_blocked(p_phone text, p_blocked boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_target uuid;
begin
  if not public.auth_is_admin() then raise exception 'not_allowed'; end if;
  select id into v_target from public.profiles where phone = public.normalize_phone(p_phone);
  if v_target is null then raise exception 'user_not_found'; end if;
  if v_target = auth.uid() then raise exception 'not_allowed'; end if;
  if exists (select 1 from public.user_roles where user_id = v_target and role = 'super_admin'::public.app_role)
     and not public.auth_has_role('super_admin') then
    raise exception 'not_allowed';
  end if;
  update public.profiles set blocked = p_blocked where id = v_target;
end;
$$;

create or replace function public.admin_set_store_staff(p_store uuid, p_phone text, p_add boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_target uuid;
begin
  if not public.auth_is_admin() then raise exception 'not_allowed'; end if;
  select id into v_target from public.profiles where phone = public.normalize_phone(p_phone);
  if v_target is null then raise exception 'user_not_found'; end if;
  if p_add then
    insert into public.store_staff (store_id, user_id) values (p_store, v_target) on conflict do nothing;
    insert into public.user_roles (user_id, role, granted_by)
    select v_target, 'store_manager'::public.app_role, auth.uid()
    where not exists (select 1 from public.user_roles where user_id = v_target and role = 'store_manager'::public.app_role);
  else
    delete from public.store_staff where store_id = p_store and user_id = v_target;
  end if;
end;
$$;

-- منع الاستدعاء من غير المسجّلين
revoke all on function public.place_order(uuid, uuid, jsonb, text) from public, anon;
revoke all on function public.set_order_status(uuid, text, text) from public, anon;
revoke all on function public.set_store_open(uuid, boolean) from public, anon;
revoke all on function public.admin_find_user(text) from public, anon;
revoke all on function public.admin_set_role(text, public.app_role, boolean) from public, anon;
revoke all on function public.admin_set_blocked(text, boolean) from public, anon;
revoke all on function public.admin_set_store_staff(uuid, text, boolean) from public, anon;
grant execute on function public.place_order(uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.set_order_status(uuid, text, text) to authenticated;
grant execute on function public.set_store_open(uuid, boolean) to authenticated;
grant execute on function public.admin_find_user(text) to authenticated;
grant execute on function public.admin_set_role(text, public.app_role, boolean) to authenticated;
grant execute on function public.admin_set_blocked(text, boolean) to authenticated;
grant execute on function public.admin_set_store_staff(uuid, text, boolean) to authenticated;

-- ============ إعدادات وبيانات تجريبية ============
insert into public.app_settings (key, value, audience)
values ('currency_label', '"$"'::jsonb, 'public')
on conflict (key) do nothing;

insert into public.categories (name, sort)
select v.name, v.sort from (values ('مطاعم', 1), ('بقالة وسوبرماركت', 2), ('صيدليات', 3)) as v(name, sort)
where not exists (select 1 from public.categories);

do $$
declare v_cat uuid; v_store uuid; v_me uuid;
begin
  if not exists (select 1 from public.stores) then
    select id into v_cat from public.categories order by sort limit 1;
    insert into public.stores (category_id, name, description, delivery_fee, min_order)
    values (v_cat, 'متجر تجريبي', 'متجر للتجربة. احذفه أو عدّله من لوحة الإدارة.', 1, 0)
    returning id into v_store;
    insert into public.products (store_id, name, description, price, sort) values
      (v_store, 'ساندويش شاورما', 'دجاج مع ثوم وخيار', 3, 1),
      (v_store, 'برغر لحم', 'مع بطاطا', 5, 2),
      (v_store, 'عصير برتقال', 'طازج', 2, 3);

    -- ربط حسابك (مدير عام) كمدير متجر وسائق للتجربة
    select id into v_me from public.profiles where phone = '0991517366';
    if v_me is not null then
      insert into public.store_staff (store_id, user_id) values (v_store, v_me) on conflict do nothing;
      insert into public.user_roles (user_id, role, granted_by)
      select v_me, r, v_me from unnest(array['store_manager','driver']::public.app_role[]) as r
      where not exists (select 1 from public.user_roles where user_id = v_me and role = r);
    end if;
  end if;
end $$;
