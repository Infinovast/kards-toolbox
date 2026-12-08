import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARD_DATA_URL, KARDS_COM_DATA_URL, collectCardData, compareCardData, fetchKardsComCardPage, fetchKardsplayerCardPage, mergeWeatherCardRecords, normalizeCardRecord, parseCardDataPage, validateCardRecords } from './cardData';
import { findCardsByImportId } from './deckCode';

const bundledRecords = JSON.parse(readFileSync('public/data/cards.json', 'utf8')).cards;
const callToArms = bundledRecords.filter(card => card.json.set === 'CallToArms');
assert.equal(callToArms.length, 95, 'the bundled catalogue includes all 95 Call to Arms cards');
assert.ok(callToArms.every(card => typeof card.json.real_name === 'string' && /^card_(unit|event)_/.test(card.json.real_name)), 'the raw catalogue preserves real_name metadata');
// Keep old-version URLs in fixtures so rewriting to v55 remains a real change.
const records = bundledRecords.map(card => ({
  ...card,
  imageUrl: card.imageUrl?.replace(/\/card\/v\d+\//, '/card/v53/'),
  thumbUrl: card.thumbUrl?.replace(/\/card\/v\d+\//, '/card/v53/'),
}));
const veteranRecords = records.filter(card => card.json.attributes?.some(attribute => attribute.startsWith('VeteranOf:')));
const normalizedByCardId = new Map(validateCardRecords(records).map(card => [card.cardId, card]));
assert.equal(veteranRecords.length, 44);
for (const veteran of veteranRecords) {
  const baseId = veteran.json.attributes.find(attribute => attribute.startsWith('VeteranOf:')).slice('VeteranOf:'.length);
  const base = records.find(card => card.cardId === baseId);
  assert.equal(veteran.json.set, base.json.set, `${veteran.cardId} stores its base expansion`);
  assert.equal(normalizedByCardId.get(veteran.cardId)!.reserved, base.reserved, `${veteran.cardId} inherits its base reserve status at runtime`);
}
const oldVeteranRecords = records.map(card => veteranRecords.includes(card) ? { ...card, json: { ...card.json, set: 'Special' } } : card);
assert.deepEqual(validateCardRecords(oldVeteranRecords), validateCardRecords(records), 'stored snapshots and freshly fetched API catalogues normalize all veteran expansions');
assert.equal(compareCardData(oldVeteranRecords, records).length, 0, 'source-only special-form labels do not produce spurious update changes');
const oldReserveRecords = records.map(card => veteranRecords.includes(card) ? { ...card, reserved: !card.reserved } : card);
assert.deepEqual(validateCardRecords(oldReserveRecords), validateCardRecords(records), 'older snapshots inherit reserve status even with already normalized expansions');
assert.equal(compareCardData(oldReserveRecords, records).length, 0, 'source-only reserve flags do not produce spurious update changes');
const veteran = veteranRecords[0], baseId = veteran.json.attributes.find(attribute => attribute.startsWith('VeteranOf:')).slice('VeteranOf:'.length);
const baseRecord = records.find(card => card.cardId === baseId);
assert.equal(validateCardRecords([{ ...veteran, json: { ...veteran.json, set: 'Special' } }, { ...baseRecord, json: { ...baseRecord.json, set: 'FutureExpansion' } }])[0].json.set, 'FutureExpansion', 'a veteran resolves a later-page base and inherits future expansion changes');
assert.equal(validateCardRecords([{ ...veteran, json: { ...veteran.json, set: 'Special' } }])[0].json.set, 'Special', 'incomplete API pages retain unresolved data until the complete catalogue arrives');
assert.equal(validateCardRecords([{ ...veteran, reserved: true }, { ...baseRecord, reserved: false }])[0].reserved, false, 'veterans follow their base when it returns to active duty');
assert.equal(validateCardRecords([{ ...veteran, reserved: true }])[0].reserved, true, 'a missing base preserves the supplied veteran reserve flag');
const mergedWeather = mergeWeatherCardRecords(records);
assert.equal(mergedWeather.length, records.length + 18, 'bundled and active catalogues include 18 missing local weather variants');
assert.equal(mergedWeather.filter(card => card.cardId.startsWith('temp_')).length, 18);
const temporaryDeluge = mergedWeather.find(card => card.cardId === 'temp_deluge_1')!;
assert.equal(temporaryDeluge.json.text?.['zh-Hans'], '抑制 1 个单位，抽 1 张牌。');
assert.equal(temporaryDeluge.json.title?.['ja-JP'], mergedWeather.find(card => card.cardId === 'deluge')?.json.title?.['ja-JP'], 'variants inherit translated base-card names');
assert.ok(temporaryDeluge.imageUrl?.includes('kards-assets.kardsdecker.com/CardImgs/temporary_weathers/'));
for (const variant of mergedWeather.filter(card => card.cardId.startsWith('temp_'))) {
  assert.equal(variant.importId, '', 'temporary weather has no deck-code ID');
  assert.equal(variant.json.import_id, undefined);
  const base = mergedWeather.find(card => card.cardId === variant.cardId.replace(/^temp_/, '').replace(/_[12]$/, ''))!;
  assert.equal(variant.thumbUrl, base.thumbUrl, `${variant.cardId} reuses the original weather thumbnail`);
}
assert.ok(!findCardsByImportId(mergedWeather).has(''), 'ID-less weather cannot enter the deck-code index');
assert.equal(compareCardData(mergedWeather, structuredClone(mergedWeather)).length, 0, 'all ID-less weather records remain distinct in data comparison');
const changedTemporary = mergedWeather.map(card => card.cardId === 'temp_deluge_2' ? { ...card, json: { ...card.json, kredits: 3 } } : card);
assert.deepEqual(compareCardData(mergedWeather, changedTemporary).map(change => change.cardId), ['temp_deluge_2']);
const legacyTemporary = mergedWeather.map(card => card.cardId.startsWith('temp_') ? { ...card, importId: 'zz', json: { ...card.json, import_id: 'zz' } } : card);
assert.deepEqual(mergeWeatherCardRecords(legacyTemporary), mergedWeather, 'previously allocated temporary IDs are cleared before duplicate validation');
const baseWeather = mergedWeather.filter(card => ['blue_sky', 'gale', 'mist', 'cyclone', 'deluge', 'heatwave', 'jungle_fever', 'monsoon_rain', 'scorching_sun', 'thunderstorm', 'torrential_rain', 'tropical_storm'].includes(card.cardId));
assert.equal(baseWeather.length, 12);
for (const card of baseWeather) {
  const original = records.find(record => record.cardId === card.cardId)!;
  assert.equal(card.imageUrl, original.imageUrl, `${card.cardId} retains the source full-art address`);
  assert.equal(card.thumbUrl, original.thumbUrl, `${card.cardId} retains the source thumbnail address`);
}
assert.deepEqual(mergeWeatherCardRecords(mergedWeather), mergedWeather, 'supplement merging is idempotent');
const legacyWeather = mergedWeather.map(card => baseWeather.some(base => base.cardId === card.cardId) ? {
  ...card, imageUrl: card.imageUrl!.replace('www.kardsplayer.com', 'www.kards.com'), thumbUrl: card.thumbUrl!.replace('www.kardsplayer.com', 'www.kards.com'),
} : card);
assert.deepEqual(mergeWeatherCardRecords(legacyWeather), mergedWeather, 'existing snapshots with broken base-weather URLs repair on load');
const updatedWeather = { ...baseWeather[0], imageUrl: baseWeather[0].imageUrl!.replace('/v53/', '/v55/'), thumbUrl: baseWeather[0].thumbUrl!.replace('/v53/', '/v55/'), json: { ...baseWeather[0].json, kredits: 4 } };
const futureWeather = mergeWeatherCardRecords(mergedWeather.map(card => card.cardId === updatedWeather.cardId ? updatedWeather : card)).find(card => card.cardId === updatedWeather.cardId)!;
assert.equal(futureWeather.imageUrl, updatedWeather.imageUrl);
assert.equal(futureWeather.thumbUrl, updatedWeather.thumbUrl);
assert.equal(futureWeather.json.kredits, 4, 'future source updates remain authoritative for base weather');
const deluge = mergedWeather.find(card => card.cardId === 'deluge')!;
const newThumbnail = deluge.thumbUrl!.replace('/v53/', '/v55/');
const newWeather = mergeWeatherCardRecords(mergedWeather.map(card => card.cardId === 'deluge' ? { ...card, thumbUrl: newThumbnail } : card));
for (const id of ['deluge', 'temp_deluge_1', 'temp_deluge_2']) assert.equal(newWeather.find(card => card.cardId === id)!.thumbUrl, newThumbnail, 'variant thumbnail follows updated base data');
const legacyVariant = { ...temporaryDeluge, thumbUrl: temporaryDeluge.imageUrl };
assert.equal(mergeWeatherCardRecords(mergedWeather.map(card => card.cardId === legacyVariant.cardId ? legacyVariant : card)).find(card => card.cardId === legacyVariant.cardId)!.thumbUrl, deluge.thumbUrl, 'existing variant thumbnails repair when loading a saved snapshot');
const local = records.slice(0, 3);
const remote = structuredClone(local);
remote[0].json.kredits++;
remote[0].json.title['zh-Hans'] += '（测试改动）';
remote[0].reserved = !remote[0].reserved;
remote[2] = records[3];
const changes = compareCardData(local, remote);
assert.deepEqual(changes.map(change => change.kind).sort(), ['added', 'changed', 'removed']);
assert.deepEqual(changes.find(change => change.kind === 'changed')!.fields.map(field => field.field).sort(), ['kredits', 'reserved', 'title.zh-Hans']);
assert.equal(local.length, remote.length, 'same-count balance changes must still be found');
const duplicateFlag = structuredClone(local);
duplicateFlag[0].json.reserved = duplicateFlag[0].reserved;
duplicateFlag[0].id++;
assert.equal(compareCardData(local, duplicateFlag).length, 0, 'transport IDs and duplicate reserved flags are not gameplay changes');
const namedRecord = { ...local[0], json: { ...local[0].json, real_name: 'card_unit_transport_name' } };
assert.equal(normalizeCardRecord(namedRecord).json.real_name, undefined, 'real_name is accepted but stays outside runtime records');
assert.equal(namedRecord.json.real_name, 'card_unit_transport_name', 'normalization does not mutate the raw catalogue');
assert.equal(compareCardData(local, [namedRecord, ...local.slice(1)]).length, 0, 'real_name changes do not appear in the update preview');
assert.ok(mergedWeather.every(card => !('real_name' in card.json)), 'runtime catalogues do not retain real_name');
const reordered = local.map(card => ({ ...card, json: Object.fromEntries(Object.entries(card.json).reverse()) }));
assert.equal(compareCardData(local, reordered).length, 0);
assert.throws(() => validateCardRecords([]));
assert.throws(() => validateCardRecords([local[0], local[0]]));
assert.throws(() => normalizeCardRecord({ ...local[0], json: { title: { 'zh-Hans': 1 } } }));
assert.throws(() => normalizeCardRecord({ ...local[0], json: { kredits: '1' } }));
assert.throws(() => normalizeCardRecord({ ...local[0], json: { faction: {} } }));
assert.throws(() => normalizeCardRecord({ ...local[0], json: { attributes: [1] } }));

const payload = (cards = local, total = cards.length, hasNextPage = false) => ({ data: { cards: { edges: cards.map(node => ({ node })), pageInfo: { count: total, hasNextPage } } } });
assert.equal(parseCardDataPage(payload()).cards.length, 3);
assert.throws(() => parseCardDataPage({ errors: [{ message: 'Unavailable' }], ...payload() }), /Unavailable/);
assert.throws(() => parseCardDataPage(payload([], 0)));
assert.throws(() => parseCardDataPage({ data: { cards: {} } }));
let requested = false;
await fetchKardsplayerCardPage(100, (async (url, options) => {
  assert.equal(url, CARD_DATA_URL);
  const request = JSON.parse(String(options?.body));
  assert.deepEqual(request.variables, { language: 'zh', first: 100, offset: 100, showSpawnables: true, showExiles: false, showReserved: true });
  assert.ok(request.query.includes('imageUrl: image(language: $language)'));
  assert.ok(request.query.includes('thumbUrl: image(type: thumb, language: $language)'));
  requested = true;
  return new Response(JSON.stringify(payload()));
}) as typeof fetch);
assert.ok(requested);
const officialRecord = { ...local[0], id: 'gid://cards/opaque-id', imageUrl: '/images/card/v55/zh-Hans/official_card.avif', thumbUrl: '/images/card/v55/zh-Hans/thumb/official_card.avif' };
const officialPage = parseCardDataPage(payload([officialRecord], 1), 'kardscom');
assert.equal(officialPage.cards[0].imageUrl, 'https://www.kards.com/images/card/v55/zh-Hans/official_card.avif');
assert.equal(officialPage.cards[0].thumbUrl, 'https://www.kards.com/images/card/v55/zh-Hans/thumb/official_card.avif');
assert.equal(officialPage.cards[0].id, 0, 'opaque transport IDs do not discard valid catalogue cards');
await fetchKardsComCardPage(0, (async (url, options) => {
  assert.equal(url, KARDS_COM_DATA_URL);
  const request = JSON.parse(String(options?.body));
  assert.deepEqual(request.variables, { language: 'zh', first: 100, offset: 0, showSpawnables: true, showExiles: true, showReserved: true });
  assert.equal(options?.headers?.origin, 'https://www.kards.com');
  assert.ok(request.query.includes('thumbUrl: image(type: thumb, language: $language)'));
  return new Response(JSON.stringify(payload([officialRecord], 1)));
}) as typeof fetch);
const relocated = structuredClone(local);
relocated[0].imageUrl = relocated[0].imageUrl.replace('/v53/', '/v55/');
relocated[0].thumbUrl = relocated[0].thumbUrl.replace('/v53/', '/v55/');
assert.equal(compareCardData(local, relocated).length, 0, 'resource version changes do not appear as card-data differences');
const renamedImage = structuredClone(local);
renamedImage[0].imageUrl = renamedImage[0].imageUrl.replace('.avif', '.updated.avif');
assert.deepEqual(compareCardData(local, renamedImage)[0].fields.map(field => field.field), ['imageUrl'], 'image path changes beyond the resource version remain visible');
assert.equal(normalizeCardRecord({ ...local[0], imageUrl: new URL(local[0].imageUrl).pathname }).imageUrl, local[0].imageUrl);
for (const url of ['https://example.com/images/card/v53/zh-Hans/card.avif', '/images/card/unknown/card.avif', '']) {
  assert.throws(() => normalizeCardRecord({ ...local[0], imageUrl: url }), /卡图地址/);
}
const missingImage = structuredClone(local);
delete missingImage[0].imageUrl;
assert.throws(() => parseCardDataPage(payload(missingImage)), /图片地址/);
const missingStats = structuredClone(local);
delete missingStats[0].json.operationCost;
assert.throws(() => parseCardDataPage(payload(missingStats)), /行动费用/);
const oldSnapshot = local.map(({ imageUrl, thumbUrl, ...card }) => card);
assert.equal(validateCardRecords(oldSnapshot).length, 3, 'older applied/rollback data must remain readable');
assert.equal(compareCardData(oldSnapshot, local).length, 3, 'migration must preview the newly supplied URLs');
await assert.rejects(() => fetchKardsplayerCardPage(-1), /分页参数/);
await assert.rejects(() => fetchKardsplayerCardPage(1.5), /分页参数/);
await assert.rejects(() => fetchKardsplayerCardPage(0, (async () => new Response('offline', { status: 503 })) as typeof fetch), /503/);

const progress: number[] = [];
const complete = await collectCardData(async offset => ({ cards: offset === 0 ? local.slice(0, 2) : local.slice(2), total: 3, hasNextPage: offset === 0 }), completed => progress.push(completed), new AbortController().signal, 0);
assert.equal(complete.length, 3);
assert.deepEqual(progress, [2, 3]);
await assert.rejects(() => collectCardData(async () => ({ cards: local.slice(0, 2), total: 3, hasNextPage: false }), () => {}, new AbortController().signal, 0), /只获取到/);
await assert.rejects(() => collectCardData(async offset => ({ cards: offset === 0 ? local.slice(0, 2) : local.slice(2), total: offset === 0 ? 3 : 4, hasNextPage: offset === 0 }), () => {}, new AbortController().signal, 0), /过程中发生变化/);
await assert.rejects(() => collectCardData(async offset => ({ cards: offset === 0 ? local.slice(0, 2) : local.slice(0, 1), total: 3, hasNextPage: offset === 0 }), () => {}, new AbortController().signal, 0), /重复卡牌/);
const abort = new AbortController();
const interrupted = collectCardData(() => new Promise(() => {}), () => {}, abort.signal, 0);
abort.abort();
await assert.rejects(() => interrupted, error => error instanceof Error && error.name === 'AbortError');
console.log('Card-data sync tests passed: same-count edits, multilingual diff, additions/removals, Kardsplayer/KARDS requests, endpoint normalization, incomplete/duplicate/changed pagination and cancellation');
