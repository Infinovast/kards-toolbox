import { isVeteranCard, type KardsCardRecord } from '../types/card';
import { cardHasSubtype } from './cardSubtypes';
import { cardHasKeyword, cardKeywordItems, KEYWORD_FILTER_GROUPS } from './cardKeywords';
import cardStatusGroups from '../data/cardStatusGroups.json';
import { alternateCardArt } from './assetCatalog';
import { cardPinyinTerm, matchesCardPinyin } from './cardPinyin';

export interface CardFilters {
  query: string;
  factions: string[];
  cardType: string[];
  subtypes: string[];
  keywords: string[];
  keywordMode: 'or' | 'and' | 'not';
  keywordCount: 0 | 1 | 2 | 3;
  cost: string[];
  rarity: string[];
  expansion: string;
  status: string[];
  pool?: 'permanent' | 'rotation';
  alternateArtOnly?: boolean;
  historyCardIds?: ReadonlySet<string>;
}

export const EMPTY_CARD_FILTERS: CardFilters = { query: '', factions: [], cardType: [], subtypes: [], keywords: [], keywordMode: 'or', keywordCount: 0, cost: [], rarity: [], expansion: 'All', status: [] };

const abilityKeywordIds = new Set(KEYWORD_FILTER_GROUPS.filter(group => group.id === 'combat' || group.id === 'independent')
  .flatMap(group => group.keywords.map(keyword => keyword.id)));

export function selectCardFilterKeywords(previous: string[], selected: string[]) {
  if (selected.includes('none') && !previous.includes('none')) return selected.filter(keyword => !abilityKeywordIds.has(keyword));
  if (selected.some(keyword => abilityKeywordIds.has(keyword))) return selected.filter(keyword => keyword !== 'none');
  return selected;
}
export const CARD_SEARCH_HINT = '中文名忽略空格和符号；“.”匹配 1 个任意字符；x1404：部署/行动/攻击/防御，x104：部署/攻击/防御；属性中的“*”表示不限，两位及以上数值用方括号，如 x***[10]';

export function parseCardStatsQuery(query: string): (number | undefined)[] | null {
  const match = /^x((?:[\d*]|\[\d{2,}\]){3,4})$/i.exec(query.trim());
  return match ? match[1].match(/[\d*]|\[\d{2,}\]/g)!.map(value => value === '*' ? undefined : Number(value.replace(/[\[\]]/g, ''))) : null;
}

let lastSearchTerm = '';
let searchPattern: RegExp | null = null;
let nameSearchTerm = '';
let nameSearchPattern: RegExp | null = null;
let lastPinyinQuery = '';
let pinyinTerm = '';
const searchPatternFor = (term: string) => term.includes('.')
  ? new RegExp(term.split('.').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]'), 'u') : null;
const normalizeChineseName = (text: string) => text.replace(/[\s\p{P}\p{S}]/gu, '');

function matchesCardSearch(card: KardsCardRecord, query: string) {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return true;
  if (term.startsWith('py:')) {
    if (term !== lastPinyinQuery) {
      lastPinyinQuery = term;
      pinyinTerm = cardPinyinTerm(term.slice(3));
    }
    return matchesCardPinyin(card, pinyinTerm);
  }
  const statsQuery = parseCardStatsQuery(term);
  if (statsQuery) {
    if (!['infantry', 'artillery', 'tank', 'bomber', 'fighter'].includes(card.json.type || '')) return false;
    const stats = [card.json.kredits, ...(statsQuery.length === 4 ? [card.json.operationCost] : []), card.json.attack, card.json.defense];
    return statsQuery.every((value, index) => value === undefined || stats[index] === value);
  }
  if (term !== lastSearchTerm) {
    lastSearchTerm = term;
    searchPattern = searchPatternFor(term);
    // Keep dot wildcards while ignoring punctuation in Chinese localized names.
    nameSearchTerm = term.split('.').map(normalizeChineseName).join('.');
    nameSearchPattern = searchPatternFor(nameSearchTerm);
  }
  return [card.cardId, card.importId, ...Object.values(card.json.title || {}), ...Object.values(card.json.text || {}), ...Object.values(card.json.description || {})]
    .some(value => searchPattern ? searchPattern.test(value.toLocaleLowerCase()) : value.toLocaleLowerCase().includes(term))
    || !!nameSearchTerm && Object.entries(card.json.title || {}).some(([language, title]) => {
      if (!language.startsWith('zh')) return false;
      const normalized = normalizeChineseName(title.toLocaleLowerCase());
      return nameSearchPattern ? nameSearchPattern.test(normalized) : normalized.includes(nameSearchTerm);
    });
}

export function hasCardFilterConditions(filters: CardFilters) {
  return !!(filters.factions.length || filters.cardType.length || filters.subtypes.length || filters.keywords.length || filters.keywordCount
    || filters.cost.length || filters.rarity.length || filters.status.length || filters.pool || filters.expansion !== 'All' || filters.alternateArtOnly || filters.historyCardIds);
}

const removableCardFilterFields = ['cost', 'factions', 'cardType', 'rarity', 'subtypes', 'keywords', 'keywordCount', 'status', 'pool', 'expansion', 'alternateArtOnly', 'historyCardIds'] as const;
export type CardFilterField = typeof removableCardFilterFields[number];

export function cardFilterRemovals(filters: CardFilters) {
  return removableCardFilterFields.flatMap(field => {
    const current = filters[field];
    if (!current || current === EMPTY_CARD_FILTERS[field] || (Array.isArray(current) && !current.length)) return [];
    if (field === 'keywords' && filters.keywordMode !== 'or' && filters.keywords.length > 1) {
      return filters.keywords.map(value => ({ field, value, filters: { ...filters, keywords: filters.keywords.filter(keyword => keyword !== value) } }));
    }
    const value = Array.isArray(current) && current.length === 1 ? current[0]
      : typeof current === 'string' || typeof current === 'number' ? String(current) : undefined;
    return [{ field, value, filters: { ...filters, [field]: EMPTY_CARD_FILTERS[field] } }];
  });
}

const weatherCardIds = new Set(cardStatusGroups.weather);
const researchCardIds = new Set(cardStatusGroups.research);
const punishmentCardIds = new Set(cardStatusGroups.punishment);

export function isGeneratedCard(card: KardsCardRecord) {
  return isVeteranCard(card) || ['OnlySpawnable', 'Special'].includes(card.json.set || '');
}

export function isPermanentPoolCard(card: KardsCardRecord) {
  return !!card.json.permanent_pool && !isGeneratedCard(card);
}

function generatedCategory(card: KardsCardRecord) {
  if (card.json.attributes?.some(attribute => attribute.startsWith('VeteranOf:'))) return 'veteran';
  if (weatherCardIds.has(card.cardId)) return 'weather';
  if (researchCardIds.has(card.cardId)) return 'research';
  if (punishmentCardIds.has(card.cardId)) return 'punishment';
  return 'other';
}

function matchesStatus(card: KardsCardRecord, status: string) {
  if (status === 'All') return true;
  if (status === 'active') return !card.reserved && !isGeneratedCard(card);
  if (status === 'reserved') return !!card.reserved;
  if (status === 'permanent') return isPermanentPoolCard(card);
  if (status === 'rotation') return !card.json.permanent_pool && !isGeneratedCard(card);
  if (status === 'generated') return isGeneratedCard(card);
  return isGeneratedCard(card) && generatedCategory(card) === status;
}

export function matchesCardFilters(card: KardsCardRecord, filters: CardFilters) {
  return (!filters.alternateArtOnly || alternateCardArt(card.cardId).length > 0)
    && (!filters.historyCardIds || filters.historyCardIds.has(card.cardId))
    && matchesCardSearch(card, filters.query)
    && (!filters.factions.length || filters.factions.some(faction => [card.json.faction, card.json.exile]
      .some(nation => typeof nation === 'string' && faction.toLowerCase() === nation.trim().toLowerCase())))
    && (!filters.cardType.length || filters.cardType.includes(card.json.type || ''))
    && (!filters.subtypes.length || filters.subtypes.some(subtype => cardHasSubtype(card.cardId, subtype)))
    && (!filters.keywordCount || cardKeywordItems(card, 'zh-Hans').length === filters.keywordCount)
    && (!filters.keywords.length || (filters.keywordMode === 'and'
      ? filters.keywords.every(keyword => cardHasKeyword(card, keyword))
      : filters.keywordMode === 'not'
        ? !filters.keywords.some(keyword => cardHasKeyword(card, keyword))
        : filters.keywords.some(keyword => cardHasKeyword(card, keyword))))
    && (!filters.rarity.length || filters.rarity.includes(card.json.rarity || ''))
    && (!filters.cost.length || filters.cost.some(cost => cost === '7' ? (card.json.kredits ?? 0) >= 7 : String(card.json.kredits ?? 0) === cost))
    && (filters.expansion === 'All' || card.json.set === filters.expansion)
    && (!filters.pool || matchesStatus(card, filters.pool))
    && (!filters.status.length || filters.status.some(status => matchesStatus(card, status)));
}

export function isInBuilderPool(card: KardsCardRecord, mainNation: string, allyNation: string) {
  if (isGeneratedCard(card)) return false;
  const faction = card.json.faction?.toLocaleLowerCase();
  return faction === mainNation.toLocaleLowerCase()
    || (faction === allyNation.toLocaleLowerCase() && card.json.rarity !== 'Elite');
}
