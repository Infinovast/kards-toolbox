import { useEffect } from 'react';

const searchInput = 'input[aria-keyshortcuts="/"]:not(:disabled):not([readonly])';

export default function useSearchShortcut() {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const active = document.activeElement;
      if (active?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
      const dialog = [...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')].at(-1);
      const scope = dialog ?? document;
      const fields = [...scope.querySelectorAll<HTMLInputElement>(searchInput)].filter(field => field.getClientRects().length
        && !field.closest('[hidden], [inert], [aria-hidden="true"], details:not([open])') && getComputedStyle(field).visibility === 'visible');
      const section = active?.closest('section');
      const field = fields.find(field => section?.contains(field)) ?? fields[0];
      if (!field) return;
      event.preventDefault();
      if (field.value) field.parentElement?.querySelector<HTMLButtonElement>('[data-search-clear]')?.click();
      field.focus();
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, []);
}
