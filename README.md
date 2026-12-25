# GoTrip AI

> **Plan Smarter. Travel Better. Experience More.**

![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5.4-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Auth%20%26%20Edge%20Functions-3FCF8E?logo=supabase&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-RLS-4169E1?logo=postgresql&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-Edge_Proxy-4285F4?logo=google&logoColor=white)
![Duffel API](https://img.shields.io/badge/Duffel_API-v2_Test_Mode-111827)
![Hotelbeds](https://img.shields.io/badge/Hotelbeds-Test_Mode_mTLS-0F172A)

**GoTrip AI** is a multi-user, AI-powered travel planning and adaptive itinerary optimization web application developed as a college minor project. It combines Google Gemini AI, real test-mode flight and hotel APIs (Duffel & Hotelbeds), automatic destination resolution, personalized preference learning, dynamic replanning, budget estimation with live currency conversion, post-trip analytics, and PDF travel dossier export in one unified workspace.

> **Status:** Active Development / Academic Minor Project. External flight and hotel integrations operate in **Test Mode** — real bookings, reservations, ticket issuance, and payment processing are **not** implemented.

---

## Table of Contents

- [About the Project](#about-the-project)
- [Problem Statement](#problem-statement)
- [Project Objectives](#project-objectives)
- [Key Features](#key-features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Application Workflows](#application-workflows)
- [Database Architecture](#database-architecture)
- [Project Directory Structure](#project-directory-structure)
- [API Integrations](#api-integrations)
- [Security](#security)
- [Installation and Setup](#installation-and-setup)
- [Supabase Configuration](#supabase-configuration)
- [Current Development Status](#current-development-status)
- [Limitations](#limitations)
- [Future Roadmap](#future-roadmap)
- [Contribution Guidelines](#contribution-guidelines)
- [License](#license)
- [Acknowledgments](#acknowledgments)

---

## About the Project

GoTrip AI helps travelers plan, review, customize, and export complete trips from a single responsive application. Instead of juggling separate tabs for maps, flights, hotels, budgets, and notes, users choose human-readable departure and destination names in a full-screen map picker while GoTrip AI automatically resolves airport and hotel destination codes, searches real test-mode offers, generates personalized itineraries, tracks actual execution against the plan, and learns conservatively from repeated user behavior.

---

## Problem Statement

Traditional travel planning workflows suffer from:
- **Fragmented platforms** requiring separate tools for flights, hotels, maps, and itineraries.
- **Technical provider codes** (IATA airport codes and hotel destination codes) that ordinary travelers should not need to know.
- **Static itineraries** that fail to adapt gracefully when delays, closures, weather, or time changes occur.
- **Weak personalization** where preferences are either ignored or overwritten by a single click.
- **Limited feedback loops** between planned itineraries, actual trip execution, and future recommendations.
- **Disconnected budgets** that mix currencies or fail to sync dynamically when flights or hotels change.

GoTrip AI addresses these gaps using a unified React/TypeScript workspace backed by Supabase PostgreSQL, RLS-protected user data, server-side Deno Edge Functions, and deterministic recommendation, budget, learning, and analytics engines.

---

## Project Objectives

1. Provide a unified full-screen desktop and mobile-friendly travel planning workspace.
2. Generate personalized day-by-day itineraries, city guides, and country guides using Google Gemini.
3. Integrate real test-mode flight offers via Duffel API v2.
4. Integrate real test-mode hotel availability and CheckRate verification via Hotelbeds (mTLS).
5. Automatically resolve departure and destination airports and Hotelbeds destination codes from readable place names.
6. Implement safe, evidence-based preference learning with explicit user override controls.
7. Support user-controlled dynamic itinerary replanning with day-level previews and undo history.
8. Calculate live multi-currency trip budgets synced across the entire planner.
9. Provide honest, deterministic post-trip learning analytics from actual execution records.
10. Enforce multi-user authentication and Row Level Security across all user-owned data.
11. Export clean travel dossiers as PDFs containing exact selected flight and hotel details.

---

## Key Features

### AI-Powered Travel Planning
- Full-screen desktop **AI Planner**, **AI City Guide**, and **AI Country Guide** workspaces (mobile/tablet layouts preserved).
- Personalized itinerary generation, AI chat companion, and grounded recommendation explanations (`Why this?` with explicit evidence provenance labels).

### Flight Search (Duffel API v2 — Test Mode)
- Automatic airport resolution using multi-segment name matching, administrative-qualifier stripping, multi-airport selectors (e.g., London, Paris, Tokyo, New York, Shanghai, Beijing), and coordinate-based nearest-airport fallback.
- Country-only prompts (e.g., selecting Nigeria, Mexico, India, or the US asks the user to choose a city first).
- Distinct `Flight Option N` comparison cards with live profile currency conversion and test-offer labeling.

### Hotel Search & AI Selection (Hotelbeds — Test Mode)
- Queries locally synchronized `public.hotelbeds_destinations` with alias support (e.g., Bengaluru/Bangalore) and country scoping.
- One-shot on-demand country synchronization via `hotelbeds-sync-destinations` when a destination country is not yet in the local table.
- Horizontal desktop hotel cards with official Hotelbeds photos/addresses/amenities when provided.
- Deterministic **AI Hotel Recommendation Engine** (`0–100` match score across budget, quality, location, preferences, amenities/theme, room/board, and cancellation) with auto-selection, one-shot CheckRate verification, `Why this hotel?` explanations, and full manual override controls.

### Adaptive Personal Travel Intelligence
- Separates explicit user preferences from inferred behavioral signals (`public.user_preference_signals`).
- Conservative stability threshold (`>= 3` consistent observations), recency weighting, contradiction detection, and weather/closure exclusion guards.
- Deterministic `0–100` confidence scoring with `long_term` vs `trip_specific` scope labels.
- User controls to toggle learning on/off, confirm, ignore/restore individual categories, or reset learned signals without modifying explicit preferences.

### User-Controlled Intelligent Replanning
- Replan reasons including unavailable, late, too far, expensive, not interested, closed, **weather** (user-reported — no live weather API is integrated), and **less time available**.
- Day-level itinerary change preview protecting completed (`actualExecution`) and pinned stops.
- Replanning history and LIFO undo persistence via `services/replanHistoryService.ts`.

### Post-Trip Learning Analytics
- Dedicated **Travel Analytics** dashboard inside **My Plans**.
- Deterministic KPIs: confirmed trips, destinations, travel days, planned/completed/skipped stops, completion rate, delay counts, travel pace classification, and evidence-backed personal insights.
- Honest budget separation: never treats estimated totals or test offers as actual spending.

### Budget Management & PDF Export
- Category-wise budget breakdown with live exchange-rate conversion (`open.er-api.com`, 6-hour cache).
- Single-source-of-truth cost sync across top header, Budget Breakdown, Itinerary summary sidebar, PDF export, and confirmed trip save.
- Persistent planner tabs (Overview, Itinerary, Accommodation, Travel Insurance, Visa) that stay mounted across tab switches so selections and API results never disappear.
- PDF export (`jsPDF`) featuring exact selected Duffel flight & Hotelbeds hotel/rate details (or `"Not selected"`), daily itinerary, and closing greeting.

### Additional Features
- **Travel Insurance:** Provider-independent adapter architecture, deterministic coverage-first scoring engine, and UI tab (`Travel Insurance` option under Travel Needs). Live quotes require onboarding a licensed provider API.
- **Draft-to-Confirmed Trip Lifecycle:** Trips remain drafts until the user explicitly clicks **Confirm and Book**; only `confirmed` (and legacy `saved`) trips appear in **My Plans**.
- **Multi-user Authentication & Profiles:** Email signup/login/logout, profile editing, currency/language preference persistence, wishlist, and dark mode.

---

## Technology Stack

| Category | Technology | Purpose |
|---|---|---|
| Frontend | React `18.3.1` | Component-based UI |
| Language | TypeScript `5.5.4` | Static typing |
| Build Tool | Vite `5.4.1` | Dev server (port `3000`) & production builds |
| Styling | Tailwind CSS | Responsive utility-first styling |
| Icons | `lucide-react` `0.460.0` | UI iconography |
| Backend / Serverless | Supabase Edge Functions (Deno) | Secure server-side API proxy & sync jobs |
| Database | PostgreSQL (Supabase) | Persistent storage with RLS |
| Authentication | Supabase Auth | JWT sessions & multi-user isolation |
| AI | Google Gemini (`gemini-3.8-flash` / `gemini-3.5-flash-lite`) | Planning, chat, guides, replanning |
| Flight API | Duffel API v2 (Test Mode) | Real test flight offer search |
| Hotel API | Hotelbeds Hotel & Content API (Test Mode) | Destination sync, availability, CheckRate (mTLS) |
| Currency FX | `open.er-api.com` | Live exchange rates (cached 6h) |
| Maps & Geocoding | Leaflet, Nominatim, OSRM | Full-screen map picker, geocoding, routing |
| PDF Export | `jsPDF` `2.5.2`, `html-to-image` `1.11.13` | Client-side PDF travel dossier generation |
| Markdown | `react-markdown` `9.0.1` | Formatted AI chat responses |

---

## System Architecture

```mermaid
flowchart TB
    User["Traveler (Browser)"]
    FE["React 18 + TypeScript + Vite SPA"]
    Auth["Supabase Auth (JWT)"]
    DB["PostgreSQL + Row Level Security"]
    Edge["Supabase Edge Functions (Deno)"]
    Gemini["Google Gemini API"]
    Duffel["Duffel API v2 (Test Mode)"]
    HBContent["Hotelbeds Content API (HTTPS + SHA-256)"]
    HBBooking["Hotelbeds Hotel API (mTLS + SHA-256)"]
    FX["open.er-api.com (FX Rates)"]
    OSM["Nominatim / Leaflet / OSRM"]

    User --> FE
    FE --> Auth
    FE --> DB
    FE --> Edge
    FE --> FX
    FE --> OSM
    Edge --> Gemini
    Edge --> Duffel
    Edge --> HBContent
    Edge --> HBBooking
```

---

## Application Workflows

### Flight Search
```mermaid
sequenceDiagram
    participant U as User
    participant M as MapPicker / SmartDestinationSearch
    participant R as smartDestinationResolver
    participant F as FlightSummaryCard
    participant E as flight-search (Edge Function)
    participant D as Duffel API v2 (Test)

    U->>M: Selects city name
    M->>R: Resolves airport name & IATA code
    R-->>F: Shared DestinationContext
    F->>E: POST /functions/v1/flight-search (JWT)
    E->>D: POST /air/offer_requests
    D-->>E: Test flight offers
    E-->>F: Normalized FlightOffer[]
    F-->>U: Distinct Flight Option cards + FX conversion
```

### Hotel Search & AI Selection
```mermaid
sequenceDiagram
    participant F as HotelAvailabilityCard
    participant H as hotelAvailabilityService
    participant DB as public.hotelbeds_destinations
    participant S as hotelbeds-sync-destinations
    participant E as hotelbeds-hotel-search
    participant HB as Hotelbeds Test API (mTLS)
    participant AI as hotelRecommendationService

    F->>H: resolveHotelbedsDestinationCode(city, country)
    H->>DB: RLS SELECT (alias + country scope)
    alt Country not synced locally
        F->>S: One-shot triggerDestinationSync(countryCode)
        S->>HB: GET /locations/destinations
        S->>DB: Upsert destination rows (service_role)
        F->>H: Retry local lookup
    end
    F->>E: POST /functions/v1/hotelbeds-hotel-search
    E->>HB: mTLS POST /hotel-api/1.0/hotels
    HB-->>E: Availability + Content enrichment
    E-->>AI: Deterministic 0-100 scoring
    AI-->>F: AI Recommended hotel + manual override
```

---

## Database Architecture

| Table | Purpose | RLS |
|---|---|---|
| `public.profiles` | User profile, currency, and language preferences | Enabled (`auth.uid() = id`) |
| `public.user_preferences` | Explicit likes, dislikes, pace, travel style, budget range | Enabled (`auth.uid() = user_id`) |
| `public.user_preference_signals` | Raw behavioral & execution feedback signals (`007_phase3_intelligence.sql`) | Enabled (`auth.uid() = user_id`) |
| `public.trips` | Confirmed/saved trips (`status`: `draft`, `confirmed`, `cancelled`, legacy `saved`) | Enabled (`auth.uid() = user_id`) |
| `public.trip_itineraries` | Day-by-day activity JSON & `actualExecution` records | Enabled (via parent `trips.user_id`) |
| `public.hotelbeds_destinations` | Synchronized Hotelbeds destination codes (`006_hotelbeds_destinations.sql`) | Enabled (read-only for authenticated users) |
| `public.hotelbeds_sync_state` | Pagination cursor & sync tracking | Enabled (written server-side via `service_role`) |

> **Note:** Migration files exist locally under `supabase/migrations/`. Verify `007_phase3_intelligence.sql` is applied in your remote Supabase project before using persistent behavioral signals.

---

## Project Directory Structure

```text
GoTrip AI Zip/
├── App.tsx                       # Root application shell, routing, auth restore, modals
├── index.tsx                     # React entry point
├── index.css                     # Global styles & reduced-motion rules
├── types.ts                      # Shared TypeScript interfaces
├── package.json                  # Scripts & dependencies
├── tsconfig.json                 # Frontend TypeScript config (excludes supabase/functions)
├── vite.config.ts                # Vite configuration (port 3000)
├── components/
│   ├── Navigation.tsx            # Desktop TopNav & mobile BottomNav
│   ├── LandingPage.tsx           # Public landing page
│   ├── TravelViews.tsx           # Home, Search, Detail, Profile, My Plans
│   ├── SmartPlan.tsx             # Full-screen AI Planner & upgraded MapPicker
│   ├── SmartDestinationSearch.tsx# Reusable debounced autocomplete component
│   ├── FlightSummaryCard.tsx     # Duffel flight search & distinct offer cards
│   ├── HotelAvailabilityCard.tsx # Hotelbeds search, AI selection & CheckRate UI
│   ├── HotelDestinationSearch.tsx# Local Hotelbeds destination lookup UI
│   ├── TravelInsuranceCard.tsx   # Provider-independent insurance UI
│   ├── BudgetBreakdownCard.tsx   # Live FX budget breakdown & cost sync
│   ├── PostTripAnalyticsView.tsx # Post-trip KPI & insight dashboard
│   ├── CityGuideModal.tsx        # Full-screen AI City Guide workspace
│   ├── CountryGuideModal.tsx     # Full-screen AI Country Guide workspace
│   ├── ReplanModal.tsx           # Dynamic replanning preview & history UI
│   ├── ExplanationModal.tsx      # Grounded explanation modal with evidence badges
│   ├── RecordActualModal.tsx     # Actual trip execution logger
│   ├── TripExecutionSummaryModal.tsx # Planned vs Actual trip summary
│   ├── Modals.tsx                # Profile, Preferences & Learned Controls, Settings
│   ├── AIChat.tsx                # Floating AI travel assistant
│   ├── HotelbedsMtlsTestPanel.tsx# Temporary authenticated mTLS diagnostic tool
│   └── HotelbedsSyncPanel.tsx    # Temporary authenticated global/country sync tool
├── services/
│   ├── supabaseClient.ts         # Browser Supabase client & check-account caller
│   ├── ai/                       # AIService & model config (gemini-3.8-flash / fallback)
│   ├── flightService.ts          # Duffel client & nearest-airport resolver
│   ├── airportResolutionService.ts# Multi-airport & country-to-city resolver
│   ├── destinationContext.ts     # Shared authoritative Origin/Destination context
│   ├── smartDestinationResolver.ts# Cached, deduplicated smart resolver
│   ├── hotelDestinationService.ts# Supabase destination lookup & sync trigger
│   ├── hotelAvailabilityService.ts# Hotelbeds availability, CheckRate & resolver
│   ├── hotelRecommendationService.ts# Deterministic 0-100 AI hotel scoring engine
│   ├── travelInsuranceService.ts # Provider-independent insurance adapter
│   ├── insuranceRecommendationService.ts# Deterministic 0-100 insurance scorer
│   ├── currencyService.ts        # Live FX conversion (open.er-api.com, 6h cache)
│   ├── budgetService.ts          # Multi-category budget engine
│   ├── preferenceService.ts      # Explicit preference CRUD
│   ├── preferenceLearningService.ts# Adaptive learning, confidence & scopes
│   ├── executionService.ts       # Execution feedback & behavior aggregation
│   ├── postTripAnalyticsService.ts# Deterministic post-trip analytics
│   ├── recommendationService.ts  # Personalized activity recommendation engine
│   ├── itineraryOptimizer.ts     # Geographic & pace itinerary optimizer
│   ├── replanService.ts          # Dynamic replanning service
│   ├── replanHistoryService.ts   # LIFO undo & replanning history
│   ├── explanationService.ts     # Grounded evidence-typed explanations
│   ├── tripPlannerSession.ts     # Centralized session state helper
│   ├── tripService.ts            # Draft-to-confirmed Supabase trip persistence
│   ├── profileService.ts         # Profile auto-creation & updates
│   └── data.ts                   # Static UI translations, currencies & catalog data
└── supabase/
    ├── config.toml               # Edge Function JWT configuration
    ├── migrations/               # PostgreSQL schema & RLS migrations
    └── functions/
        ├── deno.json             # Deno compiler configuration
        ├── _shared/hotelbeds.ts  # Shared mTLS, Content API & SHA-256 helpers
        ├── check-account/
        ├── gemini-chat/
        ├── gemini-plan/
        ├── flight-search/
        ├── hotelbeds-mtls-test/
        ├── hotelbeds-destinations/
        ├── hotelbeds-sync-destinations/
        └── hotelbeds-hotel-search/
```

---

## API Integrations

- **Google Gemini (`gemini-chat`, `gemini-plan`):** Runs strictly server-side through Supabase Edge Functions (`PRIMARY_MODEL = "gemini-3.8-flash"`, `FALLBACK_MODEL = "gemini-3.5-flash-lite"`). Powers AI chat, city/country guides, itinerary generation, and replanning.
- **Duffel API v2 (`flight-search`):** Runs in **Test Mode** via Supabase Edge Function. Supports return and one-way searches, cabin class, max stops, passenger counts, and normalized offer details. Real booking/ticketing is not implemented.
- **Hotelbeds (`hotelbeds-hotel-search`, `hotelbeds-sync-destinations`, `hotelbeds-destinations`):** Runs in **Test Mode**. Booking API calls (`availability`, `checkrates`) use **mTLS** (`https://api-mtls.test.hotelbeds.com`), while Content API calls (`destinations`, hotel enrichment) use HTTPS + SHA-256 `X-Signature` (`https://api.test.hotelbeds.com`). Real reservations are not implemented.
- **Exchange Rates (`open.er-api.com`):** Client-side live FX conversion with 6-hour caching and graceful fallback to original provider currency if unavailable.
- **Maps & Geocoding:** Leaflet map rendering, Nominatim autocomplete/reverse geocoding, and OSRM route data.

---

## Security

- **Server-Side Secrets:** Gemini, Duffel, and Hotelbeds credentials (including Base64-encoded mTLS certificate and private key) live exclusively in Supabase Edge Function secrets — never in frontend bundles or `VITE_` variables.
- **JWT Verification:** All AI, flight, and hotel Edge Functions require `verify_jwt = true` in `supabase/config.toml` (`check-account` is intentionally public for registration checking).
- **Row Level Security:** User-owned tables enforce `auth.uid() = user_id` (or `auth.uid() = id` on `profiles`); `hotelbeds_destinations` is read-only for authenticated clients.
- **Certificate Protection:** `.gitignore` excludes `*.crt`, `*.key`, `*.pem`, `*.p12`, and `*.pfx`.

---

## Installation and Setup

### Prerequisites
- Node.js (v18+ recommended) and npm
- Git
- Supabase project (and Supabase CLI for deploying Edge Functions)
- Deno (optional, required only for `npm run check:functions`)

### Clone & Install
```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd "GoTrip AI Zip"
npm install
```

### Environment Configuration
Create a `.env` file in the project root with **public frontend variables only**:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_or_anon_key
```

> Never put Gemini, Duffel, Hotelbeds, service-role keys, certificates, or private keys in `.env` or any `VITE_` variable.

### Available Commands (verified from `package.json`)
```bash
# Start development server (http://localhost:3000)
npm run dev

# Frontend TypeScript check (excludes supabase/functions)
npx tsc --noEmit
# or
npm run typecheck

# Production build
npm run build

# Preview production build
npm run preview

# Deno Edge Function type checks (requires Deno installed)
npm run check:functions
```

---

## Supabase Configuration

Configure these **server-side secrets** in your Supabase project (names only — never commit values):
- `DUFFEL_ACCESS_TOKEN`
- `HOTELBEDS_API_KEY`
- `HOTELBEDS_API_SECRET`
- `HOTELBEDS_CLIENT_CERT_B64`
- `HOTELBEDS_CLIENT_KEY_B64`
- Gemini API key secret (referenced by `gemini-chat` and `gemini-plan`)
- Standard Supabase runtime variables (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)

### Registered Edge Functions
- `check-account` (`verify_jwt = false`)
- `gemini-chat` (`verify_jwt = true`)
- `gemini-plan` (`verify_jwt = true`)
- `flight-search` (`verify_jwt = true`)
- `hotelbeds-mtls-test` (`verify_jwt = true`)
- `hotelbeds-destinations` (`verify_jwt = true`)
- `hotelbeds-sync-destinations` (`verify_jwt = true`)
- `hotelbeds-hotel-search` (`verify_jwt = true`)

### Example Deployment Commands
```bash
npx supabase db push
npx supabase functions deploy hotelbeds-hotel-search
npx supabase functions deploy hotelbeds-sync-destinations
npx supabase functions deploy flight-search
```

---

## Current Development Status

| Module | Status | Notes |
|---|---|---|
| React / TypeScript / Vite Frontend | COMPLETE | Production build confirmed passing |
| Authentication & Multi-User Profiles | WORKING | Supabase Auth + RLS |
| AI Planner, City & Country Guides | WORKING | Full-screen desktop workspaces |
| Duffel Flight Search | WORKING (Test Mode) | No live ticket issuance |
| Hotelbeds Search & CheckRate | WORKING (Test Mode) | mTLS verified; no live bookings |
| Worldwide Destination Resolution | WORKING | Run global sync for full non-IN/AE DB coverage |
| Adaptive Personal Travel Intelligence | COMPLETE | Confidence scoring & long-term/trip scopes |
| User-Controlled Intelligent Replanning | COMPLETE | Change preview & LIFO undo history |
| Post-Trip Learning Analytics | COMPLETE | Available via My Plans → Travel Analytics |
| Travel Insurance | PARTIALLY COMPLETE | Adapter & UI ready; awaiting live provider API |
| Real Bookings & Payments | NOT IMPLEMENTED | Out of scope for minor project |

---

## Limitations

- No real flight bookings, hotel reservations, ticket issuance, or payment processing.
- No live external weather API (weather-related replanning uses user-reported disruptions only).
- Travel insurance quotes require commercial onboarding and credentials from a licensed provider.
- No `actual_expenditure` column exists yet on `public.trips`; post-trip analytics honestly reports actual spending as **Unavailable**.
- Learning controls and replanning history are currently stored per-user in `localStorage`.
- Temporary dev panels (`HotelbedsMtlsTestPanel.tsx`, `HotelbedsSyncPanel.tsx`) should be removed or gated behind admin access before any public launch.

---

## Future Roadmap

- **Phase 1 — Stability:** Apply `007_phase3_intelligence.sql` remotely, run full global Hotelbeds destination sync, and gate dev panels.
- **Phase 2 — Core Improvements:** Enhanced flight/hotel filtering, sorting, and cross-device persistence for learning controls & replan history.
- **Phase 3 — Advanced Intelligence:** Multi-alternative simultaneous AI replan cards, actual expenditure logging, and deeper variance analytics.
- **Phase 4 — Booking & Payments:** Production Duffel/Hotelbeds booking, licensed travel insurance onboarding, payment gateway, and cancellation/refund workflows.
- **Phase 5 — Production Launch:** Security audit, monitoring, automated CI/CD, and cloud hosting deployment.

---

## Contribution Guidelines

1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/your-feature`).
3. Make focused changes and preserve existing security boundaries.
4. Run `npx tsc --noEmit` and `npm run build` locally.
5. Submit a pull request describing what changed and how you tested it.

---

## License

License has not been specified yet.

---

## Acknowledgments

Built with React, TypeScript, Vite, Tailwind CSS, Supabase, PostgreSQL, Google Gemini, Duffel API, Hotelbeds API, Leaflet, OpenStreetMap Nominatim, OSRM, `lucide-react`, `jsPDF`, `html-to-image`, and `react-markdown`. No official sponsorship or partnership is implied.
