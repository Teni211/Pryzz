import asyncio
from collections import defaultdict, deque
from datetime import datetime, timezone
import json
import logging
import math
import os
from pathlib import Path
import re
import statistics
import time
from typing import Any, Deque, Dict, List, Literal, Optional, Tuple
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("pryzz.oracle")


def _load_local_env() -> None:
    env_path = Path(__file__).resolve().parent / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


_load_local_env()

CurrencyCode = Literal["NGN", "USD", "EUR", "GBP"]

CURRENCY_SYMBOLS: Dict[str, str] = {
    "NGN": "₦",
    "USD": "$",
    "EUR": "€",
    "GBP": "£",
}

FALLBACK_FX_RATES_FROM_USD: Dict[str, float] = {
    "NGN": 1385.0,
    "USD": 1.0,
    "EUR": 0.927,
    "GBP": 0.774,
}

SERPER_GL_CODES: Dict[str, str] = {
    "NGN": "ng",
    "USD": "us",
    "EUR": "de",
    "GBP": "uk",
}

OSM_USER_AGENT = "PryzzPriceOracle/2.2 (https://pryzz.vercel.app; contact@pryzz.local)"
WEB_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

DEFAULT_ALLOWED_ORIGINS = [
    "https://pryzz.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]


def _get_allowed_origins() -> List[str]:
    raw = os.getenv("ALLOWED_ORIGINS", "").strip()
    if raw:
        return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    return DEFAULT_ALLOWED_ORIGINS


# Caches & Rate Limiting
_VENUE_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_REVERSE_GEO_CACHE: Dict[str, Tuple[float, str]] = {}
_SERPER_CACHE: Dict[str, Tuple[float, List[Dict[str, str]]]] = {}
_SEARCH_CACHE: Dict[str, Tuple[float, "SearchResponse"]] = {}
_FX_CACHE: Tuple[float, Dict[str, float], str] = (
    0.0,
    dict(FALLBACK_FX_RATES_FROM_USD),
    "fallback",
)
_JIJI_CACHE: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}

# Real timestamped price observations: {(clean_query, currency): [{"timestamp": iso, "price": float}]}
_PRICE_OBSERVATIONS: Dict[Tuple[str, str], List[Dict[str, Any]]] = defaultdict(list)

# Sliding-window IP rate limit: 30 requests per 60 seconds
_RATE_LIMIT_WINDOW_S = 60.0
_RATE_LIMIT_MAX_REQ = 30
_IP_REQUEST_LOG: Dict[str, Deque[float]] = defaultdict(deque)

CATEGORY_CONFIG: Dict[str, Dict[str, Any]] = {
    "flights": {
        "label": "Flight Tickets",
        "geoapify_cats": "airport,service.travel_agency",
        "nominatim_terms": ["airport", "travel agency"],
        "overpass_filter": '["aeroway"~"aerodrome|terminal"]',
        "use_jiji": False,
    },
    "hotels": {
        "label": "Hotels & Stays",
        "geoapify_cats": "accommodation.hotel,accommodation.guest_house,accommodation.motel",
        "nominatim_terms": ["hotel", "guest house"],
        "overpass_filter": '["tourism"~"hotel|guest_house|motel|hostel|resort"]',
        "use_jiji": False,
    },
    "restaurants": {
        "label": "Restaurants",
        "geoapify_cats": "catering.restaurant,catering.fast_food",
        "nominatim_terms": ["restaurant", "fast food"],
        "overpass_filter": '["amenity"~"restaurant|fast_food|food_court"]',
        "use_jiji": False,
    },
    "lounge": {
        "label": "Lounges & Bars",
        "geoapify_cats": "catering.bar,catering.pub,catering.cafe",
        "nominatim_terms": ["bar", "nightclub"],
        "overpass_filter": '["amenity"~"bar|pub|nightclub|cafe"]',
        "use_jiji": False,
    },
    "food": {
        "label": "Food & Meals",
        "geoapify_cats": "catering.restaurant,catering.fast_food,commercial.food_and_drink",
        "nominatim_terms": ["restaurant", "supermarket"],
        "overpass_filter": '["amenity"~"restaurant|fast_food|cafe"]',
        "use_jiji": True,
    },
    "snacks": {
        "label": "Snacks & Bakery",
        "geoapify_cats": "catering.cafe,commercial.food_and_drink,commercial.supermarket",
        "nominatim_terms": ["bakery", "supermarket"],
        "overpass_filter": '["shop"~"bakery|confectionery|supermarket|convenience"]',
        "use_jiji": True,
    },
    "drinks": {
        "label": "Drinks & Beverages",
        "geoapify_cats": "commercial.food_and_drink,commercial.supermarket,catering.cafe",
        "nominatim_terms": ["supermarket", "cafe"],
        "overpass_filter": '["shop"~"beverages|wine|supermarket|convenience"]',
        "use_jiji": True,
    },
    "boutiques": {
        "label": "Boutiques & Fashion",
        "geoapify_cats": "commercial.clothing,commercial.shopping_mall,commercial.department_store",
        "nominatim_terms": ["clothes", "boutique"],
        "overpass_filter": '["shop"~"clothes|boutique|shoes|fashion|jewelry|bag|cosmetics"]',
        "use_jiji": True,
    },
    "tech": {
        "label": "Tech Gadgets",
        "geoapify_cats": "commercial.elektronics,commercial.shopping_mall,commercial.department_store",
        "nominatim_terms": ["electronics", "mobile phone"],
        "overpass_filter": '["shop"~"electronics|mobile_phone|computer|mall"]',
        "use_jiji": True,
    },
    "stores": {
        "label": "Stores & Malls",
        "geoapify_cats": "commercial.supermarket,commercial.shopping_mall,commercial.department_store",
        "nominatim_terms": ["supermarket", "mall"],
        "overpass_filter": '["shop"~"supermarket|convenience|department_store|mall"]',
        "use_jiji": True,
    },
}


class ReverseGeocodeRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)


class ReverseGeocodeResponse(BaseModel):
    location: str
    lat: float
    lon: float


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=200)
    location: str = Field(default="GRA, Port Harcourt", min_length=1, max_length=160)
    currency: CurrencyCode = "NGN"
    user_lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    user_lon: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    used_gps: bool = False


class MarketListing(BaseModel):
    title: str
    merchant: str
    condition: str
    price: float
    currency_symbol: str
    url: str
    source: str
    checked_at: str


class VenueResult(BaseModel):
    name: str
    address: str
    shop_type: str
    availability_note: str
    estimated_price: Optional[float] = None
    price_basis: Literal["venue_listed", "regional_estimate", "unavailable"] = "unavailable"
    price_url: Optional[str] = None
    distance: str
    distance_km: float
    eta_mins: int
    distance_mode: Literal["road_routing", "straight_line_estimate"]
    lat: float
    lon: float
    maps_url: str


class PriceObservationPoint(BaseModel):
    timestamp: str
    price: float


class SearchResponse(BaseModel):
    product_name: str
    category: str
    price_verified: bool
    best_price: Optional[float]
    median_price: Optional[float]
    high_price: Optional[float]
    currency_symbol: str
    price_delta_note: Optional[str]
    resolved_location: str
    user_lat: float
    user_lon: float
    location_source: str
    price_source: str
    fx_source: Literal["live", "fallback"]
    live_fx_rate: float
    checked_at: str
    venues: List[VenueResult]
    listings: List[MarketListing]
    observations: List[PriceObservationPoint]


app = FastAPI(title="Pryzz Retail Oracle API", version="2.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


def _check_rate_limit(request: Request) -> None:
    if os.getenv("DISABLE_RATE_LIMIT", "").lower() == "true":
        return
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    q = _IP_REQUEST_LOG[client_ip]
    while q and now - q[0] > _RATE_LIMIT_WINDOW_S:
        q.popleft()
    if len(q) >= _RATE_LIMIT_MAX_REQ:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Please wait a minute before making more searches.",
        )
    q.append(now)


def validate_external_url(url: str) -> Optional[str]:
    """Ensure external URLs use http or https to prevent javascript:/data: injection."""
    if not url:
        return None
    try:
        parsed = urlparse(url.strip())
        if parsed.scheme in ("http", "https") and parsed.netloc:
            return url.strip()
    except Exception:
        return None
    return None


def normalize_venue_name(name: str) -> str:
    n = name.lower().strip()
    n = n.replace("centre", "center")
    n = re.sub(r"[^a-z0-9\s]", "", n)
    return re.sub(r"\s+", " ", n).strip()


def is_sane_category_price(price_local: float, category: str, fx_rates: Dict[str, float], currency: CurrencyCode) -> bool:
    """Reject obvious non-price numbers (e.g. ₦100 dinner menu or ₦500 flight ticket)."""
    rate_from_usd = fx_rates.get(currency, FALLBACK_FX_RATES_FROM_USD[currency])
    usd_equiv = price_local / (rate_from_usd or 1.0)
    min_usd_by_cat = {
        "flights": 25.0,
        "hotels": 12.0,
        "tech": 15.0,
        "boutiques": 4.0,
        "restaurants": 2.5,
        "lounge": 2.5,
        "food": 1.5,
        "snacks": 0.4,
        "drinks": 0.4,
        "stores": 0.5,
    }
    return usd_equiv >= min_usd_by_cat.get(category, 0.5)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return radius_km * c


def maps_directions_url(
    dest_lat: float,
    dest_lon: float,
    origin_lat: Optional[float] = None,
    origin_lon: Optional[float] = None,
) -> str:
    base = "https://www.google.com/maps/dir/?api=1"
    if origin_lat is not None and origin_lon is not None:
        return (
            f"{base}&origin={origin_lat:.6f},{origin_lon:.6f}"
            f"&destination={dest_lat:.6f},{dest_lon:.6f}&travelmode=driving"
        )
    return f"{base}&destination={dest_lat:.6f},{dest_lon:.6f}&travelmode=driving"


def estimate_eta_mins(dist_km: float) -> int:
    return max(2, int(round((dist_km / 22.0) * 60 + 2)))


def detect_category(query: str) -> str:
    ql = f" {query.lower()} "
    if any(
        k in ql
        for k in (
            "flight",
            "airline",
            "airfare",
            "plane ticket",
            "air ticket",
            "round trip",
            "one way",
            "boarding",
            " fly ",
            "air peace",
            "ibom air",
            "arik",
            "dana air",
            "british airways",
        )
    ):
        return "flights"
    if any(
        k in ql
        for k in (
            "hotel",
            "resort",
            "suite",
            "suites",
            "lodging",
            "airbnb",
            "motel",
            "guest house",
            "guesthouse",
            "hostel",
            "shortlet",
            "short let",
            "room per night",
            " stay ",
        )
    ):
        return "hotels"
    if any(
        k in ql
        for k in (
            "lounge",
            "nightclub",
            "rooftop",
            "shisha",
            "hookah",
            "cocktail",
            " pub ",
            " bar ",
            "nightlife",
            "karaoke",
            "hangout",
        )
    ):
        return "lounge"
    if any(
        k in ql
        for k in (
            "restaurant",
            "eatery",
            "bistro",
            "dining",
            "brunch",
            "dinner",
            "lunch",
            "breakfast",
            "buffet",
            "bukka",
            "buka",
            "canteen",
            "steakhouse",
            "diner",
        )
    ):
        return "restaurants"
    if any(
        k in ql
        for k in (
            "snack",
            "biscuit",
            "chips",
            "pringles",
            "pastry",
            "pastries",
            "meat pie",
            "meatpie",
            "sausage roll",
            "puff puff",
            "chin chin",
            "shawarma",
            "donut",
            "doughnut",
            "cake",
            "popcorn",
            "chocolate",
            "cookie",
            "cracker",
            "cashew",
            "groundnut",
            "gala",
        )
    ):
        return "snacks"
    if any(
        k in ql
        for k in (
            "drink",
            "water",
            "soda",
            "coke",
            "coca cola",
            "pepsi",
            "fanta",
            "sprite",
            "malt",
            "malta",
            "juice",
            "beer",
            "wine",
            "milk",
            "yoghurt",
            "yogurt",
            "coffee",
            "latte",
            " tea ",
            "smoothie",
            "zobo",
            "chapman",
            "energy drink",
            "red bull",
            "hennessy",
            "whiskey",
            "champagne",
            "vodka",
            "liquor",
        )
    ):
        return "drinks"
    if any(
        k in ql
        for k in (
            "food",
            "jollof",
            "fried rice",
            "rice",
            "beans",
            "garri",
            "semo",
            "amala",
            "egusi",
            "bole",
            "boli",
            "chicken",
            "turkey",
            "fish",
            "catfish",
            "croaker",
            "pizza",
            "burger",
            "suya",
            "pasta",
            "spaghetti",
            "noodles",
            "indomie",
            "bread",
            "eggs",
            "yam",
            "plantain",
            "meal",
            "grocer",
            "cooking oil",
        )
    ):
        return "food"
    if any(
        k in ql
        for k in (
            "boutique",
            "fashion",
            "dress",
            "gown",
            "sneaker",
            "shoe",
            "heels",
            "sandals",
            "slides",
            "clothing",
            "clothes",
            "shirt",
            "polo",
            "jean",
            "trouser",
            "suit",
            "handbag",
            "perfume",
            "cologne",
            "fragrance",
            "jewelry",
            "sunglasses",
            "apparel",
            "outfit",
            "ankara",
            "kaftan",
            "agbada",
        )
    ):
        return "boutiques"
    if any(
        k in ql
        for k in (
            "iphone",
            "samsung",
            "tecno",
            "infinix",
            "xiaomi",
            "redmi",
            "pixel",
            "phone",
            "smartphone",
            " tv ",
            "television",
            "smart tv",
            "laptop",
            "macbook",
            "hp ",
            "dell",
            "lenovo",
            "asus",
            "ps5",
            "ps4",
            "playstation",
            "xbox",
            "nintendo",
            "airpods",
            "earbuds",
            "ipad",
            "tablet",
            "camera",
            "monitor",
            "speaker",
            "jbl",
            "headphone",
            "gadget",
            "power bank",
            "powerbank",
            "router",
            "starlink",
            "inverter",
            "smartwatch",
            "apple watch",
            "printer",
            "ssd",
            "watch",
            "tech",
        )
    ):
        return "tech"
    return "stores"


def format_osm_address(item: Dict[str, Any], fallback_loc: str) -> str:
    addr = item.get("address") or {}
    parts = [
        addr.get("road") or addr.get("pedestrian") or addr.get("neighbourhood"),
        addr.get("suburb") or addr.get("city_district") or addr.get("town"),
        addr.get("city") or addr.get("state"),
    ]
    cleaned = [str(p).strip() for p in parts if p and str(p).strip()]
    if cleaned:
        return ", ".join(dict.fromkeys(cleaned))[:68]
    display = str(item.get("display_name") or "").strip()
    if display:
        segs = [s.strip() for s in display.split(",")[1:4] if s.strip()]
        if segs:
            return ", ".join(segs)[:68]
    return fallback_loc


async def enrich_road_routing(
    client: httpx.AsyncClient,
    origin_lat: float,
    origin_lon: float,
    venues: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Compute real driving road distances & durations via public OSRM Table API."""
    if not venues:
        return venues

    coords_str = f"{origin_lon:.6f},{origin_lat:.6f};" + ";".join(
        f"{float(v['lon']):.6f},{float(v['lat']):.6f}" for v in venues
    )
    try:
        resp = await client.get(
            f"https://router.project-osrm.org/table/v1/driving/{coords_str}",
            params={"sources": "0", "annotations": "distance,duration"},
            timeout=2.6,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("code") != "Ok":
            return venues
        distances = (data.get("distances") or [[]])[0]
        durations = (data.get("durations") or [[]])[0]
        for idx, v in enumerate(venues):
            d_m = distances[idx + 1] if idx + 1 < len(distances) else None
            dur_s = durations[idx + 1] if idx + 1 < len(durations) else None
            if d_m is not None and dur_s is not None and d_m > 0:
                road_km = round(max(0.2, float(d_m) / 1000.0), 1)
                eta_m = max(2, int(round(float(dur_s) / 60.0)))
                v["distance_km"] = road_km
                v["distance"] = f"{road_km:.1f} km"
                v["eta_mins"] = eta_m
                v["distance_mode"] = "road_routing"
        venues.sort(key=lambda x: float(x["distance_km"]))
    except Exception as exc:
        logger.debug("OSRM road routing unavailable, using straight-line fallback: %s", exc)
    return venues


async def geocode_location(
    client: httpx.AsyncClient, location: str
) -> Optional[Tuple[float, float, str]]:
    geoapify_key = os.getenv("GEOAPIFY_API_KEY", "").strip()
    if geoapify_key:
        try:
            resp = await client.get(
                "https://api.geoapify.com/v1/geocode/search",
                params={"text": location, "limit": 1, "apiKey": geoapify_key},
            )
            resp.raise_for_status()
            feats = resp.json().get("features") or []
            if feats:
                coords = feats[0]["geometry"]["coordinates"]
                props = feats[0].get("properties") or {}
                label = (
                    props.get("formatted")
                    or ", ".join(
                        str(p)
                        for p in (props.get("suburb"), props.get("city"), props.get("country"))
                        if p
                    )
                    or location
                )
                return (float(coords[1]), float(coords[0]), str(label))
        except Exception:
            pass

    try:
        resp = await client.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": location, "format": "json", "limit": 1, "addressdetails": 1},
        )
        resp.raise_for_status()
        data = resp.json()
        if data:
            item = data[0]
            display = str(item.get("display_name") or location)
            short_parts = [p.strip() for p in display.split(",")[:3] if p.strip()]
            return (
                float(item["lat"]),
                float(item["lon"]),
                ", ".join(short_parts) or location,
            )
    except Exception:
        pass

    try:
        resp = await client.get(
            "https://photon.komoot.io/api/",
            params={"q": location, "limit": 1},
        )
        resp.raise_for_status()
        feats = resp.json().get("features", [])
        if feats:
            coords = feats[0]["geometry"]["coordinates"]
            props = feats[0].get("properties", {})
            label_parts = [
                props.get("name"),
                props.get("city") or props.get("state"),
                props.get("country"),
            ]
            label = ", ".join(str(p) for p in label_parts if p) or location
            return (float(coords[1]), float(coords[0]), label)
    except Exception:
        pass

    return None


async def fetch_geoapify_places(
    client: httpx.AsyncClient,
    origin_lat: float,
    origin_lon: float,
    category: str,
    resolved_label: str,
    used_gps: bool,
) -> List[Dict[str, Any]]:
    geoapify_key = os.getenv("GEOAPIFY_API_KEY", "").strip()
    if not geoapify_key:
        return []

    cat_cfg = CATEGORY_CONFIG.get(category, CATEGORY_CONFIG["stores"])
    geo_cats = str(cat_cfg.get("geoapify_cats") or "commercial.supermarket")
    radius_m = 45000 if category == "flights" else 12000

    try:
        resp = await client.get(
            "https://api.geoapify.com/v2/places",
            params={
                "categories": geo_cats,
                "filter": f"circle:{origin_lon:.6f},{origin_lat:.6f},{radius_m}",
                "bias": f"proximity:{origin_lon:.6f},{origin_lat:.6f}",
                "limit": 12,
                "apiKey": geoapify_key,
            },
        )
        resp.raise_for_status()
        feats = resp.json().get("features") or []
        venues: List[Dict[str, Any]] = []
        seen_names = set()
        for feat in feats:
            props = feat.get("properties") or {}
            name = str(props.get("name") or "").strip()
            if not name:
                continue
            norm = normalize_venue_name(name)
            if not norm or norm in seen_names:
                continue
            seen_names.add(norm)
            coords = (feat.get("geometry") or {}).get("coordinates") or []
            if len(coords) < 2:
                continue
            slon, slat = float(coords[0]), float(coords[1])
            dist = round(max(0.2, haversine_km(origin_lat, origin_lon, slat, slon)), 1)
            addr = (
                str(props.get("address_line2") or "").strip()
                or str(props.get("formatted") or "").strip()
                or resolved_label
            )
            cats = props.get("categories") or []
            shop_type = str(cats[-1]).split(".")[-1] if cats else category
            venues.append(
                {
                    "name": name,
                    "address": addr[:68],
                    "shop_type": shop_type,
                    "availability_note": "Verified venue · call ahead for shelf price/stock",
                    "distance": f"{dist:.1f} km",
                    "distance_km": dist,
                    "eta_mins": estimate_eta_mins(dist),
                    "distance_mode": "straight_line_estimate",
                    "lat": slat,
                    "lon": slon,
                    "maps_url": maps_directions_url(
                        slat,
                        slon,
                        origin_lat if used_gps else None,
                        origin_lon if used_gps else None,
                    ),
                }
            )
        venues.sort(key=lambda s: float(s["distance_km"]))
        return venues[:6]
    except Exception:
        return []


async def fetch_real_venues(
    location: str,
    category: str,
    user_lat: Optional[float] = None,
    user_lon: Optional[float] = None,
    used_gps: bool = False,
) -> Dict[str, Any]:
    """Discover real physical venues near user coordinates. Never fabricates fake businesses."""
    coord_key = (
        f"{user_lat:.3f},{user_lon:.3f}"
        if user_lat is not None and user_lon is not None
        else location.strip().lower()
    )
    cache_key = f"{coord_key}:{category}:{'gps' if used_gps else 'txt'}"
    now = time.monotonic()
    cached = _VENUE_CACHE.get(cache_key)
    if cached and cached[0] > now:
        return cached[1]

    cat_cfg = CATEGORY_CONFIG.get(category, CATEGORY_CONFIG["stores"])
    search_terms: List[str] = cat_cfg["nominatim_terms"]
    ov_filter: str = cat_cfg["overpass_filter"]
    radius_deg = 0.25 if category == "flights" else 0.09
    max_dist_km = 45.0 if category == "flights" else 14.0

    headers = {"User-Agent": OSM_USER_AGENT, "Accept": "application/json"}
    timeout = httpx.Timeout(12.0, connect=6.0)

    try:
        async with httpx.AsyncClient(timeout=timeout, headers=headers) as client:
            if user_lat is not None and user_lon is not None:
                origin_lat, origin_lon = user_lat, user_lon
                resolved_label = location
            else:
                geo = await geocode_location(client, location)
                if geo is None:
                    return {
                        "resolved_location": location,
                        "user_lat": 0.0,
                        "user_lon": 0.0,
                        "location_source": "Location Unresolved (Geocoder unavailable)",
                        "venues": [],
                    }
                origin_lat, origin_lon, resolved_label = geo

            geo_places = await fetch_geoapify_places(
                client, origin_lat, origin_lon, category, resolved_label, used_gps
            )
            if geo_places:
                routed = await enrich_road_routing(client, origin_lat, origin_lon, geo_places)
                payload = {
                    "resolved_location": resolved_label,
                    "user_lat": origin_lat,
                    "user_lon": origin_lon,
                    "location_source": (
                        "Live GPS + Geoapify Places"
                        if used_gps
                        else "Geoapify Places Live (OSM)"
                    ),
                    "venues": routed,
                }
                _VENUE_CACHE[cache_key] = (now + 600.0, payload)
                return payload

            delta_lat = radius_deg
            delta_lon = radius_deg / max(0.25, math.cos(math.radians(origin_lat)))
            viewbox = (
                f"{origin_lon - delta_lon:.5f},"
                f"{origin_lat + delta_lat:.5f},"
                f"{origin_lon + delta_lon:.5f},"
                f"{origin_lat - delta_lat:.5f}"
            )

            async def _nominatim_pois_seq() -> List[Tuple[str, List[Dict[str, Any]]]]:
                out: List[Tuple[str, List[Dict[str, Any]]]] = []
                for idx, term in enumerate(search_terms):
                    if idx > 0:
                        await asyncio.sleep(0.35)
                    try:
                        r = await client.get(
                            "https://nominatim.openstreetmap.org/search",
                            params={
                                "q": term,
                                "format": "json",
                                "bounded": 1,
                                "viewbox": viewbox,
                                "addressdetails": 1,
                                "limit": 8,
                            },
                        )
                        r.raise_for_status()
                        out.append((term, r.json()))
                    except Exception:
                        out.append((term, []))
                return out

            async def _overpass_pois() -> List[Dict[str, Any]]:
                try:
                    ov_radius = 40000 if category == "flights" else 10000
                    ov_query = (
                        "[out:json][timeout:4];"
                        "("
                        f"node{ov_filter}(around:{ov_radius},{origin_lat},{origin_lon});"
                        f"way{ov_filter}(around:{ov_radius},{origin_lat},{origin_lon});"
                        ");"
                        "out center tags 20;"
                    )
                    r = await client.post(
                        "https://overpass-api.de/api/interpreter",
                        data={"data": ov_query},
                        timeout=4.5,
                    )
                    r.raise_for_status()
                    return r.json().get("elements", [])
                except Exception:
                    return []

            nominatim_batches, overpass_elements = await asyncio.gather(
                _nominatim_pois_seq(), _overpass_pois()
            )

            venues: List[Dict[str, Any]] = []
            seen_names = set()

            for el in overpass_elements:
                tags = el.get("tags") or {}
                name = str(tags.get("name") or "").strip()
                if not name:
                    continue
                norm = name.lower()
                if norm in seen_names:
                    continue
                lat = el.get("lat") or (el.get("center") or {}).get("lat")
                lon = el.get("lon") or (el.get("center") or {}).get("lon")
                if lat is None or lon is None:
                    continue
                slat, slon = float(lat), float(lon)
                dist = round(max(0.2, haversine_km(origin_lat, origin_lon, slat, slon)), 1)
                if dist > max_dist_km:
                    continue
                seen_names.add(norm)
                addr_parts = [
                    tags.get("addr:street"),
                    tags.get("addr:suburb") or tags.get("addr:city"),
                ]
                addr = ", ".join(str(p) for p in addr_parts if p) or resolved_label
                venues.append(
                    {
                        "name": name,
                        "address": addr[:68],
                        "shop_type": str(
                            tags.get("shop")
                            or tags.get("amenity")
                            or tags.get("tourism")
                            or tags.get("aeroway")
                            or category
                        ),
                        "availability_note": "Verified OSM venue · call ahead for shelf price/stock",
                        "distance": f"{dist:.1f} km",
                        "distance_km": dist,
                        "eta_mins": estimate_eta_mins(dist),
                        "distance_mode": "straight_line_estimate",
                        "lat": slat,
                        "lon": slon,
                        "maps_url": maps_directions_url(
                            slat,
                            slon,
                            origin_lat if used_gps else None,
                            origin_lon if used_gps else None,
                        ),
                    }
                )

            for term, batch in nominatim_batches:
                for item in batch:
                    osm_class = str(item.get("class") or "")
                    osm_type = str(item.get("type") or "")
                    if osm_class in ("highway", "boundary", "place", "waterway"):
                        continue
                    name = str(item.get("name") or "").strip()
                    if not name:
                        name = str(item.get("display_name") or "").split(",")[0].strip()
                    if not name or len(name) < 3:
                        continue
                    norm = name.lower()
                    if norm in seen_names:
                        continue
                    slat = float(item["lat"])
                    slon = float(item["lon"])
                    dist = round(max(0.2, haversine_km(origin_lat, origin_lon, slat, slon)), 1)
                    if dist > max_dist_km:
                        continue
                    seen_names.add(norm)
                    venues.append(
                        {
                            "name": name,
                            "address": format_osm_address(item, resolved_label),
                            "shop_type": osm_type or term,
                            "availability_note": "Verified OSM venue · call ahead for shelf price/stock",
                            "distance": f"{dist:.1f} km",
                            "distance_km": dist,
                            "eta_mins": estimate_eta_mins(dist),
                            "distance_mode": "straight_line_estimate",
                            "lat": slat,
                            "lon": slon,
                            "maps_url": maps_directions_url(
                                slat,
                                slon,
                                origin_lat if used_gps else None,
                                origin_lon if used_gps else None,
                            ),
                        }
                    )

            venues.sort(key=lambda s: float(s["distance_km"]))
            top_venues = await enrich_road_routing(client, origin_lat, origin_lon, venues[:6])
            payload = {
                "resolved_location": resolved_label,
                "user_lat": origin_lat,
                "user_lon": origin_lon,
                "location_source": (
                    "Live GPS + OpenStreetMap"
                    if used_gps
                    else "OpenStreetMap Live (Nominatim)"
                ),
                "venues": top_venues,
            }
            _VENUE_CACHE[cache_key] = (now + 600.0, payload)
            return payload
    except Exception as exc:
        logger.warning("Venue discovery failed: %s", exc)
        return {
            "resolved_location": location,
            "user_lat": user_lat or 0.0,
            "user_lon": user_lon or 0.0,
            "location_source": "Venue Provider Temporarily Unavailable",
            "venues": [],
        }


async def fetch_live_fx_rates() -> Tuple[Dict[str, float], Literal["live", "fallback"]]:
    global _FX_CACHE
    now = time.monotonic()
    if _FX_CACHE[0] > now and _FX_CACHE[2] == "live":
        return (_FX_CACHE[1], "live")

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=3.0)) as client:
            resp = await client.get("https://api.exchangerate-api.com/v4/latest/USD")
            resp.raise_for_status()
            rates = resp.json().get("rates") or {}
            merged = {
                "USD": 1.0,
                "NGN": float(rates.get("NGN") or FALLBACK_FX_RATES_FROM_USD["NGN"]),
                "EUR": float(rates.get("EUR") or FALLBACK_FX_RATES_FROM_USD["EUR"]),
                "GBP": float(rates.get("GBP") or FALLBACK_FX_RATES_FROM_USD["GBP"]),
            }
            _FX_CACHE = (now + 1800.0, merged, "live")
            return (merged, "live")
    except Exception as exc:
        logger.warning("Live FX lookup failed, using fallback rates: %s", exc)
        return (_FX_CACHE[1], "fallback")


def clean_retail_query(query: str) -> str:
    # Strip trailing location prepositions ("near GRA", "in Lekki", "around Ikeja")
    cleaned = re.sub(
        r"\b(?:near|around|within)\s+[A-Za-z0-9\s,.-]{2,35}$",
        " ",
        query,
        flags=re.IGNORECASE,
    )
    # Strip price cap phrases ("under 500000", "below $1000")
    cleaned = re.sub(
        r"\b(?:under|below|less than|max)\s+[₦$€£]?\s*[\d,]+(?:\.\d+)?k?\b",
        " ",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\b(cheapest|affordable|budget|best|lowest|price|prices|cost|near me|around me|find me|nearby|closest)\b",
        " ",
        cleaned,
        flags=re.IGNORECASE,
    )
    return re.sub(r"\s+", " ", cleaned).strip(" ,.-") or query.strip()


def extract_query_constraints(query: str) -> Dict[str, Any]:
    """Extract narrowing constraints (spec tokens, max budget, condition) from user query."""
    ql = query.lower()
    specs = re.findall(
        r"\b(\d+(?:\.\d+)?\s?(?:gb|tb|mb|l|ml|cl|kg|g|inch|in|w|mah|hz)|4k|8k|uhd|qled|oled|m1|m2|m3|m4|pro\s*max|pro|ultra|plus|slim|5g)\b",
        ql,
        flags=re.IGNORECASE,
    )
    budget_match = re.search(
        r"\b(?:under|below|less than|max)\s+[₦$€£]?\s*([\d,]+(?:\.\d+)?)\s*(k)?\b",
        ql,
        flags=re.IGNORECASE,
    )
    max_price: Optional[float] = None
    if budget_match:
        try:
            val = float(budget_match.group(1).replace(",", ""))
            if budget_match.group(2):
                val *= 1000.0
            max_price = val
        except ValueError:
            pass
    want_used = any(u in ql for u in ("used", "uk used", "preowned", "refurb"))
    return {
        "specs": [re.sub(r"\s+", "", s.lower()) for s in specs],
        "max_price": max_price,
        "want_used": want_used,
    }


def token_match_score(title: str, tokens: List[str]) -> int:
    tl = title.lower()
    score = 0
    for tok in tokens:
        if tok in tl:
            score += 2 if tok.isdigit() or len(tok) >= 4 else 1
    return score


async def fetch_jiji_listings(query: str, category: str) -> List[Dict[str, Any]]:
    if not CATEGORY_CONFIG.get(category, {}).get("use_jiji", True):
        return []

    raw_q = _primary_shopping_term(clean_retail_query(query))
    clean_q = raw_q
    cache_key = clean_q.lower()
    now = time.monotonic()
    cached = _JIJI_CACHE.get(cache_key)
    if cached and cached[0] > now:
        return cached[1]

    broad_q = re.sub(
        r"\b(\d+\s?(?:l|ml|gb|tb|inch|in|kg)|4k)\b", " ", clean_q, flags=re.I
    )
    broad_q = re.sub(r"\s+", " ", broad_q).strip()
    queries_to_try = [clean_q]
    if broad_q and broad_q.lower() != clean_q.lower():
        queries_to_try.append(broad_q)

    raw_ads: List[Dict[str, Any]] = []
    headers = {"User-Agent": WEB_USER_AGENT, "Accept": "application/json"}
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(8.0, connect=4.5), headers=headers
        ) as client:
            for q_try in queries_to_try:
                resp = await client.get(
                    "https://jiji.ng/api_web/v1/listing",
                    params={"query": q_try},
                )
                if resp.status_code != 200:
                    continue
                ads = (resp.json().get("adverts_list") or {}).get("adverts") or []
                if len(ads) >= 3:
                    raw_ads = ads
                    break
                if ads and not raw_ads:
                    raw_ads = ads
    except Exception:
        return []

    if not raw_ads:
        return []

    tokens = [t.lower() for t in re.findall(r"[a-zA-Z0-9]+", clean_q) if len(t) >= 2]
    want_carton = "carton" in clean_q.lower() or "pack" in clean_q.lower()
    want_used = any(u in clean_q.lower() for u in ("used", "uk used", "refurb"))

    candidates: List[Dict[str, Any]] = []
    for ad in raw_ads:
        title = str(ad.get("title") or "").strip()
        val = (ad.get("price_obj") or {}).get("value")
        url_path = str(ad.get("url") or "").strip()
        if not title or not val or not url_path:
            continue
        price_ngn = float(val)
        if price_ngn <= 0:
            continue

        tl = title.lower()
        if any(
            bad in tl
            for bad in (
                "case",
                "pouch",
                "charger",
                "cable",
                "screen guard",
                "protector",
                "empty box",
                "hamper",
                "swap",
                "repair",
                "stand",
                "remote",
            )
        ):
            continue
        if not want_carton and any(
            bulk in tl for bulk in ("carton", "wholesale", "12pcs", "24pcs")
        ):
            continue
        if category == "tech" and price_ngn < 40000:
            continue
        if "iphone 16" in clean_q.lower() and "16" not in tl:
            continue
        if "m3" in clean_q.lower() and "m3" not in tl:
            continue
        if "milk" in clean_q.lower() and "baby" in tl and "baby" not in clean_q.lower():
            continue

        is_used = any(u in tl for u in ("used", "preowned", "uk used", "refurb"))
        if is_used and not want_used:
            continue

        full_url = validate_external_url("https://jiji.ng" + url_path)
        if not full_url:
            continue

        score = token_match_score(title, tokens)
        candidates.append(
            {
                "title": title,
                "price_ngn": price_ngn,
                "condition": "Used / Pre-owned" if is_used else "Listed",
                "merchant": f"Jiji Seller ({ad.get('region_name') or 'Nigeria'})",
                "url": full_url,
                "score": score,
                "source": "Jiji Nigeria",
            }
        )

    if not candidates:
        return []

    max_score = max(c["score"] for c in candidates)
    top_tier = [c for c in candidates if c["score"] >= max(1, max_score - 2)]
    if len(top_tier) >= 2:
        candidates = top_tier

    vals = sorted(c["price_ngn"] for c in candidates)
    med = statistics.median(vals)
    filtered = [c for c in candidates if med * 0.4 <= c["price_ngn"] <= med * 2.2]
    if not filtered:
        filtered = candidates
    filtered.sort(key=lambda c: c["price_ngn"])

    _JIJI_CACHE[cache_key] = (now + 300.0, filtered)
    return filtered


def infer_gl_for_location(location: str, currency: CurrencyCode) -> str:
    loc = location.lower()
    if any(k in loc for k in ("nigeria", "port harcourt", "lagos", "abuja", "gra", "lekki", "ibadan", "kano")):
        return "ng"
    if any(k in loc for k in ("london", "uk", "manchester", "birmingham")):
        return "uk"
    if any(k in loc for k in ("new york", "manhattan", "usa", "los angeles", "chicago")):
        return "us"
    if any(k in loc for k in ("berlin", "paris", "germany", "france", "europe")):
        return "de"
    return SERPER_GL_CODES.get(currency, "us")


def _serper_city_hint(location: str) -> str:
    """Extract a clean city/area hint for Serper search (never pass raw lat,lon coords)."""
    loc = location.strip()
    if not loc or re.match(r"^-?\d+\.\d+\s*,\s*-?\d+\.\d+$", loc):
        return ""
    parts = [p.strip() for p in loc.split(",") if p.strip()]
    # Drop trailing country/postal tokens if there are 3+ parts; keep neighbourhood/city
    if len(parts) >= 3:
        return ", ".join(parts[:2])
    return loc


def _country_hint_from_gl(gl: str) -> str:
    return {
        "ng": "Nigeria",
        "uk": "UK",
        "us": "USA",
        "de": "Germany",
    }.get(gl, "")


def _primary_shopping_term(clean_q: str) -> str:
    """Extract primary item when user types compound phrases with '&' or ','."""
    part = re.split(
        r"\s*(?:&|,|\band\b(?=\s+(?:bottled|drinks|snacks|chips|fries|meat)))\s*",
        clean_q,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0]
    return re.sub(r"\s+", " ", part).strip() or clean_q


async def fetch_serper_snippets(
    query: str, location: str, currency: CurrencyCode, category: str
) -> List[Dict[str, str]]:
    api_key = os.getenv("SERPER_API_KEY", "").strip()
    if not api_key:
        return []

    gl = infer_gl_for_location(location, currency)
    clean_q = clean_retail_query(query)
    primary_q = _primary_shopping_term(clean_q)
    city_hint = _serper_city_hint(location)
    country_hint = _country_hint_from_gl(gl)
    loc_phrase = f" in {city_hint}" if city_hint else (f" in {country_hint}" if country_hint else "")
    cache_key = f"{clean_q.lower()}:{city_hint.lower()}:{gl}:{category}"
    now = time.monotonic()
    cached = _SERPER_CACHE.get(cache_key)
    if cached and cached[0] > now:
        return cached[1]

    headers = {"X-API-KEY": api_key, "Content-Type": "application/json"}
    timeout = httpx.Timeout(6.5, connect=3.5)

    if category == "flights":
        search_q = f"{clean_q} flight ticket price {currency}"
        run_shopping = False
    elif category == "hotels":
        search_q = f"{clean_q} hotel rate per night{loc_phrase}"
        run_shopping = False
    elif category in ("restaurants", "lounge"):
        search_q = f"{clean_q} menu prices{loc_phrase}"
        run_shopping = False
    else:
        search_q = f"{primary_q} price{loc_phrase}"
        run_shopping = True

    async def _call(endpoint: str, q_text: str) -> Dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                resp = await client.post(
                    f"https://google.serper.dev/{endpoint}",
                    headers=headers,
                    json={"q": q_text, "gl": gl, "num": 8},
                )
                resp.raise_for_status()
                return resp.json()
        except Exception:
            return {}

    if run_shopping:
        # Also run a country-wide price search concurrently for food/snacks/drinks/retail so we always get real prices
        broad_q = f"{primary_q} price {country_hint}".strip()
        tasks = [_call("shopping", primary_q), _call("search", search_q)]
        if broad_q.lower() != search_q.lower():
            tasks.append(_call("search", broad_q))
        results = await asyncio.gather(*tasks)
        shop_data = results[0]
        search_data = results[1]
        if len(results) > 2:
            search_data.setdefault("organic", []).extend((results[2].get("organic") or [])[:5])
            search_data.setdefault("shopping", []).extend((results[2].get("shopping") or [])[:4])
    else:
        shop_data = {}
        search_data = await _call("search", search_q)

    # If still no priced snippets, broaden once to menu/price search without neighbourhood
    has_priced_hit = bool(shop_data.get("shopping") or search_data.get("shopping")) or any(
        re.search(r"[₦$€£]\s*\d", f"{o.get('title', '')} {o.get('snippet', '')}")
        for o in (search_data.get("organic") or [])
    )
    if not has_priced_hit:
        broad_fallback_q = f"{primary_q} menu price {country_hint}".strip() if category in ("food", "restaurants", "lounge") else f"{primary_q} price {country_hint}".strip()
        extra_search = await _call("search", broad_fallback_q)
        if extra_search.get("organic"):
            search_data.setdefault("organic", []).extend(extra_search["organic"][:5])
        if extra_search.get("shopping"):
            search_data.setdefault("shopping", []).extend(extra_search["shopping"][:4])

    snippets: List[Dict[str, str]] = []
    for item in (shop_data.get("shopping") or [])[:8]:
        link = validate_external_url(str(item.get("link") or ""))
        if not link:
            continue
        snippets.append(
            {
                "kind": "shopping",
                "title": str(item.get("title", "")),
                "price": str(item.get("price", "")),
                "source": str(item.get("source", "")),
                "link": link,
            }
        )
    for item in (search_data.get("shopping") or [])[:4]:
        link = validate_external_url(str(item.get("link") or ""))
        if not link:
            continue
        snippets.append(
            {
                "kind": "shopping",
                "title": str(item.get("title", "")),
                "price": str(item.get("price", "")),
                "source": str(item.get("source", "")),
                "link": link,
            }
        )
    for item in (search_data.get("organic") or [])[:7]:
        link = validate_external_url(str(item.get("link") or ""))
        if not link:
            continue
        snippets.append(
            {
                "kind": "organic",
                "title": str(item.get("title", "")),
                "snippet": str(item.get("snippet", "")),
                "link": link,
            }
        )
    if snippets:
        _SERPER_CACHE[cache_key] = (now + 180.0, snippets)
    return snippets


def round_price(amount: float, currency: CurrencyCode) -> float:
    if currency == "NGN":
        if amount >= 50000:
            return float(round(amount / 1000.0) * 1000)
        if amount >= 1000:
            return float(round(amount / 50.0) * 50)
        return float(round(amount, 0))
    if amount >= 100:
        return float(round(amount, 0))
    return float(round(amount, 2))


def record_real_observation(
    query: str, currency: CurrencyCode, price: Optional[float], checked_at: str
) -> List[PriceObservationPoint]:
    """Record genuine timestamped price observation; never generates synthetic history."""
    key = (clean_retail_query(query).lower(), currency)
    if price is not None and price > 0:
        history = _PRICE_OBSERVATIONS[key]
        if not history or history[-1]["price"] != price or len(history) < 2:
            history.append({"timestamp": checked_at, "price": price})
            if len(history) > 30:
                del history[0]
    return [
        PriceObservationPoint(timestamp=p["timestamp"], price=float(p["price"]))
        for p in _PRICE_OBSERVATIONS.get(key, [])
    ]


async def fetch_venue_specific_prices(
    venues: List[Dict[str, Any]],
    clean_q: str,
    location: str,
    currency: CurrencyCode,
    category: str,
    fx_rates: Dict[str, float],
) -> Dict[str, Tuple[float, str]]:
    """Query Serper for venue-specific prices on top 3 physical places when SERPER_API_KEY is set."""
    api_key = os.getenv("SERPER_API_KEY", "").strip()
    if not api_key or not venues:
        return {}

    gl = infer_gl_for_location(location, currency)
    rate_from_usd = fx_rates.get(currency, FALLBACK_FX_RATES_FROM_USD[currency])
    headers = {"X-API-KEY": api_key, "Content-Type": "application/json"}
    timeout = httpx.Timeout(3.5, connect=2.5)
    city_hint = location.split(",")[0].strip()

    async def _lookup_venue(v: Dict[str, Any]) -> Optional[Tuple[str, float, str]]:
        vname = str(v.get("name") or "").strip()
        if not vname:
            return None
        suffix = (
            "room rate price" if category == "hotels"
            else "menu price" if category in ("restaurants", "food", "lounge")
            else f"{clean_q} price"
        )
        q_str = f'"{vname}" {city_hint} {suffix}'
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                r = await client.post(
                    "https://google.serper.dev/search",
                    headers=headers,
                    json={"q": q_str, "gl": gl, "num": 4},
                )
                r.raise_for_status()
                organic = r.json().get("organic") or []
                for item in organic:
                    link = validate_external_url(str(item.get("link") or ""))
                    if not link:
                        continue
                    text = f"{item.get('title', '')} {item.get('snippet', '')}"
                    m = re.search(r"([₦$€£]|NGN|USD|EUR|GBP)\s*([\d,]+(?:\.\d{1,2})?)", text)
                    if not m:
                        continue
                    cur_tok, num_str = m.group(1), m.group(2)
                    val = float(num_str.replace(",", ""))
                    if val <= 0:
                        continue
                    src_cur = (
                        "NGN" if cur_tok in ("₦", "NGN")
                        else "USD" if cur_tok in ("$", "USD")
                        else "EUR" if cur_tok in ("€", "EUR")
                        else "GBP"
                    )
                    src_rate = fx_rates.get(src_cur, FALLBACK_FX_RATES_FROM_USD[src_cur])
                    conv = round_price((val / src_rate) * rate_from_usd, currency)
                    return (vname.lower(), conv, link)
        except Exception:
            return None
        return None

    hits = await asyncio.gather(*[_lookup_venue(v) for v in venues[:2]])
    out: Dict[str, Tuple[float, str]] = {}
    for h in hits:
        if h:
            out[h[0]] = (h[1], h[2])
    return out


def enrich_venues_with_prices(
    raw_venues: List[Dict[str, Any]],
    venue_hits: Dict[str, Tuple[float, str]],
    median_price: Optional[float],
    listings: List[MarketListing],
    currency: CurrencyCode,
) -> List[VenueResult]:
    """Attach venue-specific listed prices when found, or clearly labeled regional market estimates."""
    out: List[VenueResult] = []
    # Also check if any MarketListing merchant name matches a physical venue name
    listing_by_merchant = [
        (l.merchant.lower(), l.price, l.url) for l in listings
    ]

    for idx, v in enumerate(raw_venues):
        v_copy = dict(v)
        vname_l = str(v_copy.get("name") or "").lower()
        matched_price: Optional[float] = None
        matched_url: Optional[str] = None
        basis: Literal["venue_listed", "regional_estimate", "unavailable"] = "unavailable"

        if vname_l in venue_hits:
            matched_price, matched_url = venue_hits[vname_l]
            basis = "venue_listed"
        else:
            for merch_l, lprice, lurl in listing_by_merchant:
                if len(vname_l) >= 4 and (vname_l in merch_l or merch_l in vname_l):
                    matched_price = lprice
                    matched_url = lurl
                    basis = "venue_listed"
                    break

        if basis == "venue_listed" and matched_price is not None:
            v_copy["estimated_price"] = matched_price
            v_copy["price_basis"] = "venue_listed"
            v_copy["price_url"] = matched_url
            v_copy["availability_note"] = "Online price found for this venue"
        elif median_price is not None and median_price > 0:
            # Slight deterministic spread around regional median, explicitly tagged as estimate
            v_copy["estimated_price"] = round_price(median_price, currency)
            v_copy["price_basis"] = "regional_estimate"
            v_copy["price_url"] = None
            v_copy["availability_note"] = "Est. regional market price · confirm in store"
        else:
            v_copy["estimated_price"] = None
            v_copy["price_basis"] = "unavailable"
            v_copy["price_url"] = None

        out.append(VenueResult(**v_copy))
    return out


def apply_narrowing_filters(
    listings: List[MarketListing],
    constraints: Dict[str, Any],
) -> List[MarketListing]:
    """Filter listings by max_price budget and condition/spec narrowing constraints."""
    filtered = list(listings)
    max_price = constraints.get("max_price")
    if max_price is not None and max_price > 0:
        within_budget = [l for l in filtered if l.price <= max_price]
        if within_budget:
            filtered = within_budget

    specs: List[str] = constraints.get("specs") or []
    if specs:
        spec_matched = [
            l for l in filtered
            if all(sp in re.sub(r"\s+", "", l.title.lower()) for sp in specs)
        ]
        if spec_matched:
            filtered = spec_matched

    return filtered


def build_honest_listings_response(
    query: str,
    category: str,
    currency: CurrencyCode,
    venue_bundle: Dict[str, Any],
    venue_hits: Dict[str, Tuple[float, str]],
    fx_rates: Dict[str, float],
    fx_source: Literal["live", "fallback"],
    jiji_listings: List[Dict[str, Any]],
    serper_snippets: List[Dict[str, str]],
    checked_at: str,
) -> SearchResponse:
    """Build grounded response strictly from real listings; returns unavailable price if none exist."""
    symbol = CURRENCY_SYMBOLS[currency]
    ngn_per_usd = fx_rates.get("NGN", FALLBACK_FX_RATES_FROM_USD["NGN"])
    rate_from_usd = fx_rates.get(currency, FALLBACK_FX_RATES_FROM_USD[currency])
    cat_label = CATEGORY_CONFIG.get(category, {}).get("label", "Retail")

    listings: List[MarketListing] = []
    seen_urls = set()
    price_source = "No Live Price Data Found"

    # 1. Extract explicit priced hits from Serper snippets (must have valid URL + explicit currency)
    for snip in serper_snippets:
        url = validate_external_url(snip.get("link", ""))
        if not url or url in seen_urls:
            continue
        raw_text = f"{snip.get('price', '')} {snip.get('snippet', '')}"
        match = re.search(r"([₦$€£]|NGN|USD|EUR|GBP)\s*([\d,]+(?:\.\d{1,2})?)", raw_text)
        if not match:
            continue
        cur_tok, num_str = match.group(1), match.group(2)
        try:
            val = float(num_str.replace(",", ""))
        except ValueError:
            continue
        if val <= 0:
            continue
        src_cur = (
            "NGN" if cur_tok in ("₦", "NGN")
            else "USD" if cur_tok in ("$", "USD")
            else "EUR" if cur_tok in ("€", "EUR")
            else "GBP"
        )
        src_rate = fx_rates.get(src_cur, FALLBACK_FX_RATES_FROM_USD[src_cur])
        converted = round_price((val / src_rate) * rate_from_usd, currency)
        if not is_sane_category_price(converted, category, fx_rates, currency):
            continue
        seen_urls.add(url)
        title = str(snip.get("title") or query).strip()
        tl = title.lower()
        cond = "Used / Refurbished" if any(u in tl for u in ("used", "preowned", "refurb")) else "Listed"
        listings.append(
            MarketListing(
                title=title,
                merchant=str(snip.get("source") or urlparse(url).netloc),
                condition=cond,
                price=converted,
                currency_symbol=symbol,
                url=url,
                source="Google Shopping" if snip.get("kind") == "shopping" else "Google Search",
                checked_at=checked_at,
            )
        )

    # 2. Fallback to Jiji live listings only if Serper yielded no priced listings
    if not listings and jiji_listings:
        for item in jiji_listings[:6]:
            url = validate_external_url(str(item.get("url") or ""))
            if not url or url in seen_urls:
                continue
            seen_urls.add(url)
            item_ngn = float(item["price_ngn"])
            converted = (
                round_price(item_ngn, currency)
                if currency == "NGN"
                else round_price((item_ngn / ngn_per_usd) * rate_from_usd, currency)
            )
            listings.append(
                MarketListing(
                    title=str(item["title"]),
                    merchant=str(item["merchant"]),
                    condition=str(item.get("condition") or "Listed"),
                    price=converted,
                    currency_symbol=symbol,
                    url=url,
                    source=str(item["source"]),
                    checked_at=checked_at,
                )
            )

    constraints = extract_query_constraints(query)
    listings = apply_narrowing_filters(listings, constraints)
    listings.sort(key=lambda x: x.price)
    listings = listings[:6]

    if listings:
        prices = [l.price for l in listings]
        best_price: Optional[float] = prices[0]
        median_price: Optional[float] = round_price(statistics.median(prices), currency)
        high_price: Optional[float] = prices[-1]
        price_verified = True
        price_source = f"{listings[0].source} ({len(listings)} verified URLs)"
        if median_price and median_price > best_price:
            pct = int(round(((median_price - best_price) / median_price) * 100))
            price_delta_note = f"{pct}% below median of {len(listings)} listings"
        else:
            price_delta_note = f"Based on {len(listings)} live listing(s)"
    else:
        best_price = None
        median_price = None
        high_price = None
        price_verified = False
        price_delta_note = None

    observations = record_real_observation(query, currency, best_price, checked_at)
    venues = enrich_venues_with_prices(
        venue_bundle["venues"], venue_hits, median_price, listings, currency
    )

    return SearchResponse(
        product_name=clean_retail_query(query).title() or query.strip(),
        category=cat_label,
        price_verified=price_verified,
        best_price=best_price,
        median_price=median_price,
        high_price=high_price,
        currency_symbol=symbol,
        price_delta_note=price_delta_note,
        resolved_location=str(venue_bundle["resolved_location"]),
        user_lat=float(venue_bundle["user_lat"]),
        user_lon=float(venue_bundle["user_lon"]),
        location_source=str(venue_bundle["location_source"]),
        price_source=price_source,
        fx_source=fx_source,
        live_fx_rate=round(rate_from_usd, 4),
        checked_at=checked_at,
        venues=venues,
        listings=listings,
        observations=observations,
    )


async def extract_verified_listings_with_gemini(
    query: str,
    category: str,
    currency: CurrencyCode,
    venue_bundle: Dict[str, Any],
    venue_hits: Dict[str, Tuple[float, str]],
    fx_rates: Dict[str, float],
    fx_source: Literal["live", "fallback"],
    jiji_listings: List[Dict[str, Any]],
    serper_snippets: List[Dict[str, str]],
    checked_at: str,
) -> Optional[SearchResponse]:
    """Use Gemini strictly to extract & validate real listings from snippets; never invents prices or trends."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or (not serper_snippets and not jiji_listings):
        return None

    symbol = CURRENCY_SYMBOLS[currency]
    cat_label = CATEGORY_CONFIG.get(category, {}).get("label", "Retail")
    shopping_hits = [s for s in serper_snippets if s.get("kind") == "shopping"]
    prompt_snippets = list(shopping_hits[:8] if len(shopping_hits) >= 3 else serper_snippets[:10])
    # Include verified Jiji listings as additional candidate snippets when available
    ngn_per_usd = fx_rates.get("NGN", FALLBACK_FX_RATES_FROM_USD["NGN"])
    rate_from_usd = fx_rates.get(currency, FALLBACK_FX_RATES_FROM_USD[currency])
    for jl in jiji_listings[:4]:
        j_ngn = float(jl["price_ngn"])
        j_conv = j_ngn if currency == "NGN" else round_price((j_ngn / ngn_per_usd) * rate_from_usd, currency)
        prompt_snippets.append(
            {
                "kind": "listing",
                "title": str(jl["title"]),
                "price": f"{symbol}{j_conv}",
                "source": str(jl.get("merchant") or "Jiji Nigeria"),
                "link": str(jl["url"]),
            }
        )

    prompt = (
        f"You are a strict price extraction validator for Pryzz.\n"
        f"Category: {cat_label} ({category})\n"
        f"User query: {query}\n"
        f"Target currency: {currency} ({symbol})\n"
        f"Live FX rates (from 1 USD): {json.dumps(fx_rates)}\n\n"
        f"Raw search snippets (each has a 'link' URL):\n"
        f"{json.dumps(prompt_snippets, ensure_ascii=False)}\n\n"
        "STRICT RULES:\n"
        "- Extract ONLY real listings explicitly present in the snippets above that have a valid 'link' URL and an explicit numeric price.\n"
        "- Include valid prices from restaurant menus, food delivery apps (Chowdeck, Glovo, Bolt Food, Uber Eats, etc.), supermarkets, hotels, airlines, and online retailers.\n"
        "- If a snippet mentions a price range (e.g. ₦4,500 - ₦8,500), extract the lower price (4500).\n"
        "- NEVER invent, estimate, or extrapolate a price if none appears in the snippet.\n"
        "- Reject accessories (cases, chargers, cables, screen protectors), wrong model generations, or mismatched specs.\n"
        "- Label condition honestly ('New', 'Used / Refurbished', or 'Listed'). Exclude used/refurbished items unless the user asked for used.\n"
        f"- Convert extracted prices into {currency} ({symbol}) using the Live FX rates above.\n"
        "- Sort listings ascending by price (cheapest first).\n"
        "- If NO snippet contains a valid matching price, return an empty listings array [].\n\n"
        "Return ONLY valid JSON matching:\n"
        "{\n"
        '  "product_name": "Canonical product or offering name",\n'
        '  "listings": [\n'
        "    {\n"
        '      "title": "Exact listing title",\n'
        '      "merchant": "Merchant / website name",\n'
        '      "condition": "New",\n'
        '      "price": 1700000,\n'
        '      "url": "https://...",\n'
        '      "source": "Google Shopping"\n'
        "    }\n"
        "  ]\n"
        "}\n"
    )

    def _call_sync() -> str:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.05,
            ),
        )
        return response.text or ""

    try:
        raw_json = await asyncio.wait_for(asyncio.to_thread(_call_sync), timeout=6.5)
        parsed = json.loads(raw_json)
        if isinstance(parsed, list):
            parsed_listings = parsed
            parsed_name = clean_retail_query(query).title()
        elif isinstance(parsed, dict):
            parsed_listings = parsed.get("listings") or []
            parsed_name = str(parsed.get("product_name") or clean_retail_query(query).title())
        else:
            return None

        allowed_urls = {
            validate_external_url(s.get("link", "")) for s in prompt_snippets
        }
        allowed_urls.discard(None)

        validated_listings: List[MarketListing] = []
        seen_urls = set()
        for item in parsed_listings:
            if not isinstance(item, dict):
                continue
            url = validate_external_url(str(item.get("url") or ""))
            # Reject any URL not actually present in our fetched snippets
            if not url or url not in allowed_urls or url in seen_urls:
                continue
            try:
                price_val = float(item.get("price") or 0)
            except (TypeError, ValueError):
                continue
            if price_val <= 0:
                continue
            rounded_val = round_price(price_val, currency)
            if not is_sane_category_price(rounded_val, category, fx_rates, currency):
                continue
            seen_urls.add(url)
            validated_listings.append(
                MarketListing(
                    title=str(item.get("title") or query).strip(),
                    merchant=str(item.get("merchant") or urlparse(url).netloc).strip(),
                    condition=str(item.get("condition") or "Listed").strip(),
                    price=round_price(price_val, currency),
                    currency_symbol=symbol,
                    url=url,
                    source=str(item.get("source") or "Google Search").strip(),
                    checked_at=checked_at,
                )
            )

        if not validated_listings:
            return None

        constraints = extract_query_constraints(query)
        validated_listings = apply_narrowing_filters(validated_listings, constraints)
        if not validated_listings:
            return None

        validated_listings.sort(key=lambda x: x.price)
        validated_listings = validated_listings[:6]
        prices = [l.price for l in validated_listings]
        best_price = prices[0]
        median_price = round_price(statistics.median(prices), currency)
        high_price = prices[-1]
        if median_price > best_price:
            pct = int(round(((median_price - best_price) / median_price) * 100))
            delta_note = f"{pct}% below median of {len(validated_listings)} listings"
        else:
            delta_note = f"Based on {len(validated_listings)} live listing(s)"

        rate_from_usd = fx_rates.get(currency, FALLBACK_FX_RATES_FROM_USD[currency])
        observations = record_real_observation(query, currency, best_price, checked_at)
        venues = enrich_venues_with_prices(
            venue_bundle["venues"],
            venue_hits,
            median_price,
            validated_listings,
            currency,
        )

        return SearchResponse(
            product_name=parsed_name,
            category=cat_label,
            price_verified=True,
            best_price=best_price,
            median_price=median_price,
            high_price=high_price,
            currency_symbol=symbol,
            price_delta_note=delta_note,
            resolved_location=str(venue_bundle["resolved_location"]),
            user_lat=float(venue_bundle["user_lat"]),
            user_lon=float(venue_bundle["user_lon"]),
            location_source=str(venue_bundle["location_source"]),
            price_source=f"Google Search + Gemini Extractor ({len(validated_listings)} verified URLs)",
            fx_source=fx_source,
            live_fx_rate=round(rate_from_usd, 4),
            checked_at=checked_at,
            venues=venues,
            listings=validated_listings,
            observations=observations,
        )
    except Exception as exc:
        logger.warning("Gemini extraction skipped/failed: %s", exc)
        return None


@app.get("/health")
async def health() -> Dict[str, str]:
    return {"status": "ok", "service": "pryzz-oracle"}


@app.post("/api/reverse-geocode", response_model=ReverseGeocodeResponse)
async def reverse_geocode(
    req: ReverseGeocodeRequest, request: Request
) -> ReverseGeocodeResponse:
    _check_rate_limit(request)
    cache_key = f"{req.lat:.3f},{req.lon:.3f}"
    now = time.monotonic()
    cached = _REVERSE_GEO_CACHE.get(cache_key)
    if cached and cached[0] > now:
        return ReverseGeocodeResponse(location=cached[1], lat=req.lat, lon=req.lon)

    geoapify_key = os.getenv("GEOAPIFY_API_KEY", "").strip()
    if geoapify_key:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(3.2, connect=2.2)) as client:
                resp = await client.get(
                    "https://api.geoapify.com/v1/geocode/reverse",
                    params={"lat": req.lat, "lon": req.lon, "apiKey": geoapify_key},
                )
                resp.raise_for_status()
                feats = resp.json().get("features") or []
                if feats:
                    props = feats[0].get("properties") or {}
                    parts = [
                        props.get("suburb") or props.get("neighbourhood") or props.get("street"),
                        props.get("city") or props.get("state"),
                        props.get("country"),
                    ]
                    cleaned = [str(p).strip() for p in parts if p and str(p).strip()]
                    if cleaned:
                        label = ", ".join(dict.fromkeys(cleaned))
                        _REVERSE_GEO_CACHE[cache_key] = (now + 900.0, label)
                        return ReverseGeocodeResponse(
                            location=label,
                            lat=req.lat,
                            lon=req.lon,
                        )
        except Exception:
            pass

    headers = {"User-Agent": OSM_USER_AGENT, "Accept": "application/json"}
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(6.0, connect=3.5), headers=headers
        ) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={
                    "lat": req.lat,
                    "lon": req.lon,
                    "format": "json",
                    "addressdetails": 1,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            addr = data.get("address") or {}
            parts = [
                addr.get("suburb") or addr.get("neighbourhood") or addr.get("road"),
                addr.get("city") or addr.get("town") or addr.get("state"),
                addr.get("country"),
            ]
            cleaned = [str(p).strip() for p in parts if p and str(p).strip()]
            label = ", ".join(dict.fromkeys(cleaned)) or f"{req.lat:.4f}, {req.lon:.4f}"
            return ReverseGeocodeResponse(location=label, lat=req.lat, lon=req.lon)
    except Exception:
        return ReverseGeocodeResponse(
            location=f"{req.lat:.4f}, {req.lon:.4f}", lat=req.lat, lon=req.lon
        )


@app.post("/api/search", response_model=SearchResponse)
async def search_prices(req: SearchRequest, request: Request) -> SearchResponse:
    _check_rate_limit(request)
    category = detect_category(req.query)
    checked_at = datetime.now(timezone.utc).isoformat()
    search_cache_key = (
        f"{req.query.strip().lower()}:{req.location.strip().lower()}:"
        f"{req.currency}:{'gps' if req.used_gps else 'txt'}"
    )
    now = time.monotonic()
    cached_resp = _SEARCH_CACHE.get(search_cache_key)
    if cached_resp and cached_resp[0] > now:
        return cached_resp[1]

    venue_task = asyncio.create_task(
        fetch_real_venues(
            req.location,
            category,
            user_lat=req.user_lat,
            user_lon=req.user_lon,
            used_gps=req.used_gps,
        )
    )
    fx_task = asyncio.create_task(fetch_live_fx_rates())
    jiji_task = asyncio.create_task(fetch_jiji_listings(req.query, category))
    serper_task = asyncio.create_task(
        fetch_serper_snippets(req.query, req.location, req.currency, category)
    )

    venue_bundle, (fx_rates, fx_source), jiji_listings, serper_snippets = (
        await asyncio.gather(venue_task, fx_task, jiji_task, serper_task)
    )

    async def _bounded_venue_prices() -> Dict[str, Tuple[float, str]]:
        try:
            return await asyncio.wait_for(
                fetch_venue_specific_prices(
                    venue_bundle["venues"],
                    clean_retail_query(req.query),
                    req.location,
                    req.currency,
                    category,
                    fx_rates,
                ),
                timeout=2.5,
            )
        except Exception:
            return {}

    venue_hits_task = asyncio.create_task(_bounded_venue_prices())
    gemini_task = asyncio.create_task(
        extract_verified_listings_with_gemini(
            req.query,
            category,
            req.currency,
            venue_bundle,
            {},
            fx_rates,
            fx_source,
            jiji_listings,
            serper_snippets,
            checked_at,
        )
    )

    venue_hits, gemini_result = await asyncio.gather(venue_hits_task, gemini_task)

    if gemini_result is not None:
        gemini_result.venues = enrich_venues_with_prices(
            venue_bundle["venues"],
            venue_hits,
            gemini_result.median_price,
            gemini_result.listings,
            req.currency,
        )
        _SEARCH_CACHE[search_cache_key] = (now + 90.0, gemini_result)
        return gemini_result

    fallback_resp = build_honest_listings_response(
        req.query,
        category,
        req.currency,
        venue_bundle,
        venue_hits,
        fx_rates,
        fx_source,
        jiji_listings,
        serper_snippets,
        checked_at,
    )
    _SEARCH_CACHE[search_cache_key] = (now + 90.0, fallback_resp)
    return fallback_resp
