# TripSplit

Plan a trip together, keep shared expenses organized, and see who owes what.

**Open TripSplit:** [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app)

## How TripSplit works

TripSplit opens directly on the sign-in screen (with the GitHub repository link centered at the bottom). Once signed in, travelers create or join shared trips, edit multi-stop itineraries on a map, log shared expenses in their trip's base currency, manage participation windows, and coordinate manual UPI settlements with two-step confirmation.

```mermaid
flowchart LR
    A["Sign-In Screen (Google OAuth or Email)"] --> B["Your Trips (Create or Join via Code / Invite Link)"]
    B --> C["4-Tab Trip Workspace"]
    C --> D["Expenses: Equal or Exact Splits + Date Windows"]
    C --> E["Route: Multi-Stop Map + Travel Modes & Times"]
    C --> F["Balances: Debt Simplification + UPI + Trip Report"]
    C --> G["People: Invite Link, Group Code, UPI ID & Leave/Rejoin"]
```

## Architecture

- **Frontend SPA (`React 19`, `TypeScript`, `Vite`):** Deployed on Vercel ([tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app)) as an installable PWA. `src/AuthApp.tsx` manages Supabase authentication, the trip picker, and debounced Realtime WebSocket subscriptions; `src/App.tsx` renders the 4-tab trip workspace.
- **Financial & Settlement Engine (`src/lib/money.ts`, `src/lib/upi.ts`):** Converts amounts into integer minor units (paise/cents), filters participants by inclusive membership windows (`active_from` through `active_until`), distributes equal-split remainders deterministically, supports exact per-person splits, and minimizes transfers with `simplifyDebts`.
- **Mapping & Routes (`src/TripMap.tsx`, `src/lib/road-routing.ts`, `Leaflet`, `OpenStreetMap`):** Displays plotted itinerary stops with numbered markers and route lines, and lets trip admins click the map to set stop coordinates.
- **Backend (`Supabase Auth`, `PostgreSQL`, `RLS`, `Realtime`):** Enforces trip isolation with Row-Level Security, routes all mutations through `SECURITY DEFINER` RPCs, and synchronizes live changes across connected members.

```mermaid
flowchart TB
    Browser["Browser SPA / PWA (Vercel)"] -->|JWT + Anon Key| Auth["Supabase Auth"]
    Browser -->|PostgREST SELECT via RLS| DB[("PostgreSQL")]
    Browser -->|SECURITY DEFINER RPCs| DB
    DB -->|Realtime postgres_changes| Browser
    Browser -->|Map Tiles & Route Lookup| OSM["OpenStreetMap / Routing"]
```

## What you can do

- **Sign in directly with Google or email and password.** Your first Google sign-in creates your TripSplit account; email sign-up may require confirmation and accepts an optional UPI ID.
- **Create and manage trips.** Set a trip name, origin, destination, date range, and base currency. Admins can update settings, close a trip, and permanently delete trips.
- **Invite travelers with a shareable link or group code.** A code or invite link (`?join=CODE`) creates a join request; admins can approve or decline it, and requesters can see its status.
- **Plan and edit a multi-stop route.** Add, edit, remove, and reorder stops, including inserting one in the middle of an existing route. Set travel mode for each leg, planned arrival and departure times, stay duration, notes, and optional map coordinates.
- **Manage participation windows and leave/rejoin.** Join requests record the approval time. Members or admins can set a traveler's last active date so they are excluded from later expenses, and members who leave can rejoin with the group code while preserving their history.
- **View your route on an interactive map.** Stops with coordinates appear on an OpenStreetMap-based map with markers and a route line. The map needs an internet connection and is not turn-by-turn navigation.
- **Record shared expenses** in the trip's base currency, including title, category, date, payer, and selected participants. Choose an equal split or enter exact amounts per person. Admins can include a member in an earlier expense, and fixed costs can be booked in advance.
- **See live balances and settle-up suggestions.** Review total spending, what each person paid and consumed, your balance, and a suggested set of transfers.
- **Close a trip for a final report.** Admins can close a trip to display total cost, per-person paid-versus-consumed amounts, category and day charts, and a minimized settlement plan.
- **Copy a recipient's UPI ID** from the settlement plan and enter it in your chosen UPI app. Add, update, or remove your own optional UPI ID in **People**.
- **Track payment reports and confirmations.** The payer reports a transfer as sent; the recipient can then confirm it or report it as not received. Payment activity is listed in the trip, and only confirmed payments reduce the outstanding balance.
- **Keep shared trips up to date.** Trip changes are synchronized in real time for members, and the navigation and page layout adapt to mobile and desktop screens.

## How to use TripSplit

### 1. Sign in or create your account

1. Open [TripSplit](https://tripsplit-staj.vercel.app) to go straight to the sign-in screen.
2. Select **Continue with Google** and choose your Google account, or switch to **Create Account** to sign up with your name, email, password, and an optional UPI ID.
3. If you already have a TripSplit account, use the same email address with Google sign-in.
4. If you sign up with email and confirmation is enabled, confirm your email before signing in.
5. You can add, update, or remove your optional UPI ID later in **People**. Trip members can see it to pay you.

Never enter your UPI PIN or payment-app password on the TripSplit website.

### 2. Create a trip or request to join one

- **To create a trip:** On **Your Trips**, fill in the trip name, origin, destination, dates, and currency, then select **Create Trip**. You become its admin.
- **To invite others:** Open the trip's **People** section and copy its shareable invite link or group code. Keep them within your group.
- **To join a trip:** Enter the code under **Join a Trip** (or open an invite link) and select **Request to Join**. You will see the request status on **Your Trips**. You can open the shared trip after an admin approves your request.

```mermaid
sequenceDiagram
    actor Admin as Trip Admin
    actor Member as Invited Traveler
    participant App as TripSplit Web App
    participant RPC as Supabase RPCs

    Admin->>App: Create trip (name, origin, destination, dates, currency)
    App->>RPC: create_trip() -> assigns admin + join_code
    Admin-->>Member: Share invite link or group code
    Member->>App: Submit code -> Request to Join
    App->>RPC: request_to_join(join_code) -> status 'pending'
    Admin->>App: People tab -> Approve request
    App->>RPC: review_join_request(id, true) -> activates membership window
    RPC-->>Member: Realtime update unlocks trip workspace
```

### 3. Add stops to the route

Trip admins can open **Route** to add, edit, remove, and reorder stops. Add a place, its travel mode from the previous stop, planned arrival and departure times, duration of stay, notes, and optional map coordinates. New stops can be inserted before any existing stop, including in the middle of a route.

The map displays stops that have coordinates and draws a route line between those plotted points in itinerary order. It is a planning map, not turn-by-turn navigation; transport and travel-time fields are notes entered by the trip admin.

### 4. Record shared expenses

1. Select **Add Expense**.
2. Enter the amount, what it was for, category, date, and payer.
3. Submit the expense.

Choose an equal split or enter exact amounts. Select only the people sharing that expense; equal splits distribute remaining minor units deterministically so the shares sum exactly to the total. People who joined later or left earlier are excluded by default. An admin can explicitly include them in an earlier expense. Mark bookings and other known-in-advance costs as fixed expenses.

### 5. Check balances and settle up

Open **Balances** to see how much each person paid, their share, and the suggested transfers that settle the group's net balances. If you owe a member with a saved UPI ID, select **Copy UPI ID**, then enter it in your UPI app and verify the recipient and amount before paying. After sending the transfer, select **I've Paid**. This creates a `pending` payment. TripSplit considers a payment complete only after the payer reports it and the recipient accepts it by selecting **Mark Received** in the payment panel. The recipient can instead report it as not received (`declined`). Only `confirmed` payments reduce the suggested balances.

```mermaid
stateDiagram-v2
    [*] --> Suggested: simplifyDebts() transfer
    Suggested --> Pending: Payer clicks "I've Paid" (create_trip_payment)
    Pending --> Confirmed: Recipient clicks "Mark Received"
    Pending --> Declined: Recipient clicks "Not Received"
    Confirmed --> [*]: Balances reduced
    Declined --> Suggested: Balance unchanged
```

When the trip is finished, an admin can select **Close Trip and View Report**. The report shows trip cost, per-person paid and consumed amounts, category and day charts, and the minimized settlement plan. Closing freezes trip, route, membership, and expense editing.

Payment tracking is manual: TripSplit does not process payments or independently verify bank/UPI transactions. A recipient's confirmation is a record of what they report, not a payment-provider receipt. If **UPI ID not added** appears, ask that person to add their UPI ID in **People**.

### 6. Manage people and trip settings

In **People**, you can:

- See the members, their trip roles, and active/left status.
- Copy the invite link or group code to invite others.
- Add, update, or remove your own optional UPI ID.
- Set your (or as an admin, a member's) last active date, or leave an active trip as a member.
- As an admin, approve or decline join requests.

Trip admins can also permanently delete their trip from **Your Trips**. Deleting a trip removes its shared trip data and cannot be undone.

## Privacy and payment safety

- Trip access requires an account and, for shared trips, approved membership enforced by PostgreSQL Row-Level Security (RLS).
- Direct table mutations on shared trip records are restricted; writes go through validated `SECURITY DEFINER` RPCs.
- UPI IDs are optional and are visible to people who share a trip with you.
- TripSplit never asks for or stores a UPI PIN or payment-app password.
- Copying a UPI ID does not initiate a payment. Verify the recipient and amount in your UPI app before sending.
- TripSplit does not process payments or independently verify bank/UPI transactions. Payment statuses are reports from trip members, not payment-provider receipts.

## For project maintainers

### Supabase setup

1. Create a Supabase project.
2. In the Supabase SQL Editor, run all migration files in filename order:
   - [`20261207000000_trip_collaboration.sql`](./supabase/migrations/20261207000000_trip_collaboration.sql)
   - [`20261207132000_trip_delete.sql`](./supabase/migrations/20261207132000_trip_delete.sql)
   - [`20261207133000_upi_payment_links.sql`](./supabase/migrations/20261207133000_upi_payment_links.sql)
   - [`20261207140000_trip_payment_tracking.sql`](./supabase/migrations/20261207140000_trip_payment_tracking.sql)
   - [`20261207141000_receiver_payment_confirmation.sql`](./supabase/migrations/20261207141000_receiver_payment_confirmation.sql)
   - [`20261207142000_require_sender_report_before_receipt.sql`](./supabase/migrations/20261207142000_require_sender_report_before_receipt.sql)
   - [`20261208150000_problem_statement_features.sql`](./supabase/migrations/20261208150000_problem_statement_features.sql)
   - [`20261209130000_member_exit_and_rejoin.sql`](./supabase/migrations/20261209130000_member_exit_and_rejoin.sql)
   - [`20261209140000_require_admin_to_reactivate_member.sql`](./supabase/migrations/20261209140000_require_admin_to_reactivate_member.sql)
3. Copy [`.env.example`](./.env.example) to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project's API settings. The publishable/anon key is intended for browser use; **never use a service-role key**.
4. In Supabase Authentication, enable email/password and the Google provider. Configure Google's OAuth client credentials and add the callback URL shown in Supabase to the Google OAuth client's authorized redirect URIs. Set Supabase's Site URL to `https://tripsplit-staj.vercel.app` and add `https://tripsplit-staj.vercel.app/**`, `http://localhost:5173/**`, and `http://127.0.0.1:5173/**` to the redirect allowlist. See the [Supabase Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) and [redirect URL guide](https://supabase.com/docs/guides/auth/redirect-urls).

#### Google sign-in troubleshooting

- Keep the Google client ID and its matching client secret configured in Supabase's Google provider settings. Never commit or share the client secret; if it is exposed, rotate it and update Supabase.
- If Supabase reports `Unable to exchange external code`, check that the client ID and secret belong to the same current Google OAuth client, then save the provider settings again.
- While Google's consent screen is in Testing, add each account that needs to sign in as a test user in Google Auth Platform.

### Run locally

```sh
npm install
npm run dev
```

To check linting, the production build, and tests:

```sh
npm run lint
npm run build
npm test
```

### Deploy

The production site is [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app), deployed with Vercel from [this GitHub repository](https://github.com/dexsageIITP/tripsplit). Apply the Supabase migrations to the project before deploying the updated client; the client uses its trip, route, membership, and expense fields and RPCs. Then push changes to `main` to trigger a production deployment. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build-time environment variables in Vercel, add the deployed domain to Supabase Authentication's allowed site/redirect URLs, and redeploy after changing environment variables.

### Install as an app

TripSplit is a progressive web app. On a supported browser, open the deployed site and choose **Install app** or **Add to Home Screen** from the browser menu. The installed app opens in its own window and caches the app shell and previously loaded static assets for offline launching. Trip data, sign-in, and shared updates still need an internet connection.

## Built with

Vite, React, TypeScript, Supabase, Leaflet, lucide-react, and Vitest.
