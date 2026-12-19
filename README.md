# Day Kart

Live: https://daykart-app.vercel.app. The app calls Supabase through `/sb` on its own domain (see `vercel.json`), because some Indian ISPs block `*.supabase.co`.

A small web app for pre-ordered milk, bread and daily essentials in a villa or apartment community.
Residents order before a cutoff, and the vendor delivers every order for a slot in one run.

- **Residents** sign up with their mobile number and a 4-digit PIN, pick a slot (morning or evening), choose items and pay by UPI right away or on delivery (cash or UPI).
- **The vendor** approves new homes, sees a pick list (total of each item) and a delivery list grouped by block and flat, marks orders delivered and paid, manages products and slots, and sends WhatsApp payment reminders.

It is a PWA: residents open the link and tap "Add to Home screen". No app store.

Stack: React + Vite, Supabase (Postgres, auth, row-level security), any static host. Designed to run on free tiers.

## Setup (about 20 minutes)

### 1. Create the Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create a project. Pick the **Mumbai (ap-south-1)** region.
2. Open **SQL Editor**, paste all of [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql), and run it. This creates the tables, the security rules and the two default slots. Then run the other files in `supabase/migrations/` in number order (0002, 0003, 0004…).
3. Go to **Authentication > Sign In / Providers > Email** and:
   - turn **Confirm email** off (the app uses phone numbers, not real email addresses);
   - leave **Email** sign-in enabled.
4. Go to **Project Settings > API** and copy the **Project URL** and the **anon public** key.

### 2. Run it on your computer (optional)

```bash
cp .env.example .env.local    # paste the URL and anon key
npm install
npm run dev
```

### 3. Deploy

Any static host works. With **Cloudflare Pages** or **Vercel**:

1. Import this GitHub repository.
2. Build command `npm run build`, output folder `dist`.
3. Add environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Deploy. Every push to `main` redeploys automatically.

`public/_redirects` (Cloudflare Pages, Netlify) and `vercel.json` make page refreshes work on every route.

### 4. Make the vendor account

1. Open the deployed app and sign up with the vendor's phone number (any block and flat, e.g. `Shop` / `1`).
2. In Supabase **SQL Editor**, run (with the vendor's number):

   ```sql
   update public.profiles set is_admin = true, status = 'approved' where phone = '9876543210';
   ```

3. Sign out and back in. The vendor now sees **Runs, Residents, Products, Slots**.
4. Add the product list under **Products**, then share the app link in the community WhatsApp group.

## Daily use (vendor)

| When | What |
| --- | --- |
| Any time | **Residents**: approve new homes waiting for approval. |
| After the cutoff | **Runs > Pick list**: total quantity of each item to collect. |
| During delivery | **Runs > Delivery list**: grouped by block; tap **Delivered** and **Paid cash / Paid UPI**. |
| Weekly | **Residents > Unpaid**: send WhatsApp reminders. |
| Holidays | **Slots > No-delivery days**. |

Anyone can change their own PIN from **PIN** in the top bar (it asks for the current PIN).
A resident who forgets their PIN: **Residents > Reset PIN**, then tell them the new PIN.
If the vendor forgets theirs, run this in the Supabase SQL editor with the vendor's number and a new PIN:

```sql
update auth.users set encrypted_password = extensions.crypt('hd-pin-' || '4321', extensions.gen_salt('bf'))
where id = (select id from public.profiles where phone = '9876543210');
```

## Ordering rules

Enforced in the database (`place_order`), not only in the app:

- Only approved residents can order.
- Orders can be placed or changed until the slot's cutoff, up to 7 days ahead.
- Prices are taken from the product list at the time of ordering.
- A delivered order cannot be changed; an order with no items is cancelled.

Default slots: **Morning** 6:00 to 7:30 AM (order by 10:00 PM the day before) and **Evening** 5:00 to 6:30 PM (order by 1:00 PM the same day). All times are IST.

## Free-tier notes

- Supabase's free plan (500 MB database, 50,000 monthly active users) is far more than one community needs.
- Free Supabase projects pause after a week with no activity. Daily orders keep it awake; after a long break, restore it from the dashboard.
- Login uses phone + PIN instead of SMS codes, which are billed per message.
- Supabase login needs an email address, so the app stores each phone number as `<number>@phone.homedeliver.app`. No email is ever sent. If sign-up ever fails with "Email address is invalid", set `VITE_LOGIN_EMAIL_DOMAIN` to a domain you own and redeploy **before** anyone signs up (changing it later locks existing users out).
- PINs are 4 digits, so they protect a delivery list, not a bank account. Supabase rate-limits sign-in attempts.

## Tests

```bash
npm test                     # date, cutoff and formatting helpers
PGHOST=/tmp PGPORT=5432 PGUSER=postgres npm run test:db   # database rules, needs a local Postgres
```

The database tests load the migration into a throwaway database with a minimal stand-in for Supabase's `auth` schema and check cutoffs, approvals, permissions, pick lists, dues and PIN resets.

## UPI payments

There is no payment gateway and no fee. The vendor saves their UPI ID under **Residents > UPI payments**. Residents then see **Pay with UPI app** on My orders, which opens GPay, PhonePe, Paytm or any UPI app with the vendor's ID and the amount filled in. After paying they tap **I've paid**, which records one payment for exactly the deliveries and amount they were shown (the server refuses it if those have changed). The vendor sees each payment, with its amount, under **Residents > Check UPI payments**, finds it in their UPI app and taps **Received** (or **Not received**, which puts those deliveries back to unpaid). Deliveries in a payment waiting for review can't be marked paid or unpaid until it is reviewed. A business UPI ID works best, because some apps limit amount-filled payment links to personal IDs.
