import { useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CompanyCell } from '../components/ui/DataTable';
import { useSector, valuationBasis } from '../lib/sector-context';
import { useTheme } from '../lib/theme';
import { fmt, fmtCell, fmtDate, STATUS_HELP } from '../lib/format';
import { periodLabel, periodMonth } from '../lib/periods';
import { track } from '../lib/analytics';
import type { Cell } from '../lib/types';
import { average } from '../lib/data';
import { EChart } from '../components/charts/EChart';
import { valuationBubbles, type BubbleRow } from '../components/charts/builders';
import { Segmented, Select } from '../components/ui/controls';
import { Disclaimer, PageIntro, Panel, SectionHeading } from '../components/ui/Panel';
import { RankedList, compareAverages, compareColumns, compareRows, compareSpecs } from '../components/CompareTable';

export default function Valuation() {
  const { bundle, slug } = useSector();
  const { palette } = useTheme();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const vm = bundle.meta.config.valuationMap;
  const m = bundle.meta;

  useEffect(() => { document.title = `Valuation: ${m.name} | Insight Securities Insights`; }, [m.name]);

  // ---------------------------------------------------------------- valuation map
  const mapDefault = vm ? bundle.latestCovered('Q', [vm.x, vm.y]) ?? m.quarters.at(-1)! : m.quarters.at(-1)!;
  const mapPeriod = params.get('q') && m.quarters.includes(params.get('q')!) ? params.get('q')! : mapDefault;
  const setParam = (k: string, v: string) => { const n = new URLSearchParams(params); n.set(k, v); setParams(n, { replace: true }); };

  const map = useMemo(() => {
    if (!vm) return null;
    const xDef = bundle.metric(vm.x), yDef = bundle.metric(vm.y), sDef = bundle.metric(vm.size);
    const plotted: BubbleRow[] = [];
    const excluded: { ticker: string; name: string; x: Cell; y: Cell; size: number | null }[] = [];
    for (const c of bundle.companies) {
      const x = bundle.cell(c.ticker, mapPeriod, vm.x), y = bundle.cell(c.ticker, mapPeriod, vm.y);
      if (x.s === 'ok' && y.s === 'ok' && y.v! > 0) plotted.push({ ticker: c.ticker, name: c.name, x: x.v!, y: y.v!, size: bundle.value(c.ticker, mapPeriod, vm.size) });
      else excluded.push({ ticker: c.ticker, name: c.name, x, y, size: bundle.value(c.ticker, mapPeriod, vm.size) });
    }
    const mx = average(plotted.map((r) => r.x)) ?? 0, my = average(plotted.map((r) => r.y)) ?? 0;
    const strong = plotted.filter((r) => r.y <= my && r.x >= mx).sort((a, b) => a.y / a.x - b.y / b.x);
    const weak = plotted.filter((r) => r.y > my && r.x < mx);
    return { xDef, yDef, sDef, plotted, excluded, mx, my, strong, weak };
  }, [bundle, vm, mapPeriod]);

  const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const mapTitle = map
    ? map.strong.length
      ? `${map.strong.length === 1 ? 'One company sits' : `${map.strong.length} companies sit`} in the cheap-and-strong corner: ${list(map.strong.map((r) => r.ticker))}`
      : 'No company is both cheaper and more profitable than the sector average'
    : 'Valuation map';

  // ---------------------------------------------------------------- comparison table
  const mode = (params.get('basis') === 'annual' ? 'annual' : 'quarterly') as 'annual' | 'quarterly';
  const entries = mode === 'annual' ? m.config.compare?.annual ?? [] : m.config.compare?.quarterly ?? [];
  const specs = useMemo(() => compareSpecs(bundle, entries), [bundle, entries]);
  const valueSpec = specs.find((s) => s.unit === 'x');
  const fyDefault = bundle.latestCovered('FY', specs.slice(0, 2).map((s) => s.id)) ?? m.fiscalYears.at(-1)!;
  const qDefault = bundle.latestCovered('Q', specs.filter((s) => s.unit === 'x').map((s) => s.id)) ?? m.quarters.at(-1)!;
  const tablePeriod = mode === 'annual'
    ? (params.get('fy') && m.fiscalYears.includes(params.get('fy')!) ? params.get('fy')! : fyDefault)
    : (params.get('cq') && m.quarters.includes(params.get('cq')!) ? params.get('cq')! : qDefault);
  const rows = useMemo(() => compareRows(bundle, specs, tablePeriod), [bundle, specs, tablePeriod]);
  const cols = useMemo(() => compareColumns(bundle, specs, rows, tablePeriod, (t) => nav(`/${slug}/company/${t}`)), [bundle, specs, rows, tablePeriod, nav, slug]);
  const avgs = useMemo(() => compareAverages(specs, rows), [specs, rows]);
  const tableTitle = (() => {
    if (!valueSpec) return 'All companies side by side';
    const ok = rows.filter((r) => r.cells[valueSpec.id]?.s === 'ok' && r.cells[valueSpec.id].v! > 0).sort((a, b) => a.cells[valueSpec.id].v! - b.cells[valueSpec.id].v!);
    if (ok.length < 2) return 'All companies side by side';
    const lo = ok[0], hi = ok.at(-1)!;
    return `${lo.ticker} is the cheapest on ${valueSpec.label} at ${fmt(lo.cells[valueSpec.id].v, 'x')}; ${hi.ticker} the most expensive at ${fmt(hi.cells[valueSpec.id].v, 'x')}`;
  })();
  const qOptions = [...m.quarters].reverse().slice(0, 24).map((q) => ({ value: q, label: periodLabel(q) }));

  return (
    <div>
      <PageIntro
        title="Valuation"
        lead={map && map.plotted.length ? <>Average {map.yDef.label.replace(' (TTM)', '')} of <b className="num font-semibold text-ink">{fmt(map.my, map.yDef.unit)}</b> against an average {map.xDef.label.replace(' (TTM)', '')} of <b className="num font-semibold text-ink">{fmt(map.mx, map.xDef.unit)}</b> in {periodLabel(mapPeriod)}. Below the dashed line is cheaper than the sector; to the right is more profitable.</> : undefined}
        meta={<><span>Multiples use the {valuationBasis(m, mapPeriod)}</span><span>Prices to {fmtDate(m.asOf.prices)}</span></>}
      />
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="mt-8">
          {map && vm && (
            <Panel
              id="valuation-map"
              title={mapTitle}
              titleText={mapTitle}
              subtitle={`${map.yDef.label} vs ${map.xDef.label} · bubble size = ${map.sDef.label.toLowerCase()} · ${periodLabel(mapPeriod)}`}
              downloadName={`${slug}_valuation_map_${mapPeriod}`}
              controls={<Select label="Quarter" hideLabel value={mapPeriod} onChange={(v) => { setParam('q', v); track('insights_period_change', { sector: slug, view: 'valuation_map', period: v }); }} options={qOptions} />}
              chart={(ref, narrow) => (
                <EChart
                  ref={ref}
                  option={valuationBubbles(palette, {
                    rows: map.plotted, xUnit: map.xDef.unit, yUnit: map.yDef.unit, sizeUnit: map.sDef.unit,
                    xName: map.xDef.label, yName: map.yDef.label, sizeName: map.sDef.label,
                    periodText: periodLabel(mapPeriod), narrow,
                  })}
                  height={narrow ? 380 : 520}
                  ariaLabel={mapTitle}
                  onEvents={{ click: (e) => { const n = (e as { name?: string }).name; if (n) nav(`/${slug}/company/${n}`); } }}
                />
              )}
              table={{
                rows: [...map.plotted.map((r) => ({ ticker: r.ticker, name: r.name, size: r.size, x: { v: r.x, s: 'ok' } as Cell, y: { v: r.y, s: 'ok' } as Cell, plotted: true })), ...map.excluded.map((r) => ({ ...r, plotted: false }))],
                rowKey: (r) => r.ticker,
                onRowClick: (r) => nav(`/${slug}/company/${r.ticker}`),
                initialSort: { key: 'y', dir: 'asc' },
                columns: [
                  { key: 't', header: 'Company', align: 'left', sticky: true, render: (r) => <CompanyCell ticker={r.ticker} name={r.name} />, sortValue: (r) => r.ticker },
                  { key: 'y', header: map.yDef.label, sub: 'x', render: (r) => fmtCell(r.y, map.yDef.unit), title: (r) => STATUS_HELP[r.y.s] || undefined, sortValue: (r) => (r.plotted ? r.y.v : null) },
                  { key: 'x', header: map.xDef.label, sub: '%', render: (r) => fmtCell(r.x, map.xDef.unit), title: (r) => STATUS_HELP[r.x.s] || undefined, sortValue: (r) => (r.x.s === 'ok' ? r.x.v : null) },
                  { key: 's', header: map.sDef.label, sub: 'PKR mn', render: (r) => fmt(r.size, map.sDef.unit), sortValue: (r) => r.size },
                  { key: 'q', header: 'Quadrant', align: 'left', render: (r) => (!r.plotted ? <span className="text-faint">—</span> : r.y.v! <= map.my ? (r.x.v! >= map.mx ? <span className="font-semibold text-brand-ink">Cheap and strong</span> : 'Cheap and weak') : r.x.v! >= map.mx ? 'Expensive and strong' : 'Expensive and weak') },
                ],
              }}
            />
          )}
        </div>

        <SectionHeading
          id="compare-table"
          title="All companies side by side"
          lead="Green marks the cheaper companies in the valuation columns, and the stronger ones everywhere else."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="Basis"
                value={mode}
                onChange={(v) => { const n = new URLSearchParams(params); n.set('basis', v); setParams(n, { replace: true }); track('insights_period_change', { sector: slug, view: 'compare_table', period: v }); }}
                options={[{ value: 'quarterly', label: 'TTM' }, { value: 'annual', label: m.yearType === 'calendar' ? 'Calendar year' : 'Fiscal year' }]}
              />
              {mode === 'annual' ? (
                <Select label="Year" hideLabel value={tablePeriod} onChange={(v) => setParam('fy', v)} options={[...m.fiscalYears].reverse().map((f) => ({ value: f, label: periodLabel(f) }))} />
              ) : (
                <Select label="Quarter" hideLabel value={tablePeriod} onChange={(v) => setParam('cq', v)} options={[...m.quarters].reverse().slice(0, 24).map((q) => ({ value: q, label: periodLabel(q) }))} />
              )}
            </div>
          }
        />
        <Panel
          id="compare"
          title={tableTitle}
          titleText={tableTitle}
          subtitle={mode === 'annual' ? `${periodLabel(tablePeriod)}: ${m.yearType === 'calendar' ? 'January to December for every company' : "each company's own fiscal year (June or December)"} · P/E, P/S, P/B on the ${valuationBasis(m, tablePeriod)}` : `12 months to ${periodMonth(tablePeriod)} · growth marked QoQ or YoY is for the quarter alone · ${valuationBasis(m, tablePeriod)}`}
          downloadName={`${slug}_comparison_${tablePeriod}`}
          tableFirst
          chartLabel="Ranked"
          allowImage={false}
          chart={() => <RankedList key={tablePeriod + mode} specs={specs} rows={rows} initial={valueSpec?.id} onPick={(t) => nav(`/${slug}/company/${t}`)} />}
          table={{
            rows,
            rowKey: (r) => r.ticker,
            columns: cols,
            initialSort: valueSpec ? { key: valueSpec.id, dir: 'asc' } : undefined,
            footerRows: [{ key: 'average', label: 'Average', cells: avgs }],
          }}
        />
        <Disclaimer />
      </div>
    </div>
  );
}
