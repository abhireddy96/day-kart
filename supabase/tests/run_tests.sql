-- Behaviour tests for the ordering rules. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Users: vendor (admin), an approved resident, a pending resident.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"phone":"9000000001","name":"Vendor","block":"A","flat":"1"}'),
  ('00000000-0000-0000-0000-00000000000b', '{"phone":"9000000002","name":"Asha","block":"B","flat":"204"}'),
  ('00000000-0000-0000-0000-00000000000c', '{"phone":"9000000003","name":"Ravi","block":"C","flat":"12"}');
update public.profiles set is_admin = true, status = 'approved' where phone = '9000000001';
update public.profiles set status = 'approved' where phone = '9000000002';

insert into public.products (name, unit, price_paise, sort_order) values
  ('Toned milk', '500 ml', 2900, 1),
  ('Brown bread', '400 g', 5000, 2);
insert into public.products (name, unit, price_paise, active) values ('Paneer', '200 g', 9000, false);

-- A slot whose cutoff is always in the future (23:59, 2 days before) and
-- one whose cutoff is in the past for today (00:00 same day).
insert into public.slots (name, delivery_start, delivery_end, cutoff_time, cutoff_days_before)
values ('Open', '06:00', '07:00', '23:59', 0), ('Closed', '06:00', '07:00', '00:00', 0);

create temp table t (name text, ok boolean);
grant all on t to authenticated;

-- helper to run as a user
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u, false);
end $$;

set role authenticated;

-- 1. Approved resident can order for tomorrow in the open slot.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.place_order(
  (select id from public.slots where name = 'Open'),
  (now() at time zone 'Asia/Kolkata')::date + 1,
  '[{"product_id":1,"quantity":2},{"product_id":2,"quantity":1}]');
insert into t select 'resident order total is 2*29 + 50 = 108 rupees',
  (select total_paise = 10800 and status = 'placed' from public.orders);

-- 2. Re-placing replaces the items, not duplicates the order.
select public.place_order(
  (select id from public.slots where name = 'Open'),
  (now() at time zone 'Asia/Kolkata')::date + 1,
  '[{"product_id":1,"quantity":3}]');
insert into t select 'edit replaces items', (select count(*) = 1 and max(total_paise) = 8700 from public.orders);

-- 3. Past cutoff is rejected.
do $$ begin
  perform public.place_order((select id from public.slots where name = 'Closed'),
    (now() at time zone 'Asia/Kolkata')::date, '[{"product_id":1,"quantity":1}]');
  insert into t values ('past cutoff rejected', false);
exception when others then
  insert into t values ('past cutoff rejected', sqlerrm = 'Orders for this slot are closed');
end $$;

-- 4. Inactive product is rejected.
do $$ begin
  perform public.place_order((select id from public.slots where name = 'Open'),
    (now() at time zone 'Asia/Kolkata')::date + 2, '[{"product_id":3,"quantity":1}]');
  insert into t values ('inactive product rejected', false);
exception when others then
  insert into t values ('inactive product rejected', true);
end $$;

-- 5. Resident cannot approve themselves or see others' orders.
do $$ begin
  update public.profiles set is_admin = true where phone = '9000000002';
  insert into t values ('resident cannot become admin', false);
exception when others then
  insert into t values ('resident cannot become admin', true);
end $$;
insert into t select 'resident sees only own profile', (select count(*) = 1 from public.profiles);

-- 6. Resident cannot insert orders directly or call vendor functions.
do $$ begin
  insert into public.orders (user_id, slot_id, delivery_date)
  values ('00000000-0000-0000-0000-00000000000b', 1, current_date + 3);
  insert into t values ('direct insert blocked', false);
exception when others then
  insert into t values ('direct insert blocked', true);
end $$;
do $$ begin
  perform public.mark_order(1, true, true, 'cash');
  insert into t values ('resident cannot mark orders', false);
exception when others then
  insert into t values ('resident cannot mark orders', true);
end $$;
insert into t select 'resident gets empty pick list', (select count(*) = 0 from public.pick_list(1, current_date + 1));

do $$ begin
  perform public.reset_pin('00000000-0000-0000-0000-00000000000c', '1111');
  insert into t values ('resident cannot reset PINs', false);
exception when others then
  insert into t values ('resident cannot reset PINs', true);
end $$;

-- 7. Pending resident cannot order.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  perform public.place_order((select id from public.slots where name = 'Open'),
    (now() at time zone 'Asia/Kolkata')::date + 1, '[{"product_id":1,"quantity":1}]');
  insert into t values ('pending resident blocked', false);
exception when others then
  insert into t values ('pending resident blocked', sqlerrm = 'Your account is waiting for approval');
end $$;

-- 8. Vendor sees pick list, marks delivered, sees dues.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into t select 'vendor pick list',
  (select quantity = 3 from public.pick_list(
     (select id from public.slots where name = 'Open'), (now() at time zone 'Asia/Kolkata')::date + 1)
   where name = 'Toned milk');
select public.mark_order((select id from public.orders limit 1), true, false);
insert into t select 'dues after unpaid delivery', (select unpaid_paise = 8700 from public.dues());
select public.mark_order((select id from public.orders limit 1), true, true, 'upi');
insert into t select 'no dues after payment', (select count(*) = 0 from public.dues());
update public.profiles set status = 'approved' where phone = '9000000003';
select public.reset_pin('00000000-0000-0000-0000-00000000000b', '4321');
insert into t select 'vendor resets PIN',
  (select encrypted_password = extensions.crypt('hd-pin-4321', encrypted_password) from auth.users
   where id = '00000000-0000-0000-0000-00000000000b');
insert into t select 'vendor approves resident', (select status = 'approved' from public.profiles where phone = '9000000003');

-- 9. Delivered order can no longer be edited by the resident.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  perform public.place_order((select id from public.slots where name = 'Open'),
    (now() at time zone 'Asia/Kolkata')::date + 1, '[{"product_id":1,"quantity":1}]');
  insert into t values ('delivered order locked', false);
exception when others then
  insert into t values ('delivered order locked', true);
end $$;

reset role;
select case when ok then 'PASS' else 'FAIL' end || '  ' || name from t;
select case when bool_and(ok) then 'ALL PASSED' else 'SOME FAILED' end from t;
