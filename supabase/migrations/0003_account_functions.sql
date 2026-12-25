-- 0003: دوال الحساب (تعمل بصلاحية السيرفر فلا تعتمد على سياسات RLS للقراءة)

-- بيانات حسابي: الاسم، الهاتف، الحظر، إجبار تغيير كلمة السر، الأدوار
create or replace function public.my_account()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'full_name', p.full_name,
    'phone', p.phone,
    'blocked', p.blocked,
    'must_change_password', p.must_change_password,
    'roles', coalesce(
      (select jsonb_agg(r.role::text) from public.user_roles r where r.user_id = p.id),
      '[]'::jsonb)
  )
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

-- بعد تغيير كلمة السر المؤقتة
create or replace function public.clear_must_change_password()
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

revoke all on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;
