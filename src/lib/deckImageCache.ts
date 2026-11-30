import localforage from 'localforage';
import { decodeDeckCode } from './deckCode';
import { notifyImageCacheInventoryChanged } from './cardImages';

export type DeckImageKind = 'full' | 'mini';
const PREFIXES = { full: 'deck_img_local_v2_', mini: 'deck_img_mini_v2_' };
const LEGACY_PREFIXES = { full: 'deck_img_local_v1_', mini: 'deck_img_mini_v1_' };

export async function saveDeckImage(code: string, image: string, kind: DeckImageKind = 'full') {
  // A new full image may have a different title, headquarters or background.
  try {
    if (kind === 'full') await localforage.removeItem(`${PREFIXES.mini}${code}`);
    const saved = await localforage.setItem(`${PREFIXES[kind]}${code}`, image);
    await Promise.all([
      localforage.removeItem(`${LEGACY_PREFIXES[kind]}${code}`),
      ...(kind === 'full' ? [localforage.removeItem(`${LEGACY_PREFIXES.mini}${code}`)] : []),
    ].map(removal => removal.catch(() => undefined)));
    return saved;
  } finally { notifyImageCacheInventoryChanged(); }
}

export async function readDeckImage(code: string, kind: DeckImageKind = 'full'): Promise<string | null> {
  const image = await localforage.getItem<unknown>(`${PREFIXES[kind]}${code}`);
  return typeof image === 'string' && image.startsWith('data:image/png;base64,') ? image : null;
}

/** Discover existing full-image caches without loading every PNG into memory. */
export async function listDeckImageCodes(): Promise<string[]> {
  const keys = await localforage.keys();
  return [...new Set(keys.flatMap(key => {
    const prefix = [PREFIXES.full, LEGACY_PREFIXES.full].find(candidate => key.startsWith(candidate));
    if (!prefix) return [];
    const code = key.slice(prefix.length);
    try {
      const deck = decodeDeckCode(code);
      const count = [...deck.counts.values()].reduce((sum, value) => sum + value, 0);
      return count > 0 && count <= 999 ? [code] : [];
    } catch { return []; }
  }))];
}
