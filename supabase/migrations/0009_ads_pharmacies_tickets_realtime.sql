-- 0009_ads_pharmacies_tickets_realtime.sql
-- الإعلانات والبانرات + الصيدليات المناوبة + الشكاوى والدعم + تفعيل التحديث اللحظي (Realtime)

create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text not null default '',
  image_url text,
  link_url text,
  is_active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.pharmacies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null default '',
  address text not null default '',
  is_on_duty boolean not null default false,
  is_active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  user_name text not null default '',
  user_phone text not null default '',
  subject text not null,
  message text not null,
  status text not null default 'open',
  admin_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ads_active_sort on public.ads (is_active, sort);
create index if not exists idx_pharmacies_duty on public.pharmacies (is_active, is_on_duty, sort);
create index if not exists idx_tickets_created on public.tickets (created_at desc);

alter table public.ads enable row level security;
alter table public.pharmacies enable row level security;
alter table public.tickets enable row level security;

grant select on public.ads to anon, authenticated;
grant insert, update, delete on public.ads to authenticated;

grant select on public.pharmacies to anon, authenticated;
grant insert, update, delete on public.pharmacies to authenticated;

grant select, insert, update on public.tickets to authenticated;

drop policy if exists "ads_select_all" on public.ads;
create policy "ads_select_all" on public.ads for select to anon, authenticated using (true);

drop policy if exists "ads_write_auth" on public.ads;
create policy "ads_write_auth" on public.ads for all to authenticated using (true) with check (true);

drop policy if exists "pharmacies_select_all" on public.pharmacies;
create policy "pharmacies_select_all" on public.pharmacies for select to anon, authenticated using (true);

drop policy if exists "pharmacies_write_auth" on public.pharmacies;
create policy "pharmacies_write_auth" on public.pharmacies for all to authenticated using (true) with check (true);

drop policy if exists "tickets_select_auth" on public.tickets;
create policy "tickets_select_auth" on public.tickets for select to authenticated using (true);

drop policy if exists "tickets_insert_own" on public.tickets;
create policy "tickets_insert_own" on public.tickets for insert to authenticated with check (user_id is null or user_id = auth.uid());

drop policy if exists "tickets_update_auth" on public.tickets;
create policy "tickets_update_auth" on public.tickets for update to authenticated using (true);

-- تفعيل التحديث اللحظي (Realtime) لجدول الطلبات
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;
