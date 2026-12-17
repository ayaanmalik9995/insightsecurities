import { Suspense, use, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { GitCompareArrows, Plus } from 'lucide-react';
import { useSector, valuationHistoryBasis } from '../lib/sector-context';
import { useTheme } from '../lib/theme';
import { comparePeriods, loadPrices } from '../lib/data';
import { fmt, fmtCell, fmtChange, fmtDate, STATUS_HELP, UNIT_LABEL } from '../lib/format';
import { fiscalQuarter, fyMonthName, isFY, periodLabel, qShift } from '../lib/periods';
import { track } from '../lib/analytics';
import type { Cell, Unit } from '../lib/types';
import { EChart } from '../components/charts/EChart';
import { columnsOverTime, linesOverTime } from '../components/charts/builders';
import { priceChart } from '../components/charts/builders-company';
import { tone } from '../components/charts/style';
import { BasisSwitch, Delta, Segmented, Skeleton, type Basis } from '../components/ui/controls';
import { Disclaimer, Panel, SectionHeading } from '../components/ui/Panel';
import { NotFound } from './Empty';
import { CompanyStickyBar } from '../components/CompanyStickyBar';
import { ShareButton } from '../components/ui/ShareButton';
import { Boundary, Unavailable } from '../components/ui/Boundary';

type Range = '12q' | '20q' | 'all';
const RANGE_N: Record<Range, number> = { '12q': 12, '20q': 20, all: Infinity };
const RANGE_YEARS: Record<Range, number> = { '12q': 3, '20q': 5, all: Infinity };
/** The same period a year earlier. */
const yearBefore = (p: string) => (isFY(p) ? `${p.slice(0, 2)}${Number(p.slice(2)) - 1}` : qShift(p, -4));

export default function CompanyPage() {
  const { ticker = '' } = useParams();
  const { bundle, slug } = useSector();
  const co = bundle.companyByTicker.get(ticker.toUpperCase());
  useEffect(() => {
    if (co) { document.title = `${co.ticker}: ${co.name} | Insight Securities Insights`; track('insights_company_view', { sector: slug, ticker: co.ticker }); }
  }, [co, slug]);
  if (!co) return <NotFound />;
  return <CompanyView key={co.ticker} ticker={co.ticker} />;
}

function CompanyView({ ticker }: { ticker: string }) {
  const { bundle, slug } = useSector();
  const { palette } = useTheme();
  const nav = useNavigate();
  const co = bundle.companyByTicker.get(ticker)!;
  const cc = bundle.meta.config.companyCharts!;
  const [range, setRange] = useState<Range>('12q');
  const [basis, setBasis] = useState<Basis>('quarterly');
  const annual = basis === 'annual';
  const headerRef = useRef<HTMLDivElement>(null);
  // Some companies have equity on file before their first results; charts start with the results.
  const quarters = bundle.periodsFor(ticker, 'Q').filter((p) => !co.firstQuarter || comparePeriods(p, co.firstQuarter) >= 0);
  const years = bundle.periodsFor(ticker, 'FY');
  const last = co.lastQuarter ?? quarters.at(-1)!;
  const src = `Financials to ${fmtDate(bundle.meta.asOf.financials)}`;

  const latestOk = (metric: string, periods = quarters) => {
    for (let i = periods.length - 1; i >= 0; i--) {
      const c = bundle.cell(ticker, periods[i], metric);
      if (c.s === 'ok') return { p: periods[i], v: c.v! };
    }
    return null;
  };

  // Peers: closest market caps.
  const peers = useMemo(() => {
    const mc = (t: string) => {
      const qs = bundle.periodsFor(t, 'Q');
      for (let i = qs.length - 1; i >= 0; i--) { const v = bundle.value(t, qs[i], 'market_cap'); if (v !== null) return v; }
      return null;
    };
    const mine = mc(ticker) ?? 0;
    return bundle.companies.filter((c) => c.ticker !== ticker).map((c) => ({ c, d: Math.abs(Math.log(((mc(c.ticker) ?? 1) + 1) / (mine + 1))) })).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => x.c);
  }, [bundle, ticker]);

  // The charts below the share price follow the Quarterly / Annual switch; "roe_ttm" becomes "roe" on full years.
  const history = annual ? years : quarters;
  const shown = history.slice(Math.max(0, history.length - (annual ? RANGE_YEARS : RANGE_N)[range]));
  const on = (metric: string) => bundle.onBasis(metric, annual ? 'FY' : 'Q');
  const per = annual ? 'year' : 'quarter';
  const ser = (metric: string, ps = shown) => ps.map((p) => ({ p, ...bundle.cell(ticker, p, metric) }));

  // ---------------------------------------------- flows
  const flow = (metric: string) => {
    const def = bundle.metric(metric);
    const pts = ser(metric).map((x) => {
      const prev = bundle.value(ticker, yearBefore(x.p), metric);
      const yoy = x.v !== null && prev !== null && prev > 0 ? x.v / prev - 1 : null;
      return { p: x.p, v: x.v, s: x.s, yoy, yoyKind: 'pct' as const, subtitle: annual ? undefined : fiscalQuarter(x.p, co.fyEndMonth) };
    });
    const lastPt = [...pts].reverse().find((x) => x.v !== null);
    const name = def.short ?? def.label;
    const title = lastPt
      ? lastPt.yoy !== null && lastPt.yoy !== undefined
        ? `${name} ${lastPt.v! < 0 ? 'was a loss of' : 'of'} ${fmt(Math.abs(lastPt.v!), 'pkr_mn', { compact: true, currency: true })} in ${periodLabel(lastPt.p)}, ${fmtChange(lastPt.yoy, 'pct')} on a year earlier`
        : `${name} of ${fmt(lastPt.v, 'pkr_mn', { compact: true, currency: true })} in ${periodLabel(lastPt.p)}${lastPt.v! < 0 ? ' (loss)' : ''}`
      : `${name} by ${per}`;
    return { def, pts, title };
  };
  const flows = cc.flows.filter((m) => bundle.has(m)).map(flow);

  // ---------------------------------------------- margin + returns lines with sector median
  const lineBlock = (metrics: string[], ghostMetric: string, colors: string[]) => {
    const series = metrics.filter((m) => bundle.has(m)).map((m, i) => ({
      name: bundle.metric(m).short && bundle.metric(m).short!.length > 3 ? bundle.metric(m).short! : bundle.metric(m).label.replace(' (TTM)', ''),
      color: colors[i] ?? palette.data2,
      points: ser(m).map((x) => ({ p: x.p, v: x.v, s: x.s })),
    }));
    const med = bundle.medianSeries(ghostMetric, shown);
    series.push({ name: 'Sector median', color: palette.faint, points: med.map((x) => ({ p: x.p, v: x.v, s: 'ok' as const })), ghost: true, dashed: true } as never);
    return series;
  };
  const margins = cc.margins.map(on), returns = cc.returns.map(on);
  const who = `${ticker} · ${bundle.companyByTicker.get(ticker)!.name}`; // printed on this company's JPGs
  const marginSeries = lineBlock(margins, margins.at(-1)!, [palette.data, palette.brand, palette.accent]);
  const returnSeries = lineBlock(returns, returns[0], [palette.brand, palette.data]);
  const nm = latestOk(margins.at(-1)!, history);
  const nmMed = nm ? bundle.medianSeries(margins.at(-1)!, [nm.p])[0].v : null;
  const marginTitle = nm && nmMed !== null
    ? `${bundle.metric(margins.at(-1)!).label} of ${fmt(nm.v, 'pct')} in ${periodLabel(nm.p)}, ${Math.abs(nm.v - nmMed) < 0.002 ? 'in line with' : nm.v > nmMed ? 'above' : 'below'} the sector median${Math.abs(nm.v - nmMed) < 0.002 ? '' : ` of ${fmt(nmMed, 'pct')}`}`
    : `Margins by ${per}`;
  const roe = latestOk(returns[0], history);
  const roeMed = roe ? bundle.medianSeries(returns[0], [roe.p])[0].v : null;
  const roeTitle = roe && roeMed !== null
    ? `Return on equity ${roe.v >= roeMed ? 'beats' : 'trails'} the sector: ${fmt(roe.v, 'pct')} vs a median of ${fmt(roeMed, 'pct')}`
    : 'Returns over time';

  // ---------------------------------------------- valuation history
  const valBlocks = cc.valuation.filter((m) => bundle.has(m)).map(on).map((m) => {
    const def = bundle.metric(m);
    const all = ser(m, history);
    const ok = all.filter((x) => x.s === 'ok').map((x) => x.v!);
    const histMed = ok.length ? [...ok].sort((a, b) => a - b)[Math.floor(ok.length / 2)] : null;
    const cur = latestOk(m, history);
    const sectorMed = bundle.medianSeries(m, shown, true);
    const nmCount = ser(m).filter((x) => x.s === 'nm').length;
    const title = cur && histMed
      ? `${annual ? `Ended ${periodLabel(cur.p)}` : 'Trades'} at ${fmt(cur.v, 'x')} ${def.label.replace(' (TTM)', '')}, ${cur.v < histMed ? 'below' : 'above'} its own long-run median of ${fmt(histMed, 'x')}`
      : `${def.label} history`;
    return { def, m, title, nmCount, series: [
      { name: ticker, color: palette.accent, points: ser(m).map((x) => ({ p: x.p, v: x.v, s: x.s })), width: 2.2 },
      { name: 'Sector median', color: palette.faint, points: sectorMed.map((x) => ({ p: x.p, v: x.v, s: 'ok' as const })), ghost: true, dashed: true },
    ] };
  });

  const stats = cc.stats.filter((m) => bundle.has(m)).map((m) => {
    const def = bundle.metric(m);
    const v = latestOk(m);
    const med = v ? bundle.medianSeries(m, [v.p], def.unit === 'x')[0].v : null;
    return { m, def, v, med };
  });

  const dayCh = co.price?.prev ? co.price.last / co.price.prev - 1 : null;
  const lastFY = [...years].reverse().find((y) => bundle.cell(ticker, y, 'net_sales').s === 'ok');

  const timeControls = (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <BasisSwitch size="sm" value={basis} onChange={(b) => { setBasis(b); track('insights_period_change', { sector: slug, view: 'company_basis', period: b }); }} />
      <Segmented<Range> label="Range" size="sm" value={range} onChange={setRange} options={[{ value: '12q', label: '3Y' }, { value: '20q', label: '5Y' }, { value: 'all', label: 'All' }]} />
    </div>
  );
  const yearText = bundle.meta.yearType === 'calendar' ? 'calendar year (January to December)' : `fiscal year, ending in ${fyMonthName(co.fyEndMonth)}`;

  return (
    <div>
      <CompanyStickyBar ticker={ticker} headerRef={headerRef} price={co.price ? { last: co.price.last, change: dayCh } : null} name={co.name} />
      {/* ------------------------------------------------ header */}
      <div ref={headerRef} className="border-b border-line bg-surface">
        <div className="mx-auto max-w-[1280px] px-4 pb-8 pt-8 sm:px-6 sm:pt-10 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-[12.5px] text-muted">
            <Link to={`/${slug}`} className="hover:text-ink">{bundle.meta.name}</Link>
            <span aria-hidden className="mx-1.5 text-faint">/</span>
            <Link to={`/${slug}/companies`} className="hover:text-ink">Companies</Link>
          </nav>
          <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="rise min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-[30px] font-semibold tracking-[-0.03em] text-ink sm:text-[38px]">{co.ticker}</h1>
                <p className="min-w-0 text-[16px] text-ink-2 sm:text-[18px]">{co.name}</p>
              </div>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
                <span>Fiscal year ends {fyMonthName(co.fyEndMonth)}</span>
                {co.sharesOutstandingMn > 0 && <span className="num">{fmt(co.sharesOutstandingMn, 'number', { digits: 1 })} mn shares</span>}
                {co.basis && <span>{co.basis.replace('->', 'then').toLowerCase().replace(/^./, (x) => x.toUpperCase())} figures</span>}
                <span>Results to {periodLabel(last)} ({fiscalQuarter(last, co.fyEndMonth)})</span>
                {co.lastBalanceSheet !== last && co.lastBalanceSheet && <span className="text-accent-ink">Balance sheet to {periodLabel(co.lastBalanceSheet)}</span>}
              </p>
            </div>
            {co.price && (
              <div className="flex items-end gap-4">
                <div>
                  <p className="num text-[30px] font-semibold leading-none tracking-[-0.02em] text-ink">{fmt(co.price.last, 'rs')}</p>
                  <p className="mt-1.5 flex items-center gap-2 text-[12px] text-muted">
                    <Delta text={fmtChange(dayCh, 'pct')} tone={tone(dayCh)} size="xs" />
                    <span>last close, {fmtDate(co.price.to)}</span>
                  </p>
                </div>
                {/* Phones: share sits beside the price; wider screens keep it at the end of the compare row. */}
                <ShareButton compactOnPhone className="ml-auto self-center sm:hidden" item={`${slug}_${ticker}`} text={`${co.ticker} · ${co.name}: price, results, margins and valuation on Insight Securities Insights`} />
              </div>
            )}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] text-muted">Compare with</span>
            {peers.map((p) => (
              <Link key={p.ticker} to={`/${slug}/compare?t=${ticker},${p.ticker}`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink-2 transition-colors hover:border-line-strong hover:text-ink">
                <Plus aria-hidden className="size-3.5 text-muted" />{p.ticker}
              </Link>
            ))}
            <Link to={`/${slug}/compare?t=${ticker}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-soft px-3 text-[12.5px] font-semibold text-brand-ink transition-colors hover:brightness-95">
              <GitCompareArrows aria-hidden className="size-3.5" />Head-to-head
            </Link>
            <ShareButton className={`ml-auto ${co.price ? 'hidden sm:block' : ''}`} item={`${slug}_${ticker}`} text={`${co.ticker} · ${co.name}: price, results, margins and valuation on Insight Securities Insights`} />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* ------------------------------------------------ key stats */}
        <section id="stats" aria-label="Key statistics" className="jump-target mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
          {stats.map(({ m, def, v, med }) => (
            <div key={m} className="bg-surface p-4">
              <p className="text-[12px] font-medium text-muted">{def.label}</p>
              <p className="num mt-1.5 text-[20px] font-semibold tracking-[-0.01em] text-ink">{v ? fmt(v.v, def.unit, { compact: true, currency: def.unit === 'pkr_mn' }) : '—'}</p>
              <p className="num mt-1 text-[11px] text-faint">{v ? `${periodLabel(v.p)} · sector ${fmt(med, def.unit, { compact: true })}` : 'Not available'}</p>
            </div>
          ))}
        </section>

        {/* ------------------------------------------------ price */}
        <div id="price" className="jump-target mt-5">
          {co.price ? (
            <Boundary fallback={() => <Unavailable title="Price history could not be loaded" detail="The rest of this page is unaffected. Reload the page to try again." />}>
              <Suspense fallback={<div className="rounded-xl border border-line bg-surface p-6"><Skeleton className="h-5 w-1/2" /><Skeleton className="mt-6 h-[300px] w-full" /></div>}>
                <PricePanel ticker={ticker} />
              </Suspense>
            </Boundary>
          ) : (
            <Unavailable title={`No share prices for ${ticker} in this data`} detail="The research workbook has no daily prices for this company, so its price chart and price-based ratios (P/E, P/B, market cap) are not shown." />
          )}
        </div>

        {/* ------------------------------------------------ income */}
        <SectionHeading id="results" title="Results" lead={annual ? `Figures by ${yearText}. A year appears once all four quarters are in.` : `Quarterly figures by calendar quarter. ${co.ticker} reports on a ${fyMonthName(co.fyEndMonth)} year-end, so each quarter also carries its own fiscal label (for example ${fiscalQuarter(last, co.fyEndMonth)}).`} action={timeControls} />
        <div className="grid gap-5 lg:grid-cols-2">
          {flows.map((f) => (
            <Panel
              key={f.def.id}
              title={f.title}
              imageLabel={who}
              titleText={f.title}
              subtitle={`${f.def.label}, PKR, by ${per}${f.def.id === 'net_profit' ? ' · losses below zero' : ''}`}
              downloadName={`${ticker}_${f.def.id}_${basis}`}
              chart={(ref, narrow) => <EChart ref={ref} option={columnsOverTime(palette, { name: f.def.label, unit: 'pkr_mn', points: f.pts, source: src, highlightLast: true })} height={narrow ? 230 : 270} ariaLabel={f.title} />}
              table={{
                rows: [...f.pts].reverse(),
                rowKey: (r) => r.p,
                columns: [
                  { key: 'p', header: annual ? 'Year' : 'Quarter', align: 'left', sticky: true, render: (r) => <span>{periodLabel(r.p)} <span className="text-faint">{r.subtitle}</span></span>, sortValue: (r) => r.p },
                  { key: 'v', header: f.def.label, sub: 'PKR mn', render: (r) => fmtCell({ v: r.v, s: r.s }, 'pkr_mn'), sortValue: (r) => r.v },
                  { key: 'y', header: 'YoY', sub: '%', render: (r) => <Delta text={fmtChange(r.yoy, 'pct')} tone={tone(r.yoy)} />, sortValue: (r) => r.yoy },
                ],
              }}
              notes={f.pts.some((x) => x.v !== null && x.v < 0) ? `Year-on-year change is not shown when the earlier ${per} was a loss.` : undefined}
            />
          ))}
        </div>

        <div id="returns" className="jump-target mt-5 grid gap-5 lg:grid-cols-2">
          <Panel
            title={marginTitle}
            titleText={marginTitle}
            subtitle={`Gross, operating and net margin for each ${per} · dashed: sector median net margin`}
            downloadName={`${ticker}_margins_${basis}`}
            imageLabel={who}
            legend={{ show: 'phone', items: marginSeries.map((s) => ({ label: s.name, color: s.color, dashed: 'dashed' in s })) }}
            chart={(ref, narrow) => <EChart ref={ref} option={linesOverTime(palette, { unit: 'pct', periods: shown, series: marginSeries, source: src, endLabels: !narrow, zeroLine: true })} height={narrow ? 250 : 300} ariaLabel={marginTitle} />}
            table={ratioTable(bundle, ticker, margins, shown)}
          />
          <Panel
            title={roeTitle}
            titleText={roeTitle}
            subtitle={`Return on equity, ${annual ? 'profit for the year ÷ average equity' : 'trailing 12 months'} · dashed: sector median ROE`}
            downloadName={`${ticker}_returns_${basis}`}
            imageLabel={who}
            legend={{ show: 'phone', items: returnSeries.map((s) => ({ label: s.name, color: s.color, dashed: 'dashed' in s })) }}
            chart={(ref, narrow) => <EChart ref={ref} option={linesOverTime(palette, { unit: 'pct', periods: shown, series: returnSeries, source: src, endLabels: !narrow, zeroLine: true })} height={narrow ? 250 : 300} ariaLabel={roeTitle} />}
            table={ratioTable(bundle, ticker, returns, shown)}
            notes="Needs four quarters of profit, plus equity now and a year earlier; gaps mean one of those is missing."
          />
        </div>

        <SectionHeading id="valuation" title="Valuation" lead={`Multiples use ${valuationHistoryBasis(bundle.meta)} against ${annual ? 'the year’s profit and year-end equity' : 'trailing 12-month profit and quarter-end equity'}.`} action={timeControls} />
        <div className="grid gap-5 lg:grid-cols-2">
          {valBlocks.map((b) => (
            <Panel
              key={b.m}
              title={b.title}
              imageLabel={who}
              legend={{ show: 'phone', items: b.series.map((s) => ({ label: s.name, color: s.color, dashed: 'dashed' in s })) }}
              titleText={b.title}
              subtitle={`${b.def.label} by ${per} · amber: ${ticker} · dashed: sector median`}
              usesPrices
              downloadName={`${ticker}_${b.m}_${basis}`}
              chart={(ref, narrow) => <EChart ref={ref} option={linesOverTime(palette, { unit: 'x', periods: shown, series: b.series, source: src, endLabels: !narrow, yMin: 0 })} height={narrow ? 230 : 270} ariaLabel={b.title} />}
              table={ratioTable(bundle, ticker, [b.m], shown)}
              notes={b.nmCount ? `${b.nmCount} ${per}${b.nmCount > 1 ? 's' : ''} in this range show${b.nmCount > 1 ? '' : 's'} a gap because profit was a loss (P/E not meaningful).` : undefined}
            />
          ))}
        </div>

        <RatioTables ticker={ticker} quarters={quarters} years={years} lastFY={lastFY ?? null} onCompare={() => nav(`/${slug}/compare?t=${ticker}`)} />
        <Disclaimer />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ price panel (lazy data)
type PriceRange = '1M' | '6M' | '1Y' | '5Y' | 'Max';
const DAYS: Record<PriceRange, number> = { '1M': 31, '6M': 183, '1Y': 366, '5Y': 1827, Max: Infinity };

function PricePanel({ ticker }: { ticker: string }) {
  const { bundle, slug } = useSector();
  const { palette } = useTheme();
  const prices = use(loadPrices(slug, ticker));
  const pts = prices.points;
  const lastDay = pts.at(-1)?.[0] ?? 0;
  const covers = (rg: PriceRange) => DAYS[rg] === Infinity || (pts[0] && pts[0][0] <= lastDay - DAYS[rg] * 0.9);
  // Default to one year, or the longest range a short history (a new listing) actually covers.
  const [range, setRange] = useState<PriceRange>(() => (['1Y', '6M', '1M'] as PriceRange[]).find(covers) ?? 'Max');
  const [log, setLog] = useState(false);
  const slice = (r: PriceRange) => (DAYS[r] === Infinity ? pts : pts.filter(([d]) => d >= lastDay - DAYS[r]));
  const ret = (r: PriceRange) => { const s = slice(r); return s.length > 1 ? s.at(-1)![1] / s[0][1] - 1 : null; };
  const cur = slice(range);
  const r = ret(range);
  const available = covers;
  const title = r !== null
    ? `${ticker} is ${r >= 0 ? 'up' : 'down'} ${fmt(Math.abs(r), 'pct')} ${range === 'Max' ? (pts.length < 60 ? `since listing (${pts.length} trading days)` : `over the full history since ${new Date(pts[0][0] * 86400000).getUTCFullYear()}`) : 'over '}${range === 'Max' ? '' : range === '1M' ? 'the past month' : range === '6M' ? 'six months' : range === '1Y' ? 'the past year' : 'five years'}`
    : `${ticker} share price`;
  const derivedFrom = bundle.meta.basis.derivedPricesFrom;
  const option = useMemo(() => priceChart(palette, { points: cur, ticker, up: (r ?? 0) >= 0, log, source: `Adjusted for bonus issues · prices to ${fmtDate(bundle.meta.asOf.prices)}` }), [palette, cur, ticker, r, log, bundle.meta.asOf.prices]);
  return (
    <Panel
      title={title}
      titleText={title}
      subtitle={`Daily closing price, Rs, adjusted for bonus issues · ${cur.length.toLocaleString('en-US')} trading days`}
      usesPrices
      downloadName={`${ticker}_price_${range}`}
      imageLabel={`${ticker} · ${bundle.companyByTicker.get(ticker)!.name}`}
      controls={
        <>
          <div role="radiogroup" aria-label="Price range" className="flex flex-wrap gap-1">
            {(Object.keys(DAYS) as PriceRange[]).map((rg) => {
              const rr = ret(rg);
              const ok = available(rg);
              return (
                <button
                  key={rg}
                  type="button"
                  role="radio"
                  aria-checked={range === rg}
                  disabled={!ok}
                  onClick={() => { setRange(rg); track('insights_period_change', { sector: slug, view: 'price', period: rg }); }}
                  className={`flex min-w-[52px] flex-col items-center rounded-lg border px-2 py-1 transition-colors disabled:opacity-40 ${range === rg ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink-2 hover:border-line-strong'}`}
                >
                  <span className="text-[12px] font-semibold">{rg}</span>
                  <span className={`num text-[10.5px] font-medium ${range === rg ? 'text-surface/80' : rr === null ? 'text-faint' : rr >= 0 ? 'text-pos' : 'text-neg'}`}>{ok ? fmtChange(rr, 'pct') : '—'}</span>
                </button>
              );
            })}
          </div>
          {(range === 'Max' || range === '5Y') && (
            <Segmented label="Scale" size="sm" value={log ? 'log' : 'linear'} onChange={(v) => setLog(v === 'log')} options={[{ value: 'linear', label: 'Linear' }, { value: 'log', label: 'Log' }]} />
          )}
        </>
      }
      chart={(ref, narrow) => <EChart ref={ref} option={option} height={narrow ? 260 : 340} ariaLabel={title} />}
      notes={derivedFrom ? `Actual closing prices before ${fmtDate(derivedFrom)}; from then on, market cap ÷ number of shares.` : undefined}
    />
  );
}

// ------------------------------------------------------------------ helpers: ratio tables
interface RatioRow { id: string; label: string; unit: Unit; cells: Record<string, Cell> }

function ratioTable(bundle: ReturnType<typeof useSector>['bundle'], ticker: string, metrics: string[], periods: string[]) {
  const rows = [...periods].reverse();
  return {
    rows,
    rowKey: (p: string) => p,
    columns: [
      { key: 'p', header: periods[0] && isFY(periods[0]) ? 'Year' : 'Quarter', align: 'left' as const, sticky: true, render: (p: string) => periodLabel(p), sortValue: (p: string) => p },
      ...metrics.map((m) => {
        const def = bundle.metric(m);
        return {
          key: m,
          header: def.label,
          sub: UNIT_LABEL[def.unit],
          render: (p: string) => fmtCell(bundle.cell(ticker, p, m), def.unit),
          title: (p: string) => STATUS_HELP[bundle.cell(ticker, p, m).s] || undefined,
          sortValue: (p: string) => bundle.value(ticker, p, m),
        };
      }),
    ],
  };
}

function RatioTables({ ticker, quarters, years, lastFY, onCompare }: { ticker: string; quarters: string[]; years: string[]; lastFY: string | null; onCompare: () => void }) {
  const { bundle } = useSector();
  const [basis, setBasis] = useState<Basis>('annual');
  const co = bundle.companyByTicker.get(ticker)!;
  const cfg = bundle.meta.config;
  const cc = cfg.companyCharts!;
  const statement = [...cc.flows, 'gross_profit', 'operating_profit', 'total_equity', 'market_cap'].filter((m, i, a) => bundle.has(m) && a.indexOf(m) === i);
  const ratioIds = (basis === 'annual' ? cfg.compare?.annual : cfg.compare?.quarterly) ?? [];
  const ratios = ratioIds.filter((e) => !e.startsWith('rank:') && bundle.has(e));
  const periods = basis === 'annual' ? [...years].reverse() : [...quarters].reverse().slice(0, 12);
  const ids = [...statement, ...ratios];
  const rows: RatioRow[] = ids.map((id) => {
    const def = bundle.metric(id);
    return { id, label: def.label, unit: def.unit, cells: Object.fromEntries(periods.map((p) => [p, bundle.cell(ticker, p, id)])) };
  });
  const status = co.annualStatus;
  return (
    <>
      <SectionHeading
        id="ratios"
        title="Full ratio history"
        lead={basis === 'annual' ? `${bundle.meta.yearType === 'calendar' ? 'Calendar years, January to December' : `Each fiscal year ends in ${fyMonthName(co.fyEndMonth)}`}. A year appears once all four quarters are in.` : 'The last 12 quarters. Margins and growth are for the quarter; ROE, P/E and P/S use trailing 12 months.'}
        action={<BasisSwitch value={basis} onChange={setBasis} />}
      />
      <Panel<RatioRow>
        title={basis === 'annual' && lastFY ? `${ticker} in figures, ${periodLabel(years[0])} to ${periodLabel(lastFY)}` : `${ticker} in figures, last ${periods.length} quarters`}
        titleText={`${ticker} ratio history (${basis})`}
        subtitle="PKR millions unless stated · n/a: not enough history · n/m: loss in this or the comparison period · —: balance sheet not yet filed"
        downloadName={`${ticker}_${basis}_ratios`}
        tableFirst
        table={{
          rows,
          rowKey: (r) => r.id,
          columns: [
            { key: 'metric', header: basis === 'annual' ? 'Year' : 'Quarter', align: 'left', sticky: true, minWidth: 190, render: (r) => <span className={statement.includes(r.id) ? 'font-medium text-ink' : 'text-ink-2'}>{r.label}</span> },
            ...periods.map((p) => ({
              key: p,
              header: periodLabel(p),
              sub: basis === 'annual' ? (status[p] && status[p] !== 'Complete' ? 'in progress' : undefined) : fiscalQuarter(p, co.fyEndMonth),
              render: (r: RatioRow) => <span className={r.cells[p]?.s !== 'ok' ? 'text-faint' : r.cells[p].v! < 0 ? 'text-neg' : ''}>{fmtCell(r.cells[p] ?? { v: null, s: 'blank' }, r.unit)}</span>,
              title: (r: RatioRow) => STATUS_HELP[r.cells[p]?.s ?? 'blank'] || undefined,
            })),
          ],
          rowClass: (r) => (r.id === statement.at(-1) ? '[&>td]:border-b-2 [&>td]:border-b-line-strong' : ''),
        }}
        notes={<button type="button" onClick={onCompare} className="font-medium text-brand-ink underline decoration-line-strong underline-offset-2 hover:decoration-brand">Compare {ticker} with up to three peers</button>}
      />
    </>
  );
}
