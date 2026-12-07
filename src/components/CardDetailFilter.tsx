import { createContext, useContext, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { isVeteranCard, type KardsCardRecord } from '../types/card';
import { isGeneratedCard, type CardFilters } from '../lib/cardFilters';
import type { CardDetailFilter } from '../lib/cardDetailFilters';
import { cardFilterRemovalLabel } from './CardFilterSelects';

export const CardDetailFilterContext = createContext<{
  onFilter: (filter: CardDetailFilter) => void;
  builder?: boolean;
} | null>(null);

export function CardDetailFilterButton({ filter, children, label }: {
  filter?: CardDetailFilter;
  children: ReactNode;
  label?: string;
}) {
  const action = useContext(CardDetailFilterContext);
  if (!filter || !action || action.builder && ['factions', 'status'].includes(filter.field)) return <>{children}</>;
  return <button type="button" className="card-detail-filter-value" aria-label={label}
    onClick={() => action.onFilter(filter)}>{children}</button>;
}

export function CardDetailStatus({ card }: { card: KardsCardRecord }) {
  const form = isVeteranCard(card) ? { value: 'veteran', label: '老兵形态' }
    : isGeneratedCard(card) ? { value: 'generated', label: '衍生卡' } : undefined;
  return <>
    <CardDetailFilterButton filter={{ field: 'status', value: card.reserved ? 'reserved' : 'active' }}
      label={`按状态筛选：${card.reserved ? '预备卡' : '现役'}`}>{card.reserved ? '预备卡' : '现役'}</CardDetailFilterButton>
    {form && <>，<CardDetailFilterButton filter={{ field: 'status', value: form.value }} label={`按状态筛选：${form.label}`}>{form.label}</CardDetailFilterButton></>}
  </>;
}

const attributeFields = ['pool'] as const;

export function CardAttributeFilters({ filters, onChange }: { filters: CardFilters; onChange: (filters: CardFilters) => void }) {
  const selected = attributeFields.filter(field => filters[field] != null);
  if (!selected.length) return null;
  return <div className="card-attribute-filters" role="group" aria-label="卡牌属性筛选">
    {selected.map(field => {
      const label = cardFilterRemovalLabel(field, String(filters[field]));
      return <button key={field} type="button" aria-label={`移除筛选：${label}`} onClick={() => onChange({ ...filters, [field]: undefined })}>
        {label}<X aria-hidden="true" className="h-3 w-3" />
      </button>;
    })}
  </div>;
}
