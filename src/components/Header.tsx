interface HeaderProps {
  onOpenSources: () => void
  rawCount: number | null
}

const NAV_ITEMS = [
  { href: '#brief', label: 'Overview' },
  { href: '#financials', label: 'Numbers' },
  { href: '#journey', label: 'Year by year' },
  { href: '#audit', label: 'Checks' },
] as const

export function Header({ onOpenSources, rawCount }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-[var(--color-sheet)]/96 backdrop-blur-sm border-t-[2px] border-t-[var(--color-brand)] border-b border-b-[var(--color-rule)]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10 h-14 flex items-center justify-between gap-4 sm:gap-8">
        <a
          href="#brief"
          className="inline-flex items-baseline text-[var(--color-ink)] hover:text-[var(--color-brand-strong)] surface-transition shrink-0 whitespace-nowrap"
        >
          <h1 className="font-editorial text-[22px] font-semibold tracking-[-0.03em] leading-none">
            <span className="text-[var(--color-ink)]">File</span>
            <span className="text-[var(--color-brand)]">Sure</span>
          </h1>
        </a>

        <nav
          aria-label="Primary sections"
          className="hidden md:flex items-center gap-7 text-[13.5px] font-medium text-[var(--color-ink-muted)]"
        >
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="whitespace-nowrap shrink-0 py-1 hover:text-[var(--color-ink)] border-b-[1.5px] border-transparent hover:border-[var(--color-brand)] surface-transition"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <button
          type="button"
          onClick={onOpenSources}
          aria-haspopup="dialog"
          className="inline-flex items-center gap-2 px-4 py-1.5 text-[13px] font-medium bg-[var(--color-carbon)] text-[var(--color-carbon-ink)] hover:bg-[var(--color-brand-strong)] surface-transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Filings</span>
          {rawCount !== null && (
            <span className="font-mono text-[11px] opacity-75 tabular-nums">{rawCount}</span>
          )}
        </button>
      </div>
    </header>
  )
}
