import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, LayoutList, ListOrdered, Table2 } from 'lucide-react';
import { DownloadButton, Segmented } from './controls';
import { DataTable, type Column } from './DataTable';
import { StillChart, type EChartHandle } from '../charts/EChart';
import { downloadChartJPG, type KeyItem } from '../../lib/download';
import { useSector, sourceLine } from '../../lib/sector-context';
import { useTheme } from '../../lib/theme';
import { useNarrow } from '../../lib/useNarrow';

export interface PanelTable<R> {
  columns: Column<R>[];
  rows: R[];
  rowKey: (r: R) => string;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  footerRows?: { key: string; cells: Record<string, ReactNode>; label: ReactNode }[];
  onRowClick?: (r: R) => void;
  rowClass?: (r: R) => string;
  maxHeight?: number;
}

interface Props<R> {
  id?: string;
  /** The finding, written as a sentence. */
  title: ReactNode;
  /** Plain-text title for downloads and screen readers. */
  titleText: string;
  /** Metric · unit · period. */
  subtitle: string;
  controls?: ReactNode;
  /** Chart body; receives a ref and whether to draw the simpler phone version. JPGs always use the full version. */
  chart?: (ref: React.RefObject<EChartHandle | null>, narrow: boolean) => ReactNode;
  /** Colour key. `always` when the chart has no labels of its own; `phone` when only the phone version lacks them. */
  legend?: { items: KeyItem[]; show: 'always' | 'phone' };
  /** Who or what the chart is about, printed above the title on the JPG. Defaults to the sector. */
  imageLabel?: string;
  table?: PanelTable<R>;
  /** Show the table by default (table-first panels). */
  tableFirst?: boolean;
  /** Notes under the body (n/m explanations, clipped values, coverage). */
  notes?: ReactNode;
  /** Extra provenance, e.g. "prices" for valuation panels. */
  usesPrices?: boolean;
  downloadName: string;
  className?: string;
  /** Offer the chart as a JPG. Off for list views, which are not charts. */
  allowImage?: boolean;
  /** Name for the non-table view ("Ranked" for a list view instead of "Chart"). */
  chartLabel?: 'Chart' | 'Ranked' | 'List';
}

/** A section card: insight title, controls, chart or table, notes, source line. */
export function Panel<R>({ id, title, titleText, subtitle, controls, chart, table, tableFirst, notes, usesPrices, downloadName, className = '', allowImage = true, chartLabel = 'Chart', legend, imageLabel }: Props<R>) {
  const { bundle, slug } = useSector();
  const { palette } = useTheme();
  const narrow = useNarrow();
  const ref = useRef<EChartHandle | null>(null);
  const stillRef = useRef<EChartHandle | null>(null);
  const [saving, setSaving] = useState<(() => void) | null>(null);
  const [view, setView] = useState<'chart' | 'table'>(tableFirst || !chart ? 'table' : 'chart');
  const src = sourceLine(bundle, { prices: usesPrices, financials: true });

  // The picture is drawn from its own full-size copy, so a JPG saved on a phone matches one saved on a laptop.
  const downloadImage = () => new Promise<void>((done) => setSaving(() => done));
  const makeImage = async () => {
    let inst = stillRef.current?.instance();
    for (let i = 0; i < 200 && !inst?.getOption()?.series; i++) {
      await new Promise((r) => setTimeout(r, 40));
      inst = stillRef.current?.instance();
    }
    if (inst) await downloadChartJPG(inst, { legend: legend?.show === 'always' ? legend.items : undefined, label: imageLabel ?? `${bundle.meta.name} sector`, name: downloadName, title: titleText, subtitle, footer: `${src}. For information only; not investment advice.`, palette, sector: slug });
  };
  useEffect(() => {
    if (!saving) return;
    makeImage().finally(() => { saving(); setSaving(null); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saving]);

  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={`flex min-w-0 flex-col rounded-xl border border-line bg-surface ${className}`}>
      <header className="flex flex-col gap-3 px-4 pt-4 sm:px-6 sm:pt-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 max-w-[62ch] flex-1">
          <h3 id={id ? `${id}-title` : undefined} className="serif text-[19px] font-semibold leading-snug text-ink sm:text-[21px]">{title}</h3>
          <p className="mt-1 text-[12.5px] text-muted">{subtitle}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
          {controls}
          {chart && table && (
            <Segmented
              label="Show as"
              size="sm"
              value={view}
              onChange={setView}
              options={[
                { value: 'chart', label: <>{chartLabel === 'Ranked' ? <ListOrdered aria-hidden className="size-3.5" /> : chartLabel === 'List' ? <LayoutList aria-hidden className="size-3.5" /> : <BarChart3 aria-hidden className="size-3.5" />}<span className="sr-only sm:not-sr-only">{chartLabel}</span></>, title: chartLabel },
                { value: 'table', label: <><Table2 aria-hidden className="size-3.5" /><span className="sr-only sm:not-sr-only">Table</span></>, title: 'Table' },
              ]}
            />
          )}
          {chart && allowImage && view === 'chart' && <DownloadButton run={downloadImage} />}
        </div>
      </header>
      <div className="min-w-0 flex-1 px-2 pb-2 pt-3 sm:px-4">
        {view === 'chart' && chart && legend && (narrow || legend.show === 'always') && (
          <ul aria-label="Colour key" className="mb-2 flex flex-wrap gap-x-4 gap-y-1 px-2 text-[12px] font-medium text-ink-2">
            {legend.items.map((k) => (
              <li key={k.label} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block w-3.5" style={{ borderTop: `3px ${k.dashed ? 'dashed' : 'solid'} ${k.color}` }} />
                {k.label}
              </li>
            ))}
          </ul>
        )}
        {view === 'chart' && chart ? chart(ref, narrow) : table ? (
          <div className="px-2 pb-2 sm:px-2">
            <DataTable caption={titleText} {...table} />
          </div>
        ) : null}
      </div>
      {saving && chart && createPortal(
        <div aria-hidden inert style={{ position: 'fixed', left: -10000, top: 0, width: 560 }}>
          <StillChart value={true}>{chart(stillRef, false)}</StillChart>
        </div>,
        document.body,
      )}
      <footer className="mt-auto border-t border-line px-4 py-3 text-[11.5px] leading-relaxed text-muted sm:px-6">
        {notes && <div className="mb-1.5 text-ink-2">{notes}</div>}
        <p>{src}. For information only; not investment advice.</p>
      </footer>
    </section>
  );
}

/** Page section heading (between groups of panels). */
export function SectionHeading({ id, title, lead, action }: { id?: string; title: string; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div id={id} className="jump-target mb-5 mt-14 flex flex-col gap-2 sm:mt-16 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-[70ch]">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">{title}</h2>
        {lead && <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{lead}</p>}
      </div>
      {action && <div className="shrink-0 self-start sm:self-auto">{action}</div>}
    </div>
  );
}

const DISCLAIMER =
  'This page is published by Insight Securities (Pvt.) Ltd for general information only. It is not investment advice, a recommendation, or an offer to buy or sell any security. Figures are compiled from company financial statements and Pakistan Stock Exchange prices by our research team and may contain errors or be revised. Valuation ratios use market prices or market capitalisation as described in the methodology. Past performance is not a reliable indicator of future results. Investors should seek independent advice before making investment decisions.';

/** Compliance block placed at the foot of every page section. Wording is a placeholder until supplied by Compliance. */
export function Disclaimer({ compact }: { compact?: boolean }) {
  return (
    <aside aria-label="Disclaimer" className={`rounded-xl border border-dashed border-line-strong bg-surface-2 text-muted ${compact ? 'px-4 py-3 text-[11.5px]' : 'mt-10 px-5 py-4 text-[12px] sm:px-6'}`}>
      <p className="leading-relaxed">
        <strong className="font-semibold text-ink-2">Disclaimer. </strong>
        {DISCLAIMER}
        <span className="ml-1.5 inline-flex rounded-full bg-accent-soft px-1.5 py-px align-middle text-[10px] font-semibold text-accent-ink" title="Final wording to be supplied by Insight Securities Compliance">
          Draft wording
        </span>
      </p>
    </aside>
  );
}

/** Top of a sub-page: title, the finding as a lead sentence, and page-level controls. */
export function PageIntro({ title, lead, meta, controls }: { title: string; lead?: ReactNode; meta?: ReactNode; controls?: ReactNode }) {
  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-5 px-4 py-9 sm:px-6 sm:py-11 lg:flex-row lg:items-end lg:justify-between lg:px-8">
        <div className="rise max-w-[72ch]">
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">{title}</h1>
          {lead && <p className="serif mt-3 text-[18px] leading-snug text-ink-2 sm:text-[21px]">{lead}</p>}
          {meta && <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">{meta}</div>}
        </div>
        {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
      </div>
    </div>
  );
}
