-- Nandini (KMF) catalogue for Bengaluru, MRP after the November 2026 revision.
-- Sources: KMF/BAMUL revisions reported by Daijiworld, Goodreturns and NewsKarnataka.
-- Prices change: the vendor edits them on the Products screen.
-- Safe to run twice: an item with the same name and size is skipped.
insert into public.products (category, name, unit, price_paise, sort_order)
select v.category, v.name, v.unit, v.price_paise, v.sort_order
from (values
  ('Milk', 'Toned milk', '500 ml', 2700, 10),
  ('Milk', 'Toned milk', '1 L', 5400, 20),
  ('Milk', 'Homogenised toned milk', '500 ml', 2800, 30),
  ('Milk', 'Homogenised toned milk', '1 L', 5600, 40),
  ('Milk', 'Homogenised cow''s milk', '500 ml', 2900, 50),
  ('Milk', 'Homogenised cow''s milk', '1 L', 5800, 60),
  ('Milk', 'Special toned milk', '500 ml', 3200, 70),
  ('Milk', 'Special toned milk', '1 L', 6400, 80),
  ('Milk', 'Shubham milk', '500 ml', 3200, 90),
  ('Milk', 'Shubham milk', '1 L', 6400, 100),
  ('Milk', 'Homogenised Shubham milk', '1 L', 6500, 110),
  ('Milk', 'Trupti long-life milk', '135 ml', 1100, 120),
  ('Milk', 'Trupti long-life milk', '450 ml', 3300, 130),
  ('Curd', 'Curd', '500 ml', 3300, 140),
  ('Curd', 'Curd', '1 L', 6600, 150),
  ('Paneer', 'Paneer', '200 g', 11500, 160),
  ('Paneer', 'Paneer', '500 g', 26000, 170),
  ('Paneer', 'Paneer', '1 kg', 48500, 180),
  ('Paneer', 'Medium-fat paneer', '200 g', 11000, 190),
  ('Butter', 'Salted butter', '100 g', 9000, 200),
  ('Butter', 'Salted butter', '500 g', 38000, 210),
  ('Butter', 'Unsalted butter', '200 g', 16000, 220),
  ('Butter', 'Unsalted butter', '500 g', 39000, 230),
  ('Ghee', 'Ghee sachet', '200 ml', 9500, 240),
  ('Ghee', 'Ghee sachet', '500 ml', 42500, 250),
  ('Ghee', 'Ghee sachet', '1 L', 85000, 260),
  ('Ghee', 'Ghee jar', '100 ml', 10000, 270),
  ('Ghee', 'Ghee jar', '200 ml', 18000, 280),
  ('Ghee', 'Ghee jar', '500 ml', 43500, 290),
  ('Ghee', 'Ghee jar', '1 L', 87000, 300)
) as v(category, name, unit, price_paise, sort_order)
where not exists (
  select 1 from public.products p where p.name = v.name and p.unit = v.unit
);
