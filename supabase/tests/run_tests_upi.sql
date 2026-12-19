-- UPI payments: vendor UPI ID, resident "I've paid" claims, vendor review.
-- Runs after the other test files, reusing their users and slots.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create temp table t3 (name text, ok boolean);
grant all on t3 to authenticated, anon;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); end $$;

-- A fresh delivered order for resident b (Asha).
update public.orders set paid = true, payment_method = 'cash' where user_id = '00000000-0000-0000-0000-00000000000b';
insert into public.orders (user_id, slot_id, delivery_date, status, total_paise)
values ('00000000-0000-0000-0000-00000000000b', (select id from public.slots where name = 'Open'),
        (now() at time zone 'Asia/Kolkata')::date - 3, 'delivered', 5800);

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
insert into t3 select 'resident cannot change UPI ID',
  (select upi_id = 'daykart@okaxis' from public.payment_settings);

-- Resident says they paid: only their delivered, unpaid orders are marked.
insert into t3 select 'claim marks one unpaid order', (select public.claim_upi_payment() = 1);
insert into t3 select 'claim again marks nothing new', (select public.claim_upi_payment() = 0);
insert into t3 select 'paid orders not claimed',
  (select count(*) = 0 from public.orders where paid and upi_claimed_at is not null);

-- Pending resident cannot claim; resident cannot review.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  perform public.claim_upi_payment();
  insert into t3 values ('pending resident cannot claim', false);
exception when others then insert into t3 values ('pending resident cannot claim', true);
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  perform public.review_upi_claims('00000000-0000-0000-0000-00000000000b', true);
  insert into t3 values ('resident cannot confirm own claim', false);
exception when others then insert into t3 values ('resident cannot confirm own claim', true);
end $$;

-- Vendor sees the claim in dues, rejects it, then (after a new claim) accepts.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into t3 select 'dues show claimed amount',
  (select claimed_paise = 5800 and claimed_at is not null from public.dues()
   where user_id = '00000000-0000-0000-0000-00000000000b');
insert into t3 select 'vendor rejects claim',
  (select public.review_upi_claims('00000000-0000-0000-0000-00000000000b', false) = 1);
insert into t3 select 'rejected claim stays unpaid',
  (select claimed_paise = 0 and unpaid_paise = 5800 from public.dues()
   where user_id = '00000000-0000-0000-0000-00000000000b');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.claim_upi_payment();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into t3 select 'vendor confirms claim',
  (select public.review_upi_claims('00000000-0000-0000-0000-00000000000b', true) = 1);
insert into t3 select 'confirmed order is paid by UPI',
  (select paid and payment_method = 'upi' from public.orders where delivery_date = (now() at time zone 'Asia/Kolkata')::date - 3);
insert into t3 select 'no dues left for resident',
  (select count(*) = 0 from public.dues() where user_id = '00000000-0000-0000-0000-00000000000b');

-- Marking it unpaid again clears the claim.
select public.mark_order((select id from public.orders where delivery_date = (now() at time zone 'Asia/Kolkata')::date - 3), true, false);
insert into t3 select 'mark unpaid clears claim',
  (select not paid and upi_claimed_at is null from public.orders where delivery_date = (now() at time zone 'Asia/Kolkata')::date - 3);

reset role;
select case when ok then 'PASS' else 'FAIL' end || '  ' || name from t3;
select case when bool_and(ok) then 'ALL PASSED' else 'SOME FAILED' end from t3;
