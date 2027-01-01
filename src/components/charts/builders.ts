import type { EChartsOption } from './echarts';
import type { Palette } from '../../lib/theme';
import type { Status, Unit } from '../../lib/types';
import { fmt, fmtChange, STATUS_HELP, STATUS_TEXT } from '../../lib/format';
import { periodAxis, periodLabel } from '../../lib/periods';
import { axisCommon, categoryAxisCommon, clippedRange, everyBarDated, solidBar, tipHTML, tone, tooltipBase, wholeAxis, type TipRow } from './style';
import { average } from '../../lib/data';

/** Spread into a value axis to give it whole-number labels. */
export const valueAxis = (p: Palette, w: ReturnType<typeof wholeAxis>) => ({ type: 'value' as const, ...axisCommon(p), min: w.min, max: w.max, interval: w.interval, axisLabel: { ...axisCommon(p).axisLabel, formatter: w.label } });

export interface TimePoint {
  p: string;
  v: number | null;
  s?: Status;
  /** YoY change, shown in the tooltip. */
  yoy?: number | null;
  yoyKind?: 'pct' | 'pp';
  /** Extra context rows for the tooltip. */
  extra?: TipRow[];
  subtitle?: string;
}

/** Columns over time: flows (revenue, profit). Bars start at zero; losses fall below it in the negative colour. */
export function columnsOverTime(p: Palette, o: { name: string; unit: Unit; points: TimePoint[]; highlightLast?: boolean; width: number }): EChartsOption {
  const data = o.points.map((pt, i) => ({
    value: pt.v,
    itemStyle: solidBar(p, pt.v !== null && pt.v < 0 ? p.neg : o.highlightLast && i === o.points.length - 1 ? p.brand : p.bar, { negative: pt.v !== null && pt.v < 0 }),
  }));
  return {
    grid: { left: 8, right: 8, top: 16, bottom: 4, containLabel: true },
    xAxis: { type: 'category', data: o.points.map((pt) => periodAxis(pt.p)), ...everyBarDated(p, o.points.map((pt) => periodAxis(pt.p)), o.width) },
    yAxis: valueAxis(p, wholeAxis(o.points.map((pt) => pt.v), o.unit)),
    tooltip: {
      ...tooltipBase(p),
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: p.theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(16,26,21,0.04)' } },
      formatter: (params: unknown) => {
        const i = (params as { dataIndex: number }[])[0].dataIndex;
        const pt = o.points[i];
        const rows: TipRow[] = [{ label: o.name, value: pt.v === null ? (pt.s ? STATUS_TEXT[pt.s] : '—') : fmt(pt.v, o.unit, { currency: o.unit === 'pkr_mn', compact: false }), bold: true }];
        if (pt.yoy !== undefined) rows.push({ label: 'YoY', value: fmtChange(pt.yoy, pt.yoyKind ?? 'pct'), changeTone: tone(pt.yoy) });
        if (pt.extra) rows.push(...pt.extra);
        return tipHTML(p, periodLabel(pt.p), pt.subtitle ?? null, rows);
      },
    },
    series: [{ type: 'bar', name: o.name, data, barMaxWidth: 26, barCategoryGap: '30%', universalTransition: true }],
  };
}

export interface LineSeries {
  name: string;
  color: string;
  points: TimePoint[];
  dashed?: boolean;
  width?: number;
  /** Faint context line (e.g. sector average). */
  ghost?: boolean;
}

/** Lines over time with end labels instead of a legend. Gaps stay gaps. */
export function linesOverTime(p: Palette, o: { unit: Unit; periods: string[]; series: LineSeries[]; endLabels?: boolean; zeroLine?: boolean; yMin?: number; narrow?: boolean }): EChartsOption {
  const idx = new Map(o.periods.map((pp, i) => [pp, i]));
  return {
    grid: { left: 8, right: o.endLabels && !o.narrow ? 118 : 12, top: 16, bottom: 4, containLabel: true },
    xAxis: { type: 'category', data: o.periods.map(periodAxis), boundaryGap: false, ...categoryAxisCommon(p) },
    yAxis: valueAxis(p, wholeAxis(o.series.flatMap((s) => s.points.map((x) => x.v)), o.unit, { zero: o.yMin === 0 || o.zeroLine })),
    tooltip: {
      ...tooltipBase(p),
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: p.lineStrong, width: 1 } },
      formatter: (params: unknown) => {
        const i = (params as { dataIndex: number }[])[0].dataIndex;
        const period = o.periods[i];
        const rows: TipRow[] = o.series.map((s) => {
          const pt = s.points.find((x) => x.p === period);
          return {
            label: s.name,
            color: s.color,
            value: !pt ? '—' : pt.v === null ? (pt.s ? STATUS_TEXT[pt.s] : '—') : fmt(pt.v, o.unit),
            change: pt?.yoy !== undefined && pt?.yoy !== null ? fmtChange(pt.yoy, pt.yoyKind ?? 'pct') : null,
            changeTone: tone(pt?.yoy ?? null),
          };
        });
        return tipHTML(p, periodLabel(period), null, rows);
      },
    },
    series: o.series.map((s) => {
      const data: (number | null)[] = o.periods.map(() => null);
      for (const pt of s.points) { const i = idx.get(pt.p); if (i !== undefined) data[i] = pt.v; }
      let last = data.length - 1;
      while (last >= 0 && data[last] === null) last--;
      // A value with gaps on both sides has no line to sit on, so it gets a dot.
      const lone = data.flatMap((v, i) => (v !== null && (data[i - 1] ?? null) === null && (data[i + 1] ?? null) === null ? [{ coord: [i, v] as [number, number] }] : []));
      return {
        type: 'line' as const,
        name: s.name,
        data,
        connectNulls: false,
        showSymbol: false,
        symbolSize: 6,
        smooth: false,
        lineStyle: { color: s.color, width: s.width ?? (s.ghost ? 1.5 : 2), type: s.dashed ? ('dashed' as const) : ('solid' as const), opacity: s.ghost ? 0.8 : 1 },
        itemStyle: { color: s.color },
        emphasis: { focus: 'series' as const, lineStyle: { width: (s.width ?? 2) + 0.5 } },
        endLabel: o.endLabels && !o.narrow ? {
          show: true,
          // One line when it fits beside the chart, so stacked labels do not run into the dates below.
          formatter: () => { const v = last >= 0 ? fmt(data[last], o.unit) : ''; return `${s.name}${s.name.length + v.length < 17 ? ' ' : '\n'}${v}`; },
          color: s.ghost ? p.muted : s.color,
          fontSize: 11,
          fontWeight: 600,
          lineHeight: 14,
          distance: 8,
        } : undefined,
        labelLayout: { moveOverlap: 'shiftY' as const },
        markPoint: lone.length ? { silent: true, symbol: 'circle', symbolSize: 7, itemStyle: { color: s.color }, label: { show: false }, data: lone } : undefined,
        markLine: o.zeroLine ? { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: p.lineStrong, width: 1, type: 'solid' as const }, data: [{ yAxis: 0 }] } : undefined,
        universalTransition: true,
      };
    }),
  };
}

export interface RankRow {
  ticker: string;
  name: string;
  v: number | null;
  s: Status;
}

/** Ranked horizontal bars. Negative values go left in the negative colour; the selected company is amber. */
export function rankedBars(p: Palette, o: { rows: RankRow[]; unit: Unit; direction: 'higher' | 'lower' | 'neutral'; average?: number | null; highlight?: string | null; periodText: string; metricName: string }): EChartsOption {
  const ok = o.rows.filter((r) => r.v !== null).sort((a, b) => (o.direction === 'lower' ? a.v! - b.v! : b.v! - a.v!));
  const ordered = [...ok].reverse(); // ECharts draws category axis bottom-up
  const cut = clippedRange(ok.map((r) => r.v!), { includeZero: true, q: 0.92, pad: 1 });
  const range = wholeAxis([], o.unit, { min: cut.min, max: cut.max, splits: 5 });
  return {
    grid: { left: 4, right: 52, top: 22, bottom: 4, containLabel: true },
    xAxis: valueAxis(p, range),
    yAxis: {
      type: 'category',
      triggerEvent: true, // company names open the company page, like the bars
      data: ordered.map((r) => r.ticker),
      ...categoryAxisCommon(p),
      axisLine: { show: false },
      axisLabel: {
        color: p.ink2,
        fontSize: 11.5,
        fontWeight: 500,
        fontFamily: p.font,
        formatter: (t: string) => (t === o.highlight ? `{hl|${t}}` : t),
        rich: { hl: { color: p.accentInk, fontWeight: 700, fontSize: 11.5 } },
      },
    },
    tooltip: {
      ...tooltipBase(p),
      trigger: 'item',
      formatter: (params: unknown) => {
        const r = ordered[(params as { dataIndex: number }).dataIndex];
        const rank = ok.findIndex((x) => x.ticker === r.ticker) + 1;
        const rows: TipRow[] = [
          { label: o.metricName, value: fmt(r.v, o.unit), bold: true },
          { label: 'Rank in sector', value: `${rank} of ${ok.length}` },
        ];
        if (o.average !== undefined && o.average !== null) rows.push({ label: 'Sector average', value: fmt(o.average, o.unit) });
        return tipHTML(p, `${r.ticker} · ${r.name}`, o.periodText, rows);
      },
    },
    series: [{
      type: 'bar',
      data: ordered.map((r) => {
        const clippedHi = r.v! > range.max, clippedLo = r.v! < range.min;
        return {
          value: Math.max(range.min, Math.min(range.max, r.v!)),
          itemStyle: {
            ...solidBar(p, r.ticker === o.highlight ? p.accent : r.v! < 0 ? p.neg : p.bar, { flat: true, negative: r.v! < 0 }),
            decal: clippedHi || clippedLo ? { symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [2, 3], rotation: -Math.PI / 4, color: 'rgba(255,255,255,0.35)' } : undefined,
          },
          label: {
            show: true,
            position: 'right' as const,
            formatter: () => `${fmt(r.v, o.unit)}`,
            color: r.ticker === o.highlight ? p.accentInk : p.ink2,
            fontSize: 11,
            fontWeight: 600,
            fontFamily: p.font,
            distance: 3,
            padding: [1, 3],
            backgroundColor: p.surface, // keeps the figure readable where the average line passes behind it
          },
        };
      }),
      barMaxWidth: 15,
      barCategoryGap: '34%',
      cursor: 'pointer',
      markLine: o.average !== undefined && o.average !== null ? {
        silent: true,
        precision: 6, // ECharts would round 10.5% to 11%
        z: 1,
        symbol: 'none',
        lineStyle: { color: p.muted, type: 'dashed', width: 1 },
        label: { show: true, position: 'end', formatter: 'average', color: p.muted, fontSize: 10, fontFamily: p.font },
        data: [{ xAxis: Math.max(range.min, Math.min(range.max, o.average)) }],
      } : undefined,
      universalTransition: true,
    }],
  };
}

/** Tiny trend line for KPI cards: no axes, last point marked. */
export function sparkline(_p: Palette, values: (number | null)[], color: string): EChartsOption {
  const last = values.length - 1;
  return {
    animationDuration: 700,
    grid: { left: 2, right: 4, top: 4, bottom: 4 },
    xAxis: { type: 'category', show: false, boundaryGap: false, data: values.map((_, i) => i) },
    yAxis: { type: 'value', show: false, scale: true },
    tooltip: { show: false },
    series: [{
      type: 'line',
      data: values.map((v, i) => (i === last ? { value: v, symbol: 'circle', symbolSize: 5, itemStyle: { color } } : v)),
      showSymbol: false,
      smooth: false,
      lineStyle: { width: 1.5, color },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${color}33` }, { offset: 1, color: `${color}00` }] } },
      silent: true,
    }],
  };
}

export const statusNote = (s: Status) => STATUS_HELP[s];

export interface BubbleRow {
  ticker: string;
  name: string;
  x: number;
  y: number;
  size: number | null;
}

/**
 * Valuation map: x = quality (e.g. ROE), y = price (e.g. P/E), bubble = market cap.
 * Dashed lines at the sector averages split it into four quadrants; the
 * "cheap and strong" corner (low y, high x) is tinted. Off-scale points are
 * pinned to the edge with an arrow so outliers never flatten everyone else.
 */
export function valuationBubbles(p: Palette, o: {
  rows: BubbleRow[]; xUnit: Unit; yUnit: Unit; sizeUnit: Unit; xName: string; yName: string; sizeName: string;
  periodText: string; highlight?: string | null; narrow?: boolean;
}): EChartsOption {
  const xs = o.rows.map((r) => r.x), ys = o.rows.map((r) => r.y);
  const mx = average(xs) ?? 0, my = average(ys) ?? 0;
  const yr0 = clippedRange(ys, { includeZero: true, q: 0.85, pad: 1.18 });
  const yr = wholeAxis([], o.yUnit, { min: 0, max: yr0.max, splits: 5 });
  const xr = clippedRange(xs, { includeZero: false, q: 0.95, pad: 1.2 });
  const xa = wholeAxis([], o.xUnit, { min: xr.min, max: xr.max, splits: 6 });
  const xMin = xa.min, xMax = xa.max;
  const sizes = o.rows.map((r) => r.size ?? 0);
  const sMax = Math.max(...sizes, 1);
  const radius = (s: number | null) => 10 + Math.sqrt(Math.max(0, s ?? 0) / sMax) * (o.narrow ? 30 : 44);
  const quadrant = (r: BubbleRow) => (r.y <= my ? (r.x >= mx ? 'Cheap and strong' : 'Cheap and weak') : r.x >= mx ? 'Expensive and strong' : 'Expensive and weak');
  const corner = (text: string, side: { left: number } | { right: number }, top: string | number, tint: string) => ({
    type: 'text' as const, ...side, top, z: 0, silent: true,
    style: { text, fill: tint, font: `600 11px ${p.font}` },
  });
  // Neighbouring bubbles would print their tickers on top of each other, so each label takes the first free side.
  const plot = o.narrow ? { w: 290, h: 320 } : { w: 480, h: 440 };
  const pos = o.rows.map((r) => ({ x: ((Math.min(r.x, xMax) - xMin) / (xMax - xMin)) * plot.w, y: plot.h - (Math.min(r.y, yr.max) / yr.max) * plot.h, r: radius(r.size) / 2 }));
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  const hits = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const sides = o.rows.map((r, i) => {
    if (r.y > yr.max) return 'right' as const;
    const { x, y, r: rad } = pos[i];
    const w = r.ticker.length * 7.6 + 4, h = 13;
    const boxes = {
      top: { x: x - w / 2, y: y - rad - 4 - h, w, h },
      bottom: { x: x - w / 2, y: y + rad + 4, w, h },
      right: { x: x + rad + 4, y: y - h / 2, w, h },
      left: { x: x - rad - 4 - w, y: y - h / 2, w, h },
    };
    const score = (b: typeof boxes.top) => taken.filter((t) => hits(b, t)).length * 10 + pos.filter((q, j) => j !== i && hits(b, { x: q.x - q.r * 0.8, y: q.y - q.r * 0.8, w: q.r * 1.6, h: q.r * 1.6 })).length * 3 + (b.x < 0 || b.x + b.w > plot.w ? 10 : 0);
    const side = (Object.keys(boxes) as (keyof typeof boxes)[]).reduce((best, k) => (score(boxes[k]) < score(boxes[best]) ? k : best), 'top' as keyof typeof boxes);
    taken.push(boxes[side]);
    return side;
  });
  return {
    grid: { left: 30, right: 24, top: 28, bottom: 28, containLabel: true },
    xAxis: {
      ...valueAxis(p, xa), name: o.xName, nameLocation: 'middle', nameGap: 28,
      splitLine: { show: false },
    },
    yAxis: {
      ...valueAxis(p, yr), name: o.yName, nameLocation: 'middle', nameGap: 40,
    },
    graphic: o.narrow ? [] : [
      corner('Expensive and weak', { left: 70 }, 52, p.faint),
      corner('Expensive and strong', { right: 40 }, 52, p.faint),
      corner('Cheap and weak', { left: 70 }, '84%', p.faint),
      corner('Cheap and strong', { right: 40 }, '84%', p.brandInk),
    ],
    tooltip: {
      ...tooltipBase(p),
      trigger: 'item',
      formatter: (params: unknown) => {
        const r = o.rows[(params as { dataIndex: number }).dataIndex];
        const off = r.y > yr.max;
        return tipHTML(p, `${r.ticker} · ${r.name}`, `${o.periodText} · ${quadrant(r)}`, [
          { label: o.yName, value: `${fmt(r.y, o.yUnit)}${off ? ' (off scale)' : ''}`, bold: true },
          { label: o.xName, value: fmt(r.x, o.xUnit), bold: true },
          { label: o.sizeName, value: fmt(r.size, o.sizeUnit, { compact: true, currency: true }) },
          { label: 'Sector averages', value: `${fmt(my, o.yUnit)} · ${fmt(mx, o.xUnit)}` },
        ]);
      },
    },
    series: [{
      type: 'scatter',
      cursor: 'pointer',
      data: o.rows.map((r, i) => {
        const off = r.y > yr.max;
        const strong = quadrant(r) === 'Cheap and strong';
        const hl = r.ticker === o.highlight;
        const color = hl ? p.accent : strong ? p.brand : p.data;
        return {
          name: r.ticker,
          value: [Math.min(Math.max(r.x, xMin), xMax), off ? yr.max * 0.985 : r.y],
          symbol: off ? 'triangle' : 'circle',
          symbolSize: off ? 14 : radius(r.size),
          itemStyle: { color, opacity: off ? 0.9 : hl ? 0.95 : 0.62, borderColor: p.surface, borderWidth: 1.5 },
          label: {
            show: true,
            formatter: off ? `${r.ticker} ${fmt(r.y, o.yUnit)}, off scale` : r.ticker,
            position: sides[i],
            color: hl ? p.accentInk : strong ? p.brandInk : p.ink2,
            fontSize: 11, fontWeight: 600, fontFamily: p.font, distance: 4,
          },
          emphasis: { scale: 1.08, itemStyle: { opacity: 0.95 } },
        };
      }),
      labelLayout: { hideOverlap: false, moveOverlap: 'shiftY' },
      markLine: {
        silent: true, symbol: 'none', precision: 6,
        lineStyle: { color: p.lineStrong, type: 'dashed', width: 1 },
        label: { show: true, color: p.muted, fontSize: 10, fontFamily: p.font },
        data: [
          { xAxis: mx, label: { formatter: `average ${fmt(mx, o.xUnit)}`, position: 'end' } },
          { yAxis: my, label: { formatter: `average ${fmt(my, o.yUnit)}`, position: 'insideEndTop' } },
        ],
      },
      markArea: {
        silent: true,
        itemStyle: { color: p.brandSoft, opacity: p.theme === 'dark' ? 0.6 : 0.8 },
        data: [[{ xAxis: mx, yAxis: 0 }, { xAxis: xMax, yAxis: my }]],
      },
      universalTransition: true,
    }],
  };
}
