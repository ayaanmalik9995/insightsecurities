import { useState, type CSSProperties } from 'react';
import type { SectorBundle } from '../lib/data';
import { average } from '../lib/data';
import { fmt, STATUS_HELP, STATUS_TEXT } from '../lib/format';
import { fyEndLabel } from '../lib/periods';
import type { Column } from './ui/DataTable';
import { clippedRange } from './charts/style';
import type { Cell, Direction, Unit } from '../lib/types';

export interface CompareRow {
  ticker: string;
  name: string;
  fyEndMonth: number;
  cells: Record<string, Cell>;
}

export interface CompareSpec {
  id: string;
  label: string;
  unit: Unit;
  direction: Direction;
}

/** Ratios of positive amounts (P/E, P/B…), where only values above zero can be ranked or averaged. */
const positiveOnly = (s: CompareSpec) => s.unit === 'x' && s.direction === 'lower';

/** Build the columns of the comparison table from the metric ids in the config. "(TTM)" is dropped: the switch above the table says it. */
export function compareSpecs(b: SectorBundle, entries: string[]): CompareSpec[] {
  return entries.filter((id) => b.has(id)).map((id) => {
    const def = b.metric(id);
    return { id, label: def.label.replace(' (TTM)', ''), unit: def.unit, direction: def.direction };
  });
}

export function compareRows(b: SectorBundle, specs: CompareSpec[], period: string): CompareRow[] {
  const rows: CompareRow[] = b.companies.map((c) => ({ ticker: c.ticker, name: c.name, fyEndMonth: c.fyEndMonth, cells: {} }));
  for (const s of specs) {
    for (const r of rows) r.cells[s.id] = b.cell(r.ticker, period, s.id);
  }
  return rows;
}

/**
 * Heat colour by position within the column: the best value gets the strongest
 * green tint, the worst the strongest red. Valuation: lower = better (cheaper);
 * everything else: higher = better.
 */
function heat(values: number[], v: number, direction: Direction, aboveZero: boolean): CSSProperties | undefined {
  if (direction === 'neutral') return undefined;
  const pool = aboveZero ? values.filter((x) => x > 0) : values;
  if (aboveZero && v <= 0) return undefined;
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
  const cols: Column<CompareRow>[] = [
    {
      key: 'company', header: 'Company', align: 'left', sticky: true, minWidth: 92,
      render: (r) => (
        <button type="button" onClick={(e) => { e.stopPropagation(); onPick?.(r.ticker); }} className="text-left font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline" title={r.name}>
          {r.ticker}
        </button>
      ),
      sortValue: (r) => r.ticker,
    },
  ];
  if (period.startsWith('FY')) {
    cols.push({
      key: 'fyend', header: 'FY end', align: 'left',
      render: (r) => <span className="text-muted">{b.companyByTicker.get(r.ticker)?.annualStatus[period] && b.companyByTicker.get(r.ticker)!.annualStatus[period] !== 'Complete' ? 'in progress' : fyEndLabel(period, r.fyEndMonth)}</span>,
      sortValue: (r) => r.fyEndMonth,
    });
  }
  for (const s of specs) {
    const nums = rows.map((r) => r.cells[s.id]).filter((c) => c.s === 'ok').map((c) => c.v!);
    cols.push({
      key: s.id,
      header: twoLines(s.label),
      render: (r) => {
        const c = r.cells[s.id];
        return c.s === 'ok' ? fmt(c.v, s.unit) : <span className="text-faint">{STATUS_TEXT[c.s]}</span>;
      },
      title: (r) => (r.cells[s.id].s === 'ok' ? undefined : STATUS_HELP[r.cells[s.id].s]),
      cellStyle: (r) => (r.cells[s.id].s === 'ok' ? heat(nums, r.cells[s.id].v!, s.direction, positiveOnly(s)) : undefined),
      sortValue: (r) => (r.cells[s.id].s === 'ok' ? r.cells[s.id].v : null),
    });
  }
  return cols;
}

/** "Revenue growth (YoY)" → "Revenue" over "growth YoY", so every heading breaks the same way. */
function twoLines(label: string) {
  const [first, ...rest] = label.replace(/[()]/g, '').split(' ');
  return <><span className="block whitespace-nowrap">{first}</span>{rest.length > 0 && <span className="block whitespace-nowrap">{rest.join(' ')}</span>}</>;
}

export function compareAverages(specs: CompareSpec[], rows: CompareRow[]) {
  return Object.fromEntries(specs.map((s) => {
    const xs = rows.map((r) => r.cells[s.id]).filter((c) => c.s === 'ok' && (!positiveOnly(s) || c.v! > 0)).map((c) => c.v!);
    return [s.id, fmt(average(xs), s.unit)];
  }));
}

/**
 * Phone-friendly alternative to the wide comparison table: pick one measure and see
 * every company ranked best-first, with a bar, the value and the sector average.
 */
export function RankedList({ specs, rows, onPick, initial }: { specs: CompareSpec[]; rows: CompareRow[]; onPick: (t: string) => void; initial?: string }) {
  const metrics = specs;
  const [id, setId] = useState(initial && metrics.some((m) => m.id === initial) ? initial : metrics[0]?.id);
  const spec = metrics.find((m) => m.id === id) ?? metrics[0];
  if (!spec) return null;
  const ok = rows.filter((r) => r.cells[spec.id]?.s === 'ok' && (!positiveOnly(spec) || r.cells[spec.id].v! > 0));
  const rest = rows.filter((r) => !ok.includes(r));
  const sorted = [...ok].sort((a, b) => (spec.direction === 'lower' ? a.cells[spec.id].v! - b.cells[spec.id].v! : b.cells[spec.id].v! - a.cells[spec.id].v!));
  const vals = sorted.map((r) => r.cells[spec.id].v!);
  const avg = average(vals);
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
        <span className="text-[11.5px] text-faint">{spec.direction === 'lower' ? 'Lowest (cheapest) first' : spec.direction === 'higher' ? 'Highest first' : 'Largest first'} · average {fmt(avg, spec.unit)}</span>
      </div>
      <ol className="divide-y divide-line rounded-lg border border-line">
        {sorted.map((r, i) => {
          const v = r.cells[spec.id].v!;
          const style = heat(vals, v, spec.direction, positiveOnly(spec));
          return (
            <li key={r.ticker}>
              <button type="button" onClick={() => onPick(r.ticker)} className="grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 active:bg-surface-3">
                <span className="num text-[12px] font-semibold text-faint">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px]"><b className="font-semibold text-ink">{r.ticker}</b> <span className="text-muted">{r.name}</span></span>
                  <span aria-hidden className="relative mt-1.5 block h-1.5 rounded-full bg-surface-3">
                    <span className="absolute inset-y-0 rounded-full" style={{ left: `${Math.min(x(0), x(v))}%`, width: `${Math.max(1.5, Math.abs(x(v) - x(0)))}%`, background: style?.backgroundColor ? style.backgroundColor.replace(/\d+%, transparent/, '70%, transparent') : 'var(--data-2)' }} />
                    {avg !== null && <span className="absolute -inset-y-1 w-px bg-muted" style={{ left: `${x(avg)}%` }} />}
                  </span>
                </span>
                <span className={`num text-[13.5px] font-semibold ${v < 0 && spec.direction !== 'neutral' ? 'text-neg' : 'text-ink'}`}>{fmt(v, spec.unit)}</span>
              </button>
            </li>
          );
        })}
        {rest.map((r) => (
          <li key={r.ticker}>
            <button type="button" onClick={() => onPick(r.ticker)} className="grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 active:bg-surface-3">
              <span />
              <span className="block truncate text-[13.5px]"><b className="font-semibold text-ink">{r.ticker}</b> <span className="text-muted">{r.name}</span></span>
              <span className="num text-[13.5px] text-faint" title={STATUS_HELP[r.cells[spec.id]?.s ?? 'blank'] || undefined}>{r.cells[spec.id]?.s === 'ok' ? fmt(r.cells[spec.id].v, spec.unit) : STATUS_TEXT[r.cells[spec.id]?.s ?? 'blank']}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
