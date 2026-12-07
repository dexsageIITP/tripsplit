# TripSplit

A mobile-first trip planner prototype for shared routes, expenses, and clear group balances.

**Live website:** [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app)

## Current build

- Supabase email/password accounts, email-confirmation support, and individual profiles.
- Optional UPI IDs for trip members, with prefilled payment links for calculated settlement transfers.
- Shared trips with one-time 10-character group codes and admin-approved join requests.
- Admins can permanently delete their trips and all associated trip data.
- Row-level security for trip membership, join requests, itinerary stops, expenses, and splits.
- Shared expense balances and date-aware splits; members who join later are excluded from earlier expenses.
- Interactive OpenStreetMap route view and a clickable map picker for new stops.
- Map tiles are provided by OpenStreetMap and require an internet connection.

## Supabase setup

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the files in `supabase/migrations/` in filename order, including [`20261207000000_trip_collaboration.sql`](./supabase/migrations/20261207000000_trip_collaboration.sql), [`20261207132000_trip_delete.sql`](./supabase/migrations/20261207132000_trip_delete.sql), and [`20261207133000_upi_payment_links.sql`](./supabase/migrations/20261207133000_upi_payment_links.sql).
3. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project’s API settings. The publishable/anon key is intended for browser use; **never use a service-role key**.
4. In Supabase Authentication settings, enable email/password and configure the site URL and redirect URLs for local development and your deployed domain. Email confirmation may need to be completed before the first sign-in.

## Run locally

```sh
npm install
npm run dev
npm run build
npm test
```

After signing up, create a trip and share its group code. People create their own account, submit the code, and can access the trip after an admin approves the request. Trip admins can add itinerary stops, choose map locations, approve or decline requests, and delete trips from the trip list. Enter latitude and longitude manually if preferred. UPI IDs are optional during signup and can be added or changed in the People tab; they are visible only to members who share a trip.

On the Balances tab, a debtor can open their UPI app with the recipient and calculated amount prefilled. The app never asks for or handles a UPI PIN/password. UPI intent links do not confirm payment back to TripSplit, so verify payments separately.

## Deploy

The live site is [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app), deployed through Vercel from this GitHub repository. Push changes to `main` to trigger a production deployment. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build-time environment variables in Vercel, and add the deployed domain to Supabase Authentication’s allowed site/redirect URLs. Redeploy after changing environment variables.

## Money rules

Money is stored as integer paise. Amount input is parsed from a string, and all split arithmetic stays in integer minor units. An expense includes only trip members whose inclusive membership dates contain its date. The settlement preview operates on net balances, so circular balances cancel; it finds the minimum transfer count for groups of up to 16 non-zero balances and uses a valid greedy plan above that limit.

## Built with

Vite, React, TypeScript, Supabase, Leaflet, lucide-react, and Vitest.
