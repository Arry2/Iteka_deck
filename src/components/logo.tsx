/**
 * The Itekadeck mark: an "i" whose body is a fanned deck of three cards
 * (Sales, Logistics, Shop) under a round dot — "The Deck" and "Stacked i" combined.
 * `framed` draws it on the teal rounded square (the app icon); without it,
 * a white mark is drawn, to sit on a coloured badge.
 * Same drawing as src/app/icon.svg and the offline pages.
 */
const CARDS = [-20, 0, 20] as const;

export function LogoMark({
  size = 36,
  framed = false,
  className = "",
}: {
  size?: number;
  framed?: boolean;
  className?: string;
}) {
  const fills = framed
    ? [
        { fill: "#99f6e4", opacity: 1 },
        { fill: "#5eead4", opacity: 1 },
        { fill: "#ffffff", opacity: 1 },
      ]
    : [
        { fill: "#ffffff", opacity: 0.45 },
        { fill: "#ffffff", opacity: 0.72 },
        { fill: "#ffffff", opacity: 1 },
      ];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      {framed ? <rect width="64" height="64" rx="15" fill="#0f766e" /> : null}
      <g transform="translate(32 32.5) scale(0.8) translate(-32 -32.5)">
        {CARDS.map((rotate, i) => (
          <rect
            key={rotate}
            x="23"
            y="24"
            width="18"
            height="34"
            rx="6"
            fill={fills[i]!.fill}
            opacity={fills[i]!.opacity}
            transform={`rotate(${rotate} 32 58)`}
          />
        ))}
        <circle cx="32" cy="11" r="6.5" fill={framed ? "#67e8f9" : "#ffffff"} />
      </g>
    </svg>
  );
}
