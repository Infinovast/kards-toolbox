import { parseCardStatsQuery, type CardFilters } from './cardFilters';

export type CardDetailFilter =
  | { field: 'cardType' | 'factions' | 'subtypes' | 'rarity' | 'status' | 'expansion'; value: string }
  | { field: 'pool'; value: 'permanent' | 'rotation' }
  | { field: 'cost' | 'operationCost' | 'attack' | 'defense'; value: number };

export function applyCardDetailFilter(filters: CardFilters, selection: CardDetailFilter): CardFilters {
  switch (selection.field) {
    case 'cost': return { ...filters, cost: [String(Math.min(7, selection.value))] };
    case 'operationCost':
    case 'attack':
    case 'defense': {
      const previous = parseCardStatsQuery(filters.query);
      const stats = previous?.length === 3 ? [previous[0], undefined, previous[1], previous[2]] : previous || [undefined, undefined, undefined, undefined];
      const index = { operationCost: 1, attack: 2, defense: 3 }[selection.field];
      stats[index] = selection.value;
      return { ...filters, query: 'x' + stats.map(value => value === undefined ? '*' : value >= 10 ? `[${value}]` : String(value)).join('') };
    }
    case 'expansion': return { ...filters, expansion: selection.value };
    case 'pool': return { ...filters, pool: selection.value, status: filters.status.filter(status => status !== 'permanent' && status !== 'rotation') };
    default: return { ...filters, [selection.field]: [selection.value] };
  }
}
