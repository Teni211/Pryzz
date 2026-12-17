# Pryzz — Real-Time Price Oracle & Local Store Navigator

**Know the Price. Nail the Place.**

Pryzz is a zero-paywall, AI-powered real-time price comparison and local store navigation web app built for **desktop, iOS, and Android**. Search any product, meal, hotel, flight, or hangout spot to compare live verified prices, discover real nearby OpenStreetMap venues, inspect 7-day price trajectories, check destination time zones, and launch turn-by-turn Google Maps directions in seconds.

---

## Key Features

- **10-Category Real-Time Search**: Supports **Restaurants**, **Flight Tickets**, **Food**, **Snacks**, **Drinks**, **Tech Gadgets**, **Hotels**, **Boutiques**, **Stores**, and **Lounges**.
- **Automatic GPS & Location Lock**: Detects live browser GPS (`navigator.geolocation`) on load with reverse-geocoding, or lets you pick presets / type any neighborhood or city.
- **Real Nearby OpenStreetMap Venues**: Discovers real physical venues around your coordinates with street addresses, Haversine distances (`km`), estimated drive times (`~min`), and an interactive **Live Store Map** pin preview.
- **Live Pricing & Multi-Currency Conversion**: Synthesizes live retail & search results into `NGN (₦)`, `USD ($)`, `EUR (€)`, and `GBP (£)` using live USD exchange rates.
- **Turn-by-Turn Navigation & Shareable Quotes**: One-tap Google Maps driving directions (`origin` + `destination`) and clipboard quote sharing.
- **7-Day Price Trajectory & Instant Savings Guard**: Interactive SVG volatility sparkline (`Day 1`–`Day 7`) and live trip savings spread calculation.
- **Tourist World Clock & Local Discovery**: Live ticking multi-city time zone clock (`12H`/`24H`) and curated location-aware recommendations ("Popular Things to Try") that jump straight back to live search & routing.
- **Light & Dark Mode + Mobile-First UX**: Persistent theme switcher, `Space Grotesk` + `Plus Jakarta Sans` + `JetBrains Mono` typography, and `44px+` touch targets.

---

## Credits & Attribution (Open-Source, Public APIs & AI Tools)

In accordance with hackathon rules, Pryzz builds on and credits the following open-source libraries, frameworks, public APIs, and AI tools:

### Frameworks & Libraries
- **Frontend**: [Next.js 16](https://nextjs.org/) (App Router, TypeScript), [React 19](https://react.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [Framer Motion](https://www.framer.com/motion/), [Lucide React](https://lucide.dev/)
- **Fonts**: `Space Grotesk`, `Plus Jakarta Sans`, and `JetBrains Mono` via Google Fonts (`next/font/google`)
- **Backend**: [FastAPI](https://fastapi.tiangolo.com/), [Uvicorn](https://www.uvicorn.org/), [HTTPX](https://www.python-httpx.org/), [Pydantic](https://docs.pydantic.dev/)

### Public APIs & Data Sources
- **[OpenStreetMap](https://www.openstreetmap.org/)** (Nominatim Geocoding, Reverse Geocoding, Bounded POI Search, Overpass API, & Mapnik Embed) — *© OpenStreetMap contributors*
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
│   ├── main.py              # FastAPI server, OSM store discovery, Serper + Gemini synthesis
│   └── requirements.txt     # Python dependencies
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

---

## Deployment on Vercel

Deploy as two Vercel projects from this repository:
1. **Backend (`pryzz-api`)**: Root Directory = `backend`, add `SERPER_API_KEY` and `GEMINI_API_KEY` in Environment Variables.
2. **Frontend (`pryzz`)**: Root Directory = `frontend`, add `NEXT_PUBLIC_SEARCH_URL=https://<your-backend-domain>/api/search` in Environment Variables.
