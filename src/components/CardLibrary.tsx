import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search, Trash2, X } from 'lucide-react';
import { CardFace } from './CardFace';
import { alternateCardArt, SET_ICONS } from '../lib/assetCatalog';
import { CardDetailArt } from './CardDetailArt';
import CardNationality from './CardNationality';
import { startImageDownload, useImageDownload } from '../lib/imageDownloads';
import { useDismissiblePanel } from '../lib/dialogKeyboard';
import { CARD_SEARCH_HINT, EMPTY_CARD_FILTERS, hasCardFilterConditions, isGeneratedCard, matchesCardFilters, type CardFilters } from '../lib/cardFilters';
import { CARD_SORT_OPTIONS, sortCards, type CardSortDirection, type CardSortKey } from '../lib/cardSort';
import PageIndicator from './PageIndicator';
import CardDetailModal from './CardDetailModal';
import { captureCardDetailOrigin, type CardDetailOrigin } from '../lib/cardDetailOrigin';
import useCardPoolLayout from '../lib/useCardPoolLayout';
import { CardText } from './CardText';
import CardFilterSelects, { CardStatusSelect, expansionLabel, FilterIcon } from './CardFilterSelects';
import { BuilderExpansionFilter } from './BuilderFilters';
import { cardRelations, cardStatusLabel } from '../lib/cardDetails';
import CardKeywordList from './CardKeywordList';
import CardRarity from './CardRarity';
import CardSubtypeInfo from './CardSubtypeInfo';
import CardBrowsingTip from './CardBrowsingTip';
import CardLibrarySettings from './CardLibrarySettings';
import HeadquartersGallery, { type HeadquartersOrigins } from './HeadquartersGallery';
import { HEADQUARTERS_STACKS, type HeadquartersAsset } from '../lib/cardAssets';
import ReservedBadge from './ReservedBadge';
import CustomSelect from './CustomSelect';
import SearchClearButton from './SearchClearButton';
import { revealDetailItem, type CardDetailItem } from '../lib/cardDetailPaging';
import useCardDetailPaging from '../lib/useCardDetailPaging';
import useSearchContentWidth from '../lib/useSearchContentWidth';
import { readCardImageCache, useCardImageCacheRevision } from '../lib/cardImages';
import { requestConfirmation } from '../lib/appDialogs';
import KreditLabel from './KreditLabel';
import { type CardLanguage } from '../types/card';
import {
  cardText,
  cardTitle,
  cardDisplayTitle,
  factionLabel,
  typeLabel,
  type KardsCardRecord,
} from '../types/card';

const CardHistory = lazy(() => import('./CardHistory'));

export default function CardLibrary({ cards, detailMode, onDetailModeChange, autoFocusSearch = false }: {
  cards: KardsCardRecord[];
  detailMode: 'modal' | 'sidebar';
  onDetailModeChange: (mode: 'modal' | 'sidebar') => void;
  autoFocusSearch?: boolean;
}) {
  const [filters, setFilters] = useState<CardFilters>({ ...EMPTY_CARD_FILTERS });
  const expansions = useMemo(() => [...new Set(cards.map((card) => card.json.set).filter(Boolean))].sort(), [cards]);
  const [language, setLanguage] = useState<CardLanguage>('zh-Hans');
  const { searchRef, measureRef: searchMeasureRef } = useSearchContentWidth(74);
  const [sortKey, setSortKey] = useState<CardSortKey>('kredits');
  const [sortDirection, setSortDirection] = useState<CardSortDirection>('asc');
  const [page, setPage] = useState(1);
  const [selectedCard, setSelectedCard] = useState<KardsCardRecord | null>(null);
  const [selectedHeadquarters, setSelectedHeadquarters] = useState<HeadquartersAsset | null>(null);
  const [detailOrigin, setDetailOrigin] = useState<CardDetailOrigin | undefined>();
  const [expandedHeadquarters, setExpandedHeadquarters] = useState<string | null>(null);
  const [headquartersClosing, setHeadquartersClosing] = useState(false);
  const headquartersDialogRef = useRef<HTMLElement>(null);
  const [headquartersOrigins, setHeadquartersOrigins] = useState<HeadquartersOrigins>(new Map());
  const download = useImageDownload();
  const cacheRevision = useCardImageCacheRevision();
  const [cacheAvailability, setCacheAvailability] = useState<{ cards: KardsCardRecord[]; missing: boolean }>();
  const closeDetails = () => { setSelectedCard(null); setSelectedHeadquarters(null); };
  const detailRef = useDismissiblePanel(detailMode === 'sidebar' && (!!selectedCard || !!selectedHeadquarters), closeDetails);
  const cardsByCardId = useMemo(() => new Map(cards.map(card => [card.cardId, card])), [cards]);
  const relations = detailMode === 'sidebar' && selectedCard ? cardRelations(selectedCard, cards) : [];
  useLayoutEffect(() => { if (detailRef.current) detailRef.current.scrollTop = 0; }, [detailMode, selectedCard, selectedHeadquarters]);
  useEffect(() => {
    if (autoFocusSearch) searchRef.current?.querySelector('input')?.focus();
  }, [autoFocusSearch]);
  const filteredCards = useMemo(() => sortCards(cards.filter(card => matchesCardFilters(card, filters)), sortKey, sortDirection), [cards, filters, sortKey, sortDirection]);
  useEffect(() => {
    let active = true;
    if (filteredCards.length) void readCardImageCache(filteredCards).then(snapshot => {
      if (active) setCacheAvailability({ cards: filteredCards, missing: snapshot.entries.some(entry => entry.status !== 'cached') });
    }).catch(() => { if (active) setCacheAvailability(undefined); });
    return () => { active = false; };
  }, [filteredCards, cacheRevision]);
  const searchAlternatives = useMemo(() => {
    const query = filters.query.trim();
    if (filteredCards.length > 3 || !query) return { queryOnly: 0, filtersOnly: 0, statsOnly: 0 };
    const hasFilters = hasCardFilterConditions(filters);
    const queryOnly = { ...EMPTY_CARD_FILTERS, query: filters.query };
    const filtersOnly = { ...filters, query: '' };
    const statsOnly = /^\d{3,4}$/.test(query) ? { ...EMPTY_CARD_FILTERS, query: `x${query}` } : undefined;
    return {
      queryOnly: hasFilters ? cards.filter(card => matchesCardFilters(card, queryOnly)).length : 0,
      filtersOnly: hasFilters ? cards.filter(card => matchesCardFilters(card, filtersOnly)).length : 0,
      statsOnly: statsOnly ? cards.filter(card => matchesCardFilters(card, statsOnly)).length : 0,
    };
  }, [cards, filteredCards.length, filters]);
  const visibleHeadquartersStacks = useMemo(() => {
    if (filters.alternateArtOnly || filters.query.trim() || filters.cardType.length || filters.subtypes.length || filters.keywords.length || filters.keywordCount || filters.cost.length || filters.rarity.length
      || filters.expansion !== 'All' || filters.status.length) return [];
    const factions = filters.factions.map(faction => faction.toLowerCase());
    return HEADQUARTERS_STACKS.filter(stack => !factions.length
      || factions.includes(stack.id === 'Common' ? 'neutral' : stack.nation.toLowerCase()));
  }, [filters]);
  const expandedStack = visibleHeadquartersStacks.find(stack => stack.id === expandedHeadquarters);
  const poolItems = useMemo(() => [
    ...visibleHeadquartersStacks.map(stack => ({ kind: 'headquarters' as const, stack })),
    ...filteredCards.map(card => ({ kind: 'card' as const, card })),
  ], [visibleHeadquartersStacks, filteredCards]);
  const pool = useCardPoolLayout('library', poolItems, page, setPage);
  const pageItems = poolItems.slice(pool.start, pool.end);
  const detailSequence: CardDetailItem[] = useMemo(() => expandedStack
    ? expandedStack.cards.map(headquarters => ({ headquarters }))
    : poolItems.flatMap<CardDetailItem>(item => item.kind === 'card' ? [{ card: item.card }] : item.stack.cards.map(headquarters => ({ headquarters }))), [expandedStack, poolItems]);
  const revealSource = async (item: CardDetailItem) => {
    const index = poolItems.findIndex(entry => item.card ? entry.kind === 'card' && entry.card.cardId === item.card.cardId
      : entry.kind === 'headquarters' && entry.stack.cards.some(hq => hq.id === item.headquarters.id));
    if (index >= 0) setPage(Math.floor(index / pool.capacity) + 1);
    return revealDetailItem(item, 'pool', expandedStack && item.headquarters ? headquartersDialogRef.current : pool.ref.current);
  };
  useCardDetailPaging({
    ref: detailRef, scrollRef: detailRef, enabled: detailMode === 'sidebar' && !!(selectedCard || selectedHeadquarters), items: detailSequence,
    item: selectedCard ? { card: selectedCard } : selectedHeadquarters ? { headquarters: selectedHeadquarters } : undefined, mode: 'sidebar',
    onSelect: item => { setSelectedCard(item.card || null); setSelectedHeadquarters(item.headquarters || null); },
    onReveal: revealSource,
  });

  useEffect(() => {
    if (!expandedStack) return;
    const previous = document.activeElement;
    const panel = headquartersDialogRef.current;
    panel?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key !== 'Escape'
        || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault(); event.stopPropagation();
      setHeadquartersClosing(true);
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      if ((document.activeElement === document.body || (document.activeElement && panel?.contains(document.activeElement)))
        && previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [expandedStack]);

  const selectFilter = (value: CardFilters) => {
    setFilters(value);
    setPage(1);
    setExpandedHeadquarters(null);
  };
  const resetFilters = () => { setFilters({ ...EMPTY_CARD_FILTERS }); setSortKey('kredits'); setSortDirection('asc'); setPage(1); setExpandedHeadquarters(null); };
  const searchHint = <div role="status" className="library-empty-content glass-panel">
    <h2 className="library-empty-title">{filteredCards.length ? '当前条件下搜索与筛选结果较少' : '当前条件下搜索与筛选无结果'}</h2>
    {searchAlternatives.queryOnly > 0 && <button type="button" className="library-global-search" onClick={() => selectFilter({ ...EMPTY_CARD_FILTERS, query: filters.query })}>
      单独搜索找到了 <strong>{searchAlternatives.queryOnly.toLocaleString()}</strong> 个结果，<span className="underline underline-offset-4">点击查看</span>
    </button>}
    {searchAlternatives.filtersOnly > 0 && <button type="button" className="library-global-search" onClick={() => selectFilter({ ...filters, query: '' })}>
      单独筛选找到了 <strong>{searchAlternatives.filtersOnly.toLocaleString()}</strong> 个结果，<span className="underline underline-offset-4">点击查看</span>
    </button>}
    {searchAlternatives.statsOnly > 0 && <button type="button" className="library-global-search" onClick={() => selectFilter({ ...EMPTY_CARD_FILTERS, query: `x${filters.query.trim()}` })}>
      属性数值搜索找到了 <strong>{searchAlternatives.statsOnly.toLocaleString()}</strong> 个结果，<span className="underline underline-offset-4">点击查看</span>
    </button>}
  </div>;

  return (
    <div onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.key !== 'Escape' || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (selectedCard || selectedHeadquarters) { event.preventDefault(); closeDetails(); }
      else if (expandedStack) { event.preventDefault(); setHeadquartersClosing(true); }
      else if ((event.target as HTMLElement).tagName !== 'SELECT') { event.preventDefault(); resetFilters(); }
    }} className="relative flex h-full min-h-0 gap-4 p-5">
      <section className="flex min-w-0 flex-1 flex-col gap-4 overflow-hidden">
        <CardFilterSelects filters={filters} onChange={selectFilter} language={language} />

        <div className="library-toolbar flex flex-wrap items-center justify-between gap-2 text-xs text-kards-text-muted">
          <div className="library-search-controls">
            <div ref={searchRef} className="library-search relative">
              <span ref={searchMeasureRef} aria-hidden="true" className="library-search-measure">{filters.query || '名称、描述、词条...'}</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-kards-text-muted" />
              <input title={CARD_SEARCH_HINT} aria-label="搜索卡牌" value={filters.query} onChange={(event) => selectFilter({ ...filters, query: event.target.value })} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.closest('section')?.querySelector<HTMLButtonElement>('[data-testid="library-grid"] button')?.focus(); } }} placeholder="名称、描述、词条..." className="w-full rounded border border-kards-border bg-kards-input-bg py-2 pl-9 pr-9 text-sm text-kards-text outline-none focus:border-kards-gold" />
              <SearchClearButton label="清除卡牌搜索" value={filters.query} onClear={() => selectFilter({ ...filters, query: '' })} />
            </div>
            <CardStatusSelect value={filters.status} onChange={status => selectFilter({ ...filters, status })} />
            <BuilderExpansionFilter value={filters.expansion} onChange={expansion => selectFilter({ ...filters, expansion })} expansions={expansions} language={language} forceDropdown />
            <div role="group" aria-label="卡牌排序" className="library-sort-controls">
              <CustomSelect label="卡牌排序依据" value={sortKey} onChange={value => { setSortKey(value as CardSortKey); setPage(1); }} options={[...CARD_SORT_OPTIONS]} />
              <button type="button" className="library-sort-direction" aria-label={`排序方向：${sortDirection === 'asc' ? '升序' : '降序'}`} aria-pressed={sortDirection === 'desc'} title={sortDirection === 'asc' ? '升序，点击切换降序' : '降序，点击切换升序'} onClick={() => { setSortDirection(value => value === 'asc' ? 'desc' : 'asc'); setPage(1); }}>
                {sortKey === 'nameZh' || sortKey === 'nameEn' ? <span>{sortDirection === 'asc' ? 'A-Z' : 'Z-A'}</span> : sortDirection === 'asc' ? <ArrowUp aria-hidden="true" className="h-4 w-4" /> : <ArrowDown aria-hidden="true" className="h-4 w-4" />}
              </button>
            </div>
            <button type="button" onClick={resetFilters} className="library-clear-filters"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />{filters.query.trim() && !hasCardFilterConditions(filters) ? '清除搜索' : '清除筛选'}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="library-result-count">找到 <strong>{filteredCards.length.toLocaleString()}</strong> 张</span>
            {cacheAvailability?.cards === filteredCards && cacheAvailability.missing && <button disabled={download.status === 'running' || download.status === 'paused'} onClick={async () => {
              if (filteredCards.length > 100 && !await requestConfirmation(`缓存当前筛选的 ${filteredCards.length.toLocaleString()} 张卡牌大图+缩略图？`)) return;
              startImageDownload(filteredCards);
            }} className="flex h-9 items-center gap-1 rounded border border-kards-border glass-panel px-3 py-2 text-kards-text disabled:opacity-40"><Download className="h-3.5 w-3.5" />缓存卡牌图片（{filteredCards.length.toLocaleString()}）</button>}
            <CardLibrarySettings language={language} onLanguageChange={setLanguage} detailMode={detailMode} onDetailModeChange={onDetailModeChange}
              alternateArtOnly={!!filters.alternateArtOnly} onToggleAlternateArt={() => selectFilter({ ...filters, alternateArtOnly: !filters.alternateArtOnly })} />
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={pool.ref} style={pool.style} data-testid="library-grid" data-capacity={pool.capacity} className="card-gallery card-gallery-library relative min-h-0 flex-1">
            {pageItems.map(item => {
              if (item.kind === 'headquarters') return <button key={item.stack.id} type="button" aria-haspopup="dialog" aria-expanded={expandedHeadquarters === item.stack.id} aria-label={`展开${item.stack.label}总部`} onClick={event => {
                const images = event.currentTarget.querySelectorAll<HTMLImageElement>('img');
                setHeadquartersOrigins(new Map(item.stack.cards.map((hq, index) => {
                  const rect = images[index].getBoundingClientRect();
                  return [hq.id, { kind: 'pool' as const, left: rect.left, top: rect.top, width: rect.width, height: rect.height, image: hq.image }];
                })));
                setHeadquartersClosing(false); setExpandedHeadquarters(item.stack.id);
              }} className="card-tile hq-stack-tile card-action group">
                <span className="hq-stack-art" aria-hidden="true">{item.stack.cards.map((headquarters, index) => {
                  const offset = index - (item.stack.cards.length - 1) / 2;
                  return <img key={headquarters.id} data-detail-source={`hq:${headquarters.id}`} src={headquarters.image} alt="" style={{ transform: `translateX(${offset * 1.2}px) rotate(${offset * 0.4}deg)`, zIndex: item.stack.cards.length - index }} />;
                })}</span>
              </button>;
              const { card } = item;
              return <button key={card.cardId} data-detail-source={card.cardId} onClick={event => { setDetailOrigin(captureCardDetailOrigin(event.currentTarget, 'pool')); setSelectedHeadquarters(null); setSelectedCard(card); }} className="card-tile card-action group text-left" title={cardDisplayTitle(card, language)} aria-label={`查看${cardDisplayTitle(card, language)}`}>
                <span className="library-card-art"><CardFace card={card} />{card.reserved && <ReservedBadge className="library-reserved-badge" />}</span>
              </button>;
            })}
            {(!poolItems.length || (filteredCards.length <= 3 && filters.query.trim())) && <div className={`library-empty-results text-kards-text-muted ${poolItems.length ? 'has-results' : ''}`}>
              {searchHint}
            </div>}
          </div>
        </div>

        <PageIndicator page={pool.page} pageCount={pool.pageCount} onChange={pool.turnPage} />
      </section>

      {expandedStack && <HeadquartersGallery key={expandedStack.id} cards={expandedStack.cards} label={expandedStack.label} origins={headquartersOrigins}
        dialogRef={headquartersDialogRef} closing={headquartersClosing} onRequestClose={() => setHeadquartersClosing(true)} onClose={() => setExpandedHeadquarters(null)}
        onSelect={(headquarters, origin) => { setDetailOrigin(origin); setSelectedCard(null); setSelectedHeadquarters(headquarters); }} />}

      {detailMode === 'sidebar' && (selectedCard || selectedHeadquarters) && (
        <aside ref={detailRef} role="dialog" aria-modal="false" aria-label={selectedCard ? '卡牌详情' : '总部详情'} tabIndex={-1} className="glass-panel custom-scrollbar absolute bottom-5 right-5 top-5 z-30 flex w-[300px] max-w-[calc(100%-40px)] flex-col overflow-y-auto overscroll-y-contain rounded-lg border border-kards-border p-4 shadow-xl">
          <button onClick={closeDetails} aria-label="关闭卡牌详情" className="absolute right-3 top-3 z-10 rounded-full bg-black/60 p-1 text-white"><X className="h-4 w-4" /></button>
          <div className="detail-sidebar-content">
            {selectedCard && <>
              <CardDetailArt key={selectedCard.cardId} card={selectedCard} className="mx-auto mb-4 max-h-[55vh] w-full object-contain" />
              {alternateCardArt(selectedCard.cardId).length > 0 && <CardBrowsingTip className="mb-4" alternateArt />}
              <h2 className="text-lg font-bold text-kards-text">{cardDisplayTitle(selectedCard, language)}</h2>
              {language.startsWith('zh') && selectedCard.json.title?.['en-EN'] && <p className="mt-1 text-xs text-kards-text-muted" lang="en">{selectedCard.json.title['en-EN']}</p>}
              <CardKeywordList card={selectedCard} language={language} className="mt-2 text-sm text-kards-text" />
              {cardText(selectedCard, language) && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-kards-text-muted"><CardText text={cardText(selectedCard, language)} /></p>}
              <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t border-kards-border pt-4 text-sm text-kards-text">
                <dt>阵营</dt><dd><CardNationality faction={selectedCard.json.faction} exile={selectedCard.json.exile} type={selectedCard.json.type} size="sm" /></dd><dt>类型</dt><dd>{typeLabel(selectedCard.json.type)}</dd>
                <CardSubtypeInfo cardId={selectedCard.cardId} language={language} />
                <dt>部署费用</dt><dd><KreditLabel cost={selectedCard.json.kredits} compact /></dd>
                {!['order', 'countermeasure'].includes(selectedCard.json.type || '') && <><dt>行动费用</dt><dd><KreditLabel cost={selectedCard.json.operationCost} compact /></dd><dt>攻击 / 防御</dt><dd>{selectedCard.json.attack ?? '—'} / {selectedCard.json.defense ?? '—'}</dd></>}
                {!isGeneratedCard(selectedCard) && <><dt className="self-center">稀有度</dt><dd className="flex items-center"><CardRarity rarity={selectedCard.json.rarity} faction={selectedCard.json.faction} /></dd></>}
                <dt>状态</dt><dd>{cardStatusLabel(selectedCard)}</dd>
                {selectedCard.json.set && selectedCard.json.set !== 'OnlySpawnable' && <><dt>扩展包</dt><dd className="flex items-center gap-1"><span className="h-5 w-5 shrink-0"><FilterIcon src={SET_ICONS[selectedCard.json.set] || SET_ICONS.All} /></span>{expansionLabel(selectedCard.json.set, language)}</dd></>}
                <dt>常备卡池</dt><dd>{selectedCard.json.permanent_pool ? '是' : '否'}</dd><dt>卡组码 ID</dt><dd>{selectedCard.importId || '无'}</dd>
                <dt>卡牌 ID</dt><dd className="break-all">{selectedCard.cardId}</dd>
              </dl>
              {relations.length > 0 && <section aria-label="关联卡牌" className="mt-4 border-t border-kards-border pt-4"><h3 className="text-sm font-bold text-kards-text">关联卡牌</h3><div className="mt-2 flex flex-wrap gap-2">
                {relations.map(({ cardId, label }) => {
                  const related = cardsByCardId.get(cardId); return related
                    ? <button key={`${label}:${cardId}`} title={`${label}：${cardDisplayTitle(related, language)}`} aria-label={`${label}：${cardDisplayTitle(related, language)}`} onClick={() => setSelectedCard(related)} className="w-[84px] rounded border border-kards-border bg-kards-input-bg p-1 hover:border-kards-gold"><CardFace card={related} className="w-full" /></button>
                    : <p key={`${label}:${cardId}`} className="break-all text-xs text-kards-text-muted">{label}：{cardId}（本地缺少资料，请在设置中更新）</p>;
                })}
              </div></section>}
              <Suspense fallback={null}><CardHistory cardId={selectedCard.cardId} /></Suspense>
            </>}
            {selectedHeadquarters && <>
              <img src={selectedHeadquarters.image} alt={selectedHeadquarters.name} className="mx-auto mb-4 max-h-[55vh] w-full object-contain" />
              <h2 className="text-lg font-bold text-kards-text">{selectedHeadquarters.name}</h2>
              <p className="mt-1 text-xs text-kards-text-muted" lang="en">{selectedHeadquarters.englishName}</p>
              <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t border-kards-border pt-3 text-sm text-kards-text"><dt>阵营</dt><dd>{factionLabel(selectedHeadquarters.sourceFaction)}</dd><dt>总部图</dt><dd>{factionLabel(selectedHeadquarters.nation)}</dd><dt>稀有度</dt><dd>{selectedHeadquarters.rarity}</dd></dl>
              {selectedHeadquarters.brief && <p className="mt-3 text-sm leading-relaxed text-kards-text">{selectedHeadquarters.brief}</p>}
              {selectedHeadquarters.history && <section className="mt-4 border-t border-kards-border pt-3"><h3 className="text-sm font-bold text-kards-text">历史背景</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-kards-text-muted">{selectedHeadquarters.history}</p></section>}
            </>}
            {(!selectedCard || !alternateCardArt(selectedCard.cardId).length) && <CardBrowsingTip className="mt-4" />}
          </div>
        </aside>)}
      {detailMode === 'modal' && (selectedCard || selectedHeadquarters) && <CardDetailModal card={selectedCard || undefined} headquarters={selectedHeadquarters || undefined} origin={detailOrigin} cards={cards} sequence={detailSequence} onNavigate={revealSource} language={language} onClose={closeDetails} />}
    </div>
  );
}
