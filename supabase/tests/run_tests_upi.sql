-- UPI payments: vendor UPI ID, resident "I've paid" for a fixed batch of
-- orders, vendor review of exactly that batch. Runs after the other files.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create temp table t3 (name text, ok boolean);
grant all on t3 to authenticated, anon;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); end $$;
create or replace function pg_temp.d(n int) returns date language sql as $$
  select (now() at time zone 'Asia/Kolkata')::date - n $$;
create or replace function pg_temp.oid(n int) returns bigint language sql as $$
  select id from public.orders where user_id = '00000000-0000-0000-0000-00000000000b' and delivery_date = pg_temp.d(n) $$;

-- Resident b (Asha): everything earlier is paid; two new delivered orders.
update public.orders set paid = true, payment_method = 'cash' where user_id = '00000000-0000-0000-0000-00000000000b';
insert into public.orders (user_id, slot_id, delivery_date, status, total_paise)
select '00000000-0000-0000-0000-00000000000b', (select id from public.slots where name = 'Open'), pg_temp.d(n), 'delivered', amt
from (values (3, 5800), (4, 2900)) v(n, amt);
update public.profiles set status = 'pending' where id = '00000000-0000-0000-0000-00000000000c';
set role authenticated;

-- Vendor saves the UPI ID; a bad one is rejected.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.payment_settings set upi_id = 'daykart@okaxis', payee_name = 'Day Kart';
insert into t3 select 'vendor saves UPI ID', (select upi_id = 'daykart@okaxis' from public.payment_settings);
do $$ begin
  update public.payment_settings set upi_id = 'not a upi id';
  insert into t3 values ('bad UPI ID rejected', false);
exception when others then insert into t3 values ('bad UPI ID rejected', true);
end $$;

-- Residents can read it but not change it.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into t3 select 'resident reads UPI ID', (select upi_id = 'daykart@okaxis' from public.payment_settings);
update public.payment_settings set upi_id = 'thief@okaxis';
insert into t3 select 'resident cannot change UPI ID', (select upi_id = 'daykart@okaxis' from public.payment_settings);

-- The app showed only the first order (₹58). Wrong amount or wrong orders fail.
do $$ begin
  perform public.claim_upi_payment(array[pg_temp.oid(3)], 8700);
  insert into t3 values ('claim with wrong amount rejected', false);
exception when others then insert into t3 values ('claim with wrong amount rejected', sqlerrm like 'Your balance has changed%');
end $$;
do $$ begin
  perform public.claim_upi_payment(array[(select id from public.orders where user_id = '00000000-0000-0000-0000-00000000000b' and paid limit 1)], 8700);
  insert into t3 values ('claim on a paid order rejected', false);
exception when others then insert into t3 values ('claim on a paid order rejected', true);
end $$;
do $$ begin
  perform public.claim_upi_payment(array[(select id from public.orders where user_id = '00000000-0000-0000-0000-00000000000d' limit 1)], 8700);
  insert into t3 values ('claim on someone else''s order rejected', false);
exception when others then insert into t3 values ('claim on someone else''s order rejected', true);
end $$;
do $$ begin
  insert into public.upi_payments (user_id, amount_paise, order_ids) values (auth.uid(), 100, array[1]);
  insert into t3 values ('resident cannot insert payments directly', false);
exception when others then insert into t3 values ('resident cannot insert payments directly', true);
end $$;

-- Matching claim records exactly that order and amount, not the other one.
insert into t3 select 'claim for the orders shown succeeds',
  (select public.claim_upi_payment(array[pg_temp.oid(3)], 5800) is not null);
insert into t3 select 'payment covers only the shown order',
  (select amount_paise = 5800 and order_ids = array[pg_temp.oid(3)] from public.upi_payments where status = 'claimed');
insert into t3 select 'other unpaid order left out',
  (select upi_payment_id is null from public.orders where id = pg_temp.oid(4));
do $$ begin
  perform public.claim_upi_payment(array[pg_temp.oid(3)], 5800);
  insert into t3 values ('same order cannot be claimed twice', false);
exception when others then insert into t3 values ('same order cannot be claimed twice', true);
end $$;

-- Pending resident cannot claim; resident cannot review.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  perform public.claim_upi_payment(array[1::bigint], 100);
  insert into t3 values ('pending resident cannot claim', false);
exception when others then insert into t3 values ('pending resident cannot claim', true);
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  perform public.review_upi_payment((select id from public.upi_payments where status = 'claimed'), 5800, true);
  insert into t3 values ('resident cannot confirm own payment', false);
exception when others then insert into t3 values ('resident cannot confirm own payment', true);
end $$;

-- A second claim for the other order arrives after the vendor loaded the list.
select public.claim_upi_payment(array[pg_temp.oid(4)], 2900);

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into t3 select 'dues show both waiting payments',
  (select claimed_paise = 8700 and unpaid_paise = 8700 from public.dues() where user_id = '00000000-0000-0000-0000-00000000000b');
do $$ begin
  perform public.mark_order(pg_temp.oid(3), true, true, 'cash');
  insert into t3 values ('order in a waiting payment is locked', false);
exception when others then insert into t3 values ('order in a waiting payment is locked', true);
end $$;
do $$ begin
  perform public.review_upi_payment((select id from public.upi_payments where amount_paise = 5800), 8700, true);
  insert into t3 values ('review with a different amount rejected', false);
exception when others then insert into t3 values ('review with a different amount rejected', true);
end $$;

-- Vendor confirms the ₹58 payment: only that order becomes paid.
select public.review_upi_payment((select id from public.upi_payments where amount_paise = 5800), 5800, true);
insert into t3 select 'confirmed order is paid by UPI',
  (select paid and payment_method = 'upi' from public.orders where id = pg_temp.oid(3));
insert into t3 select 'later payment not marked paid',
  (select not paid from public.orders where id = pg_temp.oid(4));
do $$ begin
  perform public.review_upi_payment((select id from public.upi_payments where amount_paise = 5800), 5800, true);
  insert into t3 values ('payment cannot be reviewed twice', false);
exception when others then insert into t3 values ('payment cannot be reviewed twice', true);
end $$;

-- Vendor rejects the ₹29 payment: it goes back to unpaid and can be claimed again.
select public.review_upi_payment((select id from public.upi_payments where amount_paise = 2900), 2900, false);
insert into t3 select 'rejected payment back to unpaid',
  (select not paid and upi_payment_id is null from public.orders where id = pg_temp.oid(4));
insert into t3 select 'dues after review',
  (select claimed_paise = 0 and unpaid_paise = 2900 from public.dues() where user_id = '00000000-0000-0000-0000-00000000000b');

-- Marking a UPI-paid order unpaid detaches it from its payment.
select public.mark_order(pg_temp.oid(3), true, false);
insert into t3 select 'mark unpaid detaches payment',
  (select not paid and upi_payment_id is null from public.orders where id = pg_temp.oid(3));

reset role;
select case when ok then 'PASS' else 'FAIL' end || '  ' || name from t3;
select case when bool_and(ok) then 'ALL PASSED' else 'SOME FAILED' end from t3;
