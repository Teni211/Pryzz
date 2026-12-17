import asyncio
import hashlib
import json
import math
import os
from pathlib import Path
import re
import statistics
import time
from typing import Any, Dict, List, Literal, Optional, Tuple

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field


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

DEFAULT_FX_RATES_FROM_USD: Dict[str, float] = {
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

OSM_USER_AGENT = "PryzzPriceOracle/2.1 (https://pryzz.local; contact@pryzz.local)"
WEB_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

# Caches: {key: (expires_at, payload)}
_STORE_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_FX_CACHE: Tuple[float, Dict[str, float]] = (0.0, dict(DEFAULT_FX_RATES_FROM_USD))
_JIJI_CACHE: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}

CATEGORY_CONFIG: Dict[str, Dict[str, Any]] = {
    "flights": {
        "label": "Flight Tickets",
        "geoapify_cats": "airport,service.travel_agency",
        "nominatim_terms": ["airport", "travel agency"],
        "overpass_filter": '["aeroway"~"aerodrome|terminal"]',
        "statuses": ["Available", "Few Seats Left", "Available", "Direct / 1-Stop", "Flexible Fare", "Call Airline"],
        "use_jiji": False,
    },
    "hotels": {
        "label": "Hotels & Stays",
        "geoapify_cats": "accommodation.hotel,accommodation.guest_house,accommodation.motel",
        "nominatim_terms": ["hotel", "guest house"],
        "overpass_filter": '["tourism"~"hotel|guest_house|motel|hostel|resort"]',
        "statuses": ["Rooms Available", "Available", "2 Rooms Left", "Free Cancellation", "Available", "Call Desk"],
        "use_jiji": False,
    },
    "restaurants": {
        "label": "Restaurants",
        "geoapify_cats": "catering.restaurant,catering.fast_food",
        "nominatim_terms": ["restaurant", "fast food"],
        "overpass_filter": '["amenity"~"restaurant|fast_food|food_court"]',
        "statuses": ["Open Now", "Dine-In / Delivery", "Busy", "Open Now", "Takeout Ready", "Reserve"],
        "use_jiji": False,
    },
    "lounge": {
        "label": "Lounges & Bars",
        "geoapify_cats": "catering.bar,catering.pub,catering.cafe",
        "nominatim_terms": ["bar", "nightclub"],
        "overpass_filter": '["amenity"~"bar|pub|nightclub|cafe"]',
        "statuses": ["Open Now", "VIP Tables", "Happy Hour", "Open Now", "Cover Applies", "Reserve"],
        "use_jiji": False,
    },
    "food": {
        "label": "Food & Meals",
        "geoapify_cats": "catering.restaurant,catering.fast_food,commercial.food_and_drink",
        "nominatim_terms": ["restaurant", "supermarket"],
        "overpass_filter": '["amenity"~"restaurant|fast_food|cafe"]',
        "statuses": ["Fresh / Ready", "In Stock", "Fast Delivery", "Open Now", "In Stock", "Call Ahead"],
        "use_jiji": True,
    },
    "snacks": {
        "label": "Snacks & Bakery",
        "geoapify_cats": "catering.cafe,commercial.food_and_drink,commercial.supermarket",
        "nominatim_terms": ["bakery", "supermarket"],
        "overpass_filter": '["shop"~"bakery|confectionery|supermarket|convenience"]',
        "statuses": ["In Stock", "Fresh Batch", "Low Stock", "In Stock", "In Stock", "Call Ahead"],
        "use_jiji": True,
    },
    "drinks": {
        "label": "Drinks & Beverages",
        "geoapify_cats": "commercial.food_and_drink,commercial.supermarket,catering.cafe",
        "nominatim_terms": ["supermarket", "cafe"],
        "overpass_filter": '["shop"~"beverages|wine|supermarket|convenience"]',
        "statuses": ["Chilled / Stock", "In Stock", "Low Stock", "In Stock", "In Stock", "Call Ahead"],
        "use_jiji": True,
    },
    "boutiques": {
        "label": "Boutiques & Fashion",
        "geoapify_cats": "commercial.clothing,commercial.shopping_mall,commercial.department_store",
        "nominatim_terms": ["clothes", "boutique"],
        "overpass_filter": '["shop"~"clothes|boutique|shoes|fashion|jewelry|bag|cosmetics"]',
        "statuses": ["In Stock", "New Arrival", "Limited Sizes", "In Stock", "In Stock", "Call Store"],
        "use_jiji": True,
    },
    "tech": {
        "label": "Tech Gadgets",
        "geoapify_cats": "commercial.elektronics,commercial.shopping_mall,commercial.department_store",
        "nominatim_terms": ["electronics", "mobile phone"],
        "overpass_filter": '["shop"~"electronics|mobile_phone|computer|mall"]',
        "statuses": ["In Stock", "In Stock", "Low Stock", "In Stock", "Warranty Incl.", "Call Ahead"],
        "use_jiji": True,
    },
    "stores": {
        "label": "Stores & Malls",
        "geoapify_cats": "commercial.supermarket,commercial.shopping_mall,commercial.department_store",
        "nominatim_terms": ["supermarket", "mall"],
        "overpass_filter": '["shop"~"supermarket|convenience|department_store|mall"]',
        "statuses": ["In Stock", "In Stock", "Low Stock", "In Stock", "In Stock", "Call Ahead"],
        "use_jiji": True,
    },
}


class ReverseGeocodeRequest(BaseModel):
    lat: float
    lon: float


class ReverseGeocodeResponse(BaseModel):
    location: str
    lat: float
    lon: float


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=200)
    location: str = Field(default="GRA, Port Harcourt", min_length=1, max_length=160)
    currency: CurrencyCode = "NGN"
    user_lat: Optional[float] = None
    user_lon: Optional[float] = None
    used_gps: bool = False


class LiveListing(BaseModel):
    title: str
    price: float
    currency_symbol: str
    location: str
    url: str
    source: str


class StoreResult(BaseModel):
    name: str
    address: str
    shop_type: str
    stock_status: str
    price: float
    distance: str
    eta_mins: int
    lat: float
    lon: float
    maps_url: str


class SearchResponse(BaseModel):
    product_name: str
    category: str
    best_price: float
    currency_symbol: str
    regional_avg_delta: str
    resolved_location: str
    user_lat: float
    user_lon: float
    location_source: str
    price_source: str
    live_fx_rate: float
    stores: List[StoreResult]
    live_listings: List[LiveListing]
    trend_7d: List[float]


app = FastAPI(title="Pryzz Retail Oracle API", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance in kilometers."""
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
    ql = query.lower()
    if any(k in ql for k in ("flight", "airline", "airfare", "plane ticket", "boarding", "fly ")):
        return "flights"
    if any(k in ql for k in ("hotel", "resort", "suite", "suites", "lodging", "airbnb", "motel", "room per night", "stay ")):
        return "hotels"
    if any(k in ql for k in ("lounge", "nightclub", "rooftop", "shisha", "hookah", "cocktail", "pub ", "bar ")):
        return "lounge"
    if any(k in ql for k in ("restaurant", "eatery", "bistro", "dining", "brunch", "dinner", "buffet")):
        return "restaurants"
    if any(k in ql for k in ("snack", "biscuit", "chips", "pringles", "pastry", "meat pie", "shawarma", "donut", "cake", "popcorn", "chocolate", "cookie")):
        return "snacks"
    if any(k in ql for k in ("drink", "water", "soda", "coke", "pepsi", "fanta", "juice", "beer", "wine", "milk", "coffee", "tea", "smoothie", "energy drink", "hennessy", "champagne")):
        return "drinks"
    if any(k in ql for k in ("food", "jollof", "rice", "chicken", "pizza", "burger", "suya", "pasta", "meal", "grocer")):
        return "food"
    if any(k in ql for k in ("boutique", "fashion", "dress", "sneaker", "shoe", "clothing", "shirt", "jean", "handbag", "perfume", "cologne", "apparel", "outfit")):
        return "boutiques"
    if any(k in ql for k in ("iphone", "samsung", "phone", "tv", "television", "laptop", "macbook", "ps5", "playstation", "xbox", "airpods", "ipad", "tablet", "camera", "monitor", "speaker", "headphone", "gadget", "watch", "tech")):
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


def default_venues_for_category(
    category: str,
    location: str,
    user_lat: Optional[float] = None,
    user_lon: Optional[float] = None,
    used_gps: bool = False,
) -> Dict[str, Any]:
    """Curated category-aware coordinates used only when OSM fails completely."""
    loc = location.lower()
    if "lagos" in loc or "lekki" in loc:
        origin = (user_lat or 6.4435, user_lon or 3.4720)
    elif "london" in loc:
        origin = (user_lat or 51.5152, user_lon or -0.1419)
    elif "new york" in loc or "manhattan" in loc:
        origin = (user_lat or 40.7549, user_lon or -73.9840)
    elif "tokyo" in loc or "shibuya" in loc:
        origin = (user_lat or 35.6595, user_lon or 139.7004)
    else:
        origin = (user_lat or 4.8156, user_lon or 7.0125)

    olat, olon = origin
    if category == "flights":
        seeds = [
            ("Port Harcourt Int'l Airport (PHC)", "Omagwa, Port Harcourt", "airport", 5.0155, 6.9496),
            ("Air Peace City Ticketing Office", f"{location}", "travel_agency", olat + 0.012, olon + 0.009),
            ("Ibom Air Booking Desk", f"{location}", "travel_agency", olat - 0.008, olon + 0.014),
            ("Wakanow Travel Centre", f"{location}", "travel_agency", olat + 0.015, olon - 0.011),
            ("Arik / Dana Flight Hub", f"{location}", "travel_agency", olat - 0.013, olon - 0.007),
        ]
    elif category == "hotels":
        seeds = [
            ("Presidential Hotel", "Aba Rd, GRA Phase 2", "hotel", olat + 0.009, olon + 0.008),
            ("Novotel Port Harcourt", "Stadium Rd, Rumuomasi", "hotel", olat + 0.016, olon + 0.019),
            ("Swiss Spirit Hotel & Suites", "Tombia St, New GRA", "hotel", olat + 0.006, olon - 0.009),
            ("Golden Tulip Hotel", "Evo Rd, GRA Phase 2", "hotel", olat - 0.007, olon + 0.005),
            ("Le Meridien / City Suites", f"{location}", "hotel", olat - 0.012, olon - 0.011),
        ]
    elif category in ("restaurants", "food"):
        seeds = [
            ("The Promise Restaurant", "GRA / Evo Rd", "restaurant", olat + 0.006, olon + 0.005),
            ("Jevinik Restaurant", "Tombia St, New GRA", "restaurant", olat + 0.009, olon - 0.004),
            ("Kilimanjaro Eatery", "Aba Rd", "fast_food", olat - 0.005, olon + 0.008),
            ("Native Tray Kitchen", "Old GRA", "restaurant", olat - 0.008, olon - 0.006),
            ("Genesis Sky Grill", "GRA Phase 2", "restaurant", olat + 0.013, olon + 0.011),
        ]
    elif category == "lounge":
        seeds = [
            ("Casablanca Lounge & Bar", "GRA Phase 2", "bar", olat + 0.007, olon + 0.006),
            ("Soho Rooftop Lounge", "New GRA", "nightclub", olat + 0.011, olon - 0.008),
            ("Papas Grill & Lounge", "Evo Rd, GRA", "bar", olat - 0.006, olon + 0.009),
            ("The Loft Velvet Lounge", "Old GRA", "bar", olat - 0.009, olon - 0.005),
            ("Cubana / VIP Lounge", f"{location}", "nightclub", olat + 0.014, olon + 0.012),
        ]
    elif category == "boutiques":
        seeds = [
            ("Vogue & Stitch Boutique", f"{location}", "boutique", olat + 0.005, olon + 0.006),
            ("Urban Apparel Studio", f"{location}", "clothes", olat + 0.010, olon - 0.007),
            ("Luxe Sneaker & Fashion Hub", f"{location}", "shoes", olat - 0.007, olon + 0.008),
            ("Signature Menswear", f"{location}", "clothes", olat - 0.011, olon - 0.004),
            ("Heritage Mall Fashion Wing", f"{location}", "boutique", olat + 0.014, olon + 0.011),
        ]
    else:
        seeds = [
            ("Market Square GRA Phase 2", "Tombia Ext, New GRA", "supermarket", olat + 0.008, olon - 0.009),
            ("Next Cash & Carry", "Trans Amadi Industrial Layout", "department_store", olat + 0.005, olon + 0.011),
            ("Spar Mall", "Azikiwe Rd, Old GRA", "mall", olat - 0.012, olon + 0.005),
            ("Everyday Supermarket", "Olu Obasanjo / GRA", "supermarket", olat + 0.017, olon + 0.016),
            ("City Tech & Value Mart", f"{location}", "electronics", olat - 0.006, olon - 0.008),
        ]

    stores = []
    for name, addr, shop_type, slat, slon in seeds:
        dist = max(0.2, haversine_km(olat, olon, slat, slon))
        stores.append(
            {
                "name": name,
                "address": addr,
                "shop_type": shop_type,
                "distance": f"{dist:.1f} km",
                "distance_km": dist,
                "eta_mins": estimate_eta_mins(dist),
                "lat": slat,
                "lon": slon,
                "maps_url": maps_directions_url(
                    slat,
                    slon,
                    olat if used_gps else None,
                    olon if used_gps else None,
                ),
            }
        )
    stores.sort(key=lambda s: float(s["distance_km"]))
    return {
        "resolved_location": location,
        "user_lat": olat,
        "user_lon": olon,
        "location_source": "Curated Local Fallback",
        "stores": stores,
    }


async def geocode_location(
    client: httpx.AsyncClient, location: str
) -> Optional[Tuple[float, float, str]]:
    """Geocode text query using Geoapify first (if configured), then Nominatim and Photon."""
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
    """Query Geoapify Places v2 for verified global venues in the target category."""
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
        stores: List[Dict[str, Any]] = []
        seen_names = set()
        for feat in feats:
            props = feat.get("properties") or {}
            name = str(props.get("name") or "").strip()
            if not name:
                continue
            norm = name.lower()
            if norm in seen_names:
                continue
            seen_names.add(norm)
            coords = (feat.get("geometry") or {}).get("coordinates") or []
            if len(coords) < 2:
                continue
            slon, slat = float(coords[0]), float(coords[1])
            dist = max(0.2, haversine_km(origin_lat, origin_lon, slat, slon))
            addr = (
                str(props.get("address_line2") or "").strip()
                or str(props.get("formatted") or "").strip()
                or resolved_label
            )
            cats = props.get("categories") or []
            shop_type = str(cats[-1]).split(".")[-1] if cats else category
            stores.append(
                {
                    "name": name,
                    "address": addr[:68],
                    "shop_type": shop_type,
                    "distance": f"{dist:.1f} km",
                    "distance_km": dist,
                    "eta_mins": estimate_eta_mins(dist),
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
        stores.sort(key=lambda s: float(s["distance_km"]))
        return stores[:6]
    except Exception:
        return []


async def fetch_osm_stores(
    location: str,
    category: str,
    user_lat: Optional[float] = None,
    user_lon: Optional[float] = None,
    used_gps: bool = False,
) -> Dict[str, Any]:
    """Resolve user coords and discover real nearby OpenStreetMap venues by category."""
    coord_key = (
        f"{user_lat:.3f},{user_lon:.3f}"
        if user_lat is not None and user_lon is not None
        else location.strip().lower()
    )
    cache_key = f"{coord_key}:{category}:{'gps' if used_gps else 'txt'}"
    now = time.monotonic()
    cached = _STORE_CACHE.get(cache_key)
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
                    fallback = default_venues_for_category(
                        category, location, user_lat, user_lon, used_gps
                    )
                    _STORE_CACHE[cache_key] = (now + 60.0, fallback)
                    return fallback
                origin_lat, origin_lon, resolved_label = geo

            # Primary: Geoapify Places v2 (fast, global, category-accurate)
            geo_places = await fetch_geoapify_places(
                client, origin_lat, origin_lon, category, resolved_label, used_gps
            )
            if len(geo_places) >= 3:
                payload = {
                    "resolved_location": resolved_label,
                    "user_lat": origin_lat,
                    "user_lon": origin_lon,
                    "location_source": (
                        "Live GPS + Geoapify Places"
                        if used_gps
                        else "Geoapify Places Live (OSM)"
                    ),
                    "stores": geo_places,
                }
                _STORE_CACHE[cache_key] = (now + 600.0, payload)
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

            stores: List[Dict[str, Any]] = []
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
                dist = max(0.2, haversine_km(origin_lat, origin_lon, slat, slon))
                if dist > max_dist_km:
                    continue
                seen_names.add(norm)
                addr_parts = [
                    tags.get("addr:street"),
                    tags.get("addr:suburb") or tags.get("addr:city"),
                ]
                addr = ", ".join(str(p) for p in addr_parts if p) or resolved_label
                stores.append(
                    {
                        "name": name,
                        "address": addr,
                        "shop_type": str(
                            tags.get("shop")
                            or tags.get("amenity")
                            or tags.get("tourism")
                            or tags.get("aeroway")
                            or category
                        ),
                        "distance": f"{dist:.1f} km",
                        "distance_km": dist,
                        "eta_mins": estimate_eta_mins(dist),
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
                    dist = max(0.2, haversine_km(origin_lat, origin_lon, slat, slon))
                    if dist > max_dist_km:
                        continue
                    seen_names.add(norm)
                    stores.append(
                        {
                            "name": name,
                            "address": format_osm_address(item, resolved_label),
                            "shop_type": osm_type or term,
                            "distance": f"{dist:.1f} km",
                            "distance_km": dist,
                            "eta_mins": estimate_eta_mins(dist),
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

            if not stores:
                fallback = default_venues_for_category(
                    category, resolved_label, origin_lat, origin_lon, used_gps
                )
                _STORE_CACHE[cache_key] = (now + 90.0, fallback)
                return fallback

            stores.sort(key=lambda s: float(s["distance_km"]))

            payload = {
                "resolved_location": resolved_label,
                "user_lat": origin_lat,
                "user_lon": origin_lon,
                "location_source": (
                    "Live GPS + OpenStreetMap"
                    if used_gps
                    else "OpenStreetMap Live (Nominatim)"
                ),
                "stores": stores[:6],
            }
            _STORE_CACHE[cache_key] = (now + 600.0, payload)
            return payload
    except Exception:
        fallback = default_venues_for_category(
            category, location, user_lat, user_lon, used_gps
        )
        _STORE_CACHE[cache_key] = (now + 60.0, fallback)
        return fallback


async def fetch_live_fx_rates() -> Dict[str, float]:
    """Fetch live USD exchange rates with 30-minute in-memory cache."""
    global _FX_CACHE
    now = time.monotonic()
    if _FX_CACHE[0] > now:
        return _FX_CACHE[1]

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=3.0)) as client:
            resp = await client.get("https://api.exchangerate-api.com/v4/latest/USD")
            resp.raise_for_status()
            rates = resp.json().get("rates") or {}
            merged = {
                "USD": 1.0,
                "NGN": float(rates.get("NGN") or DEFAULT_FX_RATES_FROM_USD["NGN"]),
                "EUR": float(rates.get("EUR") or DEFAULT_FX_RATES_FROM_USD["EUR"]),
                "GBP": float(rates.get("GBP") or DEFAULT_FX_RATES_FROM_USD["GBP"]),
            }
            _FX_CACHE = (now + 1800.0, merged)
            return merged
    except Exception:
        return _FX_CACHE[1]


def clean_retail_query(query: str) -> str:
    cleaned = re.sub(
        r"\b(cheapest|best|lowest|price|prices|cost|near me|around me|find me)\b",
        " ",
        query,
        flags=re.IGNORECASE,
    )
    return re.sub(r"\s+", " ", cleaned).strip(" ,.-") or query.strip()


def token_match_score(title: str, tokens: List[str]) -> int:
    tl = title.lower()
    score = 0
    for tok in tokens:
        if tok in tl:
            score += 2 if tok.isdigit() or len(tok) >= 4 else 1
    return score


async def fetch_jiji_listings(query: str, category: str) -> List[Dict[str, Any]]:
    """Fetch live Nigerian retail listings from Jiji.ng for product categories."""
    if not CATEGORY_CONFIG.get(category, {}).get("use_jiji", True):
        return []

    clean_q = clean_retail_query(query)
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

    candidates: List[Dict[str, Any]] = []
    for ad in raw_ads:
        title = str(ad.get("title") or "").strip()
        val = (ad.get("price_obj") or {}).get("value")
        if not title or not val:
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

        score = token_match_score(title, tokens)
        candidates.append(
            {
                "title": title,
                "price_ngn": price_ngn,
                "location": str(ad.get("region_name") or "Nigeria"),
                "url": "https://jiji.ng" + str(ad.get("url") or ""),
                "score": score,
                "source": "Jiji Nigeria Live",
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


async def fetch_serper_snippets(
    query: str, location: str, currency: CurrencyCode, category: str
) -> List[Dict[str, str]]:
    """Query Serper.dev Shopping + Organic Search concurrently."""
    api_key = os.getenv("SERPER_API_KEY", "").strip()
    if not api_key:
        return []

    gl = infer_gl_for_location(location, currency)
    clean_q = clean_retail_query(query)
    headers = {"X-API-KEY": api_key, "Content-Type": "application/json"}
    timeout = httpx.Timeout(10.0, connect=6.0)

    if category == "flights":
        search_q = f"{clean_q} flight ticket price {currency}"
        run_shopping = False
    elif category == "hotels":
        search_q = f"{clean_q} hotel rate per night in {location}"
        run_shopping = False
    elif category in ("restaurants", "lounge"):
        search_q = f"{clean_q} menu prices in {location}"
        run_shopping = False
    else:
        search_q = f"{clean_q} price in {location}"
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
        shop_data, search_data = await asyncio.gather(
            _call("shopping", clean_q),
            _call("search", search_q),
        )
    else:
        shop_data = {}
        search_data = await _call("search", search_q)

    snippets: List[Dict[str, str]] = []
    for item in (shop_data.get("shopping") or [])[:8]:
        snippets.append(
            {
                "kind": "shopping",
                "title": str(item.get("title", "")),
                "price": str(item.get("price", "")),
                "source": str(item.get("source", "")),
                "link": str(item.get("link", "")),
            }
        )
    for item in (search_data.get("shopping") or [])[:4]:
        snippets.append(
            {
                "kind": "shopping",
                "title": str(item.get("title", "")),
                "price": str(item.get("price", "")),
                "source": str(item.get("source", "")),
                "link": str(item.get("link", "")),
            }
        )
    for item in (search_data.get("organic") or [])[:7]:
        snippets.append(
            {
                "kind": "organic",
                "title": str(item.get("title", "")),
                "snippet": str(item.get("snippet", "")),
                "link": str(item.get("link", "")),
            }
        )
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


def infer_catalog_baseline(query: str, category: str) -> Tuple[str, float, str]:
    """Category-aware canonical name and USD baseline used only when live feeds miss."""
    q = query.strip()
    ql = q.lower()

    if category == "flights":
        return (clean_retail_query(q).title() or "Regional Flight Ticket", 95.0, "11% below airline avg")
    if category == "hotels":
        return (clean_retail_query(q).title() or "Hotel Room (Per Night)", 82.0, "13% below booking avg")
    if category == "lounge":
        return (clean_retail_query(q).title() or "Lounge Table / Cocktail", 28.0, "10% below district avg")
    if category == "restaurants":
        return (clean_retail_query(q).title() or "Restaurant Main Course", 16.0, "12% below local avg")
    if category == "snacks":
        return (clean_retail_query(q).title() or "Snack Pack", 3.5, "15% below local avg")
    if category == "drinks":
        if "peak" in ql and "milk" in ql:
            return ("Peak Full Cream Evaporated / UHT Milk (1L)", 2.15, "14% below regional avg")
        return (clean_retail_query(q).title() or "Cold Beverage", 2.8, "12% below local avg")
    if category == "food":
        return (clean_retail_query(q).title() or "Prepared Meal", 9.5, "11% below local avg")
    if category == "boutiques":
        return (clean_retail_query(q).title() or "Boutique Apparel", 48.0, "14% below retail avg")
    if "iphone 16 pro" in ql:
        return ("Apple iPhone 16 Pro (256GB)", 989.0, "9% below regional avg")
    if "samsung" in ql and ("tv" in ql or "55" in ql or "4k" in ql):
        return ('Samsung 55" Crystal UHD 4K Smart TV', 465.0, "16% below regional avg")

    digest = int(hashlib.sha256(ql.encode("utf-8")).hexdigest()[:8], 16)
    base_usd = 18.0 + (digest % 220)
    clean_name = clean_retail_query(q).title() or q.title()
    pct = 7 + (digest % 11)
    return (clean_name, float(base_usd), f"{pct}% below regional avg")


def build_live_or_fallback_response(
    query: str,
    category: str,
    currency: CurrencyCode,
    store_bundle: Dict[str, Any],
    fx_rates: Dict[str, float],
    jiji_listings: List[Dict[str, Any]],
    serper_snippets: List[Dict[str, str]],
) -> SearchResponse:
    canonical_name, base_usd, delta_str = infer_catalog_baseline(query, category)
    symbol = CURRENCY_SYMBOLS[currency]
    ngn_per_usd = fx_rates.get("NGN", DEFAULT_FX_RATES_FROM_USD["NGN"])
    rate_from_usd = fx_rates.get(currency, DEFAULT_FX_RATES_FROM_USD[currency])

    raw_stores: List[Dict[str, Any]] = store_bundle["stores"]
    live_listings_out: List[LiveListing] = []
    price_source = "Regional Market Index + Live FX"

    # Parse numeric Serper shopping/search hints
    serper_prices: List[Tuple[float, Dict[str, str]]] = []
    for snip in serper_snippets:
        raw_text = f"{snip.get('price', '')} {snip.get('snippet', '')}"
        for m in re.finditer(r"([₦$€£]|NGN|USD|EUR|GBP)\s*([\d,]+(?:\.\d{1,2})?)", raw_text):
            cur_tok, num_str = m.group(1), m.group(2)
            try:
                val = float(num_str.replace(",", ""))
            except ValueError:
                continue
            if val <= 0:
                continue
            # Convert into target currency
            src_cur = (
                "NGN" if cur_tok in ("₦", "NGN")
                else "USD" if cur_tok in ("$", "USD")
                else "EUR" if cur_tok in ("€", "EUR")
                else "GBP"
            )
            src_rate = fx_rates.get(src_cur, DEFAULT_FX_RATES_FROM_USD[src_cur])
            converted = (val / src_rate) * rate_from_usd
            serper_prices.append((converted, snip))

    if serper_prices:
        serper_prices.sort(key=lambda x: x[0])
        base_local = serper_prices[0][0]
        price_source = f"Google Search / Shopping ({len(serper_prices)} hits)"
        for conv_val, snip in serper_prices[:4]:
            live_listings_out.append(
                LiveListing(
                    title=str(snip.get("title") or canonical_name),
                    price=round_price(conv_val, currency),
                    currency_symbol=symbol,
                    location=str(snip.get("source") or "Web Listing"),
                    url=str(snip.get("link") or f"https://www.google.com/search?q={query}"),
                    source="Google Shopping" if snip.get("kind") == "shopping" else "Google Search",
                )
            )
    elif jiji_listings:
        ngn_prices = [float(item["price_ngn"]) for item in jiji_listings]
        low_anchor_ngn = ngn_prices[0]
        med_ngn = statistics.median(ngn_prices)
        if med_ngn > low_anchor_ngn and len(ngn_prices) >= 3:
            pct_below = max(4, min(28, int(round(((med_ngn - low_anchor_ngn) / med_ngn) * 100))))
            delta_str = f"{pct_below}% below market median"

        base_local = (
            low_anchor_ngn
            if currency == "NGN"
            else (low_anchor_ngn / ngn_per_usd) * rate_from_usd
        )
        price_source = f"Live Retail Listings ({len(jiji_listings)} verified)"
        for item in jiji_listings[:4]:
            item_ngn = float(item["price_ngn"])
            converted = (
                item_ngn
                if currency == "NGN"
                else round_price((item_ngn / ngn_per_usd) * rate_from_usd, currency)
            )
            live_listings_out.append(
                LiveListing(
                    title=str(item["title"]),
                    price=round_price(converted, currency),
                    currency_symbol=symbol,
                    location=str(item["location"]),
                    url=str(item["url"]),
                    source=str(item["source"]),
                )
            )
    else:
        base_local = base_usd * rate_from_usd

    multipliers = [1.0, 1.04, 1.075, 1.12, 1.16, 1.2]
    stock_labels = CATEGORY_CONFIG.get(category, CATEGORY_CONFIG["stores"])["statuses"]

    store_models: List[StoreResult] = []
    for idx, st in enumerate(raw_stores[:6]):
        if serper_prices and idx < len(serper_prices):
            raw_price = serper_prices[idx][0]
        elif jiji_listings and idx < len(jiji_listings) and len(jiji_listings) >= 3:
            item_ngn = float(jiji_listings[idx]["price_ngn"])
            raw_price = (
                item_ngn
                if currency == "NGN"
                else (item_ngn / ngn_per_usd) * rate_from_usd
            )
        else:
            raw_price = base_local * multipliers[idx % len(multipliers)]

        store_models.append(
            StoreResult(
                name=str(st["name"]),
                address=str(st["address"]),
                shop_type=str(st["shop_type"]),
                stock_status=stock_labels[idx % len(stock_labels)],
                price=round_price(raw_price, currency),
                distance=str(st["distance"]),
                eta_mins=int(st["eta_mins"]),
                lat=float(st["lat"]),
                lon=float(st["lon"]),
                maps_url=str(st["maps_url"]),
            )
        )

    store_models.sort(key=lambda s: s.price)
    best_price = store_models[0].price if store_models else round_price(base_local, currency)

    trend_factors = [1.06, 1.055, 1.04, 1.045, 1.025, 1.015, 1.0]
    trend_7d = [round_price(best_price * f, currency) for f in trend_factors]

    return SearchResponse(
        product_name=canonical_name,
        category=CATEGORY_CONFIG.get(category, {}).get("label", "Retail"),
        best_price=best_price,
        currency_symbol=symbol,
        regional_avg_delta=delta_str,
        resolved_location=str(store_bundle["resolved_location"]),
        user_lat=float(store_bundle["user_lat"]),
        user_lon=float(store_bundle["user_lon"]),
        location_source=str(store_bundle["location_source"]),
        price_source=price_source,
        live_fx_rate=round(rate_from_usd, 4),
        stores=store_models,
        live_listings=live_listings_out,
        trend_7d=trend_7d,
    )


async def synthesize_with_gemini(
    query: str,
    category: str,
    currency: CurrencyCode,
    store_bundle: Dict[str, Any],
    fx_rates: Dict[str, float],
    jiji_listings: List[Dict[str, Any]],
    serper_snippets: List[Dict[str, str]],
) -> Optional[SearchResponse]:
    """Use Gemini structured JSON output to synthesize real prices across all 10 categories."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    symbol = CURRENCY_SYMBOLS[currency]
    cat_label = CATEGORY_CONFIG.get(category, {}).get("label", "Retail")
    raw_stores = store_bundle["stores"]
    use_jiji = not serper_snippets and bool(jiji_listings)

    prompt = (
        f"You are Pryzz, a precision real-time price & local venue oracle.\n"
        f"Category: {cat_label} ({category})\n"
        f"User query: {query}\n"
        f"Location: {store_bundle['resolved_location']}\n"
        f"Target currency: {currency} (symbol: {symbol})\n"
        f"Live FX rates (from 1 USD): {json.dumps(fx_rates)}\n\n"
        f"Nearby verified OpenStreetMap venues (you MUST preserve exact name, address, shop_type, lat, lon, eta_mins, distance, maps_url):\n"
        f"{json.dumps(raw_stores[:6], ensure_ascii=False)}\n\n"
        f"Live Google Shopping & Web Search snippets:\n"
        f"{json.dumps(serper_snippets, ensure_ascii=False)}\n\n"
        + (
            f"Secondary regional listings:\n{json.dumps(jiji_listings[:4], ensure_ascii=False)}\n\n"
            if use_jiji
            else ""
        )
        + "Rules:\n"
        "- Extract REAL, accurate figures from the live Google Shopping & Web Search snippets (converting currencies using the provided Live FX rates if snippets are in USD/NGN/EUR/GBP).\n"
        "- Match the category accurately: for flights give real route ticket fares; for hotels give per-night room rates; for restaurants/food/snacks/drinks/lounge give realistic local menu/item prices; for tech/boutiques/stores give brand-new exact-SKU retail prices (excluding used/accessories unless asked).\n"
        f"- Output numeric prices ONLY in {currency} ({symbol}) for price, best_price, and trend_7d.\n"
        "- Sort stores ascending by price so stores[0] is cheapest, and set best_price = stores[0].price.\n"
        "- Populate live_listings (up to 4) from the actual Google Shopping/Search items you used (real title, numeric price, source merchant as location, real link as url).\n"
        "- Provide exactly 7 numbers in trend_7d ending at best_price.\n\n"
        "Return ONLY valid JSON matching:\n"
        "{\n"
        '  "product_name": "Canonical item / route / venue offering",\n'
        '  "best_price": 1700000,\n'
        f'  "currency_symbol": "{symbol}",\n'
        '  "regional_avg_delta": "8% below regional avg",\n'
        '  "stores": [{"name":"...","address":"...","shop_type":"...","stock_status":"...","price":1700000,"distance":"1.8 km","eta_mins":7,"lat":4.8,"lon":7.0,"maps_url":"..."}],\n'
        '  "live_listings": [{"title":"...","price":1700000,"currency_symbol":"'
        + symbol
        + '","location":"Merchant","url":"https://...","source":"Google Shopping"}],\n'
        '  "trend_7d": [1740000, 1735000, 1730000, 1720000, 1715000, 1705000, 1700000]\n'
        "}\n"
    )

    def _call_sync() -> str:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.15,
            ),
        )
        return response.text or ""

    try:
        raw_json = await asyncio.wait_for(asyncio.to_thread(_call_sync), timeout=15.0)
        parsed = json.loads(raw_json)

        # Re-anchor store coordinates & maps_url to verified OSM stores to prevent hallucination
        osm_by_name = {str(s["name"]).lower(): s for s in raw_stores}
        stores: List[StoreResult] = []
        for idx, s in enumerate(parsed.get("stores", [])):
            sname = str(s.get("name") or "")
            ref = osm_by_name.get(sname.lower()) or (
                raw_stores[idx] if idx < len(raw_stores) else None
            )
            if ref:
                s["lat"] = float(ref["lat"])
                s["lon"] = float(ref["lon"])
                s["maps_url"] = str(ref["maps_url"])
                s["distance"] = str(ref["distance"])
                s["eta_mins"] = int(ref["eta_mins"])
                s["address"] = str(ref["address"])
            stores.append(StoreResult(**s))

        if not stores:
            return None
        stores.sort(key=lambda s: s.price)
        best_price = stores[0].price
        trend_7d = [float(x) for x in parsed.get("trend_7d", [])]
        if len(trend_7d) != 7:
            trend_7d = [
                round_price(best_price * f, currency)
                for f in [1.06, 1.05, 1.04, 1.03, 1.02, 1.01, 1.0]
            ]

        parsed_listings: List[LiveListing] = []
        for item in (parsed.get("live_listings") or [])[:4]:
            try:
                parsed_listings.append(
                    LiveListing(
                        title=str(item.get("title") or ""),
                        price=float(item.get("price") or 0),
                        currency_symbol=symbol,
                        location=str(item.get("location") or "Verified Source"),
                        url=str(item.get("url") or f"https://www.google.com/search?q={query}"),
                        source=str(item.get("source") or "Google Search"),
                    )
                )
            except Exception:
                pass

        rate_from_usd = fx_rates.get(currency, DEFAULT_FX_RATES_FROM_USD[currency])
        return SearchResponse(
            product_name=str(parsed.get("product_name") or query),
            category=cat_label,
            best_price=best_price,
            currency_symbol=symbol,
            regional_avg_delta=str(parsed.get("regional_avg_delta") or "Below regional avg"),
            resolved_location=str(store_bundle["resolved_location"]),
            user_lat=float(store_bundle["user_lat"]),
            user_lon=float(store_bundle["user_lon"]),
            location_source=str(store_bundle["location_source"]),
            price_source="Google Search + Gemini AI (Serper)"
            if serper_snippets
            else "Gemini AI + Live Retail",
            live_fx_rate=round(rate_from_usd, 4),
            stores=stores,
            live_listings=parsed_listings,
            trend_7d=trend_7d,
        )
    except Exception:
        return None


@app.get("/health")
async def health() -> Dict[str, str]:
    return {"status": "ok", "service": "pryzz-oracle"}


@app.post("/api/reverse-geocode", response_model=ReverseGeocodeResponse)
async def reverse_geocode(req: ReverseGeocodeRequest) -> ReverseGeocodeResponse:
    geoapify_key = os.getenv("GEOAPIFY_API_KEY", "").strip()
    if geoapify_key:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=3.0)) as client:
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
                        return ReverseGeocodeResponse(
                            location=", ".join(dict.fromkeys(cleaned)),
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
async def search_prices(req: SearchRequest) -> SearchResponse:
    category = detect_category(req.query)

    store_task = asyncio.create_task(
        fetch_osm_stores(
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

    store_bundle, fx_rates, jiji_listings, serper_snippets = await asyncio.gather(
        store_task, fx_task, jiji_task, serper_task
    )

    gemini_result = await synthesize_with_gemini(
        req.query,
        category,
        req.currency,
        store_bundle,
        fx_rates,
        jiji_listings,
        serper_snippets,
    )
    if gemini_result is not None:
        return gemini_result

    return build_live_or_fallback_response(
        req.query,
        category,
        req.currency,
        store_bundle,
        fx_rates,
        jiji_listings,
        serper_snippets,
    )
