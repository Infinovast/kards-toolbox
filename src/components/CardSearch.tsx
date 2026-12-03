import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { CARD_SEARCH_HINT } from '../lib/cardFilters';
import { handleSearchResultEnter, preventRepeatedSearchResultEnter } from '../lib/searchResultKeys';
import type { CardSearch } from '../lib/useCardSearch';
import useSearchContentWidth from '../lib/useSearchContentWidth';
import { cardFilterRemovalLabel } from './CardFilterSelects';
import SearchClearButton from './SearchClearButton';

export function CardSearchInput({ search, builder = false, autoFocus = false }: {
  search: CardSearch;
  builder?: boolean;
  autoFocus?: boolean;
}) {
  const { filters, onChange, suggestion, inputRef, apply } = search;
  const { searchRef, measureRef } = useSearchContentWidth(builder ? 66 : 74);
  const suggestionButton = useRef<HTMLButtonElement>(null);
  const [dismissedSuggestion, setDismissedSuggestion] = useState<CardSearch['suggestion']>(null);
  const visibleSuggestion = suggestion === dismissedSuggestion ? null : suggestion;
  const placeholder = builder ? '搜索' : '名称、描述、词条...';
  const clearQuery = () => onChange({ ...filters, query: '' });

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus, inputRef]);

  return <div ref={searchRef} className={`${builder ? 'builder-search' : 'library-search'} relative`} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && event.repeat) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && visibleSuggestion) {
      event.preventDefault();
      setDismissedSuggestion(visibleSuggestion);
      inputRef.current?.focus();
    } else if (event.key === 'Escape' && builder && event.target === inputRef.current && filters.query) {
      event.preventDefault();
      clearQuery();
    } else if (event.key === 'ArrowDown' && visibleSuggestion && event.target === inputRef.current) {
      event.preventDefault();
      suggestionButton.current?.focus();
    } else if (event.key === 'ArrowUp' && event.target === suggestionButton.current) {
      event.preventDefault();
      inputRef.current?.focus();
    }
  }}>
    <span ref={measureRef} aria-hidden="true" className="library-search-measure">{filters.query || placeholder}</span>
    <Search aria-hidden="true" className={`pointer-events-none absolute ${builder ? 'left-2' : 'left-3'} top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-kards-text-muted`} />
    <input ref={inputRef} title={`${CARD_SEARCH_HINT}；支持拼音和首字母，按 ↓ 选择`} aria-label={builder ? '构筑搜索卡牌' : '搜索卡牌'}
      aria-keyshortcuts="/" value={filters.query} placeholder={placeholder}
      className={`w-full rounded border border-kards-border bg-kards-input-bg py-2 pr-9 text-sm text-kards-text outline-none focus:border-kards-gold ${builder ? 'pl-7' : 'pl-9'}`}
      onChange={event => onChange({ ...filters, query: event.target.value })} onKeyDown={event => {
        if (handleSearchResultEnter(event)) return;
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        event.currentTarget.closest('section')?.querySelector<HTMLButtonElement>('[data-card-search-results] button:not(:disabled)')?.focus();
      }} />
    <SearchClearButton label={builder ? '清除构筑搜索' : '清除卡牌搜索'} value={filters.query} onClear={clearQuery} />
    {visibleSuggestion && <div className="library-search-suggestion">
      <button ref={suggestionButton} type="button" data-search-result className="custom-select-option text-left"
        onKeyDown={preventRepeatedSearchResultEnter} onClick={() => apply(visibleSuggestion.filters)}>
        <span className="custom-select-option-copy">
          <span>{visibleSuggestion.label}找到了<strong>{visibleSuggestion.count.toLocaleString()}</strong>个结果</span>
          <small className="truncate">{visibleSuggestion.description}</small>
        </span>
        <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-kards-text-muted" />
      </button>
    </div>}
  </div>;
}

export function CardSearchFeedback({ search, hasItems = search.matches.length > 0 }: { search: CardSearch; hasItems?: boolean }) {
  const { filters, matches, alternatives, apply } = search;
  if (hasItems && (matches.length > 3 || !filters.query.trim())) return null;
  const { queryOnly, filtersOnly, removals } = alternatives;

  return <div className={`library-empty-results text-kards-text-muted${hasItems ? ' has-results' : ''}`}>
    <div role="status" className="library-empty-content glass-panel">
      <h2 className="library-empty-title">{matches.length ? '当前条件下搜索与筛选结果较少' : '当前条件下搜索与筛选无结果'}</h2>
      {removals.map(({ field, value, filters, count, includeReserved }) => <button key={`${field}:${value ?? ''}`} type="button" className="library-global-search" onClick={() => apply(filters)}>
        <span>{includeReserved ? '选择「含预备」后' : `移除「${cardFilterRemovalLabel(field, value)}」后`}有 <strong>{count.toLocaleString()}</strong> 张</span>
        <ArrowRight aria-hidden="true" />
      </button>)}
      {queryOnly && <button type="button" className="library-global-search" onClick={() => apply(queryOnly.filters)}>
        <span>单独搜索找到了 <strong>{queryOnly.count.toLocaleString()}</strong> 个结果</span>
        <ArrowRight aria-hidden="true" />
      </button>}
      {filtersOnly > 0 && <button type="button" className="library-global-search" onClick={() => apply({ ...filters, query: '' })}>
        <span>移除搜索词后有 <strong>{filtersOnly.toLocaleString()}</strong> 张</span>
        <ArrowRight aria-hidden="true" />
      </button>}
    </div>
  </div>;
}
