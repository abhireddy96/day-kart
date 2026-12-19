-- Day Kart: pay through a UPI app, with no payment gateway.
-- The vendor saves their UPI ID once. Residents tap "Pay with UPI", which
-- opens GPay / PhonePe / Paytm with the amount filled in, then tap
-- "I've paid". The vendor checks their UPI app and confirms with one tap.
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Vendor payment details (a single row)
-- ---------------------------------------------------------------------------

create table if not exists public.payment_settings (
  id          integer primary key default 1 check (id = 1),
  upi_id      text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,200}@[A-Za-z][A-Za-z0-9.-]{1,60}$'),
  payee_name  text,
  updated_at  timestamptz not null default now()
);
insert into public.payment_settings (id) values (1) on conflict do nothing;

alter table public.payment_settings enable row level security;
drop policy if exists "payment settings: signed-in read" on public.payment_settings;
create policy "payment settings: signed-in read" on public.payment_settings
  for select using (auth.uid() is not null);
drop policy if exists "payment settings: admin update" on public.payment_settings;
create policy "payment settings: admin update" on public.payment_settings
  for update using (public.is_admin()) with check (public.is_admin());

grant select, update on public.payment_settings to authenticated;

-- ---------------------------------------------------------------------------
-- "I've paid by UPI" claims on orders
-- ---------------------------------------------------------------------------

alter table public.orders add column if not exists upi_claimed_at timestamptz;

-- Resident: mark all their delivered, unpaid orders as paid by UPI, waiting
-- for the vendor to check. Returns how many orders were marked.
create or replace function public.claim_upi_payment()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'Please sign in';
  end if;
  if (select status from public.profiles where id = v_user) is distinct from 'approved' then
    raise exception 'Your account is waiting for approval';
  end if;
  update public.orders
  set upi_claimed_at = now(), updated_at = now()
  where user_id = v_user and status = 'delivered' and not paid and upi_claimed_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Vendor: accept (mark paid by UPI) or reject (clear) a home's UPI claims.
create or replace function public.review_upi_claims(p_user_id uuid, p_received boolean)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Only the vendor can do this';
  end if;
  update public.orders
  set paid = p_received,
      payment_method = case when p_received then 'upi' else payment_method end,
      upi_claimed_at = case when p_received then upi_claimed_at else null end,
      updated_at = now()
  where user_id = p_user_id and status = 'delivered' and not paid and upi_claimed_at is not null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Marking an order unpaid again also clears any claim on it.
create or replace function public.mark_order(
  p_order_id bigint, p_delivered boolean, p_paid boolean, p_method text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the vendor can do this';
  end if;
  update public.orders
  set status = case when p_delivered then 'delivered' else 'placed' end,
      paid = p_paid,
      payment_method = case when p_paid then coalesce(p_method, payment_method, 'cash') else null end,
      upi_claimed_at = case when p_paid or not p_delivered then upi_claimed_at else null end,
      updated_at = now()
  where id = p_order_id and status <> 'cancelled';
end;
$$;

-- Dues now also say how much of each balance the resident says they paid.
drop function if exists public.dues();

create or replace function public.dues()
returns table (user_id uuid, name text, phone text, block text, flat text,
               community_id bigint, unpaid_paise bigint, unpaid_orders bigint,
               claimed_paise bigint, claimed_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select pr.id, pr.name, pr.phone, pr.block, pr.flat, pr.community_id,
         sum(o.total_paise), count(*),
         coalesce(sum(o.total_paise) filter (where o.upi_claimed_at is not null), 0),
         max(o.upi_claimed_at)
  from public.orders o
  join public.profiles pr on pr.id = o.user_id
  where public.is_admin() and o.status = 'delivered' and not o.paid
  group by pr.id
  order by pr.community_id, pr.block, pr.flat;
$$;

grant execute on function public.claim_upi_payment() to authenticated;
grant execute on function public.review_upi_claims(uuid, boolean) to authenticated;
grant execute on function public.mark_order(bigint, boolean, boolean, text) to authenticated;
grant execute on function public.dues() to authenticated;
revoke execute on function public.claim_upi_payment() from anon;
revoke execute on function public.review_upi_claims(uuid, boolean) from anon;
revoke execute on function public.mark_order(bigint, boolean, boolean, text) from anon;
revoke execute on function public.dues() from anon;
