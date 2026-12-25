-- 0017_fix_driver_pickup_status.sql
-- السماح للسائق المُعيّن بتحويل طلبه من (accepted / preparing / ready) إلى (on_the_way)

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
  elsif v_driver and o.driver_id = v_uid
    and o.status in ('accepted', 'preparing', 'ready')
    and p_status = 'on_the_way' then
    v_ok := true;
  elsif v_driver and o.driver_id = v_uid
    and o.status = 'on_the_way'
    and p_status = 'delivered' then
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

revoke all on function public.set_order_status(uuid, text, text) from public, anon;
grant execute on function public.set_order_status(uuid, text, text) to authenticated;
