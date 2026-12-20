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
  Check,
  ChevronDown,
  Coffee,
  Cookie,
  Hotel,
  Loader2,
  LocateFixed,
  MapPin,
  Martini,
  Moon,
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
import LocalRecommendations from "@/components/LocalRecommendations";
import PriceChartCard from "@/components/PriceChartCard";
import SearchResultsCard from "@/components/SearchResultsCard";
import TouristClock from "@/components/TouristClock";
import {
  CurrencyCode,
  formatPrice,
  PriceObservationPoint,
  SearchResponse,
  ThemeMode,
} from "@/lib/types";
import { mergeAndPersistObservations } from "@/lib/history";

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
  { id: "food", label: "Food", query: "Jollof rice and grilled chicken", icon: Utensils },
  { id: "snacks", label: "Snacks", query: "Pringles Original chips", icon: Cookie },
  { id: "drinks", label: "Drinks", query: "Peak Milk 1L", icon: Coffee },
  { id: "tech", label: "Tech Gadgets", query: "Apple iPhone 16 Pro 256GB", icon: Smartphone },
  { id: "hotels", label: "Hotels", query: "Luxury hotel room per night", icon: Hotel },
  { id: "boutiques", label: "Boutiques", query: "Designer sneakers boutique fashion", icon: ShoppingBag },
  { id: "stores", label: "Stores", query: "Supermarket groceries essentials", icon: Store },
  { id: "lounge", label: "Lounge", query: "VIP lounge cocktails & grill", icon: Martini },
];

const NAV_LINKS = [
  { label: "Live Search", shortLabel: "Search", href: "#live-search" },
  { label: "Nearby Places", shortLabel: "Places", href: "#store-radar" },
  { label: "Price History", shortLabel: "History", href: "#price-trends" },
  { label: "Price Spread", shortLabel: "Spread", href: "#savings" },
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

function readCachedGps(): { lat: number; lon: number; label: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem("pryzz-gps-cache");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat?: number; lon?: number; label?: string };
    if (
      typeof parsed.lat === "number" &&
      typeof parsed.lon === "number" &&
      typeof parsed.label === "string" &&
      parsed.label.trim()
    ) {
      return { lat: parsed.lat, lon: parsed.lon, label: parsed.label };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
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
  const [location, setLocation] = useState<string>(
    () => readCachedGps()?.label ?? "GRA, Port Harcourt"
  );
  const [customLocation, setCustomLocation] = useState<string>(
    () => readCachedGps()?.label ?? "GRA, Port Harcourt"
  );
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number } | null>(
    () => {
      const c = readCachedGps();
      return c ? { lat: c.lat, lon: c.lon } : null;
    }
  );
  const [locatingGps, setLocatingGps] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locationOpen, setLocationOpen] = useState<boolean>(false);

  const [query, setQuery] = useState<string>("");
  const [activeQuery, setActiveQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [mergedObservations, setMergedObservations] = useState<PriceObservationPoint[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLElement | null>(null);
  const requestIdRef = useRef<number>(0);
  const manualLocationChosenRef = useRef<boolean>(false);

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
      // Storage disabled
    }
    window.dispatchEvent(new Event("pryzz-theme-change"));
  };

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setLocationOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Warm up backend & auto-detect GPS ASAP on mount
  useEffect(() => {
    fetch(`${getApiBase()}/health`).catch(() => {});

    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (cancelled || manualLocationChosenRef.current) return;
        const coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setGpsCoords(coords);

        let resolvedLabel = `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
          const res = await fetch(`${getApiBase()}/api/reverse-geocode`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(coords),
            signal: controller.signal,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.location) resolvedLabel = data.location;
          }
        } catch {
          // Keep coordinate label
        } finally {
          clearTimeout(timer);
        }

        if (!cancelled && !manualLocationChosenRef.current) {
          setLocation(resolvedLabel);
          setCustomLocation(resolvedLabel);
          try {
            sessionStorage.setItem(
              "pryzz-gps-cache",
              JSON.stringify({ lat: coords.lat, lon: coords.lon, label: resolvedLabel })
            );
          } catch {
            // Ignore
          }
        }
      },
      () => {},
      { enableHighAccuracy: false, timeout: 3500, maximumAge: 300000 }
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
          throw new Error(`Price service returned HTTP ${res.status}`);
        }

        const data: SearchResponse = await res.json();
        const elapsed = Math.max(1, Math.round(performance.now() - started));

        if (reqId === requestIdRef.current) {
          const persisted = mergeAndPersistObservations(
            data.product_name,
            trimmed,
            targetCurrency,
            data.observations || [],
            data.price_verified ? data.best_price : null,
            data.checked_at
          );
          setResult(data);
          setMergedObservations(persisted);
          setLatencyMs(elapsed);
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
              ? `${err.message} — ensure the Pryzz backend service is active.`
              : "Could not reach the Pryzz backend service."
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
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
          const res = await fetch(`${getApiBase()}/api/reverse-geocode`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(coords),
            signal: controller.signal,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.location) resolvedLabel = data.location;
          }
        } catch {
          // Keep coordinates
        } finally {
          clearTimeout(timer);
        }

        try {
          sessionStorage.setItem(
            "pryzz-gps-cache",
            JSON.stringify({ lat, lon, label: resolvedLabel })
          );
        } catch {
          // Ignore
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
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }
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

  const activeCurrencySymbol =
    CURRENCIES.find((c) => c.code === currency)?.symbol ?? "₦";

  const spreadMetrics = useMemo(() => {
    if (
      !result ||
      !result.price_verified ||
      result.best_price === null ||
      result.high_price === null ||
      result.listings.length < 2
    ) {
      return null;
    }
    const spread = Math.max(0, result.high_price - result.best_price);
    const pct =
      result.high_price > 0
        ? ((spread / result.high_price) * 100).toFixed(1)
        : "0.0";
    return {
      spreadText: formatPrice(spread, result.currency_symbol, currency),
      lowestMerchant: result.listings[0]?.merchant ?? "Lowest Listing",
      highestMerchant:
        result.listings[result.listings.length - 1]?.merchant ?? "Highest Listing",
      pctSaved: `${pct}%`,
    };
  }, [result, currency]);

  const glassSurface =
    "bg-white/75 backdrop-blur-2xl border border-slate-900/[0.07] shadow-[0_12px_32px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] dark:bg-white/[0.06] dark:border-transparent dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_16px_32px_rgba(0,0,0,0.4)]";

  const bentoSurface =
    "bg-white border border-slate-900/[0.07] shadow-[0_10px_30px_rgba(15,23,42,0.05)] dark:bg-[#0A0A0B] dark:border-transparent dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]";

  const accentText = "text-[#4D7C0F] dark:text-[#CCFF00]";

  if (!mounted) {
    return <div className="min-h-dvh bg-[#F7F8FA] dark:bg-[#000000]" />;
  }

  return (
    <div className="relative min-h-dvh bg-[#F7F8FA] text-[#0B0D12] transition-colors duration-300 dark:bg-[#000000] dark:text-white">
      <motion.div
        aria-hidden="true"
        style={{ scaleX: smoothProgress }}
        className="fixed inset-x-0 top-0 z-50 h-[2.5px] origin-left bg-[#CCFF00]"
      />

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

      {/* 1. Navigation */}
      <header className="sticky top-0 z-40 w-full border-b border-slate-900/[0.06] bg-[#F7F8FA]/85 backdrop-blur-xl transition-colors duration-300 dark:border-white/[0.07] dark:bg-[#000000]/80">
        <nav className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-3 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:py-3">
          <a
            href="#live-search"
            className="flex min-h-[44px] items-center gap-2.5 rounded-full px-2 py-1 transition-opacity hover:opacity-90"
          >
            <svg
              viewBox="0 0 36 42"
              className="h-7 w-6 shrink-0"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 4.5C3 2.015 5.015 0 7.5 0H18.5C27.613 0 35 7.387 35 16.5C35 25.613 27.613 33 18.5 33H12.5V39.6C12.5 41.2 10.6 42 9.5 40.8L3.8 34.4C3.28 33.8 3 33.03 3 32.23V4.5Z"
                className="fill-[#0B0D12] dark:fill-white"
              />
              <circle
                cx="18.5"
                cy="16.5"
                r="8.2"
                className="fill-[#F7F8FA] dark:fill-[#000000]"
              />
              <circle cx="18.5" cy="16.5" r="5.4" fill="#CCFF00" />
            </svg>
            <span className="font-display text-xl font-bold tracking-tight">
              Pryzz
            </span>
          </a>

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
        {/* 2. Hero & Search */}
        <section id="live-search" className="scroll-mt-32">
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
                <span>Price Delta</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {result?.price_delta_note ?? "Run search to compare"}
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
                <span>Search Speed</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {latencyMs !== null ? `Latency: ${latencyMs}ms` : "Ready"}
              </p>
            </div>

            <div
              className={`rounded-2xl px-3.5 py-3 transition-transform duration-300 hover:-translate-y-0.5 sm:px-4 ${glassSurface}`}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-white/55 sm:text-[11px]">
                <Radio className="h-3.5 w-3.5 text-slate-500 dark:text-white/75" />
                <span>FX Status</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {result
                  ? result.fx_source === "live"
                    ? "Live FX Rates"
                    : "Fallback FX Rate"
                  : "Live FX Ready"}
              </p>
            </div>

            <div
              className={`rounded-2xl px-3.5 py-3 transition-transform duration-300 hover:-translate-y-0.5 sm:px-4 ${glassSurface}`}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-white/55 sm:text-[11px]">
                <MapPin className={`h-3.5 w-3.5 ${accentText}`} />
                <span>Active Area</span>
              </div>
              <p className="mt-1.5 truncate font-mono text-xs font-semibold">
                {location}
              </p>
            </div>
          </motion.div>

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
              Compare verified online retail listings alongside real nearby
              places, road driving times, and turn-by-turn Google Maps routes.
            </p>
          </motion.div>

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

              <div className="flex min-h-[46px] flex-1 items-center gap-2.5 px-3">
                <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/40" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search any product, meal, hotel, flight, or lounge..."
                  className="w-full bg-transparent py-2 text-base text-[#0B0D12] placeholder-slate-400 outline-none dark:text-white dark:placeholder-white/40 sm:text-sm"
                />
              </div>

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

          <AnimatePresence mode="wait">
            {result && (
              <SearchResultsCard
                result={result}
                currency={currency}
                locationLabel={location}
                latencyMs={latencyMs}
                glassSurface={glassSurface}
                accentText={accentText}
                resultsRef={resultsRef}
              />
            )}
          </AnimatePresence>
        </section>

        {/* 3. Bento Grid */}
        <section className="mx-auto mt-16 grid max-w-5xl grid-cols-1 gap-5 sm:mt-20 md:grid-cols-2">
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
                  01 / How Pryzz Works
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                  Transparent Venue &amp; Listing Separation
                </h2>
              </div>
              <span className="rounded-full bg-slate-900/[0.05] px-3.5 py-1.5 font-mono text-xs text-slate-600 dark:bg-white/[0.06] dark:text-white/70">
                Active Area · {location}
              </span>
            </div>

            <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                {
                  step: "LAYER 01",
                  title: "Real Nearby Venues",
                  detail:
                    "Discovers actual businesses via Geoapify & OpenStreetMap with OSRM road driving distance and ETA.",
                },
                {
                  step: "LAYER 02",
                  title: "Verified Listing URLs",
                  detail:
                    "Shows only explicit merchant prices with clickable source links, condition tags, and check timestamps.",
                },
                {
                  step: "LAYER 03",
                  title: "No Fabricated Numbers",
                  detail:
                    "If live listings are unavailable, Pryzz displays an honest unavailable state instead of inventing prices.",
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

          <PriceChartCard
            observations={mergedObservations}
            productName={result?.product_name ?? null}
            currency={currency}
            currencySymbol={result?.currency_symbol ?? activeCurrencySymbol}
            theme={theme}
            bentoSurface={bentoSurface}
            accentText={accentText}
          />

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
                    03 / Market Price Spread
                  </p>
                  <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
                    Listing Comparison Edge
                  </h2>
                </div>
                <ShieldCheck className={`h-5 w-5 shrink-0 ${accentText}`} />
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-white/60">
                {spreadMetrics
                  ? `Choosing ${spreadMetrics.lowestMerchant} over ${spreadMetrics.highestMerchant} saves on the exact same search.`
                  : "Search any item to measure the real price spread across live merchant listings."}
              </p>

              <div className="mt-6 rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-5 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-white/50">
                    {spreadMetrics ? "Verified Listing Spread" : "Awaiting Search"}
                  </span>
                  {spreadMetrics && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#CCFF00] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0B0D12]">
                      <Zap className="h-3 w-3" />
                      {spreadMetrics.pctSaved} spread
                    </span>
                  )}
                </div>

                <div className="mt-3 font-mono text-3xl font-bold tracking-tight sm:text-4xl">
                  {spreadMetrics ? spreadMetrics.spreadText : "—"}
                </div>

                <p className="mt-2 truncate font-mono text-xs text-slate-500 dark:text-white/55">
                  {spreadMetrics
                    ? `Lowest merchant: ${spreadMetrics.lowestMerchant}`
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

        <TouristClock activeLocation={location} />
        <LocalRecommendations
          activeLocation={location}
          onSelectQuery={handleRecommendationClick}
        />

        <footer className="mx-auto mt-14 flex max-w-5xl flex-wrap items-center justify-between gap-4 border-t border-slate-900/[0.08] pt-6 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <svg
              viewBox="0 0 36 42"
              className="h-6 w-5 shrink-0"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 4.5C3 2.015 5.015 0 7.5 0H18.5C27.613 0 35 7.387 35 16.5C35 25.613 27.613 33 18.5 33H12.5V39.6C12.5 41.2 10.6 42 9.5 40.8L3.8 34.4C3.28 33.8 3 33.03 3 32.23V4.5Z"
                className="fill-[#0B0D12] dark:fill-white"
              />
              <circle
                cx="18.5"
                cy="16.5"
                r="8.2"
                className="fill-[#F7F8FA] dark:fill-[#000000]"
              />
              <circle cx="18.5" cy="16.5" r="5.4" fill="#CCFF00" />
            </svg>
            <span className="font-display text-sm font-bold tracking-tight">
              Pryzz
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-white/45">
              · Know the Price. Nail the Place.
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-white/45">
            OpenStreetMap · Geoapify · Google Shopping · Gemini
          </span>
        </footer>
      </main>
    </div>
  );
}
