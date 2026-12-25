-- 0008_driver_shifts_wallet.sql
-- نظام ورديات السائقين + محفظة السائقين والتسويات مع RLS و GRANT

create table if not exists public.driver_shifts (
  driver_id uuid primary key references auth.users(id) on delete cascade,
  driver_name text not null default '',
  driver_phone text not null default '',
  is_online boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.driver_ledger (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references auth.users(id) on delete cascade,
  driver_name text,
  order_id uuid,
  order_no integer,
  amount numeric not null,
  entry_type text not null default 'delivery_cash',
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_driver_ledger_driver on public.driver_ledger (driver_id, created_at desc);

alter table public.driver_shifts enable row level security;
alter table public.driver_ledger enable row level security;

grant select, insert, update on public.driver_shifts to authenticated;
grant select, insert on public.driver_ledger to authenticated;

drop policy if exists "driver_shifts_select_auth" on public.driver_shifts;
create policy "driver_shifts_select_auth"
  on public.driver_shifts for select to authenticated using (true);

drop policy if exists "driver_shifts_upsert_own" on public.driver_shifts;
create policy "driver_shifts_upsert_own"
  on public.driver_shifts for insert to authenticated with check (driver_id = auth.uid());

drop policy if exists "driver_shifts_update_own" on public.driver_shifts;
create policy "driver_shifts_update_own"
  on public.driver_shifts for update to authenticated using (driver_id = auth.uid());

drop policy if exists "driver_ledger_select_auth" on public.driver_ledger;
create policy "driver_ledger_select_auth"
  on public.driver_ledger for select to authenticated using (true);

drop policy if exists "driver_ledger_insert_auth" on public.driver_ledger;
create policy "driver_ledger_insert_auth"
  on public.driver_ledger for insert to authenticated with check (true);

create or replace function public.set_driver_shift(
  p_on boolean,
  p_name text default '',
  p_phone text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'غير مصرح لك بهذه العملية.';
  end if;

  insert into public.driver_shifts (driver_id, driver_name, driver_phone, is_online, updated_at)
  values (auth.uid(), coalesce(p_name, ''), coalesce(p_phone, ''), p_on, now())
  on conflict (driver_id) do update
  set driver_name = excluded.driver_name,
      driver_phone = excluded.driver_phone,
      is_online = excluded.is_online,
      updated_at = now();
end;
$$;

create or replace function public.record_driver_cash(
  p_order_id uuid,
  p_order_no integer,
  p_amount numeric,
  p_driver_name text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'غير مصرح لك بهذه العملية.';
  end if;

  if exists (
    select 1 from public.driver_ledger
    where order_id = p_order_id and entry_type = 'delivery_cash'
  ) then
    return;
  end if;

  insert into public.driver_ledger (driver_id, driver_name, order_id, order_no, amount, entry_type, note)
  values (auth.uid(), coalesce(p_driver_name, ''), p_order_id, p_order_no, p_amount, 'delivery_cash', 'تحصيل كاش طلب #' || p_order_no);
end;
$$;

create or replace function public.settle_driver_wallet(
  p_driver_id uuid,
  p_driver_name text,
  p_amount numeric,
  p_note text default 'تسوية حساب'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'غير مصرح لك بهذه العملية.';
  end if;
  if p_amount <= 0 then
    raise exception 'المبلغ لازم يكون أكبر من صفر.';
  end if;

  insert into public.driver_ledger (driver_id, driver_name, amount, entry_type, note)
  values (p_driver_id, coalesce(p_driver_name, ''), -abs(p_amount), 'settlement', coalesce(nullif(p_note, ''), 'تسوية حساب'));
end;
$$;

grant execute on function public.set_driver_shift(boolean, text, text) to authenticated;
grant execute on function public.record_driver_cash(uuid, integer, numeric, text) to authenticated;
grant execute on function public.settle_driver_wallet(uuid, text, numeric, text) to authenticated;
