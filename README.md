# TripSplit

Plan a trip together, keep shared expenses organized, and see who owes what.

**Open TripSplit:** [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app)

## What you can do

- **Sign in with Google or email and password.** Your first Google sign-in creates your TripSplit account; email sign-up may require confirmation.
- **Create or join shared trips.** Trip creators become admins. Share the trip's group code with your travelers; people who enter it send a join request that an admin must approve.
- **Plan an itinerary** with stops, dates, notes, transport modes, and optional travel-time notes.
- **See your route on a map.** Choose a location on the map when adding a stop, or enter its coordinates. Map tiles come from OpenStreetMap and need an internet connection.
- **Record shared expenses** in Indian rupees, choose who paid, and categorize each expense.
- **Track balances and suggested settlements.** TripSplit divides each expense equally among members who were part of the trip on that expense's date, then calculates the net balances.
- **Track settlement confirmations.** The payer can report a transfer as sent, or the recipient can mark an incoming suggested transfer as received. Confirmed payments reduce the outstanding balance.
- **Use the app on mobile or desktop.** The navigation and page layout adapt to smaller screens.
- **Explore a public demonstration.** The read-only Rajasthan sample shows route planning, expenses, late-joiner handling, balances, and a Day 6 spending summary without creating an account.

### Demonstration mode

Choose **Demonstration mode** on the home page to explore a sample Rajasthan trip. The displayed `gdg@iitp.ac.in` profile is illustrative only; it is not a real TripSplit account and does not have a password. Demo data is built in the browser; trip editing and invitations are disabled. As the sample admin and recipient, Aman can simulate marking incoming transfers as received; no UPI app, bank, payment provider, or database is contacted. The sample includes a hotel booking, Jaipur dinner, a Day 4 scooter rental, Neha joining on Day 4, route stops including Ajmer, and a Day 6 summary with spending charts and suggested settlements. The local place and food notes are examples, not live AI recommendations.

Choose **Usage mode** to sign in or create an account and work with your real trips.

## How to use TripSplit

### 1. Create your account

1. Open [TripSplit](https://tripsplit-staj.vercel.app).
2. Select **Continue with Google** and choose your Google account, or create an account with your name, email, and password.
3. If you already have a TripSplit account, use the same email address with Google sign-in.
4. If you sign up with email and confirmation is enabled, confirm your email before signing in.
5. Optionally add a UPI ID during email sign-up or later in **People**. Trip members can see it to pay you.

Never enter your UPI PIN or payment-app password on the TripSplit website.

### 2. Create a trip or request to join one

- **To create a trip:** On **Your trips**, fill in the trip name and dates, then select **Create trip**. You become its admin.
- **To invite others:** Open the trip's **People** section and share the group code. Keep the code within your group.
- **To join a trip:** Enter the code under **Join a trip** and select **Request to join**. You will see the request status on **Your trips**. You can open the shared trip after an admin approves your request.

### 3. Add stops to the route

Trip admins can open **Route** and use **Add a route stop** to enter a place, date, details, transport mode, and an optional travel-time note. To place the stop on the map, click or tap its location; the coordinates can also be entered manually. Coordinates are optional.

The map displays stops that have coordinates and draws a straight line between those plotted points in itinerary order. It is a planning map, not turn-by-turn navigation; transport and travel-time fields are notes entered by the trip admin.

### 4. Record shared expenses

1. Select **Add expense**.
2. Enter the amount, what it was for, category, date, and payer.
3. Submit the expense.

Expenses are split equally among the members whose trip membership covers the expense date. A person who joined later is not included in expenses from before they joined. The trip date range and member eligibility are used to prevent selecting an ineligible payer.

### 5. Check balances and settle up

Open **Balances** to see how much each person paid, their share, and the suggested transfers that settle the group's net balances. If you owe a member with a saved UPI ID, select **Pay now** to open a compatible UPI app with the payee and amount prefilled. After sending the transfer, select **I've paid**. The recipient can confirm it or mark it as not received. A recipient can also select **Mark received** on an incoming suggested transfer without waiting for the payer to report it. Only confirmed payments reduce the suggested balances.

Payment tracking is manual: TripSplit does not process payments or independently verify bank/UPI transactions. A recipient's confirmation is a record of what they report, not a payment-provider receipt. If **UPI ID not added** appears, ask that person to add their UPI ID in **People**.

### 6. Manage people and trip settings

In **People**, you can:

- See the members and their trip roles.
- Copy the group code to invite others.
- Add, update, or remove your own optional UPI ID.
- As an admin, approve or decline join requests.

Trip admins can also permanently delete their trip from **Your trips**. Deleting a trip removes its shared trip data and cannot be undone.

## Privacy and payment safety

- Trip access requires an account and, for shared trips, approved membership.
- UPI IDs are optional and are visible to people who share a trip with you.
- TripSplit never asks for or stores a UPI PIN or payment-app password.
- A UPI payment link only opens a payment app with details prefilled; it does not prove that a payment was completed.
- Payment statuses are reported by trip members and are not independently verified by a bank or payment provider.

## For project maintainers

### Supabase setup

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the migration files in filename order:
   - [`20261207000000_trip_collaboration.sql`](./supabase/migrations/20261207000000_trip_collaboration.sql)
   - [`20261207132000_trip_delete.sql`](./supabase/migrations/20261207132000_trip_delete.sql)
   - [`20261207133000_upi_payment_links.sql`](./supabase/migrations/20261207133000_upi_payment_links.sql)
   - [`20261207140000_trip_payment_tracking.sql`](./supabase/migrations/20261207140000_trip_payment_tracking.sql)
   - [`20261207141000_receiver_payment_confirmation.sql`](./supabase/migrations/20261207141000_receiver_payment_confirmation.sql)
3. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project's API settings. The publishable/anon key is intended for browser use; **never use a service-role key**.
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

To check the production build and tests:

```sh
npm run build
npm test
```

### Deploy

The production site is [tripsplit-staj.vercel.app](https://tripsplit-staj.vercel.app), deployed with Vercel from [this GitHub repository](https://github.com/dexsageIITP/tripsplit). Push changes to `main` to trigger a production deployment. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build-time environment variables in Vercel, add the deployed domain to Supabase Authentication's allowed site/redirect URLs, and redeploy after changing environment variables.

## Built with

Vite, React, TypeScript, Supabase, Leaflet, lucide-react, and Vitest.
