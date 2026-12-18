"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { History } from "lucide-react";
import {
  CurrencyCode,
  formatCheckedTime,
  formatPrice,
  PriceObservationPoint,
  ThemeMode,
} from "@/lib/types";

interface PriceChartCardProps {
  observations: PriceObservationPoint[];
  productName: string | null;
  currency: CurrencyCode;
  currencySymbol: string;
  theme: ThemeMode;
  bentoSurface: string;
  accentText: string;
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export default function PriceChartCard({
  observations,
  productName,
  currency,
  currencySymbol,
  theme,
  bentoSurface,
  accentText,
}: PriceChartCardProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    if (observations.length < 2) return null;

    const width = 460;
    const height = 136;
    const padX = 14;
    const padY = 18;
    const values = observations.map((o) => o.price);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;

    const points = observations.map((obs, idx) => {
      const x = padX + (idx / (observations.length - 1)) * (width - padX * 2);
      const y = height - padY - ((obs.price - min) / span) * (height - padY * 2);
      return {
        x,
        y,
        val: obs.price,
        label: formatCheckedTime(obs.timestamp),
      };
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

    const first = values[0];
    const last = values[values.length - 1];
    const pctDelta = ((last - first) / (first || 1)) * 100;

    return { width, height, points, linePath, areaPath, max, last, pctDelta };
  }, [observations]);

  const inspected =
    chart &&
    (hoveredIdx !== null && chart.points[hoveredIdx]
      ? chart.points[hoveredIdx]
      : chart.points[chart.points.length - 1]);

  return (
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
            02 / Recorded Price History
          </p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
            Observed Price Trend
          </h2>
        </div>

        {chart ? (
          <span className="rounded-full bg-[#CCFF00] px-3 py-1 font-mono text-xs font-bold text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]">
            {chart.pctDelta <= 0 ? "" : "+"}
            {chart.pctDelta.toFixed(1)}%
          </span>
        ) : (
          <span className="rounded-full bg-slate-900/[0.06] px-3 py-1 font-mono text-[11px] font-medium text-slate-600 dark:bg-white/[0.08] dark:text-white/65">
            {observations.length} obs
          </span>
        )}
      </div>

      <p className="mt-2 text-xs text-slate-600 dark:text-white/60">
        {chart && productName
          ? `Recorded observations for ${productName} — hover or tap any point.`
          : "Only real, timestamped price checks are plotted here. No synthetic trend lines."}
      </p>

      {chart && inspected ? (
        <div className="mt-6 rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-4 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <div className="mb-2 flex items-center justify-between font-mono text-[11px]">
            <span className="text-slate-500 dark:text-white/50">
              {inspected.label}
            </span>
            <span className="font-bold">
              {formatPrice(inspected.val, currencySymbol, currency)}
            </span>
          </div>

          <svg
            viewBox={`0 0 ${chart.width} ${chart.height}`}
            className="h-36 w-full overflow-visible"
            role="img"
            aria-label="Observed price history chart"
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

            <path d={chart.areaPath} fill="url(#pryzz-spark-fill)" />

            <motion.path
              key={`${chart.linePath}-${currency}-${theme}`}
              d={chart.linePath}
              fill="none"
              stroke={theme === "dark" ? "#CCFF00" : "#4D7C0F"}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.7, ease: EASE_OUT }}
            />

            {chart.points.map((pt, i) => {
              const isSelected =
                hoveredIdx === i ||
                (hoveredIdx === null && i === chart.points.length - 1);
              return (
                <g
                  key={i}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(i)}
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
              Observed High: {formatPrice(chart.max, currencySymbol, currency)}
            </span>
            <span>
              Latest:{" "}
              <strong className="text-[#0B0D12] dark:text-white">
                {formatPrice(chart.last, currencySymbol, currency)}
              </strong>
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-6 flex min-h-[188px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-900/[0.12] bg-slate-50/70 p-6 text-center dark:border-white/[0.12] dark:bg-black/60">
          <History className={`h-6 w-6 ${accentText}`} />
          <p className="mt-3 font-mono text-xs font-semibold">
            {observations.length === 1
              ? `1st observation recorded (${formatPrice(
                  observations[0].price,
                  currencySymbol,
                  currency
                )})`
              : "No price observations recorded yet"}
          </p>
          <p className="mt-1.5 max-w-xs text-[11px] leading-relaxed text-slate-500 dark:text-white/50">
            Search an item across multiple checks to build a genuine timestamped
            price history without fabricated curves.
          </p>
        </div>
      )}
    </motion.div>
  );
}
