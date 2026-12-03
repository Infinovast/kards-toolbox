import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Search } from 'lucide-react';
import { findNewsMatch, newsSearchPattern } from '../lib/newsSearch';
import { handleSearchResultEnter, preventRepeatedSearchResultEnter } from '../lib/searchResultKeys';
import { loadNewsArticle, newsArticleText, newsTextRevision, subscribeNewsText, type NewsEntry } from '../lib/newsSource';
import { NewsLoading } from './NewsArticleView';
import SearchClearButton from './SearchClearButton';

function highlight(text: string, pattern: RegExp) {
  return text.split(new RegExp(`(${pattern.source})`, pattern.flags)).map((part, index) =>
    index % 2 ? <mark key={index}>{part}</mark> : part);
}

export default function NewsSearch({ entries, loadedEntries, searchingAll, onSearchingAllChange, onOpen }: {
  entries: NewsEntry[];
  loadedEntries: ReadonlySet<string>;
  searchingAll: boolean;
  onSearchingAllChange: (searching: boolean) => void;
  onOpen: (entry: NewsEntry) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const revision = useSyncExternalStore(subscribeNewsText, newsTextRevision);
  const pattern = useMemo(() => newsSearchPattern(query), [query]);
  const visible = open && !!pattern;
  const search = useMemo(() => {
    let remaining = 0;
    const matches = pattern && visible ? entries.flatMap(entry => {
      const article = newsArticleText(entry.id);
      if (!article) remaining++;
      if (!article && !loadedEntries.has(entry.id)) return [];
      const match = findNewsMatch(entry, article, pattern);
      return match ? [{ entry, ...match }] : [];
    }) : [];
    return { matches, remaining };
  }, [entries, loadedEntries, pattern, visible, revision]);

  useEffect(() => {
    if (!searchingAll) return;
    const request = new AbortController();
    async function searchArchive() {
      let failures = 0;
      for (const entry of entries) {
        if (request.signal.aborted) return;
        if (newsArticleText(entry.id)) continue;
        try {
          await loadNewsArticle(entry.id, request.signal);
        } catch {
          if (request.signal.aborted) return;
          failures++;
        }
        // Give the source a short pause between sequential article requests.
        if (!request.signal.aborted) await new Promise(resolve => setTimeout(resolve, 120));
      }
      if (request.signal.aborted) return;
      setFailed(failures);
      onSearchingAllChange(false);
    }
    void searchArchive();
    return () => request.abort();
  }, [entries, onSearchingAllChange, searchingAll]);

  function close() {
    setOpen(false);
    if (searchingAll) onSearchingAllChange(false);
  }

  return <div className="header-search news-search" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || !visible) return;
    event.preventDefault();
    input.current?.focus();
    close();
  }}>
    <Search aria-hidden="true" className="news-search-icon" />
    <input ref={input} className="glass-control" aria-label="搜索新闻" aria-keyshortcuts="/" aria-controls={visible ? resultsId : undefined}
      placeholder="搜索新闻..." value={query} onFocus={() => setOpen(true)} onKeyDown={handleSearchResultEnter} onChange={event => {
        setQuery(event.target.value);
        setOpen(true);
        if (!event.target.value.trim()) {
          setFailed(0);
          if (searchingAll) onSearchingAllChange(false);
        }
      }} />
    <SearchClearButton value={query} label="清除新闻搜索" onClear={() => { setQuery(''); setFailed(0); close(); }} />
    {visible && <div id={resultsId} className="news-search-popover" role="region" aria-label="新闻搜索结果">
      <div className="custom-select-heading news-search-heading">
        <button type="button" className="keyword-count-pill" aria-disabled={!search.remaining || searchingAll} onClick={() => {
          if (!search.remaining || searchingAll) return;
          setFailed(0);
          onSearchingAllChange(true);
        }}>搜索全部</button>
      </div>
      {search.matches.length > 0 && <ul className="custom-select-options news-search-results">
        {search.matches.map(({ entry, title, snippet }) => <li key={entry.id}>
          <button type="button" data-search-result className="custom-select-option news-search-result"
            onKeyDown={preventRepeatedSearchResultEnter} onClick={() => { close(); onOpen(entry); }}>
            <span className="custom-select-option-copy">
              <span>{highlight(title, pattern)}</span>
              <small>{highlight(snippet || '暂无正文节选', pattern)}</small>
            </span>
          </button>
        </li>)}
      </ul>}
      {searchingAll ? <NewsLoading label="正在搜索全部新闻" /> : <>
        {!search.matches.length && <p className="news-search-status" role="status">{search.remaining ? '已加载的新闻中没有匹配结果' : '没有匹配的新闻'}</p>}
        {failed > 0 && <p className="news-search-status" role="status">{failed.toLocaleString()} 篇正文加载失败，可再次搜索全部。</p>}
      </>}
    </div>}
  </div>;
}
