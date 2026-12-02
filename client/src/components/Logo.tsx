export function Logo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#2563eb" />
      <path d="M10 7h8l6 6v12a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" fill="#fff" />
      <path d="M18 7v6h6" fill="#bfdbfe" />
      <rect x="12" y="16" width="9" height="1.6" rx=".8" fill="#2563eb" />
      <rect x="12" y="20" width="6" height="1.6" rx=".8" fill="#2563eb" />
    </svg>
  );
}
