import { DECK_ABILITY_REFERENCE, type DeckAbilityResult } from '../lib/deckAnalysis';

const axes = DECK_ABILITY_REFERENCE.axes;
const center = { x: 200, y: 154 };
const radius = 114;
const alignment = ['middle', 'start', 'middle', 'middle', 'end'] as const;

function point(index: number, score: number, size = radius) {
  const angle = -Math.PI / 2 + index * 2 * Math.PI / axes.length;
  return { x: center.x + Math.cos(angle) * size * score / 100, y: center.y + Math.sin(angle) * size * score / 100 };
}

function polygon(scores: readonly number[]) {
  return scores.map((score, index) => {
    const { x, y } = point(index, score);
    return `${x.toFixed(3)},${y.toFixed(3)}`;
  }).join(' ');
}

export default function DeckCompareRadar({ left, right }: { left?: DeckAbilityResult; right?: DeckAbilityResult }) {
  const shapes = [left, right].map(result => {
    if (result?.status !== 'ready') return null;
    const scores = axes.map(axis => {
      const value = result.axes.find(item => item.id === axis.id)?.score;
      const width = axis.high - axis.low;
      return value === undefined || width <= 0 ? NaN
        : 50 + 50 * Math.tanh(2 * Math.atanh(0.3) * (value - (axis.low + axis.high) / 2) / width);
    });
    return scores.every(Number.isFinite) ? polygon(scores) : null;
  });
  if (!shapes.some(Boolean)) return null;

  return <svg className="deck-compare-radar" viewBox="0 0 400 280" role="img" aria-label="卡组五项能力轮廓对比">
    <g className="deck-compare-radar-grid" aria-hidden="true">
      {[25, 50, 75, 100].map(level => <polygon key={level} className="deck-compare-radar-ring" points={polygon(axes.map(() => level))} />)}
      {axes.map((axis, index) => {
        const end = point(index, 100);
        return <line key={axis.id} x1={center.x} y1={center.y} x2={end.x} y2={end.y} />;
      })}
    </g>
    {shapes.map((points, index) => points && <polygon key={index} className={`deck-compare-radar-shape is-${index === 0 ? 'left' : 'right'}`} points={points} />)}
    {axes.map((axis, index) => {
      const label = point(index, 100, radius + 24);
      return <text key={axis.id} x={label.x} y={label.y} textAnchor={alignment[index]} dominantBaseline="middle">{axis.name}</text>;
    })}
  </svg>;
}
