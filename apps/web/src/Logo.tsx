export function Logo({ small = false, markOnly = false }: { small?: boolean; markOnly?: boolean }) {
  return (
    <div className={`logo ${small ? 'small' : ''}`}>
      <span className="logo-mark">
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path d="M12 12h13a5 5 0 0 1 0 10H15a5 5 0 0 0 0 10h13M28 6H15a5 5 0 0 0 0 10h10" />
        </svg>
      </span>
      {!markOnly && (
        <span>
          sync<span className="logo-light">team</span>
          <span className="logo-dot">.</span>
        </span>
      )}
    </div>
  );
}
