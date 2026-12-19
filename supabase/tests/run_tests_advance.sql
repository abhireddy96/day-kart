-- Paying in advance: a resident pays for an upcoming order, can't change it
-- after that, and the vendor can still mark it delivered. Runs last.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create temp table t4 (name text, ok boolean);
grant all on t4 to authenticated, anon;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); end $$;
create or replace function pg_temp.slot() returns bigint language sql as $$
  select id from public.slots where name = 'Open' $$;
create or replace function pg_temp.day(n int) returns date language sql as $$
  select (now() at time zone 'Asia/Kolkata')::date + n $$;

-- Resident b clears everything earlier, then orders for 5 and 6 days ahead.
update public.orders set paid = true, payment_method = 'cash' where user_id = '00000000-0000-0000-0000-00000000000b';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.place_order(pg_temp.slot(), pg_temp.day(5), '[{"product_id":1,"quantity":2}]');
select public.place_order(pg_temp.slot(), pg_temp.day(6), '[{"product_id":1,"quantity":1}]');
create temp table ids as
  select delivery_date - pg_temp.day(0) as n, id, total_paise from public.orders
  where user_id = '00000000-0000-0000-0000-00000000000b' and delivery_date >= pg_temp.day(5);
grant all on ids to authenticated;

-- Pay for the upcoming 5-day order before it is delivered.
select public.claim_upi_payment(array[(select id from ids where n = 5)], (select total_paise from ids where n = 5));
insert into t4 select 'upcoming order can be paid in advance',
  (select upi_payment_id is not null and status = 'placed' from public.orders where id = (select id from ids where n = 5));

-- Now it is locked for the resident: no edit, no cancel.
do $$ begin
  perform public.place_order(pg_temp.slot(), pg_temp.day(5), '[{"product_id":1,"quantity":5}]');
  insert into t4 values ('paid order cannot be edited', false);
exception when others then insert into t4 values ('paid order cannot be edited', true);
end $$;
do $$ begin
  perform public.place_order(pg_temp.slot(), pg_temp.day(5), '[]');
  insert into t4 values ('paid order cannot be cancelled', false);
exception when others then insert into t4 values ('paid order cannot be cancelled', true);
end $$;
insert into t4 select 'unpaid upcoming order still editable',
  (select public.place_order(pg_temp.slot(), pg_temp.day(6), '[{"product_id":1,"quantity":3}]') is not null);

-- Cancelled orders can't be paid.
select public.place_order(pg_temp.slot(), pg_temp.day(6), '[]');
do $$ begin
  perform public.claim_upi_payment(array[(select id from ids where n = 6)], 0 + (select total_paise from public.orders where id = (select id from ids where n = 6)));
  insert into t4 values ('cancelled order cannot be paid', false);
exception when others then insert into t4 values ('cancelled order cannot be paid', true);
end $$;

-- Vendor marks it delivered while the payment is still waiting: allowed, payment kept.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.mark_order((select id from ids where n = 5), true, false);
insert into t4 select 'waiting order can be marked delivered',
  (select status = 'delivered' and upi_payment_id is not null and not paid from public.orders where id = (select id from ids where n = 5));
do $$ begin
  perform public.mark_order((select id from ids where n = 5), true, true, 'cash');
  insert into t4 values ('waiting payment still locked against cash', false);
exception when others then insert into t4 values ('waiting payment still locked against cash', true);
end $$;

-- Undo delivered, confirm the payment, then deliver again: stays paid.
select public.mark_order((select id from ids where n = 5), false, false);
select public.review_upi_payment((select upi_payment_id from public.orders where id = (select id from ids where n = 5)),
  (select total_paise from ids where n = 5), true);
insert into t4 select 'advance payment confirmed',
  (select paid and payment_method = 'upi' and status = 'placed' from public.orders where id = (select id from ids where n = 5));
select public.mark_order((select id from ids where n = 5), true, true);
insert into t4 select 'delivering a paid order keeps it paid',
  (select paid and payment_method = 'upi' and status = 'delivered' and upi_payment_id is not null
   from public.orders where id = (select id from ids where n = 5));

reset role;
select case when ok then 'PASS' else 'FAIL' end || '  ' || name from t4;
select case when bool_and(ok) then 'ALL PASSED' else 'SOME FAILED' end from t4;
