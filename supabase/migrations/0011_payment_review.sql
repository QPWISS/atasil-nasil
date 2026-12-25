-- 0011_payment_review.sql
-- دالة مراجعة إثبات دفع شام كاش من الإدارة (قبول / رفض)

create or replace function public.admin_review_payment(
  p_order_id uuid,
  p_status text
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

  if p_status not in ('approved', 'rejected', 'pending') then
    raise exception 'حالة الدفع غير صالحة.';
  end if;

  update public.order_payments
  set status = p_status,
      updated_at = now()
  where order_id = p_order_id;

  if p_status = 'approved' then
    update public.orders
    set payment_status = 'paid'
    where id = p_order_id;
  elsif p_status = 'rejected' then
    update public.orders
    set payment_status = 'unpaid'
    where id = p_order_id;
  end if;
end;
$$;

grant execute on function public.admin_review_payment(uuid, text) to authenticated;
