"use client";

import React, { useMemo } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Compass, Sparkles } from "lucide-react";

interface LocalRecommendationsProps {
  activeLocation: string;
  onSelectQuery: (query: string) => void;
}

interface RecommendationItem {
  tag: string;
  title: string;
  description: string;
  searchQuery: string;
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function getRecommendationsForLocation(location: string): {
  cityLabel: string;
  items: RecommendationItem[];
} {
  const loc = location.toLowerCase();

  if (loc.includes("port harcourt") || loc.includes("gra") || loc.includes("rivers")) {
    return {
      cityLabel: "Port Harcourt",
      items: [
        {
          tag: "Local Dish",
          title: "Bole & Roasted Croaker Fish",
          description:
            "Port Harcourt's signature smoky roasted plantain paired with spicy palm-oil sauce and grilled fish.",
          searchQuery: "Bole and grilled fish restaurant",
        },
        {
          tag: "Hangout & Dining",
          title: "New GRA Restaurants & Grill",
          description:
            "Explore popular sit-down restaurants along Tombia & Evo Road for native soups and continental platters.",
          searchQuery: "Best restaurants dinner menu",
        },
        {
          tag: "Nightlife",
          title: "GRA Phase 2 VIP Lounges",
          description:
            "Compare cocktail, shisha, and late-night grill spots across Port Harcourt's liveliest district.",
          searchQuery: "VIP lounge cocktails & grill",
        },
        {
          tag: "Shopping",
          title: "Port Harcourt Mall & Supermarkets",
          description:
            "Check live grocery, cold drink, and electronics prices at SPAR, Market Square, and nearby hubs.",
          searchQuery: "Supermarket groceries essentials",
        },
      ],
    };
  }

  if (loc.includes("lagos") || loc.includes("lekki") || loc.includes("ikeja")) {
    return {
      cityLabel: "Lagos",
      items: [
        {
          tag: "Must-Try Food",
          title: "Smoky Lagos Party Jollof & Suya",
          description:
            "Find top-rated local kitchens and grill spots serving wood-fired jollof rice and spiced beef suya.",
          searchQuery: "Jollof rice and grilled chicken meal",
        },
        {
          tag: "Fashion & Style",
          title: "Lekki & VI Boutiques",
          description:
            "Discover curated Nigerian streetwear, sneakers, and luxury boutiques across Admiralty Way.",
          searchQuery: "Designer sneakers boutique fashion",
        },
        {
          tag: "Nightlife",
          title: "Waterfront & Rooftop Lounges",
          description:
            "Compare popular lounges in Victoria Island and Lekki Phase 1 with turn-by-turn directions.",
          searchQuery: "VIP lounge cocktails & grill",
        },
        {
          tag: "Stays",
          title: "Lekki & VI Boutique Hotels",
          description:
            "Check nightly hotel room rates near beaches, business hubs, and art galleries.",
          searchQuery: "Luxury hotel room per night",
        },
      ],
    };
  }

  if (loc.includes("london") || loc.includes("uk")) {
    return {
      cityLabel: "London",
      items: [
        {
          tag: "Street Food",
          title: "Borough Market & Artisan Snacks",
          description:
            "Sample fresh pastries, gourmet burgers, and specialty coffee across Central London food halls.",
          searchQuery: "Best restaurants dinner menu",
        },
        {
          tag: "Retail & Tech",
          title: "Oxford Street & West End Stores",
          description:
            "Compare prices on flagship tech gadgets, sneakers, and department store finds nearby.",
          searchQuery: "Apple iPhone 16 Pro 256GB",
        },
        {
          tag: "Evenings",
          title: "Soho Cocktail Bars & Lounges",
          description:
            "Locate buzzing late-night pubs, rooftop bars, and acoustic lounges within walking distance.",
          searchQuery: "VIP lounge cocktails & grill",
        },
        {
          tag: "Hotels",
          title: "Central London Stays",
          description:
            "Check nightly rates across Marylebone, Soho, and Covent Garden hotels.",
          searchQuery: "Luxury hotel room per night",
        },
      ],
    };
  }

  if (loc.includes("new york") || loc.includes("manhattan")) {
    return {
      cityLabel: "New York",
      items: [
        {
          tag: "Classic Bite",
          title: "Midtown Pizza, Bagels & Food Halls",
          description:
            "Find classic NYC slices, Chelsea Market eateries, and quick artisanal snacks nearby.",
          searchQuery: "Best restaurants dinner menu",
        },
        {
          tag: "Tech & Gear",
          title: "Fifth Ave & Midtown Electronics",
          description:
            "Compare live prices across Best Buy, B&H Photo, and flagship Manhattan tech stores.",
          searchQuery: "Apple iPhone 16 Pro 256GB",
        },
        {
          tag: "Fashion",
          title: "SoHo & Herald Square Boutiques",
          description:
            "Browse trending sneaker drops, apparel boutiques, and department stores.",
          searchQuery: "Designer sneakers boutique fashion",
        },
        {
          tag: "Nightlife",
          title: "Manhattan Rooftop Lounges",
          description:
            "Discover skyline cocktail bars and evening lounges with instant Google Maps routing.",
          searchQuery: "VIP lounge cocktails & grill",
        },
      ],
    };
  }

  if (loc.includes("tokyo") || loc.includes("shibuya")) {
    return {
      cityLabel: "Tokyo",
      items: [
        {
          tag: "Local Eats",
          title: "Shibuya Ramen & Izakaya Alleys",
          description:
            "Explore late-night ramen counters, yakitori grills, and authentic Japanese comfort meals.",
          searchQuery: "Best restaurants dinner menu",
        },
        {
          tag: "Tech Mecca",
          title: "Bic Camera & LABI Electronics",
          description:
            "Compare tax-free camera gear, laptops, and flagship gadgets right in Shibuya.",
          searchQuery: "Apple iPhone 16 Pro 256GB",
        },
        {
          tag: "Streetwear",
          title: "Harajuku & Shibuya Boutiques",
          description:
            "Hunt limited-edition sneakers, vintage fashion, and Japanese designer apparel.",
          searchQuery: "Designer sneakers boutique fashion",
        },
        {
          tag: "Drinks & Snacks",
          title: "Matcha Cafes & Konbini Snacks",
          description:
            "Grab chilled drinks, Japanese pastries, and specialty snacks from nearby stores.",
          searchQuery: "Pringles chips & meat pie snacks",
        },
      ],
    };
  }

  const cleanCity = location.split(",")[0]?.trim() || "Your Area";
  return {
    cityLabel: cleanCity,
    items: [
      {
        tag: "Local Dining",
        title: `Top Restaurants in ${cleanCity}`,
        description: `Discover popular local kitchens, grills, and dining spots around ${cleanCity} with live menu pricing.`,
        searchQuery: "Best restaurants dinner menu",
      },
      {
        tag: "Snacks & Drinks",
        title: `Street Snacks & Cold Drinks`,
        description: `Find nearby bakeries, supermarkets, and cafes in ${cleanCity} for quick bites and refreshments.`,
        searchQuery: "Pringles chips & meat pie snacks",
      },
      {
        tag: "Nightlife",
        title: `Popular Lounges & Bars`,
        description: `Explore top-rated evening lounges and social spots near ${cleanCity} with turn-by-turn routes.`,
        searchQuery: "VIP lounge cocktails & grill",
      },
      {
        tag: "Stays & Travel",
        title: `Hotels & Boutiques Nearby`,
        description: `Compare nightly hotel stays, local boutiques, and shopping centers across ${cleanCity}.`,
        searchQuery: "Luxury hotel room per night",
      },
    ],
  };
}

export default function LocalRecommendations({
  activeLocation,
  onSelectQuery,
}: LocalRecommendationsProps) {
  const { cityLabel, items } = useMemo(
    () => getRecommendationsForLocation(activeLocation),
    [activeLocation]
  );

  return (
    <motion.section
      id="recommendations"
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.42, ease: EASE_OUT }}
      className="mx-auto mt-5 max-w-5xl rounded-3xl border border-slate-900/[0.07] bg-white p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] dark:border-transparent dark:bg-[#0A0A0B] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[#4D7C0F] dark:text-[#CCFF00]">
            05 / Local Discovery
          </p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
            Popular Things to Try in {cityLabel}
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-white/60">
            Curated local experiences for your active location — tap any card to scan live prices &amp; routes.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/[0.05] px-3.5 py-1.5 font-mono text-xs text-slate-600 dark:bg-white/[0.06] dark:text-white/70">
          <Compass className="h-3.5 w-3.5 text-[#4D7C0F] dark:text-[#CCFF00]" />
          <span>{cityLabel} Guide</span>
        </span>
      </div>

      {/* Responsive Grid (horizontal snap on narrow mobile, 2x2 grid on tablet/desktop) */}
      <div className="mt-6 flex snap-x snap-mandatory gap-3.5 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0">
        {items.map((item, idx) => (
          <motion.button
            key={`${cityLabel}-${item.title}`}
            type="button"
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{
              duration: 0.35,
              delay: idx * 0.06,
              ease: EASE_OUT,
            }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onSelectQuery(item.searchQuery)}
            className="group flex min-w-[270px] snap-start flex-col justify-between rounded-2xl border border-slate-900/[0.06] bg-slate-50/80 p-5 text-left transition-colors hover:border-[#4D7C0F]/40 dark:border-transparent dark:bg-black/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] dark:hover:shadow-[inset_0_1px_0_rgba(204,255,0,0.35)] sm:min-w-0"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#CCFF00]/25 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#0B0D12] dark:bg-[#CCFF00]/15 dark:text-[#CCFF00]">
                  <Sparkles className="h-2.5 w-2.5" />
                  {item.tag}
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#4D7C0F] dark:text-white/35 dark:group-hover:text-[#CCFF00]" />
              </div>

              <h3 className="mt-3 font-display text-base font-bold tracking-tight">
                {item.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-white/60">
                {item.description}
              </p>
            </div>

            <span className="mt-4 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#4D7C0F] dark:text-[#CCFF00]">
              <span>Check Prices &amp; Route</span>
            </span>
          </motion.button>
        ))}
      </div>
    </motion.section>
  );
}
