-- 0010_shamcash_payments.sql
-- دعم الدفع عبر شام كاش (ShamCash) + إثبات التحويل + إلغاء الطلب من الزبون

create table if not exists public.order_payments (
  order_id uuid primary key references public.orders(id) on delete cascade,
  method text not null default 'cash',
  proof_url text,
  status text not null default 'pending',
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.order_payments enable row level security;

grant select, insert, update on public.order_payments to authenticated;

drop policy if exists "order_payments_select_auth" on public.order_payments;
create policy "order_payments_select_auth"
  on public.order_payments for select to authenticated using (true);

drop policy if exists "order_payments_write_auth" on public.order_payments;
create policy "order_payments_write_auth"
  on public.order_payments for all to authenticated using (true) with check (true);

create or replace function public.submit_order_payment(
  p_order_id uuid,
  p_method text,
  p_proof_url text default null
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

  insert into public.order_payments (order_id, method, proof_url, status, updated_at)
  values (
    p_order_id,
    coalesce(nullif(p_method, ''), 'cash'),
    p_proof_url,
    case when p_method = 'shamcash' then 'pending' else 'approved' end,
    now()
  )
  on conflict (order_id) do update
  set method = excluded.method,
      proof_url = excluded.proof_url,
      status = excluded.status,
      updated_at = now();
end;
$$;

create or replace function public.cancel_my_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'غير مصرح لك بهذه العملية.';
  end if;

  update public.orders
  set status = 'cancelled'
  where id = p_order_id
    and customer_id = auth.uid()
    and status = 'pending';

  if not found then
    raise exception 'لا يمكن إلغاء الطلب بعد قبوله.';
  end if;
end;
$$;

grant execute on function public.submit_order_payment(uuid, text, text) to authenticated;
grant execute on function public.cancel_my_order(uuid) to authenticated;
