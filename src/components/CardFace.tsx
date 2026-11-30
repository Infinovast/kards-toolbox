import { useEffect, useState, type ComponentProps } from 'react';
import { cacheCardImage } from '../lib/cardImages';
import { RARITY_COUNT_IMAGES } from '../lib/assetCatalog';
import { cardDisplayTitle, type KardsCardRecord } from '../types/card';
import CardImageLoading from './CardImageLoading';
import { useCardImageVersion } from '../lib/cardImageVersion';
import { weatherCardFamily } from '../lib/weatherCards';

export function CardArtwork({ cardId, className, ...props }: ComponentProps<'img'> & { cardId: string }) {
  return <img {...props} className={weatherCardFamily(cardId) ? className : `card-artwork-rounded ${className ?? ''}`} />;
}

export function CardFace({ card, enabled = true, className = '', initialSource = '' }: {
  card: KardsCardRecord; enabled?: boolean; className?: string; initialSource?: string;
}) {
  const [source, setSource] = useState(initialSource);
  const [failed, setFailed] = useState(false);
  const imageVersion = useCardImageVersion();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setFailed(false); setSource(initialSource);
    cacheCardImage(card).then(url => { if (active) setSource(url); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [card, enabled, initialSource, imageVersion]);
  const title = cardDisplayTitle(card, 'zh-Hans');
  return source
    ? <CardArtwork cardId={card.cardId} src={source} alt={title} className={`card-face ${className}`} />
    : <div className={`card-face card-face-placeholder ${className}`}>
      {failed ? <span>{title}<br />卡图暂不可用</span> : enabled && <CardImageLoading label={`正在载入${title}的卡图`} />}
    </div>;
}

export const RARITY_SLOTS: Record<string, { max: number; color: string }> = {
  Standard: { max: 4, color: '#969696' }, Limited: { max: 3, color: '#ba8555' },
  Special: { max: 2, color: '#e4e9ef' }, Elite: { max: 1, color: '#ffda62' },
};
export function RaritySlots({ rarity = 'Standard', count }: { rarity?: string; count: number }) {
  const key = RARITY_SLOTS[rarity] ? rarity : 'Standard';
  const { max } = RARITY_SLOTS[key];
  const source = RARITY_COUNT_IMAGES[key][Math.min(Math.max(0, count), max)];
  return <div className="rarity-slots" role="img" aria-label={`已携带 ${count} 张，标准上限 ${max} 张`}>
    <img src={source} width={115} height={40} alt="" draggable={false} />
    {count > max && <span className="rarity-overflow">+{count - max}</span>}
  </div>;
}
