import { useState, type KeyboardEvent } from 'react'
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Finding, Insights, TimelineGap, TimelineYear, YearMetrics } from '../types/report'
import { formatCount, formatMoney, formatPercent } from '../utils/format'
import { SourceLinks } from './SourceLink'

interface CompanyJourneyProps {
  insights: Insights
  selectedYear: number | null
  onSelectYear: (startYear: number) => void
  onInspectSource: (sourceIndex: number) => void
}

function markerStyle(entry: TimelineYear): { label: string; className: string } {
  if (entry.findings.some((finding) => finding.code === 'unusual-figure')) {
    return {
      label: 'Needs a check',
      className:
        'w-2.5 h-2.5 rounded-full border-[1.6px] border-dashed border-[var(--color-amber-bright)] bg-[var(--color-amber-wash)]',
    }
  }
  if (!entry.metrics) {
    return {
      label: 'No accounts supplied',
      className:
        'w-2.5 h-2.5 rounded-full border-[1.5px] border-dashed border-[#768EA7] bg-[var(--color-canvas)]',
    }
  }
  if (entry.milestones.some((m) => m.kind === 'accounts-revised')) {
    return {
      label: 'Revised filing used',
      className:
        'w-2.5 h-2.5 rotate-45 border-[1.8px] border-[var(--color-brand)] bg-[var(--color-sheet)]',
    }
  }
  if (entry.metrics.profit.status === 'available' && entry.metrics.profit.paise < 0) {
    return {
      label: 'Loss reported',
      className: 'w-2.5 h-2.5 bg-[var(--color-loss)]',
    }
  }
  return {
    label: 'Profit reported',
    className: 'w-2.5 h-2.5 rounded-full bg-[var(--color-profit)]',
  }
}

function formatRupeesPerHundred(metrics: YearMetrics): string {
  if (metrics.margin.status !== 'available') return 'Not shown'
  const val = Math.abs(metrics.margin.percent).toFixed(2)
  return metrics.margin.percent < 0 ? `Lost ₹${val}` : `Kept ₹${val}`
}

function formatYearOverYear(metrics: YearMetrics): string {
  const { profitChange } = metrics
  if (profitChange.status === 'withheld') return 'Comparison skipped'
  if (profitChange.percent !== null) {
    return `${profitChange.percent > 0 ? '+' : ''}${formatPercent(profitChange.percent, 1)} profit`
  }
  return profitChange.movement.replaceAll('-', ' ')
}

function outlierFieldLabel(path: 'revenue' | 'profit'): string {
  return path === 'revenue' ? 'Revenue' : 'Profit or loss'
}

function ConsolidatedOutlierNotice({
  findings,
  onInspectSource,
}: {
  findings: readonly Extract<Finding, { code: 'unusual-figure' }>[]
  onInspectSource: (sourceIndex: number) => void
}) {
  const [showNotes, setShowNotes] = useState(false)
  const first = findings[0]!
  const directions = new Set(findings.map((f) => f.direction))
  const sharedDirection = directions.size === 1 ? first.direction : null
  const minRatio = Math.min(...findings.map((f) => f.thresholds.minimumRatio))
  const sharedUnits = first.fittingUnits.filter((unit) =>
    findings.every((f) => f.fittingUnits.includes(unit)),
  )
  const marginWithheld = findings.some((f) => f.withheld.includes('margin'))
  const fieldNames = findings.map((f) => f.path).join(' and ')

  const summaryParts: string[] = [
    sharedDirection
      ? `Both figures are at least ${minRatio}× ${sharedDirection} than in the nearest comparable years.`
      : `Both figures are far out of line with the nearest comparable years.`,
  ]
  if (sharedUnits.length > 0) {
    summaryParts.push(
      `A unit mix-up (${sharedUnits.join(' or ')}) is one possibility — the figures could also be genuine.`,
    )
    if (!marginWithheld) {
      summaryParts.push(
        'The margin is still shown because the same unit mix-up would affect both equally, though it rests on unverified figures.',
      )
    }
  } else {
    summaryParts.push('A unit mix-up or a genuine change are both possible.')
  }
  summaryParts.push('Reported figures are unchanged and should be verified.')

  return (
    <div className="p-3.5 sm:p-4 border text-[13px] leading-relaxed bg-[var(--color-amber-wash)]/75 border-[var(--color-amber-bright)]/35 min-w-0">
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle
          className="w-4 h-4 text-[var(--color-amber)] shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="space-y-1">
            <p className="font-medium text-[var(--color-ink)] break-words">
              Double-check the reported {fieldNames}
            </p>
            <p className="text-[var(--color-ink-muted)] break-words">{summaryParts.join(' ')}</p>
          </div>

          <ul className="divide-y divide-[var(--color-amber-bright)]/20 border-t border-[var(--color-amber-bright)]/25">
            {findings.map((finding) => {
              const uniqueUnits = finding.fittingUnits.filter((unit) => !sharedUnits.includes(unit))
              return (
                <li
                  key={finding.path}
                  className="py-2.5 last:pb-0 flex flex-col gap-1 text-[12px] text-[var(--color-ink-muted)] min-w-0"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="font-medium text-[var(--color-ink)]">
                      {outlierFieldLabel(finding.path)}
                    </span>
                    <span className="font-mono text-[11.5px] tabular-nums break-words">
                      {finding.comparisons
                        .map((c) => `vs. ${c.financialYear.label}: ${c.ratio.toFixed(1)}×`)
                        .join(' · ')}
                    </span>
                  </div>
                  {uniqueUnits.length > 0 && (
                    <p className="break-words">
                      Possible unit to check:{' '}
                      <span className="font-medium text-[var(--color-ink)]">
                        {uniqueUnits.join(' or ')}
                      </span>
                      .
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-0.5">
                    <span className="text-[11.5px] text-[var(--color-ink-faint)] capitalize">
                      {finding.direction} than nearby · {finding.confidence} confidence
                    </span>
                    <SourceLinks sources={finding.sources} onInspect={onInspectSource} />
                  </div>
                  {showNotes && (
                    <p className="pt-1 text-[12px] leading-relaxed text-[var(--color-ink-muted)] break-words">
                      {finding.message}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>

          <button
            type="button"
            aria-expanded={showNotes}
            onClick={() => setShowNotes((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-amber)] hover:text-[var(--color-ink)] cursor-pointer surface-transition"
          >
            <span>{showNotes ? 'Hide individual notes' : 'Show individual finding notes'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 surface-transition ${showNotes ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </div>
  )
}

function YearFindingNotice({
  finding,
  onInspectSource,
}: {
  finding: Finding
  onInspectSource: (sourceIndex: number) => void
}) {
  const isWarning =
    finding.code === 'unusual-figure' ||
    finding.code === 'conflicting-versions' ||
    finding.code === 'conflicting-id'
  const isRevised = finding.code === 'revised-filing'

  return (
    <div
      className={`p-3.5 sm:p-4 border text-[13px] leading-relaxed min-w-0 ${
        isWarning
          ? 'bg-[var(--color-amber-wash)]/75 border-[var(--color-amber-bright)]/35'
          : isRevised
            ? 'bg-[var(--color-brand-wash)]/80 border-[var(--color-brand)]/25'
            : 'bg-[var(--color-canvas)] border-[var(--color-rule)]'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {isWarning && (
          <AlertTriangle
            className="w-4 h-4 text-[var(--color-amber)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="font-medium text-[var(--color-ink)] break-words">
            {finding.code === 'unusual-figure'
              ? `Double-check the reported ${finding.path}`
              : finding.code === 'revised-filing'
                ? 'A revised filing replaced the earlier filing'
                : finding.code === 'missing-accounts'
                  ? 'No accounts were supplied for this year'
                  : finding.code.replaceAll('-', ' ')}
          </p>
          <p className="text-[var(--color-ink-muted)] break-words">{finding.message}</p>
          {finding.code === 'unusual-figure' && (
            <div className="text-[12px] text-[var(--color-ink-muted)] space-y-0.5 pt-0.5">
              <p className="font-mono tabular-nums break-words">
                {finding.comparisons
                  .map((c) => `vs. ${c.financialYear.label}: ${c.ratio.toFixed(1)}×`)
                  .join(' · ')}
              </p>
              {finding.fittingUnits.length > 0 && (
                <p className="break-words">
                  Worth checking if a different unit was meant (we did not change it):{' '}
                  <span className="font-medium text-[var(--color-ink)]">
                    {finding.fittingUnits.join(' or ')}
                  </span>
                  .
                </p>
              )}
            </div>
          )}
          <div className="pt-0.5">
            <SourceLinks sources={finding.sources} onInspect={onInspectSource} />
          </div>
        </div>
      </div>
    </div>
  )
}

function ChapterFolio({
  entry,
  prevLabel,
  nextLabel,
  onInspectSource,
  position,
  total,
  onPrev,
  onNext,
  showNavigation = true,
}: {
  entry: TimelineYear
  prevLabel: string | null
  nextLabel: string | null
  onInspectSource: (sourceIndex: number) => void
  position: number
  total: number
  onPrev: () => void
  onNext: () => void
  showNavigation?: boolean
}) {
  const [showWorkings, setShowWorkings] = useState(false)
  const { metrics, annualReturn, events, milestones, findings, financialYear } = entry
  const shareholders =
    annualReturn?.selected?.shareholders.status === 'valid'
      ? annualReturn.selected.shareholders.value
      : null
  const hasUnusual = findings.some((finding) => finding.code === 'unusual-figure')
  const marker = markerStyle(entry)
  const outlierFindings = findings.filter(
    (finding): finding is Extract<Finding, { code: 'unusual-figure' }> =>
      finding.code === 'unusual-figure',
  )
  const otherFindings = findings.filter((finding) => finding.code !== 'unusual-figure')

  return (
    <article className="bg-[var(--color-sheet)] border border-[var(--color-rule)] p-4 sm:p-8 lg:p-9 animate-folio-reveal min-w-0">
      <div className="pb-5 border-b border-[var(--color-ink)]">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-ink-faint)] mb-3.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-mono font-semibold text-[var(--color-ink)] tabular-nums">
              {financialYear.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <span className={marker.className} aria-hidden="true" />
              <span className={hasUnusual ? 'text-[var(--color-amber)] font-medium' : ''}>
                {marker.label}
              </span>
            </span>
          </div>
          <span className="font-mono text-[11px] tabular-nums">
            Year {position + 1} of {total}
          </span>
        </div>

        <h3 className="font-editorial text-[clamp(1.6rem,2.6vw,2.15rem)] leading-[1.14] tracking-[-0.02em] font-medium text-[var(--color-ink)]">
          {entry.headline.text}
        </h3>

        <p className="mt-3 text-[14.5px] sm:text-[15px] leading-[1.66] text-[var(--color-ink-muted)] max-w-[60ch]">
          {entry.detail.text}{' '}
          <SourceLinks sources={entry.detail.sources} onInspect={onInspectSource} limit={4} />
        </p>
      </div>

      {/* Plain-English financial snapshot */}
      {metrics ? (
        <div className="py-5 border-b border-[var(--color-rule)]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-6">
            <div>
              <p className="text-[12px] text-[var(--color-ink-faint)]">Yearly sales</p>
              <p
                className={`mt-1 font-editorial text-[26px] font-medium leading-tight tabular-nums ${
                  metrics.revenue.status === 'available' && metrics.revenue.cautions.length > 0
                    ? 'text-[var(--color-amber)]'
                    : 'text-[var(--color-ink)]'
                }`}
              >
                {metrics.revenue.status === 'available'
                  ? formatMoney(metrics.revenue.paise)
                  : 'Not shown'}
              </p>
              <p className="mt-1 text-[12px] text-[var(--color-ink-faint)]">
                {metrics.revenueGrowth.status === 'available'
                  ? `${metrics.revenueGrowth.percent > 0 ? '+' : ''}${formatPercent(metrics.revenueGrowth.percent, 1)} from prior year`
                  : metrics.revenueGrowth.reason === 'first-year'
                    ? 'First reported year'
                    : 'No comparison shown'}
              </p>
            </div>

            <div>
              <p className="text-[12px] text-[var(--color-ink-faint)]">
                {metrics.profit.status === 'available' && metrics.profit.paise < 0
                  ? 'Loss'
                  : 'Profit'}
              </p>
              <p
                className={`mt-1 font-editorial text-[26px] font-medium leading-tight tabular-nums ${
                  metrics.profit.status !== 'available'
                    ? 'text-[var(--color-ink-faint)]'
                    : metrics.profit.cautions.length > 0
                      ? 'text-[var(--color-amber)]'
                      : metrics.profit.paise < 0
                        ? 'text-[var(--color-loss)]'
                        : 'text-[var(--color-profit)]'
                }`}
              >
                {metrics.profit.status === 'available'
                  ? formatMoney(metrics.profit.paise)
                  : 'Not shown'}
              </p>
              <p className="mt-1 text-[12px] text-[var(--color-ink-faint)] first-letter:uppercase">
                {formatYearOverYear(metrics)}
              </p>
            </div>

            <div>
              <p className="text-[12px] text-[var(--color-ink-faint)]">Out of every ₹100 sold</p>
              <p
                className={`mt-1 font-editorial text-[26px] font-medium leading-tight tabular-nums ${
                  metrics.margin.status === 'available' && metrics.margin.cautions.length > 0
                    ? 'text-[var(--color-amber)]'
                    : metrics.margin.status === 'available'
                      ? 'text-[var(--color-ink)]'
                      : 'text-[var(--color-ink-faint)]'
                }`}
              >
                {formatRupeesPerHundred(metrics)}
              </p>
              <p className="mt-1 text-[12px] text-[var(--color-ink-faint)]">
                {metrics.margin.status === 'available'
                  ? `Net margin ${formatPercent(metrics.margin.percent)}`
                  : 'Withheld for accuracy'}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-expanded={showWorkings}
            aria-controls={`workings-${financialYear.startYear}`}
            onClick={() => setShowWorkings((prev) => !prev)}
            className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-brand)] hover:text-[var(--color-brand-strong)] cursor-pointer surface-transition"
          >
            <span>{showWorkings ? 'Hide calculation details' : 'How were these calculated?'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 surface-transition ${showWorkings ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {showWorkings && (
            <dl
              id={`workings-${financialYear.startYear}`}
              className="mt-4 pt-4 border-t border-[var(--color-rule)] grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12.5px] leading-relaxed text-[var(--color-ink-muted)] animate-folio-reveal"
            >
              <div>
                <dt className="font-medium text-[var(--color-ink)]">Sales</dt>
                <dd>
                  {metrics.revenue.status === 'available'
                    ? metrics.revenue.calculation
                    : metrics.revenue.message}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[var(--color-ink)]">Profit / loss</dt>
                <dd>
                  {metrics.profit.status === 'available'
                    ? metrics.profit.calculation
                    : metrics.profit.message}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[var(--color-ink)]">Share kept (margin)</dt>
                <dd>
                  {metrics.margin.status === 'available'
                    ? metrics.margin.calculation
                    : metrics.margin.message}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[var(--color-ink)]">Change from prior year</dt>
                <dd>
                  {metrics.revenueGrowth.status === 'available'
                    ? metrics.revenueGrowth.calculation
                    : metrics.revenueGrowth.message}
                </dd>
              </div>
            </dl>
          )}
        </div>
      ) : (
        <div className="py-5 border-b border-[var(--color-rule)] text-[14px] text-[var(--color-ink-muted)] leading-relaxed">
          No accounts were supplied for {financialYear.label}. Any other filings recorded between
          April and March appear below.
        </div>
      )}

      {/* Key events this year */}
      {(milestones.length > 0 || events.length > 0 || shareholders !== null) && (
        <div className="py-5 border-b border-[var(--color-rule)] space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-[var(--color-ink)]">
              Other filings this year
            </h4>
            {shareholders !== null && annualReturn?.selected && (
              <span className="text-[12px] text-[var(--color-ink-muted)]">
                {formatCount(shareholders)} shareholder{shareholders === 1 ? '' : 's'}
                <span aria-hidden="true" className="mx-1.5 text-[var(--color-rule-strong)]">
                  ·
                </span>
                <SourceLinks sources={[annualReturn.selected.source]} onInspect={onInspectSource} />
              </span>
            )}
          </div>

          {events.length > 0 ? (
            <ul className="divide-y divide-[var(--color-rule)]">
              {events.map((event) => (
                <li
                  key={event.filing.source.index}
                  className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-5 text-[14px]"
                >
                  <div className="min-w-0">
                    <p className="text-[var(--color-ink)] leading-snug">{event.text}</p>
                    {event.placedBy === 'filing-date' && (
                      <p className="text-[12px] text-[var(--color-ink-faint)] mt-0.5">
                        Placed here using its filing date (April–March convention).
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-[12px] text-[var(--color-ink-faint)]">
                    {event.filing.filed.status === 'valid' && (
                      <span className="font-mono tabular-nums">{event.filing.filed.value.iso}</span>
                    )}
                    <SourceLinks sources={[event.filing.source]} onInspect={onInspectSource} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-1.5 text-[13.5px] text-[var(--color-ink-muted)]">
              {milestones.map((m) => (
                <li key={`${m.kind}-${m.text}`}>{m.text}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Version trail */}
      {metrics && metrics.accounts.versions.length > 1 && (
        <div className="py-4 border-b border-[var(--color-rule)] flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] text-[var(--color-ink-muted)]">
          <span className="font-medium text-[var(--color-ink)]">Filed versions:</span>
          {metrics.accounts.versions.map((version) => {
            const isSelected = version === metrics.accounts.selected
            return (
              <span key={version.source.index} className="inline-flex items-center gap-1.5">
                <SourceLinks sources={[version.source]} onInspect={onInspectSource} />
                <span>{isSelected ? '(selected)' : '(earlier filing)'}</span>
              </span>
            )
          })}
        </div>
      )}

      {/* Year findings */}
      {findings.length > 0 && (
        <div className="pt-5 space-y-3">
          {outlierFindings.length > 1 ? (
            <ConsolidatedOutlierNotice
              findings={outlierFindings}
              onInspectSource={onInspectSource}
            />
          ) : (
            outlierFindings.map((finding, idx) => (
              <YearFindingNotice
                key={`${finding.code}-${idx}`}
                finding={finding}
                onInspectSource={onInspectSource}
              />
            ))
          )}
          {otherFindings.map((finding, idx) => (
            <YearFindingNotice
              key={`${finding.code}-${idx}`}
              finding={finding}
              onInspectSource={onInspectSource}
            />
          ))}
        </div>
      )}

      {/* Contextual prev/next navigation */}
      {showNavigation && (
        <div className="mt-7 pt-4 border-t border-[var(--color-rule)] flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onPrev}
            disabled={!prevLabel}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-brand-strong)] disabled:opacity-30 disabled:cursor-not-allowed surface-transition cursor-pointer whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span className="font-mono text-[12px] tabular-nums">{prevLabel ?? 'Start'}</span>
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!nextLabel}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-brand-strong)] disabled:opacity-30 disabled:cursor-not-allowed surface-transition cursor-pointer whitespace-nowrap"
          >
            <span className="font-mono text-[12px] tabular-nums">{nextLabel ?? 'Latest'}</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </article>
  )
}

function GapRow({
  gap,
  onInspectSource,
}: {
  gap: TimelineGap
  onInspectSource: (i: number) => void
}) {
  const span = gap.yearCount === 1 ? gap.from.label : `${gap.from.label} to ${gap.to.label}`
  return (
    <div className="py-3 px-3 bg-[var(--color-surface)]/80 border-y border-dashed border-[var(--color-rule-strong)] text-[12px] text-[var(--color-ink-faint)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-mono tabular-nums">{span}</span>
          <span aria-hidden="true" className="mx-1.5">
            ·
          </span>
          <span>{gap.headline.text}</span>
        </span>
        <SourceLinks sources={gap.headline.sources} onInspect={onInspectSource} limit={2} />
      </div>
    </div>
  )
}

export function CompanyJourney({
  insights,
  selectedYear,
  onSelectYear,
  onInspectSource,
}: CompanyJourneyProps) {
  const yearEntries = insights.timeline.filter(
    (entry): entry is TimelineYear => entry.kind === 'year',
  )
  if (yearEntries.length === 0) return null

  const activeIndex = Math.max(
    0,
    yearEntries.findIndex((entry) => entry.financialYear.startYear === selectedYear),
  )
  const activeEntry = yearEntries[activeIndex] ?? yearEntries[0]
  const prevEntry = yearEntries[activeIndex - 1] ?? null
  const nextEntry = yearEntries[activeIndex + 1] ?? null

  const maxRevenue = Math.max(
    ...yearEntries.map((entry) =>
      entry.metrics?.revenue.status === 'available' ? Math.abs(entry.metrics.revenue.paise) : 0,
    ),
    1,
  )

  const goPrev = () => {
    if (prevEntry) onSelectYear(prevEntry.financialYear.startYear)
  }

  const goNext = () => {
    if (nextEntry) onSelectYear(nextEntry.financialYear.startYear)
  }

  const handleTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      goNext()
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      goPrev()
    } else if (event.key === 'Home') {
      event.preventDefault()
      const first = yearEntries[0]
      if (first) onSelectYear(first.financialYear.startYear)
    } else if (event.key === 'End') {
      event.preventDefault()
      const last = yearEntries.at(-1)
      if (last) onSelectYear(last.financialYear.startYear)
    }
  }

  const progressPercent =
    yearEntries.length > 1 ? (activeIndex / (yearEntries.length - 1)) * 100 : 100

  return (
    <section
      id="journey"
      aria-labelledby="journey-heading"
      className="scroll-mt-14 bg-[var(--color-canvas)] py-14 sm:py-18"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--color-rule-strong)]">
          <div>
            <p className="text-[12px] font-medium text-[var(--color-ink-faint)] mb-1">
              Year by year
            </p>
            <h2
              id="journey-heading"
              className="font-editorial text-[clamp(1.75rem,3vw,2.45rem)] leading-[1.08] tracking-[-0.02em] font-medium text-[var(--color-ink)]"
            >
              The story, one year at a time
            </h2>
            <p className="mt-1.5 text-[13.5px] text-[var(--color-ink-muted)] max-w-[60ch]">
              Indian financial years run April to March. Use the timeline or arrow keys to step
              through each year.
            </p>
          </div>

          <div className="hidden lg:flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={goPrev}
              disabled={!prevEntry}
              aria-label="Previous financial year"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-brand-strong)] disabled:opacity-30 disabled:cursor-not-allowed surface-transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Previous</span>
            </button>
            <span aria-hidden="true" className="text-[var(--color-rule-strong)]">
              /
            </span>
            <button
              type="button"
              onClick={goNext}
              disabled={!nextEntry}
              aria-label="Next financial year"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-brand-strong)] disabled:opacity-30 disabled:cursor-not-allowed surface-transition cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Visual Horizontal Timeline with proportional mini sales bars */}
        <div
          className="hidden md:block pt-5 pb-5 mb-8 border-b border-[var(--color-rule)] overflow-x-auto no-scrollbar"
          onKeyDown={handleTrackKeyDown}
        >
          <div className="relative flex items-end justify-between min-w-[680px] px-1">
            <div
              aria-hidden="true"
              className="absolute left-8 right-8 bottom-[28px] h-[1px] bg-[var(--color-rule-strong)] overflow-hidden"
            >
              <div
                className="h-full bg-[var(--color-brand)] origin-left surface-transition"
                style={{ transform: `scaleX(${progressPercent / 100})` }}
              />
            </div>

            {yearEntries.map((entry) => {
              const isSelected = entry === activeEntry
              const marker = markerStyle(entry)
              const isFlagged = entry.findings.some((f) => f.code === 'unusual-figure')
              const isLoss =
                entry.metrics?.profit.status === 'available' && entry.metrics.profit.paise < 0
              const hasNonZeroRev =
                entry.metrics?.revenue.status === 'available' && entry.metrics.revenue.paise !== 0
              const miniBarPx =
                hasNonZeroRev && entry.metrics?.revenue.status === 'available'
                  ? Math.max(1.5, (Math.abs(entry.metrics.revenue.paise) / maxRevenue) * 36)
                  : 0

              return (
                <button
                  key={entry.financialYear.startYear}
                  type="button"
                  onClick={() => onSelectYear(entry.financialYear.startYear)}
                  aria-current={isSelected ? 'step' : undefined}
                  className="relative z-10 flex flex-col items-center gap-2 group cursor-pointer px-1.5"
                >
                  {/* Tiny sales silhouette above each node */}
                  <span className="h-[36px] flex items-end" aria-hidden="true">
                    {entry.metrics ? (
                      hasNonZeroRev ? (
                        <span
                          className={`w-[5px] surface-transition ${
                            isFlagged
                              ? 'bg-[var(--color-amber-bright)]/75 border border-dashed border-[var(--color-amber-bright)]'
                              : isLoss
                                ? 'bg-[var(--color-loss)]/75'
                                : isSelected
                                  ? 'bg-[var(--color-brand)]'
                                  : 'bg-[var(--color-ink)]/22 group-hover:bg-[var(--color-ink)]/55'
                          }`}
                          style={{ height: `${miniBarPx}px` }}
                        />
                      ) : (
                        <span className="w-[5px] h-0" />
                      )
                    ) : (
                      <span className="w-[5px] h-[14px] border border-dashed border-[#768EA7]" />
                    )}
                  </span>

                  <span
                    className={`flex items-center justify-center w-5 h-5 rounded-full surface-transition ${
                      isSelected
                        ? 'bg-[var(--color-canvas)] ring-[1.5px] ring-[var(--color-brand)] ring-offset-2 ring-offset-[var(--color-canvas)]'
                        : 'bg-[var(--color-canvas)]'
                    }`}
                  >
                    <span className={marker.className} aria-hidden="true" />
                  </span>
                  <span
                    className={`font-mono text-[10px] xl:text-[11px] tabular-nums whitespace-nowrap surface-transition ${
                      isSelected
                        ? 'text-[var(--color-ink)] font-semibold'
                        : 'text-[var(--color-ink-faint)] group-hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {entry.financialYear.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Desktop Spread */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-9 xl:gap-11 items-start">
          <ol className="lg:col-span-5 divide-y divide-[var(--color-rule)] border-b border-[var(--color-rule-strong)]">
            {insights.timeline.map((item) => {
              if (item.kind === 'gap') {
                return (
                  <li key={`gap-${item.from.startYear}`}>
                    <GapRow gap={item} onInspectSource={onInspectSource} />
                  </li>
                )
              }

              const indexLabel = String(yearEntries.indexOf(item) + 1).padStart(2, '0')
              const isSelected = item === activeEntry
              const marker = markerStyle(item)
              const firstMilestone = item.milestones[0]
              return (
                <li key={item.financialYear.startYear}>
                  <button
                    type="button"
                    onClick={() => onSelectYear(item.financialYear.startYear)}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`w-full text-left py-3.5 px-3 flex items-start gap-3.5 surface-transition cursor-pointer ${
                      isSelected ? 'bg-[var(--color-sheet)]' : 'hover:bg-[var(--color-sheet)]/55'
                    }`}
                  >
                    <span
                      className={`font-mono text-[11px] pt-1 w-5 shrink-0 tabular-nums ${
                        isSelected
                          ? 'text-[var(--color-brand)] font-semibold'
                          : 'text-[var(--color-ink-faint)]'
                      }`}
                    >
                      {indexLabel}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <span className={marker.className} aria-hidden="true" />
                          <span
                            className={`font-mono text-[11.5px] tabular-nums ${
                              isSelected
                                ? 'text-[var(--color-ink)] font-semibold'
                                : 'text-[var(--color-ink-faint)]'
                            }`}
                          >
                            {item.financialYear.label}
                          </span>
                        </span>
                        {item.metrics?.revenue.status === 'available' && (
                          <span className="font-mono text-[11.5px] text-[var(--color-ink-faint)] tabular-nums">
                            {formatMoney(item.metrics.revenue.paise)}
                          </span>
                        )}
                      </div>
                      <p
                        className={`mt-0.5 text-[14px] leading-snug ${
                          isSelected
                            ? 'text-[var(--color-ink)] font-semibold'
                            : 'text-[var(--color-ink)]/85'
                        }`}
                      >
                        {item.headline.text}
                      </p>
                      {firstMilestone && (
                        <p className="mt-0.5 text-[12px] text-[var(--color-ink-faint)] leading-snug">
                          {firstMilestone.text}
                          {item.milestones.length > 1
                            ? ` · +${item.milestones.length - 1} more`
                            : ''}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              )
            })}
          </ol>

          <div className="lg:col-span-7 lg:sticky lg:top-20">
            {activeEntry && (
              <ChapterFolio
                key={activeEntry.financialYear.startYear}
                entry={activeEntry}
                prevLabel={prevEntry?.financialYear.label ?? null}
                nextLabel={nextEntry?.financialYear.label ?? null}
                position={activeIndex}
                total={yearEntries.length}
                onPrev={goPrev}
                onNext={goNext}
                onInspectSource={onInspectSource}
              />
            )}
          </div>
        </div>

        {/* Mobile / Tablet Inline Accordion */}
        <ol className="lg:hidden divide-y divide-[var(--color-rule)] border-y border-[var(--color-rule-strong)] mt-6 md:mt-0 bg-[var(--color-sheet)]">
          {insights.timeline.map((item) => {
            if (item.kind === 'gap') {
              return (
                <li key={`m-gap-${item.from.startYear}`}>
                  <GapRow gap={item} onInspectSource={onInspectSource} />
                </li>
              )
            }

            const isExpanded = item === activeEntry
            const marker = markerStyle(item)
            const pos = yearEntries.indexOf(item)
            const firstMilestone = item.milestones[0]
            return (
              <li key={`m-${item.financialYear.startYear}`}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => onSelectYear(item.financialYear.startYear)}
                  className={`w-full text-left py-4 px-4 flex items-start gap-3 surface-transition cursor-pointer ${
                    isExpanded ? 'bg-[var(--color-canvas)]/70' : ''
                  }`}
                >
                  <span className="mt-1.5 shrink-0 flex items-center justify-center w-3 h-3">
                    <span className={marker.className} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] text-[var(--color-ink-faint)] tabular-nums">
                        {item.financialYear.label}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[var(--color-ink-faint)] surface-transition shrink-0 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-0.5 text-[15px] font-medium text-[var(--color-ink)] leading-snug">
                      {item.headline.text}
                    </p>
                    {firstMilestone && (
                      <p className="mt-1 text-[12px] text-[var(--color-ink-faint)]">
                        {firstMilestone.text}
                      </p>
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="p-2 sm:p-3 border-t border-[var(--color-rule)] bg-[var(--color-canvas)]/40">
                    <ChapterFolio
                      entry={item}
                      prevLabel={null}
                      nextLabel={null}
                      position={pos}
                      total={yearEntries.length}
                      onPrev={goPrev}
                      onNext={goNext}
                      onInspectSource={onInspectSource}
                      showNavigation={false}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}
