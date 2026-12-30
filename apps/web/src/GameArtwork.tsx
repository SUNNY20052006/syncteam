import type { GameMode } from '@syncteam/shared';
export function GameArtwork({ mode }: { mode: GameMode }) {
  return (
    <svg
      className="game-doodle"
      viewBox="0 0 120 84"
      fill="none"
      stroke="#171715"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {mode === 'secret-reveal' ? (
        <>
          <path d="M8 15l42-4 5 58-43 4z" fill="#ffdc58" />
          <path d="M67 13l43 5-7 56-43-5z" fill="#f5a1d0" />
          <path
            d="M29 49c-8-10-12-14-9-19 5-8 14-2 12 4 2-10 13-9 14-1 1 5-5 12-12 17z"
            fill="#faf7ef"
          />
          <path d="M82 31c7-9 20-2 10 6-5 3-6 4-6 8M85 53h1M56 5v6M54 76v5M13 11l-3-5M110 10l4-5" />
        </>
      ) : mode === 'draw-together' ? (
        <>
          <path d="M19 17h79v56H19z" fill="#faf7ef" />
          <path d="M58 60V41M58 50l-13-5 7 10M59 57l14-9-7 13" />
          <path
            d="M53 24c-13-15-24 5-10 10-15 11 2 25 11 12 7 14 25 2 14-9 16-6 6-23-5-15"
            fill="#f5a1d0"
          />
          <circle cx="58" cy="33" r="7" fill="#ffdc58" />
          <path d="M3 66l18-17 6 6L9 72l-8 2z" fill="#7edcb5" />
          <path d="M95 29l17-16 6 6-17 17-8 2z" fill="#a4ccef" />
        </>
      ) : (
        <>
          <path d="M16 14h78v59H16z" fill="#faf7ef" />
          <path d="M38 30l-7-11 15 6M68 29l10-11-3 17" fill="#f5a1d0" />
          <ellipse cx="55" cy="43" rx="23" ry="20" fill="#b6dca2" />
          <circle cx="46" cy="40" r="2" />
          <circle cx="63" cy="40" r="2" />
          <path d="M46 49q9 9 18-1M42 61l-4 11M68 60l5 12" />
          <path d="M99 6q17 9 9 24M108 23v9h-9M9 44Q0 52 8 63M2 59l7 6 5-7" />
          <path d="M88 63l17-18 6 5-17 18-8 2z" fill="#ffdc58" />
        </>
      )}
    </svg>
  );
}
