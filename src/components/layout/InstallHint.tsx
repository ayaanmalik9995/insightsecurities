import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Share, SquarePlus, X } from 'lucide-react';
import { IOS_INSTALL_EVENT } from '../../lib/install';

/** iPhone Safari cannot show an install dialog, so we explain the two taps instead. */
export function InstallHint() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(IOS_INSTALL_EVENT, on);
    return () => window.removeEventListener(IOS_INSTALL_EVENT, on);
  }, []);
  if (!open) return null;
  return createPortal(
    <div role="dialog" aria-label="Add to home screen" className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] rounded-2xl border border-line bg-surface p-4 shadow-pop rise">
      <div className="flex items-start gap-3">
        <img src={`${import.meta.env.BASE_URL}brand/icon-192.png`} alt="" className="size-11 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold text-ink">Add Insights to your home screen</p>
          <ol className="mt-1.5 space-y-1 text-[13px] text-ink-2">
            <li className="flex items-center gap-1.5">1. Tap <Share aria-label="Share" className="size-4 text-brand-ink" /> in Safari’s toolbar</li>
            <li className="flex items-center gap-1.5">2. Choose <SquarePlus aria-hidden className="size-4 text-brand-ink" /> <b className="font-semibold">Add to Home Screen</b></li>
          </ol>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid size-8 place-items-center rounded-full text-muted active:bg-surface-3">
          <X aria-hidden className="size-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
