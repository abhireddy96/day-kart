-- Day Kart: tie every UPI payment to one fixed batch of orders.
--
-- 0004 let "I've paid" claim whatever was unpaid at the moment it was tapped,
-- and let the vendor's "Received" mark whatever was claimed at that moment.
-- Both could cover orders the person never saw. Now:
--   * the resident's app sends the exact orders and amount it showed, and the
--     server records them as one payment only if they still match;
--   * the vendor confirms or rejects that one payment, by id and amount;
--   * orders in a payment waiting for review are locked until it is reviewed.
-- Safe to run more than once.

create table if not exists public.upi_payments (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  amount_paise integer not null check (amount_paise > 0),
  order_ids    bigint[] not null,
  status       text not null default 'claimed'
               check (status in ('claimed', 'received', 'rejected')),
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz
);
create index if not exists upi_payments_status_idx on public.upi_payments (status, created_at);

alter table public.orders add column if not exists upi_payment_id bigint references public.upi_payments (id);

-- Carry over any claims made with 0004 (one payment per home).
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'orders' and column_name = 'upi_claimed_at') then
    with claims as (
      select user_id, sum(total_paise)::int as amount, array_agg(id order by id) as ids, min(upi_claimed_at) as at
      from public.orders
      where upi_claimed_at is not null and not paid and status = 'delivered' and upi_payment_id is null
      group by user_id
    ), made as (
      insert into public.upi_payments (user_id, amount_paise, order_ids, created_at)
      select user_id, amount, ids, at from claims where amount > 0
      returning id, order_ids
    )
    update public.orders o set upi_payment_id = made.id
    from made where o.id = any (made.order_ids);
  end if;
end $$;

drop function if exists public.claim_upi_payment();
drop function if exists public.review_upi_claims(uuid, boolean);
alter table public.orders drop column if exists upi_claimed_at;

alter table public.upi_payments enable row level security;
drop policy if exists "upi payments: read own or admin" on public.upi_payments;
create policy "upi payments: read own or admin" on public.upi_payments
  for select using (user_id = auth.uid() or public.is_admin());
-- Written only through the functions below.
grant select on public.upi_payments to authenticated;
revoke insert, update, delete on public.upi_payments from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Resident: "I've paid" for exactly the orders and amount the app showed.
-- ---------------------------------------------------------------------------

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
  -- delivered, unpaid and not already in a payment.
  perform 1 from public.orders where id = any (v_ids) for update;
  select count(*), coalesce(sum(total_paise), 0) into v_matched, v_total
  from public.orders
  where id = any (v_ids) and user_id = v_user
    and status = 'delivered' and not paid and upi_payment_id is null;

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

-- ---------------------------------------------------------------------------
-- Vendor: confirm or reject one payment, after checking their UPI app.
-- p_amount_paise must be the amount the vendor was shown.
-- ---------------------------------------------------------------------------

create or replace function public.review_upi_payment(p_payment_id bigint, p_amount_paise integer, p_received boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_pay public.upi_payments%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only the vendor can do this';
  end if;

  select * into v_pay from public.upi_payments where id = p_payment_id for update;
  if v_pay.id is null or v_pay.status <> 'claimed' then
    raise exception 'This payment has already been reviewed. Please refresh.';
  end if;
  if v_pay.amount_paise <> p_amount_paise then
    raise exception 'The amount does not match this payment. Please refresh.';
  end if;

  if p_received then
    update public.orders
    set paid = true, payment_method = 'upi', updated_at = now()
    where upi_payment_id = v_pay.id;
  else
    update public.orders
    set upi_payment_id = null, updated_at = now()
    where upi_payment_id = v_pay.id;
  end if;

  update public.upi_payments
  set status = case when p_received then 'received' else 'rejected' end,
      reviewed_at = now()
  where id = v_pay.id;
end;
$$;

-- Orders waiting on a UPI review are locked; everything else as before.
-- Marking an order unpaid also detaches it from a reviewed payment.
create or replace function public.mark_order(
  p_order_id bigint, p_delivered boolean, p_paid boolean, p_method text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the vendor can do this';
  end if;
  if exists (
    select 1 from public.orders o join public.upi_payments u on u.id = o.upi_payment_id
    where o.id = p_order_id and u.status = 'claimed'
  ) then
    raise exception 'This order is in a UPI payment waiting for you. Confirm or reject it under Residents first.';
  end if;
  update public.orders
  set status = case when p_delivered then 'delivered' else 'placed' end,
      paid = p_paid,
      payment_method = case when p_paid then coalesce(p_method, payment_method, 'cash') else null end,
      upi_payment_id = case when p_paid then upi_payment_id else null end,
      updated_at = now()
  where id = p_order_id and status <> 'cancelled';
end;
$$;

-- Dues: how much of each balance sits in UPI payments waiting for review.
drop function if exists public.dues();

create or replace function public.dues()
returns table (user_id uuid, name text, phone text, block text, flat text,
               community_id bigint, unpaid_paise bigint, unpaid_orders bigint,
               claimed_paise bigint, claimed_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select pr.id, pr.name, pr.phone, pr.block, pr.flat, pr.community_id,
         sum(o.total_paise), count(*),
         coalesce(sum(o.total_paise) filter (where u.status = 'claimed'), 0),
         max(u.created_at) filter (where u.status = 'claimed')
  from public.orders o
  join public.profiles pr on pr.id = o.user_id
  left join public.upi_payments u on u.id = o.upi_payment_id
  where public.is_admin() and o.status = 'delivered' and not o.paid
  group by pr.id
  order by pr.community_id, pr.block, pr.flat;
$$;

grant execute on function public.claim_upi_payment(bigint[], integer) to authenticated;
grant execute on function public.review_upi_payment(bigint, integer, boolean) to authenticated;
grant execute on function public.mark_order(bigint, boolean, boolean, text) to authenticated;
grant execute on function public.dues() to authenticated;
revoke execute on function public.claim_upi_payment(bigint[], integer) from anon;
revoke execute on function public.review_upi_payment(bigint, integer, boolean) from anon;
revoke execute on function public.mark_order(bigint, boolean, boolean, text) from anon;
revoke execute on function public.dues() from anon;
