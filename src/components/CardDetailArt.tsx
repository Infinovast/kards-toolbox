import { useEffect, useState } from 'react';
import { alternateCardArt } from '../lib/assetCatalog';
import { cardDisplayTitle, type KardsCardRecord } from '../types/card';
import { CardFace } from './CardFace';

const flipDuration = 360;

export function CardDetailArt({ card, initialSource, className = '', disabled = false }: {
  card: KardsCardRecord;
  initialSource?: string;
  className?: string;
  disabled?: boolean;
}) {
  const artworks = alternateCardArt(card.cardId);
  const [turn, setTurn] = useState(0);
  const [flipping, setFlipping] = useState(false);
  useEffect(() => {
    if (!flipping) return;
    // A detached or interrupted transition may never emit transitionend.
    const timer = window.setTimeout(() => setFlipping(false), flipDuration + 80);
    return () => window.clearTimeout(timer);
  }, [flipping]);
  if (!artworks.length) return <CardFace card={card} initialSource={initialSource} className={className} />;

  const total = artworks.length + 1;
  const active = turn % total;
  const previous = (turn + total - 1) % total;
  const faceClass = (index: number) => index === active || index === previous
    ? `card-detail-flip-face ${(index === active ? turn : turn - 1) % 2 ? 'is-back' : ''}`
    : 'hidden';
  return <button type="button" disabled={disabled} aria-label="切换异画" aria-pressed={active !== 0} data-flipping={flipping || undefined}
    className={`card-detail-flip ${className}`} onClick={() => {
      if (flipping) return;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setFlipping(true);
      setTurn(value => value + 1);
    }}>
    <span className="card-detail-flip-rotor" style={{ transform: `rotateY(${turn * 180}deg)`, transitionDuration: `${flipDuration}ms` }}
      onTransitionEnd={event => {
        if (event.target === event.currentTarget && event.propertyName === 'transform') setFlipping(false);
      }}>
      <span className={faceClass(0)} aria-hidden={active !== 0}><CardFace card={card} initialSource={initialSource} /></span>
      {artworks.map((source, index) => <span key={source} className={faceClass(index + 1)} aria-hidden={active !== index + 1}>
        <img className="card-face" src={source} alt={`${cardDisplayTitle(card, 'zh-Hans')}异画${artworks.length > 1 ? ` ${index + 1}` : ''}`} draggable={false} />
      </span>)}
    </span>
  </button>;
}
