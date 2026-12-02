// On-device watchlist. v1 has no sign-in, so the list lives in AsyncStorage and
// never leaves the phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type WatchKind = "stock" | "crypto";

export interface WatchItem {
  kind: WatchKind;
  /** Ticker (AAPL) or crypto pair (BTC/USD). */
  symbol: string;
  name?: string;
  addedAt: string;
}

const KEY = "advis0r.watchlist.v1";

interface WatchlistValue {
  items: WatchItem[];
  ready: boolean;
  has: (kind: WatchKind, symbol: string) => boolean;
  toggle: (item: Omit<WatchItem, "addedAt">) => void;
  remove: (kind: WatchKind, symbol: string) => void;
}

const Ctx = createContext<WatchlistValue | null>(null);

const same = (a: { kind: WatchKind; symbol: string }, kind: WatchKind, symbol: string) =>
  a.kind === kind && a.symbol.toUpperCase() === symbol.toUpperCase();

export function WatchlistProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WatchItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) setItems(parsed.filter((x): x is WatchItem => !!x && typeof x.symbol === "string"));
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const persist = useCallback((next: WatchItem[]) => {
    setItems(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const value = useMemo<WatchlistValue>(
    () => ({
      items,
      ready,
      has: (kind, symbol) => items.some((i) => same(i, kind, symbol)),
      toggle: (item) => {
        if (items.some((i) => same(i, item.kind, item.symbol))) {
          persist(items.filter((i) => !same(i, item.kind, item.symbol)));
        } else {
          persist([{ ...item, addedAt: new Date().toISOString() }, ...items]);
        }
      },
      remove: (kind, symbol) => persist(items.filter((i) => !same(i, kind, symbol))),
    }),
    [items, ready, persist],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWatchlist(): WatchlistValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWatchlist must be used inside WatchlistProvider");
  return v;
}
