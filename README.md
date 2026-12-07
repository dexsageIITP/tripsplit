# TripSplit

A mobile-first trip planner prototype for shared routes, expenses, and clear group balances.

## Current build

- Supabase email/password accounts, email-confirmation support, and individual profiles.
- Shared trips with one-time 10-character group codes and admin-approved join requests.
- Row-level security for trip membership, join requests, itinerary stops, expenses, and splits.
- Shared expense balances and date-aware splits; members who join later are excluded from earlier expenses.
- Interactive OpenStreetMap view for route stops with coordinates.
- Map tiles are provided by OpenStreetMap and require an internet connection.

## Supabase setup

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/migrations/20261207000000_trip_collaboration.sql`](./supabase/migrations/20261207000000_trip_collaboration.sql).
3. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project’s API settings. The publishable/anon key is intended for browser use; **never use a service-role key**.
4. In Supabase Authentication settings, enable email/password and configure the site URL and redirect URLs for local development and your deployed domain. Email confirmation may need to be completed before the first sign-in.

## Run locally

```sh
npm install
npm run dev
npm run build
npm test
```

After signing up, create a trip and share its group code. People create their own account, submit the code, and can access the trip after an admin approves the request. Trip admins can add itinerary stops and approve or decline requests from the People view. Enter latitude and longitude for a stop if it should appear on the map.

## Deploy

Build the static site with `npm run build`, then deploy the `dist` directory to a static host. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build-time environment variables in the hosting provider, and add the deployed domain to Supabase Authentication’s allowed site/redirect URLs. Redeploy after changing environment variables.

## Money rules

Money is stored as integer paise. Amount input is parsed from a string, and all split arithmetic stays in integer minor units. An expense includes only trip members whose inclusive membership dates contain its date. The settlement preview operates on net balances, so circular balances cancel; it finds the minimum transfer count for groups of up to 16 non-zero balances and uses a valid greedy plan above that limit.

## Built with

Vite, React, TypeScript, Supabase, Leaflet, lucide-react, and Vitest.
