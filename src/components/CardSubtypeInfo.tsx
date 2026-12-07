import type { CardLanguage } from '../types/card';
import { cardSubtypes } from '../lib/cardSubtypes';
import { SUBCLASS_ICONS } from '../lib/assetCatalog';
import { FilterIcon } from './CardFilterSelects';
import { CardDetailFilterButton } from './CardDetailFilter';

export default function CardSubtypeInfo({ cardId, language, filterable = false }: { cardId: string; language: CardLanguage; filterable?: boolean }) {
  const subtypes = cardSubtypes(cardId);
  if (!subtypes.length) return null;
  return <><dt>子类</dt><dd className="flex flex-wrap items-center gap-2">{subtypes.map(subtype => <span key={subtype.id} className="inline-flex items-center gap-1">
    <span className="h-5 w-5"><FilterIcon src={SUBCLASS_ICONS[subtype.id]} /></span>{filterable
      ? <CardDetailFilterButton filter={{ field: 'subtypes', value: subtype.id }} label={`按子类筛选：${subtype.name[language] || subtype.name['en-EN']}`}>{subtype.name[language] || subtype.name['en-EN']}</CardDetailFilterButton>
      : subtype.name[language] || subtype.name['en-EN']}
  </span>)}</dd></>;
}
