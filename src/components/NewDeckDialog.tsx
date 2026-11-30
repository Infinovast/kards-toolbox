import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type UIEvent } from 'react';
import { ArrowLeft, ChevronRight, Plus, Shield, Upload, X } from 'lucide-react';
import { READY_DECKS, type ReadyDeck } from '../data/readyDecks';
import { handleDialogKeys } from '../lib/dialogKeyboard';
import { findCardsByImportId } from '../lib/deckCode';
import type { KardsCardRecord } from '../types/card';
import ReadyDeckCard from './ReadyDeckCard';

function deckScrollLeft(coverflow: HTMLDivElement, slide: HTMLElement) {
  return slide.offsetLeft - (coverflow.clientWidth - slide.offsetWidth) / 2;
}

function coverflowScrollProgress(progress: number) {
  const ramp = 0.12;
  if (progress < ramp) return progress ** 2 / (2 * ramp * (1 - ramp));
  if (progress < 1 - ramp) return (progress - ramp / 2) / (1 - ramp);
  return (1 - ramp - (1 - progress) ** 2 / (2 * ramp)) / (1 - ramp);
}

export default function NewDeckDialog({ cards, onClose, onCreate, onImport, onPreset, initialMode = 'choices' }: {
  cards: KardsCardRecord[];
  initialMode?: 'choices' | 'presets';
  onClose: () => void;
  onCreate: () => void;
  onImport: () => void;
  onPreset: (deck: ReadyDeck) => void;
}) {
  const [showPresets, setShowPresets] = useState(initialMode === 'presets');
  const initialIndex = Math.floor(READY_DECKS.length / 2);
  const [selectedIndex, setSelectedIndex] = useState(initialIndex);
  const [error, setError] = useState('');
  const coverflowRef = useRef<HTMLDivElement>(null);
  const selectedIndexRef = useRef(initialIndex);
  const scrollTargetRef = useRef<number | null>(null);
  const scrollAnimationRef = useRef<number | null>(null);
  const wheelBurstRef = useRef({ direction: 0, count: 0, lastInputAt: 0 });
  const cardsById = useMemo(() => findCardsByImportId(cards), [cards]);
  const selected = READY_DECKS[selectedIndex];
  const returnToChoices = showPresets && initialMode !== 'presets';
  const close = () => returnToChoices ? setShowPresets(false) : onClose();
  const scrollToDeck = (index: number) => {
    const coverflow = coverflowRef.current;
    const slide = coverflow?.querySelector<HTMLElement>(`[data-deck-index="${index}"]`);
    if (!coverflow || !slide) return;
    const left = deckScrollLeft(coverflow, slide);
    if (scrollAnimationRef.current !== null) cancelAnimationFrame(scrollAnimationRef.current);
    const startLeft = coverflow.scrollLeft;
    const distance = left - startLeft;
    setError('');
    if (Math.abs(distance) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      coverflow.dataset.animating = 'false';
      coverflow.scrollTo({ left, behavior: 'instant' });
      scrollTargetRef.current = null;
      scrollAnimationRef.current = null;
      return;
    }
    scrollTargetRef.current = index;
    coverflow.dataset.animating = 'true';
    const startedAt = performance.now();
    const duration = 180;
    const animate = (now: number) => {
      const progress = Math.min((now - startedAt) / duration, 1);
      coverflow.scrollLeft = startLeft + distance * coverflowScrollProgress(progress);
      if (progress < 1) {
        scrollAnimationRef.current = requestAnimationFrame(animate);
        return;
      }
      coverflow.scrollLeft = left;
      coverflow.dataset.animating = 'false';
      scrollTargetRef.current = null;
      scrollAnimationRef.current = null;
      selectedIndexRef.current = index;
      setSelectedIndex(index);
    };
    scrollAnimationRef.current = requestAnimationFrame(animate);
  };
  const updateSelectedDeck = (coverflow: HTMLDivElement) => {
    let nearestIndex = selectedIndexRef.current;
    let nearestDistance = Infinity;
    coverflow.querySelectorAll<HTMLElement>('[data-deck-index]').forEach(slide => {
      const index = Number(slide.dataset.deckIndex);
      const distance = Math.abs(deckScrollLeft(coverflow, slide) - coverflow.scrollLeft);
      if (distance < nearestDistance) {
        nearestIndex = index;
        nearestDistance = distance;
      }
    });
    if (nearestIndex !== selectedIndexRef.current) {
      selectedIndexRef.current = nearestIndex;
      setSelectedIndex(nearestIndex);
      setError('');
    }
  };
  const handleCoverflowScroll = (event: UIEvent<HTMLDivElement>) => updateSelectedDeck(event.currentTarget);
  useLayoutEffect(() => {
    const coverflow = coverflowRef.current;
    const activeSlide = coverflow?.querySelector<HTMLElement>(`[data-deck-index="${selectedIndexRef.current}"]`);
    if (coverflow && activeSlide) {
      coverflow.scrollTo({ left: deckScrollLeft(coverflow, activeSlide), behavior: 'instant' });
    }
  }, [showPresets]);
  const stepDeck = (direction: number) => {
    const target = scrollTargetRef.current ?? selectedIndexRef.current;
    const next = Math.max(0, Math.min(READY_DECKS.length - 1, target + direction));
    if (next !== target) scrollToDeck(next);
  };
  const handleCoverflowKeys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepDeck(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      scrollToDeck(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      scrollToDeck(READY_DECKS.length - 1);
    }
  };
  useEffect(() => {
    const coverflow = coverflowRef.current;
    if (!coverflow) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) return;
      event.preventDefault();
      const direction = Math.sign(delta);
      const now = performance.now();
      const wheelBurst = wheelBurstRef.current;
      const isRapidRepeat = wheelBurst.direction === direction && now - wheelBurst.lastInputAt <= 100;
      const count = isRapidRepeat ? wheelBurst.count + 1 : 1;
      wheelBurstRef.current = { direction, count, lastInputAt: now };
      if (!isRapidRepeat || count % 2 === 1) stepDeck(direction);
    };
    coverflow.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      coverflow.removeEventListener('wheel', handleWheel);
      if (scrollAnimationRef.current !== null) cancelAnimationFrame(scrollAnimationRef.current);
      scrollAnimationRef.current = null;
      scrollTargetRef.current = null;
      if (coverflow) coverflow.dataset.animating = 'false';
    };
  }, [showPresets]);
  return <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
    <div onClick={onClose} className="absolute inset-0 bg-kards-modal-overlay backdrop-blur-sm" />
    <section role="dialog" aria-modal="true" aria-label={showPresets ? '战备卡组' : '新卡组'} tabIndex={-1} onKeyDown={handleDialogKeys} className={`glass-panel relative flex w-full flex-col rounded-lg border border-kards-border p-6 shadow-2xl ${showPresets ? 'h-[min(760px,calc(100dvh-32px))] max-w-[min(1320px,calc(100vw-32px))]' : 'max-h-[calc(100dvh-32px)] max-w-xl'}`}>
      <div className="mb-5 flex shrink-0 items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-kards-text">{showPresets ? '战备卡组' : '新卡组'}</h2>
        <button data-dialog-cancel aria-label={returnToChoices ? '返回新卡组选项' : showPresets ? '关闭战备卡组' : '关闭新卡组'} onClick={close} className="rounded p-1 text-kards-text-muted"><X className="h-5 w-5" /></button>
      </div>
      {showPresets ? <>
        <div className="ready-deck-panel-content min-h-0 flex-1 overflow-y-auto">
          <div className="ready-deck-coverflow-wrap">
            <div ref={coverflowRef} role="group" aria-label="战备卡组选择" className="ready-deck-coverflow" onKeyDown={handleCoverflowKeys} onScroll={handleCoverflowScroll}>
              <div className="ready-deck-coverflow-stage">
                {READY_DECKS.map((deck, index) => {
                  const position = index - selectedIndex;
                  const distance = Math.abs(position);
                  return <div key={deck.name} className="ready-deck-coverflow-slide" data-deck-index={index} data-position={position}
                    style={{
                      '--ready-cover-side-scale': [1, 0.88, 0.8, 0.72][distance] ?? 0.72,
                      '--ready-cover-angle': `${-Math.sign(position) * 60}deg`,
                      '--ready-cover-offset': `${Math.sign(position) * 64}px`,
                      '--ready-cover-pivot': position < 0 ? '20%' : position > 0 ? '80%' : '50%',
                      opacity: [1, 0.92, 0.75, 0.58][distance] ?? 0.58,
                      zIndex: READY_DECKS.length - distance,
                    } as CSSProperties}>
                    <div className="ready-deck-coverflow-cover">
                      <ReadyDeckCard deck={deck} cardsById={cardsById} selected={index === selectedIndex}
                        onSelect={() => scrollToDeck(index)} />
                    </div>
                  </div>;
                })}
              </div>
            </div>
          </div>
          <div className="ready-deck-coverflow-info" aria-label="卡组介绍">
            {selected.description && <div key={selectedIndex} className="ready-deck-description-panel glass-panel">
              <p className="ready-deck-description whitespace-pre-line text-sm leading-7 text-kards-text">{selected.description}</p>
            </div>}
          </div>
        </div>
        {error && <p role="alert" className="mt-3 shrink-0 text-sm text-kards-text">{error}</p>}
        <div className="mt-5 flex shrink-0 items-center gap-3">
          <button onClick={close} className="flex h-[38px] shrink-0 items-center gap-1 rounded border border-kards-border px-3 text-sm text-kards-text"><ArrowLeft className="h-4 w-4" />返回</button>
          <div className="flex min-w-0 flex-1 justify-center">
            <p className="ready-deck-code">{selected.code}</p>
          </div>
          <button data-dialog-confirm onClick={() => {
            try { onPreset(selected); }
            catch (cause) { setError(cause instanceof Error ? cause.message : '添加卡组失败，请重试。'); }
          }} className="h-[38px] shrink-0 rounded bg-kards-accent px-4 text-sm font-bold text-white">添加到卡组</button>
        </div>
      </> : <div className="space-y-2">
        {[
          { label: '新建卡组', detail: '从空白卡组开始构筑', Icon: Plus, action: onCreate },
          { label: '战备卡组', detail: '选择预设卡组并查看介绍', Icon: Shield, action: () => setShowPresets(true) },
          { label: '导入卡组', detail: '粘贴卡组码、分享文本或选择卡组图片', Icon: Upload, action: onImport },
        ].map(({ label, detail, Icon, action }) => <button key={label} onClick={action} className="flex w-full items-center gap-3 rounded border border-kards-border px-4 py-3 text-left text-kards-text hover:border-kards-gold hover:bg-kards-panel-hover">
          <Icon className="h-5 w-5 shrink-0 text-kards-status" /><span className="flex-1"><span className="block text-sm font-bold">{label}</span><span className="mt-1 block text-xs text-kards-text-muted">{detail}</span></span><ChevronRight className="h-4 w-4 text-kards-text-muted" />
        </button>)}
      </div>}
    </section>
  </div>;
}
