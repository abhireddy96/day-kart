-- Several gated communities, item requests from residents, and delivery notes.
-- Safe to run on a database that already has 0001 and 0002.

-- ---------------------------------------------------------------------------
-- Communities
-- ---------------------------------------------------------------------------

create table if not exists public.communities (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  address     text,
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.profiles add column if not exists community_id bigint references public.communities (id);
alter table public.profiles add column if not exists delivery_note text
  check (delivery_note is null or length(delivery_note) <= 300);
create index if not exists profiles_community_idx on public.profiles (community_id);

-- Homes that signed up before communities existed go into a first community,
-- which the vendor can rename on the Residents screen.
do $$
declare v_id bigint;
begin
  if exists (select 1 from public.profiles where community_id is null)
     and not exists (select 1 from public.communities) then
    insert into public.communities (name, sort_order) values ('My community', 10) returning id into v_id;
    update public.profiles set community_id = v_id where community_id is null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Delivery notes on an order ("leave at the door", "ring twice")
-- ---------------------------------------------------------------------------

alter table public.orders add column if not exists note text
  check (note is null or length(note) <= 300);

-- ---------------------------------------------------------------------------
-- Requests for items that are not in the catalogue yet
-- ---------------------------------------------------------------------------

create table if not exists public.item_requests (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  item         text not null check (length(item) between 2 and 100),
  details      text check (details is null or length(details) <= 300),
  status       text not null default 'new' check (status in ('new', 'added', 'declined')),
  vendor_reply text check (vendor_reply is null or length(vendor_reply) <= 300),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists item_requests_status_idx on public.item_requests (status, created_at desc);

-- ---------------------------------------------------------------------------
-- Sign-up keeps the community the resident picked.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_community bigint;
begin
  select id into v_community from public.communities
  where active and id::text = new.raw_user_meta_data ->> 'community_id';

  insert into public.profiles (id, phone, name, block, flat, community_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'block', ''),
    coalesce(new.raw_user_meta_data ->> 'flat', ''),
    v_community
  );
  return new;
end;
$$;

-- Residents may edit their name, flat and delivery note, but not their
-- community (the vendor approves homes per community), status, admin flag or phone.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if new.status is distinct from old.status
       or new.is_admin is distinct from old.is_admin
       or new.phone is distinct from old.phone
       or new.community_id is distinct from old.community_id then
      raise exception 'Not allowed to change this field';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- place_order now takes an optional delivery note.
-- ---------------------------------------------------------------------------

drop function if exists public.place_order(bigint, date, jsonb);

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

-- ---------------------------------------------------------------------------
-- Vendor reports, now per community.
-- ---------------------------------------------------------------------------

drop function if exists public.pick_list(bigint, date);

create or replace function public.pick_list(p_slot_id bigint, p_date date, p_community_id bigint default null)
returns table (product_id bigint, name text, unit text, quantity bigint)
language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.unit, sum(oi.quantity)
  from public.orders o
  join public.profiles pr on pr.id = o.user_id
  join public.order_items oi on oi.order_id = o.id
  join public.products p on p.id = oi.product_id
  where public.is_admin()
    and o.slot_id = p_slot_id and o.delivery_date = p_date and o.status <> 'cancelled'
    and (p_community_id is null or pr.community_id = p_community_id)
  group by p.id, p.name, p.unit, p.sort_order
  order by p.sort_order, p.name;
$$;

drop function if exists public.dues();

create or replace function public.dues()
returns table (user_id uuid, name text, phone text, block text, flat text,
               community_id bigint, unpaid_paise bigint, unpaid_orders bigint)
language sql stable security definer set search_path = public
as $$
  select pr.id, pr.name, pr.phone, pr.block, pr.flat, pr.community_id,
         sum(o.total_paise), count(*)
  from public.orders o
  join public.profiles pr on pr.id = o.user_id
  where public.is_admin() and o.status = 'delivered' and not o.paid
  group by pr.id
  order by pr.community_id, pr.block, pr.flat;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.communities   enable row level security;
alter table public.item_requests enable row level security;

-- The sign-up form lists communities before anyone is signed in.
drop policy if exists "communities: anyone reads active" on public.communities;
create policy "communities: anyone reads active" on public.communities
  for select using (active or public.is_admin());
drop policy if exists "communities: admin write" on public.communities;
create policy "communities: admin write" on public.communities
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "requests: read own or admin" on public.item_requests;
create policy "requests: read own or admin" on public.item_requests
  for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "requests: approved residents add own" on public.item_requests;
create policy "requests: approved residents add own" on public.item_requests
  for insert with check (
    user_id = auth.uid() and status = 'new' and vendor_reply is null
    and exists (select 1 from public.profiles where id = auth.uid() and status = 'approved')
  );
drop policy if exists "requests: withdraw own new" on public.item_requests;
create policy "requests: withdraw own new" on public.item_requests
  for delete using ((user_id = auth.uid() and status = 'new') or public.is_admin());
drop policy if exists "requests: admin updates" on public.item_requests;
create policy "requests: admin updates" on public.item_requests
  for update using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.communities, public.item_requests to authenticated;
grant select on public.communities to anon;
grant usage on all sequences in schema public to authenticated;
grant execute on function public.place_order(bigint, date, jsonb, text) to authenticated;
grant execute on function public.pick_list(bigint, date, bigint) to authenticated;
grant execute on function public.dues() to authenticated;
revoke execute on function public.place_order(bigint, date, jsonb, text) from anon;
revoke execute on function public.pick_list(bigint, date, bigint) from anon;
revoke execute on function public.dues() from anon;
