import { useState } from 'react'
import type { Insights, TimelineGap, TimelineYear } from '../types/report'
import { formatMoney } from '../utils/format'
import { shortYearLabel } from './sourceHelpers'

interface SpineEntry {
  startYear: number
  label: string
  shortLabel: string
  headline: string
  isGap: boolean
  isRevised: boolean
  isFlagged: boolean
  outlierDirection: 'lower' | 'higher' | null
  isLoss: boolean
  revenuePaise: number | null
  profitPaise: number | null
}

function buildSpines(timeline: Insights['timeline']): SpineEntry[] {
  const map = new Map<number, SpineEntry>()

  const pushGap = (gap: TimelineGap) => {
    const limit = Math.min(gap.yearCount, 20)
    for (let offset = 0; offset < limit; offset++) {
      const startYear = gap.from.startYear + offset
      const start = String(startYear).padStart(4, '0')
      const end = String((startYear + 1) % 100).padStart(2, '0')
      const fy = { startYear, key: `${start}-${end}`, label: `FY ${start}–${end}` }
      map.set(startYear, {
        startYear,
        label: fy.label,
        shortLabel: shortYearLabel(fy),
        headline: gap.headline.text,
        isGap: true,
        isRevised: false,
        isFlagged: false,
        outlierDirection: null,
        isLoss: false,
        revenuePaise: null,
        profitPaise: null,
      })
    }
  }

  for (const entry of timeline) {
    if (entry.kind === 'gap') {
      pushGap(entry)
      continue
    }
    const year: TimelineYear = entry
    const rev = year.metrics?.revenue.status === 'available' ? year.metrics.revenue : null
    const prof = year.metrics?.profit.status === 'available' ? year.metrics.profit : null
    const outlier = year.findings.find((f) => f.code === 'unusual-figure')
    const isFlagged = Boolean(
      outlier || rev?.cautions.some((c) => 'code' in c && c.code === 'unusual-figure'),
    )
    const isRevised = year.milestones.some((m) => m.kind === 'accounts-revised')
    map.set(year.financialYear.startYear, {
      startYear: year.financialYear.startYear,
      label: year.financialYear.label,
      shortLabel: shortYearLabel(year.financialYear),
      headline: year.headline.text,
      isGap: !year.metrics,
      isRevised,
      isFlagged,
      outlierDirection: outlier && outlier.code === 'unusual-figure' ? outlier.direction : null,
      isLoss: prof !== null && prof.paise < 0,
      revenuePaise: rev ? rev.paise : null,
      profitPaise: prof ? prof.paise : null,
    })
  }

  return [...map.values()].sort((a, b) => a.startYear - b.startYear)
}

function spineStatusText(spine: SpineEntry): string {
  if (spine.isGap) return 'No accounts supplied'
  if (spine.isFlagged) {
    if (spine.outlierDirection === 'lower') return 'Unusually low · verify'
    if (spine.outlierDirection === 'higher') return 'Unusually high · verify'
    return 'Unusual figure · verify'
  }
  if (spine.isLoss) return 'Loss reported'
  if (spine.isRevised) return 'Revised filing used'
  return 'Profit reported'
}

interface AnnualSpineShelfProps {
  timeline: Insights['timeline']
  selectedYear: number | null
  onSelectYear: (startYear: number, scrollToJourney?: boolean) => void
}

/**
 * Interactive shelf of yearly filing spines sized proportionally to actual sales,
 * with a companion profit/loss sign marker beneath each year on a shared baseline.
 */
export function AnnualSpineShelf({ timeline, selectedYear, onSelectYear }: AnnualSpineShelfProps) {
  const spines = buildSpines(timeline)
  const [hoveredYear, setHoveredYear] = useState<number | null>(null)

  if (spines.length === 0) return null

  const rawMaxRev = Math.max(
    ...spines
      .filter((s) => !s.isGap && s.revenuePaise !== null)
      .map((s) => Math.abs(s.revenuePaise!)),
    0,
  )
  const hasPositiveScale = rawMaxRev > 0
  const maxRev = hasPositiveScale ? rawMaxRev : 1

  const activeSpine =
    spines.find((s) => s.startYear === hoveredYear) ??
    spines.find((s) => s.startYear === selectedYear) ??
    spines.findLast((s) => !s.isGap && s.revenuePaise !== null) ??
    spines.at(-1) ??
    null

  return (
    <figure
      className="flex flex-col justify-between h-full min-w-0"
      aria-label="Interactive yearly sales bars from first filing to latest"
    >
      {/* Dynamic plain-English readout */}
      {activeSpine && (
        <div className="flex items-end justify-between gap-4 pb-3 border-b border-[var(--color-rule)] min-h-[52px]">
          <div className="min-w-0">
            <p className="text-[12px] text-[var(--color-ink-faint)] flex flex-wrap items-center gap-x-2">
              <span className="font-mono font-semibold text-[var(--color-ink)] tabular-nums">
                {activeSpine.label}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  activeSpine.isFlagged
                    ? 'text-[var(--color-amber)] font-medium'
                    : activeSpine.isLoss
                      ? 'text-[var(--color-loss)] font-medium'
                      : activeSpine.isRevised
                        ? 'text-[var(--color-brand)] font-medium'
                        : ''
                }
              >
                {spineStatusText(activeSpine)}
              </span>
            </p>
            <p className="text-[13px] text-[var(--color-ink-muted)] truncate mt-0.5">
              {activeSpine.headline}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p
              className={`font-mono text-[15.5px] font-semibold tabular-nums leading-tight ${
                activeSpine.isFlagged
                  ? 'text-[var(--color-amber)]'
                  : activeSpine.isGap || activeSpine.revenuePaise === null
                    ? 'text-[var(--color-ink-faint)]'
                    : 'text-[var(--color-ink)]'
              }`}
            >
              {activeSpine.revenuePaise !== null ? formatMoney(activeSpine.revenuePaise) : '—'}
            </p>
            {activeSpine.profitPaise !== null && !activeSpine.isFlagged && (
              <p
                className={`font-mono text-[10.5px] tabular-nums mt-0.5 ${
                  activeSpine.isLoss ? 'text-[var(--color-loss)]' : 'text-[var(--color-profit)]'
                }`}
              >
                {activeSpine.isLoss ? 'Loss ' : 'Profit '}
                {formatMoney(Math.abs(activeSpine.profitPaise))}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Architectural spine bars on a shared zero baseline */}
      <div
        className="relative pt-6 pb-1.5 flex items-end justify-between gap-1.5 sm:gap-2.5 flex-1 min-h-[196px] max-h-[240px]"
        role="group"
        aria-label="Select a year to read what happened"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-6 bottom-9 flex flex-col justify-between"
        >
          <div className="border-t border-dashed border-[var(--color-rule)]" />
          <div className="border-t border-dashed border-[var(--color-rule)]" />
          <div className="border-t border-[var(--color-ink)]/75" />
        </div>

        {spines.map((spine, idx) => {
          const isActive = activeSpine?.startYear === spine.startYear
          const isSelected = selectedYear === spine.startYear
          const hasNonZeroRevenue =
            !spine.isGap && spine.revenuePaise !== null && spine.revenuePaise !== 0
          const isNegativeRevenue =
            !spine.isGap && spine.revenuePaise !== null && spine.revenuePaise < 0
          const rawRatio =
            hasPositiveScale && spine.revenuePaise !== null
              ? Math.abs(spine.revenuePaise) / maxRev
              : 0
          const heightPct = spine.isGap ? 68 : rawRatio * 100
          const isTinyBar = !spine.isGap && hasNonZeroRevenue && heightPct < 6

          const spineFill = spine.isGap
            ? 'bg-[var(--color-canvas)] border border-dashed border-[var(--color-rule-strong)]'
            : spine.isFlagged
              ? isTinyBar
                ? 'bg-[var(--color-amber-bright)] border border-[var(--color-amber-bright)]'
                : 'bg-[var(--color-amber-wash)] border border-dashed border-[var(--color-amber-bright)]'
              : isActive
                ? 'bg-[var(--color-carbon)] border border-[var(--color-carbon)]'
                : spine.isLoss
                  ? 'bg-[var(--color-loss)] border border-[var(--color-loss)]'
                  : spine.isRevised
                    ? 'bg-[var(--color-brand)] border border-[var(--color-brand)]'
                    : 'bg-[#263547] border border-[#263547]'

          const showTickMobile = idx === 0 || idx === spines.length - 1 || spine.isGap
          const showTickDesktop =
            showTickMobile || spine.isFlagged || spine.isRevised || spine.isLoss || isActive

          return (
            <button
              key={spine.startYear}
              type="button"
              onMouseEnter={() => setHoveredYear(spine.startYear)}
              onMouseLeave={() => setHoveredYear(null)}
              onFocus={() => setHoveredYear(spine.startYear)}
              onBlur={() => setHoveredYear(null)}
              onClick={() => onSelectYear(spine.startYear, true)}
              aria-pressed={isSelected}
              aria-label={`${spine.label}: ${
                spine.revenuePaise !== null
                  ? `${isNegativeRevenue ? 'negative sales' : 'sales'} ${formatMoney(spine.revenuePaise)}`
                  : 'no accounts supplied'
              }. ${spineStatusText(spine)}. Click to open this year.`}
              className="relative z-10 flex-1 h-full flex flex-col justify-end items-center group cursor-pointer focus-visible:outline-offset-4"
            >
              <div className="relative w-full flex-1 flex items-end justify-center pb-0.5">
                {spine.isGap || hasNonZeroRevenue ? (
                  <div
                    className={`relative w-full max-w-[44px] surface-transition ${spineFill} ${
                      isActive && !spine.isGap && !spine.isFlagged && !isTinyBar
                        ? '-translate-y-1'
                        : ''
                    } ${
                      !isActive && !spine.isGap && !spine.isFlagged
                        ? 'opacity-82 group-hover:opacity-100'
                        : ''
                    }`}
                    style={{
                      height: `${heightPct}%`,
                      minHeight: hasNonZeroRevenue ? '2px' : undefined,
                    }}
                  >
                    {spine.isRevised && !spine.isGap && (
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rotate-45 bg-[var(--color-sheet)] border-[1.5px] border-[var(--color-brand)] absolute -top-1.5 left-1/2 -translate-x-1/2"
                      />
                    )}

                    {spine.isGap && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 flex items-center justify-center overflow-hidden"
                      >
                        <span className="font-mono text-[8.5px] tracking-[0.01em] text-[var(--color-ink-faint)] -rotate-90 whitespace-nowrap select-none">
                          No accounts
                        </span>
                      </span>
                    )}

                    {spine.isFlagged && (
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full bg-[var(--color-amber)] absolute left-1/2 -translate-x-1/2 ${
                          isTinyBar ? '-top-2.5' : 'top-1/2 -translate-y-1/2'
                        }`}
                      />
                    )}
                  </div>
                ) : null}
              </div>

              {/* Quiet profit/loss sign marker directly on baseline */}
              <span
                aria-hidden="true"
                className={`mt-1.5 w-full max-w-[18px] h-[2px] surface-transition ${
                  spine.isGap
                    ? 'bg-transparent'
                    : spine.isFlagged
                      ? 'bg-[var(--color-amber-bright)]'
                      : spine.isLoss
                        ? 'bg-[var(--color-loss)]'
                        : isSelected || isActive
                          ? 'bg-[var(--color-brand)]'
                          : 'bg-[var(--color-profit)]/75'
                }`}
              />
              <span
                className={`mt-1 font-mono text-[9.5px] tabular-nums leading-none whitespace-nowrap h-4 flex items-center justify-center surface-transition ${
                  showTickMobile
                    ? 'opacity-100'
                    : showTickDesktop
                      ? 'opacity-0 sm:opacity-100'
                      : 'opacity-0 sm:group-hover:opacity-100'
                } ${
                  isActive
                    ? 'text-[var(--color-ink)] font-semibold'
                    : 'text-[var(--color-ink-faint)]'
                }`}
              >
                {spine.shortLabel}
              </span>
            </button>
          )
        })}
      </div>

      <figcaption className="mt-1.5 pt-2.5 border-t border-[var(--color-rule)] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[var(--color-ink-faint)]">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Sales by year — select a bar</span>
          <span className="hidden sm:inline-flex items-center gap-1.5">
            <span className="w-2 h-2 bg-[var(--color-loss)] inline-block" aria-hidden="true" />
            Loss-making year
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5">
            <span className="w-2 h-2 bg-[var(--color-brand)] inline-block" aria-hidden="true" />
            Revised
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 border border-dashed border-[var(--color-amber-bright)] bg-[var(--color-amber-wash)] inline-block"
              aria-hidden="true"
            />
            Needs checking
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 border border-dashed border-[var(--color-rule-strong)] bg-[var(--color-canvas)] inline-block"
              aria-hidden="true"
            />
            No accounts
          </span>
        </span>
        {hasPositiveScale && (
          <span className="font-mono tabular-nums">Peak {formatMoney(maxRev)}</span>
        )}
      </figcaption>
    </figure>
  )
}
