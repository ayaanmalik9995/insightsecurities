import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { MoveDown, MoveUp } from 'lucide-react';
import { useSector } from '../../lib/sector-context';
import { fmt, fmtChange, fmtDate } from '../../lib/format';

/**
 * Bottom ticker in the style of insightsec.com.pk. Shows the LAST CLOSE from the
 * research workbook (not a live feed: live prices are outside this project's scope).
 */
/**
 * On phones and tablets the ticker slides away while you scroll down (more room to read)
 * and returns as soon as you scroll up or reach the end of the page. Desktop keeps it fixed,
 * as on insightsec.com.pk.
 */
function useHideOnScroll() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    let last = window.scrollY;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        const atEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 48;
        if (!mq.matches || y < 80 || atEnd) setHidden(false);
        else if (y > last + 8) setHidden(true);
        else if (y < last - 8) setHidden(false);
        last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    mq.addEventListener('change', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); mq.removeEventListener('change', onScroll); cancelAnimationFrame(raf); };
  }, []);
  return hidden;
}

export function TickerBar() {
  const { bundle, slug } = useSector();
  const hidden = useHideOnScroll();
  const items = bundle.companies.filter((c) => c.price);
  if (!items.length) return null;
  const asOf = bundle.meta.asOf.prices;
  const chip = (c: (typeof items)[number], dup: boolean) => {
    const ch = c.price!.prev ? c.price!.last / c.price!.prev - 1 : 0;
    const up = ch > 0, down = ch < 0;
    return (
      <Link
        key={dup ? `${c.ticker}-dup` : c.ticker}
        to={`/${slug}/company/${c.ticker}`}
        tabIndex={dup ? -1 : undefined}
        className={`group mx-1 flex h-9 min-w-[172px] shrink-0 items-center gap-3 rounded-md border border-white/[0.07] bg-ticker-chip px-3 transition-colors hover:border-white/20 ${up ? 'shadow-[inset_0_-2px_0_var(--ticker-up)]' : down ? 'shadow-[inset_0_-2px_0_var(--ticker-down)]' : ''}`}
      >
        <span className="text-[12.5px] font-bold tracking-[0.01em] text-ticker-ink">{c.ticker}</span>
        <span className="num text-[12.5px] text-ticker-muted">{fmt(c.price!.last, 'rs', { currency: false })}</span>
        <span
          className={`num ml-auto inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
            up ? 'bg-[rgba(39,217,150,0.12)] text-ticker-up' : down ? 'bg-[rgba(255,88,103,0.12)] text-ticker-down' : 'bg-white/5 text-ticker-muted'
          }`}
        >
          {up ? <MoveUp aria-hidden className="size-3" strokeWidth={2.5} /> : down ? <MoveDown aria-hidden className="size-3" strokeWidth={2.5} /> : null}
          {fmtChange(ch, 'pct')}
        </span>
      </Link>
    );
  };
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 drop-shadow-[0_-3px_10px_rgba(0,0,0,0.18)] transition-transform duration-300 ease-[var(--ease-snappy)]"
      style={{ transform: hidden ? 'translateY(calc(100% + 12px))' : 'none' }}
      role="region"
      aria-label={`Last close prices, ${fmtDate(asOf)}`}
    >
      <div className="flex h-4 items-end">
        <div className="flex h-full items-center gap-1.5 rounded-t-[5px] border border-b-0 border-white/10 bg-[#1b1e21] px-2.5 text-[8.5px] font-semibold uppercase tracking-[0.04em] text-[#d2d8d5]">
          <span aria-hidden className="size-[5px] rounded-full bg-[#00a34a]" />
          Last close: <span className="text-white">{fmtDate(asOf)}</span>
        </div>
      </div>
      <div className="relative h-12 overflow-hidden border-t border-white/[0.07] bg-ticker-bg">
        <div className="ticker-track flex h-full w-max items-center motion-reduce:overflow-x-auto">
          {items.map((c) => chip(c, false))}
          <div aria-hidden className="flex">{items.map((c) => chip(c, true))}</div>
        </div>
      </div>
    </div>
  );
}
