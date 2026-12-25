-- =====================================================================
-- 0001_foundation.sql
-- الأساس: الأدوار، الملفات الشخصية، الإعدادات، سجل التدقيق.
-- آمن للتشغيل أكثر من مرة. نفّذه في Supabase > SQL Editor على مشروع جديد.
-- =====================================================================

-- ---------- 1) الأنواع ----------
do $$
begin
  create type public.app_role as enum ('customer', 'driver', 'store_manager', 'admin', 'super_admin');
exception when duplicate_object then null;
end $$;

-- ---------- 2) دوال عامة ----------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- توحيد الرقم إلى الصيغة المحلية: 963991517366 -> 0991517366
create or replace function public.normalize_phone(p text) returns text
language sql immutable as $$
  with s as (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d)
  select case
           when d like '00963%' then '0' || substr(d, 6)
           when d like '963%'   then '0' || substr(d, 4)
           when d like '00%'    then substr(d, 3)
           else d
         end
  from s
$$;

-- ---------- 3) الجداول ----------
create table if not exists public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  phone                text not null unique,
  full_name            text not null default '',
  blocked              boolean not null default false,
  must_change_password boolean not null default false,
  phone_verified       boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint profiles_phone_format check (phone ~ '^[0-9]{9,15}$')
);

create table if not exists public.user_roles (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       public.app_role not null,
  granted_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
create index if not exists user_roles_role_idx on public.user_roles (role);

-- مستوى الظهور: public (للجميع) | authenticated (للمسجّلين) | admin (للإدارة فقط)
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  audience   text not null default 'admin' check (audience in ('public', 'authenticated', 'admin')),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id         bigint generated always as identity primary key,
  actor      uuid references public.profiles (id) on delete set null,
  action     text not null,
  entity     text not null,
  entity_id  text,
  meta       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
drop trigger if exists app_settings_updated_at on public.app_settings;
create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

-- ---------- 4) دوال الصلاحيات ----------
create or replace function public.has_role(_user uuid, _role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user and role = _role)
$$;

create or replace function public.is_admin(_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user and role in ('admin', 'super_admin'))
$$;

create or replace function public.is_super_admin(_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user and role = 'super_admin')
$$;

-- سجل التدقيق: للاستدعاء من الدوال الأخرى فقط (لا من المتصفح)
create or replace function public.audit_write(_action text, _entity text, _entity_id text, _meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), _action, _entity, _entity_id, coalesce(_meta, '{}'::jsonb))
$$;
revoke all on function public.audit_write(text, text, text, jsonb) from public, anon, authenticated;

-- ---------- 5) إنشاء الملف الشخصي تلقائياً عند التسجيل ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := public.normalize_phone(coalesce(new.raw_user_meta_data ->> 'phone', new.phone, ''));
  v_name  text := left(trim(coalesce(new.raw_user_meta_data ->> 'name', '')), 80);
begin
  insert into public.profiles (id, phone, full_name) values (new.id, v_phone, v_name);
  insert into public.user_roles (user_id, role) values (new.id, 'customer');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 6) إدارة الأدوار (دالة محمية، لا كتابة مباشرة على الجدول) ----------
create or replace function public.admin_set_role(_target uuid, _role public.app_role, _grant boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if _role = 'super_admin' then
    raise exception 'SUPER_ADMIN_IS_MANUAL' using errcode = '42501';
  end if;
  if _role = 'admin' and not public.is_super_admin() then
    raise exception 'SUPER_ADMIN_ONLY' using errcode = '42501';
  end if;
  if public.is_super_admin(_target) and not public.is_super_admin() then
    raise exception 'SUPER_ADMIN_PROTECTED' using errcode = '42501';
  end if;

  if _grant then
    insert into public.user_roles (user_id, role, granted_by) values (_target, _role, auth.uid())
    on conflict (user_id, role) do nothing;
  else
    delete from public.user_roles where user_id = _target and role = _role;
  end if;

  perform public.audit_write(case when _grant then 'role.grant' else 'role.revoke' end,
                             'user', _target::text, jsonb_build_object('role', _role));
end $$;
revoke all on function public.admin_set_role(uuid, public.app_role, boolean) from public, anon;
grant execute on function public.admin_set_role(uuid, public.app_role, boolean) to authenticated;

-- ---------- 7) سياسات الأمان (RLS) ----------
alter table public.profiles     enable row level security;
alter table public.user_roles   enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_log    enable row level security;

-- profiles: يقرأ المستخدم ملفه، والإدارة تقرأ الجميع. التعديل المباشر للاسم فقط.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (full_name) on public.profiles to authenticated;

-- user_roles: قراءة فقط (الكتابة عبر admin_set_role)
drop policy if exists user_roles_select on public.user_roles;
create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.user_roles from anon, authenticated;

-- app_settings: القراءة حسب مستوى الظهور، والكتابة للمدير العام فقط
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to anon, authenticated
  using (
    audience = 'public'
    or (audience = 'authenticated' and auth.uid() is not null)
    or public.is_admin()
  );

drop policy if exists app_settings_write on public.app_settings;
create policy app_settings_write on public.app_settings for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- audit_log: قراءة للإدارة فقط، ولا كتابة مباشرة
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_admin());
revoke insert, update, delete on public.audit_log from anon, authenticated;

-- ---------- 8) إعدادات مبدئية (يمكن تعديلها لاحقاً من لوحة الإدارة) ----------
insert into public.app_settings (key, value, audience) values
  ('delivery_fee',     '40'::jsonb,                                              'authenticated'),
  ('display_currency', '"TRY"'::jsonb,                                           'public'),
  ('exchange_rates',   '{}'::jsonb,                                              'public'),
  ('service_area',     '{"lat": 36.4867, "lng": 37.045, "km": 15}'::jsonb,       'public'),
  ('contact_whatsapp', '""'::jsonb,                                              'public'),
  ('shamcash',         '{"enabled": true, "code": "bfa0bcf1dd18aa6ba87849c9c887099f", "qr_url": null}'::jsonb, 'authenticated')
on conflict (key) do nothing;

-- ---------- 9) تعيين المدير العام الأول (يدوياً، مرة واحدة) ----------
-- سجّل حساباً من التطبيق برقمك أولاً، ثم نفّذ هذا السطر بعد تعديل الرقم:
--
-- insert into public.user_roles (user_id, role)
-- select id, 'super_admin' from public.profiles where phone = '0991517366'
-- on conflict do nothing;
