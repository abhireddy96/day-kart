-- Group items into categories (Milk, Curd, Ghee...) and show pack sizes of the
-- same item together. An item's sizes are rows that share the same name.
alter table public.products add column if not exists category text not null default 'Other';
create index if not exists products_category_idx on public.products (category, sort_order);
