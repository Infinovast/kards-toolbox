import { useEffect, useRef } from 'react';
import { paginationItems } from '../lib/pagination';

export default function PageIndicator({ page, pageCount, onChange, pageArrows = false }: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  pageArrows?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const total = Math.max(1, Math.floor(pageCount));
  const current = Math.min(total, Math.max(1, Math.floor(page)));
  const latest = useRef({ current, total, onChange });
  latest.current = { current, total, onChange };

  useEffect(() => {
    if (!pageArrows) return;
    const keydown = (event: KeyboardEvent) => {
      if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.defaultPrevented
        || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const nav = ref.current;
      const active = document.activeElement;
      if (!nav?.getClientRects().length || nav.closest('[hidden], [inert], details:not([open])')
        || active?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"], [role="listbox"], [role="dialog"]')
        || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], .headquarters-gallery')) return;
      const bounds = nav.closest('section')?.getBoundingClientRect();
      if (bounds && (bounds.bottom <= 0 || bounds.top >= window.innerHeight)) return;
      const { current, total, onChange } = latest.current;
      const next = current + (event.key === 'ArrowLeft' ? -1 : 1);
      if (next < 1 || next > total) return;
      event.preventDefault();
      onChange(next);
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [pageArrows]);

  return <nav ref={ref} tabIndex={0} aria-label="分页" data-page={current} data-page-count={total}
    aria-keyshortcuts="ArrowLeft ArrowRight"
    className="page-indicator"
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      const next = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? current - 1
        : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? current + 1
        : event.key === 'Home' ? 1 : event.key === 'End' ? total : null;
      if (next === null) return;
      event.preventDefault(); event.stopPropagation();
      onChange(Math.min(total, Math.max(1, next)));
      ref.current?.focus({ preventScroll: true });
    }}>
    <button type="button" className="pagination-step" disabled={current <= 1} onClick={() => onChange(current - 1)}>上一页</button>
    {paginationItems(current, total).map(item => typeof item === 'number'
      ? <button key={item} type="button" data-page={item} aria-label={`第 ${item} 页`} aria-current={item === current ? 'page' : undefined} onClick={() => onChange(item)}>{item}</button>
      : <span key={item} className="pagination-gap" aria-hidden="true">…</span>)}
    <button type="button" className="pagination-step" disabled={current >= total} onClick={() => onChange(current + 1)}>下一页</button>
  </nav>;
}
