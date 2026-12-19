import { CurrencyCode, PriceObservationPoint } from "@/lib/types";

const STORAGE_KEY = "pryzz-price-observations-v1";
const MAX_POINTS_PER_SERIES = 30;

type HistoryStore = Record<string, PriceObservationPoint[]>;

function normalizeKey(productOrQuery: string, currency: CurrencyCode): string {
  const cleaned = productOrQuery
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${cleaned}::${currency}`;
}

function readStore(): HistoryStore {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as HistoryStore) : {};
  } catch {
    return {};
  }
}

function writeStore(store: HistoryStore): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota / private-mode errors
  }
}

export function mergeAndPersistObservations(
  productName: string,
  query: string,
  currency: CurrencyCode,
  backendObservations: PriceObservationPoint[],
  verifiedPrice: number | null,
  checkedAt: string
): PriceObservationPoint[] {
  const store = readStore();
  const key = normalizeKey(productName || query, currency);
  const existing = Array.isArray(store[key]) ? store[key] : [];

  const combined = [...existing, ...backendObservations];
  if (verifiedPrice !== null && verifiedPrice > 0) {
    combined.push({ timestamp: checkedAt, price: verifiedPrice });
  }

  // Deduplicate by timestamp and sort chronologically
  const byTs = new Map<string, PriceObservationPoint>();
  for (const pt of combined) {
    if (pt && typeof pt.timestamp === "string" && typeof pt.price === "number" && pt.price > 0) {
      byTs.set(pt.timestamp, pt);
    }
  }

  const sorted = Array.from(byTs.values()).sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  // Keep consecutive distinct prices or entries at least 30s apart
  const compact: PriceObservationPoint[] = [];
  for (const pt of sorted) {
    const prev = compact[compact.length - 1];
    if (!prev) {
      compact.push(pt);
      continue;
    }
    const gapMs =
      new Date(pt.timestamp).getTime() - new Date(prev.timestamp).getTime();
    if (pt.price !== prev.price || gapMs >= 30_000) {
      compact.push(pt);
    }
  }

  const trimmed = compact.slice(-MAX_POINTS_PER_SERIES);
  store[key] = trimmed;
  writeStore(store);
  return trimmed;
}
