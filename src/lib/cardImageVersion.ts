import { useSyncExternalStore } from 'react';
import {
  CARD_IMAGE_VERSIONS,
  DEFAULT_CARD_IMAGE_VERSION,
  type CardImageVersion,
} from './cardImageVersions';
export { CARD_IMAGE_RELEASE_DATE, CARD_IMAGE_VERSION, CARD_IMAGE_VERSIONS, DEFAULT_CARD_IMAGE_VERSION } from './cardImageVersions';
export type { CardImageVersion } from './cardImageVersions';

const STORAGE_KEY = 'kards_card_image_version_v1';
const listeners = new Set<() => void>();

export function getCardImageVersion(): CardImageVersion {
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    return CARD_IMAGE_VERSIONS.includes(stored as CardImageVersion) ? stored as CardImageVersion : DEFAULT_CARD_IMAGE_VERSION;
  } catch { return DEFAULT_CARD_IMAGE_VERSION; }
}

export function setCardImageVersion(version: CardImageVersion) {
  if (!CARD_IMAGE_VERSIONS.includes(version) || version === getCardImageVersion()) return;
  try { localStorage.setItem(STORAGE_KEY, String(version)); } catch { return; }
  listeners.forEach(listener => listener());
}

export function subscribeCardImageVersion(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCardImageVersion() {
  return useSyncExternalStore(subscribeCardImageVersion, getCardImageVersion, () => DEFAULT_CARD_IMAGE_VERSION);
}

export function currentCardImageUrl(source: string, version = getCardImageVersion()): string {
  const url = new URL(source, 'https://www.kardsplayer.com');
  url.pathname = url.pathname.replace(/(\/card\/)v\d+(\/)/, `$1v${version}$2`);
  return url.href;
}
