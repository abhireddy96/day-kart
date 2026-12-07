-- Home Deliver App: initial schema
-- Run this once in the Supabase SQL editor (or with `supabase db push`).
-- All times are India Standard Time (Asia/Kolkata). Money is stored in paise.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  phone       text not null unique,
  name        text not null,
  block       text not null,
  flat        text not null,
  status      text not null default 'pending'
              check (status in ('pending', 'approved', 'blocked')),
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.products (
  id          bigint generated always as identity primary key,
  name        text not null,
  unit        text not null,              -- e.g. "500 ml packet"
  price_paise integer not null check (price_paise >= 0),
  image_url   text,
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

create table public.slots (
  id                 bigint generated always as identity primary key,
  name               text not null,       -- e.g. "Morning"
  delivery_start     time not null,
  delivery_end       time not null,
  cutoff_time        time not null,
  cutoff_days_before integer not null default 0 check (cutoff_days_before between 0 and 2),
  active             boolean not null default true,
  sort_order         integer not null default 0
);

-- Days a slot does not run (holidays, vendor away).
create table public.slot_closures (
  slot_id       bigint not null references public.slots (id) on delete cascade,
  delivery_date date not null,
  primary key (slot_id, delivery_date)
);

create table public.orders (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  slot_id        bigint not null references public.slots (id),
  delivery_date  date not null,
  status         text not null default 'placed'
                 check (status in ('placed', 'delivered', 'cancelled')),
  paid           boolean not null default false,
  payment_method text check (payment_method in ('cash', 'upi')),
  total_paise    integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, slot_id, delivery_date)
);

create table public.order_items (
  order_id    bigint not null references public.orders (id) on delete cascade,
  product_id  bigint not null references public.products (id),
  quantity    integer not null check (quantity > 0 and quantity <= 50),
  price_paise integer not null,           -- price at the time of ordering
  primary key (order_id, product_id)
);

create index orders_slot_date_idx on public.orders (slot_id, delivery_date);
create index orders_user_idx on public.orders (user_id, delivery_date desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.order_cutoff(p_slot_id bigint, p_date date)
returns timestamptz
language sql stable set search_path = public
as $$
  select ((p_date - s.cutoff_days_before) + s.cutoff_time) at time zone 'Asia/Kolkata'
  from public.slots s where s.id = p_slot_id;
$$;

-- ---------------------------------------------------------------------------
-- Sign-up: create the profile from the metadata sent by the app.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, phone, name, block, flat)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'block', ''),
    coalesce(new.raw_user_meta_data ->> 'flat', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Residents may edit their own name, block and flat, but never their
-- status, admin flag or phone. The vendor may change anything.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql set search_path = public
as $$
begin
  -- Only app users are restricted; the SQL editor and server roles are trusted.
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if new.status is distinct from old.status
       or new.is_admin is distinct from old.is_admin
       or new.phone is distinct from old.phone then
      raise exception 'Not allowed to change this field';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------------
-- Ordering (residents). Orders are only written through these functions so
-- that cutoffs, prices and approval are always checked on the server.
-- ---------------------------------------------------------------------------

-- p_items: [{"product_id": 1, "quantity": 2}, ...]. An empty list cancels.
create or replace function public.place_order(p_slot_id bigint, p_date date, p_items jsonb)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_order  bigint;
  v_total  integer;
  v_status text;
begin
  if v_user is null then
    raise exception 'Please sign in';
  end if;

  select status into v_status from public.profiles where id = v_user;
  if v_status is distinct from 'approved' then
    raise exception 'Your account is waiting for approval';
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
      status = case when v_total = 0 then 'cancelled' else 'placed' end,
      updated_at = now()
  where id = v_order;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Vendor functions
-- ---------------------------------------------------------------------------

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
      updated_at = now()
  where id = p_order_id and status <> 'cancelled';
end;
$$;

-- Total quantity of each item to pick up for one slot run.
create or replace function public.pick_list(p_slot_id bigint, p_date date)
returns table (product_id bigint, name text, unit text, quantity bigint)
language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.unit, sum(oi.quantity)
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  join public.products p on p.id = oi.product_id
  where public.is_admin()
    and o.slot_id = p_slot_id and o.delivery_date = p_date and o.status <> 'cancelled'
  group by p.id, p.name, p.unit, p.sort_order
  order by p.sort_order, p.name;
$$;

-- Unpaid balance per home (delivered but not paid).
create or replace function public.dues()
returns table (user_id uuid, name text, phone text, block text, flat text,
               unpaid_paise bigint, unpaid_orders bigint)
language sql stable security definer set search_path = public
as $$
  select pr.id, pr.name, pr.phone, pr.block, pr.flat,
         sum(o.total_paise), count(*)
  from public.orders o
  join public.profiles pr on pr.id = o.user_id
  where public.is_admin() and o.status = 'delivered' and not o.paid
  group by pr.id
  order by pr.block, pr.flat;
$$;

-- Vendor sets a new 4-digit PIN for a resident who forgot theirs.
-- Must match pinToPassword() in src/lib/util.ts.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.reset_pin(p_user_id uuid, p_pin text)
returns void
language plpgsql security definer set search_path = public, extensions, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the vendor can do this';
  end if;
  if p_pin !~ '^[0-9]{4}$' then
    raise exception 'PIN must be 4 digits';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id and is_admin) then
    raise exception 'Reset the vendor PIN from the Supabase dashboard';
  end if;
  update auth.users
  set encrypted_password = extensions.crypt('hd-pin-' || p_pin, extensions.gen_salt('bf'))
  where id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles      enable row level security;
alter table public.products      enable row level security;
alter table public.slots         enable row level security;
alter table public.slot_closures enable row level security;
alter table public.orders        enable row level security;
alter table public.order_items   enable row level security;

create policy "profiles: read own or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles: update own or admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin());

create policy "products: signed-in read" on public.products
  for select using (auth.uid() is not null);
create policy "products: admin write" on public.products
  for all using (public.is_admin()) with check (public.is_admin());

create policy "slots: signed-in read" on public.slots
  for select using (auth.uid() is not null);
create policy "slots: admin write" on public.slots
  for all using (public.is_admin()) with check (public.is_admin());

create policy "closures: signed-in read" on public.slot_closures
  for select using (auth.uid() is not null);
create policy "closures: admin write" on public.slot_closures
  for all using (public.is_admin()) with check (public.is_admin());

-- Orders are written only through place_order / mark_order.
create policy "orders: read own or admin" on public.orders
  for select using (user_id = auth.uid() or public.is_admin());

create policy "order items: read own or admin" on public.order_items
  for select using (
    public.is_admin()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
  );

-- Explicit grants (newer Supabase projects may not expose new tables by
-- default). Row level security above still decides which rows each user sees.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

revoke execute on function public.mark_order(bigint, boolean, boolean, text) from anon;
revoke execute on function public.pick_list(bigint, date) from anon;
revoke execute on function public.dues() from anon;
revoke execute on function public.reset_pin(uuid, text) from anon;
revoke execute on function public.place_order(bigint, date, jsonb) from anon;

-- ---------------------------------------------------------------------------
-- Default slots (agreed for the pilot)
-- ---------------------------------------------------------------------------

insert into public.slots (name, delivery_start, delivery_end, cutoff_time, cutoff_days_before, sort_order)
values
  ('Morning', '06:00', '07:30', '22:00', 1, 1),
  ('Evening', '17:00', '18:30', '13:00', 0, 2);
