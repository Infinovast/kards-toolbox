import localforage from 'localforage';
import { useSyncExternalStore } from 'react';
import { cardImageUrl, type CardImageKind, type KardsCardRecord } from '../types/card';
import { CARD_IMAGE_VERSIONS, getCardImageVersion, subscribeCardImageVersion, type CardImageVersion } from './cardImageVersion';
import { downloadCardImage } from './cardImageDownload';
import { weatherCardFamily } from './weatherCards';
import { cardPackCacheKey, readCardPackCacheKey, type CardImageMetadata, type CardImageReference } from './cacheBundleFormat';

const desktopPack = () => typeof window !== 'undefined' && !!window.kardsDesktop?.listCardImageKeys;
const packIndex = new Map<string, CardImageMetadata>();
let indexLoaded: Promise<void> | undefined;
let indexRequest = 0;
let packDeadBytes = 0, packFileBytes = 0;
export async function initializeCardImageIndex(refresh = false) {
  if (!desktopPack()) return;
  if (refresh) indexLoaded = undefined;
  if (!indexLoaded) {
    const request = ++indexRequest, before = new Map(packIndex);
    indexLoaded = window.kardsDesktop!.listCardImageKeys().then(stats => {
      if (request !== indexRequest) return;
      // Preserve downloads/deletions that completed while IPC was in flight.
      const next = new Map(stats.entries.map(entry => [entry.key, entry]));
      for (const [key, entry] of packIndex) if (entry !== before.get(key)) next.set(key, entry);
      for (const key of before.keys()) if (!packIndex.has(key)) next.delete(key);
      packIndex.clear(); next.forEach((entry, key) => packIndex.set(key, entry));
      packDeadBytes = stats.deadBytes; packFileBytes = stats.fileBytes;
    }).catch(error => { if (request === indexRequest) indexLoaded = undefined; throw error; });
  }
  return indexLoaded;
}
const cardImageEndpoint = () => window.kardsDesktop?.cardImageEndpoint || '/card-image';
const protocolImageUrl = (ref: CardImageReference, stamp: string) => `${cardImageEndpoint()}?${new URLSearchParams({ ...ref, v: stamp })}`;
export function cachedImageByteLength(value: string) {
  if (typeof window !== 'undefined' && value.startsWith(`${cardImageEndpoint()}?`)) {
    const url = new URL(value, window.location.href);
    const ref = { cardId: url.searchParams.get('cardId')!, variant: url.searchParams.get('variant') as 'full' | 'thumb', url: url.searchParams.get('url')! };
    return packIndex.get(cardPackCacheKey(ref))?.size || 0;
  }
  return Math.floor((value.length - value.indexOf(',') - 1) * 0.75);
}

const inflight = new Map<string, Promise<string>>();
const FAILURE_KEY = 'kards_card_image_failures_v1';
const BATCH_KEY = 'kards_card_image_batch_v1';
interface ImageFailure { message: string; at: string; attempts?: number }
export interface ImageCacheBatch { importIds: string[]; cardIds?: string[]; startedAt: string }
let failures: Record<string, ImageFailure> = {};
let failuresLoaded: Promise<void> | undefined;
let recordWrite: Promise<unknown> = Promise.resolve();
let recordError = '';
let deleting = false;
const listeners = new Set<() => void>();
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const inventoryListeners = new Set<() => void>();
let inventoryRevision = 0;
let inventoryTimer: ReturnType<typeof setTimeout> | undefined;
export const subscribeImageCacheInventory = (listener: () => void) => { inventoryListeners.add(listener); return () => { inventoryListeners.delete(listener); }; };
export function notifyImageCacheInventoryChanged() {
  if (inventoryTimer) return;
  inventoryTimer = setTimeout(() => { inventoryTimer = undefined; inventoryRevision++; inventoryListeners.forEach(listener => listener()); }, 150);
}
export const useImageCacheInventoryRevision = () => useSyncExternalStore(subscribeImageCacheInventory, () => inventoryRevision);
function changed() {
  notifyImageCacheInventoryChanged();
  if (timer) return;
  timer = setTimeout(() => { timer = undefined; revision++; listeners.forEach(listener => listener()); }, 150);
}
export const useCardImageCacheRevision = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => revision);
subscribeCardImageVersion(() => changed());
const loadFailures = () => failuresLoaded ||= localforage.getItem<Record<string, ImageFailure>>(FAILURE_KEY).then(value => { failures = value || {}; }).catch(error => { failuresLoaded = undefined; throw error; });
async function recordResult(key: string, error?: unknown) {
  try {
    await loadFailures();
    if (error) failures[key] = { message: error instanceof Error ? error.message : String(error), at: new Date().toISOString(), attempts: (failures[key]?.attempts || 0) + 1 };
    else if (failures[key]) delete failures[key];
    else { changed(); return; }
    const snapshot = { ...failures };
    recordWrite = recordWrite.catch(() => {}).then(() => localforage.setItem(FAILURE_KEY, snapshot));
    await recordWrite;
    recordError = '';
  } catch { recordError = '缓存结果记录未能保存，重启后可能无法查看本次失败原因。请刷新后重试。'; }
  changed();
}

let bundledImages: Promise<Map<string, KardsCardRecord>> | undefined;
function loadBundledImages() {
  return bundledImages ||= fetch(new URL('./data/cards.json', window.location.href)).then(async response => {
    if (!response.ok) throw new Error('读取随包缩略图资料失败');
    const data = await response.json() as { cards: KardsCardRecord[] };
    return new Map(data.cards.map(card => [card.cardId, card]));
  }).catch(error => { bundledImages = undefined; throw error; });
}

async function imageReference(card: KardsCardRecord, kind: CardImageKind, version: CardImageVersion = getCardImageVersion()) {
  let imageCard = card;
  let resolutionError: unknown;
  if (kind === 'thumbnail' && !card.thumbUrl && !card.imageUrl) {
    try {
      const bundled = (await loadBundledImages()).get(card.cardId);
      if (bundled?.importId === card.importId) imageCard = bundled;
    } catch (error) { resolutionError = error; }
  }
  const url = cardImageUrl(imageCard, kind, version);
  // Weather forms share the base thumbnail file and download, while keeping
  // their own full artwork. Use a stable family ID even after local ID allocation.
  const importId = kind === 'thumbnail' ? weatherCardFamily(card.cardId)?.thumbnailImportId || card.importId : card.importId;
  const key = url || kind === 'thumbnail'
    ? `kards_card_image_v2_${importId}_${encodeURIComponent(url || `missing-thumbnail:${card.cardId}:zh-Hans:current`)}`
    : `kards_card_image_v1_54_zh-Hans_${card.importId}`;
  const legacyKey = kind === 'full' && !imageCard.imageUrl && !imageCard.thumbUrl
    ? `kards_card_image_v1_54_zh-Hans_${card.importId}` : undefined;
  const ref: CardImageReference = { cardId: kind === 'thumbnail' ? weatherCardFamily(card.cardId)?.baseId || card.cardId : card.cardId, variant: kind === 'thumbnail' ? 'thumb' : 'full', url };
  return { key: desktopPack() && url ? cardPackCacheKey(ref) : key, legacyKey, url, resolutionError, ref };
}

export async function getCachedCardImage(card: KardsCardRecord, kind: CardImageKind = 'full'): Promise<string | null> {
  const { key, legacyKey, ref } = await imageReference(card, kind);
  if (desktopPack()) { await initializeCardImageIndex(); const image = packIndex.get(key); return image ? protocolImageUrl(ref, image.updatedAt) : null; }
  const image = await localforage.getItem<string>(key);
  if (image || getCardImageVersion() !== 54 || !legacyKey) return image;
  return localforage.getItem<string>(legacyKey);
}

export async function getCardImageFailureAttempts(card: KardsCardRecord) {
  await loadFailures();
  const references = await Promise.all((['full', 'thumbnail'] as const).map(kind => imageReference(card, kind)));
  return Math.max(0, ...references.map(({ key }) => failures[key] ? failures[key].attempts || 1 : 0));
}

async function cacheImageSource(card: KardsCardRecord, kind: CardImageKind): Promise<string> {
  const { key, legacyKey, url, resolutionError, ref } = await imageReference(card, kind);
  if (deleting) throw new Error('正在删除缓存，请稍后重试');
  const running = inflight.get(key);
  if (running) return running;
  const job = (async () => {
    const cached = await getCachedCardImage(card, kind);
    if (cached) return cached;
    if (resolutionError) throw resolutionError;
    if (!url) throw new Error(kind === 'thumbnail' ? '此卡缺少缩略图地址，请在设置中更新卡牌数据' : '此卡没有可用的卡图路径');
    if (desktopPack()) {
      const image = await window.kardsDesktop!.cacheCardImage(ref);
      packIndex.set(key, image); await recordResult(key);
      return protocolImageUrl(ref, image.updatedAt);
    }
    // The desktop downloads the original URL outside renderer CORS. Keep the
    // existing public image proxy only for the browser development preview.
    const data = window.kardsDesktop?.fetchCardImage
      ? await window.kardsDesktop.fetchCardImage(url)
      : await downloadCardImage(url, (source, options) => fetch(`https://images.weserv.nl/?url=${encodeURIComponent(String(source))}&q=85`, options));
    await localforage.setItem(key, data);
    await recordResult(key);
    return data;
  })().catch(async error => { await recordResult(key, error); throw error; });
  inflight.set(key, job);
  changed();
  void job.finally(() => { inflight.delete(key); changed(); }).catch(() => {});
  return job;
}

// Viewing either image also fills its companion cache. A failed thumbnail must
// not hide a usable full card (and vice versa); the bulk queue awaits both.
export function cacheCardImage(card: KardsCardRecord, kind: CardImageKind = 'full', cacheCompanion = true): Promise<string> {
  const requested = cacheImageSource(card, kind);
  if (cacheCompanion) void cacheImageSource(card, kind === 'full' ? 'thumbnail' : 'full').catch(() => {});
  return requested;
}

export async function recordImageCacheBatch(cards: KardsCardRecord[]) {
  try {
    await localforage.setItem<ImageCacheBatch>(BATCH_KEY, { importIds: cards.map(card => card.importId), cardIds: cards.map(card => card.cardId), startedAt: new Date().toISOString() });
  } catch { recordError = '最近一次批量缓存范围未能保存，重启后请在全部牌库中查看缓存结果。'; }
  changed();
}

export interface CardCacheEntry {
  card: KardsCardRecord;
  status: 'cached' | 'missing' | 'failed';
  full: { key: string; status: 'cached' | 'missing' | 'failed' | 'running'; error?: ImageFailure };
  thumbnail: CardCacheEntry['full'];
}

function imageCacheKind(key: string): CardImageKind | null {
  const ref = readCardPackCacheKey(key); if (ref) return ref.variant === 'thumb' ? 'thumbnail' : 'full';
  if (key.startsWith('kards_card_image_v2_')) {
    return key.includes('%2Fthumb%2F') || key.includes('missing-thumbnail') ? 'thumbnail' : 'full';
  }
  return /^kards_card_image_v1_\d+_[^_]+_/.test(key) ? 'full' : null;
}

export function cardImageVersionFromCacheKey(key: string): number | undefined {
  const packReference = readCardPackCacheKey(key);
  const imageUrl = packReference?.url || key.match(/^kards_card_image_v2_[^_]*_(.+)$/)?.[1];
  if (imageUrl) {
    try {
      const url = packReference ? new URL(imageUrl) : new URL(decodeURIComponent(imageUrl), 'https://www.kardsplayer.com');
      const match = url.pathname.match(/\/images\/card\/v(\d+)\//);
      if (match) return Number(match[1]);
    } catch { return undefined; }
  }
  const legacyVersion = key.match(/^kards_card_image_v1_(\d+)_/)?.[1];
  return legacyVersion ? Number(legacyVersion) : undefined;
}

export async function deleteCachedImages(keys: string[]) {
  if (deleting || inflight.size) throw new Error('请等待卡图缓存任务结束后再删除');
  const selected = [...new Set(keys)];
  if (selected.some(key => !readCardPackCacheKey(key) && !/^kards_card_image_v[12]_/.test(key) && !key.startsWith('deck_img_'))) throw new Error('无效的图片缓存项');
  deleting = true;
  try {
    await loadFailures();
    if (desktopPack()) {
      const refs = selected.map(readCardPackCacheKey).filter((ref): ref is CardImageReference => !!ref);
      if (refs.length) await window.kardsDesktop!.deleteCardImages(refs);
      refs.forEach(ref => packIndex.delete(cardPackCacheKey(ref)));
      await initializeCardImageIndex(true);
    }
    const results = await Promise.allSettled(selected.map(key => localforage.removeItem(key)));
    results.forEach((result, index) => { if (result.status === 'fulfilled') delete failures[selected[index]]; });
    const snapshot = { ...failures };
    recordWrite = recordWrite.catch(() => {}).then(() => localforage.setItem(FAILURE_KEY, snapshot));
    await recordWrite;
    recordError = '';
    if (results.some(result => result.status === 'rejected')) throw new Error('部分缓存未能删除，请刷新清单后重试');
  } finally { deleting = false; changed(); }
}

export async function readCardImageCache(cards: KardsCardRecord[]) {
  await Promise.all([loadFailures(), initializeCardImageIndex(true)]);
  const [storedKeys, batch, refs, decks] = await Promise.all([
    localforage.keys(), localforage.getItem<ImageCacheBatch>(BATCH_KEY),
    Promise.all(cards.map(async card => ({ card, full: await imageReference(card, 'full'), thumbnail: await imageReference(card, 'thumbnail') }))),
    localforage.getItem<{ name: string; code: string }[]>('kards_decks'),
  ]);
  const allStoredKeys = desktopPack() ? [...storedKeys.filter(key => !/^kards_card_image_v[12]_/.test(key)), ...packIndex.keys()] : storedKeys;
  const keys = new Set(allStoredKeys);
  const entries: CardCacheEntry[] = refs.map(({ card, full, thumbnail }) => {
    const status = (reference: { key: string; legacyKey?: string }): CardCacheEntry['full'] => ({ key: reference.key, ...(keys.has(reference.key) || (getCardImageVersion() === 54 && !!reference.legacyKey && keys.has(reference.legacyKey)) ? { status: 'cached' as const } : inflight.has(reference.key) ? { status: 'running' as const } : failures[reference.key] ? { status: 'failed' as const, error: failures[reference.key] } : { status: 'missing' as const }) });
    const parts = { full: status(full), thumbnail: status(thumbnail) };
    return { card, ...parts, status: parts.full.status === 'cached' && parts.thumbnail.status === 'cached' ? 'cached' : parts.full.status === 'failed' || parts.thumbnail.status === 'failed' ? 'failed' : 'missing' };
  });
  const imageKeys: Record<CardImageKind, string[]> = { full: [], thumbnail: [] };
  for (const key of new Set([...allStoredKeys, ...Object.keys(failures)])) {
    const kind = imageCacheKind(key);
    if (!kind) continue;
    imageKeys[kind].push(key);
  }
  const currentKeys = new Set(refs.flatMap(ref => [ref.full.key, ref.thumbnail.key]));
  const unusedImageKeys = [...imageKeys.full, ...imageKeys.thumbnail].filter(key => !currentKeys.has(key));
  const cachedCards = (kind: CardImageKind) => new Set(entries.filter(entry => entry[kind].status === 'cached').map(entry => entry.card.cardId)).size;
  const deckImageEntries = storedKeys.filter(key => key.startsWith('deck_img_')).map(key => ({ key, name: decks?.find(deck => key === `deck_img_local_v1_${deck.code}` || key === `deck_img_local_v2_${deck.code}` || key === `deck_img_${deck.code}`)?.name || key.replace(/^deck_img_(local_v\d+_)?/, '') }));
  const storageBytes = { full: 0, thumbnail: 0, deckImages: 0 };
  if (desktopPack()) {
    for (const image of packIndex.values()) storageBytes[image.variant === 'thumb' ? 'thumbnail' : 'full'] += image.size;
  }
  // Count each stored file/string once, including old URLs and legacy caches.
  // Desktop images use binary metadata; IndexedDB image strings use UTF-8 bytes.
  for (const key of storedKeys) {
    const kind = key.startsWith('deck_img_') ? 'deckImages' : !desktopPack() ? imageCacheKind(key) : null;
    if (!kind) continue;
    const image = await localforage.getItem<unknown>(key);
    if (typeof image === 'string') storageBytes[kind] += new Blob([image]).size;
  }
  const versionedEntries = await Promise.all(CARD_IMAGE_VERSIONS.map(async version => ({ version, refs: await Promise.all(cards.map(async card => ({ card, full: await imageReference(card, 'full', version), thumbnail: await imageReference(card, 'thumbnail', version) }))) })));
  const countCached = (version: CardImageVersion, kind: CardImageKind) => {
    const refs = versionedEntries.find(entry => entry.version === version)!.refs;
    return new Set(refs.filter(ref => {
      const { key, legacyKey } = ref[kind];
      return (keys.has(key) && cardImageVersionFromCacheKey(key) === version)
        || (version === 54 && !!legacyKey && keys.has(legacyKey));
    }).map(ref => ref.card.cardId)).size;
  };
  const cachedFullByVersion = Object.fromEntries(CARD_IMAGE_VERSIONS.map(version => [version, countCached(version, 'full')])) as Record<CardImageVersion, number>;
  const cachedThumbnailByVersion = Object.fromEntries(CARD_IMAGE_VERSIONS.map(version => [version, countCached(version, 'thumbnail')])) as Record<CardImageVersion, number>;
  return { entries, batch, imageKeys, unusedImageKeys, cachedFull: cachedCards('full'), cachedThumbnail: cachedCards('thumbnail'), cachedFullByVersion, cachedThumbnailByVersion, deckImages: deckImageEntries.length, deckImageEntries, storageBytes, downloading: inflight.size > 0, recordError, packDeadBytes, packFileBytes };
}

export async function compactCardImageCache() {
  if (deleting || inflight.size) throw new Error('请等待卡图缓存任务结束后再整理');
  if (desktopPack()) { await window.kardsDesktop!.compactCardPack(); await initializeCardImageIndex(true); changed(); }
}
