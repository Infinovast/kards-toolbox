import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import localforage from 'localforage';
import { cardDisplayTitle, cardImageUrl, type KardsCardRecord } from '../types/card';
import { cacheCardImage, cachedImageByteLength, cardImageVersionFromCacheKey, compactCardImageCache, deleteCachedImages, getCachedCardImage, initializeCardImageIndex, readCardImageCache, recordImageCacheBatch, subscribeImageCacheInventory } from './cardImages';
import { saveDeckImage } from './deckImageCache';
import { cardPackCacheKey, type CardImageMetadata } from './cacheBundleFormat';
import { downloadCardImage, validateCardImageUrl } from './cardImageDownload';
import { cardKeywords, cardRelations } from './cardDetails';
import { isGeneratedCard, isInBuilderPool } from './cardFilters';
import { mergeWeatherCardRecords } from './cardData';
import { getCardImageVersion, setCardImageVersion } from './cardImageVersion';

const settings = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => settings.get(key) ?? null,
  setItem: (key: string, value: string) => { settings.set(key, value); },
} });
assert.equal(getCardImageVersion(), 55, 'v55 is the initial version when no preference has been saved');
settings.set('kards_card_image_version_v1', '53');
assert.equal(getCardImageVersion(), 53, 'the new default preserves a saved supported version');
settings.set('kards_card_image_version_v1', '999');
assert.equal(getCardImageVersion(), 55, 'an unsupported saved version falls back to v55');
setCardImageVersion(54);

// Keep the metadata fixture on an older version to exercise URL rewriting.
const cards: KardsCardRecord[] = JSON.parse(readFileSync('public/data/cards.json', 'utf8')).cards.map((card: KardsCardRecord) => ({
  ...card,
  imageUrl: card.imageUrl?.replace(/\/card\/v\d+\//, '/card/v53/'),
  thumbUrl: card.thumbUrl?.replace(/\/card\/v\d+\//, '/card/v53/'),
}));
const base = cards.find(card => card.cardId === '50_infantry_regiment')!;
const veteran = cards.find(card => card.cardId === '50_infantry_regiment_vet')!;
const weather = JSON.parse(readFileSync('src/data/weatherCards.json', 'utf8')).find((card: KardsCardRecord) => card.cardId === 'temp_deluge_1') as KardsCardRecord;
assert.equal(cardImageUrl(base), 'https://www.kardsplayer.com/images/card/v54/zh-Hans/50_infantry_regiment.avif');
assert.equal(cardImageUrl(base, 'full', 53), 'https://www.kardsplayer.com/images/card/v53/zh-Hans/50_infantry_regiment.avif');
assert.equal(cardImageUrl(base, 'thumbnail', 53), 'https://www.kardsplayer.com/images/card/v53/zh-Hans/thumb/50_infantry_regiment.avif');
assert.equal(cardImageUrl(veteran), veteran.imageUrl!.replace('/v53/', '/v54/'));
assert.equal(cardImageUrl(base, 'thumbnail'), base.thumbUrl!.replace('/v53/', '/v54/'));
assert.equal(cardImageUrl({ ...base, imageUrl: base.imageUrl!.replace('/v53/', '/v55/') }), cardImageUrl(base), 'the selected resource version controls the image path');
assert.equal(cardImageVersionFromCacheKey(`kards_card_image_v2_${base.importId}_${encodeURIComponent(base.imageUrl!)}`), 53);
assert.equal(cardImageVersionFromCacheKey(`kards_card_image_v2_${base.importId}_${encodeURIComponent(cardImageUrl(base))}`), 54);
assert.equal(cardImageUrl(weather), weather.imageUrl);
assert.equal(validateCardImageUrl(weather.imageUrl!), weather.imageUrl);
assert.equal(cardImageUrl({ ...base, imageUrl: base.imageUrl!.replace('/zh-Hans/', '/en-EN/'), thumbUrl: base.thumbUrl!.replace('/zh-Hans/', '/en-EN/') }, 'thumbnail'), cardImageUrl(base, 'thumbnail'), 'foreign catalogue URLs resolve to the single Chinese art cache');
assert.deepEqual([base.json.attack, base.json.defense, base.json.operationCost], [3, 2, 1]);
assert.deepEqual([veteran.json.attack, veteran.json.defense, veteran.json.operationCost], [4, 3, 1]);
assert.equal(cardDisplayTitle(veteran, 'zh-Hans'), '第 50 步兵团（老兵）');
assert.deepEqual(cardRelations(base), [{ cardId: veteran.cardId, label: '老兵形态' }]);
assert.deepEqual(cardRelations(veteran), [{ cardId: base.cardId, label: '原卡' }]);
const relationSource = (cardId: string) => cards.find(card => card.cardId === cardId)!;
const specialUnits = cardRelations(relationSource('baker_street_irregulars'), cards);
assert.deepEqual(specialUnits.map(relation => relation.cardId).sort(), [
  'no_1_commando', 'no_9_commando', 'no_10_commando', 'no_3_commando', 'no_43_commando',
  '10th_para_battalion', '1st_airborne', '2nd_parachute', '5th_parachute_brigade',
  '2nd_para_c', '6th_airlanding_brigade', '7th_scottish_borderers', 'ox_and_bucks',
].sort());
const blitzDoctrine = relationSource('blitz_doctrine');
const [ordinaryRelation, ...lightTanks] = cardRelations(blitzDoctrine, cards);
assert.deepEqual(ordinaryRelation, { cardId: 'contest_doctrine', label: '可生成' });
assert.equal(lightTanks.length, 26);
assert.ok(lightTanks.some(relation => relation.cardId === 'sd_kfz_2326_rad'), 'Call to Arms light tanks participate in development relations');
assert.ok(lightTanks.some(relation => relation.cardId === 'panzer_ib'), 'reserved tanks qualify');
assert.ok(!lightTanks.some(relation => relation.cardId === 'panzer_ib_vet'), 'reserved veteran forms are generated');
const contestDoctrine = relationSource('contest_doctrine');
const mediumHeavyTanks = cardRelations(contestDoctrine, cards);
assert.equal(mediumHeavyTanks.length, 17);
const updatedTank = { ...relationSource('panzer_ib'), json: { ...relationSource('panzer_ib').json, kredits: 4 } };
assert.deepEqual(cardRelations(blitzDoctrine, [updatedTank]), [ordinaryRelation]);
assert.deepEqual(cardRelations(contestDoctrine, [updatedTank]), [{ cardId: updatedTank.cardId, label: '可开发' }]);
assert.deepEqual(cardKeywords(veteran, 'zh-Hans'), ['老兵', '伏击']);
assert.deepEqual(cardKeywords(base, 'zh-Hans'), []);
assert.ok(base.json.attributes!.includes('OnlySpawnable'));
assert.ok(!isGeneratedCard(base) && isInBuilderPool(base, 'Germany', 'Britain'), 'base veteran-capable unit remains constructible');
assert.ok(isGeneratedCard(veteran) && !isInBuilderPool(veteran, 'Germany', 'Britain'));

// File signatures, not pixel/visual tests. The source serves this MIME type.
const avif = Uint8Array.from([0, 0, 0, 24, ...Buffer.from('ftypavif'), 0, 0, 0, 0, ...Buffer.from('avifmif1')]);
const avifData = await downloadCardImage(base.imageUrl!, (async () => new Response(avif, { headers: { 'content-type': 'binary/octet-stream' } })) as typeof fetch);
assert.ok(avifData.startsWith('data:image/avif;base64,'));
await assert.rejects(() => downloadCardImage(base.imageUrl!, (async () => new Response('<html>not found</html>')) as typeof fetch), /不是有效图片/);
await assert.rejects(() => downloadCardImage(base.imageUrl!, (async () => new Response('offline', { status: 404 })) as typeof fetch), /404/);
for (const url of ['file:///etc/passwd', 'https://example.com/a.avif', 'https://www.kardsplayer.com/graphql', 'https://www.kardsplayer.com/images/card/v53/zh-Hans/a.avif?url=bad']) assert.throws(() => validateCardImageUrl(url));

const memory = new Map<string, unknown>();
const reads: string[] = [];
let readError = '';
localforage.getItem = async <T>(key: string) => { reads.push(key); if (key === readError) throw new Error('fixture storage read failed'); return (memory.get(key) ?? null) as T; };
localforage.setItem = async <T>(key: string, value: T) => { memory.set(key, value); return value; };
localforage.removeItem = async (key: string) => { memory.delete(key); };
localforage.keys = async () => [...memory.keys()];
const downloaded: string[] = [];
globalThis.window = { location: { href: 'http://localhost/' }, kardsDesktop: { fetchCardImage: async (url: string) => { downloaded.push(url); return avifData; } } } as unknown as Window & typeof globalThis;
globalThis.fetch = (async (url: URL) => { assert.equal(String(url), 'http://localhost/data/cards.json'); return Response.json({ cards }); }) as typeof fetch;
const byteFixtures = [
  ['kards_card_image_v1_54_zh-Hans_legacy', 'data:image/png;base64,AA=='],
  ['kards_card_image_v2_legacy_full', 'data:image/avif;base64,AAAA'],
  ['kards_card_image_v2_legacy_https%3A%2F%2Ffixture%2Fthumb%2Fimage.avif', 'data:image/avif;base64,AA=='],
  ['deck_img_local_v1_fixture', 'data:image/png;base64,AA=='],
  ['deck_img_mini_v1_fixture', 'data:image/png;base64,AAAA'],
  ['deck_img_legacy_fixture', 'data:image/svg+xml,<svg>卡组</svg>'],
];
for (const [key, value] of byteFixtures) memory.set(key, value);
const storageInventory = await readCardImageCache([]);
assert.deepEqual(storageInventory.storageBytes, {
  full: Buffer.byteLength(byteFixtures[0][1]) + Buffer.byteLength(byteFixtures[1][1]),
  thumbnail: Buffer.byteLength(byteFixtures[2][1]),
  deckImages: byteFixtures.slice(3).reduce((bytes, [, value]) => bytes + Buffer.byteLength(value), 0),
}, 'browser storage includes legacy cards and full/mini/legacy deck image strings as UTF-8, not decoded image sizes');
assert.equal(downloaded.length, 0, 'reading storage usage never downloads artwork');
readError = 'deck_img_local_v1_fixture';
await assert.rejects(readCardImageCache([]), /storage read failed/, 'a failed size read must reject the inventory rather than report a false zero');
readError = '';
for (const [key] of byteFixtures) memory.delete(key);
memory.set(`kards_card_image_v1_54_zh-Hans_${base.importId}`, 'old-v54-cache');
await Promise.all([cacheCardImage(base), cacheCardImage(base), cacheCardImage(base, 'thumbnail')]);
assert.deepEqual(downloaded, [cardImageUrl(base), cardImageUrl(base, 'thumbnail')], 'v54 selection downloads missing versioned files');
assert.equal(await getCachedCardImage(base), avifData);
assert.equal(await getCachedCardImage(base, 'thumbnail'), avifData);
await cacheCardImage(base);
assert.equal(downloaded.length, 2, 'repeated requests sharing a URL share the cache');
setCardImageVersion(53);
assert.equal(await getCachedCardImage(base), null, 'v53 does not reuse a cached v54 image');
await cacheCardImage(base);
assert.deepEqual(downloaded.slice(-2), [cardImageUrl(base, 'full', 53), cardImageUrl(base, 'thumbnail', 53)]);
const versions = await readCardImageCache([base]);
assert.deepEqual(versions.cachedFullByVersion, { 51: 0, 52: 0, 53: 1, 54: 1, 55: 0 });
assert.deepEqual(versions.cachedThumbnailByVersion, { 51: 0, 52: 0, 53: 1, 54: 1, 55: 0 });
for (const version of [51, 52, 55] as const) {
  setCardImageVersion(version);
  assert.equal(getCardImageVersion(), version);
  assert.equal(await getCachedCardImage(base), null, `v${version} uses a separate cache`);
  await Promise.all([cacheCardImage(base), cacheCardImage(base, 'thumbnail')]);
  assert.deepEqual(downloaded.slice(-2), [base.imageUrl!, base.thumbUrl!].map(url => url.replace('/v53/', `/v${version}/`)));
  const inventory = await readCardImageCache([base]);
  assert.equal(inventory.cachedFullByVersion[version], 1);
  assert.equal(inventory.cachedThumbnailByVersion[version], 1);
}
setCardImageVersion(54);
const updated = { ...base, imageUrl: base.imageUrl!.replace('50_infantry_regiment.avif', 'new_50_infantry_regiment.avif') };
assert.equal(await getCachedCardImage(updated), null);
await cacheCardImage(updated);
assert.equal(downloaded.at(-1), cardImageUrl(updated));
assert.equal(downloaded.filter(url => url === cardImageUrl(base, 'thumbnail')).length, 1, 'unchanged thumbnail URL is reused');
assert.equal(await getCachedCardImage(base), avifData, 'rollback can still use the earlier image cache');
assert.equal(memory.get(`kards_card_image_v1_54_zh-Hans_${base.importId}`), 'old-v54-cache');
const oldCard = { ...base, imageUrl: undefined, thumbUrl: undefined };
assert.equal(await getCachedCardImage(oldCard), 'old-v54-cache', 'legacy snapshots retain their exact old cache');
assert.equal(await getCachedCardImage(oldCard, 'thumbnail'), avifData, 'legacy strips use the bundled true thumbnail, never the full-image fallback');
const thumbKey = `kards_card_image_v2_${base.importId}_${encodeURIComponent(cardImageUrl(base, 'thumbnail'))}`;
memory.delete(thumbKey);
assert.equal(await getCachedCardImage(oldCard, 'thumbnail'), null, 'a missing thumbnail does not read a full card cache');
await cacheCardImage(oldCard, 'thumbnail');
assert.equal(downloaded.at(-1), cardImageUrl(base, 'thumbnail'), 'legacy cards fetch the current thumbnail without mutating their metadata');
assert.equal(oldCard.thumbUrl, undefined, 'image resolution must not mutate the active legacy catalogue');
assert.equal(cardImageUrl({ ...base, thumbUrl: undefined }, 'thumbnail'), cardImageUrl(base, 'thumbnail'), 'full-only metadata still resolves an independent /thumb/ URL');
const noThumbnail = { ...oldCard, cardId: 'missing-from-bundled-index', importId: '??' };
memory.set('kards_card_image_v1_54_zh-Hans_??', 'full-only');
assert.equal(await getCachedCardImage(noThumbnail, 'thumbnail'), null);
await assert.rejects(() => cacheCardImage(noThumbnail, 'thumbnail'), /缺少缩略图地址/);
const beforeSameImage = downloaded.length;
const foreignImageCard = { ...base, imageUrl: base.imageUrl!.replace('/zh-Hans/', '/en-EN/'), thumbUrl: base.thumbUrl!.replace('/zh-Hans/', '/en-EN/') };
await Promise.all([cacheCardImage(foreignImageCard), cacheCardImage(foreignImageCard, 'thumbnail')]);
assert.equal(downloaded.length, beforeSameImage, 'foreign image metadata reuses the Chinese cache');
const unusedForeignKey = `kards_card_image_v2_${base.importId}_${encodeURIComponent(foreignImageCard.imageUrl!)}`;
memory.set(unusedForeignKey, avifData);
const updatedThumb = { ...base, thumbUrl: base.thumbUrl!.replace('50_infantry_regiment.avif', 'new_50_infantry_regiment.avif') };
assert.equal(await getCachedCardImage(updatedThumb, 'thumbnail'), null);
let failThumbnail = true;
window.kardsDesktop!.fetchCardImage = async (url: string) => {
  downloaded.push(url);
  if (failThumbnail && url === cardImageUrl(updatedThumb, 'thumbnail')) throw new Error('fixture thumbnail failure');
  return avifData;
};
assert.equal(await cacheCardImage(updatedThumb), avifData, 'a failed companion does not hide the available full image');
await assert.rejects(() => cacheCardImage(updatedThumb, 'thumbnail'), /thumbnail failure/);
let inventory = await readCardImageCache([base, updatedThumb, veteran, noThumbnail]);
assert.deepEqual(inventory.entries.map(entry => entry.status), ['cached', 'failed', 'missing', 'failed']);
assert.equal(inventory.entries[1].full.status, 'cached');
assert.equal(inventory.entries[1].thumbnail.error?.message, 'fixture thumbnail failure');
assert.ok(inventory.entries[1].thumbnail.error?.at);
assert.equal(inventory.entries[3].full.status, 'cached');
assert.equal(inventory.entries[3].thumbnail.status, 'failed');
assert.equal(inventory.cachedFull, 2, 'duplicate records, old URLs and foreign cache files do not inflate the number of cached cards');
assert.equal(inventory.cachedThumbnail, 1);
assert.ok(inventory.unusedImageKeys.includes(unusedForeignKey), 'old foreign art remains available for explicit cleanup');
failThumbnail = false;
const beforeRetry = downloaded.length;
await cacheCardImage(updatedThumb, 'thumbnail');
assert.deepEqual(downloaded.slice(beforeRetry), [cardImageUrl(updatedThumb, 'thumbnail')], 'retry downloads only the missing thumbnail');
inventory = await readCardImageCache([updatedThumb, veteran]);
assert.equal(inventory.entries[0].status, 'cached', 'successful retry clears failure');
assert.equal(inventory.entries[0].thumbnail.error, undefined);
assert.ok(!Object.keys(memory.get('kards_card_image_failures_v1') as object).some(key => key.includes(encodeURIComponent(cardImageUrl(updatedThumb, 'thumbnail')))));
assert.equal((await readCardImageCache([base])).entries[0].status, 'cached', 'single art cache has no language dimension');
await recordImageCacheBatch([base, veteran]);
const { startImageDownload } = await import('./imageDownloads');
await startImageDownload([base], true);
assert.deepEqual((await readCardImageCache([base, veteran])).batch?.importIds, [base.importId, veteran.importId], 'retry retains the original batch scope');
await startImageDownload([veteran]);
assert.deepEqual((await readCardImageCache([base, veteran])).batch?.importIds, [veteran.importId]);
assert.equal(await getCachedCardImage(base, 'thumbnail'), avifData, 'old thumbnails survive for rollback');
setCardImageVersion(53);
const weatherCards = mergeWeatherCardRecords(cards);
const delugeFamily = ['deluge', 'temp_deluge_1', 'temp_deluge_2'].map(id => weatherCards.find(card => card.cardId === id)!);
const beforeWeather = downloaded.length;
await Promise.all(delugeFamily.map(card => cacheCardImage(card, 'thumbnail', false)));
assert.deepEqual(downloaded.slice(beforeWeather), [delugeFamily[0].thumbUrl], 'base and forms share one thumbnail download, including concurrent requests');
const weatherInventory = await readCardImageCache(delugeFamily);
assert.equal(new Set(weatherInventory.entries.map(entry => entry.thumbnail.key)).size, 1, 'weather family thumbnails share one cache file');
assert.ok(weatherInventory.entries.every(entry => entry.thumbnail.status === 'cached'));
assert.equal(weatherInventory.cachedThumbnail, 3, 'one shared thumbnail covers all three cards');
for (const card of delugeFamily) assert.equal(await getCachedCardImage(card, 'thumbnail'), avifData);
const beforeWeatherFull = downloaded.length;
await Promise.all(delugeFamily.map(card => cacheCardImage(card, 'full', false)));
assert.deepEqual([...downloaded.slice(beforeWeatherFull)].sort(), delugeFamily.map(card => card.imageUrl!).sort(), 'full weather artwork remains distinct');
const weatherFullInventory = await readCardImageCache(delugeFamily);
assert.equal(weatherFullInventory.cachedFull, 3);
assert.deepEqual(weatherFullInventory.cachedFullByVersion, { 51: 0, 52: 0, 53: 1, 54: 0, 55: 0 }, 'unversioned weather artwork stays out of the version counts');
console.log('Kardsplayer image and card-detail tests passed: independent legacy thumbnails, paired cache, persisted failure/partial inventory/retry, batch scope, catalogue URLs, AVIF MIME, veteran details');

const packEntries = new Map<string, CardImageMetadata>(), nativeDownloads: string[] = [];
let compactions = 0;
Object.assign(window.kardsDesktop!, {
  listCardImageKeys: async () => ({ entries: [...packEntries.values()], deadBytes: 7, fileBytes: 100 }),
  cacheCardImage: async (ref: CardImageMetadata) => { const entry = { ...ref, key: cardPackCacheKey(ref), size: 234, mime: 'image/avif', updatedAt: 'test' }; nativeDownloads.push(entry.key); packEntries.set(entry.key, entry); return entry; },
  deleteCardImages: async (refs: CardImageMetadata[]) => { refs.forEach(ref => packEntries.delete(cardPackCacheKey(ref))); },
  compactCardPack: async () => { compactions++; },
});
localforage.removeItem = async (key: string) => { memory.delete(key); };
await initializeCardImageIndex(true);
assert.equal(await getCachedCardImage(base), null, 'desktop does not read old browser blobs');
const keysBeforeNative = [...memory.keys()].sort();
const nativeImage = await cacheCardImage(base, 'full', false);
assert.ok(nativeImage.startsWith('/card-image?'));
assert.equal(new URL(nativeImage, window.location.href).searchParams.get('cardId'), base.cardId);
assert.equal(cachedImageByteLength(nativeImage), 234, 'queue speed uses binary size, not URL length');
assert.deepEqual([...memory.keys()].filter(key => /^kards_card_image_v[12]_/.test(key)).sort(), keysBeforeNative.filter(key => /^kards_card_image_v[12]_/.test(key)), 'desktop downloads write no IndexedDB image blobs');
assert.equal(await cacheCardImage(base, 'full', false), nativeImage);
assert.equal(nativeDownloads.length, 1);
await cacheCardImage(updated, 'full', false);
assert.equal(await getCachedCardImage(base), nativeImage, 'desktop retains previous URL for rollback');
await Promise.all(delugeFamily.map(card => cacheCardImage(card, 'thumbnail', false)));
assert.equal(nativeDownloads.filter(key => key.includes('_thumb_')).length, 1, 'native weather thumbnails deduplicate by base cardId');
const nativeInventory = await readCardImageCache([base, updated, ...delugeFamily]);
assert.equal(nativeInventory.cachedThumbnail, 3);
assert.deepEqual(nativeInventory.storageBytes, { full: 234 * 2, thumbnail: 234, deckImages: 0 }, 'desktop storage totals each binary metadata entry once, including an old URL and a shared weather thumbnail');
assert.ok(!reads.slice(reads.lastIndexOf('kards_decks') + 1).some(key => /^kards_card_image_v[12]_/.test(key)), 'desktop usage must not load browser card blobs or native image data');
await deleteCachedImages([cardPackCacheKey({ cardId: base.cardId, variant: 'full', url: cardImageUrl(base) })]);
assert.equal(await getCachedCardImage(base), null);
assert.ok(await getCachedCardImage(updated));
await compactCardImageCache(); assert.equal(compactions, 1);
// An index response captured before an in-flight download completes must not
// erase that newly cached image when the response arrives afterwards.
let finishDownload!: (entry: CardImageMetadata) => void, downloadStarted!: () => void;
const started = new Promise<void>(resolve => { downloadStarted = resolve; });
const nativeCache = window.kardsDesktop!.cacheCardImage;
window.kardsDesktop!.cacheCardImage = async () => {
  downloadStarted(); return new Promise<CardImageMetadata>(resolve => { finishDownload = resolve; });
};
const downloading = cacheCardImage(base, 'full', false); await started;
const stale = [...packEntries.values()];
let finishRefresh!: (stats: { entries: CardImageMetadata[]; deadBytes: number; fileBytes: number }) => void;
window.kardsDesktop!.listCardImageKeys = () => new Promise(resolve => { finishRefresh = resolve; });
const refreshing = initializeCardImageIndex(true);
const freshUrl = cardImageUrl(base);
const fresh = { cardId: base.cardId, variant: 'full' as const, url: freshUrl, key: cardPackCacheKey({ cardId: base.cardId, variant: 'full', url: freshUrl }), size: 234, mime: 'image/avif', updatedAt: 'fresh' };
packEntries.set(fresh.key, fresh); finishDownload(fresh); await downloading;
finishRefresh({ entries: stale, deadBytes: 0, fileBytes: 100 }); await refreshing;
assert.ok((await getCachedCardImage(base))?.includes('v=fresh'), 'a stale index refresh preserves completed downloads');
window.kardsDesktop!.cacheCardImage = nativeCache;
window.kardsDesktop!.listCardImageKeys = async () => ({ entries: [...packEntries.values()], deadBytes: 0, fileBytes: 100 });
// Let pending card download notifications settle before checking deck-only events.
await new Promise(resolve => setTimeout(resolve, 180));
let inventoryEvents = 0;
const unsubscribeInventory = subscribeImageCacheInventory(() => { inventoryEvents++; });
await saveDeckImage('fixture', 'data:image/png;base64,AA==', 'mini');
await saveDeckImage('fixture', 'data:image/png;base64,AAAA');
await new Promise(resolve => setTimeout(resolve, 180));
assert.equal(inventoryEvents, 1, 'deck writes publish one coalesced inventory notification');
assert.ok(!memory.has('deck_img_mini_v2_fixture') && !memory.has('deck_img_mini_v1_fixture'), 'a new full deck image removes both obsolete mini versions');
assert.ok(!memory.has('deck_img_local_v1_fixture'), 'saving a full image migrates its legacy cache');
assert.equal((await readCardImageCache([])).storageBytes.deckImages, Buffer.byteLength('data:image/png;base64,AAAA'));
await deleteCachedImages(['deck_img_local_v2_fixture']);
await new Promise(resolve => setTimeout(resolve, 180));
assert.equal(inventoryEvents, 2, 'deleting deck images refreshes the same inventory');
assert.equal((await readCardImageCache([])).storageBytes.deckImages, 0);
unsubscribeInventory();
console.log('Desktop image index tests passed: protocol URLs, binary speed, no Blob writes, weather sharing, rollback, delete, compaction and in-flight index refresh');
