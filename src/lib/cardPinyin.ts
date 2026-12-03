import { pinyin } from 'pinyin-pro';
import type { KardsCardRecord } from '../types/card';

export function cardPinyinTerm(input: string) {
  const term = input.toLowerCase().replace(/[\s'’-]/gu, '').replaceAll('ü', 'v');
  return /^[a-z0-9]+$/.test(term) && /[a-z]/.test(term) ? term : '';
}

function fuzzySyllables(syllable: string) {
  const spellings = [syllable];
  if (/(?:en|in)g$/.test(syllable)) spellings.push(syllable.slice(0, -1));
  else if (/(?:en|in)$/.test(syllable)) spellings.push(`${syllable}g`);
  const initial = /^[zcs]h?/.exec(syllable)?.[0];
  if (!initial) return spellings;
  const alternate = initial.length === 1 ? `${initial}h` : initial[0];
  return [...spellings, ...spellings.map(spelling => alternate + spelling.slice(initial.length))];
}

function cardTitleReading(title: string) {
  let initials = '';
  const syllables = pinyin(title, { type: 'all', toneType: 'none', nonZh: 'consecutive', v: true }).flatMap(part => {
    if (part.isZh) {
      initials += part.pinyin[0];
      return [fuzzySyllables(part.pinyin)];
    }
    const modelParts = part.origin.toLowerCase().match(/[a-z]+|\d+/g) || [];
    if (modelParts.length) initials += ' ';
    return modelParts.map(text => [text]);
  });
  return { initials, syllables };
}

const cardReadings = new WeakMap<KardsCardRecord, ReturnType<typeof cardTitleReading>[]>();

function matchesReading(reading: string[][], term: string) {
  // Try each syllable boundary. A fuzzy final must not consume the next syllable's initial.
  function match(index: number, offset: number): boolean {
    if (offset === term.length) return true;
    return reading[index]?.some(syllable => term.startsWith(syllable, offset)
      && match(index + 1, offset + syllable.length)) ?? false;
  }
  return reading.some((_, index) => match(index, 0));
}

export function matchesCardPinyin(card: KardsCardRecord, term: string) {
  if (!term) return false;
  let readings = cardReadings.get(card);
  if (!readings) {
    const titles = Object.entries(card.json.title || {})
      .filter(([locale, title]) => locale.startsWith('zh') && /\p{Script=Han}/u.test(title))
      .map(([, title]) => title);
    readings = [...new Set(titles)].map(cardTitleReading);
    cardReadings.set(card, readings);
  }
  const canMatchInitials = /^[a-z]{2,}$/.test(term);
  return readings.some(({ initials, syllables }) => (canMatchInitials && initials.includes(term)) || matchesReading(syllables, term));
}
