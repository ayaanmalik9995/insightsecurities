import { useLayoutEffect, type RefObject } from 'react';

/**
 * Keeps a pop-up menu inside the screen. The menu is placed by its CSS (left-0 or
 * right-0 under its button); if that would push it past either edge, it is nudged
 * sideways until it fits, with an 8px margin. Re-checked on resize while open.
 */
export function useFitInView(menu: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const el = menu.current;
    if (!el || !open) return;
    const fit = () => {
      el.style.translate = '';
      const parent = el.offsetParent as HTMLElement | null;
      if (!parent) return;
      // offsetLeft ignores the open/close scale animation, so this is the resting position.
      const left = parent.getBoundingClientRect().left + el.offsetLeft;
      const right = left + el.offsetWidth;
      const vw = document.documentElement.clientWidth;
      const pad = 8;
      let dx = 0;
      if (right > vw - pad) dx = vw - pad - right;
      if (left + dx < pad) dx = pad - left;
      if (dx) el.style.translate = `${Math.round(dx)}px 0`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [menu, open]);
}

/**
 * Open/close classes for pop-up menus. Closed menus are display:none, so an unopened
 * menu near the screen edge can never make the page scroll sideways; the fade and
 * scale still play in browsers that animate display (others just show/hide).
 */
export const menuMotion = (open: boolean) =>
  `max-w-[calc(100vw-16px)] transition-[opacity,scale,display] transition-discrete duration-150 ease-[var(--ease-snappy)] starting:scale-[0.97] starting:opacity-0 ${
    open ? 'block scale-100 opacity-100' : 'hidden scale-[0.97] opacity-0'
  }`;
