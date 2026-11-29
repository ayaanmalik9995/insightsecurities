import { useEffect, useRef, useState } from 'react';
import { Check, Link2, MessageCircle, Share2 } from 'lucide-react';
import { track } from '../../lib/analytics';

/**
 * Share this page. On phones it opens the phone's own share sheet (WhatsApp, etc.);
 * elsewhere it offers WhatsApp (web or desktop app) and Copy link.
 */
export function ShareButton({ text, item, tone = 'default', className = '', compactOnPhone = false }: { text: string; item: string; tone?: 'default' | 'deep'; className?: string; /** Round icon-only button below 640px wide. */ compactOnPhone?: boolean }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  const url = () => window.location.href;
  const onClick = async () => {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (touch && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: document.title, text, url: url() });
        track('insights_share', { item, method: 'native' });
      } catch { /* user closed the share sheet */ }
      return;
    }
    setOpen((o) => !o);
  };
  const whatsapp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url()}`)}`, '_blank', 'noopener,noreferrer');
    track('insights_share', { item, method: 'whatsapp' });
    setOpen(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url()); setCopied(true); track('insights_share', { item, method: 'copy' }); } catch { /* clipboard blocked */ }
    setTimeout(() => { setCopied(false); setOpen(false); }, 1200);
  };

  const deep = tone === 'deep';
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Share"
        title="Share"
        className={`inline-flex h-10 items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition-[background-color,transform] duration-150 active:scale-[0.97] ${compactOnPhone ? 'w-10 sm:w-auto sm:px-4' : 'px-4'} ${
          deep ? 'border border-on-deep-line text-on-deep hover:bg-white/5' : 'border border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
        }`}
      >
        <Share2 aria-hidden className="size-4" />
        <span className={compactOnPhone ? 'hidden sm:inline' : ''}>Share</span>
      </button>
      <div
        role="menu"
        className={`absolute top-full z-30 mt-1.5 w-48 ${compactOnPhone ? 'right-0 origin-top-right sm:left-0 sm:right-auto sm:origin-top-left' : 'left-0 origin-top-left'} rounded-xl border border-line bg-surface p-1 text-ink shadow-pop transition-[opacity,transform] duration-150 ease-[var(--ease-snappy)] ${
          open ? 'visible scale-100 opacity-100' : 'invisible scale-[0.97] opacity-0'
        }`}
      >
        <button type="button" role="menuitem" tabIndex={open ? 0 : -1} onClick={whatsapp} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink">
          <MessageCircle aria-hidden className="size-4 text-[#1fa855]" /> WhatsApp
        </button>
        <button type="button" role="menuitem" tabIndex={open ? 0 : -1} onClick={copy} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink">
          {copied ? <Check aria-hidden className="size-4 text-brand-ink" /> : <Link2 aria-hidden className="size-4 text-muted" />}
          {copied ? 'Link copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
}
