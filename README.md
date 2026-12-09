<div align="center">

![TripSplit — Travel Together. Settle Simply.](./docs/images/hero-banner.svg)

<p>
  <a href="https://tripsplit-staj.vercel.app"><img src="https://img.shields.io/badge/Live_App-tripsplit--staj.vercel.app-4b3fd6?style=for-the-badge&logo=vercel&logoColor=white" alt="Live App" /></a>
  <img src="https://img.shields.io/badge/React_19_+_TypeScript-14095e?style=for-the-badge&logo=react&logoColor=white" alt="React 19 + TypeScript" />
  <img src="https://img.shields.io/badge/Supabase_RLS_+_Realtime-15803d?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase RLS + Realtime" />
  <img src="https://img.shields.io/badge/Leaflet_+_OpenStreetMap-ff8a2b?style=for-the-badge&logo=leaflet&logoColor=white" alt="Leaflet + OpenStreetMap" />
</p>

**Plan multi-stop trips together, split shared expenses fairly by participation dates, and settle balances with two-step UPI confirmation.**

[Open TripSplit](https://tripsplit-staj.vercel.app) · [Explore Architecture](#how-tripsplit-works) · [Setup & Deploy](#for-project-maintainers)

</div>

---

## How TripSplit Works

TripSplit opens directly on the sign-in screen (with the GitHub repository link centered at the bottom). Once signed in, your crew plans routes on an interactive map, records bills in your trip's base currency, respects when travelers join or leave, and settles up with minimal transfers.

![TripSplit End-to-End Flow and Production Stack](./docs/images/architecture-flow.svg)

### Live System Flow

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#efedfc', 'primaryTextColor': '#14095e', 'primaryBorderColor': '#4b3fd6', 'lineColor': '#4b3fd6', 'secondaryColor': '#fff8f1', 'tertiaryColor': '#f2fbf5'}}}%%
flowchart LR
    A(["Traveler Browser / PWA"]) -->|OAuth or Email| B["Supabase Auth"]
    A -->|Read via RLS| C[("PostgreSQL")]
    A -->|Validated RPCs| C
    C -->|Live Changes| D(("Realtime Channels"))
    D -->|Auto Refresh| A
    A -->|Tiles & Road Legs| E["OpenStreetMap & OSRM"]
```

---

## Core Features at a Glance

### 1. Direct Sign-In, Trip Creation & Crew Approvals

- **Instant Account Access:** Sign in with **Continue with Google** or email and password, with an optional **UPI ID** during sign-up.
- **Trip Management:** Create trips with an **origin**, **destination**, **date range**, and **base currency** (`INR`, `USD`, `EUR`, `GBP`, `CAD`, `AUD`). Admins can update trip settings, close finished trips, or permanently delete trips.
- **Invite Links & Group Codes:** Share a 10-character group code or `?join=CODE` link from **People**. Requesters track live approval status on **Your Trips**, and approved members join with an active date window.
- **Leave & Rejoin Support:** Members can set a **Last Active Day** or leave an active trip while keeping past expense and payment history intact, then rejoin later via admin approval.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'actorBkg': '#efedfc', 'actorBorder': '#4b3fd6', 'actorTextColor': '#14095e', 'signalColor': '#4b3fd6', 'noteBkgColor': '#fff8f1', 'noteBorderColor': '#ff8a2b'}}}%%
sequenceDiagram
    actor Admin as Trip Admin
    actor Friend as Invited Traveler
    participant App as TripSplit Web App
    participant DB as Supabase RPCs

    Admin->>App: Create Trip (origin, destination, dates, currency)
    App->>DB: create_trip() generates unique join code
    Admin-->>Friend: Shares invite link or group code
    Friend->>App: Opens invite link and requests to join
    App->>DB: request_to_join() records pending request
    Admin->>App: Approves request in People tab
    App->>DB: review_join_request() activates membership window
    DB-->>Friend: Realtime update unlocks shared trip
```

---

### 2. Multi-Stop Route Planner & Road Map

![TripSplit Multi-Stop Route Planner and Live Map Engine](./docs/images/route-map-workflow.svg)

- **Flexible Stop Editing:** Trip admins can insert stops anywhere between origin and destination, edit arrival/departure timestamps and stay durations, reorder intermediate stops, or remove them.
- **Road Routing with Graceful Fallback:** `RouteMap` fetches driving, cycling, and walking paths via OSRM (`routing.openstreetmap.de`) and draws dashed transit lines for trains, flights, or unavailable legs.
- **Tap-to-Pin Coordinates:** Click or tap the interactive map picker (or enter latitude/longitude manually) to place stops visually.

---

### 3. Date-Eligible Expense Splitting & Minimal Transfers

![TripSplit Fair Date-Window Splitting and Minimal Transfers](./docs/images/expense-split-visual.svg)

- **Exact Integer Minor Units:** All currency math runs in integer paise/cents (`src/lib/money.ts`) to prevent floating-point rounding drift.
- **Equal or Exact Splits:** Split bills equally (with deterministic FNV-1a remainder distribution so shares always sum to the exact total) or enter custom per-person amounts. Mark advance bookings as **Fixed Costs**.
- **Late-Joiner & Early-Leaver Protection:** Only members active on the expense date are included by default (with an explicit admin override when needed).
- **Exact Debt Simplification:** `simplifyDebts` partitions balances into zero-sum subgroups (bitmask DP for up to 16 unsettled members, greedy matching above) to minimize total transfers.
- **Final Trip Report:** Closing a trip locks edits and unlocks **Trip Spending Analysis** with per-person paid vs. consumed totals, category breakdown bars, daily spending columns, and the minimized settlement plan.

---

### 4. Zero-Custody UPI Settlement Handshake

![TripSplit Two-Step Manual UPI Settlement Handshake](./docs/images/upi-settlement-flow.svg)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#efedfc', 'primaryBorderColor': '#4b3fd6', 'primaryTextColor': '#14095e'}}}%%
stateDiagram-v2
    [*] --> Suggested: Settlement plan lists transfer
    Suggested --> Pending: Payer clicks "I've Paid"
    Pending --> Confirmed: Recipient clicks "Mark Received"
    Pending --> Declined: Recipient clicks "Not Received"
    Confirmed --> [*]: Outstanding balance reduced
    Declined --> Suggested: Balance stays unchanged
```

> [!IMPORTANT]
> **Privacy & Payment Safety:** TripSplit never asks for or stores a UPI PIN or payment-app password, and never processes bank transfers. Copying a UPI ID only puts the recipient's `name@bank` handle on your clipboard—always verify the recipient and amount inside your UPI app before paying.

---

## Security & Realtime Architecture

- **Row-Level Security Everywhere:** Users can only query trips, stops, expenses, splits, payments, and fellow members' optional UPI IDs for trips where they are currently active members.
- **Locked Direct Writes:** Direct `INSERT`, `UPDATE`, and `DELETE` privileges on shared trip tables are revoked from client sessions; all mutations pass through `SECURITY DEFINER` PostgreSQL RPCs with `set search_path = ''` and row-level locks (`FOR UPDATE`).
- **Live Multi-User Sync:** Scoped Supabase Realtime WebSocket channels refresh active trip workspaces and membership lists automatically whenever a teammate adds an expense, updates a stop, approves a join request, or confirms a payment.

---

## For Project Maintainers

### Supabase Setup

1. Create a Supabase project.
2. Run all migration files in [`supabase/migrations`](./supabase/migrations) in filename order inside the Supabase SQL Editor:
   - [`20261207000000_trip_collaboration.sql`](./supabase/migrations/20261207000000_trip_collaboration.sql)
   - [`20261207132000_trip_delete.sql`](./supabase/migrations/20261207132000_trip_delete.sql)
   - [`20261207133000_upi_payment_links.sql`](./supabase/migrations/20261207133000_upi_payment_links.sql)
   - [`20261207140000_trip_payment_tracking.sql`](./supabase/migrations/20261207140000_trip_payment_tracking.sql)
   - [`20261207141000_receiver_payment_confirmation.sql`](./supabase/migrations/20261207141000_receiver_payment_confirmation.sql)
   - [`20261207142000_require_sender_report_before_receipt.sql`](./supabase/migrations/20261207142000_require_sender_report_before_receipt.sql)
   - [`20261208150000_problem_statement_features.sql`](./supabase/migrations/20261208150000_problem_statement_features.sql)
   - [`20261209130000_member_exit_and_rejoin.sql`](./supabase/migrations/20261209130000_member_exit_and_rejoin.sql)
   - [`20261209140000_require_admin_to_reactivate_member.sql`](./supabase/migrations/20261209140000_require_admin_to_reactivate_member.sql)
3. Copy [`.env.example`](./.env.example) to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. **Never expose a service-role key in client environment variables.**
4. In **Supabase Authentication**, enable **Email/Password** and **Google** providers, set the Site URL to `https://tripsplit-staj.vercel.app`, and add `https://tripsplit-staj.vercel.app/**`, `http://localhost:5173/**`, and `http://127.0.0.1:5173/**` to the redirect allowlist.

> [!TIP]
> **Google Sign-In Troubleshooting:** Ensure the Google client ID and secret in Supabase belong to the same active OAuth client, add Supabase's callback URL to Google's authorized redirect URIs, and register test accounts in Google Auth Platform while the consent screen is in Testing.

### Run Locally & Verify

```sh
npm install
npm run dev
```

Run linting, TypeScript + production bundle build, and unit tests:

```sh
npm run lint
npm run build
npm test
```

### Deploy & Install as PWA

- **Vercel Production:** Deployed from `main` at [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app). Apply new Supabase migrations before pushing client updates to `main`, and configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel project settings.
- **Installable App:** Open the deployed site in a supported browser and select **Install app** or **Add to Home Screen** to launch TripSplit in its own app window.
