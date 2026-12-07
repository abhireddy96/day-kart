-- Communities, item requests and delivery notes. Runs after run_tests.sql,
-- reusing its users (a vendor, approved resident b, resident c) and slots.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create temp table t2 (name text, ok boolean);
grant all on t2 to authenticated, anon;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); end $$;

insert into public.communities (name) values ('Green Meadows'), ('Lake View');
insert into public.communities (name, active) values ('Closed Estate', false);

-- New sign-up keeps the chosen community; an unknown or closed one is ignored.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000d',
   jsonb_build_object('phone','9000000004','name','Lena','block','L','flat','7',
                      'community_id', (select id from public.communities where name = 'Lake View')::text)),
  ('00000000-0000-0000-0000-00000000000e',
   jsonb_build_object('phone','9000000005','name','Omar','block','O','flat','1',
                      'community_id', (select id from public.communities where name = 'Closed Estate')::text));
insert into t2 select 'sign-up stores community',
  (select c.name = 'Lake View' from public.profiles p join public.communities c on c.id = p.community_id where p.phone = '9000000004');
insert into t2 select 'closed community ignored at sign-up',
  (select community_id is null from public.profiles where phone = '9000000005');
update public.profiles set status = 'approved' where phone = '9000000004';
update public.profiles set community_id = (select id from public.communities where name = 'Green Meadows')
  where phone = '9000000002';

-- Anyone (even signed out) sees only active communities.
set role anon;
select pg_temp.as_user(null);
insert into t2 select 'signed-out user lists active communities',
  (select array_agg(name order by name) = array['Green Meadows','Lake View'] from public.communities);
do $$ begin
  insert into public.communities (name) values ('Hacked');
  insert into t2 values ('anon cannot add community', false);
exception when others then insert into t2 values ('anon cannot add community', true);
end $$;

set role authenticated;

-- Resident cannot move themselves to another community.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
do $$ begin
  update public.profiles set community_id = (select id from public.communities where name = 'Green Meadows')
  where id = '00000000-0000-0000-0000-00000000000d';
  insert into t2 values ('resident cannot change community', false);
exception when others then insert into t2 values ('resident cannot change community', true);
end $$;
update public.profiles set delivery_note = 'Leave at the door'
  where id = '00000000-0000-0000-0000-00000000000d';
insert into t2 select 'resident sets standing delivery note',
  (select delivery_note = 'Leave at the door' from public.profiles where id = '00000000-0000-0000-0000-00000000000d');

-- Order with a note.
select public.place_order((select id from public.slots where name = 'Open'),
  (now() at time zone 'Asia/Kolkata')::date + 2, '[{"product_id":1,"quantity":4}]', '  Ring twice  ');
insert into t2 select 'order keeps trimmed note',
  (select note = 'Ring twice' from public.orders where user_id = '00000000-0000-0000-0000-00000000000d');
select public.place_order((select id from public.slots where name = 'Open'),
  (now() at time zone 'Asia/Kolkata')::date + 2, '[{"product_id":1,"quantity":4}]', '');
insert into t2 select 'empty note clears it',
  (select note is null from public.orders where user_id = '00000000-0000-0000-0000-00000000000d');

-- Requests: approved resident adds and sees own only; cannot set status.
insert into public.item_requests (item, details) values ('Nandini Goodlife milk', '2 packets daily');
do $$ begin
  insert into public.item_requests (item, status) values ('Ice cream', 'added');
  insert into t2 values ('resident cannot pre-approve request', false);
exception when others then insert into t2 values ('resident cannot pre-approve request', true);
end $$;
update public.item_requests set status = 'added';
insert into t2 select 'resident cannot change request status',
  (select bool_and(status = 'new') from public.item_requests);

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
do $$ begin
  insert into public.item_requests (item) values ('Pending person item');
  insert into t2 values ('pending resident cannot request', false);
exception when others then insert into t2 values ('pending resident cannot request', true);
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into t2 select 'other resident cannot see request', (select count(*) = 0 from public.item_requests);

-- Vendor: sees request, marks it added; per-community pick list and dues.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.item_requests set status = 'added', vendor_reply = 'From tomorrow';
insert into t2 select 'vendor answers request',
  (select status = 'added' and vendor_reply = 'From tomorrow' from public.item_requests);
insert into t2 select 'pick list for one community',
  (select coalesce(sum(quantity), 0) = 4 from public.pick_list(
     (select id from public.slots where name = 'Open'), (now() at time zone 'Asia/Kolkata')::date + 2,
     (select id from public.communities where name = 'Lake View')));
insert into t2 select 'pick list for another community is empty',
  (select count(*) = 0 from public.pick_list(
     (select id from public.slots where name = 'Open'), (now() at time zone 'Asia/Kolkata')::date + 2,
     (select id from public.communities where name = 'Green Meadows')));
select public.mark_order((select id from public.orders where user_id = '00000000-0000-0000-0000-00000000000d'), true, false);
insert into t2 select 'dues carry community',
  (select c.name = 'Lake View' from public.dues() d join public.communities c on c.id = d.community_id);
update public.profiles set community_id = (select id from public.communities where name = 'Green Meadows')
  where id = '00000000-0000-0000-0000-00000000000d';
insert into t2 select 'vendor can move a home to another community',
  (select c.name = 'Green Meadows' from public.profiles p join public.communities c on c.id = p.community_id
   where p.id = '00000000-0000-0000-0000-00000000000d');

reset role;
select case when ok then 'PASS' else 'FAIL' end || '  ' || name from t2;
select case when bool_and(ok) then 'ALL PASSED' else 'SOME FAILED' end from t2;
