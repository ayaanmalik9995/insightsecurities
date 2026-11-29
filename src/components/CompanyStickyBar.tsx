import { useEffect, useRef, useState, type RefObject } from 'react';
import { fmt, fmtChange } from '../lib/format';
import { useTheme } from '../lib/theme';
import { tone } from './charts/style';
import { Delta } from './ui/controls';

const JUMPS = [
  { id: 'price', label: 'Price' },
  { id: 'results', label: 'Results' },
  { id: 'returns', label: 'Margins' },
  { id: 'valuation', label: 'Valuation' },
  { id: 'balance', label: 'Balance' },
  { id: 'ratios', label: 'Ratios' },
];

/**
 * Appears once the company header scrolls away: keeps the ticker and price in view
 * and offers one-tap jumps to each part of the page, highlighting where you are.
 */
export function CompanyStickyBar({ ticker, name, price, headerRef }: { ticker: string; name: string; price: { last: number; change: number | null } | null; headerRef: RefObject<HTMLDivElement | null> }) {
  const [show, setShow] = useState(false);
  const [active, setActive] = useState('price');
  const { reducedMotion } = useTheme();
  const navRef = useRef<HTMLElement>(null);

  // Keep the current chip visible when the row is narrower than the chips (phones).
  useEffect(() => {
    const nav = navRef.current;
    const chip = nav?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (nav && chip) nav.scrollTo({ left: chip.offsetLeft - nav.clientWidth / 2 + chip.offsetWidth / 2, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [active, reducedMotion]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [headerRef]);

  // Scroll spy: the last section whose top has passed the bar is the current one.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        let cur = JUMPS[0].id;
        for (const j of JUMPS) {
          const el = document.getElementById(j.id);
          if (el && el.getBoundingClientRect().top <= 190) cur = j.id;
        }
        setActive(cur);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);

  const jump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    setActive(id);
  };

  return (
    <div
      aria-hidden={!show}
      className="fixed inset-x-0 top-14 z-20 border-b border-line bg-surface/95 backdrop-blur-md transition-[transform,opacity] duration-200 ease-[var(--ease-snappy)]"
      style={{ transform: show ? 'none' : 'translateY(-8px)', opacity: show ? 1 : 0, pointerEvents: show ? 'auto' : 'none' }}
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-4 py-2 sm:px-6 md:flex-row md:items-center md:gap-6 lg:px-8">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{ticker}</span>
          <span className="hidden min-w-0 truncate text-[12.5px] text-muted lg:inline">{name}</span>
          {price && (
            <span className="ml-auto flex shrink-0 items-baseline gap-2 md:ml-2">
              <span className="num text-[14px] font-semibold text-ink">{fmt(price.last, 'rs')}</span>
              <Delta size="xs" text={fmtChange(price.change, 'pct')} tone={tone(price.change)} />
            </span>
          )}
        </div>
        <nav ref={navRef} aria-label={`Jump to a part of the ${ticker} page`} className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none] md:ml-auto [&::-webkit-scrollbar]:hidden">
          {JUMPS.map((j) => (
            <button
              key={j.id}
              data-id={j.id}
              type="button"
              tabIndex={show ? 0 : -1}
              aria-current={active === j.id ? 'location' : undefined}
              onClick={() => jump(j.id)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors ${active === j.id ? 'bg-ink text-surface' : 'text-muted hover:bg-surface-3 hover:text-ink'}`}
            >
              {j.label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
