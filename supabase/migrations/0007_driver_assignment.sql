-- 0007_driver_assignment.sql
-- دالة تعيين السائق للطلب من لوحة الإدارة مع الصلاحيات

create or replace function public.admin_assign_driver(
  p_order_id uuid,
  p_driver_id uuid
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

  update public.orders
  set driver_id = p_driver_id
  where id = p_order_id;

  if not found then
    raise exception 'الطلب غير موجود.';
  end if;
end;
$$;

grant execute on function public.admin_assign_driver(uuid, uuid) to authenticated;
