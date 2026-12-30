import type { ReactionKind } from '@syncteam/shared';
export function ReactionArt({ kind }: { kind: ReactionKind }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={'reaction-art reaction-' + kind}>
      {kind === 'heart' ? (
        <path
          className="reaction-body"
          d="M24 41 7 25C-5 11 13-1 24 12 35-1 53 11 41 25Z"
          fill="#f5a1d0"
          stroke="#171715"
          strokeWidth="2.5"
        />
      ) : kind === 'sparkle' ? (
        <g className="reaction-body" fill="#ffdc58" stroke="#171715" strokeWidth="2">
          <path d="m24 3 5 15 15 6-15 5-5 16-6-16-15-5 15-6Z" />
          <path className="reaction-detail" d="m40 2 2 4 4 2-4 2-2 4-2-4-4-2 4-2Z" />
        </g>
      ) : kind === 'question' ? (
        <g>
          <rect
            x="4"
            y="4"
            width="40"
            height="40"
            rx="11"
            fill="#7edcb5"
            stroke="#171715"
            strokeWidth="2"
          />
          <path
            className="reaction-body"
            d="M17 17c0-10 20-10 14 1-2 3-7 3-7 9"
            fill="none"
            stroke="#171715"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <rect className="reaction-detail" x="22" y="32" width="4" height="4" fill="#171715" />
        </g>
      ) : (
        <g className="reaction-body">
          <circle cx="24" cy="24" r="21" fill="#ffdc58" stroke="#171715" strokeWidth="2.5" />
          {kind === 'laugh' ? (
            <>
              <path
                d="m11 19 5-4 5 4m6 0 5-4 5 4"
                fill="none"
                stroke="#171715"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path className="reaction-detail" d="M12 26h24c0 16-24 16-24 0Z" fill="#171715" />
              <path d="M16 27h16v4H16Z" fill="#faf7ef" />
            </>
          ) : (
            <>
              <circle cx="15" cy="17" r="3" fill="#171715" />
              <circle cx="33" cy="17" r="3" fill="#171715" />
              <ellipse className="reaction-detail" cx="24" cy="32" rx="6" ry="8" fill="#171715" />
            </>
          )}
        </g>
      )}
    </svg>
  );
}
