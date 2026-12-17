/**
 * Workbook layouts.
 *
 * Each sector can have its own Excel layout; sectors.config.json picks one with
 * "template". A layout reads its own sheets and hands the converter four tables with
 * the standard column names, so everything after this file is the same for every sector.
 *
 *   psx-standard    the first layout: Qtr_Input, Annual (fiscal years) and Prices, with
 *                   every ratio already worked out in the workbook.
 *   psx-marketcap   Qtr_Input, MarketCap, Annual_CY, TTM: calendar years, equity to
 *                   owners, daily market cap instead of prices. Trailing figures and
 *                   ratios for past quarters are worked out here, by the same rules as
 *                   the workbook's TTM sheet, and share price = market cap ÷ shares.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REQUIRED_COLUMNS, TEMPLATE_SHEETS, type MetricDef } from './catalog.ts';
import { ConvertError, loadWorkbook, readTable, type Cell, type SheetTable, type Workbook } from './read.ts';

export interface LayoutContext {
  /** Folder that holds the sector's workbook and its companion files. */
  dir: string;
  /** Older workbook (psx-standard) whose real closing prices are kept, relative to the project. */
  priceHistory?: string;
  root: string;
  warn: (msg: string) => void;
  error: (msg: string) => void;
}

export interface LayoutTables {
  companies: SheetTable;
  quarterly: SheetTable;
  annual: SheetTable;
  prices: SheetTable;
  /** Sheets exactly as typed, for the "did Excel calculate this?" check. */
  raw: SheetTable[];
  /** FY = each company's own fiscal year; CY = January to December for everyone. */
  yearPrefix: 'FY' | 'CY';
  /** Sheets whose intro notes are shown on the Methodology page. */
  noteSheets: string[];
  metricOverrides: Record<string, Partial<MetricDef>>;
  /** Independent totals from the workbook, compared with the converter's own figures. */
  expected: { ticker: string; period: string; metric: string; value: number; where: string }[];
  /** How prices and multiples were worked out, shown on the pages. */
  basis: { price: 'average' | 'marketcap'; latestQuarter?: string; marketCapDate?: string; derivedPricesFrom?: string };
}

export type LayoutId = 'psx-standard' | 'psx-marketcap';

export function readLayout(id: string | undefined, wb: Workbook, ctx: LayoutContext): LayoutTables {
  if (!id || id === 'psx-standard') return readStandard(wb);
  if (id === 'psx-marketcap') return readMarketCap(wb, ctx);
  throw new ConvertError(`Unknown workbook layout "${id}".`, 'In sectors.config.json, "template" must be "psx-standard" or "psx-marketcap".');
}

// ---------------------------------------------------------------- psx-standard
function readStandard(wb: Workbook): LayoutTables {
  const S = TEMPLATE_SHEETS;
  const companies = readTable(wb, S.companies, ['Ticker', 'Company'], REQUIRED_COLUMNS.Companies);
  const quarterly = readTable(wb, S.quarterly, ['Ticker', 'Quarter end'], REQUIRED_COLUMNS.Qtr_Input);
  const annual = readTable(wb, S.annual, ['Ticker', 'Year'], REQUIRED_COLUMNS.Annual);
  const prices = readTable(wb, S.prices, ['Ticker', 'Date', 'Price'], REQUIRED_COLUMNS.Prices);
  return {
    companies, quarterly, annual, prices, raw: [companies, quarterly, annual], yearPrefix: 'FY',
    noteSheets: [S.quarterly, S.annual, 'Compare', S.companies, S.prices], metricOverrides: {}, expected: [], basis: { price: 'average' },
  };
}

// ---------------------------------------------------------------- psx-marketcap
const MARGIN_COLUMNS = ['Gross margin', 'Operating margin', 'Net margin'];
const MC_REQUIRED = {
  Companies: ['Ticker', 'Company', 'Basis used', 'FY end month', 'Notes'],
  Qtr_Input: ['Ticker', 'Quarter end', 'Basis', 'Net sales', 'Gross profit', 'Operating profit', 'PAT to owners', 'Equity to owners', ...MARGIN_COLUMNS, 'Sales growth YoY'],
  MarketCap: ['Ticker', 'Date', 'Market cap'],
  Annual_CY: ['Ticker', 'Year', 'Status', 'Net sales', 'Gross profit', 'Operating profit', 'PAT', 'Equity 31-Dec', 'Market cap', 'Sales growth', ...MARGIN_COLUMNS, 'ROE', 'PE', 'PS', 'PB'],
  TTM: ['Ticker', 'Latest quarter', 'TTM net sales', 'TTM PAT', 'Prior TTM net sales', 'Market cap date', 'Market cap', 'Sales growth', 'ROE', 'PE', 'PS', 'PB'],
};

const num = (v: number): Cell => ({ value: v, isFormula: false, missingResult: false });
const text = (v: string): Cell => ({ value: v, isFormula: false, missingResult: false });
const NA = text('n/a');
const NM = text('n/m');
const tickerOf = (r: { cells: Record<string, Cell> }) => String(r.cells['Ticker'].value ?? '').trim().toUpperCase();
const numberOf = (c: Cell | undefined) => (c && typeof c.value === 'number' && Number.isFinite(c.value) ? c.value : null);
const dayOf = (c: Cell | undefined) => { const n = numberOf(c); return n === null ? null : Math.floor(n) - 25569; };
const isoDay = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);
/** Quarter index (year × 4 + quarter − 1) of a day. */
const qiOf = (day: number) => { const d = new Date(day * 86400000); return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3); };
/** First day of a quarter's last month, and its last day. */
const lastMonth = (qi: number): [number, number] => { const y = Math.floor(qi / 4), m = (qi % 4) * 3 + 2; return [Date.UTC(y, m, 1) / 86400000, Date.UTC(y, m + 1, 0) / 86400000]; };
const keyOf = (qi: number) => `${Math.floor(qi / 4)}Q${(qi % 4) + 1}`;

/** Growth on a base: n/a without both figures, n/m when the base is zero or a loss. */
const growth = (now: number | null, base: number | null): Cell => (now === null || base === null ? NA : base <= 0 ? NM : num(now / base - 1));
/** A multiple or return: n/a without both figures, n/m when the bottom is zero or negative. */
const over = (top: number | null, bottom: number | null): Cell => (top === null || bottom === null ? NA : bottom <= 0 ? NM : num(top / bottom));
const orNA = (v: number | null): Cell => (v === null ? NA : num(v));

function readMarketCap(wb: Workbook, ctx: LayoutContext): LayoutTables {
  const rawCo = readTable(wb, 'Companies', ['Ticker', 'Company'], MC_REQUIRED.Companies);
  const rawQ = readTable(wb, 'Qtr_Input', ['Ticker', 'Quarter end'], MC_REQUIRED.Qtr_Input);
  const rawM = readTable(wb, 'MarketCap', ['Ticker', 'Date'], MC_REQUIRED.MarketCap);
  const rawA = readTable(wb, 'Annual_CY', ['Ticker', 'Year'], MC_REQUIRED.Annual_CY);
  const rawT = readTable(wb, 'TTM', ['Ticker', 'Latest quarter'], MC_REQUIRED.TTM);
  const tickers = new Set(rawCo.rows.map(tickerOf));

  // ---- daily market cap: ticker → day → PKR mn
  const caps = new Map<string, Map<number, number>>();
  let badCaps = 0;
  for (const r of rawM.rows) {
    const t = tickerOf(r), day = dayOf(r.cells['Date']), v = numberOf(r.cells['Market cap']);
    if (day === null || v === null || v <= 0) { if (badCaps++ < 5) ctx.warn(`MarketCap row ${r.rowNumber}: skipped (date or market cap missing/invalid).`); continue; }
    if (!caps.has(t)) caps.set(t, new Map());
    caps.get(t)!.set(day, v);
  }
  if (badCaps > 5) ctx.warn(`MarketCap: ${badCaps} rows skipped in total.`);
  const lastCapIn = (t: string, from: number, to: number) => {
    const m = caps.get(t);
    if (m) for (let d = to; d >= from; d--) { const v = m.get(d); if (v !== undefined) return v; }
    return null;
  };
  const latestCap = (t: string) => { const m = caps.get(t); return m ? m.get(Math.max(...m.keys())) ?? null : null; };

  // ---- quarterly inputs: ticker → quarter → figures
  type Q = { sales: number | null; profit: number | null; equity: number | null };
  const qs = new Map<string, Map<number, Q>>();
  for (const r of rawQ.rows) {
    const t = tickerOf(r), day = dayOf(r.cells['Quarter end']);
    if (day === null) continue; // reported with its row number by the converter
    if (!qs.has(t)) qs.set(t, new Map());
    qs.get(t)!.set(qiOf(day), { sales: numberOf(r.cells['Net sales']), profit: numberOf(r.cells['PAT to owners']), equity: numberOf(r.cells['Equity to owners']) });
  }
  const at = (t: string, qi: number, k: keyof Q) => qs.get(t)?.get(qi)?.[k] ?? null;
  const ttm = (t: string, qi: number, k: 'sales' | 'profit') => {
    let s = 0;
    for (let i = 0; i < 4; i++) { const v = at(t, qi - i, k); if (v === null) return null; s += v; }
    return s;
  };

  // The latest quarter most companies have reported. From there on, multiples use the latest
  // market cap (as the workbook's TTM sheet does); earlier quarters use their own last trading day.
  const all = [...new Set([...qs.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => b - a);
  const current = all.find((qi) => [...tickers].filter((t) => at(t, qi, 'sales') !== null).length / Math.max(1, tickers.size) >= 0.75) ?? all[0];
  const capFor = (t: string, qi: number) => (qi >= current ? latestCap(t) : lastCapIn(t, ...lastMonth(qi)));

  const quarterly: SheetTable = {
    ...rawQ,
    headers: [
      'Ticker', 'Quarter end', 'Net sales', 'Gross profit', 'Operating profit', 'Net profit', 'Total equity',
      'TTM net sales', 'TTM net profit', 'Prior TTM net sales', 'Prior TTM net profit', 'Market cap',
      'Revenue growth QoQ', 'Net profit growth QoQ', 'Revenue growth YoY', 'Net profit growth YoY', ...MARGIN_COLUMNS,
      'ROE TTM', 'TTM net profit growth', 'TTM revenue growth', 'PE TTM', 'PS TTM', 'PB',
    ],
    rows: rawQ.rows.map((r) => {
      const c = r.cells, t = tickerOf(r), day = dayOf(c['Quarter end']);
      if (day === null) return { rowNumber: r.rowNumber, cells: { ...c, 'Net profit': c['PAT to owners'], 'Total equity': c['Equity to owners'] } };
      const qi = qiOf(day);
      const s = ttm(t, qi, 'sales'), p = ttm(t, qi, 'profit'), ps = ttm(t, qi - 4, 'sales'), pp = ttm(t, qi - 4, 'profit');
      const eq = at(t, qi, 'equity'), eq4 = at(t, qi - 4, 'equity'), cap = capFor(t, qi);
      return {
        rowNumber: r.rowNumber,
        cells: {
          Ticker: c['Ticker'], 'Quarter end': c['Quarter end'],
          'Net sales': c['Net sales'], 'Gross profit': c['Gross profit'], 'Operating profit': c['Operating profit'],
          'Net profit': c['PAT to owners'], 'Total equity': c['Equity to owners'],
          'TTM net sales': orNA(s), 'TTM net profit': orNA(p), 'Prior TTM net sales': orNA(ps), 'Prior TTM net profit': orNA(pp), 'Market cap': orNA(cap),
          'Revenue growth QoQ': growth(at(t, qi, 'sales'), at(t, qi - 1, 'sales')),
          'Net profit growth QoQ': growth(at(t, qi, 'profit'), at(t, qi - 1, 'profit')),
          'Revenue growth YoY': c['Sales growth YoY'],
          'Net profit growth YoY': growth(at(t, qi, 'profit'), at(t, qi - 4, 'profit')),
          ...Object.fromEntries(MARGIN_COLUMNS.map((h) => [h, c[h]])),
          'ROE TTM': over(p, eq === null || eq4 === null ? null : (eq + eq4) / 2),
          'TTM net profit growth': growth(p, pp), 'TTM revenue growth': growth(s, ps),
          'PE TTM': over(cap, p), 'PS TTM': over(cap, s), PB: over(cap, eq),
        },
      };
    }),
  };

  // ---- calendar years: the workbook's own figures, plus profit growth which it does not work out
  const yearProfit = new Map(rawA.rows.map((r) => [`${tickerOf(r)}|${numberOf(r.cells['Year'])}`, numberOf(r.cells['PAT'])]));
  const annual: SheetTable = {
    ...rawA,
    headers: ['Ticker', 'Year', 'Status', 'Net sales', 'Gross profit', 'Operating profit', 'Net profit', 'Total equity', 'Market cap', 'Revenue growth', 'Net profit growth', ...MARGIN_COLUMNS, 'ROE', 'PE', 'PB', 'PS'],
    rows: rawA.rows.map((r) => {
      const c = r.cells, year = numberOf(c['Year']);
      return {
        rowNumber: r.rowNumber,
        cells: {
          Ticker: c['Ticker'], Year: c['Year'], Status: c['Status'],
          'Net sales': c['Net sales'], 'Gross profit': c['Gross profit'], 'Operating profit': c['Operating profit'], 'Net profit': c['PAT'],
          'Total equity': c['Equity 31-Dec'], 'Market cap': c['Market cap'], 'Revenue growth': c['Sales growth'],
          'Net profit growth': growth(numberOf(c['PAT']), yearProfit.get(`${tickerOf(r)}|${(year ?? 0) - 1}`) ?? null),
          ...Object.fromEntries(MARGIN_COLUMNS.map((h) => [h, c[h]])),
          ROE: c['ROE'], PE: c['PE'], PB: c['PB'], PS: c['PS'],
        },
      };
    }),
  };

  // ---- share prices: real closing prices while we have them, then market cap ÷ shares
  const shares = readShareCounts(join(ctx.dir, 'share-counts.csv'), ctx);
  const real = new Map<string, [number, number][]>();
  if (ctx.priceHistory) {
    const file = join(ctx.root, ctx.priceHistory);
    if (!existsSync(file)) throw new ConvertError(`Price history file not found: ${ctx.priceHistory}`, 'Restore the file, or remove "priceHistory" from this sector in sectors.config.json.');
    for (const r of readTable(loadWorkbook(readFileSync(file)), 'Prices', ['Ticker', 'Date', 'Price'], ['Ticker', 'Date', 'Price']).rows) {
      const t = tickerOf(r), day = dayOf(r.cells['Date']), p = numberOf(r.cells['Price']);
      if (!tickers.has(t) || day === null || p === null || p <= 0) continue;
      if (!real.has(t)) real.set(t, []);
      real.get(t)!.push([day, p]);
    }
  }
  const priceRows: SheetTable['rows'] = [];
  let derivedFrom = Infinity;
  for (const t of tickers) {
    const known = (real.get(t) ?? []).sort((a, b) => a[0] - b[0]);
    const lastReal = known.at(-1)?.[0] ?? -Infinity;
    const counts = shares.get(t);
    const capDays = [...(caps.get(t) ?? [])].filter(([d]) => d > lastReal).sort((a, b) => a[0] - b[0]);
    if (!counts) { if (capDays.length) ctx.warn(`${t} has no share count in share-counts.csv, so its share price stops at ${Number.isFinite(lastReal) ? isoDay(lastReal) : 'nothing'}.`); }
    const series: [number, number][] = [...known];
    if (counts) {
      for (const [d, cap] of capDays) {
        const now = counts.filter((s) => s.from <= d).at(-1);
        if (!now) continue;
        series.push([d, cap / now.mn]);
        derivedFrom = Math.min(derivedFrom, d);
      }
      // After a bonus issue or split the price drops although nobody lost money: scale earlier prices to match.
      counts.forEach((s, i) => {
        if (!s.bonus || !i) return;
        const f = counts[i - 1].mn / s.mn;
        for (const p of series) if (p[0] < s.from) p[1] *= f;
      });
      // PSX limits daily moves to about 10%, so a bigger jump usually means new shares.
      for (let i = known.length + 1; i < series.length; i++) {
        const move = series[i][1] / series[i - 1][1] - 1;
        if (Math.abs(move) > 0.12) ctx.warn(`${t}: price worked out from market cap moves ${(move * 100).toFixed(0)}% on ${isoDay(series[i][0])}. If shares were issued, add a line to share-counts.csv.`);
      }
    }
    for (const [d, p] of series) priceRows.push({ rowNumber: 0, cells: { Ticker: text(t), Date: num(d + 25569), Price: num(p) } });
  }

  const companies: SheetTable = {
    ...rawCo,
    headers: [...rawCo.headers, 'Shares outstanding (mn)'],
    rows: rawCo.rows.map((r) => ({ ...r, cells: { ...r.cells, 'Shares outstanding (mn)': orNA(shares.get(tickerOf(r))?.at(-1)?.mn ?? null) } })),
  };

  // ---- the workbook's TTM sheet is an independent answer to check ours against
  const expected: LayoutTables['expected'] = [];
  const TTM_MAP: [string, string][] = [['TTM net sales', 'ttm_net_sales'], ['TTM PAT', 'ttm_net_profit'], ['Prior TTM net sales', 'prior_ttm_net_sales'], ['Market cap', 'market_cap'], ['Sales growth', 'ttm_revenue_growth'], ['ROE', 'roe_ttm'], ['PE', 'pe_ttm'], ['PS', 'ps_ttm'], ['PB', 'pb']];
  for (const r of rawT.rows) {
    const day = dayOf(r.cells['Latest quarter']);
    if (day === null) continue;
    for (const [h, metric] of TTM_MAP) { const value = numberOf(r.cells[h]); if (value !== null) expected.push({ ticker: tickerOf(r), period: keyOf(qiOf(day)), metric, value, where: `TTM row ${r.rowNumber}, "${h}"` }); }
  }

  const capDate = Math.max(...[...caps.values()].map((m) => Math.max(...m.keys())));
  return {
    companies, quarterly, annual,
    prices: { sheet: 'MarketCap', headerRow: rawM.headerRow, headers: ['Ticker', 'Date', 'Price'], rows: priceRows },
    raw: [rawCo, rawQ, rawA, rawT], yearPrefix: 'CY',
    noteSheets: ['Qtr_Input', 'MarketCap', 'Annual_CY', 'TTM', 'Companies'],
    metricOverrides: {
      net_profit: { description: 'Profit after tax attributable to owners of the parent.' },
      total_equity: { label: "Shareholders' equity", description: 'Attributable to owners of the parent; excludes minority interest.' },
      market_cap: { description: 'On the last trading day of the period; the latest quarter uses the latest market cap.' },
    },
    expected,
    basis: { price: 'marketcap', latestQuarter: keyOf(current), marketCapDate: isoDay(capDate), ...(Number.isFinite(derivedFrom) ? { derivedPricesFrom: isoDay(derivedFrom) } : {}) },
  };
}

interface ShareCount { from: number; mn: number; bonus: boolean }

/** share-counts.csv: Ticker, From (YYYY-MM-DD; blank = from the start), Shares (mn), Bonus or split (yes), Note. */
function readShareCounts(file: string, ctx: LayoutContext): Map<string, ShareCount[]> {
  const out = new Map<string, ShareCount[]>();
  if (!existsSync(file)) { ctx.warn('No share-counts.csv next to the workbook, so share prices cannot be worked out from market cap.'); return out; }
  const lines = readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  lines.slice(1).forEach((line, i) => {
    if (!line.replace(/,/g, '').trim()) return;
    const [ticker = '', from = '', mn = '', bonus = ''] = line.split(',').map((s) => s.trim());
    const n = Number(mn);
    if (!ticker || !(n > 0)) { ctx.error(`share-counts.csv line ${i + 2}: needs a ticker and a share count in millions.`); return; }
    if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) { ctx.error(`share-counts.csv line ${i + 2}: write the date as YYYY-MM-DD, for example 2027-01-31 (found "${from}").`); return; }
    const t = ticker.toUpperCase();
    if (!out.has(t)) out.set(t, []);
    out.get(t)!.push({ from: from ? Date.parse(`${from}T00:00:00Z`) / 86400000 : -Infinity, mn: n, bonus: /^y/i.test(bonus) });
  });
  for (const list of out.values()) list.sort((a, b) => a.from - b.from);
  return out;
}
