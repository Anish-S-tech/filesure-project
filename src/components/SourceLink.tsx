import type { SourceRef } from '../types/report'
import { sourceLabel } from './sourceHelpers'

interface SourceLinkProps {
  source: SourceRef
  onInspect: (sourceIndex: number) => void
  tone?: 'light' | 'dark'
  className?: string
}

/** Quiet unboxed monospace citation link that opens the source filing inspector. */
export function SourceLink({ source, onInspect, tone = 'light', className = '' }: SourceLinkProps) {
  const toneClasses =
    tone === 'dark'
      ? 'text-[var(--color-brand-dark)] decoration-[var(--color-brand-dark)]/40 hover:text-white hover:decoration-white'
      : 'text-[var(--color-brand)] decoration-[var(--color-brand)]/35 hover:text-[var(--color-brand-strong)] hover:decoration-[var(--color-brand-strong)]'

  return (
    <button
      type="button"
      onClick={() => onInspect(source.index)}
      className={`font-mono text-[11.5px] underline underline-offset-[3px] cursor-pointer surface-transition whitespace-nowrap shrink-0 ${toneClasses} ${className}`}
      title={`Inspect original filing ${sourceLabel(source)} (array position ${source.index + 1})`}
    >
      {sourceLabel(source)}
    </button>
  )
}

interface SourceListProps {
  sources: readonly SourceRef[]
  onInspect: (sourceIndex: number) => void
  tone?: 'light' | 'dark'
  limit?: number
}

export function SourceLinks({ sources, onInspect, tone = 'light', limit = 6 }: SourceListProps) {
  if (sources.length === 0) return null
  const unique = [...new Map(sources.map((source) => [source.index, source])).values()]
  const shown = unique.slice(0, limit)
  const remainder = unique.length - shown.length

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {shown.map((source) => (
        <SourceLink key={source.index} source={source} onInspect={onInspect} tone={tone} />
      ))}
      {remainder > 0 && (
        <span
          className={`font-mono text-[11px] ${
            tone === 'dark' ? 'text-[var(--color-carbon-faint)]' : 'text-[var(--color-ink-faint)]'
          }`}
        >
          +{remainder} more
        </span>
      )}
    </span>
  )
}
