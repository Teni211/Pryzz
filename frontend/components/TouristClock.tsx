"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Clock, Globe2, Moon, Sun, Sunrise, Sunset } from "lucide-react";

interface TouristClockProps {
  activeLocation: string;
}

interface CityZone {
  id: string;
  city: string;
  region: string;
  timeZone: string;
}

const TOURIST_ZONES: CityZone[] = [
  { id: "lagos", city: "Port Harcourt / Lagos", region: "Nigeria", timeZone: "Africa/Lagos" },
  { id: "london", city: "London", region: "United Kingdom", timeZone: "Europe/London" },
  { id: "newyork", city: "New York", region: "United States", timeZone: "America/New_York" },
  { id: "tokyo", city: "Tokyo", region: "Japan", timeZone: "Asia/Tokyo" },
  { id: "dubai", city: "Dubai", region: "UAE", timeZone: "Asia/Dubai" },
  { id: "paris", city: "Paris", region: "France", timeZone: "Europe/Paris" },
];

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function inferTimeZoneForLocation(location: string): string {
  const loc = location.toLowerCase();
  if (
    loc.includes("port harcourt") ||
    loc.includes("lagos") ||
    loc.includes("abuja") ||
    loc.includes("nigeria") ||
    loc.includes("gra") ||
    loc.includes("lekki")
  ) {
    return "Africa/Lagos";
  }
  if (loc.includes("london") || loc.includes("uk") || loc.includes("manchester")) {
    return "Europe/London";
  }
  if (loc.includes("new york") || loc.includes("manhattan") || loc.includes("usa")) {
    return "America/New_York";
  }
  if (loc.includes("tokyo") || loc.includes("shibuya") || loc.includes("japan")) {
    return "Asia/Tokyo";
  }
  if (loc.includes("dubai") || loc.includes("uae")) {
    return "Asia/Dubai";
  }
  if (loc.includes("paris") || loc.includes("france")) {
    return "Europe/Paris";
  }
  if (loc.includes("accra") || loc.includes("ghana")) {
    return "Africa/Accra";
  }
  if (loc.includes("nairobi") || loc.includes("kenya")) {
    return "Africa/Nairobi";
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function getTimePeriod(hour24: number): { label: string; Icon: typeof Sun } {
  if (hour24 >= 5 && hour24 < 12) return { label: "Morning", Icon: Sunrise };
  if (hour24 >= 12 && hour24 < 17) return { label: "Afternoon", Icon: Sun };
  if (hour24 >= 17 && hour24 < 21) return { label: "Evening", Icon: Sunset };
  return { label: "Night", Icon: Moon };
}

export default function TouristClock({ activeLocation }: TouristClockProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [selectedZoneId, setSelectedZoneId] = useState<string>("active");
  const [use24Hour, setUse24Hour] = useState<boolean>(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const activeTimeZone = useMemo(
    () => inferTimeZoneForLocation(activeLocation),
    [activeLocation]
  );

  const zonesList: CityZone[] = useMemo(() => {
    const activeEntry: CityZone = {
      id: "active",
      city: activeLocation.split(",")[0]?.trim() || "Current City",
      region: "Active Location",
      timeZone: activeTimeZone,
    };
    return [activeEntry, ...TOURIST_ZONES];
  }, [activeLocation, activeTimeZone]);

  const currentZone =
    zonesList.find((z) => z.id === selectedZoneId) ?? zonesList[0];

  const formatted = useMemo(() => {
    const tz = currentZone.timeZone;
    const timeStr = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: !use24Hour,
    }).format(now);

    const dateStr = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(now);

    const tzName =
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        timeZoneName: "shortOffset",
      })
        .formatToParts(now)
        .find((p) => p.type === "timeZoneName")?.value || "Local";

    const hour24 = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "2-digit",
        hour12: false,
      }).format(now)
    );

    return {
      timeStr,
      dateStr,
      tzName,
      period: getTimePeriod(Number.isNaN(hour24) ? 12 : hour24),
    };
  }, [now, currentZone.timeZone, use24Hour]);

  const PeriodIcon = formatted.period.Icon;

  return (
    <motion.section
      id="world-clock"
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.42, ease: EASE_OUT }}
      className="mx-auto mt-5 max-w-5xl rounded-3xl border border-slate-900/[0.07] bg-white p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] dark:border-transparent dark:bg-[#0A0A0B] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[#4D7C0F] dark:text-[#CCFF00]">
            04 / Tourist World Clock
          </p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
            Live Local &amp; Destination Time
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-white/60">
            Check the exact time in your current neighborhood or destination city before heading out.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setUse24Hour((prev) => !prev)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-900/[0.08] bg-slate-900/[0.04] px-3.5 py-1.5 font-mono text-xs font-semibold transition-colors hover:bg-[#CCFF00] hover:text-[#0B0D12] dark:border-white/[0.08] dark:bg-white/[0.06]"
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{use24Hour ? "24H Format" : "12H Format"}</span>
        </button>
      </div>

      {/* Main Live Clock Display */}
      <div className="mt-6 flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-5 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CCFF00] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0B0D12]">
              <PeriodIcon className="h-3 w-3" />
              {formatted.period.label}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-white/55">
              {currentZone.region} · {formatted.tzName}
            </span>
          </div>
          <p className="mt-2 font-display text-lg font-bold sm:text-xl">
            {currentZone.city}
          </p>
          <p className="font-mono text-xs text-slate-500 dark:text-white/50">
            {formatted.dateStr} · {currentZone.timeZone}
          </p>
        </div>

        <div className="font-mono text-4xl font-bold tracking-tight tabular-nums sm:text-right sm:text-5xl">
          {formatted.timeStr}
        </div>
      </div>

      {/* Swipeable / Responsive City Zone Pills */}
      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap">
        {zonesList.map((zone) => {
          const isSelected = zone.id === currentZone.id;
          const miniTime = new Intl.DateTimeFormat("en-US", {
            timeZone: zone.timeZone,
            hour: "2-digit",
            minute: "2-digit",
            hour12: !use24Hour,
          }).format(now);

          return (
            <button
              key={zone.id}
              type="button"
              onClick={() => setSelectedZoneId(zone.id)}
              className={`relative flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-3.5 py-2 font-mono text-xs transition-colors ${
                isSelected
                  ? "text-[#0B0D12]"
                  : "border border-slate-900/[0.07] bg-slate-900/[0.03] text-slate-700 hover:bg-slate-900/[0.07] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/75 dark:hover:bg-white/[0.08]"
              }`}
            >
              {isSelected && (
                <motion.span
                  layoutId="clock-city-pill"
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                  className="absolute inset-0 rounded-full bg-[#CCFF00]"
                />
              )}
              <Globe2 className="relative z-10 h-3.5 w-3.5 shrink-0" />
              <span className="relative z-10 font-semibold">{zone.city}</span>
              <span
                className={`relative z-10 tabular-nums ${
                  isSelected
                    ? "text-[#0B0D12]/80"
                    : "text-slate-500 dark:text-white/50"
                }`}
              >
                {miniTime}
              </span>
            </button>
          );
        })}
      </div>
    </motion.section>
  );
}
