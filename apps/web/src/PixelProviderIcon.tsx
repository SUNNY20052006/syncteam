export function PixelProviderIcon({ provider }: { provider: 'google' | 'github' }) {
  return (
    <svg
      className="provider-icon"
      viewBox="0 0 16 16"
      width="20"
      height="20"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {provider === 'google' ? (
        <>
          <path fill="#ea4335" d="M5 1h6v2H5zM3 3h2v2H3zM11 3h2v2h-2z" />
          <path fill="#fbbc05" d="M1 5h2v6H1zM3 5h2v2H3z" />
          <path fill="#34a853" d="M3 9h2v4H3zM5 13h6v2H5zM11 11h2v2h-2z" />
          <path fill="#4285f4" d="M8 7h7v4h-2V9H8zM13 11h2v2h-2zM11 13h2v2h-2z" />
        </>
      ) : (
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M2 1h2v1h1v1h6V2h1V1h2v3h1v6h-1v1h-2v1h-1v3H5v-2H3v-1H2v-1H1V9h2v2h2v-1H3V9H2V4h1V3H2zM4 6v2h2V6zm6 0v2h2V6z"
        />
      )}
    </svg>
  );
}
