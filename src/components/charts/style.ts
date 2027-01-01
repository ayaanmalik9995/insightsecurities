import type { Palette } from '../../lib/theme';
import type { Unit } from '../../lib/types';

/** Shared ECharts styling so every chart reads as one system. */
export function axisCommon(p: Palette) {
  return {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: p.muted, fontSize: 11, fontFamily: p.font, hideOverlap: true },
    splitLine: { show: true, lineStyle: { color: p.grid, width: 1 } },
    nameTextStyle: { color: p.faint, fontSize: 11, fontFamily: p.font },
  };
}

export function categoryAxisCommon(p: Palette) {
  return {
    axisLine: { show: true, lineStyle: { color: p.lineStrong } },
    axisTick: { show: false },
    axisLabel: { color: p.muted, fontSize: 11, fontFamily: p.font, hideOverlap: true },
    splitLine: { show: false },
  };
}

export function tooltipBase(p: Palette) {
  return {
    backgroundColor: p.surface,
    borderColor: p.line,
    borderWidth: 1,
    padding: 0,
    className: 'ins-tooltip',
    textStyle: { color: p.ink, fontFamily: p.font, fontSize: 12 },
    extraCssText: 'max-width: 300px; white-space: normal;',
    confine: true,
    transitionDuration: 0.12,
  };
}

/** Small drawn up/down marker for canvas tooltips (HTML strings cannot host React icons). */
const tri = (color: string, up: boolean) =>
  `<svg width="8" height="8" viewBox="0 0 8 8" style="display:inline-block;margin-right:3px;vertical-align:0"><path d="${up ? 'M4 1 L7.5 7 L0.5 7 Z' : 'M4 7 L7.5 1 L0.5 1 Z'}" fill="${color}"/></svg>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface TipRow {
  label: string;
  value: string;
  color?: string;
  /** Change text with sign; coloured by the sign. */
  change?: string | null;
  changeTone?: 'pos' | 'neg' | 'neutral';
  bold?: boolean;
}

/** Tooltip body: heading and rows (value + change). */
export function tipHTML(p: Palette, title: string, subtitle: string | null, rows: TipRow[]) {
  const r = rows
    .map((row) => {
      const dot = row.color ? `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${row.color};margin-right:7px;flex:none"></span>` : '';
      const tone = row.changeTone === 'pos' ? p.pos : row.changeTone === 'neg' ? p.neg : p.muted;
      const arrow = row.changeTone === 'pos' ? tri(tone, true) : row.changeTone === 'neg' ? tri(tone, false) : '';
      const ch = row.change ? `<span style="color:${tone};font-size:11px;margin-left:8px;white-space:nowrap">${arrow}${esc(row.change)}</span>` : '';
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:2px 0">
        <span style="display:flex;align-items:center;color:${p.ink2};min-width:0">${dot}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(row.label)}</span></span>
        <span class="num" style="font-weight:${row.bold ? 600 : 500};color:${p.ink};white-space:nowrap">${esc(row.value)}${ch}</span></div>`;
    })
    .join('');
  return `<div style="padding:10px 12px;min-width:180px">
    <div style="font-weight:600;color:${p.ink};font-size:12.5px;margin-bottom:${subtitle ? 1 : 6}px">${esc(title)}</div>
    ${subtitle ? `<div style="color:${p.muted};font-size:11px;margin-bottom:6px">${esc(subtitle)}</div>` : ''}
    ${r}
  </div>`;
}

export const tone = (v: number | null | undefined, direction: 'higher' | 'lower' | 'neutral' = 'higher'): 'pos' | 'neg' | 'neutral' => {
  if (v === null || v === undefined || v === 0 || direction === 'neutral') return 'neutral';
  const good = direction === 'higher' ? v > 0 : v < 0;
  return good ? 'pos' : 'neg';
};

/** Nice axis bounds that clip outliers: returns [min, max] covering ~95% of values with headroom. */
export function clippedRange(values: number[], { includeZero = true, q = 0.9, pad = 1.25 } = {}): { min: number; max: number; clipped: boolean } {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return { min: 0, max: 1, clipped: false };
  const pick = (f: number) => xs[Math.min(xs.length - 1, Math.max(0, Math.round(f * (xs.length - 1))))];
  let lo = xs[0], hi = xs[xs.length - 1];
  const qlo = pick(1 - q), qhi = pick(q);
  const spread = Math.max(Math.abs(qhi - qlo), 1e-9);
  let clipped = false;
  if (hi > qhi + spread * 1.5) { hi = qhi + spread * 0.6; clipped = true; }
  if (lo < qlo - spread * 1.5) { lo = qlo - spread * 0.6; clipped = true; }
  if (includeZero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const span = hi - lo || 1;
  return { min: lo < 0 ? lo - span * (pad - 1) * 0.5 : lo, max: hi + span * (pad - 1) * 0.5, clipped };
}

/**
 * A value axis whose labels are always whole numbers: round, even steps (1, 2, 2.5 or 5 times a
 * power of ten) in whichever unit (mn, bn, tn) makes each step a whole number. Steps never go
 * below 1 mn, 1%, 1x or Rs 1, so no label needs a decimal place.
 */
export function wholeAxis(values: (number | null | undefined)[], unit: Unit, o: { splits?: number; zero?: boolean; min?: number; max?: number } = {}) {
  const base = unit === 'pct' ? 0.01 : 1;
  const xs = values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v)).map((v) => v / base);
  let lo = o.min !== undefined ? o.min / base : Math.min(...(xs.length ? xs : [0]));
  let hi = o.max !== undefined ? o.max / base : Math.max(...(xs.length ? xs : [1]));
  if (o.zero ?? true) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / (o.splits ?? 5);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const whole = (m: number) => m !== 2.5 || (mag >= 10 && !(unit === 'pkr_mn' && Number.isInteger(Math.log10(mag) / 3)));
  const step = Math.max(1, ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw * 0.999 && whole(m)) ?? 10) * mag);
  const min = Math.floor(lo / step + 1e-6) * step, max = Math.ceil(hi / step - 1e-6) * step;
  const [div, suffix] = unit !== 'pkr_mn' ? [1, unit === 'pct' ? '%' : unit === 'x' ? 'x' : ''] : step % 1e6 === 0 ? [1e6, ' tn'] : step % 1e3 === 0 ? [1e3, ' bn'] : [1, ' mn'];
  const label = (v: number) => {
    const n = Math.round(v / base / div);
    return n === 0 ? `0${suffix.trim() === '%' ? '%' : ''}` : `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-US')}${suffix}`;
  };
  return { min: min * base, max: max * base, interval: step * base, label };
}

// ------------------------------------------------------------------ bars with depth
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Mix a #rrggbb colour with white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number) {
  const to = amount > 0 ? 255 : 0, a = Math.abs(amount);
  return `#${rgb(hex).map((c) => Math.round(c + (to - c) * a).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Bars that read as solid columns: lit from the left (or from above when they lie flat), with a
 * rounded end and a soft shadow. The length and the edges stay exact, so values are read as before.
 */
export function solidBar(p: Palette, color: string, o: { negative?: boolean; flat?: boolean; round?: number } = {}) {
  const dark = p.theme === 'dark';
  const r = o.round ?? 4;
  const stops = [
    { offset: 0, color: shade(color, dark ? -0.1 : 0.16) },
    { offset: 0.28, color: shade(color, dark ? 0.3 : 0.42) },
    { offset: 0.62, color },
    { offset: 1, color: shade(color, dark ? -0.42 : -0.34) },
  ];
  return {
    color: { type: 'linear' as const, x: 0, y: 0, x2: o.flat ? 0 : 1, y2: o.flat ? 1 : 0, colorStops: stops },
    borderRadius: o.flat ? (o.negative ? [r, 0, 0, r] : [0, r, r, 0]) : o.negative ? [0, 0, r, r] : [r, r, 0, 0],
    shadowColor: dark ? 'rgba(0,0,0,0.55)' : 'rgba(16,40,28,0.28)',
    shadowBlur: 5,
    shadowOffsetX: o.flat ? 0 : 2,
    shadowOffsetY: o.flat ? 2 : 0,
  };
}

/**
 * Date labels for a row of bars, one under every bar: on one line when there is room, on two
 * lines ("Sep" over "26") when it is tighter, upright when it is tighter still.
 */
export function everyBarDated(p: Palette, labels: string[], width: number) {
  const pitch = Math.max(1, width - 62) / Math.max(1, labels.length);
  const longest = Math.max(0, ...labels.map((l) => l.length));
  const mode = pitch >= longest * 6.4 + 4 ? 'line' : pitch >= 21 && longest > 4 ? 'two' : pitch >= 26 ? 'line' : 'upright';
  return {
    ...categoryAxisCommon(p),
    axisLabel: {
      ...categoryAxisCommon(p).axisLabel,
      hideOverlap: false,
      interval: 0,
      color: p.ink2,
      fontSize: mode === 'upright' ? Math.min(10.5, Math.max(8.5, pitch - 1.5)) : 10.5,
      lineHeight: mode === 'two' ? 13 : undefined,
      rotate: mode === 'upright' ? 90 : 0,
      margin: mode === 'upright' ? 6 : 8,
      formatter: mode === 'two' ? (v: string) => v.replace(' ', '\n') : undefined,
    },
  };
}
