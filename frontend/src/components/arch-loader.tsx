export function ArchLoader({ label = "Loading counts" }: { label?: string }) {
  return <span className="admin-arch-loader" role="status" aria-label={label}>
    <svg viewBox="0 0 44 48" fill="none" aria-hidden="true" focusable="false">
      <use className="admin-loader-arch" href="/brand-mark.svg#mark-outer" />
      <use className="admin-loader-arch" href="/brand-mark.svg#mark-middle" />
      <use className="admin-loader-arch" href="/brand-mark.svg#mark-inner" />
    </svg>
  </span>;
}
