"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AnimatePresence,
  motion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock,
  Coffee,
  Copy,
  Cookie,
  ExternalLink,
  Hotel,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Martini,
  Moon,
  Navigation,
  Plane,
  Radio,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Sun,
  TrendingDown,
  Utensils,
  Zap,
} from "lucide-react";
import TouristClock from "@/components/TouristClock";
import LocalRecommendations from "@/components/LocalRecommendations";

type CurrencyCode = "NGN" | "USD" | "EUR" | "GBP";
type ThemeMode = "dark" | "light";

interface LiveListing {
  title: string;
  price: number;
  currency_symbol: string;
  location: string;
  url: string;
  source: string;
}

interface StoreResult {
  name: string;
  address: string;
  shop_type: string;
  stock_status: string;
  price: number;
  distance: string;
  eta_mins: number;
  lat: number;
  lon: number;
  maps_url: string;
}

interface SearchResponse {
  product_name: string;
  category: string;
  best_price: number;
  currency_symbol: string;
  regional_avg_delta: string;
  resolved_location: string;
  user_lat: number;
  user_lon: number;
  location_source: string;
  price_source: string;
  live_fx_rate: number;
  stores: StoreResult[];
  live_listings: LiveListing[];
  trend_7d: number[];
}

const CURRENCIES: { code: CurrencyCode; symbol: string }[] = [
  { code: "NGN", symbol: "₦" },
  { code: "USD", symbol: "$" },
  { code: "EUR", symbol: "€" },
  { code: "GBP", symbol: "£" },
];

const LOCATION_PRESETS = [
  "GRA, Port Harcourt",
  "Lekki Phase 1, Lagos",
  "Central London, UK",
  "Manhattan, New York",
  "Shibuya, Tokyo",
];

const SUGGESTION_CHIPS = [
  "Cheapest 1L Peak milk near GRA",
  "Apple iPhone 16 Pro 256GB",
  "Samsung 55-inch 4K Smart TV",
];

const EXPLORE_CATEGORIES = [
  { id: "restaurants", label: "Restaurants", query: "Best restaurants dinner menu", icon: Utensils },
  { id: "flights", label: "Flight Tickets", query: "Flight ticket Lagos to Abuja", icon: Plane },
  { id: "food", label: "Food", query: "Jollof rice and grilled chicken meal", icon: Utensils },
  { id: "snacks", label: "Snacks", query: "Pringles chips & meat pie snacks", icon: Cookie },
  { id: "drinks", label: "Drinks", query: "1L Peak milk & bottled drinks", icon: Coffee },
  { id: "tech", label: "Tech Gadgets", query: "Apple iPhone 16 Pro 256GB", icon: Smartphone },
  { id: "hotels", label: "Hotels", query: "Luxury hotel room per night", icon: Hotel },
  { id: "boutiques", label: "Boutiques", query: "Designer sneakers boutique fashion", icon: ShoppingBag },
  { id: "stores", label: "Stores", query: "Supermarket groceries essentials", icon: Store },
  { id: "lounge", label: "Lounge", query: "VIP lounge cocktails & grill", icon: Martini },
];

const BASE_TREND_BY_CURRENCY: Record<CurrencyCode, number[]> = {
  NGN: [1580000, 1565000, 1540000, 1550000, 1510000, 1480000, 1450000],
  USD: [1020, 1010, 995, 1005, 980, 965, 949],
  EUR: [940, 930, 915, 920, 900, 885, 875],
  GBP: [805, 795, 785, 790, 770, 760, 749],
};

const NAV_LINKS = [
  { label: "Live Search", shortLabel: "Search", href: "#live-search" },
  { label: "Store Radar", shortLabel: "Radar", href: "#store-radar" },
  { label: "Price Trends", shortLabel: "Trends", href: "#price-trends" },
  { label: "Smart Savings", shortLabel: "Savings", href: "#savings" },
];

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("pryzz-theme-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("pryzz-theme-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getThemeSnapshot(): ThemeMode {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function getServerThemeSnapshot(): ThemeMode {
  return "dark";
}

function subscribeNoop(): () => void {
  return () => {};
}

function getClientMounted(): boolean {
  return true;
}

function getServerMounted(): boolean {
  return false;
}

function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_SEARCH_URL) {
    return process.env.NEXT_PUBLIC_SEARCH_URL.replace(/\/api\/search\/?$/, "");
  }
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "http://localhost:8000";
}

function buildOsmEmbedUrl(lat: number, lon: number): string {
  const dLat = 0.012;
  const dLon = 0.018;
  const bbox = `${(lon - dLon).toFixed(5)},${(lat - dLat).toFixed(5)},${(lon + dLon).toFixed(5)},${(lat + dLat).toFixed(5)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

function formatPrice(
  value: number,
  symbol: string,
  currency: CurrencyCode
): string {
  const hasDecimals = currency !== "NGN" && value < 100;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(value);
  return `${symbol}${formatted}`;
}

export default function PryzzPage() {
  const mounted = useSyncExternalStore(
    subscribeNoop,
    getClientMounted,
    getServerMounted
  );
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const [currency, setCurrency] = useState<CurrencyCode>("NGN");
  const [location, setLocation] = useState<string>("GRA, Port Harcourt");
  const [customLocation, setCustomLocation] = useState<string>(
    "GRA, Port Harcourt"
  );
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number } | null>(
    null
  );
  const [locatingGps, setLocatingGps] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locationOpen, setLocationOpen] = useState<boolean>(false);

  const [query, setQuery] = useState<string>("");
  const [activeQuery, setActiveQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const [copiedQuote, setCopiedQuote] = useState<boolean>(false);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [showMap, setShowMap] = useState<boolean>(false);
  const [selectedStoreIdx, setSelectedStoreIdx] = useState<number>(0);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLElement | null>(null);
  const requestIdRef = useRef<number>(0);
  const manualLocationChosenRef = useRef<boolean>(false);

  // Scroll choreography
  const { scrollY, scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 240,
    damping: 32,
    restDelta: 0.001,
  });
  const glowY = useTransform(scrollY, [0, 600], [0, 90]);
  const glowOpacity = useTransform(scrollY, [0, 560], [1, 0.35]);

  const toggleTheme = () => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    document.documentElement.classList.toggle("dark", next === "dark");
    try {
      localStorage.setItem("pryzz-theme", next);
    } catch {
      // Storage disabled; ignore
    }
    window.dispatchEvent(new Event("pryzz-theme-change"));
  };

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setLocationOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Auto-detect GPS ASAP on mount without overwriting manual selection
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (cancelled || manualLocationChosenRef.current) return;
        const coords = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        };
        setGpsCoords(coords);

        let resolvedLabel = `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`;
        try {
          const res = await fetch(`${getApiBase()}/api/reverse-geocode`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(coords),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.location) resolvedLabel = data.location;
          }
        } catch {
          // Keep coordinate label if reverse geocode is slow
        }

        if (!cancelled && !manualLocationChosenRef.current) {
          setLocation(resolvedLabel);
          setCustomLocation(resolvedLabel);
        }
      },
      () => {
        // Permission denied or unavailable; keep default location silently
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
    );

    return () => {
      cancelled = true;
    };
  }, []);

  const executeSearch = useCallback(
    async (
      searchQuery: string,
      targetLocation: string,
      targetCurrency: CurrencyCode,
      scrollToResult = false,
      coordsOverride?: { lat: number; lon: number } | null
    ) => {
      const trimmed = searchQuery.trim();
      if (!trimmed) return;

      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      setActiveQuery(trimmed);

      const coords = coordsOverride !== undefined ? coordsOverride : gpsCoords;
      const started = performance.now();
      try {
        const res = await fetch(`${getApiBase()}/api/search`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: trimmed,
            location: targetLocation.trim() || "GRA, Port Harcourt",
            currency: targetCurrency,
            user_lat: coords?.lat ?? null,
            user_lon: coords?.lon ?? null,
            used_gps: Boolean(coords),
          }),
        });

        if (!res.ok) {
          throw new Error(`Price engine returned HTTP ${res.status}`);
        }

        const data: SearchResponse = await res.json();
        const elapsed = Math.max(1, Math.round(performance.now() - started));

        if (reqId === requestIdRef.current) {
          setResult(data);
          setLatencyMs(elapsed);
          setHoveredDayIdx(null);
          setSelectedStoreIdx(0);
          if (scrollToResult && typeof window !== "undefined") {
            setTimeout(() => {
              resultsRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
              });
            }, 120);
          }
        }
      } catch (err) {
        if (reqId === requestIdRef.current) {
          setError(
            err instanceof Error
              ? `${err.message} — ensure the Pryzz backend service is active on port 8000.`
              : "Could not reach the Pryzz price engine on port 8000."
          );
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [gpsCoords]
  );

  const handleUseGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError("GPS geolocation is not supported on this browser.");
      return;
    }
    manualLocationChosenRef.current = true;
    setLocatingGps(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const coords = { lat, lon };
        setGpsCoords(coords);

        let resolvedLabel = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
        try {
          const res = await fetch(`${getApiBase()}/api/reverse-geocode`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(coords),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.location) resolvedLabel = data.location;
          }
        } catch {
          // Keep coordinate label if reverse geocode fails
        }

        setLocation(resolvedLabel);
        setCustomLocation(resolvedLabel);
        setLocatingGps(false);
        setLocationOpen(false);

        const queryToRun = activeQuery || query.trim();
        if (queryToRun) {
          executeSearch(queryToRun, resolvedLabel, currency, false, coords);
        }
      },
      (err) => {
        setLocatingGps(false);
        setGpsError(
          err.code === 1
            ? "Location permission denied. Type your neighborhood or pick a preset."
            : "Could not read GPS signal. Try again or enter your city."
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(query, location, currency, true);
  };

  const handleChipClick = (chip: string) => {
    setQuery(chip);
    executeSearch(chip, location, currency, true);
  };

  const handleRecommendationClick = (recQuery: string) => {
    setQuery(recQuery);
    if (typeof document !== "undefined") {
      document
        .getElementById("live-search")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    executeSearch(recQuery, location, currency, true);
  };

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    if (nextCurrency === currency) return;
    setCurrency(nextCurrency);
    const queryToRun = activeQuery || query.trim();
    if (queryToRun) {
      executeSearch(queryToRun, location, nextCurrency, false);
    }
  };

  const applyLocation = (nextLocation: string) => {
    const clean = nextLocation.trim();
    if (!clean) return;
    manualLocationChosenRef.current = true;
    setGpsCoords(null);
    setGpsError(null);
    setLocation(clean);
    setCustomLocation(clean);
    setLocationOpen(false);
    const queryToRun = activeQuery || query.trim();
    if (queryToRun) {
      executeSearch(queryToRun, clean, currency, false, null);
    }
  };

  const handleCopyQuote = async () => {
    if (!result || result.stores.length === 0) return;
    const best = result.stores[0];
    const text = `Pryzz Verified Quote — ${result.product_name}: ${formatPrice(
      result.best_price,
      result.currency_symbol,
      currency
    )} at ${best.name} (${best.distance} from ${location}) • ${best.maps_url}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuote(true);
      setTimeout(() => setCopiedQuote(false), 2000);
    } catch {
      // Clipboard blocked; ignore silently
    }
  };

  const activeCurrencySymbol =
    CURRENCIES.find((c) => c.code === currency)?.symbol ?? "₦";

  const sparklineData = useMemo(() => {
    const values =
      result?.trend_7d && result.trend_7d.length >= 2
        ? result.trend_7d
        : BASE_TREND_BY_CURRENCY[currency];

    const width = 460;
    const height = 136;
    const padX = 14;
    const padY = 18;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;

    const points = values.map((val, idx) => {
      const x = padX + (idx / (values.length - 1)) * (width - padX * 2);
      const y = height - padY - ((val - min) / span) * (height - padY * 2);
      return { x, y, val, day: `Day ${idx + 1}` };
    });

    const linePath = points
      .map(
        (p, idx) =>
          `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
      )
      .join(" ");

    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(
      1
    )} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;

    const firstVal = values[0];
    const lastVal = values[values.length - 1];
    const pctDelta = ((lastVal - firstVal) / (firstVal || 1)) * 100;

    return {
      width,
      height,
      points,
      linePath,
      areaPath,
      min,
      max,
      lastVal,
      pctDelta,
      symbol: result?.currency_symbol ?? activeCurrencySymbol,
    };
  }, [result, currency, activeCurrencySymbol]);

  const savingsMetrics = useMemo(() => {
    if (!result || result.stores.length < 2) {
      return {
        hasLive: false,
        spreadText:
          currency === "NGN"
            ? "₦24,500"
            : currency === "USD"
              ? "$18.40"
              : currency === "EUR"
                ? "€16.90"
                : "£14.50",
        bestStore: "Cheapest Local Store",
        highestStore: "Highest Nearby Store",
        pctSaved: "14.2%",
      };
    }

    const cheapest = result.stores[0];
    const priciest = result.stores[result.stores.length - 1];
    const spread = Math.max(0, priciest.price - cheapest.price);
    const pct =
      priciest.price > 0
        ? ((spread / priciest.price) * 100).toFixed(1)
        : "0.0";

    return {
      hasLive: true,
      spreadText: formatPrice(spread, result.currency_symbol, currency),
      bestStore: cheapest.name,
      highestStore: priciest.name,
      pctSaved: `${pct}%`,
    };
  }, [result, currency]);

  const glassSurface =
    "bg-white/75 backdrop-blur-2xl border border-slate-900/[0.07] shadow-[0_12px_32px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] dark:bg-white/[0.06] dark:border-transparent dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_16px_32px_rgba(0,0,0,0.4)]";

  const bentoSurface =
    "bg-white border border-slate-900/[0.07] shadow-[0_10px_30px_rgba(15,23,42,0.05)] dark:bg-[#0A0A0B] dark:border-transparent dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]";

  const accentText = "text-[#4D7C0F] dark:text-[#CCFF00]";
  const inspectedPoint =
    hoveredDayIdx !== null
      ? sparklineData.points[hoveredDayIdx]
      : sparklineData.points[sparklineData.points.length - 1];

  if (!mounted) {
    return (
      <div className="min-h-dvh bg-[#F7F8FA] dark:bg-[#000000]" />
    );
  }

  return (
    <div className="relative min-h-dvh bg-[#F7F8FA] text-[#0B0D12] transition-colors duration-300 dark:bg-[#000000] dark:text-white">
      {/* Top Scroll Progress Indicator */}
      <motion.div
        aria-hidden="true"
        style={{ scaleX: smoothProgress }}
        className="fixed inset-x-0 top-0 z-50 h-[2.5px] origin-left bg-[#CCFF00]"
      />

      {/* Ambient Diffused Hero Lighting (parallax scroll depth) */}
      <motion.div
        aria-hidden="true"
        style={{ y: glowY, opacity: glowOpacity }}
        className="pointer-events-none absolute inset-x-0 top-0 h-[760px] overflow-hidden"
      >
        <div
          className="mx-auto hidden h-[680px] w-full max-w-[1140px] -translate-y-24 rounded-full dark:block"
          style={{
            background:
              "radial-gradient(ellipse 68% 58% at 50% 34%, rgba(74, 20, 140, 0.56) 0%, rgba(24, 3, 48, 0.42) 45%, rgba(0, 0, 0, 0) 78%)",
          }}
        />
        <div
          className="mx-auto block h-[640px] w-full max-w-[1140px] -translate-y-20 rounded-full dark:hidden"
          style={{
            background:
              "radial-gradient(ellipse 68% 56% at 50% 34%, rgba(124, 58, 237, 0.16) 0%, rgba(196, 181, 253, 0.12) 45%, rgba(247, 248, 250, 0) 78%)",
          }}
        />
      </motion.div>

      {/* 1. Responsive Global Navigation Bar */}
      <header className="sticky top-0 z-40 w-full border-b border-slate-900/[0.06] bg-[#F7F8FA]/85 backdrop-blur-xl transition-colors duration-300 dark:border-white/[0.07] dark:bg-[#000000]/80">
        <nav className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-3 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:py-3">
          {/* Left: Pryzz Brand */}
          <a
            href="#live-search"
            className="flex min-h-[44px] items-center gap-2 rounded-full px-2 py-1 transition-opacity hover:opacity-90"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#CCFF00] shadow-[0_0_12px_#CCFF00]" />
            <span className="font-display text-lg font-bold tracking-tight sm:text-xl">
              Pryzz
            </span>
          </a>

          {/* Center: Desktop Frosted Nav Pill */}
          <div
            className={`hidden lg:flex items-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-white/75 ${glassSurface}`}
          >
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full px-3.5 py-1.5 transition-colors hover:bg-slate-900/[0.06] hover:text-[#0B0D12] dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </div>

          {/* Right: Theme Toggle + Currency Switcher */}
          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={toggleTheme}
              aria-label={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              title={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              className={`flex h-11 w-11 items-center justify-center rounded-full text-slate-700 transition-colors hover:text-[#0B0D12] dark:text-white/80 dark:hover:text-white ${glassSurface}`}
            >
              <AnimatePresence mode="wait" initial={false}>
                {theme === "dark" ? (
                  <motion.span
                    key="sun"
                    initial={{ opacity: 0, rotate: -45, scale: 0.8 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 45, scale: 0.8 }}
                    transition={{ duration: 0.2, ease: EASE_OUT }}
                  >
                    <Sun className="h-4 w-4 text-[#CCFF00]" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="moon"
                    initial={{ opacity: 0, rotate: 45, scale: 0.8 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: -45, scale: 0.8 }}
                    transition={{ duration: 0.2, ease: EASE_OUT }}
                  >
                    <Moon className="h-4 w-4 text-[#0B0D12]" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>

            <div
              className={`flex items-center gap-0.5 rounded-full p-1 ${glassSurface}`}
              role="group"
              aria-label="Select currency"
            >
              {CURRENCIES.map((c) => {
                const isActive = currency === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => handleCurrencyChange(c.code)}
                    className={`relative min-h-[36px] rounded-full px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors sm:px-3 sm:text-xs ${
                      isActive
                        ? "text-[#0B0D12]"
                        : "text-slate-600 hover:text-[#0B0D12] dark:text-white/70 dark:hover:text-white"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="currency-active-pill"
                        transition={{ duration: 0.32, ease: EASE_OUT }}
                        className="absolute inset-0 rounded-full bg-[#CCFF00]"
                      />
                    )}
                    <span className="relative z-10">
                      <span className="hidden sm:inline">{c.code} </span>
                      {c.symbol}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      </header>

      {/* Mobile / Tablet Quick-Jump Bar (non-sticky so header stays slim) */}
      <div className="relative z-20 mx-auto mt-3 flex max-w-6xl justify-center px-3 lg:hidden">
        <div
          className={`flex max-w-full items-center gap-1 overflow-x-auto rounded-full px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-white/75 ${glassSurface}`}
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="shrink-0 rounded-full px-3 py-1.5 transition-colors hover:bg-slate-900/[0.06] hover:text-[#0B0D12] dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              {item.shortLabel}
            </a>
          ))}
        </div>
      </div>

      <main className="relative z-10 mx-auto max-w-6xl px-4 pt-8 pb-[max(5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-14">
        {/* 2. Hero Section & Interactive Search Capsule */}
        <section id="live-search" className="scroll-mt-32">
          {/* 4 Floating Glass Micro-Cards */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: EASE_OUT }}
            className="mx-auto mb-8 grid max-w-4xl grid-cols-2 gap-2.5 sm:mb-10 sm:gap-3 lg:grid-cols-4"
          >
            <div
              className={`rounded-2xl px-3.5 py-3 transition-transform duration-300 hover:-translate-y-0.5 sm:px-4 ${glassSurface}`}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-white/55 sm:text-[11px]">
                <TrendingDown className={`h-3.5 w-3.5 ${accentText}`} />
                <span>Trend Analytics</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {result?.regional_avg_delta ?? "-14.2% Regional Avg"}
              </p>
            </div>

            <div
              className={`rounded-2xl px-3.5 py-3 transition-transform duration-300 hover:-translate-y-0.5 sm:px-4 ${glassSurface}`}
            >
              <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-white/55 sm:text-[11px]">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#CCFF00] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#CCFF00]" />
                </span>
                <span>Live Oracle</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {latencyMs !== null
                  ? `Latency: ${latencyMs}ms`
                  : "Latency: Ready"}
              </p>
            </div>

            <div
              className={`rounded-2xl px-3.5 py-3 transition-transform duration-300 hover:-translate-y-0.5 sm:px-4 ${glassSurface}`}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-white/55 sm:text-[11px]">
                <Radio className="h-3.5 w-3.5 text-slate-500 dark:text-white/75" />
                <span>Retail Matrix</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                Local + Online Sync
              </p>
            </div>

            <div
              className={`rounded-2xl px-3.5 py-3 transition-transform duration-300 hover:-translate-y-0.5 sm:px-4 ${glassSurface}`}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-white/55 sm:text-[11px]">
                <MapPin className={`h-3.5 w-3.5 ${accentText}`} />
                <span>Store Routing</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {location}
              </p>
            </div>
          </motion.div>

          {/* Hero Headline & Subtitle */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: EASE_OUT }}
            className="mx-auto max-w-4xl text-center"
          >
            <h1 className="font-display text-[2.45rem] font-bold tracking-[-0.035em] leading-[1.02] sm:text-6xl md:text-[72px]">
              Know the{" "}
              <span className="inline-block rounded-2xl bg-[#CCFF00] px-3 py-0.5 text-[#0B0D12] dark:bg-transparent dark:p-0 dark:text-[#CCFF00]">
                Price.
              </span>
              <br />
              Nail the Place.
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-white/65 sm:mt-6 sm:text-base">
              Don&apos;t guess. Pryzz scans live retail listings, maps nearby
              OpenStreetMap stores, and routes you to the lowest price in under
              20 seconds.
            </p>
          </motion.div>

          {/* 3 Zero-State Suggestion Chips */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, delay: 0.06, ease: EASE_OUT }}
            className="mx-auto mt-7 flex max-w-3xl flex-wrap items-center justify-center gap-2 sm:mt-8 sm:gap-2.5"
          >
            {SUGGESTION_CHIPS.map((chip) => (
              <motion.button
                key={chip}
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => handleChipClick(chip)}
                className={`group flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-slate-700 transition-all duration-200 hover:-translate-y-0.5 hover:text-[#0B0D12] dark:text-white/80 dark:hover:bg-white/[0.11] dark:hover:text-white sm:px-4 ${glassSurface}`}
              >
                <Sparkles className={`h-3.5 w-3.5 shrink-0 ${accentText}`} />
                <span>{chip}</span>
              </motion.button>
            ))}
          </motion.div>

          {/* Frosted Search Capsule */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1, ease: EASE_OUT }}
            className="relative z-30 mx-auto mt-6 max-w-4xl"
          >
            <form
              onSubmit={handleFormSubmit}
              className={`relative flex flex-col gap-2 rounded-3xl p-2 sm:flex-row sm:items-center sm:rounded-full ${glassSurface}`}
            >
              {/* Left: Interactive Location Popover */}
              <div ref={popoverRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setLocationOpen((prev) => !prev)}
                  className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-2xl bg-slate-900/[0.05] px-4 py-2.5 text-left text-xs font-medium transition-colors hover:bg-slate-900/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.1] sm:w-auto sm:max-w-[225px] sm:rounded-full"
                >
                  <span className="flex items-center gap-2 truncate">
                    {gpsCoords ? (
                      <LocateFixed className={`h-4 w-4 shrink-0 ${accentText}`} />
                    ) : (
                      <MapPin className={`h-4 w-4 shrink-0 ${accentText}`} />
                    )}
                    <span className="truncate">{location}</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform dark:text-white/50 ${
                      locationOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {locationOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                      className="absolute left-0 top-full z-50 mt-3 w-[calc(100vw-2rem)] max-w-[340px] rounded-2xl border border-slate-900/[0.08] bg-white/95 p-4 backdrop-blur-2xl shadow-[0_20px_48px_rgba(15,23,42,0.16)] dark:border-transparent dark:bg-[#0D0D10]/95 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_20px_40px_rgba(0,0,0,0.75)] sm:w-80"
                    >
                      <button
                        type="button"
                        onClick={handleUseGps}
                        disabled={locatingGps}
                        className="mb-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#CCFF00] px-3 py-2 font-mono text-xs font-bold text-[#0B0D12] transition-all hover:brightness-105 disabled:opacity-60"
                      >
                        {locatingGps ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Detecting GPS...</span>
                          </>
                        ) : (
                          <>
                            <LocateFixed className="h-3.5 w-3.5" />
                            <span>
                              {gpsCoords ? "GPS Locked — Refresh" : "Use My Live GPS"}
                            </span>
                          </>
                        )}
                      </button>

                      {gpsError && (
                        <p className="mb-3 rounded-xl bg-red-500/10 px-3 py-2 font-mono text-[11px] text-red-600 dark:text-red-300">
                          {gpsError}
                        </p>
                      )}

                      <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-white/50">
                        Target Neighborhood / City
                      </p>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={customLocation}
                          onChange={(e) => setCustomLocation(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              applyLocation(customLocation);
                            }
                          }}
                          placeholder="e.g. Victoria Island, Lagos"
                          className="min-h-[42px] w-full rounded-xl bg-slate-900/[0.05] px-3 py-2 text-base text-[#0B0D12] placeholder-slate-400 outline-none focus:bg-slate-900/[0.08] dark:bg-white/[0.06] dark:text-white dark:placeholder-white/40 dark:focus:bg-white/[0.1] sm:text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => applyLocation(customLocation)}
                          className="min-h-[42px] shrink-0 rounded-xl bg-[#CCFF00] px-3.5 py-2 font-mono text-xs font-bold text-[#0B0D12] transition-opacity hover:opacity-90"
                        >
                          Set
                        </button>
                      </div>

                      <p className="mt-4 font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-white/50">
                        Quick Presets
                      </p>
                      <div className="mt-2 flex flex-col gap-1">
                        {LOCATION_PRESETS.map((preset) => {
                          const selected = preset === location;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => applyLocation(preset)}
                              className={`flex min-h-[40px] items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                                selected
                                  ? "bg-[#CCFF00]/25 font-semibold text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]"
                                  : "text-slate-700 hover:bg-slate-900/[0.05] dark:text-white/75 dark:hover:bg-white/[0.07] dark:hover:text-white"
                              }`}
                            >
                              <span>{preset}</span>
                              {selected && <Check className="h-3.5 w-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Center: Search Input (16px on mobile to prevent iOS Safari zoom) */}
              <div className="flex min-h-[46px] flex-1 items-center gap-2.5 px-3">
                <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/40" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search any product (e.g. iPhone 16 Pro)..."
                  className="w-full bg-transparent py-2 text-base text-[#0B0D12] placeholder-slate-400 outline-none dark:text-white dark:placeholder-white/40 sm:text-sm"
                />
              </div>

              {/* Right: Electric Lime Submit CTA */}
              <motion.button
                type="submit"
                whileTap={{ scale: 0.98 }}
                disabled={loading || !query.trim()}
                className="flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#CCFF00] px-6 py-3 font-mono text-xs font-bold uppercase tracking-wide text-[#0B0D12] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:rounded-full"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Scanning</span>
                  </>
                ) : (
                  <>
                    <span>Find Price</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </motion.button>
            </form>

            {/* 10-Category Quick Explorer Strip */}
            <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:justify-center">
              {EXPLORE_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const isActive =
                  activeQuery.toLowerCase() === cat.query.toLowerCase();
                return (
                  <motion.button
                    key={cat.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => handleChipClick(cat.query)}
                    className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-[11px] font-medium transition-all ${
                      isActive
                        ? "bg-[#CCFF00] font-bold text-[#0B0D12]"
                        : "border border-slate-900/[0.07] bg-white/70 text-slate-700 hover:border-[#4D7C0F]/40 hover:text-[#0B0D12] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/75 dark:hover:bg-white/[0.09] dark:hover:text-white"
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? "text-[#0B0D12]" : accentText
                      }`}
                    />
                    <span>{cat.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>

          {/* Error Banner */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3, ease: EASE_OUT }}
                className="mx-auto mt-5 max-w-4xl rounded-2xl border border-red-500/20 bg-red-500/10 px-5 py-3.5 font-mono text-xs text-red-700 dark:border-transparent dark:text-red-300 dark:shadow-[inset_0_1px_0_rgba(248,113,113,0.25)]"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* 3. State-Driven Pryzz Result Card */}
          <AnimatePresence mode="wait">
            {result && (
              <motion.section
                ref={resultsRef}
                key={`${result.product_name}-${currency}-${location}`}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.38, ease: EASE_OUT }}
                className={`mx-auto mt-8 max-w-4xl rounded-3xl p-5 sm:p-8 ${glassSurface}`}
              >
                {/* Header */}
                <div className="flex flex-col justify-between gap-5 border-b border-slate-900/[0.08] pb-6 dark:border-white/[0.08] sm:flex-row sm:items-end">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CCFF00] px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#0B0D12] dark:bg-[#CCFF00]" />
                        Cheapest Verified
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-white/55">
                        {result.resolved_location || location}
                        {latencyMs !== null ? ` · ${latencyMs}ms` : ""}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-white/50">
                      <span className="rounded-md bg-[#CCFF00]/20 px-2 py-0.5 font-semibold text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]">
                        {result.category}
                      </span>
                      <span className="rounded-md bg-slate-900/[0.05] px-2 py-0.5 dark:bg-white/[0.06]">
                        {result.location_source}
                      </span>
                      <span className="rounded-md bg-slate-900/[0.05] px-2 py-0.5 dark:bg-white/[0.06]">
                        {result.price_source}
                      </span>
                    </div>

                    <h2 className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                      {result.product_name}
                    </h2>
                  </div>

                  <div className="shrink-0 sm:text-right">
                    <div className="font-mono text-4xl font-bold tracking-tight sm:text-5xl">
                      {formatPrice(
                        result.best_price,
                        result.currency_symbol,
                        currency
                      )}
                    </div>
                    <p
                      className={`mt-1.5 whitespace-nowrap font-mono text-xs font-semibold ${accentText}`}
                    >
                      {result.regional_avg_delta}
                    </p>
                  </div>
                </div>

                {/* Mobile Store Cards (< 640px) */}
                <div className="mt-5 flex flex-col gap-3 sm:hidden">
                  {result.stores.map((store, idx) => {
                    const isBest = idx === 0;
                    return (
                      <motion.div
                        key={`mobile-${store.name}-${idx}`}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.32,
                          delay: idx * 0.05,
                          ease: EASE_OUT,
                        }}
                        className={`rounded-2xl p-4 ${
                          isBest
                            ? "border border-[#4D7C0F]/30 bg-slate-900/[0.03] dark:border-[#CCFF00]/30 dark:bg-white/[0.04]"
                            : "bg-slate-900/[0.02] dark:bg-[#0A0A0B]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold">
                                {store.name}
                              </span>
                              {isBest && (
                                <span className="shrink-0 rounded-md bg-[#CCFF00] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#0B0D12]">
                                  BEST
                                </span>
                              )}
                            </div>
                            <div className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-white/45">
                              {store.address}
                            </div>
                            <div className="mt-1.5 flex items-center gap-2 font-mono text-xs text-slate-500 dark:text-white/60">
                              <span>{store.distance}</span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" />~{store.eta_mins}m
                              </span>
                              <span>•</span>
                              <span
                                className={
                                  store.stock_status
                                    .toLowerCase()
                                    .includes("low")
                                    ? "text-amber-600 dark:text-amber-300"
                                    : "text-emerald-700 dark:text-emerald-300"
                                }
                              >
                                {store.stock_status}
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="font-mono text-base font-bold">
                              {formatPrice(
                                store.price,
                                result.currency_symbol,
                                currency
                              )}
                            </div>
                          </div>
                        </div>

                        <a
                          href={store.maps_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900/[0.06] font-mono text-xs font-semibold transition-colors hover:bg-[#CCFF00] hover:text-[#0B0D12] dark:bg-white/[0.08]"
                        >
                          <span>Route via Maps</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Desktop Store Comparison Matrix (>= 640px) */}
                <div className="mt-6 hidden overflow-hidden rounded-2xl border border-slate-900/[0.07] bg-slate-50/90 dark:border-transparent dark:bg-[#0A0A0B] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] sm:block">
                  <div className="grid grid-cols-12 items-center gap-2 border-b border-slate-900/[0.06] px-5 py-3 font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/[0.06] dark:text-white/45">
                    <div className="col-span-5">Local Store</div>
                    <div className="col-span-2">Distance</div>
                    <div className="col-span-2">Stock</div>
                    <div className="col-span-2 text-right">Price</div>
                    <div className="col-span-1 text-right">Route</div>
                  </div>

                  <div className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.05]">
                    {result.stores.map((store, idx) => {
                      const isBest = idx === 0;
                      return (
                        <motion.div
                          key={`${store.name}-${idx}`}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.35,
                            delay: idx * 0.05,
                            ease: EASE_OUT,
                          }}
                          className={`grid grid-cols-12 items-center gap-2 px-5 py-3.5 text-sm transition-colors hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.03] ${
                            isBest
                              ? "bg-[#CCFF00]/[0.08] dark:bg-white/[0.02]"
                              : ""
                          }`}
                        >
                          <div className="col-span-5 flex min-w-0 items-center gap-2.5">
                            <Store className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/40" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium">
                                  {store.name}
                                </span>
                                {isBest && (
                                  <span className="shrink-0 rounded-md bg-[#CCFF00] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#0B0D12]">
                                    BEST
                                  </span>
                                )}
                              </div>
                              <p className="truncate font-mono text-[11px] text-slate-400 dark:text-white/45">
                                {store.address}
                              </p>
                            </div>
                          </div>

                          <div className="col-span-2 font-mono text-xs text-slate-600 dark:text-white/65">
                            <div>{store.distance}</div>
                            <div className="text-[10px] text-slate-400 dark:text-white/40">
                              ~{store.eta_mins} min drive
                            </div>
                          </div>

                          <div className="col-span-2">
                            <span
                              className={`font-mono text-xs ${
                                store.stock_status.toLowerCase().includes("low")
                                  ? "text-amber-600 dark:text-amber-300"
                                  : "text-emerald-700 dark:text-emerald-300"
                              }`}
                            >
                              {store.stock_status}
                            </span>
                          </div>

                          <div className="col-span-2 text-right font-mono text-sm font-semibold">
                            {formatPrice(
                              store.price,
                              result.currency_symbol,
                              currency
                            )}
                          </div>

                          <div className="col-span-1 text-right">
                            <a
                              href={store.maps_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900/[0.06] px-2.5 py-1.5 font-mono text-xs font-medium transition-colors hover:bg-[#CCFF00] hover:text-[#0B0D12] dark:bg-white/[0.07]"
                            >
                              <span>Go</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>

                {/* Action Bar */}
                {result.stores[0] && (
                  <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                      <motion.a
                        whileTap={{ scale: 0.98 }}
                        href={result.stores[0].maps_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#CCFF00] px-6 py-3 font-mono text-xs font-bold uppercase tracking-wide text-[#0B0D12] transition-all hover:brightness-105"
                      >
                        <Navigation className="h-4 w-4" />
                        <span>Navigate to {result.stores[0].name}</span>
                      </motion.a>

                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setShowMap((prev) => !prev)}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-slate-900/[0.06] px-5 py-3 font-mono text-xs font-medium transition-colors hover:bg-slate-900/[0.11] dark:bg-white/[0.07] dark:text-white/90 dark:hover:bg-white/[0.12]"
                      >
                        <MapIcon className="h-4 w-4" />
                        <span>{showMap ? "Hide Live Map" : "Live Store Map"}</span>
                      </motion.button>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={handleCopyQuote}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-slate-900/[0.06] px-5 py-3 font-mono text-xs font-medium transition-colors hover:bg-slate-900/[0.11] dark:bg-white/[0.07] dark:text-white/90 dark:hover:bg-white/[0.12]"
                    >
                      {copiedQuote ? (
                        <>
                          <Check className={`h-4 w-4 ${accentText}`} />
                          <span>Quote Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          <span>Copy Shareable Quote</span>
                        </>
                      )}
                    </motion.button>
                  </div>
                )}

                {/* Expandable Live OpenStreetMap Pin Preview */}
                <AnimatePresence>
                  {showMap && result.stores[selectedStoreIdx] && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.3, ease: EASE_OUT }}
                      className="mt-5 overflow-hidden rounded-2xl border border-slate-900/[0.08] bg-slate-100/80 p-3 dark:border-white/[0.08] dark:bg-black/60"
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-1.5">
                        {result.stores.map((st, idx) => (
                          <button
                            key={`pin-${st.name}-${idx}`}
                            type="button"
                            onClick={() => setSelectedStoreIdx(idx)}
                            className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                              selectedStoreIdx === idx
                                ? "bg-[#CCFF00] font-bold text-[#0B0D12]"
                                : "bg-slate-900/[0.06] text-slate-700 hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:text-white/75"
                            }`}
                          >
                            {st.name} ({st.distance})
                          </button>
                        ))}
                      </div>

                      <div className="overflow-hidden rounded-xl border border-slate-900/[0.08] dark:border-white/[0.08]">
                        <iframe
                          title={`Map pin for ${result.stores[selectedStoreIdx].name}`}
                          src={buildOsmEmbedUrl(
                            result.stores[selectedStoreIdx].lat,
                            result.stores[selectedStoreIdx].lon
                          )}
                          className="h-64 w-full sm:h-72"
                          loading="lazy"
                        />
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600 dark:text-white/60">
                        <span>
                          GPS: {result.stores[selectedStoreIdx].lat.toFixed(5)},{" "}
                          {result.stores[selectedStoreIdx].lon.toFixed(5)} ·{" "}
                          {result.stores[selectedStoreIdx].address}
                        </span>
                        <a
                          href={result.stores[selectedStoreIdx].maps_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline ${accentText}`}
                        >
                          <span>Start Turn-by-Turn Navigation</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Verified Live Retail Listings Referenced */}
                {result.live_listings && result.live_listings.length > 0 && (
                  <div className="mt-6 border-t border-slate-900/[0.07] pt-5 dark:border-white/[0.07]">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-white/45">
                      Live Market Listings Verified ({result.live_listings.length})
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {result.live_listings.map((item, idx) => (
                        <a
                          key={`${item.url}-${idx}`}
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/[0.06] bg-slate-50/80 px-3.5 py-2.5 transition-colors hover:border-[#4D7C0F]/40 dark:border-white/[0.06] dark:bg-black/50 dark:hover:border-[#CCFF00]/40"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium">
                              {item.title}
                            </p>
                            <p className="truncate font-mono text-[10px] text-slate-500 dark:text-white/45">
                              {item.location} · {item.source}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 font-mono text-xs font-bold">
                            <span>
                              {formatPrice(
                                item.price,
                                item.currency_symbol,
                                currency
                              )}
                            </span>
                            <ExternalLink className="h-3 w-3 text-slate-400" />
                          </div>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </motion.section>
            )}
          </AnimatePresence>
        </section>

        {/* 4. 3-Module Bento Grid (Consumer & Hackathon-Judge Focused) */}
        <section className="mx-auto mt-16 grid max-w-5xl grid-cols-1 gap-5 sm:mt-20 md:grid-cols-2">
          {/* Bento 1 (Full Width): 01 / Hyperlocal Store Radar */}
          <motion.div
            id="store-radar"
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.42, ease: EASE_OUT }}
            className={`scroll-mt-32 rounded-3xl p-6 sm:p-8 md:col-span-2 ${bentoSurface}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p
                  className={`font-mono text-xs font-semibold uppercase tracking-widest ${accentText}`}
                >
                  01 / Hyperlocal Store Radar
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                  Zero-Paywall Local Store Intelligence
                </h2>
              </div>
              <span className="rounded-full bg-slate-900/[0.05] px-3.5 py-1.5 font-mono text-xs text-slate-600 dark:bg-white/[0.06] dark:text-white/70">
                10km Search Radius · {location}
              </span>
            </div>

            <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                {
                  step: "STEP 01",
                  title: "Neighborhood Lock",
                  detail:
                    "Pinpoints your street or district coordinates instantly without commercial map tracking.",
                },
                {
                  step: "STEP 02",
                  title: "10km Live Store Sweep",
                  detail:
                    "Discovers nearby supermarkets, tech hubs, and malls with exact Haversine distances.",
                },
                {
                  step: "STEP 03",
                  title: "Cheapest Verified Route",
                  detail:
                    "Ranks real retail listings side-by-side and builds one-tap turn-by-turn directions.",
                },
              ].map((node, idx) => (
                <motion.div
                  key={node.step}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{
                    duration: 0.35,
                    delay: idx * 0.07,
                    ease: EASE_OUT,
                  }}
                  className="relative rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-5 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-[11px] font-semibold ${accentText}`}
                    >
                      {node.step}
                    </span>
                    {idx < 2 && (
                      <ArrowRight className="hidden h-4 w-4 text-slate-400 dark:text-white/30 md:block" />
                    )}
                  </div>
                  <h3 className="mt-2.5 text-base font-semibold">
                    {node.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-white/60">
                    {node.detail}
                  </p>
                </motion.div>
              ))}
            </div>
          </motion.div>

          {/* Bento 2 (Half Width): 02 / Historical Volatility */}
          <motion.div
            id="price-trends"
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.42, ease: EASE_OUT }}
            className={`scroll-mt-32 rounded-3xl p-6 sm:p-8 ${bentoSurface}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p
                  className={`font-mono text-xs font-semibold uppercase tracking-widest ${accentText}`}
                >
                  02 / Historical Volatility
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
                  7-Day Price Trajectory
                </h2>
              </div>
              <span className="rounded-full bg-[#CCFF00] px-3 py-1 font-mono text-xs font-bold text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]">
                {sparklineData.pctDelta <= 0 ? "" : "+"}
                {sparklineData.pctDelta.toFixed(1)}% 7d
              </span>
            </div>

            <p className="mt-2 text-xs text-slate-600 dark:text-white/60">
              {result
                ? `Live trajectory for ${result.product_name} — tap or hover any node.`
                : "Baseline regional index — search an item to inspect live 7-day movement."}
            </p>

            {/* Interactive 7-day SVG Sparkline */}
            <div className="mt-6 rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-4 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <div className="mb-2 flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-500 dark:text-white/50">
                  {inspectedPoint.day}
                </span>
                <span className="font-bold">
                  {formatPrice(
                    inspectedPoint.val,
                    sparklineData.symbol,
                    currency
                  )}
                </span>
              </div>

              <svg
                viewBox={`0 0 ${sparklineData.width} ${sparklineData.height}`}
                className="h-36 w-full overflow-visible"
                role="img"
                aria-label="7-day price sparkline"
              >
                <defs>
                  <linearGradient
                    id="pryzz-spark-fill"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor={theme === "dark" ? "#CCFF00" : "#65A30D"}
                      stopOpacity="0.28"
                    />
                    <stop
                      offset="100%"
                      stopColor={theme === "dark" ? "#CCFF00" : "#65A30D"}
                      stopOpacity="0"
                    />
                  </linearGradient>
                </defs>

                <path d={sparklineData.areaPath} fill="url(#pryzz-spark-fill)" />

                <motion.path
                  key={`${sparklineData.linePath}-${currency}-${theme}`}
                  d={sparklineData.linePath}
                  fill="none"
                  stroke={theme === "dark" ? "#CCFF00" : "#4D7C0F"}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.75, ease: EASE_OUT }}
                />

                {sparklineData.points.map((pt, i) => {
                  const isSelected =
                    hoveredDayIdx === i ||
                    (hoveredDayIdx === null &&
                      i === sparklineData.points.length - 1);
                  return (
                    <g
                      key={i}
                      onMouseEnter={() => setHoveredDayIdx(i)}
                      onMouseLeave={() => setHoveredDayIdx(null)}
                      onClick={() => setHoveredDayIdx(i)}
                      className="cursor-pointer"
                    >
                      <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected ? 5 : 2.8}
                        fill={
                          isSelected
                            ? theme === "dark"
                              ? "#CCFF00"
                              : "#4D7C0F"
                            : theme === "dark"
                              ? "#ffffff"
                              : "#475569"
                        }
                        fillOpacity={isSelected ? 1 : 0.65}
                      />
                    </g>
                  );
                })}
              </svg>

              <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-slate-500 dark:text-white/55">
                <span>
                  7d High:{" "}
                  {formatPrice(sparklineData.max, sparklineData.symbol, currency)}
                </span>
                <span>
                  Current:{" "}
                  <strong className="text-[#0B0D12] dark:text-white">
                    {formatPrice(
                      sparklineData.lastVal,
                      sparklineData.symbol,
                      currency
                    )}
                  </strong>
                </span>
              </div>
            </div>
          </motion.div>

          {/* Bento 3 (Half Width): 03 / Instant Savings & Route Guard */}
          <motion.div
            id="savings"
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.42, delay: 0.06, ease: EASE_OUT }}
            className={`scroll-mt-32 flex flex-col justify-between rounded-3xl p-6 sm:p-8 ${bentoSurface}`}
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className={`font-mono text-xs font-semibold uppercase tracking-widest ${accentText}`}
                  >
                    03 / Instant Savings Guard
                  </p>
                  <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
                    Arbitrage &amp; Walk-In Edge
                  </h2>
                </div>
                <ShieldCheck className={`h-5 w-5 shrink-0 ${accentText}`} />
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-white/60">
                {savingsMetrics.hasLive
                  ? `Choosing ${savingsMetrics.bestStore} over ${savingsMetrics.highestStore} keeps instant cash in your pocket.`
                  : "Real-time neighborhood spread detection prevents overpaying at convenience markups."}
              </p>

              <div className="mt-6 rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-5 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-white/50">
                    {savingsMetrics.hasLive
                      ? "Verified Trip Savings"
                      : "Avg. Local Price Spread"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#CCFF00] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0B0D12]">
                    <Zap className="h-3 w-3" />
                    {savingsMetrics.pctSaved} edge
                  </span>
                </div>

                <div className="mt-3 font-mono text-3xl font-bold tracking-tight sm:text-4xl">
                  {savingsMetrics.spreadText}
                </div>

                <p className="mt-2 truncate font-mono text-xs text-slate-500 dark:text-white/55">
                  {savingsMetrics.hasLive
                    ? `Best outlet: ${savingsMetrics.bestStore}`
                    : `Active scan zone: ${location}`}
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-[11px] text-slate-500 dark:text-white/45">
                100% Free Utility · Zero Subscriptions
              </span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => handleChipClick("Apple iPhone 16 Pro 256GB")}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-slate-900/[0.06] px-4 py-2 font-mono text-xs font-semibold transition-colors hover:bg-[#CCFF00] hover:text-[#0B0D12] dark:bg-white/[0.08]"
              >
                <span>Benchmark Electronics</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </motion.button>
            </div>
          </motion.div>
        </section>

        {/* 5. Tourist World Clock & Local Recommendations */}
        <TouristClock activeLocation={location} />
        <LocalRecommendations
          activeLocation={location}
          onSelectQuery={handleRecommendationClick}
        />
      </main>
    </div>
  );
}
