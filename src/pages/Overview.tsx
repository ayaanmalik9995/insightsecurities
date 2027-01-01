import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { CompanyCell } from '../components/ui/DataTable';
import { useSector } from '../lib/sector-context';
import { useTheme } from '../lib/theme';
import { fmt, fmtCell, fmtChange, fmtDate, STATUS_HELP } from '../lib/format';
import { periodLabel, periodMonth, qShift } from '../lib/periods';
import { track } from '../lib/analytics';
import type { Aggregate, HeroImage } from '../lib/types';
import { EChart } from '../components/charts/EChart';
import { columnsOverTime, linesOverTime, rankedBars, sparkline } from '../components/charts/builders';
import { tone } from '../components/charts/style';
import { BasisSwitch, Delta, Segmented, Select, type Basis } from '../components/ui/controls';
import { Disclaimer, Panel, SectionHeading } from '../components/ui/Panel';
import { useNarrow } from '../lib/useNarrow';
import { ShareButton } from '../components/ui/ShareButton';

type Range = '12q' | '20q' | 'all';
const RANGE_N: Record<Range, number> = { '12q': 12, '20q': 20, all: Infinity };
const RANGE_YEARS: Record<Range, number> = { '12q': 3, '20q': 5, all: Infinity };

const pointAt = (a: Aggregate | null, p: string | null) => (a && p ? a.points.find((x) => x.p === p) ?? null : null);
const latestPoint = (a: Aggregate | null) => pointAt(a, a?.latest ?? null);

function basisText(a: Aggregate, p: string) {
  if (a.basis === 'ttm') return `12 months to ${periodMonth(p)}`;
  if (a.basis === 'point') return `At ${periodMonth(p)}`;
  return periodLabel(p);
}

export default function Overview() {
  const { bundle, slug } = useSector();
  const { palette } = useTheme();
  const narrow = useNarrow();
  const nav = useNavigate();
  const m = bundle.meta;
  const cfg = m.config;
  const [picked, setRange] = useState<Range>('12q');
  const [basis, setBasis] = useState<Basis>('quarterly');
  const annual = basis === 'annual';
  const range = annual && picked === '12q' ? '20q' : picked; // three bars say little, so full years start at five
  const yearWord = m.yearType === 'calendar' ? 'calendar year' : 'fiscal year';

  useEffect(() => { document.title = `${m.name} sector insights | Insight Securities`; }, [m.name]);

  // ---------- headline written from the data
  const head = useMemo(() => {
    const prof = bundle.aggregate(cfg.headline?.profit ?? '');
    const val = bundle.aggregate(cfg.headline?.valuation ?? '');
    const rev = bundle.aggregate(cfg.kpis.find((k) => k.startsWith('revenue') && bundle.aggregate(k)?.unit === 'pkr_mn') ?? 'revenue_ttm');
    const pp = latestPoint(prof), rp = latestPoint(rev), vp = latestPoint(val);
    const vPrev = val && vp ? pointAt(val, qShift(vp.p, -4)) : null;
    const name = m.shortName;
    let title = `${name}: sector insights`;
    if (pp?.yoy !== null && pp?.yoy !== undefined && pp) {
      const verb = pp.yoy >= 0 ? 'rose' : 'fell';
      title = `${name} profits ${verb} ${fmt(Math.abs(pp.yoy), 'pct', { digits: 0 })} in the 12 months to ${periodMonth(pp.p)}`;
      if (rp?.yoy !== null && rp?.yoy !== undefined) {
        const faster = Math.abs(pp.yoy) > Math.abs(rp.yoy);
        title += pp.yoy >= 0 && rp.yoy >= 0 ? `, ${faster ? 'faster' : 'slower'} than revenue (${fmtChange(rp.yoy, 'pct')})` : `; revenue ${fmtChange(rp.yoy, 'pct')}`;
      }
    }
    let deck = '';
    if (vp && vp.v !== null && val) {
      const metricName = bundle.metric(val.metric ?? '').label.replace(' (TTM)', '');
      deck = vPrev?.v
        ? `The sector's average ${metricName} ${vp.v < vPrev.v ? 'fell' : vp.v > vPrev.v ? 'rose' : 'held'} from ${fmt(vPrev.v, val.unit)} to ${fmt(vp.v, val.unit)} YoY`
        : `The sector's average ${metricName} is ${fmt(vp.v, val.unit)}`;
      const roe = bundle.aggregate('roe_ttm');
      const rr = latestPoint(roe);
      deck += rr?.v ? `, while return on equity across the sector stood at ${fmt(rr.v, 'pct')}.` : '.';
    }
    return { title, deck };
  }, [bundle, cfg, m.shortName]);

  // ---------- trend series
  const trendPoints = (id: string) => {
    const a = bundle.aggregate(id);
    if (!a) return [];
    if (annual) {
      const pts = (a.annual ?? []).filter((x) => x.v !== null);
      return pts.slice(Math.max(0, pts.length - RANGE_YEARS[range]));
    }
    const last = a.latest ? a.points.findIndex((x) => x.p === a.latest) : a.points.length - 1;
    const pts = a.points.slice(0, last + 1).filter((x) => x.v !== null);
    return pts.slice(Math.max(0, pts.length - RANGE_N[range]));
  };
  const revAgg = bundle.aggregate(cfg.trend?.revenue ?? '');
  const proAgg = bundle.aggregate(cfg.trend?.profit ?? '');
  const revPts = trendPoints(cfg.trend?.revenue ?? '');
  const proPts = trendPoints(cfg.trend?.profit ?? '');
  const many = revPts.length > 24; // a long run of quarters gets the full width of the page
  const barsMin = revPts.length > 16 ? revPts.length * 12 + 62 : undefined;
  const makeCols = (a: Aggregate | null, pts: typeof revPts, name: string) => (width: number) =>
    columnsOverTime(palette, {
      name,
      unit: 'pkr_mn',
      highlightLast: true,
      width,
      points: pts.map((x) => ({ p: x.p, v: x.v, yoy: x.yoy, yoyKind: a?.yoyKind, subtitle: annual ? `${x.n} of ${x.of} companies with a full year` : `${x.n} of ${x.of} companies reporting` })),
    });

  const lastRev = revPts.at(-1), lastPro = proPts.at(-1);
  const revTitle = lastRev && lastRev.yoy !== null
    ? `${annual ? 'Annual' : 'Quarterly'} revenue reached ${fmt(lastRev.v, 'pkr_mn', { compact: true, currency: true })} in ${periodLabel(lastRev.p)}, ${fmtChange(lastRev.yoy, 'pct')} YoY`
    : `Sector revenue by ${annual ? 'year' : 'quarter'}`;
  const proTitle = lastPro && lastPro.yoy !== null
    ? `Net profit ${lastPro.yoy >= 0 ? 'grew' : 'fell'} ${fmt(Math.abs(lastPro.yoy), 'pct')} YoY to ${fmt(lastPro.v, 'pkr_mn', { compact: true, currency: true })} in ${annual ? periodLabel(lastPro.p) : 'the quarter'}`
    : `Sector net profit by ${annual ? 'year' : 'quarter'}`;
  const periodHead = annual ? 'Year' : 'Quarter';

  // ---------- margins
  const marginIds = cfg.trend?.margins ?? [];
  const marginSeries = marginIds.map((id, i) => {
    const a = bundle.aggregate(id)!;
    return {
      a,
      name: a.label.replace(' (TTM)', ''),
      color: [palette.data, palette.brand, palette.accent][i] ?? palette.data2,
      points: trendPoints(id).map((x) => ({ p: x.p, v: x.v, yoy: x.yoy, yoyKind: a.yoyKind })),
    };
  });
  const marginPeriods = [...new Set(marginSeries.flatMap((s) => s.points.map((x) => x.p)))].sort();
  const net = marginSeries.find((s) => /net/i.test(s.name)) ?? marginSeries.at(-1);
  const netLast = net?.points.at(-1);
  const marginTitle = net && netLast && netLast.yoy !== null && netLast.yoy !== undefined
    ? `${net.name} ${netLast.yoy >= 0 ? 'widened' : 'narrowed'} ${(Math.abs(netLast.yoy) * 100).toFixed(1)} percentage points YoY, to ${fmt(netLast.v, 'pct')}`
    : 'Sector margins over time';

  return (
    <div>
      {/* ------------------------------------------------ research note band */}
      <section className="relative overflow-hidden bg-brand-deep text-on-deep">
        {cfg.heroImage && <SectorPhoto image={cfg.heroImage} />}
        <div className={`relative mx-auto max-w-[1280px] px-4 pb-24 sm:px-6 lg:px-8 lg:pb-28 lg:pt-16 pt-10 sm:pt-14`}>
          <div className="rise lg:max-w-[50%] xl:max-w-[52%]">
            <h1 className="serif max-w-[22ch] text-[30px] font-semibold leading-[1.12] sm:text-[40px] lg:text-[44px]">{head.title}.</h1>
            {head.deck && <p className="mt-5 max-w-[62ch] text-[15.5px] leading-relaxed text-on-deep-muted sm:text-[17px]">{head.deck}</p>}
            {/* Phones: two even rows (primary + share icon, then browse). Wider: one row. */}
            <div className="mt-7 grid grid-cols-[1fr_auto] gap-2 sm:flex sm:flex-wrap">
              <Link to={`/${slug}/valuation`} className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-white px-5 text-[14px] font-semibold text-brand-deep transition-transform duration-150 hover:bg-white/90 active:scale-[0.97]">
                What looks cheap? <ArrowRight aria-hidden className="size-4" />
              </Link>
              <ShareButton tone="deep" compactOnPhone className="sm:order-last" item={`${slug}_overview`} text={`${head.title}. Insight Securities sector insights:`} />
              <Link to={`/${slug}/companies`} className="col-span-2 inline-flex h-10 items-center justify-center rounded-full border border-on-deep-line px-5 text-[14px] font-semibold text-on-deep transition-colors hover:bg-white/5">
                Browse {bundle.companies.length} companies
              </Link>
            </div>
          <dl className="mt-9 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-on-deep-line pt-5 text-[13px] sm:grid-cols-3">
            {[
              ['Companies covered', `${bundle.companies.length} PSX-listed`],
              ['Results to', `${periodLabel(m.asOf.financialsPeriod)} (${fmtDate(m.asOf.financials)})`],
              ['Prices to', fmtDate(m.asOf.prices)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-on-deep-muted">{k}</dt>
                <dd className="num mt-0.5 font-semibold text-on-deep">{v}</dd>
              </div>
            ))}
          </dl>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* ------------------------------------------------ KPI strip */}
        <section aria-label="Key sector figures" className="relative -mt-14 grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,26,21,0.04)] md:grid-cols-3 lg:grid-cols-5">
          {cfg.kpis.map((id, i) => {
            const a = bundle.aggregate(id);
            const pt = latestPoint(a);
            if (!a || !pt) return null;
            const idx = a.points.findIndex((x) => x.p === pt.p);
            const spark = a.points.slice(Math.max(0, idx - 11), idx + 1).map((x) => x.v);
            const t = a.direction === 'neutral' ? 'neutral' : tone(pt.yoy, a.direction);
            return (
              <div key={id} className={`flex flex-col border-line p-4 sm:p-5 ${i > 0 ? 'border-l' : ''} ${i >= 2 ? 'max-md:border-t' : ''} ${i === 4 ? 'max-md:col-span-2 max-lg:border-t' : ''} ${i === 2 ? 'max-md:border-l-0' : ''} ${i === 3 ? 'md:max-lg:border-l-0 md:max-lg:border-t' : ''}`}>
                <h2 className="text-[12.5px] font-medium text-muted">{a.label}</h2>
                <p className="num mt-2 whitespace-nowrap text-[21px] font-semibold leading-none tracking-[-0.02em] text-ink sm:text-[26px] xl:text-[28px]">
                  {fmt(pt.v, a.unit, { compact: true, currency: a.unit === 'pkr_mn' })}
                </p>
                <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted">
                  <Delta text={fmtChange(pt.yoy, a.yoyKind)} tone={t} size="xs" />
                  <span>YoY</span>
                </p>
                <div className="mt-3 h-9" aria-hidden>
                  <EChart option={sparkline(palette, spark, t === 'neg' ? palette.neg : palette.brand)} height={36} ariaLabel={`${a.label} trend, last 12 quarters`} />
                </div>
                <p className="mt-1.5 text-[11px] text-faint">{basisText(a, pt.p)}{pt.n < pt.of ? ` · ${pt.n} of ${pt.of} cos.` : ''}</p>
              </div>
            );
          })}
        </section>

        {/* ------------------------------------------------ revenue & profit */}
        <SectionHeading
          id="trend"
          title="Revenue and profit"
          lead={annual ? `Totals by ${yearWord}${m.yearType === 'calendar' ? ' (January to December), each the sum of its four quarters' : ''}. A company counts once its year is complete.` : 'Quarterly totals across the sector. Each company is counted in the calendar quarter its results cover, so June and December year-ends line up.'}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <BasisSwitch value={basis} onChange={(v) => { setBasis(v); track('insights_period_change', { sector: slug, view: 'trend_basis', period: v }); }} />
              <Segmented<Range>
                label="Range"
                value={range}
                onChange={(v) => { setRange(v); track('insights_period_change', { sector: slug, view: 'trend', period: v }); }}
                options={[...(annual ? [] : [{ value: '12q' as const, label: '3 years' }]), { value: '20q', label: '5 years' }, { value: 'all', label: 'All' }]}
              />
            </div>
          }
        />
        <div className={`grid gap-5 ${many ? '' : 'lg:grid-cols-2'}`}>
          <Panel
            id="sector-revenue"
            title={revTitle}
            titleText={revTitle}
            subtitle={`Net sales, PKR, by ${annual ? `${yearWord} · ${revPts.length} years` : `calendar quarter · ${revPts.length} quarters`}`}
            downloadName={`${slug}_sector_revenue_${basis}`}
            imageWidth={many ? 1000 : undefined}
            chart={(ref, narrow) => <EChart ref={ref} option={makeCols(revAgg, revPts, 'Sector revenue')} minWidth={barsMin} height={narrow ? 250 : 300} ariaLabel={revTitle} />}
            table={{
              rows: [...revPts].reverse(),
              rowKey: (r) => r.p,
              columns: [
                { key: 'p', header: periodHead, align: 'left', sticky: true, render: (r) => periodLabel(r.p), sortValue: (r) => r.p },
                { key: 'v', header: 'Revenue', sub: 'PKR mn', render: (r) => fmt(r.v, 'pkr_mn'), sortValue: (r) => r.v },
                { key: 'yoy', header: 'YoY', sub: '%', render: (r) => <Delta text={fmtChange(r.yoy, 'pct')} tone={tone(r.yoy)} />, sortValue: (r) => r.yoy },
                { key: 'n', header: 'Companies', render: (r) => `${r.n} of ${r.of}`, sortValue: (r) => r.n },
              ],
            }}
          />
          <Panel
            id="sector-profit"
            title={proTitle}
            titleText={proTitle}
            subtitle={`Net profit attributable to owners, PKR, by ${annual ? yearWord : 'calendar quarter'} · losses shown below zero`}
            downloadName={`${slug}_sector_profit_${basis}`}
            imageWidth={many ? 1000 : undefined}
            chart={(ref, narrow) => <EChart ref={ref} option={makeCols(proAgg, proPts, 'Sector net profit')} minWidth={barsMin} height={narrow ? 250 : 300} ariaLabel={proTitle} />}
            table={{
              rows: [...proPts].reverse(),
              rowKey: (r) => r.p,
              columns: [
                { key: 'p', header: periodHead, align: 'left', sticky: true, render: (r) => periodLabel(r.p), sortValue: (r) => r.p },
                { key: 'v', header: 'Net profit', sub: 'PKR mn', render: (r) => fmt(r.v, 'pkr_mn'), sortValue: (r) => r.v },
                { key: 'yoy', header: 'YoY', sub: '%', render: (r) => <Delta text={fmtChange(r.yoy, 'pct')} tone={tone(r.yoy)} />, sortValue: (r) => r.yoy },
                { key: 'n', header: 'Companies', render: (r) => `${r.n} of ${r.of}`, sortValue: (r) => r.n },
              ],
            }}
          />
        </div>

        <div className="mt-5">
          <Panel
            id="margins"
            title={marginTitle}
            titleText={marginTitle}
            subtitle={`Sector gross, operating and net margin, ${annual ? `by ${yearWord}` : 'trailing 12 months'} · sum of profits ÷ sum of sales`}
            downloadName={`${slug}_sector_margins_${basis}`}
            legend={{ show: 'phone', items: marginSeries.map((s) => ({ label: narrow ? `${s.name} ${fmt(s.points.at(-1)?.v ?? null, 'pct')}` : s.name, color: s.color })) }}
            chart={(ref, narrow) => (
              <EChart
                ref={ref}
                option={linesOverTime(palette, { unit: 'pct', periods: marginPeriods, series: marginSeries, endLabels: true, narrow })}
                height={narrow ? 260 : 320}
                ariaLabel={marginTitle}
              />
            )}
            table={{
              rows: [...marginPeriods].reverse(),
              rowKey: (r) => r,
              columns: [
                { key: 'p', header: periodHead, align: 'left' as const, sticky: true, render: (r: string) => periodLabel(r), sortValue: (r: string) => r },
                ...marginSeries.map((s) => ({
                  key: s.a.id,
                  header: s.name,
                  sub: '%',
                  render: (r: string) => fmt(s.points.find((x) => x.p === r)?.v ?? null, 'pct'),
                  sortValue: (r: string) => s.points.find((x) => x.p === r)?.v ?? null,
                })),
              ],
            }}
          />
        </div>

        <LeagueTables onPick={(t) => nav(`/${slug}/company/${t}`)} />
        <Disclaimer />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ league tables
/** "TTM" ranks the last 12 months; a quarter ranks that quarter on its own, with growth QoQ. */
function LeagueTables({ onPick }: { onPick: (ticker: string) => void }) {
  const { bundle, slug } = useSector();
  const { palette } = useTheme();
  const tables = bundle.meta.config.leagueTables.filter((t) => bundle.has(t.ttm) && bundle.has(t.quarter));
  const [choice, setChoice] = useState('ttm');
  const ttm = choice === 'ttm';
  const period = ttm ? bundle.latestCovered('Q', tables.map((t) => t.ttm)) ?? bundle.latestCovered('Q', ['ttm_net_sales']) ?? bundle.meta.quarters.at(-1)! : choice;
  const options = [{ value: 'ttm', label: 'TTM' }, ...[...bundle.meta.quarters].reverse().slice(0, 16).map((q) => ({ value: q, label: periodLabel(q) }))];
  const onEvents = useMemo(() => ({
    click: (e: unknown) => {
      const { componentType, name, value } = e as { componentType?: string; name?: string; value?: unknown };
      const ticker = componentType === 'yAxis' ? String(value) : name;
      if (ticker) onPick(ticker);
    },
  }), [onPick]);

  return (
    <>
      <SectionHeading
        id="league"
        title="League tables"
        lead="Who leads the sector on growth and margins. Click a company to open its page."
        action={<Select label="Period" value={choice} onChange={(v) => { setChoice(v); track('insights_period_change', { sector: slug, view: 'league', period: v }); }} options={options} />}
      />
      <div className="grid gap-5 md:grid-cols-2">
        {tables.map((t) => {
          const id = ttm ? t.ttm : t.quarter;
          const def = bundle.metric(id);
          const name = `${t.label} (${ttm ? 'TTM' : id.endsWith('_qoq') ? 'QoQ' : periodLabel(period)})`;
          const rows = bundle.cross(period, id).map((r) => ({ ticker: r.ticker, name: r.name, v: r.v, s: r.s }));
          const ok = rows.filter((r) => r.v !== null);
          const sorted = [...ok].sort((a, b) => (def.direction === 'lower' ? a.v! - b.v! : b.v! - a.v!));
          const avg = bundle.averageSeries(id, [period])[0].v;
          const leader = sorted[0];
          const rest = leader ? ` leads on ${t.label.toLowerCase()} at ${fmt(leader.v, def.unit)}${!ttm && id.endsWith('_qoq') ? ' QoQ' : ''}` : `${t.label}: no data for ${periodLabel(period)}`;
          const title = `${leader?.ticker ?? ''}${rest}`;
          const periodText = ttm ? `12 months to ${periodMonth(period)}` : periodLabel(period);
          return (
            <Panel
              key={t.ttm}
              id={`league-${t.ttm}`}
              title={<>{leader && <Link to={`/${slug}/company/${leader.ticker}`} className="underline-offset-4 hover:text-brand-ink hover:underline">{leader.ticker}</Link>}{rest}</>}
              titleText={title}
              subtitle={`${t.label}${ttm ? ' (TTM)' : id.endsWith('_qoq') ? ' (QoQ)' : ''} · ${periodText} · sector average ${fmt(avg, def.unit)}`}
              downloadName={`${slug}_${id}_${period}`}
              chart={(ref) =>
                ok.length ? (
                  <EChart
                    ref={ref}
                    option={rankedBars(palette, { rows, unit: def.unit, direction: def.direction, average: avg, periodText, metricName: name })}
                    height={Math.max(220, ok.length * 26 + 60)}
                    ariaLabel={title}
                    onEvents={onEvents}
                  />
                ) : (
                  <p className="px-4 py-16 text-center text-[13px] text-muted">No company has reported this figure for {periodLabel(period)} yet. Pick an earlier quarter.</p>
                )
              }
              table={{
                rows: [...sorted, ...rows.filter((r) => r.v === null)],
                rowKey: (r) => r.ticker,
                columns: [
                  { key: 'rank', header: '#', align: 'left', render: (r) => (r.v === null ? '' : sorted.indexOf(r) + 1) },
                  { key: 'ticker', header: 'Company', align: 'left', sticky: true, render: (r) => <CompanyCell ticker={r.ticker} name={r.name} />, sortValue: (r) => r.ticker },
                  { key: 'v', header: name, render: (r) => fmtCell(r, def.unit), title: (r) => STATUS_HELP[r.s] || undefined, sortValue: (r) => r.v },
                ],
                onRowClick: (r) => onPick(r.ticker),
              }}
            />
          );
        })}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ hero photo
/**
 * Sector photograph (set per sector in sectors.config.json). On phones and tablets it
 * sits behind the top-right of the headline, cropped to the subject, dimmed and fading
 * out to the left and bottom so the text stays readable; on desktop it fills the right
 * of the band and fades in from the left, so text never sits on it.
 * Decorative: the headline carries the meaning, so the image has empty alt text.
 */
function SectorPhoto({ image }: { image: HeroImage }) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const base = `${import.meta.env.BASE_URL}${image.src}`;
  // Already downloaded (it is preloaded with the page)? Show it at once; fade only when it arrives late.
  useLayoutEffect(() => { if (ref.current?.complete && ref.current.naturalWidth) setLoaded(true); }, []);
  return (
    <div aria-hidden className="hero-photo pointer-events-none absolute right-0 top-0 h-[300px] w-[72%] sm:h-[360px] sm:w-[62%] lg:inset-y-0 lg:h-auto lg:w-[56%] xl:w-[60%]">
      <img
        ref={ref}
        src={`${base}-1376.webp`}
        srcSet={`${base}-800.webp 800w, ${base}-1376.webp 1376w`}
        sizes="(min-width: 1024px) 64vw, 100vw"
        alt=""
        width={1376}
        height={768}
        fetchPriority="high"
        decoding="async"
        onLoad={() => setLoaded(true)}
        className={`hero-photo-img h-full w-full object-cover object-[78%_35%] lg:object-[85%_50%] ${loaded ? 'is-loaded' : ''}`}
      />
    </div>
  );
}
