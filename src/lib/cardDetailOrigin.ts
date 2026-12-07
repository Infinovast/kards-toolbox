export interface CardDetailOrigin {
  kind: 'pool' | 'strip';
  left: number;
  top: number;
  width: number;
  height: number;
  image?: string;
  element?: HTMLElement;
  activation?: { x: number; y: number; time: number };
}

export function deckCardPreviewPosition(element: HTMLElement | null) {
  if (!element) return;
  const bounds = element.getBoundingClientRect();
  const width = Math.min(250, (window.innerHeight - 32) * 618 / 867, bounds.left - 24);
  if (width < 100) return;
  const height = width * 867 / 618;
  return { width, left: bounds.left - width - 12, top: Math.max(12, Math.min(window.innerHeight - height - 12, bounds.top + bounds.height / 2 - height / 2)) };
}

export function captureCardDetailOrigin(element: HTMLElement | null, kind: CardDetailOrigin['kind'], image?: string, event?: Pick<MouseEvent, 'detail' | 'clientX' | 'clientY' | 'timeStamp'>): CardDetailOrigin | undefined {
  if (!element) return;
  const art = kind === 'pool' ? element.querySelector<HTMLElement>('.card-face') : null;
  const bounds = (art || element).getBoundingClientRect();
  const activation = event?.detail === 1 ? { x: event.clientX, y: event.clientY, time: event.timeStamp } : undefined;
  if (kind === 'pool') return { kind, element, left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
    image: art instanceof HTMLImageElement ? art.currentSrc || art.src : image, activation };
  const preview = element.matches('.deck-card-strip, .deck-headquarters-strip') ? deckCardPreviewPosition(element) : undefined;
  if (preview) {
    // Match the card inside the preview's 1px border and 3px padding.
    const width = preview.width - 8;
    return { kind, element, left: preview.left + 4, top: preview.top + 4,
      width, height: width * 867 / 618, image, activation };
  }
  const width = Math.min(96, bounds.width / 3);
  return { kind, element, left: bounds.left + (bounds.width - width) / 2, top: bounds.bottom + 4,
    width, height: width * 867 / 618, image, activation };
}
