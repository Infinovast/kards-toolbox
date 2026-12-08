import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EMPTY_CARD_FILTERS, cardFilterRemovals, hasCardFilterConditions, isGeneratedCard, isInBuilderPool, matchesCardFilters, selectCardFilterKeywords } from './cardFilters';
import { mergeWeatherCardRecords } from './cardData';
import { CARD_SUBTYPES, cardSubtypeLabels } from './cardSubtypes';
import { CARD_KEYWORDS, CARD_TEXT_KEYWORDS, cardHasKeyword, cardKeywords } from './cardKeywords';
import { CARD_SORT_OPTIONS, sortCards } from './cardSort';
import { cardStatusLabel } from './cardDetails';
import { applyCardDetailFilter } from './cardDetailFilters';
import { DEFAULT_DECK_RULES, validateDeck } from './deckRules';
import type { KardsCardRecord } from '../types/card';
import { expansionLabel, expansionOptions } from '../components/CardFilterSelects';

const base: KardsCardRecord = { id: 1, cardId: 'card-a', importId: 'aa', reserved: false, json: {
  title: { 'zh-Hans': '测试步兵', 'en-EN': 'Test Infantry' }, description: { 'en-EN': 'Fallback rules' },
  faction: 'Germany', type: 'infantry', rarity: 'Standard', set: 'Base', kredits: 8,
} };
const changed = (json: Partial<KardsCardRecord['json']>, reserved = false) => ({ ...base, reserved, json: { ...base.json, ...json } });
assert.equal(expansionLabel('CallToArms', 'zh-Hans'), '战火号召');
assert.equal(expansionLabel('CallToArms', 'en-EN'), 'Call to Arms');
assert.deepEqual(expansionOptions(['CallToArms', 'Base'], 'zh-Hans').map(option => [option.value, option.label]), [
  ['All', '全部扩展'], ['Base', '基础'], ['CallToArms', '战火号召'],
]);
assert.ok(matchesCardFilters(changed({ set: 'CallToArms' }), { ...EMPTY_CARD_FILTERS, expansion: 'CallToArms' }));
assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, expansion: 'CallToArms' }));
for (const query of ['测试', 'INFANTRY', 'fallback', 'card-a', 'aa', '  步兵  ']) {
  assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, query }), query);
}
assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, query: 'not found' }));
const alternateArtOnly = { ...EMPTY_CARD_FILTERS, alternateArtOnly: true };
assert.ok(hasCardFilterConditions(alternateArtOnly));
assert.ok(!matchesCardFilters(base, alternateArtOnly));
const withAlternateArt = { ...base, cardId: 'fast_heinz' };
assert.ok(matchesCardFilters(withAlternateArt, alternateArtOnly));
assert.ok(!matchesCardFilters(withAlternateArt, { ...alternateArtOnly, query: 'not found' }));
const historyOnly = { ...EMPTY_CARD_FILTERS, historyCardIds: new Set([base.cardId]) };
assert.ok(hasCardFilterConditions(historyOnly));
assert.ok(matchesCardFilters(base, historyOnly));
assert.ok(!matchesCardFilters(withAlternateArt, historyOnly));
assert.ok(!matchesCardFilters(base, { ...historyOnly, query: 'not found' }));
assert.equal(cardFilterRemovals(historyOnly).find(item => item.field === 'historyCardIds')?.filters.historyCardIds, undefined);
for (const query of ['测.步兵', 'Te.t In.antry', 'card.a', 'fall.ack', '测..兵']) {
  assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, query }), `single-character wildcard: ${query}`);
}
for (const query of ['测.兵', '测试.步兵', 'Test.*Infantry']) {
  assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, query }), `only dot is a wildcard: ${query}`);
}
const punctuation = changed({ title: { 'zh-Hans': '甲[乙](丙)+丁?戊\\己^庚$辛|壬{癸}😀尾' } });
for (const query of ['甲.乙](丙)+丁?戊\\己^庚$辛|壬{癸}.尾', '}[.尾']) {
  assert.ok(matchesCardFilters(punctuation, { ...EMPTY_CARD_FILTERS, query }), `literal text or normalized Chinese name with dot: ${query}`);
}
const formattedName = changed({ title: { 'zh-Hans': '第 13 龙骑兵团 / OT-34（改）', 'zh-Hant': '第 13 龍騎兵團 / OT-34（改）', 'en-EN': '13th Dragoons / OT-34' } });
for (const query of ['第13', '第 13', '第-13', '第/13', '第—13', '龙骑兵团OT34', '龙骑兵团/OT-34', 'OT34改', '第13龙.兵团', '龍騎兵團OT34']) {
  assert.ok(matchesCardFilters(formattedName, { ...EMPTY_CARD_FILTERS, query }), `Chinese names ignore separators: ${query}`);
}
for (const query of ['第13.龙骑', '13thDragoons', 'not found', '---']) assert.ok(!matchesCardFilters(formattedName, { ...EMPTY_CARD_FILTERS, query }), `normalization stays within Chinese names: ${query}`);
const literalRules = changed({ title: { 'en-EN': 'Test Infantry' }, text: { 'zh-Hans': '测试步兵' } });
for (const query of ['[测试]', '测试|步兵', '测试-步兵', 'Test.*Infantry']) assert.ok(!matchesCardFilters(literalRules, { ...EMPTY_CARD_FILTERS, query }), 'rules and other languages keep literal punctuation');
const numericUnit = changed({ kredits: 1, operationCost: 4, attack: 0, defense: 4 });
for (const query of ['x1404', 'x104', ' X104 ']) assert.ok(matchesCardFilters(numericUnit, { ...EMPTY_CARD_FILTERS, query }), `unit stat search: ${query}`);
for (const query of ['x1044', 'x114', 'x140', 'x14040', 'x14', 'x1-4-0-4']) assert.ok(!matchesCardFilters(numericUnit, { ...EMPTY_CARD_FILTERS, query }), `stat fields keep exact positions: ${query}`);
assert.ok(matchesCardFilters(changed({ kredits: 1, operationCost: 9, attack: 0, defense: 4 }), { ...EMPTY_CARD_FILTERS, query: 'x104' }), 'three digits ignore operation cost');
for (const type of ['infantry', 'artillery', 'tank', 'bomber', 'fighter']) assert.ok(matchesCardFilters({ ...numericUnit, json: { ...numericUnit.json, type } }, { ...EMPTY_CARD_FILTERS, query: 'x1404' }));
for (const type of ['order', 'countermeasure', undefined]) assert.ok(!matchesCardFilters({ ...numericUnit, json: { ...numericUnit.json, type } }, { ...EMPTY_CARD_FILTERS, query: 'x1404' }), 'stat search only returns units');
for (const value of [10, -1, 1.5, undefined]) assert.ok(!matchesCardFilters(changed({ kredits: value, operationCost: 4, attack: 0, defense: 4 }), { ...EMPTY_CARD_FILTERS, query: 'x1404' }), 'each queried field must be a single digit');
for (const digits of ['104', '1404']) {
  for (let mask = 0; mask < 2 ** digits.length; mask++) {
    const pattern = [...digits].map((value, index) => mask & 2 ** index ? '*' : value).join('');
    const filters = { ...EMPTY_CARD_FILTERS, query: `x${pattern}` };
    assert.ok(matchesCardFilters(numericUnit, filters), `wildcards may replace any combination: ${filters.query}`);
    const attributes = digits.length === 4 ? ['kredits', 'operationCost', 'attack', 'defense'] : ['kredits', 'attack', 'defense'];
    attributes.forEach((attribute, index) => {
      assert.equal(matchesCardFilters(changed({ ...numericUnit.json, [attribute]: 9 }), filters), !!(mask & 2 ** index), `${filters.query}: ${attribute} matches only when unspecified`);
    });
  }
}
assert.ok(matchesCardFilters(changed({ kredits: 12, operationCost: undefined, attack: 0, defense: 10 }), { ...EMPTY_CARD_FILTERS, query: ' X**0* ' }), 'unspecified stats may be missing or multiple digits');
assert.ok(matchesCardFilters(changed({ defense: 10 }), { ...EMPTY_CARD_FILTERS, query: 'x***[10]' }), 'brackets keep a multi-digit stat in one position');
assert.ok(matchesCardFilters(changed({ kredits: 12, attack: 10, defense: 4 }), { ...EMPTY_CARD_FILTERS, query: 'x[12][10]4' }), 'three-position searches also support multi-digit stats');
assert.ok(!matchesCardFilters(changed({ defense: 12 }), { ...EMPTY_CARD_FILTERS, query: 'x***[10]' }), 'bracket values are exact');
for (const query of ['x**', 'x*****', 'x1?04', 'x***[10', 'x**[-1]', 'x**[1.5]']) assert.ok(!matchesCardFilters(numericUnit, { ...EMPTY_CARD_FILTERS, query }), `invalid stat search: ${query}`);
for (const type of ['order', 'countermeasure', undefined]) assert.ok(!matchesCardFilters({ ...numericUnit, json: { ...numericUnit.json, type } }, { ...EMPTY_CARD_FILTERS, query: 'x****' }), 'wildcards only match units');
assert.ok(!matchesCardFilters(numericUnit, { ...EMPTY_CARD_FILTERS, query: 'x*4**', factions: ['Japan'] }), 'wildcard searches compose with filters');
assert.ok(!matchesCardFilters(numericUnit, { ...EMPTY_CARD_FILTERS, query: 'x104', factions: ['Japan'] }), 'stat searches compose with existing filters');
assert.ok(matchesCardFilters(changed({ kredits: 0, operationCost: 0, attack: 0, defense: 0 }), { ...EMPTY_CARD_FILTERS, query: 'x0000' }), 'zero stats are retained');
const pinyinCard = changed({ title: { 'zh-Hans': '第 13 分工增援', 'zh-Hant': '隱蔽步兵' }, text: { 'zh-Hans': '部署：抽取一张牌' } });
for (const query of ['py:di13fengongzengyuan', 'PY:di 13 feng gong zen yuan', "py:fen'gong", 'py:ying bi bu bin', 'py:fg', 'py:FGZY', 'py:bb']) {
  assert.ok(matchesCardFilters(pinyinCard, { ...EMPTY_CARD_FILTERS, query }), `pinyin syllables and fuzzy finals: ${query}`);
}
for (const query of ['di13fengong', 'py:', 'py:13', 'py:fenong', 'py:chouqu', 'py:py:yin', 'py:f', 'py:fz', 'py:df']) {
  assert.ok(!matchesCardFilters(pinyinCard, { ...EMPTY_CARD_FILTERS, query }), `pinyin scope and boundaries: ${query}`);
}
const retroflexCard = changed({ title: { 'zh-Hans': '真诚胜利' } });
assert.ok(matchesCardFilters(retroflexCard, { ...EMPTY_CARD_FILTERS, query: 'py:zencensengli' }), 'initial and final variants can match together');
assert.ok(matchesCardFilters(retroflexCard, { ...EMPTY_CARD_FILTERS, query: 'py:zcs' }), 'retroflex syllables count as one first letter each');
const nonRetroflexCard = changed({ title: { 'zh-Hans': '增仓散队' } });
assert.ok(matchesCardFilters(nonRetroflexCard, { ...EMPTY_CARD_FILTERS, query: 'py:zhengchangshandui' }), 'retroflex variants match in both directions');
assert.ok(!matchesCardFilters(pinyinCard, { ...EMPTY_CARD_FILTERS, query: 'py:yǐnbì' }), 'queries use unaccented pinyin');
assert.ok(!matchesCardFilters(pinyinCard, { ...EMPTY_CARD_FILTERS, query: 'py:yinbi', factions: ['Japan'] }), 'pinyin composes with the active filters');

const blockedSearch = { ...EMPTY_CARD_FILTERS, query: '步兵', cost: ['7'], status: ['reserved'] };
const viableRemovals = cardFilterRemovals(blockedSearch).filter(removal => matchesCardFilters(base, removal.filters));
assert.deepEqual(viableRemovals.map(removal => [removal.field, removal.value]), [['status', 'reserved']]);
assert.equal(viableRemovals[0].filters.query, blockedSearch.query);
assert.deepEqual(viableRemovals[0].filters.cost, blockedSearch.cost);
const keywordRemovalOptions = cardFilterRemovals({ ...EMPTY_CARD_FILTERS, keywords: ['guard', 'blitz'], keywordMode: 'and' });
assert.deepEqual(keywordRemovalOptions.map(option => option.filters.keywords), [['blitz'], ['guard']]);
assert.deepEqual(cardFilterRemovals({ ...EMPTY_CARD_FILTERS, cost: ['1', '2'] }).map(option => option.filters.cost), [[]]);

assert.ok(matchesCardFilters(changed({ text: { 'zh-Hans': '首\n尾' } }), { ...EMPTY_CARD_FILTERS, query: '首.尾' }), 'dot also matches a newline');
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, query: 'test' }), 'plain search works after wildcard queries');
const translated = changed({ title: { ...base.json.title, 'ja-JP': '歩兵部隊', 'de-DE': 'Testeinheit' }, text: { 'zh-Hans': '部署：抽取一张牌' } });
for (const query of ['歩兵', 'testeinheit', '部署', 'fallback']) {
  assert.ok(matchesCardFilters(translated, { ...EMPTY_CARD_FILTERS, query }), `all retained title/text/description languages remain searchable: ${query}`);
}
for (const [key, value] of Object.entries({ cardType: ['infantry'], rarity: ['Standard'], cost: ['7'], expansion: 'Base', status: ['active'] })) {
  assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, [key]: value }), key);
}
for (const [key, value] of Object.entries({ cardType: ['tank'], rarity: ['Elite'], cost: ['6'], expansion: 'Other', status: ['reserved'] })) {
  assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, [key]: value }), key);
}
assert.ok(matchesCardFilters(changed({ kredits: 0 }), { ...EMPTY_CARD_FILTERS, cost: ['0'] }));
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, factions: ['Japan', 'GERMANY'], cardType: ['tank', 'infantry'], rarity: ['Elite', 'Standard'], cost: ['0', '7'] }), 'OR within each group, AND between groups');
assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, factions: ['Japan', 'Neutral'], cardType: ['infantry'] }));
assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, factions: ['Germany'], cost: ['0', '6'] }));
assert.ok(matchesCardFilters(changed({ faction: 'Neutral' }), { ...EMPTY_CARD_FILTERS, factions: ['Neutral', 'Japan'] }));
assert.ok(matchesCardFilters(changed({ kredits: 7 }), { ...EMPTY_CARD_FILTERS, cost: ['7'] }));
assert.ok(!matchesCardFilters(changed({ kredits: 6 }), { ...EMPTY_CARD_FILTERS, cost: ['0', '7'] }));

for (const value of [0, 6, 7, 12]) {
  const filters = applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, cost: ['1', '2'], query: '步兵', factions: ['Germany'] }, { field: 'cost', value });
  assert.deepEqual(filters.cost, [String(Math.min(7, value))], 'deployment details select the existing cost bucket');
  assert.equal(filters.query, '步兵');
  assert.deepEqual(filters.factions, ['Germany']);
  assert.ok(matchesCardFilters(changed({ kredits: value }), filters));
}
const sevenPlus = applyCardDetailFilter(EMPTY_CARD_FILTERS, { field: 'cost', value: 7 });
assert.ok(matchesCardFilters(changed({ kredits: 8 }), sevenPlus), 'deployment shortcut keeps the cost bar 7+ semantics');
for (const [field, query] of [['operationCost', 'x*0**'], ['attack', 'x**0*'], ['defense', 'x***0']] as const) {
  const filters = applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, query: '步兵', factions: ['Germany'], cost: ['1'] }, { field, value: 0 });
  assert.equal(filters.query, query, 'stat shortcuts use the visible search input');
  assert.deepEqual(filters.factions, ['Germany']);
  assert.deepEqual(filters.cost, ['1']);
  assert.deepEqual(cardFilterRemovals(filters).map(removal => removal.field), ['cost', 'factions'], 'stat searches have no separate filter marker');
  assert.ok(matchesCardFilters(changed({ kredits: 1, [field]: 0 }), filters));
  assert.ok(!matchesCardFilters(changed({ kredits: 1, [field]: undefined }), filters));
}
let combinedStats = applyCardDetailFilter(EMPTY_CARD_FILTERS, { field: 'operationCost', value: 4 });
combinedStats = applyCardDetailFilter(combinedStats, { field: 'defense', value: 12 });
const zeroAttack = applyCardDetailFilter(combinedStats, { field: 'attack', value: 0 });
assert.equal(zeroAttack.query, 'x*40[12]', 'stat shortcuts preserve other specified stats');
assert.ok(matchesCardFilters(changed({ kredits: 10, operationCost: 4, attack: 0, defense: 12 }), zeroAttack), 'each numeric field matches independently of the deployment cost');
assert.ok(!matchesCardFilters(changed({ operationCost: 4, attack: 1, defense: 12 }), zeroAttack));
assert.ok(!matchesCardFilters(changed({ operationCost: 3, attack: 0, defense: 12 }), zeroAttack));
assert.ok(!matchesCardFilters(changed({ operationCost: 4, attack: 0, defense: 11 }), zeroAttack));
for (const type of ['order', 'countermeasure']) {
  const nonUnit = changed({ type, kredits: 0, operationCost: 0, attack: 0, defense: 0 });
  for (const field of ['operationCost', 'attack', 'defense'] as const) {
    assert.ok(!matchesCardFilters(nonUnit, applyCardDetailFilter(EMPTY_CARD_FILTERS, { field, value: 0 })), `${type} metadata does not grant a unit-only ${field}`);
  }
  assert.ok(matchesCardFilters(nonUnit, applyCardDetailFilter(EMPTY_CARD_FILTERS, { field: 'cost', value: 0 })), `${type} retains its actual deployment cost`);
}
assert.equal(applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, query: 'x104' }, { field: 'operationCost', value: 2 }).query, 'x1204', 'three-position searches expand without shifting stats');
assert.equal(applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, query: 'x1*4' }, { field: 'attack', value: 12 }).query, 'x1*[12]4', 'multi-digit detail shortcuts preserve three-position search values');
assert.equal(applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, query: 'x1404' }, { field: 'attack', value: 2 }).query, 'x1424', 'a shortcut replaces the corresponding search position');

const activePermanent = applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, status: ['active', 'rotation'], rarity: ['Standard'] }, { field: 'pool', value: 'permanent' });
assert.deepEqual(activePermanent.status, ['active'], 'pool selection preserves service status and replaces legacy pool selections');
assert.deepEqual(activePermanent.rarity, ['Standard']);
assert.ok(matchesCardFilters(changed({ permanent_pool: true }), activePermanent));
assert.ok(!matchesCardFilters(changed({ permanent_pool: true }, true), activePermanent), 'pool and service status combine with AND');
assert.ok(!matchesCardFilters(changed({ permanent_pool: false }), activePermanent));
for (const pool of ['permanent', 'rotation'] as const) {
  const filters = { ...EMPTY_CARD_FILTERS, pool };
  assert.ok(hasCardFilterConditions(filters));
  assert.ok(!matchesCardFilters(changed({ permanent_pool: pool === 'permanent', set: 'OnlySpawnable' }), filters), 'both pool filters exclude generated cards');
  const removals = cardFilterRemovals(filters);
  assert.deepEqual(removals.map(removal => [removal.field, removal.value]), [['pool', pool]]);
  assert.equal(removals[0].filters.pool, undefined);
  assert.ok(!hasCardFilterConditions(removals[0].filters));
}
const reservedPermanent = applyCardDetailFilter(activePermanent, { field: 'status', value: 'reserved' });
assert.equal(reservedPermanent.pool, 'permanent', 'service status changes preserve the independent pool filter');
assert.ok(matchesCardFilters(changed({ permanent_pool: true }, true), reservedPermanent));
assert.ok(!matchesCardFilters(changed({ permanent_pool: false }, true), reservedPermanent));
assert.deepEqual(applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, cardType: ['tank', 'infantry'] }, { field: 'cardType', value: 'order' }).cardType, ['order'], 'detail selections replace their own multi-selection');
assert.equal(applyCardDetailFilter({ ...EMPTY_CARD_FILTERS, expansion: 'Base' }, { field: 'expansion', value: 'Homefront' }).expansion, 'Homefront');

assert.ok(matchesCardFilters(changed({}, true), { ...EMPTY_CARD_FILTERS, status: ['reserved'] }));
assert.ok(!matchesCardFilters(changed({}, true), { ...EMPTY_CARD_FILTERS, status: ['active'] }));
assert.ok(matchesCardFilters(changed({ set: 'OnlySpawnable' }), { ...EMPTY_CARD_FILTERS, status: ['generated'] }));
assert.ok(matchesCardFilters(changed({ permanent_pool: true }), { ...EMPTY_CARD_FILTERS, status: ['permanent'] }));
assert.ok(!matchesCardFilters(changed({ permanent_pool: false }), { ...EMPTY_CARD_FILTERS, status: ['permanent'] }));
assert.ok(!matchesCardFilters(changed({ permanent_pool: true, set: 'OnlySpawnable' }), { ...EMPTY_CARD_FILTERS, status: ['permanent'] }));
assert.ok(matchesCardFilters(changed({ permanent_pool: false }), { ...EMPTY_CARD_FILTERS, status: ['rotation'] }));
assert.ok(!matchesCardFilters(changed({ permanent_pool: true }), { ...EMPTY_CARD_FILTERS, status: ['rotation'] }));
assert.ok(!matchesCardFilters(changed({ permanent_pool: false, set: 'OnlySpawnable' }), { ...EMPTY_CARD_FILTERS, status: ['rotation'] }));
assert.equal(cardStatusLabel(base), '现役');
assert.equal(cardStatusLabel(changed({}, true)), '预备卡');
assert.equal(cardStatusLabel(changed({ attributes: ['BecomesVeteran:vet'] })), '现役');
assert.equal(cardStatusLabel(changed({ attributes: ['VeteranOf:base'], set: 'Special' })), '现役，老兵形态');
assert.equal(cardStatusLabel(changed({ set: 'OnlySpawnable' })), '现役，衍生卡');
assert.equal(cardStatusLabel(changed({ set: 'OnlySpawnable' }, true)), '预备卡，衍生卡');
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, status: ['active', 'reserved'] }), 'status selections combine with OR');
assert.ok(isInBuilderPool(changed({ rarity: 'Elite' }), 'Germany', 'Soviet'), 'main-country elites remain visible');
assert.ok(isInBuilderPool(changed({ faction: 'Soviet' }), 'Germany', 'Soviet'));
assert.ok(!isInBuilderPool(changed({ faction: 'Soviet', rarity: 'Elite' }), 'Germany', 'Soviet'));
assert.ok(!isInBuilderPool(changed({ faction: 'Neutral' }), 'Germany', 'Soviet'));
assert.ok(!isInBuilderPool(changed({ faction: 'Japan' }), 'Germany', 'Soviet'));
assert.ok(isInBuilderPool(changed({ faction: 'Anzac' }), 'Germany', 'ANZAC'));
assert.ok(isInBuilderPool(changed({ rarity: 'Elite' }), 'Germany', 'Germany'), 'same-country decks retain their main-country elites');
assert.ok(isInBuilderPool(changed({ rarity: 'Special', set: 'Base' }), 'Germany', 'Soviet'), 'Special rarity is not the generated Special set');
for (const set of ['OnlySpawnable', 'Special']) assert.ok(!isInBuilderPool(changed({ set }), 'Germany', 'Soviet'));

const cards: KardsCardRecord[] = JSON.parse(readFileSync('public/data/cards.json', 'utf8')).cards;
const exileNations: Record<string, string> = {
  orp_orze: 'Britain', agency_africa: 'Britain', battle_mk_i_pl: 'Britain', lysander_pl: 'Britain',
  devils_brigade: 'Britain', hurricane_pl: 'Britain', m_s_406: 'Poland', orp_byskawica: 'Britain',
  '2nd_infantry_regiment': 'Soviet', il2m_pl: 'Soviet', m4_sherman_pl: 'USA', t34_76_pl: 'Soviet',
  yak_9_pl: 'Soviet', m4_firefly_pl: 'USA', '1st_grenadier_regiment': 'France', spitfire_mk_v_pl: 'Britain',
  '7th_infantry_regiment': 'Soviet',
};
assert.equal(cards.filter(card => card.json.exile).length, Object.keys(exileNations).length);
for (const [cardId, nation] of Object.entries(exileNations)) {
  const card = cards.find(card => card.cardId === cardId)!;
  assert.ok(card, `${cardId} exists in bundled data`);
  assert.equal(card.json.exile, nation, `${cardId} has the expected exile nation`);
  for (const faction of [card.json.faction!, nation, nation.toLowerCase()]) {
    assert.ok(matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, factions: [faction] }), `${cardId} matches ${faction}`);
  }
  assert.ok(matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, factions: ['Germany', nation], keywords: ['exile'], cardType: [card.json.type!] }), 'exile nations compose with OR within nations and AND across filters');
  assert.ok(!matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, factions: ['Germany', 'Japan'] }), 'unrelated nations do not match');
  assert.ok(!matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, factions: [nation], cost: ['99'] }), 'exile nationality does not bypass other filters');
}
for (const exile of [undefined, null, false, 1, {}, []]) {
  assert.ok(!matchesCardFilters(changed({ exile }), { ...EMPTY_CARD_FILTERS, factions: ['Britain'] }), 'absent or non-string exile metadata does not grant nationality');
}
assert.ok(matchesCardFilters(changed({ exile: ' britain ' }), { ...EMPTY_CARD_FILTERS, factions: ['BRITAIN'] }));
for (const id of ['1st_signal_regiment', '158_nachschub']) {
  const card = cards.find(card => card.cardId === id)!;
  assert.ok(card, `${id} exists in bundled data`);
  for (const query of ['x104', 'x1404']) assert.ok(matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, query }), `${query} finds ${id}`);
}
assert.ok(matchesCardFilters(cards.find(card => card.cardId === '13e_dragons')!, { ...EMPTY_CARD_FILTERS, query: '第13' }));
const weatherCards: KardsCardRecord[] = JSON.parse(readFileSync('src/data/weatherCards.json', 'utf8'));
assert.equal(weatherCards.length, 30);
assert.ok(weatherCards.every(card => matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, status: ['weather'] })));
const mergedCatalog = mergeWeatherCardRecords(cards);
assert.deepEqual(mergedCatalog.filter(card => matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, keywords: ['control'] })).map(card => card.cardId).sort(),
  ['confusion', '39th_rifle_regiment', 'partisans', 'minority_recruits'].sort(), 'Control returns exactly the four cards whose descriptions contain 控制 1 个');
assert.equal(mergedCatalog.filter(card => matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, status: ['permanent'] })).length, 410);
const generatedCatalog = mergedCatalog.filter(isGeneratedCard);
assert.equal(generatedCatalog.length, 151);
for (const card of mergedCatalog.filter(card => card.json.attributes?.some(attribute => attribute.startsWith('VeteranOf:')))) {
  assert.ok(matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, expansion: card.json.set!, status: ['veteran'] }), 'veterans match their inherited expansion and generated category');
  assert.equal(matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, status: ['reserved'] }), !!card.reserved, 'reserved veterans appear in the reserve filter');
  assert.equal(cardStatusLabel(card), card.reserved ? '预备卡，老兵形态' : '现役，老兵形态');
  assert.ok(!matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, status: ['active'] }));
  assert.ok(!isInBuilderPool(card, card.json.faction!, card.json.faction!), 'normalizing the set must not make veteran forms constructible');
  assert.ok(validateDeck(new Map([[card.importId, 1]]), new Map([[card.importId, card]]), 'Germany', 'Britain', DEFAULT_DECK_RULES.standard).some(warning => warning.includes('是衍生卡')), 'standard validation still rejects normalized veteran forms');
}
for (const [status, expected] of [['veteran', 44], ['weather', 30], ['research', 30], ['punishment', 12], ['other', 35]] as const) {
  assert.equal(generatedCatalog.filter(card => matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, status: [status] })).length, expected, `${status} status grouping`);
}
const kamikaze = cards.find(card => card.cardId === 'kamikaze')!;
assert.ok(matchesCardFilters(kamikaze, { ...EMPTY_CARD_FILTERS, status: ['other'] }));
assert.ok(!matchesCardFilters(kamikaze, { ...EMPTY_CARD_FILTERS, status: ['research'] }), 'research status is based on explicit generation data, not loose card names');
const ot34 = cards.find(card => card.cardId === 'ot34')!;
assert.equal(CARD_SUBTYPES.length, 5);
const subtypeCardIds = CARD_SUBTYPES.flatMap(subtype => subtype.cardIds);
assert.equal(subtypeCardIds.length, 59);
assert.equal(new Set(subtypeCardIds).size, subtypeCardIds.length, 'a card belongs to at most one listed subtype');
const knownCardIds = new Set(cards.map(card => card.cardId));
assert.deepEqual(subtypeCardIds.filter(cardId => !knownCardIds.has(cardId)), [], 'every subtype entry maps to a catalog card');
assert.deepEqual(cardSubtypeLabels('ot34'), ['T-34']);
assert.deepEqual(cardSubtypeLabels('ot34', 'en-EN'), ['T-34']);
assert.ok(matchesCardFilters(ot34, { ...EMPTY_CARD_FILTERS, subtypes: ['t-34'] }));
assert.ok(!matchesCardFilters(ot34, { ...EMPTY_CARD_FILTERS, subtypes: ['spitfire'] }));
assert.ok(matchesCardFilters(ot34, { ...EMPTY_CARD_FILTERS, subtypes: ['spitfire', 't-34'] }), 'subtype selections combine with OR');
assert.ok(!matchesCardFilters(ot34, { ...EMPTY_CARD_FILTERS, subtypes: ['t-34'], cardType: ['infantry'] }), 'subtype and type filters combine with AND');
for (const card of cards.filter(card => isInBuilderPool(card, 'Japan', 'Germany'))) {
  assert.ok(['Japan', 'Germany'].includes(card.json.faction!));
  assert.ok(card.json.faction === 'Japan' || card.json.rarity !== 'Elite');
  assert.ok(!['OnlySpawnable', 'Special'].includes(card.json.set!));
}
// Keyword groups use OR; other filters still use AND. Metadata is not an ability.
const withKeywords = changed({ attributes: ['shock', 'bond', 'heavyArmor2', 'intel3', 'covert', 'VeteranOf:original', 'OnlySpawnable'] });
assert.deepEqual(cardKeywords(withKeywords, 'zh-Hans'), ['老兵', '协力', '冲击', '重甲 2', '情报 3', '隐蔽']);
assert.deepEqual(cardKeywords(withKeywords, 'en-EN'), ['Veteran', 'Bond', 'Shock', 'Heavy Armor 2', 'Intel 3', 'Covert']);
assert.ok(matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywords: ['ambush', 'covert'] }));
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywords: ['ambush', 'guard'] }));
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywords: ['covert'], cardType: ['tank'] }));
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, keywords: ['none'] }));
assert.ok(matchesCardFilters(changed({ attributes: ['OnlySpawnable'] }), { ...EMPTY_CARD_FILTERS, keywords: ['none'] }));
assert.ok(matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywords: ['none', 'shock'] }));
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywords: ['none'] }));
assert.ok(matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordMode: 'and', keywords: ['shock', 'covert', 'heavyArmor'] }));
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordMode: 'and', keywords: ['shock', 'guard'] }));
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordMode: 'and', keywords: ['none', 'shock'] }));
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, keywordMode: 'and', keywords: ['none'] }));
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, keywordMode: 'and' }), 'an empty keyword selection never restricts cards');
assert.ok(matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordMode: 'not', keywords: ['guard', 'ambush'] }));
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordMode: 'not', keywords: ['guard', 'shock'] }), 'NOT excludes a card if any selected keyword matches');
assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, keywordMode: 'not', keywords: ['none'] }));
assert.ok(matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, keywordMode: 'not' }), 'NOT with no keywords leaves the pool unchanged');
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordMode: 'not', keywords: ['guard'], cardType: ['tank'] }), 'NOT still combines with other filters using AND');
assert.ok(!hasCardFilterConditions({ ...EMPTY_CARD_FILTERS, query: 'search', keywordMode: 'and' }), 'text and an unused keyword mode are not restrictive filters');
for (const condition of [{ factions: ['Germany'] }, { cardType: ['tank'] }, { subtypes: ['t-34'] }, { keywords: ['guard'] }, { keywordCount: 2 as const }, { cost: ['2'] }, { rarity: ['Elite'] }, { expansion: 'Base' }, { status: ['weather'] }]) {
  assert.ok(hasCardFilterConditions({ ...EMPTY_CARD_FILTERS, ...condition }), JSON.stringify(condition));
}
for (const attribute of ['VeteranOf:base', 'BecomesVeteran:vet']) {
  assert.ok(cardHasKeyword(changed({ attributes: [attribute] }), 'veteran'));
  assert.deepEqual(cardKeywords(changed({ attributes: [attribute] }), 'zh-Hans'), attribute.startsWith('VeteranOf:') ? ['老兵'] : []);
}
assert.deepEqual(cardKeywords(changed({ attributes: ['guard', 'BecomesVeteran:vet', 'shock'] }), 'zh-Hans'), ['守护', '冲击'], 'veteran potential stays filterable but is not a displayed keyword');
assert.deepEqual(cardKeywords(changed({ attributes: ['blitz', 'BecomesVeteran:vet', 'VeteranOf:base', 'guard'] }), 'zh-Hans'), ['老兵', '闪击', '守护'], 'use manifest display order and deduplicate semantic keywords');
assert.ok(cardHasKeyword(changed({ exile: 'Britain' }), 'exile'), 'official exile metadata participates in keyword filtering');
assert.ok(!cardHasKeyword(changed({ exile: 'Britain' }), 'none'));
assert.deepEqual(cardKeywords(changed({ attributes: ['futureAbility'] }), 'zh-Hans'), [], 'keywords without a configured order stay hidden');
assert.equal(CARD_KEYWORDS.length, 16);
assert.equal(EMPTY_CARD_FILTERS.keywordMode, 'or');
assert.equal(EMPTY_CARD_FILTERS.keywordCount, 0);
assert.deepEqual(selectCardFilterKeywords(['guard', 'veteran', 'deployment', 'pin'], ['guard', 'veteran', 'deployment', 'pin', 'none']), ['deployment', 'pin', 'none']);
assert.deepEqual(selectCardFilterKeywords(['none', 'pin'], ['none', 'pin', 'guard']), ['pin', 'guard'], 'selecting an ability clears No keywords');
assert.deepEqual(selectCardFilterKeywords(['none'], ['none', 'deployment']), ['none', 'deployment'], 'extended and special selections can coexist with No keywords');
assert.deepEqual(selectCardFilterKeywords(['none', 'guard'], []), [], 'clearing selections stays empty');
for (const keywordCount of [1, 2, 3] as const) {
  const counted = changed({ attributes: ['guard', 'blitz', 'heavyArmor2'].slice(0, keywordCount) });
  assert.ok(matchesCardFilters(counted, { ...EMPTY_CARD_FILTERS, keywordCount }));
  assert.ok(!matchesCardFilters(base, { ...EMPTY_CARD_FILTERS, keywordCount }));
  assert.ok(!matchesCardFilters(counted, { ...EMPTY_CARD_FILTERS, keywordCount, keywords: ['ambush'] }), 'keyword count combines with keyword selections');
}
assert.ok(matchesCardFilters(changed({ attributes: ['guard', 'guard', 'BecomesVeteran:vet', 'OnlySpawnable'] }), { ...EMPTY_CARD_FILTERS, keywordCount: 1 }), 'counts match the deduplicated detail row and ignore metadata');
assert.ok(matchesCardFilters(changed({ attributes: ['guard', 'pincer', 'futureAbility'] }), { ...EMPTY_CARD_FILTERS, keywordCount: 1 }), 'keywords without order values do not count');
assert.ok(matchesCardFilters(changed({ exile: 'Britain', attributes: ['guard'] }), { ...EMPTY_CARD_FILTERS, keywordCount: 2 }), 'separate exile metadata is a displayed keyword');
assert.ok(matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordCount: 0 }), 'unlimited includes cards with more than three keywords');
assert.ok(!matchesCardFilters(withKeywords, { ...EMPTY_CARD_FILTERS, keywordCount: 3 }), 'three means exactly three');
assert.ok(matchesCardFilters(changed({ attributes: ['guard', 'blitz'] }), { ...EMPTY_CARD_FILTERS, keywordCount: 2, keywordMode: 'not', keywords: ['ambush'] }), 'count and NOT both apply');
for (const card of cards) {
  const keywords = cardKeywords(card, 'zh-Hans');
  assert.ok(keywords.every(keyword => !/^[a-z]|VeteranOf:|BecomesVeteran:|OnlySpawnable/.test(keyword)), `every catalog attribute is translated: ${card.cardId}`);
}
assert.deepEqual([...('被收缴，战斗机，战斗，情报X，重甲2，隐蔽，协力'.matchAll(CARD_TEXT_KEYWORDS))].map(match => match[0]), ['被收缴', '战斗', '情报X', '重甲2', '隐蔽', '协力']);

// Primary direction changes independently of the fixed cost/type tie-breaks.
const orderedTypes = ['infantry', 'artillery', 'tank', 'bomber', 'fighter', 'order', 'countermeasure'];
const sortable = orderedTypes.map((type, index) => ({ ...changed({ type, kredits: 2, attack: 3 }), cardId: String(index) }));
const reversed = [...sortable].reverse();
assert.deepEqual(sortCards(reversed).map(card => card.json.type), orderedTypes);
assert.deepEqual(sortCards(reversed, 'attack', 'desc').map(card => card.json.type), orderedTypes);
assert.deepEqual(reversed.map(card => card.json.type), [...orderedTypes].reverse(), 'sorting does not mutate the source catalogue');
assert.equal(CARD_SORT_OPTIONS.length, 6);
for (const key of ['kredits', 'operationCost', 'attack', 'defense'] as const) {
  const low = changed({ [key]: 1 }), high = changed({ [key]: 3 }), missing = changed({ [key]: undefined });
  assert.deepEqual(sortCards([high, missing, low], key), [low, high, missing], key);
  assert.deepEqual(sortCards([low, missing, high], key, 'desc'), [high, low, missing], `${key} descending`);
}
const cheapOrder = changed({ type: 'order', kredits: 1, attack: 3 });
assert.equal(sortCards([sortable[0], cheapOrder], 'attack', 'desc')[0], cheapOrder, 'cost breaks ties before type');
const alpha = changed({ title: { 'zh-Hans': '阿尔法', 'en-EN': 'Alpha' } });
const zulu = changed({ title: { 'zh-Hans': '祖鲁', 'en-EN': 'zulu' } });
for (const key of ['nameZh', 'nameEn'] as const) {
  assert.deepEqual(sortCards([zulu, alpha], key), [alpha, zulu]);
  assert.deepEqual(sortCards([alpha, zulu], key, 'desc'), [zulu, alpha]);
}
const weather = mergedCatalog.filter(card => matchesCardFilters(card, { ...EMPTY_CARD_FILTERS, status: ['weather'] }));
// Deliberately put forms ahead of their originals and interleave all nine families.
const shuffledWeather = [...weather].reverse();
for (const key of CARD_SORT_OPTIONS.map(option => option.value)) for (const direction of ['asc', 'desc'] as const) {
  const ids = sortCards(shuffledWeather, key, direction).map(card => card.cardId);
  for (const variant of weather.filter(card => card.cardId.endsWith('_1'))) {
    const baseId = variant.cardId.slice(5, -2);
    const start = ids.indexOf(baseId);
    assert.deepEqual(ids.slice(start, start + 3), [baseId, `temp_${baseId}_1`, `temp_${baseId}_2`], `${key} ${direction}: weather forms stay together and in order`);
  }
}
const delugeFamily = weather.filter(card => ['deluge', 'temp_deluge_1', 'temp_deluge_2'].includes(card.cardId));
const unrelatedOrder = { ...delugeFamily[0], cardId: 'unrelated', importId: 'ZZ' };
const [delugeBase, delugeOne, delugeTwo] = ['deluge', 'temp_deluge_1', 'temp_deluge_2'].map(id => delugeFamily.find(card => card.cardId === id)!);
assert.deepEqual(sortCards([delugeBase, unrelatedOrder, delugeTwo, delugeOne]).map(card => card.cardId), ['deluge', 'temp_deluge_1', 'temp_deluge_2', 'unrelated'], 'an unrelated card with the same cost and type cannot split a weather family');
assert.deepEqual(sortCards([delugeTwo, unrelatedOrder, delugeOne]).map(card => card.cardId), ['temp_deluge_1', 'temp_deluge_2', 'unrelated'], 'filtered-out originals still allow forms to group');
console.log('Shared card filters and builder country pool tests passed');
