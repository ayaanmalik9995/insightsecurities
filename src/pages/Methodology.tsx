import { useEffect } from 'react';
import { CompanyCell } from '../components/ui/DataTable';
import { useSector } from '../lib/sector-context';
import { fmtDate } from '../lib/format';
import { fyMonthName, periodLabel } from '../lib/periods';
import type { Company } from '../lib/types';
import { Disclaimer, PageIntro, Panel, SectionHeading } from '../components/ui/Panel';

const RULES: { term: string; text: string }[] = [
  { term: 'Calendar quarters', text: 'Every company is placed in the calendar quarter its results cover (Mar, Jun, Sep, Dec), whatever its own fiscal year. Tooltips and tables also show the company’s own fiscal label, e.g. 1QFY27 for a June year-end company’s September quarter.' },
  { term: 'Sector totals', text: 'Sector revenue and profit are the sum of every company that reported for that quarter. Twelve-month (TTM) totals add each company’s last four quarters. When a company joins the data later (e.g. a new listing), totals step up; YoY changes therefore compare only companies present in both periods.' },
  { term: 'Sector margins and ROE', text: 'Calculated from sums, not averages of ratios: sector net margin = total TTM profit ÷ total TTM sales; sector ROE = total TTM profit ÷ the average of total equity now and four quarters before. Companies without the needed figures are left out of both numerator and denominator.' },
  { term: 'Sector averages', text: 'The simple average of the companies that have the figure, each counted equally. Average P/E and P/B use positive values only: loss-making companies (P/E not meaningful) are left out rather than counted as zero. One very high value can pull an average up.' },
  { term: 'TTM and QoQ', text: 'TTM is the trailing 12 months: the last four quarters added together, and growth compares them with the four quarters before. QoQ compares a quarter with the quarter before it, and YoY with the same quarter a year before. Change is not shown when the earlier period was a loss.' },
  { term: 'Period shown first', text: 'Views default to the latest quarter (or year) for which at least three quarters of the companies have the figures shown. A more recent, partial period can still be selected.' },
  { term: 'Missing balance sheets', text: 'Some quarterly results are published before the balance sheet. Until it is filed, equity and the ratios that use it (ROE, P/B) show “—” instead of zero. The Companies list then uses the previous quarter’s figure, with the period shown on hover.' },
  { term: 'Outliers', text: 'Charts clip extreme values (for example a P/E above 100x or growth from a very small base) so the rest of the sector stays readable. Clipped points are pinned to the chart edge and labelled with their true value; tables always show the exact figure.' },
  { term: 'Chart images', text: 'Any chart can be saved as a JPG. The image carries the Insight Securities logo, the title, the period and the source.' },
];

/** Extra rules for workbooks that carry daily market cap instead of share prices. */
const marketCapRules = (from?: string): typeof RULES => [
  { term: 'Share price', text: `${from ? `Actual closing prices are used before ${fmtDate(from)}. From then on, ` : ''}${from ? 'the' : 'The'} share price is market cap ÷ number of shares. The share counts are kept beside the workbook and are updated when a company issues shares.` },
  { term: 'Past quarters', text: 'The workbook gives trailing figures for the latest quarter. For earlier quarters the dashboard applies the same rules: the four quarters to that date, and the market cap on the last trading day of the quarter. The latest quarter uses the latest market cap, exactly as in the workbook.' },
];

export default function Methodology() {
  const { bundle } = useSector();
  const m = bundle.meta;
  useEffect(() => { document.title = `Methodology: ${m.name} | Insight Securities Insights`; }, [m.name]);
  const defs = m.notes.definitions;
  const rules = m.basis.price === 'marketcap' ? [...RULES.slice(0, 5), ...marketCapRules(m.basis.derivedPricesFrom), ...RULES.slice(5)] : RULES;
  return (
    <div>
      <PageIntro
        title="Methodology"
        lead="How every figure on these pages is calculated, where it comes from, and what n/a, n/m and the gaps mean."
        meta={<><span>Source workbook: {m.source.file}</span><span>Converted {fmtDate(m.generatedAt.slice(0, 10))}</span></>}
      />
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="grid gap-x-16 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            <SectionHeading title="Ratio definitions" lead="Taken word for word from the research team's workbook, so the dashboard and the spreadsheet always agree." />
            <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
              {defs.map((d) => (
                <div key={d.term} className="grid gap-1 px-5 py-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-6">
                  <dt className="text-[13.5px] font-semibold text-ink">{d.term}</dt>
                  <dd className="prose-measure text-[13.5px] leading-relaxed text-ink-2">{d.text}</dd>
                </div>
              ))}
            </dl>

            <SectionHeading title="How the dashboard uses the data" lead="Rules applied on top of the workbook when combining companies into a sector view." />
            <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
              {rules.map((d) => (
                <div key={d.term} className="grid gap-1 px-5 py-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-6">
                  <dt className="text-[13.5px] font-semibold text-ink">{d.term}</dt>
                  <dd className="prose-measure text-[13.5px] leading-relaxed text-ink-2">{d.text}</dd>
                </div>
              ))}
            </dl>

            {m.notes.sheetNotes.length > 0 && (
              <>
                <SectionHeading title="Notes from the workbook" />
                <ul className="space-y-3">
                  {m.notes.sheetNotes.map((n) => (
                    <li key={n.sheet + n.text.slice(0, 20)} className="rounded-xl border border-line bg-surface px-5 py-4 text-[13.5px] leading-relaxed text-ink-2">
                      <span className="mr-2 font-semibold text-ink">{n.sheet.replace('_', ' ')}.</span>{n.text}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <aside className="lg:pt-[7.5rem]">
            <div className="space-y-5 lg:sticky lg:top-20">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="text-[15px] font-semibold text-ink">Data as of</h2>
                <dl className="mt-3 space-y-2.5 text-[13px]">
                  {[
                    ['Results', `${periodLabel(m.asOf.financialsPeriod)}, quarter to ${fmtDate(m.asOf.financials)}`],
                    ['Balance sheets', fmtDate(m.asOf.balanceSheet)],
                    ['Share prices', fmtDate(m.asOf.prices)],
                    ['Workbook', m.source.file],
                    ['Fingerprint', m.source.sha256.slice(0, 12)],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4">
                      <dt className="text-muted">{k}</dt>
                      <dd className="num text-right font-medium text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="text-[15px] font-semibold text-ink">Markers</h2>
                <dl className="mt-3 space-y-3 text-[13px] leading-snug">
                  <div><dt className="num inline font-semibold text-ink">n/a </dt><dd className="inline text-ink-2">Not enough data yet, e.g. trailing figures need four quarters, growth needs a prior period.</dd></div>
                  <div><dt className="num inline font-semibold text-ink">n/m </dt><dd className="inline text-ink-2">Not meaningful: a loss in this or the comparison period (e.g. P/E of a loss-maker).</dd></div>
                  <div><dt className="num inline font-semibold text-ink">— </dt><dd className="inline text-ink-2">Not reported for this period, or the balance sheet is not yet filed.</dd></div>
                </dl>
              </div>
            </div>
          </aside>
        </div>

        <SectionHeading title="Coverage by company" lead={`${m.yearType === 'calendar' ? 'Every company is analysed on calendar years, whatever its own year-end.' : 'Each company is compiled on its own fiscal year.'} Shorter histories reflect later listings or data availability.`} />
        <Panel
          title={`${bundle.companies.length} companies, ${bundle.companies.filter((c) => c.fyEndMonth === 6).length} with June year-ends`}
          titleText="Coverage by company"
          subtitle="Quarterly history, fiscal year-end and latest data loaded"
          downloadName={`${m.slug}_coverage`}
          tableFirst
          table={{
            rows: bundle.companies,
            rowKey: (c) => c.ticker,
            columns: [
              { key: 'c', header: 'Company', align: 'left', sticky: true, render: (c) => <CompanyCell ticker={c.ticker} name={c.name} />, sortValue: (c) => c.ticker },
              { key: 'fy', header: 'FY ends', align: 'left', render: (c) => fyMonthName(c.fyEndMonth), sortValue: (c) => c.fyEndMonth },
              { key: 'from', header: 'First quarter', align: 'left', render: (c) => (c.firstQuarter ? periodLabel(c.firstQuarter) : '—'), sortValue: (c) => c.firstQuarter },
              { key: 'to', header: 'Latest quarter', align: 'left', render: (c) => (c.lastQuarter ? periodLabel(c.lastQuarter) : '—'), sortValue: (c) => c.lastQuarter },
              { key: 'n', header: 'Quarters', render: (c) => c.quarters, sortValue: (c) => c.quarters },
              { key: 'sh', header: 'Shares', sub: 'mn', render: (c) => (c.sharesOutstandingMn ? c.sharesOutstandingMn.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'), sortValue: (c) => c.sharesOutstandingMn },
              ...(bundle.companies.some((c) => c.basis) ? [{ key: 'basis', header: 'Basis', align: 'left' as const, render: (c: Company) => c.basis?.replace('->', '→') ?? '—', sortValue: (c: Company) => c.basis ?? null }] : []),
              { key: 'px', header: 'Price history', align: 'left', render: (c) => (c.price ? `${fmtDate(c.price.from, 'short')} – ${fmtDate(c.price.to, 'short')}` : '—') },
            ],
          }}
        />
        {bundle.companies.some((c) => c.note) && (
          <>
            <SectionHeading title="Notes on companies" lead="From the research team's workbook." />
            <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
              {bundle.companies.filter((c) => c.note).map((c) => (
                <div key={c.ticker} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-6">
                  <dt className="text-[13.5px] font-semibold text-ink">{c.ticker}</dt>
                  <dd className="prose-measure text-[13.5px] leading-relaxed text-ink-2">{c.note}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <Disclaimer />
      </div>
    </div>
  );
}
