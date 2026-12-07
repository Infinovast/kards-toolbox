import { useMemo, useRef } from 'react';
import { cardTitle, type KardsCardRecord } from '../types/card';
import { EMPTY_CARD_FILTERS, cardFilterRemovals, hasCardFilterConditions, matchesCardFilters, parseCardStatsQuery, type CardFilters } from './cardFilters';
import { cardPinyinTerm } from './cardPinyin';

function suggestSearch(pool: readonly KardsCardRecord[], filters: CardFilters) {
  const query = filters.query.trim();
  const stats = parseCardStatsQuery(`x${query}`);
  const numeric = !!stats;
  if (!numeric && (cardPinyinTerm(query).length < 2 || parseCardStatsQuery(query))) return null;
  const nextFilters = { ...filters, query: `${numeric ? 'x' : 'py:'}${query}` };
  const matches = pool.filter(card => matchesCardFilters(card, nextFilters));
  if (!matches.length) return null;
  const suggestion = { filters: nextFilters, count: matches.length };
  if (!numeric) return { ...suggestion, label: '拼音搜索', description: matches[0].json.title?.['zh-Hans'] || cardTitle(matches[0], 'zh-Hant') };
  const labels = stats.length === 4 ? ['费', '油', '攻', '防'] : ['费', '攻', '防'];
  const description = stats.flatMap((value, index) => value === undefined ? [] : [`${value}${labels[index]}`]).join(' ') || '全部单位';
  return { ...suggestion, label: '属性数值搜索', description };
}

function searchAlternatives(pool: readonly KardsCardRecord[], filters: CardFilters, defaults: CardFilters, count: number) {
  const query = filters.query.trim();
  const statusChanged = filters.status.length !== defaults.status.length || filters.status.some(status => !defaults.status.includes(status));
  const hasNonDefaultFilters = statusChanged || hasCardFilterConditions({ ...filters, status: [] });
  const suggestIncludingReserved = count === 0 && defaults.status.includes('active') && filters.status.includes('active');
  if (count > 3 || (count > 0 && !query) || (!hasNonDefaultFilters && !suggestIncludingReserved)) {
    return { queryOnly: null, filtersOnly: 0, removals: [] };
  }
  const queryFilters = { ...EMPTY_CARD_FILTERS, query };
  const queryMatches = query ? pool.filter(card => matchesCardFilters(card, queryFilters)) : pool;
  const queryOnlyCards = query && hasNonDefaultFilters ? new Set(queryMatches.filter(card => matchesCardFilters(card, defaults))) : null;
  const removals = count === 0 ? cardFilterRemovals(filters).map(removal => {
    const remainingFilters = { ...removal.filters, query: '' };
    const matches = queryMatches.filter(card => matchesCardFilters(card, remainingFilters));
    return {
      ...removal,
      count: matches.length,
      includeReserved: suggestIncludingReserved && removal.field === 'status',
      sameAsQueryOnly: queryOnlyCards?.size === matches.length && matches.every(card => queryOnlyCards.has(card)),
    };
  }).filter(removal => removal.count > 0).sort((a, b) => b.count - a.count) : [];
  const filtersOnly = { ...filters, query: '' };
  return {
    queryOnly: queryOnlyCards?.size && !removals.some(removal => removal.sameAsQueryOnly)
      ? { count: queryOnlyCards.size, filters: { ...defaults, query: filters.query } } : null,
    filtersOnly: query && hasNonDefaultFilters ? pool.filter(card => matchesCardFilters(card, filtersOnly)).length : 0,
    removals,
  };
}

/** The caller supplies its eligible pool, so relaxing a filter cannot expand that pool. */
export default function useCardSearch(pool: readonly KardsCardRecord[], filters: CardFilters, onChange: (filters: CardFilters) => void, defaults = EMPTY_CARD_FILTERS) {
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => pool.filter(card => matchesCardFilters(card, filters)), [pool, filters]);
  const suggestion = useMemo(() => suggestSearch(pool, filters), [pool, filters]);
  const alternatives = useMemo(() => searchAlternatives(pool, filters, defaults, matches.length), [pool, filters, defaults, matches.length]);
  function apply(filters: CardFilters) {
    onChange(filters);
    inputRef.current?.focus();
  }
  return { filters, onChange, matches, suggestion, alternatives, inputRef, apply };
}

export type CardSearch = ReturnType<typeof useCardSearch>;
