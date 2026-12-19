export type CurrencyCode = "NGN" | "USD" | "EUR" | "GBP";
export type ThemeMode = "dark" | "light";

export interface MarketListing {
  title: string;
  merchant: string;
  condition: string;
  price: number;
  currency_symbol: string;
  url: string;
  source: string;
  checked_at: string;
}

export interface VenueResult {
  name: string;
  address: string;
  shop_type: string;
  availability_note: string;
  estimated_price: number | null;
  price_basis: "venue_listed" | "regional_estimate" | "unavailable";
  price_url: string | null;
  distance: string;
  distance_km: number;
  eta_mins: number;
  distance_mode: "road_routing" | "straight_line_estimate";
  lat: number;
  lon: number;
  maps_url: string;
}

export interface PriceObservationPoint {
  timestamp: string;
  price: number;
}

export interface SearchResponse {
  product_name: string;
  category: string;
  price_verified: boolean;
  best_price: number | null;
  median_price: number | null;
  high_price: number | null;
  currency_symbol: string;
  price_delta_note: string | null;
  resolved_location: string;
  user_lat: number;
  user_lon: number;
  location_source: string;
  price_source: string;
  fx_source: "live" | "fallback";
  live_fx_rate: number;
  checked_at: string;
  venues: VenueResult[];
  listings: MarketListing[];
  observations: PriceObservationPoint[];
}

export function formatPrice(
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

export function formatCheckedTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function safeExternalHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return url;
    }
  } catch {
    // invalid URL
  }
  return "#";
}
