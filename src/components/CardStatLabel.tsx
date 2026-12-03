export default function CardStatLabel({ kind, value }: {
  kind: 'attack' | 'defense';
  value?: number | string | null;
}) {
  if (value == null) return <>—</>;
  return <span className={`card-stat-label card-stat-label-${kind}`}>
    <svg aria-hidden="true" viewBox="0 0 20 24" preserveAspectRatio="none">
      <path d="M1.2 22.8 V10.5 C1.2 5.8 5.4 3.2 10 1.2 C14.6 3.2 18.8 5.8 18.8 10.5 V22.8 Z"
        fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
    <span>{value}</span>
  </span>;
}
