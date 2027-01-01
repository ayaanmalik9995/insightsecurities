import { createContext, useContext, type ReactNode } from 'react';
import type { SectorBundle } from './data';
import type { Registry, SectorMeta } from './types';
import { fmtDate } from './format';
import { comparePeriods } from './data';
import { isFY, periodLabel, periodMonth } from './periods';

interface Ctx {
  registry: Registry;
  bundle: SectorBundle;
  slug: string;
}

const SectorCtx = createContext<Ctx | null>(null);

export function SectorProvider({ value, children }: { value: Ctx; children: ReactNode }) {
  return <SectorCtx.Provider value={value}>{children}</SectorCtx.Provider>;
}

export function useSector() {
  const c = useContext(SectorCtx);
  if (!c) throw new Error('useSector outside SectorProvider');
  return c;
}

/** Printed under every chart and table, and on every saved picture. */
export const SOURCE = 'Source: Company Accounts, Insight Research';

/** In plain words: which price or market cap the multiples of a period use. */
export function valuationBasis(m: SectorMeta, period: string): string {
  if (m.basis.price === 'average') return `average share price over ${isFY(period) ? 'the year' : periodLabel(period)}`;
  if (isFY(period)) return `market cap on the last trading day of ${periodLabel(period)}`;
  return m.basis.latestQuarter && comparePeriods(period, m.basis.latestQuarter) >= 0 ? `market cap on ${fmtDate(m.asOf.prices)}` : `market cap on the last trading day of ${periodMonth(period)}`;
}

/** The same for a whole history, for section introductions. */
export function valuationHistoryBasis(m: SectorMeta): string {
  return m.basis.price === 'average'
    ? 'the average share price over each period'
    : `the market cap on the last trading day of each period (the latest quarter uses ${fmtDate(m.asOf.prices)})`;
}
