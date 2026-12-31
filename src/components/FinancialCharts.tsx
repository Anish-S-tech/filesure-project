import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertTriangle, ArrowDownRight } from 'lucide-react'
import type { Insights, SourceRef, TimelineGap, TimelineYear } from '../types/report'
import { formatMoney, formatPercent } from '../utils/format'
import { SourceLinks } from './SourceLink'
import { shortYearLabel } from './sourceHelpers'

interface FinancialChartsProps {
  insights: Insights
  selectedYear: number | null
  onSelectYear: (startYear: number, scrollToJourney?: boolean) => void
  onInspectSource: (sourceIndex: number) => void
}

interface ChartPoint {
  startYear: number
  label: string
  shortLabel: string
  headline: string
  milestoneSummary: string | null
  isGap: boolean
  isRevised: boolean
  hasRevenueCaution: boolean
  hasProfitCaution: boolean
  outlierDirection: 'lower' | 'higher' | null
  revenuePaise: number | null
  reliableRevenuePaise: number | null
  suspectRevenuePaise: number | null
  profitPaise: number | null
  profitIsLoss: boolean
  keptPerHundredText: string
  revenueGrowthText: string
  sources: SourceRef[]
}

function buildChartSeries(insights: Insights): ChartPoint[] {
  const byYear = new Map<number, ChartPoint>()

  for (const entry of insights.timeline) {
    if (entry.kind === 'gap') {
      expandGap(entry, byYear)
      continue
    }

    const fy = entry.financialYear
    const metrics = entry.metrics
    const revAvailable = metrics?.revenue.status === 'available' ? metrics.revenue : null
    const profAvailable = metrics?.profit.status === 'available' ? metrics.profit : null

    const outlier = entry.findings.find((f) => f.code === 'unusual-figure')
    const hasRevenueCaution = Boolean(
      revAvailable?.cautions.some(
        (caution) => 'code' in caution && caution.code === 'unusual-figure',
      ) ||
      (revAvailable !== null && revAvailable.paise < 0),
    )
    const hasProfitCaution = Boolean(
      profAvailable?.cautions.some(
        (caution) => 'code' in caution && caution.code === 'unusual-figure',
      ),
    )
    const isRevised = entry.milestones.some((milestone) => milestone.kind === 'accounts-revised')

    const sourceMap = new Map<number, SourceRef>()
    for (const src of [...(revAvailable?.sources ?? []), ...(profAvailable?.sources ?? [])]) {
      if (!sourceMap.has(src.index)) sourceMap.set(src.index, src)
    }

    const keptPerHundredText =
      metrics?.margin.status === 'available'
        ? metrics.margin.percent < 0
          ? `Lost ₹${Math.abs(metrics.margin.percent).toFixed(2)}`
          : `Kept ₹${Math.abs(metrics.margin.percent).toFixed(2)}`
        : 'Not shown'

    const milestoneSummary =
      entry.milestones.length > 0
        ? entry.milestones
            .slice(0, 2)
            .map((m) => m.text)
            .join(' · ')
        : null

    byYear.set(fy.startYear, {
      startYear: fy.startYear,
      label: fy.label,
      shortLabel: shortYearLabel(fy),
      headline: entry.headline.text,
      milestoneSummary,
      isGap: !metrics,
      isRevised,
      hasRevenueCaution,
      hasProfitCaution,
      outlierDirection: outlier && outlier.code === 'unusual-figure' ? outlier.direction : null,
      revenuePaise: revAvailable ? revAvailable.paise : null,
      reliableRevenuePaise: revAvailable && !hasRevenueCaution ? revAvailable.paise : null,
      suspectRevenuePaise: revAvailable && hasRevenueCaution ? revAvailable.paise : null,
      profitPaise: profAvailable ? profAvailable.paise : null,
      profitIsLoss: profAvailable !== null && profAvailable.paise < 0,
      keptPerHundredText,
      revenueGrowthText:
        metrics?.revenueGrowth.status === 'available'
          ? `${metrics.revenueGrowth.percent > 0 ? '+' : ''}${formatPercent(metrics.revenueGrowth.percent, 1)}`
          : (metrics?.revenueGrowth.message ?? 'No accounts'),
      sources: [...sourceMap.values()],
    })
  }

  return [...byYear.values()].sort((a, b) => a.startYear - b.startYear)
}

function expandGap(gap: TimelineGap, target: Map<number, ChartPoint>) {
  const limit = Math.min(gap.yearCount, 20)
  for (let offset = 0; offset < limit; offset++) {
    const startYear = gap.from.startYear + offset
    const start = String(startYear).padStart(4, '0')
    const end = String((startYear + 1) % 100).padStart(2, '0')
    const fy = { startYear, key: `${start}-${end}`, label: `FY ${start}–${end}` }
    target.set(startYear, {
      startYear,
      label: fy.label,
      shortLabel: shortYearLabel(fy),
      headline: gap.headline.text,
      milestoneSummary: null,
      isGap: true,
      isRevised: false,
      hasRevenueCaution: false,
      hasProfitCaution: false,
      outlierDirection: null,
      revenuePaise: null,
      reliableRevenuePaise: null,
      suspectRevenuePaise: null,
      profitPaise: null,
      profitIsLoss: false,
      keptPerHundredText: 'Not shown',
      revenueGrowthText: 'No accounts supplied',
      sources: [],
    })
  }
}

interface ChartLayout {
  isNarrow: boolean
  isTiny: boolean
  isMedium: boolean
  xKey: 'shortLabel' | 'label'
  xAngle: number
  xHeight: number
  xFontSize: number
  xPad: number
  yWidth: number
  yFontSize: number
  marginRight: number
  marginLeft: number
  marginBottom: number
}

function computeChartLayout(width: number, pointCount: number): ChartLayout {
  const safeCount = Math.max(pointCount, 1)

  if (width > 0 && width < 380) {
    return {
      isNarrow: true,
      isTiny: true,
      isMedium: false,
      xKey: 'shortLabel',
      xAngle: -50,
      xHeight: 62,
      xFontSize: 9.5,
      xPad: 10,
      yWidth: 64,
      yFontSize: 9.5,
      marginRight: 16,
      marginLeft: 4,
      marginBottom: 18,
    }
  }
  if (width > 0 && width < 520) {
    return {
      isNarrow: true,
      isTiny: false,
      isMedium: false,
      xKey: 'shortLabel',
      xAngle: -40,
      xHeight: 54,
      xFontSize: 10,
      xPad: 14,
      yWidth: 64,
      yFontSize: 10,
      marginRight: 20,
      marginLeft: 4,
      marginBottom: 16,
    }
  }
  if (width > 0 && width < 820) {
    const plotWidth = Math.max(width - 90 - 6 - 24, 200)
    const canUseFullLabel = plotWidth / safeCount >= 76
    return {
      isNarrow: false,
      isTiny: false,
      isMedium: true,
      xKey: canUseFullLabel ? 'label' : 'shortLabel',
      xAngle: canUseFullLabel ? 0 : -28,
      xHeight: canUseFullLabel ? 38 : 48,
      xFontSize: 10.5,
      xPad: Math.min(28, Math.max(16, Math.round(plotWidth / safeCount / 2))),
      yWidth: 90,
      yFontSize: 10.5,
      marginRight: 24,
      marginLeft: 6,
      marginBottom: canUseFullLabel ? 12 : 16,
    }
  }
  const plotWidth = Math.max(width - 96 - 8 - 28, 200)
  const canUseFullLabel = plotWidth / safeCount >= 78
  const xPad = Math.min(44, Math.max(26, Math.round(plotWidth / safeCount / 2)))
  return {
    isNarrow: false,
    isTiny: false,
    isMedium: false,
    xKey: canUseFullLabel ? 'label' : 'shortLabel',
    xAngle: 0,
    xHeight: 38,
    xFontSize: 11,
    xPad,
    yWidth: 96,
    yFontSize: 11,
    marginRight: 28,
    marginLeft: 8,
    marginBottom: 12,
  }
}

function useChartContainerWidth() {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(window.innerWidth - 32, 900) : 900,
  )

  const ref = useCallback((el: HTMLDivElement | null) => {
    setNode(el)
  }, [])

  useEffect(() => {
    if (!node) return
    const update = (nextWidth: number) => {
      if (nextWidth > 0) setWidth(Math.round(nextWidth))
    }
    update(node.getBoundingClientRect().width)

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) update(entry.contentRect.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])

  return { ref, width }
}

interface GapLabelProps {
  viewBox?: { x?: number; y?: number; width?: number; height?: number }
}

/** Width-aware SVG label ensuring "No accounts" never abbreviates or clips. */
function GapAreaLabel({ viewBox }: GapLabelProps) {
  const x = viewBox?.x ?? 0
  const y = viewBox?.y ?? 0
  const width = viewBox?.width ?? 0
  const height = viewBox?.height ?? 0
  if (width <= 0 || height <= 0) return null

  const cx = x + width / 2
  const cy = y + height / 2

  if (width >= 76) {
    return (
      <text
        x={cx}
        y={y + 18}
        textAnchor="middle"
        fill="#E2D9EC"
        fontSize={10}
        fontFamily="IBM Plex Mono, monospace"
      >
        No accounts
      </text>
    )
  }

  if (width >= 50) {
    return (
      <text
        x={cx}
        y={y + 16}
        textAnchor="middle"
        fill="#E2D9EC"
        fontSize={9.5}
        fontFamily="IBM Plex Mono, monospace"
      >
        <tspan x={cx} dy="0">
          No
        </tspan>
        <tspan x={cx} dy="12">
          accounts
        </tspan>
      </text>
    )
  }

  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      dominantBaseline="central"
      fill="#E2D9EC"
      fontSize={9.5}
      fontFamily="IBM Plex Mono, monospace"
      transform={`rotate(-90 ${cx} ${cy})`}
    >
      No accounts
    </text>
  )
}

interface CustomTooltipProps {
  active?: boolean
  payload?: readonly { payload?: ChartPoint }[]
  focus: 'revenue' | 'profit'
}

/** Crisp darkroom floating tooltip with evidence-accurate wording. */
function ChartTooltip({ active, payload, focus }: CustomTooltipProps) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null

  const outlierNote =
    point.outlierDirection === 'lower'
      ? 'Far lower than nearby years — verify before comparing.'
      : point.outlierDirection === 'higher'
        ? 'Far higher than nearby years — verify before comparing.'
        : 'Out of line with nearby years — verify before comparing.'

  return (
    <div className="bg-[#241433] border border-[#442C5E] text-[var(--color-carbon-ink)] px-3.5 py-3 max-w-[264px] text-[12px]">
      <div className="flex items-baseline justify-between gap-4 pb-1.5 mb-2 border-b border-[var(--color-carbon-rule)]">
        <span className="font-mono font-semibold text-white tabular-nums">{point.label}</span>
        {point.isRevised && (
          <span className="text-[11px] font-medium text-[var(--color-brand-dark)]">Revised</span>
        )}
        {point.isGap && (
          <span className="text-[11px] font-medium text-[var(--color-carbon-faint)]">
            No accounts
          </span>
        )}
        {(point.hasRevenueCaution || point.hasProfitCaution) && (
          <span className="text-[11px] font-medium text-[var(--color-amber-dark)]">Verify</span>
        )}
      </div>

      {point.isGap ? (
        <p className="text-[var(--color-carbon-muted)] leading-snug">
          No accounts appear in the supplied filings for this financial year.
        </p>
      ) : (
        <>
          <dl className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-5">
              <dt className="text-[var(--color-carbon-faint)]">Sales</dt>
              <dd
                className={`font-mono tabular-nums font-medium ${
                  point.hasRevenueCaution ? 'text-[var(--color-amber-dark)]' : 'text-white'
                }`}
              >
                {point.revenuePaise !== null ? formatMoney(point.revenuePaise) : 'Not shown'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-5">
              <dt className="text-[var(--color-carbon-faint)]">
                {point.profitIsLoss ? 'Loss' : 'Profit'}
              </dt>
              <dd
                className={`font-mono tabular-nums font-medium ${
                  point.hasProfitCaution
                    ? 'text-[var(--color-amber-dark)]'
                    : point.profitIsLoss
                      ? 'text-[var(--color-loss-dark)]'
                      : 'text-[var(--color-profit-dark)]'
                }`}
              >
                {point.profitPaise !== null ? formatMoney(point.profitPaise) : 'Not shown'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-5 pt-1.5 border-t border-[var(--color-carbon-rule)]">
              <dt className="text-[var(--color-carbon-faint)]">
                {focus === 'revenue' ? 'Change from prior year' : 'Per ₹100 sales'}
              </dt>
              <dd className="text-right font-mono text-[11.5px] text-[var(--color-carbon-ink)] tabular-nums">
                {focus === 'revenue'
                  ? point.revenueGrowthText.length > 16
                    ? 'Not shown'
                    : point.revenueGrowthText
                  : point.keptPerHundredText}
              </dd>
            </div>
          </dl>
          <p className="mt-2 pt-1.5 border-t border-[var(--color-carbon-rule)] text-[11.5px] text-[var(--color-carbon-muted)] leading-snug">
            {point.headline}
          </p>
        </>
      )}

      {(point.hasRevenueCaution || point.hasProfitCaution) && (
        <p className="mt-2 pt-2 border-t border-[var(--color-carbon-rule)] text-[11px] leading-snug text-[var(--color-amber-dark)] flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{outlierNote}</span>
        </p>
      )}
    </div>
  )
}

interface CustomDotProps {
  cx?: number
  cy?: number
  payload?: ChartPoint
  selectedYear: number | null
  kind: 'reliable' | 'suspect'
}

function RevenueDot({ cx, cy, payload, selectedYear, kind }: CustomDotProps) {
  if (cx === undefined || cy === undefined || !payload) return null
  const isSelected = payload.startYear === selectedYear

  if (kind === 'suspect') {
    return (
      <g style={{ cursor: 'pointer' }}>
        <circle
          cx={cx}
          cy={cy}
          r={isSelected ? 11 : 8.5}
          fill="#F5B041"
          fillOpacity={isSelected ? 0.24 : 0.14}
        />
        <circle
          cx={cx}
          cy={cy}
          r={5.8}
          fill="#160C20"
          stroke="#F5B041"
          strokeWidth={1.8}
          strokeDasharray="2.5 1.8"
        />
        <circle cx={cx} cy={cy} r={2} fill="#F5B041" />
      </g>
    )
  }

  if (payload.isRevised) {
    const size = isSelected ? 6 : 5
    return (
      <g style={{ cursor: 'pointer' }}>
        <rect
          x={cx - size}
          y={cy - size}
          width={size * 2}
          height={size * 2}
          transform={`rotate(45 ${cx} ${cy})`}
          fill={isSelected ? '#C77DD6' : '#160C20'}
          stroke="#C77DD6"
          strokeWidth={2}
        />
      </g>
    )
  }

  return (
    <g style={{ cursor: 'pointer' }}>
      <circle
        cx={cx}
        cy={cy}
        r={isSelected ? 5.2 : 3.8}
        fill={isSelected ? '#FFFFFF' : '#160C20'}
        stroke="#EDE7F2"
        strokeWidth={2}
      />
    </g>
  )
}

function formatAxisMoney(value: number, compact = false): string {
  const rounded = Math.round(value)
  if (rounded === 0) return '₹0'
  const formatted = formatMoney(rounded).replace(/(\.\d*?[1-9])0+(?= )|\.00(?= )/, '$1')
  return compact ? formatted.replace(' lakh', ' L') : formatted
}

function handleChartClick(
  state: { activeLabel?: string | number } | null | undefined,
  points: readonly ChartPoint[],
  onSelectYear: (startYear: number, scrollToJourney?: boolean) => void,
) {
  const label = state?.activeLabel
  if (label === undefined) return
  const matched = points.find((point) => point.label === label || point.shortLabel === label)
  if (matched) onSelectYear(matched.startYear, false)
}

export function FinancialCharts({
  insights,
  selectedYear,
  onSelectYear,
  onInspectSource,
}: FinancialChartsProps) {
  const [viewMode, setViewMode] = useState<'charts' | 'table'>('charts')
  const { ref: salesWrapRef, width: salesWrapWidth } = useChartContainerWidth()
  const chartsTabRef = useRef<HTMLButtonElement>(null)
  const tableTabRef = useRef<HTMLButtonElement>(null)
  const points = useMemo(() => buildChartSeries(insights), [insights])
  const layout = useMemo(
    () => computeChartLayout(salesWrapWidth, points.length),
    [salesWrapWidth, points.length],
  )

  const selectedPoint = points.find((point) => point.startYear === selectedYear) ?? null
  const gapPoints = points.filter((point) => point.isGap)
  const hasNegativeRevenue = points.some(
    (point) => point.revenuePaise !== null && point.revenuePaise < 0,
  )
  const timelineYears = insights.timeline.filter(
    (entry): entry is TimelineYear => entry.kind === 'year',
  )

  const xKey = layout.xKey

  const handleViewTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault()
      const next =
        event.key === 'Home'
          ? 'charts'
          : event.key === 'End'
            ? 'table'
            : viewMode === 'charts'
              ? 'table'
              : 'charts'
      setViewMode(next)
      ;(next === 'charts' ? chartsTabRef : tableTabRef).current?.focus()
    }
  }

  return (
    <section
      id="financials"
      aria-labelledby="financials-heading"
      className="scroll-mt-14 bg-[var(--color-carbon)] text-[var(--color-carbon-ink)] py-12 sm:py-16"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--color-carbon-rule)]">
          <div>
            <p className="text-[12px] font-medium text-[var(--color-carbon-faint)] mb-1">
              The numbers, simply
            </p>
            <h2
              id="financials-heading"
              className="font-editorial text-[clamp(1.75rem,3vw,2.45rem)] leading-[1.08] tracking-[-0.02em] font-medium text-white"
            >
              How sales and profit changed
            </h2>
            <p className="mt-1.5 text-[13.5px] text-[var(--color-carbon-muted)] max-w-[60ch]">
              Hover or click any year to inspect it. Lines break where accounts are missing or
              flagged for checking — nothing is guessed or filled in.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Financial view mode"
            onKeyDown={handleViewTabKeyDown}
            className="flex items-center gap-6 self-start sm:self-auto shrink-0"
          >
            <button
              ref={chartsTabRef}
              id="financials-tab-charts"
              type="button"
              role="tab"
              aria-selected={viewMode === 'charts'}
              aria-controls="financials-panel-charts"
              tabIndex={viewMode === 'charts' ? 0 : -1}
              onClick={() => setViewMode('charts')}
              className={`pb-2 text-[13.5px] font-medium border-b-[1.5px] surface-transition cursor-pointer whitespace-nowrap ${
                viewMode === 'charts'
                  ? 'border-[var(--color-brand-dark)] text-white'
                  : 'border-transparent text-[var(--color-carbon-faint)] hover:text-white'
              }`}
            >
              Visual charts
            </button>
            <button
              ref={tableTabRef}
              id="financials-tab-table"
              type="button"
              role="tab"
              aria-selected={viewMode === 'table'}
              aria-controls="financials-panel-table"
              tabIndex={viewMode === 'table' ? 0 : -1}
              onClick={() => setViewMode('table')}
              className={`pb-2 text-[13.5px] font-medium border-b-[1.5px] surface-transition cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? 'border-[var(--color-brand-dark)] text-white'
                  : 'border-transparent text-[var(--color-carbon-faint)] hover:text-white'
              }`}
            >
              Simple table
            </button>
          </div>
        </div>

        {viewMode === 'charts' ? (
          <div id="financials-panel-charts" role="tabpanel" aria-labelledby="financials-tab-charts">
            {/* Clear legend + direct jump to selected year's story */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5 border-b border-[var(--color-carbon-rule)] text-[12px] text-[var(--color-carbon-muted)]">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                <span className="inline-flex items-center gap-2">
                  <span className="w-3.5 h-[2px] bg-[#EDE7F2] inline-block" aria-hidden="true" />
                  Yearly sales
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 bg-[var(--color-profit-dark)] inline-block"
                    aria-hidden="true"
                  />
                  Profit
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 bg-[var(--color-loss-dark)] inline-block"
                    aria-hidden="true"
                  />
                  Loss
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 border-[1.8px] border-[var(--color-brand-dark)] bg-[var(--color-carbon)] rotate-45 inline-block"
                    aria-hidden="true"
                  />
                  Revised filing
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full border-[1.6px] border-dashed border-[var(--color-amber-dark)] inline-block"
                    aria-hidden="true"
                  />
                  Needs a check
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="w-3 h-3 bg-[#241433] border border-dashed border-[#6D5B82] inline-block"
                    aria-hidden="true"
                  />
                  No accounts
                </span>
              </div>

              {selectedPoint && (
                <button
                  type="button"
                  onClick={() => onSelectYear(selectedPoint.startYear, true)}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-brand-dark)] hover:text-white surface-transition cursor-pointer whitespace-nowrap"
                >
                  <span>Read what happened in {selectedPoint.label}</span>
                  <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Row 1: Yearly sales */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 py-7 border-b border-[var(--color-carbon-rule)] items-start">
              <div className="lg:col-span-3 flex flex-col justify-between gap-3.5">
                <div>
                  <h3 className="font-editorial text-[21px] font-medium text-white leading-tight">
                    Revenue (Sales)
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-[1.55] text-[var(--color-carbon-muted)]">
                    Total yearly sales (revenue) on a common rupee scale.
                  </p>
                </div>

                {selectedPoint && (
                  <div className="pt-3.5 border-t border-[var(--color-carbon-rule)] space-y-1">
                    <p className="font-mono text-[11px] text-[var(--color-carbon-faint)] tabular-nums">
                      {selectedPoint.label}
                    </p>
                    <p
                      className={`font-mono text-[21px] font-medium tabular-nums ${
                        selectedPoint.hasRevenueCaution
                          ? 'text-[var(--color-amber-dark)]'
                          : 'text-white'
                      }`}
                    >
                      {selectedPoint.revenuePaise !== null
                        ? formatMoney(selectedPoint.revenuePaise)
                        : 'No accounts'}
                    </p>
                    <p className="text-[12px] text-[var(--color-carbon-muted)] leading-snug">
                      {selectedPoint.headline}
                    </p>
                    {selectedPoint.milestoneSummary && (
                      <p className="text-[11.5px] text-[var(--color-brand-dark)] leading-snug pt-0.5">
                        {selectedPoint.milestoneSummary}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="lg:col-span-9 min-w-0">
                <p
                  className="text-[11px] font-mono text-[var(--color-carbon-muted)] mb-1.5 pl-1"
                  aria-hidden="true"
                >
                  Amount (₹){layout.isNarrow ? ' · L = lakh' : ''}
                </p>
                <div
                  ref={salesWrapRef}
                  className="w-full h-[300px] sm:h-[320px] lg:h-[296px]"
                  role="img"
                  aria-label="Yearly sales chart by financial year"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={points}
                      syncId="filesure-financials"
                      margin={{
                        top: 22,
                        right: layout.marginRight,
                        left: layout.marginLeft,
                        bottom: layout.marginBottom,
                      }}
                      onClick={(state) => handleChartClick(state, points, onSelectYear)}
                    >
                      <defs>
                        <linearGradient id="carbon-sales-fill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#C77DD6" stopOpacity={0.2} />
                          <stop offset="100%" stopColor="#C77DD6" stopOpacity={0} />
                        </linearGradient>
                        <pattern
                          id="carbon-gap-hatch"
                          width="7"
                          height="7"
                          patternUnits="userSpaceOnUse"
                          patternTransform="rotate(45)"
                        >
                          <rect width="7" height="7" fill="#1E112B" />
                          <line
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="7"
                            stroke="#8F7AA8"
                            strokeOpacity={0.3}
                            strokeWidth="1.4"
                          />
                        </pattern>
                      </defs>
                      <CartesianGrid vertical={false} stroke="#3D2755" />
                      <XAxis
                        dataKey={xKey}
                        interval={0}
                        padding={{ left: layout.xPad, right: layout.xPad }}
                        axisLine={{ stroke: '#6D5288' }}
                        tickLine={false}
                        angle={layout.xAngle}
                        textAnchor={layout.xAngle === 0 ? 'middle' : 'end'}
                        height={layout.xHeight}
                        tickMargin={layout.isNarrow ? 6 : 10}
                        tick={{
                          fontSize: layout.xFontSize,
                          fill: '#E3DAEE',
                          fontFamily: 'IBM Plex Mono',
                        }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        width={layout.yWidth}
                        tickMargin={layout.isNarrow ? 6 : 10}
                        domain={hasNegativeRevenue ? ['auto', 'auto'] : [0, 'auto']}
                        tickFormatter={(value: number) => formatAxisMoney(value, layout.isNarrow)}
                        tick={{
                          fontSize: layout.yFontSize,
                          fill: '#D5CBE2',
                          fontFamily: 'IBM Plex Mono',
                        }}
                      />
                      <Tooltip
                        content={<ChartTooltip focus="revenue" />}
                        cursor={{
                          stroke: '#C77DD6',
                          strokeOpacity: 0.5,
                          strokeWidth: 1,
                          strokeDasharray: '2 2',
                        }}
                      />
                      {gapPoints.map((gap) => (
                        <ReferenceArea
                          key={`rev-gap-${gap.startYear}`}
                          x1={gap[xKey]}
                          x2={gap[xKey]}
                          fill="url(#carbon-gap-hatch)"
                          fillOpacity={1}
                          stroke="#7B6791"
                          strokeDasharray="3 3"
                          label={<GapAreaLabel />}
                        />
                      ))}
                      {selectedPoint && (
                        <>
                          <ReferenceArea
                            x1={selectedPoint[xKey]}
                            x2={selectedPoint[xKey]}
                            fill="#C77DD6"
                            fillOpacity={0.07}
                          />
                          <ReferenceLine
                            x={selectedPoint[xKey]}
                            stroke="#C77DD6"
                            strokeOpacity={0.35}
                            strokeDasharray="2 3"
                          />
                        </>
                      )}
                      <ReferenceLine y={0} stroke="#5B4373" />
                      <Area
                        type="linear"
                        dataKey="reliableRevenuePaise"
                        stroke="none"
                        fill="url(#carbon-sales-fill)"
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="linear"
                        dataKey="reliableRevenuePaise"
                        name="Sales"
                        stroke="#EDE7F2"
                        strokeWidth={2.4}
                        connectNulls={false}
                        isAnimationActive={false}
                        dot={<RevenueDot selectedYear={selectedYear} kind="reliable" />}
                        activeDot={{ r: 5.5, fill: '#FFFFFF', stroke: '#160C20', strokeWidth: 2 }}
                      />
                      <Line
                        type="linear"
                        dataKey="suspectRevenuePaise"
                        name="Sales to check"
                        stroke="transparent"
                        connectNulls={false}
                        isAnimationActive={false}
                        dot={<RevenueDot selectedYear={selectedYear} kind="suspect" />}
                        activeDot={{ r: 6.5, fill: '#160C20', stroke: '#F5B041', strokeWidth: 2 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Row 2: Profit or loss */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 py-7 items-start">
              <div className="lg:col-span-3 flex flex-col justify-between gap-3.5">
                <div>
                  <h3 className="font-editorial text-[21px] font-medium text-white leading-tight">
                    Profit &amp; Loss
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-[1.55] text-[var(--color-carbon-muted)]">
                    Above zero means a profit. Below zero means a loss.
                  </p>
                </div>

                {selectedPoint && (
                  <div className="pt-3.5 border-t border-[var(--color-carbon-rule)] space-y-1">
                    <p className="font-mono text-[11px] text-[var(--color-carbon-faint)] tabular-nums">
                      {selectedPoint.label}
                    </p>
                    <p
                      className={`font-mono text-[21px] font-medium tabular-nums ${
                        selectedPoint.profitPaise === null
                          ? 'text-[var(--color-carbon-faint)]'
                          : selectedPoint.hasProfitCaution
                            ? 'text-[var(--color-amber-dark)]'
                            : selectedPoint.profitIsLoss
                              ? 'text-[var(--color-loss-dark)]'
                              : 'text-[var(--color-profit-dark)]'
                      }`}
                    >
                      {selectedPoint.profitPaise !== null
                        ? formatMoney(selectedPoint.profitPaise)
                        : 'No accounts'}
                    </p>
                    <p className="text-[12px] text-[var(--color-carbon-faint)]">
                      {selectedPoint.isGap
                        ? 'No accounts supplied'
                        : selectedPoint.keptPerHundredText === 'Not shown'
                          ? 'Share of sales not shown'
                          : `${selectedPoint.keptPerHundredText} per ₹100 of sales`}
                    </p>
                  </div>
                )}
              </div>

              <div className="lg:col-span-9 min-w-0">
                <p
                  className="text-[11px] font-mono text-[var(--color-carbon-muted)] mb-1.5 pl-1 flex items-center justify-between gap-4"
                  aria-hidden="true"
                >
                  <span>Profit or loss (₹){layout.isNarrow ? ' · L = lakh' : ''}</span>
                  <span className="hidden sm:inline">Zero line = break-even</span>
                </p>
                <div
                  className="w-full h-[275px] sm:h-[290px] lg:h-[268px]"
                  role="img"
                  aria-label="Yearly profit or loss bar chart by financial year"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={points}
                      syncId="filesure-financials"
                      margin={{
                        top: 22,
                        right: layout.marginRight,
                        left: layout.marginLeft,
                        bottom: layout.marginBottom,
                      }}
                      onClick={(state) => handleChartClick(state, points, onSelectYear)}
                    >
                      <defs>
                        <pattern
                          id="carbon-amber-hatch"
                          width="6"
                          height="6"
                          patternUnits="userSpaceOnUse"
                          patternTransform="rotate(45)"
                        >
                          <rect width="6" height="6" fill="#2A1D11" />
                          <line
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="6"
                            stroke="#F5B041"
                            strokeOpacity={0.7}
                            strokeWidth="1.8"
                          />
                        </pattern>
                      </defs>
                      <CartesianGrid vertical={false} stroke="#3D2755" />
                      <XAxis
                        dataKey={xKey}
                        interval={0}
                        axisLine={{ stroke: '#6D5288' }}
                        tickLine={false}
                        angle={layout.xAngle}
                        textAnchor={layout.xAngle === 0 ? 'middle' : 'end'}
                        height={layout.xHeight}
                        tickMargin={layout.isNarrow ? 6 : 10}
                        tick={{
                          fontSize: layout.xFontSize,
                          fill: '#E3DAEE',
                          fontFamily: 'IBM Plex Mono',
                        }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        width={layout.yWidth}
                        tickMargin={layout.isNarrow ? 6 : 10}
                        domain={[
                          (dataMin: number) => Math.min(0, dataMin),
                          (dataMax: number) => Math.max(0, dataMax),
                        ]}
                        tickFormatter={(value: number) => formatAxisMoney(value, layout.isNarrow)}
                        tick={{
                          fontSize: layout.yFontSize,
                          fill: '#D5CBE2',
                          fontFamily: 'IBM Plex Mono',
                        }}
                      />
                      <Tooltip
                        content={<ChartTooltip focus="profit" />}
                        cursor={{ fill: 'rgba(199, 125, 214, 0.08)' }}
                      />
                      {gapPoints.map((gap) => (
                        <ReferenceArea
                          key={`prof-gap-${gap.startYear}`}
                          x1={gap[xKey]}
                          x2={gap[xKey]}
                          fill="url(#carbon-gap-hatch)"
                          fillOpacity={1}
                          stroke="#7B6791"
                          strokeDasharray="3 3"
                          label={<GapAreaLabel />}
                        />
                      ))}
                      {selectedPoint && (
                        <>
                          <ReferenceArea
                            x1={selectedPoint[xKey]}
                            x2={selectedPoint[xKey]}
                            fill="#C77DD6"
                            fillOpacity={0.07}
                          />
                          <ReferenceLine
                            x={selectedPoint[xKey]}
                            stroke="#C77DD6"
                            strokeOpacity={0.35}
                            strokeDasharray="2 3"
                          />
                        </>
                      )}
                      <ReferenceLine y={0} stroke="#C2B5D1" strokeOpacity={0.9} strokeWidth={1.2} />
                      <Bar
                        dataKey="profitPaise"
                        name="Profit or loss"
                        radius={[2, 2, 0, 0]}
                        maxBarSize={44}
                        isAnimationActive={false}
                      >
                        {points.map((entry) => {
                          const isSelected = entry.startYear === selectedYear
                          const fill = entry.hasProfitCaution
                            ? 'url(#carbon-amber-hatch)'
                            : entry.profitIsLoss
                              ? '#FF8A7A'
                              : '#5DD09B'
                          const stroke = entry.hasProfitCaution
                            ? '#F5B041'
                            : isSelected
                              ? '#FFFFFF'
                              : 'none'
                          return (
                            <Cell
                              key={`cell-${entry.startYear}`}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={entry.hasProfitCaution ? 1.5 : isSelected ? 1.2 : 0}
                              strokeDasharray={entry.hasProfitCaution ? '3 2' : undefined}
                              fillOpacity={selectedYear === null || isSelected ? 1 : 0.45}
                              cursor="pointer"
                            />
                          )
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Keyboard-accessible year focus rail */}
            <div className="pt-4 border-t border-[var(--color-carbon-rule)] flex items-center gap-1 overflow-x-auto no-scrollbar">
              <span className="text-[12px] text-[var(--color-carbon-faint)] mr-3 whitespace-nowrap shrink-0">
                Pick a year:
              </span>
              {timelineYears.map((entry) => {
                const startYear = entry.financialYear.startYear
                const isSelected = selectedYear === startYear
                const isFlagged = entry.findings.some((f) => f.code === 'unusual-figure')
                const isGap = !entry.metrics
                return (
                  <button
                    key={startYear}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectYear(startYear, false)}
                    className={`font-mono text-[11.5px] px-2.5 py-1.5 border-b-[1.5px] surface-transition whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      isSelected
                        ? 'border-[var(--color-brand-dark)] text-white font-semibold'
                        : isFlagged
                          ? 'border-transparent text-[var(--color-amber-dark)] hover:border-[var(--color-amber-dark)]'
                          : isGap
                            ? 'border-transparent text-[var(--color-carbon-faint)] italic hover:text-white'
                            : 'border-transparent text-[var(--color-carbon-muted)] hover:text-white hover:border-[#543D6B]'
                    }`}
                  >
                    {entry.financialYear.label}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div
            id="financials-panel-table"
            role="tabpanel"
            aria-labelledby="financials-tab-table"
            className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pt-4"
          >
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[#543D6B] text-[12px] font-medium text-[var(--color-carbon-muted)]">
                  <th scope="col" className="py-3 pr-4">
                    Year
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    Sales
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    Change from prior year
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    Profit / loss
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    Per ₹100 sales
                  </th>
                  <th scope="col" className="py-3 pl-4">
                    Note &amp; original filing
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-carbon-rule)] text-[13.5px]">
                {points.map((point) => {
                  const isSelected = point.startYear === selectedYear
                  return (
                    <tr
                      key={point.startYear}
                      onClick={() => onSelectYear(point.startYear, false)}
                      className={`surface-transition cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--color-carbon-elevated)]'
                          : point.isGap
                            ? 'text-[var(--color-carbon-faint)] bg-white/[0.02]'
                            : 'hover:bg-white/[0.035]'
                      }`}
                    >
                      <th
                        scope="row"
                        className="py-3.5 pr-4 font-mono text-[12.5px] font-medium text-white tabular-nums whitespace-nowrap"
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={(event) => {
                            event.stopPropagation()
                            onSelectYear(point.startYear, false)
                          }}
                          className="text-left hover:text-[var(--color-brand-dark)] surface-transition cursor-pointer"
                        >
                          {point.label}
                        </button>
                      </th>
                      <td
                        className={`py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                          point.revenuePaise === null
                            ? 'text-[var(--color-carbon-faint)]'
                            : point.hasRevenueCaution
                              ? 'text-[var(--color-amber-dark)] font-medium'
                              : 'text-[var(--color-carbon-ink)]'
                        }`}
                      >
                        {point.revenuePaise !== null ? formatMoney(point.revenuePaise) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-[12.5px] text-[var(--color-carbon-muted)] tabular-nums">
                        {point.revenueGrowthText.length > 14 ? (
                          <span className="font-sans italic text-[var(--color-carbon-faint)]">
                            Not shown
                          </span>
                        ) : (
                          point.revenueGrowthText
                        )}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                          point.profitPaise === null
                            ? 'text-[var(--color-carbon-faint)]'
                            : point.hasProfitCaution
                              ? 'text-[var(--color-amber-dark)] font-medium'
                              : point.profitIsLoss
                                ? 'text-[var(--color-loss-dark)] font-medium'
                                : 'text-[var(--color-profit-dark)] font-medium'
                        }`}
                      >
                        {point.profitPaise !== null ? formatMoney(point.profitPaise) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-[12.5px] text-[var(--color-carbon-ink)] tabular-nums whitespace-nowrap">
                        {point.keptPerHundredText === 'Not shown' ? (
                          <span className="font-sans italic text-[12px] text-[var(--color-carbon-faint)]">
                            Not shown
                          </span>
                        ) : (
                          point.keptPerHundredText
                        )}
                      </td>
                      <td
                        className="py-3.5 pl-4 text-[12.5px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {point.isGap && <span>No accounts supplied</span>}
                          {point.isRevised && (
                            <span className="text-[var(--color-brand-dark)] font-medium">
                              Revised filing used
                            </span>
                          )}
                          {(point.hasRevenueCaution || point.hasProfitCaution) && (
                            <span className="text-[var(--color-amber-dark)] font-medium">
                              Needs a check
                            </span>
                          )}
                          {point.sources.length > 0 && (
                            <SourceLinks
                              sources={point.sources}
                              onInspect={onInspectSource}
                              tone="dark"
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
