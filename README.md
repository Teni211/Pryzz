# Pryzz — Know the Price. Nail the Place.

> **An AI-powered hyperlocal price oracle and place-discovery companion built for travelers, tourists, and people relocating to a new city, state, or country.**

**Live Web App:** [https://pryzz.vercel.app](https://pryzz.vercel.app) · **Live API:** [https://pryzz-api.vercel.app](https://pryzz-api.vercel.app)

![Pryzz Home Screen](docs/pryzz-home.png)

---

## The Problem

Arriving in an unfamiliar city—whether for a quick trip, a vacation, or a permanent move—comes with constant friction:

- **Information overload & tab-hopping:** Finding a good spot to eat, relax, buy groceries, grab a gadget, book a hotel, or check flight tickets means bouncing between map apps, search engines, review sites, and local marketplaces.
- **Unpredictable local pricing:** Online listings rarely match what things actually cost on nearby shelves, making it easy for newcomers and tourists to overpay.
- **Missing local context:** Map apps show where a place is, not whether it offers the best value, how current prices compare to the regional average, what time it is locally, or how to get there efficiently in your preferred currency.

## The Solution

**Pryzz** removes the guesswork of navigating life in a new location. It combines real-time retail price intelligence with hyperlocal place discovery so you can immediately find the nearest—and best-value—places to relax, eat, shop, stay, and travel in one place.

With a single search or category tap, Pryzz:
1. **Locks onto your location** automatically via browser GPS (with reverse-geocoding) or custom neighborhood/city selection.
2. **Discovers verified nearby venues** matched to your exact category (`Restaurants`, `Flight Tickets`, `Food`, `Snacks`, `Drinks`, `Tech Gadgets`, `Hotels`, `Boutiques`, `Stores`, `Lounges`).
3. **Synthesizes live regional prices** using Google Shopping/Search snippets, regional listings, live FX conversion, and Gemini structured JSON output.
4. **Ranks the best-value options** side-by-side with exact Haversine distances (`km`), estimated drive times, 7-day price trajectories, live destination time zones, and one-tap Google Maps turn-by-turn directions.

---

## Architecture Diagram

```mermaid
flowchart TD
    U["User Device - Desktop, iOS, Android"] -->|"Location, Query, Currency"| FE["Next.js 16 Frontend on Vercel"]
    FE -->|"POST search and reverse-geocode"| API["FastAPI Backend on Vercel"]

    subgraph DataEngine["Concurrent Dual-Pipeline Data Engine"]
        API -->|"Category POI Lookup"| GEO["Geoapify Places v2 and Geocoding"]
        GEO -->|"Fallback Venues"| OSM["OpenStreetMap Nominatim and Overpass"]
        API -->|"Road Distance and ETA"| OSRM["OSRM Driving Route Engine"]
        API -->|"Live Shopping and Web Prices"| SERP["Serper Google Shopping and Search"]
        API -->|"Regional Listings Fallback"| JIJI["Jiji Nigeria API"]
        API -->|"Live USD Exchange Rates"| FX["ExchangeRate-API"]
    end

    GEO --> VAL["Gemini Strict Listing Validator"]
    OSM --> VAL
    SERP --> VAL
    JIJI --> VAL
    FX --> VAL
    OSRM --> API

    VAL -->|"Verified Listings and Real Venues"| FE
    FE -->|"Turn-by-Turn Directions"| GMAPS["Google Maps"]
    FE -->|"Interactive Pin Preview"| OSM_MAP["OpenStreetMap Embed"]
```

---

## Key Features

- **10-Category Real-Time Search:** Supports **Restaurants**, **Flight Tickets**, **Food**, **Snacks**, **Drinks**, **Tech Gadgets**, **Hotels**, **Boutiques**, **Stores**, and **Lounges**.
- **Automatic GPS & Location Lock:** Detects live browser GPS (`navigator.geolocation`) on load with reverse-geocoding, or lets you pick quick presets / type any neighborhood or city worldwide.
- **Verified Nearby Venues & Live Store Map:** Discovers real physical venues around your coordinates with street addresses, Haversine distances (`km`), estimated drive times (`~min`), and an interactive **Live Store Map** pin preview.
- **Live Pricing & Multi-Currency Conversion:** Synthesizes live retail & search results into `NGN (₦)`, `USD ($)`, `EUR (€)`, and `GBP (£)` using live USD exchange rates.
- **Turn-by-Turn Navigation & Shareable Quotes:** One-tap Google Maps driving directions (`origin` + `destination`) and clipboard quote sharing.
- **7-Day Price Trajectory & Instant Savings Guard:** Interactive SVG volatility sparkline (`Day 1`–`Day 7`) and live trip savings spread calculation.
- **Tourist World Clock & Local Discovery:** Live ticking multi-city time zone clock (`12H`/`24H`) and curated location-aware recommendations (*Popular Things to Try*) that jump straight back to live search & routing.
- **Light & Dark Mode + Mobile-First UX:** Persistent theme switcher, `Space Grotesk` + `Plus Jakarta Sans` + `JetBrains Mono` typography, and `44px+` touch targets.

---

## Roadmap

### Phase 1: Data Accuracy & Search Reliability
- **Caching & Dedicated Place Fallback:** Add Redis/database caching for search and POI lookups, and pair OpenStreetMap discovery with a managed places fallback so public API rate limits never slow down searches.
- **Price Confidence & Freshness Badges:** Surface data freshness timestamps and confidence tags (`Live Listing`, `Market Estimate`, or `7-Day Avg`) on every result.
- **Deduplicated Venue Index:** Merge duplicate store entries across map sources and compute accurate distances and travel times.
- **Structured Travel Queries:** Add date, route, and guest inputs for **Flight Tickets** and **Hotels**.

### Phase 2: Traveler & Relocator Workflows
- **Saved Trip & Move Lists:** Organize found places, prices, and map links into reusable lists for trips or relocations.
- **Multi-Stop Route Order:** Sequence multiple nearby stops (groceries, food, essentials, lounges) into a practical order.
- **Price-Drop Alerts:** Track prices on flights, gadgets, and essentials and alert users when prices fall.

### Phase 3: Affordable Tiers & New Capabilities
- **Accessible Plans for Travelers & Newcomers:** Keep core search and navigation free, introduce a low-cost **7-Day Trip Pass** for short visitors, and offer an affordable **Monthly Relocator/Pro** tier for ongoing alerts and multi-stop planning.
- **Newcomer Starter Packs & "Open Now" Filter:** One-tap arrival checklists (groceries, essentials, dining, stays) filtered by live local hours.

---

## Credits & Attribution (Open-Source, Public APIs & AI Tools)

In accordance with hackathon rules, Pryzz builds on and credits the following open-source libraries, frameworks, public APIs, and AI tools:

### Frameworks & Libraries
- **Frontend:** [Next.js 16](https://nextjs.org/) (App Router, TypeScript), [React 19](https://react.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [Framer Motion](https://www.framer.com/motion/), [Lucide React](https://lucide.dev/)
- **Fonts:** `Space Grotesk`, `Plus Jakarta Sans`, and `JetBrains Mono` via Google Fonts (`next/font/google`)
- **Backend:** [FastAPI](https://fastapi.tiangolo.com/), [Uvicorn](https://www.uvicorn.org/), [HTTPX](https://www.python-httpx.org/), [Pydantic](https://docs.pydantic.dev/)

### Public APIs & Data Sources
- **[Geoapify](https://www.geoapify.com/)** — Places v2, Geocoding, and Reverse Geocoding
- **[OpenStreetMap](https://www.openstreetmap.org/)** (Nominatim, Overpass API, & Mapnik Embed) — *© OpenStreetMap contributors*
- **[Photon by Komoot](https://photon.komoot.io/)** — Geocoding fallback
- **[ExchangeRate-API](https://www.exchangerate-api.com/)** (`api.exchangerate-api.com/v4/latest/USD`) — Live currency exchange rates
- **[Jiji Nigeria](https://jiji.ng/)** — Secondary regional retail listings fallback
- **[Google Maps Directions URLs](https://www.google.com/maps)** — Turn-by-turn navigation links

### AI & Search Tools
- **[Google Gemini API](https://ai.google.dev/)** (`gemini-3.5-flash-lite` via `google-genai` SDK) — Structured JSON synthesis & price/SKU filtering
- **[Serper.dev](https://serper.dev/)** — Live Google Shopping & Google Search snippets

---

## Project Structure

```text
pryzz/
├── backend/
│   ├── main.py              # FastAPI server, Geoapify/OSM discovery, Serper + Gemini synthesis
│   └── requirements.txt     # Python dependencies
├── docs/
│   └── pryzz-home.jpg       # Home screen preview
├── frontend/
│   ├── app/
│   │   ├── globals.css      # Tailwind v4 + Dark/Light custom variant
│   │   ├── layout.tsx       # Fonts, viewport, theme init, grain overlay
│   │   └── page.tsx         # Main Pryzz UI, search, result matrix, Bento grid
│   ├── components/
│   │   ├── TouristClock.tsx          # Live multi-timezone tourist clock
│   │   └── LocalRecommendations.tsx  # Location-aware local recommendations
│   └── package.json
├── .gitignore
└── README.md
```

---

## Local Development

### 1. Backend (`backend/`)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```
Create `backend/.env` with your keys:
```env
SERPER_API_KEY=your_serper_api_key
GEMINI_API_KEY=your_gemini_api_key
GEOAPIFY_API_KEY=your_geoapify_api_key
```
Start the API server:
```bash
uvicorn main:app --host 0.0.0.0 --port 8000
```

### 2. Frontend (`frontend/`)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000`.
