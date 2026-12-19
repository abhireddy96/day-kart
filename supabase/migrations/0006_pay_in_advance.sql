-- Day Kart: residents can pay by UPI as soon as they order, not only after delivery.
--   * "I've paid" now accepts upcoming (placed) orders as well as delivered ones.
--   * An order that is paid, or in a UPI payment waiting for review, can no
--     longer be edited or cancelled by the resident (the vendor still can).
--   * The vendor can mark a paid or waiting order delivered (or undo that)
--     without touching its payment.
-- Safe to run more than once.

create or replace function public.claim_upi_payment(p_order_ids bigint[], p_amount_paise integer)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_ids     bigint[];
  v_matched integer;
  v_total   integer;
  v_payment bigint;
begin
  if v_user is null then
    raise exception 'Please sign in';
  end if;
  if (select status from public.profiles where id = v_user) is distinct from 'approved' then
    raise exception 'Your account is waiting for approval';
  end if;

  select array_agg(distinct x order by x) into v_ids from unnest(p_order_ids) as x;
  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'Nothing to pay';
  end if;

  -- Lock the orders, then check every one is still this resident's,
  -- not cancelled, unpaid and not already in a payment.
  perform 1 from public.orders where id = any (v_ids) for update;
  select count(*), coalesce(sum(total_paise), 0) into v_matched, v_total
  from public.orders
  where id = any (v_ids) and user_id = v_user
    and status in ('placed', 'delivered') and not paid and upi_payment_id is null;

  if v_matched <> cardinality(v_ids) or v_total <> p_amount_paise then
    raise exception 'Your balance has changed. Please refresh and check the amount.';
  end if;

  insert into public.upi_payments (user_id, amount_paise, order_ids)
  values (v_user, v_total, v_ids)
  returning id into v_payment;

  update public.orders set upi_payment_id = v_payment, updated_at = now()
  where id = any (v_ids);

  return v_payment;
end;
$$;

create or replace function public.place_order(
  p_slot_id bigint, p_date date, p_items jsonb, p_note text default null)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_order  bigint;
  v_total  integer;
  v_status text;
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_user is null then
    raise exception 'Please sign in';
  end if;

  select status into v_status from public.profiles where id = v_user;
  if v_status is distinct from 'approved' then
    raise exception 'Your account is waiting for approval';
  end if;

  if length(v_note) > 300 then
    raise exception 'Please keep the delivery note under 300 letters';
  end if;

  if not exists (select 1 from public.slots where id = p_slot_id and active) then
    raise exception 'This delivery slot is not available';
  end if;

  if exists (select 1 from public.slot_closures where slot_id = p_slot_id and delivery_date = p_date) then
    raise exception 'No delivery in this slot on that day';
  end if;

  if now() >= public.order_cutoff(p_slot_id, p_date) then
    raise exception 'Orders for this slot are closed';
  end if;

  if p_date > (now() at time zone 'Asia/Kolkata')::date + 7 then
    raise exception 'You can order up to 7 days ahead';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as i(product_id bigint, quantity integer)
    left join public.products p on p.id = i.product_id and p.active
    where p.id is null or i.quantity is null or i.quantity < 0 or i.quantity > 50
  ) then
    raise exception 'One of the items is not available';
  end if;

  select id into v_order from public.orders
  where user_id = v_user and slot_id = p_slot_id and delivery_date = p_date
  for update;

  if v_order is not null then
    if (select status from public.orders where id = v_order) = 'delivered' then
      raise exception 'This order has already been delivered';
    end if;
    if exists (select 1 from public.orders where id = v_order and (paid or upi_payment_id is not null)) then
      raise exception 'This order is already paid. Please ask the vendor if you need to change it.';
    end if;
    delete from public.order_items where order_id = v_order;
  else
    insert into public.orders (user_id, slot_id, delivery_date)
    values (v_user, p_slot_id, p_date)
    returning id into v_order;
  end if;

  insert into public.order_items (order_id, product_id, quantity, price_paise)
  select v_order, i.product_id, sum(i.quantity), p.price_paise
  from jsonb_to_recordset(p_items) as i(product_id bigint, quantity integer)
  join public.products p on p.id = i.product_id
  where i.quantity > 0
  group by i.product_id, p.price_paise;

  select coalesce(sum(quantity * price_paise), 0) into v_total
  from public.order_items where order_id = v_order;

  update public.orders
  set total_paise = v_total,
      note = v_note,
      status = case when v_total = 0 then 'cancelled' else 'placed' end,
      updated_at = now()
  where id = v_order;

  return v_order;
end;
$$;

create or replace function public.mark_order(
  p_order_id bigint, p_delivered boolean, p_paid boolean, p_method text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the vendor can do this';
  end if;
  -- A payment waiting for review can't be changed here, but the delivery can.
  if exists (
    select 1 from public.orders o join public.upi_payments u on u.id = o.upi_payment_id
    where o.id = p_order_id and u.status = 'claimed' and o.paid is distinct from p_paid
  ) then
    raise exception 'This order is in a UPI payment waiting for you. Confirm or reject it under Residents first.';
  end if;
  update public.orders
  set status = case when p_delivered then 'delivered' else 'placed' end,
      paid = p_paid,
      payment_method = case when p_paid then coalesce(p_method, payment_method, 'cash') else null end,
      upi_payment_id = case when p_paid or not paid then upi_payment_id else null end,
      updated_at = now()
  where id = p_order_id and status <> 'cancelled';
end;
$$;

grant execute on function public.claim_upi_payment(bigint[], integer) to authenticated;
grant execute on function public.place_order(bigint, date, jsonb, text) to authenticated;
grant execute on function public.mark_order(bigint, boolean, boolean, text) to authenticated;
revoke execute on function public.claim_upi_payment(bigint[], integer) from anon;
revoke execute on function public.place_order(bigint, date, jsonb, text) from anon;
revoke execute on function public.mark_order(bigint, boolean, boolean, text) from anon;
