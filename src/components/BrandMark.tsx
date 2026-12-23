/**
 * The Siros mark (same shapes as brand/icon.svg, without the background): a sealed storage pit,
 * the Greek siros, with one grain in it. The startup splash in index.html draws the same shapes;
 * keep the two in step.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="196 158 632 706" aria-hidden="true" focusable="false">
      <rect x="352" y="170" width="320" height="64" rx="32" fill="#F4F1EA" />
      <path d="M430 306H594C594 436 796 506 796 676C796 786 716 822 620 822H404C308 822 228 786 228 676C228 506 430 436 430 306Z" fill="none" stroke="#F4F1EA" strokeWidth="60" strokeLinejoin="round" />
      <path d="M512 474C592 552 592 664 512 742C432 664 432 552 512 474Z" fill="#F0B429" />
      <path d="M512 548V668" stroke="var(--background, #0B0C10)" strokeWidth="16" strokeLinecap="round" />
    </svg>
  );
}

/** Mark + "Siros" word, for the top navigation. */
export function BrandLockup() {
  return (
    <span className="brand-lockup">
      <BrandMark className="brand-lockup-mark" />
      <span className="brand-lockup-word">Siros</span>
    </span>
  );
}
