export function WorkbenchBrand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="34" height="34" fill="none">
          <path
            d="M13 46 L26 19 L39 46"
            stroke="var(--brand-house)"
            strokeWidth="5.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M26 42.2s-4.6-2.9-4.6-5.7c0-1.5 1.1-2.6 2.5-2.6.9 0 1.7.5 2.1 1.3.4-.8 1.2-1.3 2.1-1.3 1.4 0 2.5 1.1 2.5 2.6 0 2.8-4.6 5.7-4.6 5.7Z"
            fill="var(--brand-heart)"
          />
          <path
            d="M47.5 29 V46"
            stroke="var(--brand-house)"
            strokeWidth="5.2"
            strokeLinecap="round"
          />
          <path
            d="M47.5 13 L49.1 17.4 L53.5 19 L49.1 20.6 L47.5 25 L45.9 20.6 L41.5 19 L45.9 17.4 Z"
            fill="var(--brand-spark)"
          />
        </svg>
      </span>
      <span className="brand-wordmark">
        <strong>爱之家</strong><small>AI Workbench</small>
      </span>
    </span>
  );
}
