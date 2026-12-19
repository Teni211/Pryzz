"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Map as MapIcon,
  Navigation,
  Store,
} from "lucide-react";
import {
  CurrencyCode,
  formatCheckedTime,
  formatPrice,
  safeExternalHref,
  SearchResponse,
} from "@/lib/types";

interface SearchResultsCardProps {
  result: SearchResponse;
  currency: CurrencyCode;
  locationLabel: string;
  latencyMs: number | null;
  glassSurface: string;
  accentText: string;
  resultsRef: React.RefObject<HTMLElement | null>;
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function buildOsmEmbedUrl(lat: number, lon: number): string {
  const dLat = 0.012;
  const dLon = 0.018;
  const bbox = `${(lon - dLon).toFixed(5)},${(lat - dLat).toFixed(5)},${(
    lon + dLon
  ).toFixed(5)},${(lat + dLat).toFixed(5)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(
    6
  )},${lon.toFixed(6)}`;
}

export default function SearchResultsCard({
  result,
  currency,
  locationLabel,
  latencyMs,
  glassSurface,
  accentText,
  resultsRef,
}: SearchResultsCardProps) {
  const [conditionFilter, setConditionFilter] = useState<string>("All");
  const [venueSort, setVenueSort] = useState<"nearest" | "price">("nearest");
  const [showMap, setShowMap] = useState<boolean>(false);
  const [selectedVenueIdx, setSelectedVenueIdx] = useState<number>(0);

  const sortedVenues = useMemo(() => {
    const list = [...result.venues];
    if (venueSort === "price") {
      list.sort((a, b) => {
        const pa = a.estimated_price ?? Number.MAX_SAFE_INTEGER;
        const pb = b.estimated_price ?? Number.MAX_SAFE_INTEGER;
        if (pa !== pb) return pa - pb;
        return a.distance_km - b.distance_km;
      });
    } else {
      list.sort((a, b) => a.distance_km - b.distance_km);
    }
    return list;
  }, [result.venues, venueSort]);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  const conditions = useMemo(() => {
    const uniq = Array.from(
      new Set(result.listings.map((l) => l.condition).filter(Boolean))
    );
    return ["All", ...uniq];
  }, [result.listings]);

  const filteredListings = useMemo(() => {
    if (conditionFilter === "All") return result.listings;
    return result.listings.filter((l) => l.condition === conditionFilter);
  }, [result.listings, conditionFilter]);

  const handleCopySummary = async () => {
    const pricePart =
      result.price_verified && result.best_price !== null
        ? `${formatPrice(
            result.best_price,
            result.currency_symbol,
            currency
          )} (${result.listings[0]?.merchant ?? result.price_source})`
        : "No live price verified";
    const venuePart = result.venues[0]
      ? `Nearest venue: ${result.venues[0].name} (${result.venues[0].distance}) • ${result.venues[0].maps_url}`
      : "";
    const text = `Pryzz — ${result.product_name}: ${pricePart}. Checked ${formatCheckedTime(
      result.checked_at
    )}. ${venuePart}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Clipboard blocked; ignore
    }
  };

  const activeVenue = sortedVenues[selectedVenueIdx] ?? sortedVenues[0];

  return (
    <motion.section
      ref={resultsRef}
      key={`${result.product_name}-${currency}-${result.checked_at}`}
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
            {result.price_verified ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CCFF00] px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0B0D12] dark:bg-[#CCFF00]" />
                {result.listings.length} Live Listing
                {result.listings.length === 1 ? "" : "s"} Found
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                <AlertCircle className="h-3.5 w-3.5" />
                Live Price Unavailable
              </span>
            )}
            <span className="font-mono text-xs text-slate-500 dark:text-white/55">
              {result.resolved_location || locationLabel}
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
              {result.fx_source === "live" ? "Live FX" : "Fallback FX Rate"}
            </span>
            <span className="rounded-md bg-slate-900/[0.05] px-2 py-0.5 dark:bg-white/[0.06]">
              Checked {formatCheckedTime(result.checked_at)}
            </span>
          </div>

          <h2 className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl">
            {result.product_name}
          </h2>
        </div>

        <div className="shrink-0 sm:text-right">
          {result.price_verified && result.best_price !== null ? (
            <>
              <div className="font-mono text-4xl font-bold tracking-tight sm:text-5xl">
                {formatPrice(result.best_price, result.currency_symbol, currency)}
              </div>
              {result.price_delta_note && (
                <p
                  className={`mt-1.5 whitespace-nowrap font-mono text-xs font-semibold ${accentText}`}
                >
                  {result.price_delta_note}
                </p>
              )}
            </>
          ) : (
            <div className="font-mono text-sm font-semibold text-amber-700 dark:text-amber-300">
              No verified listing price
            </div>
          )}
        </div>
      </div>

      {/* Layer 1: Live Online / Market Listings */}
      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold uppercase tracking-wider">
              Where to Buy &amp; Listed Prices
            </h3>
            <p className="text-xs text-slate-500 dark:text-white/55">
              Source: {result.price_source}
            </p>
          </div>

          {conditions.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {conditions.map((cond) => (
                <button
                  key={cond}
                  type="button"
                  onClick={() => setConditionFilter(cond)}
                  className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                    conditionFilter === cond
                      ? "bg-[#CCFF00] font-bold text-[#0B0D12]"
                      : "bg-slate-900/[0.05] text-slate-600 hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:text-white/75"
                  }`}
                >
                  {cond}
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredListings.length > 0 ? (
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {filteredListings.map((item, idx) => (
              <a
                key={`${item.url}-${idx}`}
                href={safeExternalHref(item.url)}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
                  idx === 0
                    ? "border-[#4D7C0F]/35 bg-[#CCFF00]/[0.08] dark:border-[#CCFF00]/30 dark:bg-[#CCFF00]/[0.05]"
                    : "border-slate-900/[0.06] bg-slate-50/80 hover:border-[#4D7C0F]/40 dark:border-white/[0.06] dark:bg-[#0A0A0B] dark:hover:border-[#CCFF00]/40"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {idx === 0 && (
                      <span className="shrink-0 rounded bg-[#CCFF00] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[#0B0D12]">
                        LOWEST
                      </span>
                    )}
                    <p className="truncate text-xs font-semibold">{item.title}</p>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-white/55">
                    {item.merchant} · {item.condition} · {item.source}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 font-mono text-sm font-bold">
                  <span>
                    {formatPrice(item.price, item.currency_symbol, currency)}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                </div>
              </a>
            ))}
          </div>
        ) : (
          <div className="mt-3 rounded-2xl border border-dashed border-slate-900/[0.12] bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-white/[0.12] dark:bg-[#0A0A0B] dark:text-white/60">
            No live merchant listings with explicit prices were returned for this
            query. Pryzz does not fabricate prices when live sources are empty.
          </div>
        )}
      </div>

      {/* Layer 2: Real Nearby Physical Venues */}
      <div className="mt-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold uppercase tracking-wider">
              Nearby Physical Places ({sortedVenues.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-white/55">
              Real map venues with venue-listed prices where available, or
              regional market estimates (~).
            </p>
          </div>

          {sortedVenues.length > 1 && (
            <div className="flex items-center gap-1.5">
              {(["nearest", "price"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setVenueSort(mode)}
                  className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                    venueSort === mode
                      ? "bg-[#CCFF00] font-bold text-[#0B0D12]"
                      : "bg-slate-900/[0.05] text-slate-600 hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:text-white/75"
                  }`}
                >
                  {mode === "nearest" ? "Sort: Nearest" : "Sort: Price"}
                </button>
              ))}
            </div>
          )}
        </div>

        {sortedVenues.length > 0 ? (
          <>
            {/* Mobile Venue Cards */}
            <div className="mt-3 flex flex-col gap-3 sm:hidden">
              {sortedVenues.map((venue, idx) => (
                <div
                  key={`m-venue-${venue.name}-${idx}`}
                  className="rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-4 dark:border-white/[0.06] dark:bg-[#0A0A0B]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {venue.name}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-white/50">
                        {venue.address}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {venue.estimated_price !== null ? (
                        <>
                          <p className="font-mono text-sm font-bold">
                            {venue.price_basis === "regional_estimate" ? "~" : ""}
                            {formatPrice(
                              venue.estimated_price,
                              result.currency_symbol,
                              currency
                            )}
                          </p>
                          <p className="font-mono text-[10px] text-slate-500 dark:text-white/50">
                            {venue.price_basis === "venue_listed"
                              ? "Venue listed"
                              : "Est. regional"}
                          </p>
                        </>
                      ) : (
                        <span className="font-mono text-[11px] text-slate-400">
                          No price
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-600 dark:text-white/65">
                    <span>{venue.distance}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />~{venue.eta_mins}m
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-white/45">
                      ({venue.distance_mode === "road_routing" ? "Road" : "Est."})
                    </span>
                  </div>

                  <a
                    href={safeExternalHref(venue.maps_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900/[0.06] font-mono text-xs font-semibold transition-colors hover:bg-[#CCFF00] hover:text-[#0B0D12] dark:bg-white/[0.08]"
                  >
                    <span>Directions via Maps</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              ))}
            </div>

            {/* Desktop Venue Matrix */}
            <div className="mt-3 hidden overflow-hidden rounded-2xl border border-slate-900/[0.07] bg-slate-50/90 dark:border-transparent dark:bg-[#0A0A0B] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] sm:block">
              <div className="grid grid-cols-12 items-center gap-2 border-b border-slate-900/[0.06] px-5 py-3 font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/[0.06] dark:text-white/45">
                <div className="col-span-5">Nearby Venue</div>
                <div className="col-span-2">Distance &amp; ETA</div>
                <div className="col-span-2">Price Basis</div>
                <div className="col-span-2 text-right">Price</div>
                <div className="col-span-1 text-right">Route</div>
              </div>

              <div className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.05]">
                {sortedVenues.map((venue, idx) => (
                  <div
                    key={`d-venue-${venue.name}-${idx}`}
                    className="grid grid-cols-12 items-center gap-2 px-5 py-3.5 text-sm transition-colors hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.03]"
                  >
                    <div className="col-span-5 flex min-w-0 items-center gap-2.5">
                      <Store className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/40" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{venue.name}</p>
                        <p className="truncate font-mono text-[11px] text-slate-400 dark:text-white/45">
                          {venue.address}
                        </p>
                      </div>
                    </div>

                    <div className="col-span-2 font-mono text-xs text-slate-600 dark:text-white/65">
                      <div>
                        {venue.distance} · ~{venue.eta_mins}m
                      </div>
                      <div className="text-[10px] text-slate-400 dark:text-white/40">
                        {venue.distance_mode === "road_routing"
                          ? "Road route"
                          : "Straight-line"}
                      </div>
                    </div>

                    <div className="col-span-2 font-mono text-[11px]">
                      {venue.price_basis === "venue_listed" && venue.price_url ? (
                        <a
                          href={safeExternalHref(venue.price_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1 font-semibold hover:underline ${accentText}`}
                        >
                          <span>Venue listed</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : venue.price_basis === "regional_estimate" ? (
                        <span className="text-slate-500 dark:text-white/55">
                          Est. regional
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-white/40">
                          Unavailable
                        </span>
                      )}
                    </div>

                    <div className="col-span-2 text-right font-mono text-sm font-semibold">
                      {venue.estimated_price !== null ? (
                        <span>
                          {venue.price_basis === "regional_estimate" ? "~" : ""}
                          {formatPrice(
                            venue.estimated_price,
                            result.currency_symbol,
                            currency
                          )}
                        </span>
                      ) : (
                        <span className="text-xs font-normal text-slate-400">
                          —
                        </span>
                      )}
                    </div>

                    <div className="col-span-1 text-right">
                      <a
                        href={safeExternalHref(venue.maps_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900/[0.06] px-2.5 py-1.5 font-mono text-xs font-medium transition-colors hover:bg-[#CCFF00] hover:text-[#0B0D12] dark:bg-white/[0.07]"
                      >
                        <span>Go</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="mt-3 rounded-2xl border border-dashed border-slate-900/[0.12] bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-white/[0.12] dark:bg-[#0A0A0B] dark:text-white/60">
            No nearby map venues were returned for this location.
          </div>
        )}
      </div>

      {/* Action Bar */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          {activeVenue && (
            <motion.a
              whileTap={{ scale: 0.98 }}
              href={safeExternalHref(activeVenue.maps_url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#CCFF00] px-6 py-3 font-mono text-xs font-bold uppercase tracking-wide text-[#0B0D12] transition-all hover:brightness-105"
            >
              <Navigation className="h-4 w-4" />
              <span>Navigate to {activeVenue.name}</span>
            </motion.a>
          )}

          {result.venues.length > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => setShowMap((prev) => !prev)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-slate-900/[0.06] px-5 py-3 font-mono text-xs font-medium transition-colors hover:bg-slate-900/[0.11] dark:bg-white/[0.07] dark:text-white/90 dark:hover:bg-white/[0.12]"
            >
              <MapIcon className="h-4 w-4" />
              <span>{showMap ? "Hide Live Map" : "Live Store Map"}</span>
            </motion.button>
          )}
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={handleCopySummary}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-slate-900/[0.06] px-5 py-3 font-mono text-xs font-medium transition-colors hover:bg-slate-900/[0.11] dark:bg-white/[0.07] dark:text-white/90 dark:hover:bg-white/[0.12]"
        >
          {copiedSummary ? (
            <>
              <Check className={`h-4 w-4 ${accentText}`} />
              <span>Summary Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" />
              <span>Copy Price Summary</span>
            </>
          )}
        </motion.button>
      </div>

      {/* Expandable Live OpenStreetMap Pin Preview */}
      <AnimatePresence>
        {showMap && activeVenue && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="mt-5 overflow-hidden rounded-2xl border border-slate-900/[0.08] bg-slate-100/80 p-3 dark:border-white/[0.08] dark:bg-black/60"
          >
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {sortedVenues.map((v, idx) => (
                <button
                  key={`pin-${v.name}-${idx}`}
                  type="button"
                  onClick={() => setSelectedVenueIdx(idx)}
                  className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                    selectedVenueIdx === idx
                      ? "bg-[#CCFF00] font-bold text-[#0B0D12]"
                      : "bg-slate-900/[0.06] text-slate-700 hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:text-white/75"
                  }`}
                >
                  {v.name} ({v.distance})
                </button>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-900/[0.08] dark:border-white/[0.08]">
              <iframe
                title={`Map pin for ${activeVenue.name}`}
                src={buildOsmEmbedUrl(activeVenue.lat, activeVenue.lon)}
                className="h-64 w-full sm:h-72"
                loading="lazy"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600 dark:text-white/60">
              <span>
                GPS: {activeVenue.lat.toFixed(5)}, {activeVenue.lon.toFixed(5)} ·{" "}
                {activeVenue.address}
              </span>
              <a
                href={safeExternalHref(activeVenue.maps_url)}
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
    </motion.section>
  );
}
