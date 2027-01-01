import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { ECharts } from 'echarts/core';
import type { EChartsOption } from './echarts';
import { useTheme } from '../../lib/theme';

export interface EChartHandle {
  instance: () => ECharts | null;
}

// The chart engine (~230 KB) loads on demand, after the page text has painted.
let engine: Promise<typeof import('./echarts')> | null = null;
export const loadChartEngine = () => (engine ??= import('./echarts'));

/** True around a chart that is drawn only to be saved as a picture: no waiting, no animation. */
export const StillChart = createContext(false);

interface Props {
  /** The chart, or a function of its width for charts whose labels depend on the room they have. */
  option: EChartsOption | ((width: number) => EChartsOption);
  /** Narrowest the chart may get (px); on smaller screens it scrolls sideways, starting at the latest date. */
  minWidth?: number;
  height: number | string;
  /** Short description read by screen readers. */
  ariaLabel: string;
  onEvents?: Record<string, (params: unknown) => void>;
  className?: string;
  /** Replace the whole option on update (use when series change shape). */
  replace?: boolean;
}

/**
 * Canvas chart that animates in once, the first time it scrolls into view, and
 * morphs quickly (250ms) when its data changes. Honors reduced motion.
 */
export const EChart = forwardRef<EChartHandle, Props>(function EChart({ option, height, ariaLabel, onEvents, className, replace = true, minWidth }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const still = useContext(StillChart);
  const [seen, setSeen] = useState(still);
  const [ready, setReady] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const drawn = useMemo(() => (typeof option === 'function' ? (width ? option(width) : null) : option), [option, width]);
  const { reducedMotion, palette } = useTheme();

  useImperativeHandle(ref, () => ({ instance: () => chart.current }), []);

  // Wait until visible before the first draw so the entrance animation is actually seen.
  useEffect(() => {
    if (!el.current || still) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(el.current);
    // Draw off-screen charts once the page is idle anyway, so printing, find-in-page
    // and very fast scrolling never meet an empty chart.
    const idle = window.setTimeout(() => { setSeen(true); io.disconnect(); }, 3500);
    const onPrint = () => setSeen(true);
    window.addEventListener('beforeprint', onPrint);
    return () => { io.disconnect(); window.clearTimeout(idle); window.removeEventListener('beforeprint', onPrint); };
  }, [still]);

  useEffect(() => {
    if (!seen || !el.current) return;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    loadChartEngine().then(({ echarts }) => {
      if (disposed || !el.current) return;
      const c = echarts.init(el.current, undefined, { renderer: 'canvas' });
      chart.current = c;
      const host = el.current;
      ro = new ResizeObserver(() => { c.resize({ animation: { duration: 0 } }); setWidth(host.clientWidth); });
      ro.observe(host);
      setWidth(host.clientWidth);
      setReady(true);
    });
    return () => { disposed = true; ro?.disconnect(); chart.current?.dispose(); chart.current = null; setReady(false); };
  }, [seen]);

  useEffect(() => {
    const c = chart.current;
    if (!c || !drawn) return;
    const first = !c.getOption();
    const base: EChartsOption = {
      animation: !reducedMotion && !still,
      animationDuration: first ? 520 : 0,
      animationEasing: 'cubicOut',
      animationDurationUpdate: reducedMotion ? 0 : 260,
      animationEasingUpdate: 'cubicOut',
      textStyle: { fontFamily: palette.font, color: palette.muted },
      aria: { enabled: true, label: { description: ariaLabel } },
      ...drawn,
    };
    // New data (a filter or range change) clears any pinned pop-up first.
    c.dispatchAction({ type: 'hideTip' });
    c.setOption(base, { notMerge: replace, lazyUpdate: false });
  }, [drawn, ready, reducedMotion, still, palette, ariaLabel, replace]);

  /*
   * Phones have no hover, so a tap "pins" a chart's pop-up. Close it the way people expect:
   * a tap anywhere outside this chart, any scroll, or a second tap on the same spot.
   */
  useEffect(() => {
    const c = chart.current;
    const host = el.current;
    if (!c || !host) return;
    let open = false;
    let last: { x: number; y: number } | null = null;
    const hide = () => {
      if (!open) return;
      c.dispatchAction({ type: 'hideTip' });
      open = false;
      last = null;
    };
    const onShow = () => { open = true; };
    const onHide = () => { open = false; };
    c.on('showTip', onShow);
    c.on('hideTip', onHide);
    const zr = c.getZr();
    const onTap = (e: { offsetX: number; offsetY: number }) => {
      if (!window.matchMedia('(pointer: coarse)').matches) return;
      const same = last && Math.abs(e.offsetX - last.x) < 16 && Math.abs(e.offsetY - last.y) < 48;
      if (same && open) {
        // Let the chart finish its own tap handling, then close.
        window.setTimeout(hide, 0);
      } else {
        last = { x: e.offsetX, y: e.offsetY };
      }
    };
    zr.on('click', onTap);
    const onOutside = (e: PointerEvent) => { if (!host.contains(e.target as Node)) hide(); };
    let raf = 0;
    const onScroll = () => { if (open && !raf) raf = requestAnimationFrame(() => { raf = 0; hide(); }); };
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      c.off('showTip', onShow);
      c.off('hideTip', onHide);
      zr.off('click', onTap);
      document.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [ready]);

  // Long histories open at their latest end.
  useEffect(() => { if (minWidth && scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth; }, [minWidth, width]);

  useEffect(() => {
    const c = chart.current;
    if (!c || !onEvents) return;
    for (const [name, fn] of Object.entries(onEvents)) c.on(name, fn);
    return () => { for (const name of Object.keys(onEvents)) c.off(name); };
  }, [onEvents, ready]);

  return (
    <div ref={scroller} className={className} style={{ height, width: '100%', position: 'relative', overflowX: minWidth ? 'auto' : undefined, overflowY: minWidth ? 'hidden' : undefined }}>
      <div ref={el} role="img" aria-label={ariaLabel} style={{ height: '100%', width: '100%', minWidth }} />
      {!ready && <div className="skeleton absolute inset-0 opacity-60" aria-hidden />}
    </div>
  );
});
