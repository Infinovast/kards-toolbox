import type { NewsContent, NewsEntry } from './newsSource';

const paragraphTags = new Set(['br', 'hr', 'p', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'li', 'blockquote', 'pre', 'tr', 'td', 'th']);
const collapseSpace = (text: string) => text.replace(/\s+/gu, ' ').trim();

export function newsBodyText(nodes: NewsContent[]): string {
  function textOf(node: NewsContent): string {
    if (typeof node === 'string') return node;
    if (node.type === 'image') return ' ';
    const text = node.children.map(textOf).join('');
    return node.type === 'tag' && paragraphTags.has(node.tag) ? ` ${text} ` : text;
  }
  return collapseSpace(nodes.map(textOf).join(''));
}

export function newsSearchPattern(query: string) {
  const term = collapseSpace(query);
  return term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu') : null;
}

export function findNewsMatch(entry: NewsEntry, article: { title: string; body: string } | undefined, pattern: RegExp) {
  const title = collapseSpace(article?.title || entry.title);
  const summary = collapseSpace(entry.summary);
  const body = article?.body || '';
  const text = pattern.test(body) ? body : pattern.test(summary) ? summary : body || summary;
  const match = pattern.exec(text);
  if (!match && !pattern.test(title)) return null;
  const start = Math.max(0, (match?.index ?? 0) - 12);
  const end = Math.max(start + 84, (match?.index ?? 0) + (match?.[0].length ?? 0) + 12);
  return { title, snippet: `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}` };
}
