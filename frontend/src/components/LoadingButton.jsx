// A primary button that shows a spinner and its "…ing" label while busy.
// Busy buttons stay disabled (same behaviour as before) but are not faded out.
export default function LoadingButton({ busy, busyLabel, children, className = 'btn', ...props }) {
  return (
    <button className={className} aria-busy={busy || undefined} {...props}>
      {busy && <span className="spinner" aria-hidden="true" />}
      <span>{busy ? busyLabel : children}</span>
    </button>
  );
}
