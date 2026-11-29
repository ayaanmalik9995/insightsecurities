import { useState, type CSSProperties } from 'react';
import type { SectorBundle } from '../lib/data';
import { median } from '../lib/data';
import { fmt, STATUS_HELP, STATUS_TEXT, UNIT_LABEL } from '../lib/format';
import { fyEndLabel } from '../lib/periods';
import type { Column } from './ui/DataTable';
import { clippedRange } from './charts/style';
import type { Cell, Direction, Unit } from '../lib/types';

export interface CompareRow {
  ticker: string;
  name: string;
  fyEndMonth: number;
  cells: Record<string, Cell>;
  ranks: Record<string, number | null>;
}

export interface CompareSpec {
  id: string;
  metric: string;
  isRank: boolean;
  label: string;
  unit: Unit;
  direction: Direction;
}

/** Build the columns of the comparison table from config entries like "pe" or "rank:pe". */
export function compareSpecs(b: SectorBundle, entries: string[]): CompareSpec[] {
  return entries
    .map((e) => {
      const isRank = e.startsWith('rank:');
      const metric = isRank ? e.slice(5) : e;
      if (!b.has(metric)) return null;
      const def = b.metric(metric);
      const short = def.short && def.short.length <= 4 ? def.short : def.label;
      return {
        id: e,
        metric,
        isRank,
        label: isRank ? `${short.replace(' (TTM)', '')} rank` : def.label,
        unit: def.unit,
        direction: def.direction,
      } satisfies CompareSpec;
    })
    .filter((x): x is CompareSpec => x !== null);
}

export function compareRows(b: SectorBundle, specs: CompareSpec[], period: string): CompareRow[] {
  const rows: CompareRow[] = b.companies.map((c) => ({ ticker: c.ticker, name: c.name, fyEndMonth: c.fyEndMonth, cells: {}, ranks: {} }));
  for (const s of specs) {
    if (s.isRank) continue;
    for (const r of rows) r.cells[s.id] = b.cell(r.ticker, period, s.metric);
  }
  // Rank 1 = cheapest, among positive values only (as in the research workbook).
  for (const s of specs.filter((x) => x.isRank)) {
    const vals = rows.map((r) => ({ r, v: b.value(r.ticker, period, s.metric) })).filter((x) => x.v !== null && x.v > 0);
    vals.sort((a, b) => (s.direction === 'higher' ? b.v! - a.v! : a.v! - b.v!));
    for (const r of rows) r.ranks[s.id] = null;
    vals.forEach((x, i) => { x.r.ranks[s.id] = i + 1; });
  }
  return rows;
}

/**
 * Heat colour by position within the column: the best value gets the strongest
 * green tint, the worst the strongest red. Valuation: lower = better (cheaper);
 * debt to equity: lower = better; everything else: higher = better.
 */
function heat(values: number[], v: number, direction: Direction, positiveOnly: boolean): CSSProperties | undefined {
  if (direction === 'neutral') return undefined;
  const pool = positiveOnly ? values.filter((x) => x > 0) : values;
  if (positiveOnly && v <= 0) return undefined;
  if (pool.length < 3) return undefined;
  const sorted = [...pool].sort((a, b) => a - b);
  const rank = sorted.indexOf(v);
  let t = rank / (sorted.length - 1); // 0 = lowest
  if (direction === 'higher') t = 1 - t; // 0 = best
  const strength = Math.abs(t - 0.5) * 2; // 0 in the middle, 1 at the ends
  if (strength < 0.2) return undefined;
  const pct = Math.round(6 + strength * 22);
  const col = t < 0.5 ? 'var(--pos)' : 'var(--neg)';
  return { backgroundColor: `color-mix(in oklab, ${col} ${pct}%, transparent)` };
}

export function compareColumns(b: SectorBundle, specs: CompareSpec[], rows: CompareRow[], period: string, onPick?: (t: string) => void): Column<CompareRow>[] {
  const annual = period.startsWith('FY');
  const cols: Column<CompareRow>[] = [
    {
      key: 'company', header: 'Company', exportHeader: 'Company', align: 'left', sticky: true, minWidth: 92,
      render: (r) => (
        <button type="button" onClick={(e) => { e.stopPropagation(); onPick?.(r.ticker); }} className="text-left font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline" title={r.name}>
          {r.ticker}
        </button>
      ),
      exportValue: (r) => `${r.ticker} · ${r.name}`,
      sortValue: (r) => r.ticker,
    },
  ];
  if (annual) {
    cols.push({
      key: 'fyend', header: 'FY end', align: 'left',
      render: (r) => <span className="text-muted">{b.companyByTicker.get(r.ticker)?.annualStatus[period] && b.companyByTicker.get(r.ticker)!.annualStatus[period] !== 'Complete' ? 'in progress' : fyEndLabel(period, r.fyEndMonth)}</span>,
      exportValue: (r) => fyEndLabel(period, r.fyEndMonth),
      sortValue: (r) => r.fyEndMonth,
    });
  }
  for (const s of specs) {
    if (s.isRank) {
      cols.push({
        key: s.id, header: s.label, sub: '1 = cheapest', align: 'center',
        render: (r) => (r.ranks[s.id] === null ? <span className="text-faint">—</span> : <span className="num font-semibold text-ink-2">{r.ranks[s.id]}</span>),
        exportValue: (r) => r.ranks[s.id],
        sortValue: (r) => (r.ranks[s.id] === null ? null : -r.ranks[s.id]!),
      });
      continue;
    }
    const nums = rows.map((r) => r.cells[s.id]).filter((c) => c.s === 'ok').map((c) => c.v!);
    const positiveOnly = s.unit === 'x' && s.direction === 'lower';
    cols.push({
      key: s.id,
      header: s.label.replace(' (TTM)', ''),
      exportHeader: s.label,
      sub: `${UNIT_LABEL[s.unit] || ''}${s.label.includes('TTM') ? ' · TTM' : ''}`.replace(/^ · /, ''),
      render: (r) => {
        const c = r.cells[s.id];
        return c.s === 'ok' ? fmt(c.v, s.unit) : <span className="text-faint">{STATUS_TEXT[c.s]}</span>;
      },
      title: (r) => (r.cells[s.id].s === 'ok' ? undefined : STATUS_HELP[r.cells[s.id].s]),
      cellStyle: (r) => (r.cells[s.id].s === 'ok' ? heat(nums, r.cells[s.id].v!, s.direction, positiveOnly) : undefined),
      exportValue: (r) => {
        const c = r.cells[s.id];
        if (c.s !== 'ok') return STATUS_TEXT[c.s] === '—' ? '' : STATUS_TEXT[c.s];
        return s.unit === 'pct' ? +(c.v! * 100).toFixed(2) : +c.v!.toFixed(2);
      },
      sortValue: (r) => (r.cells[s.id].s === 'ok' ? r.cells[s.id].v : null),
    });
  }
  return cols;
}

export function compareMedians(specs: CompareSpec[], rows: CompareRow[]) {
  const out: Record<string, string> = {};
  for (const s of specs) {
    if (s.isRank) continue;
    const xs = rows.map((r) => r.cells[s.id]).filter((c) => c.s === 'ok').map((c) => c.v!);
    out[s.id] = fmt(median(xs), s.unit);
  }
  return out;
}

/**
 * Phone-friendly alternative to the wide comparison table: pick one measure and see
 * every company ranked best-first, with a bar, the value and the sector median.
 */
export function RankedList({ specs, rows, onPick, initial }: { specs: CompareSpec[]; rows: CompareRow[]; onPick: (t: string) => void; initial?: string }) {
  const metrics = specs.filter((s) => !s.isRank);
  const [id, setId] = useState(initial && metrics.some((m) => m.id === initial) ? initial : metrics[0]?.id);
  const spec = metrics.find((m) => m.id === id) ?? metrics[0];
  if (!spec) return null;
  const positiveOnly = spec.unit === 'x' && spec.direction === 'lower';
  const ok = rows.filter((r) => r.cells[spec.id]?.s === 'ok' && (!positiveOnly || r.cells[spec.id].v! > 0));
  const rest = rows.filter((r) => !ok.includes(r));
  const sorted = [...ok].sort((a, b) => (spec.direction === 'lower' ? a.cells[spec.id].v! - b.cells[spec.id].v! : b.cells[spec.id].v! - a.cells[spec.id].v!));
  const vals = sorted.map((r) => r.cells[spec.id].v!);
  const med = median(vals);
  // Outliers (e.g. a 120x P/E) are capped so they don't flatten every other bar; the value shows the truth.
  const r = clippedRange(vals, { includeZero: true, q: 0.85, pad: 1 });
  const lo = r.min, hi = r.max;
  const span = hi - lo || 1;
  const x = (v: number) => ((Math.min(hi, Math.max(lo, v)) - lo) / span) * 100;
  return (
    <div className="px-2 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <label className="flex items-center gap-2 text-[12.5px] text-muted">
          Rank by
          <select
            value={spec.id}
            onChange={(e) => setId(e.target.value)}
            className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium text-ink"
          >
            {metrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <span className="text-[11.5px] text-faint">{spec.direction === 'lower' ? 'Lowest (cheapest) first' : spec.direction === 'higher' ? 'Highest first' : 'Largest first'} · median {fmt(med, spec.unit)}</span>
      </div>
      <ol className="divide-y divide-line rounded-lg border border-line">
        {sorted.map((r, i) => {
          const v = r.cells[spec.id].v!;
          const style = heat(vals, v, spec.direction, positiveOnly);
          return (
            <li key={r.ticker}>
              <button type="button" onClick={() => onPick(r.ticker)} className="grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 active:bg-surface-3">
                <span className="num text-[12px] font-semibold text-faint">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px]"><b className="font-semibold text-ink">{r.ticker}</b> <span className="text-muted">{r.name}</span></span>
                  <span aria-hidden className="relative mt-1.5 block h-1.5 rounded-full bg-surface-3">
                    <span className="absolute inset-y-0 rounded-full" style={{ left: `${Math.min(x(0), x(v))}%`, width: `${Math.max(1.5, Math.abs(x(v) - x(0)))}%`, background: style?.backgroundColor ? style.backgroundColor.replace(/\d+%, transparent/, '70%, transparent') : 'var(--data-2)' }} />
                    {med !== null && <span className="absolute -inset-y-1 w-px bg-muted" style={{ left: `${x(med)}%` }} />}
                  </span>
                </span>
                <span className={`num text-[13.5px] font-semibold ${v < 0 && spec.direction !== 'neutral' ? 'text-neg' : 'text-ink'}`}>{fmt(v, spec.unit)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {rest.length > 0 && (
        <p className="mt-2 text-[12px] text-muted">
          Not ranked: {rest.map((r) => `${r.ticker} (${r.cells[spec.id]?.s === 'ok' ? 'negative' : STATUS_TEXT[r.cells[spec.id]?.s ?? 'blank'] === '—' ? 'no balance sheet' : STATUS_TEXT[r.cells[spec.id].s]})`).join(', ')}.
        </p>
      )}
    </div>
  );
}
