# 🧭 TripSplit — Operation Playbook

| | |
|---|---|
| **Event** | GDG IIT Patna × Hack2Skill · solo · 1-day hackathon |
| **Kick-off** | Mon **7 Dec 2026, 09:00 IST** |
| **Hard deadline** | Tue **8 Dec 2026, 18:00 IST** → ~**33 h wall-clock** (≈ 23 h of real building after sleep + food) |
| **Mission** | Ship a **live, multi-user, mobile-first** trip planner: multi-stop routes, late-joiner-aware expense splitting, live balances, and a minimised-transactions settlement. Then add a few extras that *actually work on the deployed site*. |

> **How to use this file:** read §0–§3 once (10 min). Then live in **§17 (battle plan)**, **§4–§5 (checklists)** and **§22 (submission checklist)**. Everything else is reference — open it when you hit that feature.

---

## Table of contents

0. [TL;DR](#0-tldr)
1. [Rules, constraints & the clock](#1-rules-constraints--the-clock)
2. [Scoring strategy & priority legend](#2-scoring-strategy--priority-legend)
3. [Decision log (locked) & permission matrix](#3-decision-log-locked--permission-matrix)
4. [Requirements traceability matrix](#4-requirements-traceability-matrix)
5. [Edge-case matrix → tests](#5-edge-case-matrix--tests)
6. [Tech stack](#6-tech-stack)
7. [Architecture & repo layout](#7-architecture--repo-layout)
8. [Data model (SQL)](#8-data-model-sql)
9. [Security, RLS & RPCs](#9-security-rls--rpcs)
10. [Money engine spec](#10-money-engine-spec)
11. [Route planning spec](#11-route-planning-spec)
12. [Realtime & concurrency](#12-realtime--concurrency)
13. [Frontend: design system, screens, flows, states](#13-frontend-design-system-screens-flows-states)
14. [End-of-trip analysis screen](#14-end-of-trip-analysis-screen)
15. [Extra features ladder](#15-extra-features-ladder)
16. [Demo trip & seed data](#16-demo-trip--seed-data)
17. [Hour-by-hour battle plan + cut ladder](#17-hour-by-hour-battle-plan--cut-ladder)
18. [Testing & QA](#18-testing--qa)
19. [Deployment & ops](#19-deployment--ops)
20. [README skeleton (graded!)](#20-readme-skeleton-graded)
21. [Demo video storyboard (2 min)](#21-demo-video-storyboard-2-min)
22. [Submission checklist](#22-submission-checklist)
23. [Risk register](#23-risk-register)
24. [Appendix: snippets & gotchas](#24-appendix-snippets--gotchas)

---

## 0. TL;DR

1. **Stack:** Vite + React + TypeScript + Tailwind SPA on **Vercel**; **Supabase** (Postgres + Auth + Realtime), region **Mumbai** for India latency.
2. **Money = integer paise.** Never floats. Balances are **derived, never stored**. Split/settlement logic is **pure, unit-tested TypeScript** and re-validated by DB constraints. **No LLM anywhere near money.**
3. **Late-joiner rule:** each member has `active_from` / `active_until` (day-granular, trip timezone). Default participants = eligible members. Only an **Admin** can force-include someone outside their window, per expense.
4. **Route:** stops ordered by a **fractional-index key** (concurrent inserts never collide). Travel mode is stored on the **departing stop** (`mode_to_next`). First stop = origin, last = destination (derived).
5. **Auth:** Supabase **anonymous sign-in + display name** = zero friction for evaluators; optional Google upgrade.
6. **Invite:** 6-char join code + `/join/CODE` link + QR + Web Share API.
7. **Deploy v1 in the first ~5 hours** and redeploy at every checkpoint. Never "deploy at the end".
8. **"Try Demo"** button clones a pre-filled *Rajasthan Trip* per evaluator (they can break it freely).
9. **Extras shortlist:** UPI pay links + QR, Leaflet map, percent/shares splits, activity feed, WhatsApp share, (Gemini suggestions if time).
10. **Feature freeze 16:30 on 8 Dec. Submit by 17:30. 30-min buffer.**
11. **README is graded:** must explain late-joiner + settlement logic, list extras, include screenshots + `.env.example`.
12. **Zero secrets in git.** `.env*` ignored from the first commit.

---

## 1. Rules, constraints & the clock

| Rule (from PS §10) | What it means for you |
|---|---|
| Solo competition | Everything you submit is yours. No teammates' code. |
| Code written **inside the event window** | First commit **after 09:00 IST, 7 Dec**. This playbook is a plan, not code — but write all SQL/TS fresh in the repo during the window. Commit every 30–45 min so history proves in-window work. |
| Libraries/boilerplate allowed **if declared** | Keep a "Built with / boilerplate" section in the README (Vite template, shadcn/ui, etc.). If you use an AI coding assistant, check the organisers' stance and declare it if allowed or unclear. |
| Plagiarism → disqualification | Don't fork a Splitwise clone. Implement the engine yourself. |
| Exposed keys/secrets → penalties | `.env` ignored, `.env.example` with placeholders, scan history before submit (§22). |
| Dead deployment link → heavy penalty | Supabase free projects can pause when idle → add a keep-alive (§19). Test the live URL in an incognito window before submitting. |
| Evaluators may run hidden **Section 5** scenarios on the live site | The edge-case matrix (§5) is your acceptance test suite. |
| Extras count **only if** they work on the deployed site **and** are in the README | Don't build extras that need local-only setup. List each one in the README. |

**Key times (IST)**

| Milestone | Time |
|---|---|
| Kick-off | Mon 7 Dec, 09:00 |
| Gate A — live URL, create/join working | Mon 7 Dec, ~15:30 |
| Gate B — expenses + balances live | Mon 7 Dec, ~22:15 |
| Sleep | Tue 8 Dec 00:30 → 07:00 (non-negotiable) |
| Gate C — all P0 done incl. close + analysis | Tue 8 Dec, ~12:00 |
| **Feature freeze** | Tue 8 Dec, **16:30** |
| **Submit** | Tue 8 Dec, **17:30** |
| Deadline | Tue 8 Dec, **18:00** |

> If you're reading this already some hours into the window: compress Phases 0–2 and use the **cut ladder (§17)** to decide what to drop. Don't try to "catch up" by skipping tests on the money engine.

---

## 2. Scoring strategy & priority legend

The PS doesn't publish weights, so infer from emphasis. **Order of value: correctness → completeness of Section 4 → Section 5 hidden tests → responsive polish → live deployment + README → extras (quality > quantity).**

| Tag | Meaning | Examples |
|---|---|---|
| **P0** | Section 4 core. Base score. Must work on the live site. | create trip, join, route CRUD, expenses (equal/exact), late-joiner, balances, close + analysis + settlement, responsive UI, deployment, README |
| **P1** | Explicitly rewarded or strongly implied | realtime sync (named bonus), pre-filled demo trip, 2-min video, loading/empty/error states, admin override |
| **P2** | High-value extras | UPI links + QR, map view, percent/shares splits, activity feed, WhatsApp share |
| **P3** | Stretch | Gemini suggestions, PWA, multi-currency, receipt upload, CSV/PDF export |

**Evaluator mindset to design for:** they'll open the URL on a phone or laptop, want to see something in < 30 s (→ *Try Demo*), then poke edge cases from §5 (→ *every one must behave*), then read the README for the logic explanation.

---

## 3. Decision log (locked) & permission matrix

Decide once. Don't relitigate at 3 a.m.

| # | Topic | Decision | Why |
|---|---|---|---|
| D1 | Money representation | **Integer minor units (paise)**: `bigint` in Postgres, `number` (integer) in TS. Parse user input from strings, never `parseFloat * 100`. | Floats break "totals always match exactly". |
| D2 | Eligibility granularity | **Day-level in the trip's timezone.** Joined on Day 4 → charged for Day 4 onward. `active_until` is **inclusive** (left after Day 5 → Day 5 charged, Day 6 not). | Matches the PS sample (Neha joins Day 4, is charged for Day-4 scooter). Time-of-day comparisons are fragile and confusing. |
| D3 | Balances | **Derived from expenses + splits on every read.** Never stored. | Zero drift, trivially correct after edits/deletes. |
| D4 | Route model | First stop = origin, last = destination (**derived from order**). Mode stored as `mode_to_next` on the departing stop. | "Add stop in the middle" is just an insert; no legs table to repair. |
| D5 | Stop ordering | **Fractional index key** (`position text`, collation "C"). | Concurrent inserts/reorders don't need renumbering → no corruption. |
| D6 | Auth | **Supabase anonymous sign-in + display name**; optional Google link later. | Evaluators can join in 5 s. |
| D7 | Admin override | Admin can include an ineligible member in a specific expense; stored as `expense_splits.forced = true` and shown with a badge. | PS 4.3.3. |
| D8 | Closing a trip | Admin only. Status → `closed`; all writes blocked by RLS/RPC; analysis computed from live data and also frozen into `closed_snapshot`. Admin can **reopen**. | PS 4.5 + safety net. |
| D9 | Fixed costs | A normal expense with `is_fixed_cost = true`; **future dates allowed**; optional `stop_id`. Counts in balances immediately (payer already paid). | Keeps one expense pipeline. |
| D10 | Deletes | **Soft delete** (`deleted_at`) + activity log. Excluded from all computations. | Undo + audit + realtime DELETE payloads are lossy otherwise. |
| D11 | Currency | One **base currency** per trip (P0). Multi-currency (manual FX) is P3. | Scope control. |
| D12 | Rounding | Equal split: `floor(total/n)`, remainder paise handed out **one each, deterministically**. Weighted splits: **largest remainder method**. | Σ shares = total, always. |
| D13 | LLM | Gemini (if used) **only for suggestions**, key server-side in a Vercel function, results cached, failures non-fatal. | PS §7: LLM never calculates money. |
| D14 | Payer | Payer must be a trip member but **need not be in the split** (paying on behalf of others is legal). | Real trips. |
| D15 | Ghost members | Admin can add a named person with no account (P1). | Friends who never open the app. |
| D16 | Dates | Store dates as `YYYY-MM-DD` strings/`date` columns. **Never** do eligibility with `new Date("2026-12-07")` (UTC parsing trap). | Off-by-one-day bugs kill the late-joiner rule. |

### Permission matrix

| Action | Admin | Member |
|---|:---:|:---:|
| Create trip (becomes Admin) | ✅ | — |
| Edit trip settings (name, dates, currency) | ✅ | ❌ |
| Invite / see join code | ✅ | ✅ (read-only code) |
| Promote/demote, remove, mark member as left, edit a member's window | ✅ | ❌ |
| Mark **self** as left | ✅ | ✅ |
| Add / edit / delete / reorder **stops**, change modes | ✅ | ✅ |
| Add expense | ✅ | ✅ |
| Edit / delete expense | ✅ (any) | only if creator or payer |
| Force-include an ineligible member in an expense | ✅ | ❌ |
| Close / reopen trip | ✅ | ❌ |
| View balances, analysis, activity | ✅ | ✅ |

Safeguard: the **last admin can't leave/demote themselves** — they must promote someone first.

---

## 4. Requirements traceability matrix

Tick `✔` only when it works **on the deployed URL**.

### 4.1 Trip & group management

| # | Requirement | Implementation | Done when | ✔ |
|---|---|---|---|---|
| 4.1.1 | Create trip: name, origin, destination, dates, base currency | `create_trip` RPC + 2-step wizard; creates first & last stops from origin/destination | Trip shows with 2 stops, currency symbol everywhere | ☐ |
| 4.1.2 | Invite via link or code | `trips.join_code`, route `/join/:code`, share sheet (Web Share API), copy button, QR | Second browser/incognito joins in < 20 s | ☐ |
| 4.1.3 | Join anytime; join date/time recorded | `join_trip` RPC sets `joined_at = now()` and `active_from = today (trip tz)` | People tab shows "Joined 10 Dec"; join banner explains what they're not charged for | ☐ |
| 4.1.4 | Mark left/inactive from a point | `active_until` (inclusive) + `left_at`; "Mark as left" dialog with date picker | Expense after that date excludes them by default | ☐ |
| 4.1.5 | ≥ 2 roles | `member_role` enum + RLS + UI gating | Member can't see/perform admin actions; raw API call fails | ☐ |
| 4.1.6 | Shared data, visible to all | Supabase Postgres + Realtime + refetch-on-focus fallback | Edit on device A shows on B ≤ 2 s (or on refresh at minimum) | ☐ |

### 4.2 Route planning

| # | Requirement | Implementation | Done when | ✔ |
|---|---|---|---|---|
| 4.2.1 | Origin, destination, any number of intermediate stops | `stops` table, derived origin/destination | 10+ stops fine | ☐ |
| 4.2.2 | Add / remove / edit / reorder, incl. insert in the middle | "+" between any two stops, drag handle + up/down buttons, fractional index | Insert between 2 stops → order correct for everyone | ☐ |
| 4.2.3 | Mode per journey (car/cab, bus, train, flight, bike, walk) | `stops.mode_to_next` enum, mode chips on each leg card | Different legs have different modes; change persists + shows | ☐ |
| 4.2.4 | Stop details: arrival/departure date-time, duration, notes | `arrive_at`, `depart_at`, `stay_minutes`, `notes` | Fields editable; duration auto-derives if both times set | ☐ |
| 4.2.5 | Route shared + changes visible to all | Same as 4.1.6 | Verified in two browsers | ☐ |

### 4.3 Expense tracking

| # | Requirement | Implementation | Done when | ✔ |
|---|---|---|---|---|
| 4.3.1 | Title, amount, category, date, payer (one), split among people | Quick-add sheet (§13.4) → `add_expense` RPC | ≤ 3 taps for the common case | ☐ |
| 4.3.2 | Equal + Exact splits | `splitEqual`, `splitExact` (+ percent/shares as extras) | Exact shows live "remaining"; blocks save unless 0 | ☐ |
| 4.3.3 | Late joiner / early leaver rule + admin override | `isEligible()` + RPC re-validation + `forced` flag | Neha not on Day-2 dinner by default; Admin can include | ☐ |
| 4.3.4 | Fixed costs up front with payer list | `is_fixed_cost`, future date allowed, explicit participant list | Hotel ₹9,000 entered before it's "spent" | ☐ |
| 4.3.5 | Rounding → splits sum exactly to total | D12 + DB deferred constraint trigger | Property test: Σ shares = total for 10k random cases | ☐ |

### 4.4 – 4.7

| # | Requirement | Implementation | Done when | ✔ |
|---|---|---|---|---|
| 4.4 | Live running net balance per person | `computeBalances()` on every render; Balances tab | Always Σ net = 0; updates after every expense | ☐ |
| 4.5.1 | Total + per-person spend | Summary KPIs + table | Matches hand calculation | ☐ |
| 4.5.2 | Category breakdown (chart) | Doughnut/bar chart + table | Slices sum to total | ☐ |
| 4.5.3 | Day-wise spend trend | Bar/line chart, zero-filled days | One bar per trip day | ☐ |
| 4.5.4 | Paid vs consumed per person | Grouped bar + table | Net = paid − consumed | ☐ |
| 4.5.5 | Minimised settlement plan | `simplifyDebts()` (exact for ≤ 16 non-zero balances, greedy beyond) | Cycle A→B→C→A yields 0 transfers | ☐ |
| 4.6 | Modern, responsive, loading/empty/error states, quick entry | Design system §13, state matrix §13.6 | Lighthouse mobile ≥ 90 perf/a11y; usable at 360 px | ☐ |
| 4.7 | Public URL + GitHub link | Vercel + public repo | Incognito test passes | ☐ |

---

## 5. Edge-case matrix → tests

These are the **hidden test scenarios**. Every row needs a unit test *and* a manual check on the live site.

| # | Scenario | Expected (PS) | How we guarantee it | Unit test | Live-site check |
|---|---|---|---|---|---|
| E1 | Person joins mid-trip | Not charged for earlier expenses unless explicitly included | `active_from` = join day; default participants = eligible only; RPC rejects ineligible unless admin + `forced` | `late-joiner.default-excludes` | Join as Neha on Day 4 → Day-2 dinner & hotel list her as "not included" |
| E2 | Person leaves early | Not charged after exit | `active_until` inclusive; same eligibility fn | `early-leaver.excludes-after` | Mark Karan left after Day 5 → add Day-6 expense, Karan unselectable |
| E3 | Expense split among only some people | Only those affected | Participant list is explicit; others get no split row | `partial-split.only-selected` | Add shopping split between 2 → third person's balance unchanged |
| E4 | Payer is also in split | Own share isn't owed to self | `net = paid − consumed` cancels the self-share automatically; pairwise views skip self | `payer-in-split.net` | Payer's net = total − own share |
| E5 | Amounts that don't divide evenly | Totals always match | D12 remainder distribution + DB constraint | `rounding.1000-by-3`, property test | ₹1,000 ÷ 3 → 333.34 / 333.33 / 333.33 |
| E6 | Circular debts A→B→C→A | Simplified in settlement | Settlement works on **net balances**, not pairwise debts | `settle.cycle-is-empty` | Create the 3-expense cycle → "All settled 🎉" |
| E7 | Two people editing at the same time | No data loss/corruption | Per-field patches, `version` check on expenses, fractional index on stops, idempotency keys | `e2e.concurrent-edit` (2 browser contexts) | Edit different stops/fields from two windows → both survive |
| E8 | New stop added between two stops | Route order updates correctly for everyone | `generateKeyBetween(prev, next)`; realtime refetch sorted by `position` | `route.insert-middle` | Add Ajmer between Jaipur and Pushkar → other browser reorders live |
| E9 | Travel mode changed between stops | New mode saved and shown for that journey | `mode_to_next` patch; leg card reads it | `route.mode-persist` | Change Jaipur→Ajmer to bus → refresh → still bus |

**Extra edge cases I'm adding (cheap to handle, evaluators love to try them):**

| # | Scenario | Handling |
|---|---|---|
| E10 | Double-tap on Save / network retry | Client-generated UUID as expense id; RPC is idempotent (`on conflict do nothing`) |
| E11 | Expense with **zero** participants | Blocked in UI + RPC |
| E12 | Exact amounts don't sum to total | Save disabled; shows "₹X remaining / over by ₹X" |
| E13 | Expense dated outside trip range | Allowed with a warning chip (fixed costs may be pre-trip) |
| E14 | Amount `0`, negative, `1e3`, `12.345`, `abc` | Strict string parser → inline error |
| E15 | Edit an expense so the late joiner would now be ineligible | Re-validate on edit; admin override path |
| E16 | Member removed/left who still has paid expenses | Balances still include them; they stay in settlement |
| E17 | Closing a trip with unsettled/zero-balance members | Zero-balance members shown "settled", not in transfers |
| E18 | Everyone settled (all nets 0) | Empty state "All square 🎉" |
| E19 | Join code typed in lowercase / with spaces | Normalise (`trim().toUpperCase()`) |
| E20 | Open the join link while already a member | Idempotent: just opens the trip |
| E21 | Join a **closed** trip | Friendly error; admin can reopen |
| E22 | Session lost (cleared storage) | Banner "Sign in with Google to keep your trips" + rejoin via code |

---

## 6. Tech stack

### 6.1 Recommended stack

| Layer | Choice | Why | Fallback |
|---|---|---|---|
| Frontend | **Vite + React 18 + TypeScript** | Fast cold start, light on RAM, no SSR complexity; all server logic lives in Supabase RPCs | Next.js (only if you need many server routes) |
| Styling | **Tailwind CSS** + a few **shadcn/ui** (Radix) primitives: Dialog/Sheet, Tabs, Select, Toast | Consistent design system quickly; accessible primitives | Plain CSS variables |
| Routing | **React Router** | `/join/:code`, `/t/:tripId/*` | — |
| Server state | **TanStack Query** | Cache, optimistic updates, invalidate-on-realtime | SWR |
| Backend | **Supabase**: Postgres, Auth (anonymous + Google), Realtime, RPC (PL/pgSQL) | Relational data + transactions + RLS + realtime in one free tier | Firebase (see 6.2) |
| Charts | **Chart.js** via `react-chartjs-2` | Already comfortable with it → zero learning cost | Recharts |
| Map (extra) | **Leaflet** + `react-leaflet` + OpenStreetMap tiles | Free, no key, already familiar | — |
| Drag & drop | **@dnd-kit** (+ explicit ▲▼ buttons for accessibility/touch) | Touch-friendly reordering | Buttons only |
| Ordering keys | **fractional-indexing** (npm) | Collision-free concurrent inserts | Hand-rolled midpoint on `numeric` |
| Dates | **date-fns** (+ `Intl.DateTimeFormat` for tz) | Light | dayjs |
| Validation | **zod** | Parse form + RPC payloads | — |
| QR | **qrcode.react** | Join QR, UPI QR | — |
| Tests | **Vitest** (unit/property), **fast-check** (property tests), **Playwright** (E2E on live URL) | Money engine must be bullet-proof | — |
| Hosting | **Vercel** (frontend + optional `/api/suggest` function) | Zero-config, preview deploys | Netlify / Render |
| LLM (P3) | **Gemini** free tier via server function | Suggestions only; cached; fail-soft | Skip |

> Verify current free-tier limits and the exact model name in the dashboards (they change). Don't rely on remembered numbers.

### 6.2 Alternatives considered

| Option | Why not (for this contest) |
|---|---|
| Next.js + Supabase | Fine, but heavier dev server and SSR/hydration time sink; no server logic needed here. |
| Firebase/Firestore | Great realtime, but settlement/analytics and multi-row atomic expense+splits are far easier with SQL + transactions + constraints. |
| MERN | You'd hand-build auth, realtime (Socket.IO), and deployment — slower for a 1-day build. |
| Django/Flask | Solid, but realtime + free hosting + DB pausing/cold starts add friction. |

### 6.3 Declare in README (boilerplate & libraries)

Vite React-TS template, Tailwind, shadcn/ui (Radix), TanStack Query, React Router, Supabase JS, Chart.js/react-chartjs-2, Leaflet/react-leaflet, @dnd-kit, fractional-indexing, date-fns, zod, qrcode.react, Vitest, fast-check, Playwright. Add AI-assistance disclosure if applicable.

---

## 7. Architecture & repo layout

```
 Phone / Laptop  ──  React SPA (Vercel)
   │
   │  supabase-js (anon JWT)           ┌─────────────────────────────────┐
   ├───────── REST + RPC ─────────────►│ Supabase Postgres  (RLS ON)     │
   ├───────── Realtime (WebSocket) ◄───┤  • tables + constraints         │
   │                                   │  • SECURITY DEFINER RPCs        │
   │                                   │  • deferred split-sum trigger   │
   │                                   └─────────────────────────────────┘
   └─ /api/suggest (Vercel fn, P3) ──► Gemini (server-side key) ──► cache table

 Pure TS money engine  src/lib/money/*   ← used by: UI preview, balances, analysis, tests
```

**Layering principle**

- The **TS money engine is the single source of truth** for splitting, balances, analytics, settlement.
- The **DB re-validates only the invariants that must never break**: Σ shares = amount, member belongs to trip, member eligible (unless admin-forced), trip open, caller is a member/admin.
- **Never** store derived money (balances, settlements) except the frozen `closed_snapshot`.

### 7.1 Repo layout

```
tripsplit/
├─ src/
│  ├─ lib/
│  │  ├─ money/                 # PURE functions, zero React/Supabase imports
│  │  │  ├─ parse.ts            # string → paise, paise → display
│  │  │  ├─ eligibility.ts
│  │  │  ├─ split.ts            # equal / exact / percent / shares
│  │  │  ├─ balances.ts
│  │  │  ├─ settle.ts           # simplifyDebts (exact + greedy)
│  │  │  ├─ analytics.ts        # totals, byCategory, byDay, paid-vs-consumed
│  │  │  └─ __tests__/
│  │  ├─ route/                 # fractional keys, haversine, ETA estimates
│  │  ├─ supabase.ts
│  │  ├─ dates.ts               # tz-safe date helpers (YYYY-MM-DD only)
│  │  └─ upi.ts                 # upi:// link builder (extra)
│  ├─ features/
│  │  ├─ trips/  members/  route/  expenses/  balances/  summary/  extras/
│  │  └─ realtime/              # channel subscription + invalidation
│  ├─ components/ui/            # buttons, sheet, chips, skeletons, empty states
│  ├─ pages/                    # Landing, Join, TripShell, Settings
│  └─ styles/tokens.css
├─ api/suggest.ts               # Vercel function (P3)
├─ supabase/
│  ├─ migrations/0001_schema.sql  0002_rls.sql  0003_rpc.sql
│  └─ seed.sql                  # demo template trip + clone_demo_trip()
├─ e2e/                         # Playwright: sample scenario + concurrency
├─ docs/screenshots/
├─ .github/workflows/keepalive.yml
├─ .env.example
├─ vercel.json
└─ README.md
```

---

## 8. Data model (SQL)

> Sketch to adapt, not paste blindly. Put it in `supabase/migrations/0001_schema.sql` and write it fresh in-window.

```sql
create extension if not exists pgcrypto;

-- ───────── enums ─────────
create type member_role      as enum ('admin','member');
create type trip_status      as enum ('active','closed');
create type travel_mode      as enum ('car','bus','train','flight','bike','walk');
create type expense_category as enum ('stay','food','transport','activities','shopping','other');
create type split_kind       as enum ('equal','exact','percent','shares');

-- ───────── profiles (1:1 with auth.users, incl. anonymous) ─────────
create table profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null,
  upi_vpa       text,                         -- optional, for UPI pay links (extra)
  created_at    timestamptz not null default now()
);

-- ───────── trips ─────────
create table trips (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 1 and 80),
  start_date     date not null,
  end_date       date not null,
  base_currency  char(3) not null default 'INR',
  timezone       text not null default 'Asia/Kolkata',
  join_code      text not null unique,        -- 6 chars, unambiguous alphabet
  status         trip_status not null default 'active',
  closed_at      timestamptz,
  closed_snapshot jsonb,                      -- frozen analysis at close (optional)
  is_template    boolean not null default false,   -- demo template trip (cloned by clone_demo_trip)
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now(),
  constraint trip_dates_ok check (end_date >= start_date)
);

-- ───────── members ─────────
create table trip_members (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references trips(id) on delete cascade,
  user_id       uuid references profiles(id),        -- null = ghost member (no account)
  display_name  text not null,
  role          member_role not null default 'member',
  joined_at     timestamptz not null default now(),  -- exact instant (audit)
  active_from   date not null,                       -- first day charged
  active_until  date,                                -- last day charged (inclusive); null = still active
  left_at       timestamptz,
  unique (trip_id, user_id),
  constraint window_ok check (active_until is null or active_until >= active_from)
);
create index on trip_members (trip_id);

-- ───────── stops (route) ─────────
create table stops (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references trips(id) on delete cascade,
  position      text not null collate "C",           -- fractional index key
  name          text not null,
  lat           double precision,
  lng           double precision,
  arrive_at     timestamptz,
  depart_at     timestamptz,
  stay_minutes  int check (stay_minutes is null or stay_minutes >= 0),
  notes         text,
  mode_to_next  travel_mode,                         -- journey from THIS stop to the next one
  version       int not null default 1,
  updated_by    uuid references trip_members(id),
  updated_at    timestamptz not null default now()
  -- NOTE: no UNIQUE on (trip_id, position): two people inserting into the same gap at the same
  -- instant can generate the same key. Always ORDER BY position, id (id = deterministic tie-break).
);
create index on stops (trip_id, position, id);

-- ───────── expenses ─────────
create table expenses (
  id            uuid primary key,                    -- CLIENT-generated uuid → idempotent retries
  trip_id       uuid not null references trips(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 120),
  amount_minor  bigint not null check (amount_minor > 0),
  category      expense_category not null default 'other',
  spent_on      date not null,                       -- eligibility is evaluated on this
  spent_time    time,                                -- optional, display only
  paid_by       uuid not null references trip_members(id),
  split         split_kind not null default 'equal',
  is_fixed_cost boolean not null default false,
  stop_id       uuid references stops(id) on delete set null,
  notes         text,
  created_by    uuid references trip_members(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  deleted_at    timestamptz                          -- soft delete
);
create index on expenses (trip_id, spent_on) where deleted_at is null;

create table expense_splits (
  expense_id    uuid not null references expenses(id) on delete cascade,
  member_id     uuid not null references trip_members(id),
  share_minor   bigint not null check (share_minor >= 0),
  input_value   numeric,                             -- raw % or shares (for percent/shares kinds)
  forced        boolean not null default false,      -- admin included someone outside their window
  primary key (expense_id, member_id)
);

-- ───────── activity log (audit / "who changed what") ─────────
create table activity_log (
  id          bigint generated always as identity primary key,
  trip_id     uuid not null references trips(id) on delete cascade,
  actor       uuid references trip_members(id),
  entity      text not null,                         -- 'expense' | 'stop' | 'member' | 'trip'
  entity_id   uuid,
  action      text not null,                         -- 'create' | 'update' | 'delete' | 'join' | 'leave' | 'close'
  summary     text,                                  -- human-readable one-liner
  created_at  timestamptz not null default now()
);
create index on activity_log (trip_id, created_at desc);

-- ───────── settlement tracking (extra: mark as paid) ─────────
create table settlement_payments (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references trips(id) on delete cascade,
  from_member uuid not null references trip_members(id),
  to_member   uuid not null references trip_members(id),
  amount_minor bigint not null check (amount_minor > 0),
  status      text not null default 'pending' check (status in ('pending','paid','confirmed')),
  paid_at     timestamptz
);

-- ───────── cache for LLM suggestions (P3) ─────────
create table stop_suggestions (
  stop_name   text primary key,
  payload     jsonb not null,
  created_at  timestamptz not null default now()
);
```

**Invariant: split rows must sum to the expense amount** (deferred, so the RPC can insert expense + splits in one transaction):

```sql
create or replace function check_split_sum() returns trigger
language plpgsql as $$
declare tot bigint; amt bigint; eid uuid := coalesce(new.expense_id, old.expense_id);
begin
  select amount_minor into amt from expenses where id = eid;
  if amt is null then return null; end if;                    -- expense deleted (cascade)
  select coalesce(sum(share_minor),0) into tot from expense_splits where expense_id = eid;
  if tot <> amt then raise exception 'SPLIT_SUM_MISMATCH: % vs %', tot, amt; end if;
  return null;
end $$;

create constraint trigger trg_split_sum
  after insert or update or delete on expense_splits
  deferrable initially deferred for each row execute function check_split_sum();
```

> Changing `expenses.amount_minor` must go through the update RPC, which **replaces all split rows in the same transaction**.

**Realtime prerequisites**

```sql
alter publication supabase_realtime add table stops, expenses, expense_splits, trip_members, trips, activity_log;
alter table trip_members replica identity full;   -- so UPDATE/DELETE payloads carry what the client needs
```

---

## 9. Security, RLS & RPCs

### 9.1 Principles

- **RLS ON for every table.** The anon key in the browser is only safe because of RLS.
- Non-members can't even `select` a trip → joining by code goes through a **SECURITY DEFINER RPC**.
- **Expenses are never written directly** by clients: no insert/update/delete policies → only RPCs (which validate eligibility, sum, role, open status).
- The service-role key **never** goes to the browser, repo, or README.

### 9.2 Helper functions & policies (sketch)

```sql
create or replace function is_trip_member(t uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from trip_members m where m.trip_id = t and m.user_id = auth.uid());
$$;

create or replace function is_trip_admin(t uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from trip_members m
                 where m.trip_id = t and m.user_id = auth.uid() and m.role = 'admin');
$$;

create or replace function trip_is_open(t uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from trips where id = t and status = 'active');
$$;

alter table trips            enable row level security;
alter table trip_members     enable row level security;
alter table stops            enable row level security;
alter table expenses         enable row level security;
alter table expense_splits   enable row level security;
alter table activity_log     enable row level security;
alter table settlement_payments enable row level security;

create policy trips_read   on trips for select using (is_trip_member(id));
create policy trips_update on trips for update using (is_trip_admin(id)) with check (is_trip_admin(id));

create policy members_read on trip_members for select using (is_trip_member(trip_id));
-- member writes (promote, mark left, edit window) → RPCs that check is_trip_admin()

create policy stops_read   on stops for select using (is_trip_member(trip_id));
create policy stops_write  on stops for all
  using (is_trip_member(trip_id) and trip_is_open(trip_id))
  with check (is_trip_member(trip_id) and trip_is_open(trip_id));

create policy expenses_read on expenses       for select using (is_trip_member(trip_id));
create policy splits_read   on expense_splits for select using (
  exists (select 1 from expenses e where e.id = expense_id and is_trip_member(e.trip_id)));
create policy log_read      on activity_log   for select using (is_trip_member(trip_id));
-- NO insert/update/delete policies on expenses / splits / members → RPC-only
```

### 9.3 RPC list (all `security definer`, `set search_path = public`)

| RPC | Does | Key checks |
|---|---|---|
| `create_trip(name, origin, destination, start, end, currency, tz, display_name)` | Creates profile if missing, trip, admin member (`active_from = start_date`), origin/destination stops with fractional keys, unique join code (retry on collision) | valid dates, non-empty names |
| `join_trip(code, display_name)` | Normalises code, finds trip, inserts member (`joined_at = now()`, `active_from = (now() at time zone tz)::date`), idempotent if already member | trip exists and is active |
| `set_member_window(member_id, active_from, active_until)` | Admin edits a member's window | `is_trip_admin`, `active_until >= active_from` |
| `mark_member_left(member_id, last_day)` | Sets `active_until = last_day`, `left_at = now()` | admin or self; last-admin guard |
| `set_member_role(member_id, role)` | Promote/demote | admin; at least one admin remains |
| `add_expense(payload jsonb)` | Inserts expense + splits atomically; idempotent on `id` | member of trip, trip open, payer is member, ≥ 1 split, Σ shares = amount, each split member eligible **or** (caller admin **and** `forced`) |
| `update_expense(id, expected_version, payload)` | Replace fields + all splits | `version` match else `CONFLICT`; creator/payer/admin |
| `delete_expense(id)` | Soft delete | creator/payer/admin |
| `close_trip(id)` / `reopen_trip(id)` | Toggle status; close writes `closed_snapshot` | admin |
| `clone_demo_trip(display_name)` | Copies the template trip for the caller as Admin with relative dates | rate-limit per user (e.g., 5) |
| `log_activity(...)` | Internal helper used by the others | — |

**`add_expense` skeleton**

```sql
create or replace function add_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_trip uuid := (p->>'trip_id')::uuid;
  v_me trip_members;
  v_on date := (p->>'spent_on')::date;
  s jsonb; m trip_members; ok boolean;
begin
  select * into v_me from trip_members where trip_id = v_trip and user_id = auth.uid();
  if v_me.id is null then raise exception 'FORBIDDEN'; end if;
  if not trip_is_open(v_trip) then raise exception 'TRIP_CLOSED'; end if;
  if exists (select 1 from expenses where id = v_id) then return v_id; end if;   -- idempotent retry

  insert into expenses (id, trip_id, title, amount_minor, category, spent_on, spent_time,
                        paid_by, split, is_fixed_cost, stop_id, notes, created_by)
  values (v_id, v_trip, p->>'title', (p->>'amount_minor')::bigint, (p->>'category')::expense_category,
          v_on, nullif(p->>'spent_time','')::time, (p->>'paid_by')::uuid,
          (p->>'split')::split_kind, coalesce((p->>'is_fixed_cost')::bool,false),
          nullif(p->>'stop_id','')::uuid, p->>'notes', v_me.id);

  for s in select * from jsonb_array_elements(p->'splits') loop
    select * into m from trip_members where id = (s->>'member_id')::uuid and trip_id = v_trip;
    if m.id is null then raise exception 'NOT_A_MEMBER'; end if;
    ok := m.active_from <= v_on and (m.active_until is null or v_on <= m.active_until);
    if not ok and not (v_me.role = 'admin' and coalesce((s->>'forced')::bool,false)) then
      raise exception 'INELIGIBLE_MEMBER: %', m.display_name;
    end if;
    insert into expense_splits (expense_id, member_id, share_minor, input_value, forced)
    values (v_id, m.id, (s->>'share_minor')::bigint, nullif(s->>'input_value','')::numeric,
            coalesce((s->>'forced')::bool,false));
  end loop;
  -- deferred trigger verifies Σ share_minor = amount_minor at COMMIT
  perform log_activity(v_trip, v_me.id, 'expense', v_id, 'create', p->>'title');
  return v_id;
end $$;
```

### 9.4 Auth setup checklist

- [ ] Supabase → Auth → enable **Anonymous sign-ins** (check current dashboard wording).
- [ ] Optional: Google provider + `linkIdentity` upgrade flow.
- [ ] Site URL + redirect URLs include your Vercel domain and `http://localhost:5173`.
- [ ] Test: fresh incognito → "Enter name" → lands on landing with a working session.

---

## 10. Money engine spec

Location: `src/lib/money/*`. **Pure functions. No React, no Supabase, no `Date`.** This is the part judges will hammer, so it gets the most tests.

### 10.1 Types & conventions

```ts
export type Minor = number;        // integer paise. Number.isSafeInteger() must hold.
export type DateStr = string;      // 'YYYY-MM-DD' in the TRIP's timezone

export interface MemberWindow {
  id: string;
  activeFrom: DateStr;
  activeUntil: DateStr | null;     // inclusive; null = still active
}

export interface SplitRow { memberId: string; shareMinor: Minor; forced?: boolean }
export interface ExpenseLite {
  id: string; amountMinor: Minor; paidBy: string; spentOn: DateStr;
  category: string; splits: SplitRow[];
}
export interface Transfer { from: string; to: string; amountMinor: Minor }
```

### 10.2 Eligibility (the late-joiner rule)

```ts
// ISO date strings compare correctly with plain string comparison.
export const isEligible = (m: MemberWindow, spentOn: DateStr) =>
  m.activeFrom <= spentOn && (m.activeUntil === null || spentOn <= m.activeUntil);

export const eligibleIds = (members: MemberWindow[], spentOn: DateStr) =>
  members.filter(m => isEligible(m, spentOn)).map(m => m.id);
```

Rules in plain English (copy into README):

1. A member is charged only for expenses whose **date** falls between their `active_from` and `active_until` (both inclusive).
2. `active_from` defaults to the **day they joined** (in the trip's timezone); the exact join timestamp is stored for audit.
3. The default participant list for an expense = all eligible members. Members can't add ineligible people.
4. An **Admin** can explicitly include an ineligible member in a specific expense (stored as `forced`, shown with a badge).
5. Expenses are never auto-recomputed when someone joins later — the participant list is fixed at entry time (editing re-validates).

### 10.3 Parsing & formatting

```ts
// "1,234.5" → 123450 ; "12.345" → null ; "abc" → null ; "0" → null (amount must be > 0 at call site)
export function parseMoney(input: string): Minor | null {
  const m = input.trim().replace(/,/g, '').match(/^(\d{1,12})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}

// Indian digit grouping: ₹1,23,456.00
export const formatMoney = (minor: Minor, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100);
```

(Only the **display** divides by 100. All arithmetic stays in integers.)

### 10.4 Splits

```ts
// Deterministic across clients: sort ids, rotate the start by hash(seed) so the same person
// doesn't always receive the extra paisa. seed = expense id (stable) or '' for no rotation.
export function splitEqual(total: Minor, ids: string[], seed = ''): Record<string, Minor> {
  if (ids.length === 0) throw new Error('NO_PARTICIPANTS');
  const sorted = [...ids].sort();
  const n = sorted.length;
  const base = Math.floor(total / n);
  const rem = total - base * n;                       // 0 ≤ rem < n
  const start = seed ? hash32(seed) % n : 0;
  const out: Record<string, Minor> = {};
  sorted.forEach((id, i) => { out[id] = base + (((i - start + n) % n) < rem ? 1 : 0); });
  return out;                                          // Σ out = total
}

// Exact: just validate. Returns remaining (positive = under-allocated, negative = over).
export function checkExact(total: Minor, shares: Record<string, Minor>) {
  const sum = Object.values(shares).reduce((a, b) => a + b, 0);
  return { ok: sum === total, remaining: total - sum };
}

// Percent / shares: integer weights (percent → basis points, e.g. 33.33% = 3333). Largest-remainder.
export function splitWeighted(total: Minor, weights: Record<string, number>): Record<string, Minor> {
  const ids = Object.keys(weights).sort();
  const W = ids.reduce((s, id) => s + weights[id], 0);
  if (W <= 0) throw new Error('BAD_WEIGHTS');
  const rows = ids.map(id => {
    const num = total * weights[id];                   // keep integer: total ≤ ~1e11, weight ≤ ~1e4
    return { id, base: Math.floor(num / W), rem: num % W };
  });
  let left = total - rows.reduce((s, r) => s + r.base, 0);
  rows.sort((a, b) => b.rem - a.rem || (a.id < b.id ? -1 : 1));
  for (let i = 0; left > 0; i = (i + 1) % rows.length, left--) rows[i].base += 1;
  return Object.fromEntries(rows.map(r => [r.id, r.base]));
}
```

### 10.5 Balances

```ts
export function computeBalances(memberIds: string[], expenses: ExpenseLite[]) {
  const paid: Record<string, Minor> = {}, consumed: Record<string, Minor> = {}, net: Record<string, Minor> = {};
  memberIds.forEach(id => { paid[id] = 0; consumed[id] = 0; });
  for (const e of expenses) {
    paid[e.paidBy] = (paid[e.paidBy] ?? 0) + e.amountMinor;
    for (const s of e.splits) consumed[s.memberId] = (consumed[s.memberId] ?? 0) + s.shareMinor;
  }
  Object.keys({ ...paid, ...consumed }).forEach(id => { net[id] = (paid[id] ?? 0) - (consumed[id] ?? 0); });
  return { paid, consumed, net };   // invariant: Σ net === 0
}
```

Why the "payer is in the split" edge case works with no special code: the payer's own share is in `consumed`, so `net = paid − consumed` already nets it out. **Net > 0 → is owed money. Net < 0 → owes money.**

### 10.6 Debt simplification (settlement)

Facts to state in the README:

- Work on **net balances**, not pairwise debts → circular debts vanish automatically.
- The minimum number of transfers = `(#non-zero balances) − (max number of zero-sum groups)`. Finding the max grouping is subset-sum-flavoured (NP-hard in general), so:
  - **≤ 16 non-zero balances → exact** via bitmask DP.
  - **> 16 → greedy** (≤ n−1 transfers, always valid).

```ts
export function simplifyDebts(net: Record<string, Minor>): Transfer[] {
  const people = Object.entries(net).filter(([, v]) => v !== 0).map(([id, v]) => ({ id, v }))
                       .sort((a, b) => (a.id < b.id ? -1 : 1));       // deterministic
  if (people.length === 0) return [];
  if (people.length > 16) return greedy(people);
  return exactGroups(people).flatMap(greedy);                          // best grouping, then greedy inside each
}

function greedy(people: { id: string; v: Minor }[]): Transfer[] {
  const cred = people.filter(p => p.v > 0).map(p => ({ ...p })).sort((a, b) => b.v - a.v || cmp(a.id, b.id));
  const debt = people.filter(p => p.v < 0).map(p => ({ id: p.id, v: -p.v })).sort((a, b) => b.v - a.v || cmp(a.id, b.id));
  const out: Transfer[] = [];
  let i = 0, j = 0;
  while (i < cred.length && j < debt.length) {
    const amt = Math.min(cred[i].v, debt[j].v);
    out.push({ from: debt[j].id, to: cred[i].id, amountMinor: amt });
    cred[i].v -= amt; debt[j].v -= amt;
    if (cred[i].v === 0) i++;
    if (debt[j].v === 0) j++;
  }
  return out;
}

// Max number of zero-sum groups via DP over subsets.
function exactGroups(people: { id: string; v: Minor }[]) {
  const n = people.length, N = 1 << n;
  const sum = new Array<number>(N).fill(0);
  for (let m = 1; m < N; m++) { const low = m & -m; sum[m] = sum[m ^ low] + people[31 - Math.clz32(low)].v; }
  const dp = new Int8Array(N), prev = new Int8Array(N);
  for (let m = 1; m < N; m++) {
    let best = -1, bi = -1;
    for (let i = 0; i < n; i++) if (m & (1 << i)) { const c = dp[m ^ (1 << i)]; if (c > best) { best = c; bi = i; } }
    dp[m] = best + (sum[m] === 0 ? 1 : 0); prev[m] = bi;
  }
  // Walk back from the full set; every time the remaining set sums to 0, close a group.
  const groups: typeof people[] = []; let cur: typeof people = []; let m = N - 1;
  while (m) { const i = prev[m]; cur.push(people[i]); m ^= 1 << i; if (sum[m] === 0) { groups.push(cur); cur = []; } }
  return groups;
}
```

**Why bother with exact?** Greedy alone is *not* always minimal. Example: nets `A+6, B+5, C+5, D−10, E−6` → greedy gives **4** transfers, exact grouping `{A,E}` + `{B,C,D}` gives **3**. Put this in the README as proof you thought about it.

### 10.7 Analytics (used by the summary screen)

```ts
totalSpend(expenses)                                   // Σ amountMinor
perPerson(members, expenses)                           // { paid, consumed, net } from computeBalances
byCategory(expenses)                                   // Record<category, Minor>   (Σ = total)
byDay(expenses, tripStart, tripEnd)                    // zero-filled array of { day, dayIndex, total }
cumulativeByDay(byDay)                                 // running total for the trend line
```

- `byDay` must include **days with ₹0** and expenses dated outside the range (bucket them as "Before trip"/"After trip" rather than dropping them — totals must still reconcile).
- Per-day buckets use `spentOn` strings → no timezone surprises.

### 10.8 Golden test fixtures (assert these exactly)

**G1 — PS sample scenario** (assume **Aman paid the hotel**). Members: Aman, Riya, Karan (active Day 1); Neha (`activeFrom` = Day 4).

| Expense | Date | Paid by | Amount | Participants | Shares |
|---|---|---|---|---|---|
| Jaipur hotel (fixed) | Day 1 | Aman | ₹9,000 | Aman, Riya, Karan | ₹3,000 each |
| Dinner in Jaipur | Day 2 | Riya | ₹2,400 | Aman, Riya, Karan | ₹800 each |
| Scooter rental | Day 4 | Karan | ₹1,200 | all four | ₹300 each |

| Person | Paid | Consumed | Net |
|---|---:|---:|---:|
| Aman | 9,000 | 4,100 | **+4,900** |
| Riya | 2,400 | 4,100 | **−1,700** |
| Karan | 1,200 | 4,100 | **−2,900** |
| Neha | 0 | 300 | **−300** |

Total spend ₹12,600 · Σ net = 0 · Settlement (3 transfers): **Riya → Aman ₹1,700 · Karan → Aman ₹2,900 · Neha → Aman ₹300**. Neha is **not** in the hotel or the Day-2 dinner.

> The PS's "Karan pays Aman ₹X; Neha pays Riya ₹Y" is illustrative and assumes different payers; don't try to match it.

**G2 — Rounding**

| Input | Output (paise) |
|---|---|
| ₹1,000.00 ÷ 3 (no seed) | `33334, 33333, 33333` |
| ₹100.01 ÷ 4 | `2501, 2500, 2500, 2500` |
| ₹0.01 ÷ 3 | `1, 0, 0` (allowed share = 0) |
| ₹100 by percent 33.33 / 33.33 / 33.34 | `3333, 3333, 3334` |
| ₹100 by shares 1:1:1 | `3334, 3333, 3333` (largest-remainder, ties by id) |

**G3 — Circular debt:** A pays ₹100 split only B; B pays ₹100 split only C; C pays ₹100 split only A → all nets 0 → `simplifyDebts` returns `[]`.

**G4 — Exact vs greedy:** `A+6, B+5, C+5, D−10, E−6` → exactly **3** transfers (`E→A 6`, `D→B 5`, `D→C 5`).

**G5 — Two independent groups:** `A+10, B−10, C+20, D−20` → 2 transfers.

**G6 — Early leaver:** Karan `activeUntil` = Day 5. A ₹1,500 Day-6 dinner → eligible = Aman, Riya, Neha → ₹500 each; Karan unaffected.

**G7 — Admin override:** Day-1 hotel ₹9,000 with Neha forced in by Admin → four shares of ₹2,250 and `forced = true` on Neha's row.

**G8 — Payer alone:** A pays ₹500 split only A → net 0, no transfers.

**G9 — Analytics (richer demo dataset, see §16 Dataset B):** total ₹26,000; categories stay 9,000 / transport 6,600 / food 5,200 / activities 2,000 / shopping 3,200; days 12,600 / 2,400 / 1,800 / 1,200 / 5,200 / 2,800.

### 10.9 Property tests (fast-check) — run 10,000+ cases

1. `Σ splitEqual(total, ids) === total` for random totals/ids (incl. n up to 50).
2. `Σ splitWeighted(...) === total` for random integer weights.
3. `Σ net === 0` for random expense sets.
4. Applying `simplifyDebts(net)` transfers to `net` yields all zeros.
5. `transfers.length <= nonZero − 1` and no transfer has `from === to` or `amount <= 0`.
6. Exact result ≤ greedy result in transfer count.
7. Deterministic: shuffling input order never changes output.

---

## 11. Route planning spec

### 11.1 Model

- Stops ordered by `position` (fractional index key), tie-break `id`.
- **Origin = first stop, destination = last stop** (derived). Inserting after the last stop makes that new stop the destination (UI shows a confirm toast: "New destination: X").
- `mode_to_next` lives on the **departing** stop; the last stop has `null`.

### 11.2 Operations

| Operation | Behaviour |
|---|---|
| **Add stop between A and C** | `position = generateKeyBetween(A.position, C.position)`; new stop B gets `mode_to_next = A.mode_to_next` (so B→C keeps the old mode); A's mode is unchanged (A→B defaults to the same mode). Toast: "Check travel modes for A→B and B→C". |
| **Add at end** | `generateKeyBetween(last.position, null)`; previous last's `mode_to_next` defaults to car/cab if null. |
| **Remove stop B (A→B→C)** | Delete B. A→C keeps A's mode (document it). Min 2 stops: block deleting if only 2 remain. |
| **Reorder** | Drag handle or ▲▼ buttons → new key between new neighbours. Moved stop keeps its own `mode_to_next`; show toast to re-check modes on affected legs. |
| **Edit fields** | Patch **only changed columns** (+ `version = version + 1`) so two people editing different fields don't overwrite each other. |
| **Change mode** | Patch `mode_to_next` on the departing stop; leg card re-renders from DB. |

### 11.3 Validation (warn, don't block, except hard errors)

- Hard: `depart_at >= arrive_at` when both set; `stay_minutes >= 0`; name non-empty.
- Soft warning: next stop's `arrive_at` earlier than this stop's `depart_at`.
- If both arrive/depart are set, derive `stay_minutes`; if user edits duration, adjust depart.

### 11.4 Leg card (between two stops)

Shows: mode icon + label (🚕 car/cab · 🚌 bus · 🚆 train · ✈️ flight · 🏍️ bike/two-wheeler · 🚶 walk), **distance** (haversine ×1.25 road factor; flight ×1.0), **estimated duration**, and mode chips to change it.

```ts
const AVG_KMH = { car: 50, bus: 40, train: 55, flight: 750, bike: 35, walk: 4.5 };
const ROAD_FACTOR = { car: 1.25, bus: 1.25, train: 1.15, flight: 1.0, bike: 1.25, walk: 1.2 };
const OVERHEAD_MIN = { flight: 120 };            // airport time
// estimateMinutes = overhead + (haversineKm * ROAD_FACTOR / AVG_KMH) * 60   → label it "≈ estimate"
```

Deterministic, no API, never fails. (Optional upgrade: OSRM for car geometry — treat as best-effort.)

### 11.5 Geocoding (optional, best-effort)

- Use a free keyless geocoder suited to place names (e.g., Open-Meteo's geocoding API) with **debounce (400 ms)** and **abort on new input**.
- If it fails or rate-limits: the stop still saves with just a name (no coords) — map/distance simply hide for that stop. **Core app must never depend on it.**
- Don't use Nominatim for as-you-type autocomplete (its usage policy forbids it).

---

## 12. Realtime & concurrency

### 12.1 Realtime wiring

```ts
// one channel per open trip
const ch = supabase.channel(`trip:${tripId}`)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'stops',          filter: `trip_id=eq.${tripId}` }, invalidate(['stops', tripId]))
  .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses',       filter: `trip_id=eq.${tripId}` }, invalidate(['expenses', tripId]))
  .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members',   filter: `trip_id=eq.${tripId}` }, invalidate(['members', tripId]))
  .on('postgres_changes', { event: '*', schema: 'public', table: 'trips',          filter: `id=eq.${tripId}` },      invalidate(['trip', tripId]))
  .subscribe(status => setLive(status === 'SUBSCRIBED'));
```

- `expense_splits` has no `trip_id` → don't subscribe to it; the parent `expenses` row is touched (`updated_at`, `version`) by the RPC on every change, which triggers the refetch.
- `invalidate()` = **debounced (~200 ms)** `queryClient.invalidateQueries` — refetch the whole small dataset instead of patching in place. Simple and correct.
- **Fallbacks:** refetch on window focus / online; poll every 15 s while the channel isn't `SUBSCRIBED`. Show a small "● Live / ○ Reconnecting…" pill.
- Soft delete means UPDATE events (not lossy DELETE payloads) for expenses.

### 12.2 Concurrency strategy (covers E7, E8, E10)

| Risk | Mitigation |
|---|---|
| Two people edit the same expense | `version` column; `update_expense(id, expected_version, …)` raises `CONFLICT` if stale → UI: "Someone just changed this. Review their version?" with the latest values loaded. |
| Two people insert stops into the same gap | Fractional keys + no unique constraint + `(position, id)` tie-break; refetch after insert. |
| Two people edit different fields of one stop | **Patch-only-changed-columns** updates. |
| Same field edited simultaneously | Last write wins + toast on the loser ("X also edited this") using `version`. |
| Double submit / flaky network | Client-generated UUID for expense id → RPC idempotent. Disable button while pending. |
| Reorder races | Each move computes a key from the **freshest** neighbours (refetch before computing if the channel is down). |
| Balance drift | Impossible: balances are derived. |

### 12.3 Optimistic UI (keep it small)

- Expenses: append to the list instantly with a "syncing…" dot; on RPC error roll back + toast with **Retry**.
- Stops: optimistic reorder; on failure refetch.
- Never optimistically show **settlement** — it's derived from confirmed data.

---

## 13. Frontend: design system, screens, flows, states

### 13.1 Design principles

1. **Mobile-first at 360 px**, scale up to a centered max-width column (~480 px) on phones, two-pane on ≥ 1024 px.
2. **Bottom tab bar** with thumb-reach actions; one primary FAB (**＋ Expense**).
3. **Numbers are the hero:** tabular figures, big net balances, green = you're owed, red = you owe.
4. **Never a dead end:** every list has a designed empty state with a CTA; every async action has loading + error + retry.
5. **Explain the rules in the UI** (late-joiner banner, "not included — joined after this expense").

### 13.2 Tokens (`src/styles/tokens.css`)

Palette is inspired by the event's navy + orange so it feels native to the contest; tweak freely.

```css
:root {
  /* brand */
  --brand-900: #14095e;  --brand-700: #2d1fa8;  --brand-500: #4b3fd6;  --brand-100: #e9e7fb;
  --accent-500: #ff8a2b; --accent-100: #fff1e3;
  /* semantic */
  --pos: #15803d;  --pos-bg: #e8f7ee;     /* you are owed */
  --neg: #c2410c;  --neg-bg: #fdeee7;     /* you owe  (orange-red avoids pure-red anxiety) */
  --warn: #b45309; --danger: #dc2626;
  /* surfaces */
  --bg: #f6f6fb; --surface: #ffffff; --border: #e4e4ee; --ink: #12103a; --ink-muted: #5d5b7a;
  /* shape & space */
  --r-sm: 10px; --r-md: 14px; --r-lg: 20px; --r-pill: 999px;
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 24px; --s-6: 32px;
  --shadow-1: 0 1px 2px rgb(20 9 94 / .06), 0 4px 12px rgb(20 9 94 / .06);
  --tap: 44px;                          /* min touch target */
}
@media (prefers-color-scheme: dark) {   /* P3: cheap dark mode */
  :root { --bg:#0e0d22; --surface:#17163a; --border:#2a2955; --ink:#f1f0ff; --ink-muted:#a9a7d0; }
}
.num { font-variant-numeric: tabular-nums; }
```

- **Type:** one family (Inter via `@fontsource-variable/inter`, no external font request). Scale 12 / 14 / 16 / 20 / 28 / 40. Weights 400/600/700.
- **Icons:** `lucide-react`.
- **Money:** always via `formatMoney` (Indian grouping), tabular nums, sign prefix on balances (`+₹4,900` / `−₹1,700`).
- **Category colors/icons:** stay 🏨 · food 🍜 · transport 🚕 · activities 🎟️ · shopping 🛍️ · other 🧾 (consistent in chips, list rows, charts).

### 13.3 Component inventory

`Button` · `IconButton` · `Chip` (selectable) · `Sheet` (bottom sheet on mobile, dialog on desktop) · `Tabs/BottomNav` · `Avatar` (initials, color from id hash) · `MoneyText` · `BalancePill` · `Skeleton` · `EmptyState` · `ErrorState` · `Toast` · `ConfirmDialog` · `DatePicker` (native `<input type="date">` is fine) · `Segmented` (split type) · `LegCard` · `StopCard` · `ExpenseRow` · `MemberRow` · `ShareSheet` (code, link, QR) · `LivePill`.

### 13.4 Screens

| ID | Screen | Contents |
|---|---|---|
| S0 | **Landing** | Logo, tagline, **Create trip**, **Join with code**, **Try demo (no signup)**, "Recent trips" if any |
| S1 | **Create trip (2 steps)** | Step 1: name, origin, destination. Step 2: start/end dates, currency (INR default), your display name |
| S2 | **Trip shell** | Header (trip name, dates, LivePill, share icon) + bottom tabs: **Route · Expenses · Balances · People** (+ **Summary** when closed) |
| S3 | **Route tab** | Vertical timeline: StopCards joined by LegCards; "＋" between any two; Map toggle (extra) |
| S4 | **Stop editor (sheet)** | Name (+geocode suggest), arrive/depart, duration, notes, delete, ▲▼ reorder |
| S5 | **Expenses tab** | Grouped by day (Day N · date · day total), filter chips (category, person), FAB |
| S6 | **Add/Edit expense (sheet)** | See 13.5 |
| S7 | **Balances tab** | "You" hero card, per-person cards (expand → paid / consumed / contributing expenses), **Settle-up preview** CTA |
| S8 | **People tab** | Member list with role + status ("Active", "Joined 10 Dec", "Left after 12 Dec"), **Invite** (code, link, QR), admin actions menu |
| S9 | **Trip settings** | Edit trip, member windows, **Close trip** (confirm with summary), **Reopen**, activity feed |
| S10 | **Summary (closed trip)** | See §14 |
| S11 | **Join flow** | Enter code/link → name → success: *"You joined on Day 4. Earlier expenses (hotel, dinner) aren't charged to you."* |

**Mobile wireframes**

```
┌ Route ───────────────────────┐   ┌ Add expense ─────────────────┐   ┌ Balances ────────────────────┐
│ Rajasthan Trip     ● Live  ⇪ │   │ ₹  [ 2,400        ]          │   │ You are owed        +₹4,900  │
│ 1–6 Dec · 4 people           │   │ Title [Dinner in Jaipur  ]   │   │ ───────────────────────────  │
│                              │   │ 🍜 Food ▾   Today ▾          │   │ ◉ Riya        −₹1,700  ▸     │
│ ● Delhi                      │   │ Paid by  [ Riya ▾ ]          │   │ ◉ Karan       −₹2,900  ▸     │
│   🚆 Train · ≈ 4h 30m        │   │ Split  (Equal)(Exact)(%)(÷)  │   │ ◉ Neha          −₹300  ▸     │
│ ● Jaipur           [＋]      │   │ (Aman)(Riya)(Karan)(Neha ⊘)  │   │                              │
│   🚕 Cab · ≈ 2h 10m          │   │ ⊘ Neha joined after this    │   │ [ Settle-up preview ]        │
│ ● Ajmer                      │   │   date — Admin can include   │   │                              │
│   …                          │   │ [        Save        ]       │   │ Route · Expenses ·Balances·👥│
│ Route·Expenses·Balances·👥   │   └──────────────────────────────┘   └──────────────────────────────┘
└──────────────────────────────┘
```

### 13.5 Expense entry — "few taps" spec (4.6)

**Happy path = 3 interactions:** tap **＋** → type **amount** (numeric keypad, `inputmode="decimal"`) → tap **Save**.

| Field | Default | Notes |
|---|---|---|
| Amount | focused on open | Strict `parseMoney`; inline error under field |
| Title | empty → auto-filled by category guess if left blank (e.g., "Food") | Keyword map (deterministic): hotel/stay→stay, dinner/lunch/chai/cafe→food, cab/uber/ola/bus/train/petrol→transport, ticket/entry/boat→activities, shop/gift→shopping |
| Category | guessed from title, else Other | Chips with icons |
| Date | today, clamped to trip range | Out-of-range → warning chip (allowed) |
| Paid by | **me** | Select |
| Split type | **Equal** | Segmented: Equal · Exact · % · Shares (last two = extras) |
| Participants | **all members eligible on that date** | Ineligible members shown greyed with ⊘ + reason; Admin sees "Include anyway" toggle |
| Fixed cost | off | Toggle "Booked in advance" (allows future date, optional link to stop) |

Exact mode: per-person inputs + live "₹X remaining" bar; **Save disabled** until exactly 0; helper "Split remaining equally".

Changing the date re-computes the eligible set instantly (so picking a Day-2 date greys out Neha).

### 13.6 State matrix (loading / empty / error)

| Screen | Loading | Empty | Error |
|---|---|---|---|
| Landing "Recent trips" | 2 skeleton cards | hidden | silent |
| Route | 3 skeleton stop cards | "No stops yet — add your first stop" + CTA | "Couldn't load route" + Retry |
| Expenses | 5 skeleton rows | "No expenses yet. Add the first one — takes 3 taps." | Retry banner; cached list stays visible |
| Balances | skeleton cards | "Everyone's square 🎉" | Retry |
| People | skeleton rows | (never empty: at least you) | Retry |
| Summary | skeleton KPIs + chart placeholders | "Nothing to analyse yet" | Retry |
| Join | spinner on submit | — | invalid code / closed trip / network: specific messages |
| Any mutation | button spinner + disabled | — | toast with **Retry**, never a silent failure |
| Offline | — | — | persistent banner "You're offline — changes will fail" |

### 13.7 Accessibility & polish (cheap wins)

- Labels on all inputs; visible focus rings; contrast ≥ 4.5:1; `aria-live` for toasts.
- Tap targets ≥ 44 px; no hover-only affordances.
- `prefers-reduced-motion` respected; subtle transitions only (150–200 ms).
- Charts always paired with an accessible table.
- `<meta name="theme-color">`, proper `<title>` per route, favicon, OG image for link previews (nice for WhatsApp shares).

### 13.8 Routing

```
/                      Landing
/join/:code            Join flow (works logged-out → anonymous sign-in → name → join)
/t/:tripId/route
/t/:tripId/expenses
/t/:tripId/balances
/t/:tripId/people
/t/:tripId/settings
/t/:tripId/summary     (available anytime as "preview"; final when closed)
/demo                  Clones demo trip, redirects into it
```

Add the SPA fallback rewrite for Vercel (see §24) or deep links like `/join/ABC123` will 404.

---

## 14. End-of-trip analysis screen

Triggered by Admin → **Close trip** (confirm dialog shows total spend + number of expenses). Also available as a **"Preview settlement"** anytime before closing (clearly labelled *Preview*).

**Layout (mobile, top → bottom)**

1. **Hero KPIs (cards):** Total trip cost · Avg per person · # expenses · # days · (extras: biggest expense, top spender).
2. **Per-person spend table:** Name · Paid · Consumed (their share) · Net (green/red).
3. **Paid vs Consumed chart:** grouped bar per person (+ table fallback).
4. **Category breakdown:** doughnut + legend with ₹ and %. Slices sum to total.
5. **Day-wise trend:** bar per day (zero-filled) + optional cumulative line. X-axis labelled "Day 1 · 2 Dec".
6. **Settlement plan:** list of cards **"Karan → Aman · ₹2,900"** with:
   - ✅ **Mark as paid** (extra)
   - 💸 **Pay via UPI** / QR (extra; needs payee VPA)
   - 📤 **Share on WhatsApp** (extra)
7. **"How was this calculated?"** expander: shows each person's `paid − consumed = net` and a one-liner: *"Transfers minimised from N possible payments to M."*
8. Footer: **Reopen trip** (admin), **Export** (extra).

**Acceptance:** numbers on this screen must equal the Balances tab, which must equal hand calculation of Dataset A/B in §10.8/§16.

---

## 15. Extra features ladder

> PS §6: quality > quantity; must work on the deployed site; must be listed in the README. Pick **4–6** and make them excellent.

| Rank | Extra | Effort | Impact | Risk | Notes |
|---:|---|---:|---|---|---|
| 1 | **Try Demo** (clone pre-filled Rajasthan trip per evaluator) | 1 h | ★★★★★ | low | Directly serves "pre-filled demo trip recommended" + instant evaluator WOW |
| 2 | **UPI pay link + QR** on each settlement card; optional payee VPA in profile; "Mark as paid" status | 1.5 h | ★★★★★ | low | `upi://pay?pa=<vpa>&pn=<name>&am=<amount>&cu=INR&tn=TripSplit` — India-native; shows product thinking |
| 3 | **Map view** (Leaflet): numbered markers, polylines styled by mode (dashed for flight), per-leg distance/ETA | 1.5 h | ★★★★ | low | PS sample item 8 literally mentions a map |
| 4 | **Percent & shares splits** | 0.75 h | ★★★★ | low | Engine already has `splitWeighted` |
| 5 | **Activity feed** ("Riya added Dinner ₹2,400", "Neha joined") | 1 h | ★★★★ | low | Reinforces "no data loss" + collaboration story |
| 6 | **WhatsApp summary share** (pre-filled text of settlement) | 0.5 h | ★★★ | none | `https://wa.me/?text=…` |
| 7 | **Settle-up preview anytime** | 0.25 h | ★★★ | none | Reuses summary components |
| 8 | **Stop suggestions** (places/food/travel tips) via Gemini through `/api/suggest` | 1.5 h | ★★★ | med | Cache per stop name; 5 s timeout; hide card on failure; label "AI suggestions" |
| 9 | **Per-stop spending** (link expense → stop; cost per stop chart) | 0.75 h | ★★★ | low | `expenses.stop_id` already in schema |
| 10 | **PWA install** (manifest + minimal service worker for shell) | 0.5 h | ★★ | low | Don't promise offline writes |
| 11 | **CSV export** of expenses + settlement | 0.5 h | ★★ | none | — |
| 12 | **Ghost members** (add friend without account) | 1 h | ★★★ | low | Real-world useful |
| 13 | **Multi-currency with manual FX** | 2 h+ | ★★ | high | Skip unless everything else is done |
| 14 | **Receipt photo upload** | 1.5 h | ★★ | med | Storage + policies; skip |

**Recommended bundle (matches the §17 schedule):**

- **Tier 1 — scheduled, ~3 h total:** #1 Try Demo, #2 UPI link/QR + mark paid, #6 WhatsApp share, #7 settle preview.
- **Tier 2 — only if you hit Gate C on time:** #3 map view, #4 percent/shares, #5 activity feed.
- **Tier 3 — stretch:** #8 Gemini suggestions, then #9–#12.

---

## 16. Demo trip & seed data

### 16.1 Why

- Deliverable 1 says a **pre-filled demo trip is recommended**; evaluators run hidden tests → give them a safe sandbox.
- `clone_demo_trip()` creates **a fresh private copy per click**, with dates relative to today, the caller as Admin. Nobody can ruin anybody else's demo.
- Also keep one **read-mostly "Closed" showcase** reachable from the landing page so the Summary screen is visible in 5 seconds.

### 16.2 Dataset A (PS-exact, used in tests + the video)

Members: Aman (Admin), Riya, Karan (all active from Day 1), Neha (joins Day 4).
Route: Delhi → Jaipur → **Ajmer** (added Day 3) → Pushkar → Udaipur.
Modes: Delhi→Jaipur **train**, Jaipur→Ajmer **cab** (inherited), Ajmer→Pushkar **cab**, Pushkar→Udaipur **bus**.
Expenses: hotel ₹9,000 (fixed) · dinner ₹2,400 · scooter ₹1,200 → expected results in **§10.8 G1**.

### 16.3 Dataset B (richer, for charts) — expected values asserted in tests

| # | Day | Title | Category | Paid by | Amount | Participants | Fixed |
|---|---:|---|---|---|---:|---|:---:|
| 1 | 1 | Jaipur hotel | stay | Aman | 9,000 | Aman, Riya, Karan | ✔ |
| 2 | 1 | Delhi→Jaipur train tickets | transport | Aman | 3,600 | Aman, Riya, Karan | ✔ |
| 3 | 2 | Dinner in Jaipur | food | Riya | 2,400 | Aman, Riya, Karan | |
| 4 | 3 | Cab to Ajmer | transport | Karan | 1,800 | Aman, Riya, Karan | |
| 5 | 4 | Scooter rental | transport | Karan | 1,200 | all four | |
| 6 | 5 | Udaipur boat ride | activities | Neha | 2,000 | all four | |
| 7 | 5 | Block-print shopping | shopping | Riya | 3,200 | Riya, Neha | |
| 8 | 6 | Farewell dinner | food | Riya | 2,800 | all four | |

**Expected:**

| Person | Paid | Consumed | Net |
|---|---:|---:|---:|
| Aman | 12,600 | 7,100 | **+5,500** |
| Riya | 8,400 | 8,700 | **−300** |
| Karan | 3,000 | 7,100 | **−4,100** |
| Neha | 2,000 | 3,100 | **−1,100** |

Total **₹26,000** · Settlement (3): **Karan → Aman 4,100 · Neha → Aman 1,100 · Riya → Aman 300**.
Categories: stay 9,000 · transport 6,600 · food 5,200 · activities 2,000 · shopping 3,200.
Days: 12,600 · 2,400 · 1,800 · 1,200 · 5,200 · 2,800.

### 16.4 Seeding approach

- `supabase/seed.sql` inserts a **template trip** (flagged `is_template = true`, readable by anyone via RPC only) + its stops/members/expenses.
- `clone_demo_trip(display_name)` copies rows with new UUIDs, maps template members → new members (caller takes the Admin slot "Aman"), and shifts dates so **Day 6 = today** (trip ends "today" → evaluator can close it right away).
- Add a tiny **"Reset demo"** button on demo trips (re-clone) — handy during your own testing.

---

## 17. Hour-by-hour battle plan + cut ladder

### 17.0 The first 60 minutes (do in this order)

- [ ] **Repo:** create a **public** GitHub repo `tripsplit`. First file: `.gitignore` containing `.env`, `.env.*`, `!.env.example`, `node_modules`, `dist`. *Then* the first commit (after 09:00 IST).
- [ ] **Scaffold:** `npm create vite@latest tripsplit -- --template react-ts` → add Tailwind, React Router, TanStack Query, supabase-js, date-fns, zod, lucide-react, Vitest. (Declare these as boilerplate in README.)
- [ ] **Supabase:** new project, region **Mumbai (South Asia)**. Copy URL + anon key into local `.env` (ignored). Enable **Anonymous sign-ins**.
- [ ] **Vercel:** import the repo, set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, add `vercel.json` rewrite (§24), deploy the Vite hello-world. **You now have a live URL.** Every later push redeploys.
- [ ] **Tokens + shell:** paste `tokens.css`, build the bottom-tab layout with placeholder pages and routes (§13.8).
- [ ] **Supabase client + auth bootstrap:** anonymous session on app load, profile row with display name.
- [ ] **Commit + push.** Verify the Vercel URL loads on your phone.

### 17.1 Schedule (IST)

| # | Clock | Phase | Deliverable / exit criteria |
|---|---|---|---|
| **Day 1 — Mon 7 Dec** |||
| 0 | 09:00–09:45 | **Setup** (§17.0) | Live hello-world on Vercel; Supabase connected |
| 1 | 09:45–11:15 | **Schema + RLS + RPC skeleton** | Migrations applied: tables, enums, deferred split-sum trigger, `is_trip_member/admin`, `create_trip`, `join_trip`, `add_expense`; manual SQL smoke test |
| 2 | 11:15–13:15 | **Money engine + tests** | `parse`, `eligibility`, `split`, `balances`, `settle`, `analytics` + **G1–G8** green + property tests green |
| — | 13:15–14:00 | Lunch / walk | — |
| 3 | 14:00–15:30 | **Landing, create trip, join** | S0, S1, S11 working with anonymous auth; join by code and link; roles set → **Gate A (15:30)** |
| 4 | 15:30–17:30 | **People tab** | Member list, invite sheet (code/link/QR/share), mark-as-left with date, admin role actions, join banner |
| 5 | 17:30–20:00 | **Expenses** | Quick-add sheet (equal + exact), eligibility UI with ⊘ + admin "include anyway", fixed-cost toggle, list by day, edit/delete w/ version check. *If ahead: percent/shares.* |
| — | 20:00–20:45 | Dinner | — |
| 6 | 20:45–22:15 | **Balances + deploy v1** | Balances tab from engine; run **Dataset A** on the live URL by hand → **Gate B (22:15)** |
| 7 | 22:15–00:30 | **Route tab** | Stops CRUD, insert-between, ▲▼ reorder (DnD if time), mode chips per leg, stop details, leg distance/ETA |
| — | 00:30 | **Push, confirm Vercel is green, sleep** | — |
| **Day 2 — Tue 8 Dec** |||
| — | 07:00–08:00 | Breakfast + triage | Re-run Dataset A on live; write bug list; draft README stack/setup/env sections |
| 8 | 08:00–09:30 | **Realtime + concurrency** | Channel + debounced invalidation, LivePill, polling fallback, idempotency, patch-only stop updates; **2-browser test**; *activity feed UI if smooth* |
| 9 | 09:30–12:00 | **Close trip + Summary + settlement** | §14 complete; **UPI link/QR, Mark paid, WhatsApp share**; numbers match Dataset B → **Gate C (12:00)** |
| 10 | 12:00–13:00 | **Demo seed + Try Demo + showcase trip** | `/demo` clones Rajasthan trip; landing CTA |
| — | 13:00–13:45 | Lunch | — |
| 11 | 13:45–15:15 | **Tier-2 extras** | Leaflet map view; then percent/shares if not done |
| 12 | 15:15–15:55 | **Polish pass** | State matrix (§13.6), real-phone responsive pass (360/390/768), a11y basics, Lighthouse mobile |
| 13 | 15:55–16:30 | **README + screenshots** | §20 filled; screenshots from demo trip; extras listed |
| ⛔ | **16:30** | **FEATURE FREEZE** | No new features. Only P0 bug fixes from here |
| 14 | 16:30–17:00 | **Section 5 run on the live site** | Walk E1–E9 (+E10–E14) in two browsers; fix only what fails |
| 15 | 17:00–17:30 | **Video (optional), secret scan, submit** | §21, §22 |
| ✅ | **17:30** | **SUBMIT** | — |
| — | 17:30–18:00 | Buffer | Re-check the live URL in incognito; do **not** push risky changes |

### 17.2 Gates (go/no-go)

| Gate | When | Must be true | If not |
|---|---|---|---|
| A | Mon 15:30 | Live URL; create trip; join via code in a 2nd browser; roles stored | Skip QR/share polish; stay on core |
| B | Mon 22:15 | Expenses with late-joiner rule + exact/equal; balances correct for Dataset A; deployed | **Cut ladder steps 1–4 now.** Route simplifies (buttons only, no map) |
| C | Tue 12:00 | Route, realtime-or-refresh, close trip, summary, settlement all live | Drop Tier-2 extras entirely; spend the time on Section 5 tests |
| D | Tue 16:30 | README done, extras verified on live site | Remove any extra that doesn't work live **and** from the README |

### 17.3 Cut ladder (drop in this order when behind)

1. Gemini suggestions · 2. PWA / CSV / ghost members / multi-currency · 3. Map view · 4. Percent/shares · 5. Activity feed UI · 6. Drag-and-drop (keep ▲▼ buttons) · 7. UPI **QR** (keep the plain link) · 8. Realtime (fall back to refetch-on-focus + 15 s poll — the PS says refresh-based sync is the minimum).

**Never cut:** money-engine tests · late-joiner/early-leaver rule · settlement minimisation · Section 5 behaviours · responsive layout · public deployment · README logic explanation · **no secrets in git**.

### 17.4 Working agreements with yourself

- **Commit every 30–45 min** with conventional messages (`feat:`, `fix:`, `test:`, `docs:`). Push each time → Vercel preview doubles as backup.
- **Timebox styling:** get it working in plain components first; polish only in Phase 12.
- **One source of truth for money:** if a number looks wrong, fix the engine + add a failing test first, then the UI.
- **Test on a real phone** at Gate A, B and C (use the Vercel URL; for local use `vite --host`).
- **Food, water, sleep.** The 00:30–07:00 sleep block is worth more than any 6 hours of tired debugging.

---

## 18. Testing & QA

### 18.1 Unit tests (Vitest) — IDs referenced in §5

| ID | Asserts |
|---|---|
| `parse.valid/invalid` | `"1,234.5"→123450`, `"12.345"→null`, `"abc"→null`, `""→null`, `"0.01"→1`, `"1e3"→null` |
| `late-joiner.default-excludes` | Neha (`activeFrom` Day 4) not in Day-2 default participants |
| `late-joiner.inclusive-first-day` | Day-4 expense **includes** Neha |
| `early-leaver.excludes-after` | `activeUntil` Day 5: Day 5 included, Day 6 excluded |
| `partial-split.only-selected` | Non-participants' consumed unchanged |
| `payer-in-split.net` | Payer net = amount − own share |
| `rounding.1000-by-3` / `.100.01-by-4` / `.0.01-by-3` | G2 values |
| `weighted.percent` / `.shares` | G2 values; Σ = total |
| `exact.ok/remaining` | Remaining sign convention |
| `settle.G1` … `settle.G5`, `settle.cycle-is-empty`, `settle.exact-beats-greedy` | G1–G5 |
| `analytics.G9` | Category/day/per-person totals reconcile with total |
| `analytics.out-of-range-dates` | Out-of-range expenses bucketed, totals intact |
| `route.insert-middle` | Key lies strictly between neighbours; order preserved |
| `route.mode-persist` | Patch only `mode_to_next` |
| `dates.todayIn` | Uses trip tz; `2026-12-07` never parsed via `new Date(str)` |

### 18.2 E2E (Playwright, against the **deployed** URL)

Script the **sample scenario** with two browser contexts (Aman, Riya) + a third for Neha:

1. Aman: Try-create "Rajasthan Trip", route Delhi→Jaipur→Pushkar→Udaipur, set modes.
2. Aman: add hotel ₹9,000 (fixed). Riya joins via code, adds dinner ₹2,400.
3. Aman: insert **Ajmer** between Jaipur and Pushkar → Riya's page shows it within seconds.
4. Both edit **different fields** of one stop concurrently → both edits persist (E7).
5. Neha joins (set `active_from` to Day 4 via admin for the test) → she's greyed out on Day-2 expenses.
6. Karan/Aman adds scooter ₹1,200 split among four.
7. Aman closes trip → assert Summary totals and settlement equal **G1**.

Keep it as `npm run e2e`; run it before submit and after the final deploy.

### 18.3 Manual QA checklist (phone + desktop)

- [ ] 360×640, 390×844, 768×1024, 1280×800: no horizontal scroll, tap targets ≥ 44 px.
- [ ] iOS Safari: inputs ≥ 16 px font (prevents zoom); use `100dvh` not `100vh`.
- [ ] Slow 3G throttle: skeletons show; mutations show spinners; failures show retry.
- [ ] Offline toggle: banner appears; recovery refetches.
- [ ] Incognito: Landing → Try Demo works with zero signup.
- [ ] Join link opened logged-out and logged-in; wrong code; closed trip.
- [ ] Paste a join link in WhatsApp → preview image/title look right.
- [ ] Lighthouse mobile (Performance, Accessibility, Best Practices) ≥ 90 on the trip page.
- [ ] Console free of errors on all main screens.

---

## 19. Deployment & ops

### 19.1 Supabase

1. Project region **Mumbai**; strong DB password stored in a password manager (never in the repo).
2. Apply migrations from `supabase/migrations` (SQL editor or Supabase CLI).
3. Auth: anonymous enabled; redirect URLs: `http://localhost:5173`, your Vercel domain.
4. Realtime: confirm the tables are in the `supabase_realtime` publication.
5. Add a `ping()` function for keep-alive:
   ```sql
   create or replace function ping() returns text language sql stable as $$ select 'ok' $$;
   grant execute on function ping() to anon;
   ```

### 19.2 Vercel

- Framework preset: Vite. Env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL`; server-only `GEMINI_API_KEY` (if used).
- Add `vercel.json` SPA rewrite (§24).
- Keep **Production = main branch**. After the freeze, only push if a Section 5 test fails.

### 19.3 Keep-alive (free tiers can pause when idle)

`.github/workflows/keepalive.yml`:

```yaml
name: keepalive
on:
  schedule: [{ cron: '0 6 */3 * *' }]   # every ~3 days
  workflow_dispatch:
jobs:
  ping:
    runs-on: ubuntu-latest
    steps:
      - run: >
          curl -fsS "$SUPABASE_URL/rest/v1/rpc/ping"
          -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" -d '{}'
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_ANON_KEY }}
```

Add the two repo **secrets** in GitHub settings (not in code). Also manually open the site once a day until the evaluation end date.

### 19.4 Post-deploy smoke (30 s, every deploy)

Open live URL → Try Demo → Balances show expected numbers → add ₹1 expense → appears → delete it.

---

## 20. README skeleton (graded!)

Copy into `README.md` and fill in. The PS explicitly requires: **overview, features, tech stack, setup steps, env vars, how late-joiner and settlement logic works, list of extra features, screenshots, `.env.example`.**

````markdown
# 🧭 TripSplit — plan the route, split the bill, settle in the fewest payments

**Live:** https://<your-app>.vercel.app  ·  **Repo:** https://github.com/<you>/tripsplit
**Try it in 10 seconds:** open the live link → **Try demo** (no signup).
Built solo for **GDG IIT Patna × Hack2Skill** (7–8 Dec 2026).

## Screenshots
| Route | Add expense | Balances | Summary & settlement |
|---|---|---|---|
| docs/screenshots/route.png | docs/screenshots/expense.png | docs/screenshots/balances.png | docs/screenshots/summary.png |

## Overview
One paragraph: the problem (plans in chats, costs in notes, one person doing the maths) and what TripSplit does.

## Features
### Core (Section 4)
- Trip & group: create, join by link/code, join/leave mid-trip, Admin/Member roles, shared data (realtime).
- Route: unlimited stops, insert/reorder/edit, per-leg travel mode, stop details.
- Expenses: equal/exact splits, fixed costs up front, late-joiner & early-leaver rule, admin override, exact rounding.
- Live balances.
- End-of-trip analysis: totals, per-person, category chart, day-wise chart, paid vs consumed, minimised settlement.

### ⭐ Extra features (all work on the deployed site)
1. Try-demo sandbox (per-visitor clone of a pre-filled trip)
2. UPI pay links + QR and "mark as paid"
3. WhatsApp share of the settlement
4. Map view with mode-styled legs
5. Percent & shares split types
6. Activity feed
<!-- list ONLY what actually works live -->

## Tech stack
Vite · React · TypeScript · Tailwind · TanStack Query · Supabase (Postgres, Auth, Realtime, RLS) · Chart.js · Leaflet · Vitest · fast-check · Playwright · Vercel.

## How the late-joiner / early-leaver logic works
(Paste §10.2 rules + the Dataset A example: Neha joins Day 4 → not charged for the hotel or Day-2 dinner, charged for the Day-4 scooter; Admin can force-include her.)

## How settlement works
1. Every amount is stored in **integer paise** — no floating point.
2. Each expense's split is computed deterministically; remainders are distributed one paisa at a time so shares **always sum exactly** to the total (DB constraint double-checks).
3. Net balance = paid − consumed (so your own share is never "owed to yourself").
4. Settlement uses **net balances**, so circular debts (A→B→C→A) cancel automatically.
5. We find the **minimum number of transfers**: exact search (bitmask DP over zero-sum groups) for ≤ 16 people, greedy beyond. Example where greedy alone loses: <A+6, B+5, C+5, D−10, E−6 → 3 vs 4 transfers>.
6. **No LLM is involved in any calculation.**

## Concurrency & sync
Realtime subscriptions + refetch fallback; optimistic locking on expenses; fractional-index ordering for stops; patch-only updates; idempotent expense creation.

## Data model
(Short table list + link to `supabase/migrations`.)

## Setup
```bash
git clone <repo> && cd tripsplit
cp .env.example .env          # fill in your own Supabase values
npm install
# apply SQL in supabase/migrations/ to your Supabase project
npm run dev                   # http://localhost:5173
npm test                      # unit + property tests
npm run e2e                   # Playwright (set E2E_BASE_URL)
```

## Environment variables
| Name | Where | Purpose |
|---|---|---|
| VITE_SUPABASE_URL | client | Supabase project URL |
| VITE_SUPABASE_ANON_KEY | client | Public anon key (data protected by RLS) |
| VITE_APP_URL | client | Used to build share links |
| GEMINI_API_KEY | server only | (optional) stop suggestions |

## Testing
What's covered (golden fixtures, property tests, E2E scenario).

## Boilerplate, libraries & AI-assistance declaration
Vite React-TS template; libraries listed above; (AI assistance declaration if applicable).

## Known limitations / future work
Single base currency; no offline writes; …
````

---

## 21. Demo video storyboard (2 min, optional but cheap points)

| Time | Shot | Voice-over beat |
|---|---|---|
| 0:00–0:10 | Landing → Try demo | "Group trips: fun to plan, painful to settle. TripSplit fixes the second part." |
| 0:10–0:35 | Route tab: Delhi→Jaipur→Pushkar→Udaipur, modes set, **insert Ajmer** in the middle on one phone; second phone updates live | "Multi-stop route, a mode per leg, shared in real time." |
| 0:35–0:55 | Add hotel fixed cost ₹9,000; Riya adds ₹2,400 dinner in 3 taps | "Fixed costs up front; quick entry." |
| 0:55–1:15 | Neha joins via code on Day 4 → banner; Day-2 expense shows her ⊘; scooter split among 4 | "Late joiners are only charged from their join day — admins can override." |
| 1:15–1:25 | Balances tab: +₹4,900 / −₹1,700 / … | "Live balances, always summing to zero." |
| 1:25–1:50 | Close trip → Summary: KPIs, category + day charts, paid vs consumed, **minimised settlement**, UPI QR | "Fewest payments possible, with UPI links." |
| 1:50–2:00 | README + GitHub + tests badge | "Deterministic money logic, no LLM maths, fully tested." |

Record at 1080p portrait or a phone-in-frame layout; keep it ≤ 2:00; upload unlisted (YouTube/Drive) and link in README.

---

## 22. Submission checklist

**Functionality**
- [ ] §4 matrix: every P0 row ✔ **on the live URL**
- [ ] §5: E1–E9 pass in two browsers; E10–E14 spot-checked
- [ ] Dataset A on live = G1 numbers; Dataset B = §16.3 numbers
- [ ] Try Demo works from an incognito window

**Repo hygiene**
- [ ] Public GitHub repo, default branch up to date, README renders properly
- [ ] `.env.example` present with **placeholders only**
- [ ] `git log -p | grep -iE "(secret|service_role|apikey|api_key|password|eyJ)"` shows nothing sensitive *(check history, not just HEAD)*
- [ ] No `.env` committed; `.gitignore` correct
- [ ] Commit history shows work after Mon 7 Dec 09:00 IST
- [ ] Boilerplate/libraries (and any AI assistance) declared in README
- [ ] Extras list in README matches **only** what works live

**Deployment**
- [ ] Production URL loads in incognito on mobile data
- [ ] Deep link `/join/CODE` works (SPA rewrite)
- [ ] Supabase keep-alive workflow green; project not paused
- [ ] Rollback plan: previous good deployment noted in Vercel

**Submission**
- [ ] Live URL + GitHub link + (optional) video link pasted into the Hack2Skill form
- [ ] Submitted by **17:30**; confirmation screenshot saved
- [ ] Do not push risky changes after submitting

---

## 23. Risk register

| Risk | Likelihood | Impact | Mitigation | Trigger → action |
|---|---|---|---|---|
| Supabase project pauses / cold | Med | **Fatal** (dead link penalty) | Keep-alive cron + daily manual visit; note restore steps | Site errors → un-pause in dashboard immediately |
| Date/timezone off-by-one breaks late-joiner rule | Med | High | `YYYY-MM-DD` strings only; `todayIn(tz)` helper; tests with tz edge cases | Any Neha test failing → stop and fix before UI work |
| RLS blocks legit reads/writes (silent empty lists) | High | High | Test each table as member / non-member / admin in SQL editor early | Empty data with no error → check policies first |
| Realtime doesn't deliver (RLS/publication/replica identity) | Med | Med | Polling + focus refetch fallback from day 1 | Not live by 09:30 Day 2 → ship fallback, move on |
| Over-scoping extras | High | High | Cut ladder + gates; extras only after Gate C | Behind at any gate → apply ladder |
| Geocoder/OSRM/Gemini rate limits or outages | Med | Low | All optional, debounced, timeouts, UI hides on failure | Failure → feature hidden, core unaffected |
| Anonymous sessions lost → user "disappears" | Med | Med | Banner to link Google; rejoin by code | Support text in Join page |
| Double submit creating duplicate expenses | Med | Med | Client UUID idempotency + disabled button | — |
| Floating-point creeping in via a library | Low | High | Lint rule/grep for `parseFloat` and `toFixed` in `lib/money` | CI grep fails build |
| Evaluator can't find the main flow | Med | Med | **Try demo** CTA on landing; short "How it works" strip | — |
| Burnout | Med | High | Sleep 00:30–07:00; meals scheduled; hard freeze | — |

---

## 24. Appendix: snippets & gotchas

### 24.1 `vercel.json`

```json
{ "rewrites": [{ "source": "/((?!api/).*)", "destination": "/index.html" }] }
```

### 24.2 `.env.example`

```
# Public (shipped to the browser; protected by Row Level Security, not by secrecy)
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
VITE_APP_URL=https://your-app.vercel.app

# Server-only (Vercel env vars). NEVER prefix with VITE_ — it would ship to the browser.
GEMINI_API_KEY=
```

### 24.3 Timezone-safe date helpers (`src/lib/dates.ts`)

```ts
export type DateStr = string; // 'YYYY-MM-DD'

// 'en-CA' formats as YYYY-MM-DD
export const todayIn = (tz: string): DateStr =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date());

const utcDays = (s: DateStr) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
export const dayIndex = (tripStart: DateStr, d: DateStr) => utcDays(d) - utcDays(tripStart) + 1;   // Day 1 = start
export const clampToTrip = (d: DateStr, start: DateStr, end: DateStr) => (d < start ? start : d > end ? end : d);
```

### 24.4 Query keys

```ts
['trip', tripId] · ['members', tripId] · ['stops', tripId] · ['expenses', tripId] · ['activity', tripId]
```

### 24.5 Join code generator (server-side in `create_trip`)

Alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I), length 6 → ~1 billion combos; loop on unique-violation. Client normalises with `trim().toUpperCase()`.

### 24.6 UPI link builder (extra)

```ts
export const upiLink = (vpa: string, name: string, amountMinor: number, note = 'TripSplit') =>
  `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(name)}` +
  `&am=${(amountMinor / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
```
(`toFixed` is acceptable **here** — display/serialisation only, never for arithmetic. Keep it out of `lib/money`.)

### 24.7 Gotchas cheat-sheet

| Gotcha | Fix |
|---|---|
| Deep links 404 on Vercel | SPA rewrite (24.1) |
| `VITE_` env vars are public | Only put non-secret values there |
| Supabase returns `[]` instead of an error when RLS blocks | Test policies as each role; log `error` and `count` |
| Realtime DELETE payload only has PK | Soft deletes; `replica identity full` where needed |
| iOS zooms on inputs < 16 px | Set inputs to ≥ 16 px |
| `100vh` jumps on mobile browsers | Use `100dvh` |
| `new Date('2026-12-07')` parses as UTC | Never for eligibility; use string compare |
| `toFixed`/`parseFloat` in money math | Banned in `lib/money` (CI grep) |
| Chart.js canvas inside hidden tab renders blank | Mount on tab activation / call `chart.resize()` |
| Leaflet default marker icons break under bundlers | Import marker images explicitly or use `divIcon` |
| Leaflet inside a hidden container has 0 size | `invalidateSize()` after showing |
| Anonymous auth abuse/rate limits | Keep sign-in on first interaction, not on page load for bots; don't loop retries |
| Large `closed_snapshot` | Store only totals + transfers; recompute details on demand |

### 24.8 Commit message convention

`feat(expenses): quick-add sheet` · `fix(settle): tie-break by id for determinism` · `test(money): add G4 exact-vs-greedy` · `docs: README logic section` · `chore: keepalive workflow`

---

### ✅ Definition of "done" for the whole operation

A stranger opens the live URL on a phone, taps **Try demo**, adds an expense in three taps, sees Neha excluded from the hotel, watches a second device update, closes the trip, and gets a short list of who pays whom — with every number matching the golden fixtures — and the README explains exactly why.
