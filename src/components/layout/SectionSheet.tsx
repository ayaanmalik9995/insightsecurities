import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { BookOpen, Check, ChevronDown, Download, GitCompareArrows, LayoutDashboard, LayoutGrid, Scale, X } from 'lucide-react';
import { useSector } from '../../lib/sector-context';
import { useTheme } from '../../lib/theme';
import { track } from '../../lib/analytics';
import { useInstall } from '../../lib/install';

export const SECTIONS = [
  { to: '', label: 'Overview', blurb: 'The sector story: profits, margins and league tables', Icon: LayoutDashboard, end: true },
  { to: 'valuation', label: 'Valuation', blurb: 'What looks cheap, and the full comparison table', Icon: Scale },
  { to: 'compare', label: 'Compare', blurb: 'Put two to four companies side by side', Icon: GitCompareArrows },
  { to: 'methodology', label: 'Methodology', blurb: 'How each figure is calculated, and data dates', Icon: BookOpen },
];

/** Company pages are reached from the footer, the search and the charts, so they have a name but no menu entry. */
const COMPANIES = { label: 'Companies' };

export function currentSection(pathname: string): { label: string } {
  const seg = pathname.split('/')[2] ?? '';
  if (seg === 'company' || seg === 'companies') return COMPANIES;
  return SECTIONS.find((s) => s.to === seg) ?? SECTIONS[0];
}

/** Phone-only trigger: shows where you are ("Pharma · Overview") and opens the section sheet. */
export function SectionMenuButton() {
  const { registry, slug } = useSector();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const sector = registry.sectors.find((s) => s.slug === slug);
  const section = currentSection(loc.pathname);
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="inline-flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface pl-2.5 pr-2 text-left text-[13.5px] transition-colors active:bg-surface-3 md:hidden"
      >
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-brand" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-semibold text-ink">{sector?.shortName ?? slug}</span>
          <span className="text-faint"> · </span>
          <span className="font-medium text-ink-2">{section.label}</span>
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
      </button>
      <SectionSheet open={open} onClose={() => { setOpen(false); btn.current?.focus(); }} />
    </>
  );
}

/**
 * Bottom sheet with the sector's sections (and the sector switcher).
 * Slides up, can be dragged down to dismiss, closes on backdrop tap or Escape.
 */
function SectionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { registry, slug } = useSector();
  const { reducedMotion } = useTheme();
  const loc = useLocation();
  const nav = useNavigate();
  const install = useInstall();
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef<{ y: number; t: number } | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const section = currentSection(loc.pathname);
  const dur = reducedMotion ? 0 : 380;

  // Mount, then flip to "shown" on the next frame so the slide-up transition runs; reverse on close.
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), dur);
    return () => window.clearTimeout(t);
  }, [open, dur]);

  useEffect(() => {
    if (!mounted) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    closeBtn.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [mounted, onClose]);

  if (!mounted) return null;

  const go = (path: string) => { onClose(); nav(path); };
  const onDown = (e: React.PointerEvent) => { start.current = { y: e.clientY, t: performance.now() }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); };
  const onMove = (e: React.PointerEvent) => { if (start.current) setDrag(Math.max(0, e.clientY - start.current.y)); };
  const onUp = (e: React.PointerEvent) => {
    if (!start.current) return;
    const dy = e.clientY - start.current.y;
    const v = dy / Math.max(1, performance.now() - start.current.t);
    start.current = null;
    if (dy > 110 || v > 0.6) onClose();
    setDrag(0);
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label="Sections">
      <div
        className="absolute inset-0 bg-[rgba(8,14,11,0.45)]"
        style={{ opacity: shown ? 1 : 0, transition: `opacity ${dur}ms ease` }}
        onClick={onClose}
      />
      <div
        className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-[20px] border-t border-line bg-surface pb-[max(16px,env(safe-area-inset-bottom))] shadow-pop"
        style={{
          transform: shown ? `translateY(${drag}px)` : 'translateY(100%)',
          transition: start.current ? 'none' : `transform ${dur}ms cubic-bezier(0.32, 0.72, 0, 1)`,
        }}
      >
        <div className="sticky top-0 z-[1] bg-surface touch-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div aria-hidden className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line-strong" />
          <div className="flex items-center justify-between px-5 pb-2 pt-3">
            <p className="text-[15px] font-semibold text-ink">{registry.sectors.find((s) => s.slug === slug)?.name}</p>
            <button ref={closeBtn} type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full text-muted active:bg-surface-3">
              <X aria-hidden className="size-5" />
            </button>
          </div>
        </div>

        <nav aria-label="Sector sections" className="px-3">
          {SECTIONS.map((s) => {
            const active = s === section;
            return (
              <Row key={s.to} onClick={() => go(`/${slug}${s.to ? `/${s.to}` : ''}`)} active={active} icon={<s.Icon aria-hidden className="size-[18px]" />} label={s.label} blurb={s.blurb} />
            );
          })}
        </nav>

        <div className="mx-5 my-3 border-t border-line" />
        <p className="px-5 pb-1 text-[12px] font-semibold text-faint">PSX sectors</p>
        <div className="px-3">
          {registry.sectors.filter((s) => s.status !== 'dev' || s.slug === slug).map((s) => {
            const live = s.status !== 'coming_soon';
            return (
              <button
                key={s.slug}
                type="button"
                disabled={!live}
                onClick={() => { if (s.slug !== slug) track('insights_sector_switch', { sector: s.slug, from_sector: slug }); go(`/${s.slug}`); }}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left enabled:active:bg-surface-3 disabled:cursor-default"
              >
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${live ? 'bg-brand' : 'bg-line-strong'}`} />
                <span className={`flex-1 text-[14.5px] font-medium ${live ? 'text-ink' : 'text-muted'}`}>{s.name}</span>
                {!live && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[10.5px] font-semibold text-muted">Coming soon</span>}
                {s.slug === slug && <Check aria-hidden className="size-4 text-brand-ink" />}
              </button>
            );
          })}
          <button type="button" onClick={() => go('/sectors')} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left text-[14.5px] font-medium text-ink-2 active:bg-surface-3">
            <LayoutGrid aria-hidden className="size-4 text-muted" /> All sectors
          </button>
        </div>

        {install.canInstall && (
          <div className="px-5 pt-3">
            <button
              type="button"
              onClick={() => { onClose(); install.prompt(); }}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-brand text-[14.5px] font-semibold text-white active:scale-[0.98]"
            >
              <Download aria-hidden className="size-4" /> Add Insights to home screen
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Row({ onClick, active, icon, label, blurb }: { onClick: () => void; active: boolean; icon: ReactNode; label: string; blurb: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-3.5 rounded-xl px-2.5 py-2.5 text-left transition-colors active:bg-surface-3 ${active ? 'bg-brand-soft' : ''}`}
    >
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${active ? 'bg-brand text-white' : 'bg-surface-3 text-ink-2'}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] font-semibold ${active ? 'text-brand-ink' : 'text-ink'}`}>{label}</span>
        <span className="block text-[12.5px] leading-snug text-muted">{blurb}</span>
      </span>
      {active && <Check aria-hidden className="size-4 shrink-0 text-brand-ink" />}
    </button>
  );
}
