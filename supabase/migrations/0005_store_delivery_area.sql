create or replace function public.place_order(
  p_store uuid,
  p_address uuid,
  p_items jsonb,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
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
    0, v_store.delivery_fee, 0, nullif(left(trim(coalesce(p_notes, '')), 300), '')
  ) returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'qty')::int, 0);
    if v_qty < 1 or v_qty > 50 then raise exception 'invalid_qty'; end if;

    select * into v_product from public.products
      where id = (v_item->>'product_id')::uuid and store_id = p_store and is_available;
    if not found then raise exception 'product_unavailable'; end if;

    insert into public.order_items (order_id, product_id, name_snapshot, price_snapshot, qty)
    values (v_order, v_product.id, v_product.name, v_product.price, v_qty);

    v_items_total := v_items_total + (v_product.price * v_qty);
  end loop;

  if v_items_total < coalesce(v_store.min_order, 0) then
    raise exception 'min_order_not_met';
  end if;

  update public.orders
    set items_total = v_items_total,
        total = v_items_total + v_store.delivery_fee
    where id = v_order;

  insert into public.order_events (order_id, status, by_user)
  values (v_order, 'pending', v_uid);

  return v_order;
end;
$$;

revoke all on function public.place_order(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.place_order(uuid, uuid, jsonb, text) to authenticated;