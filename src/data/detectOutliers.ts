import type {
  AccountsFiling,
  FinancialYear,
  MoneyUnit,
  OutlierFinding,
  OutlierThresholds,
  PeriodResolution,
} from '../types/report'
import { RUPEES_PER_UNIT } from '../utils/money'

export const DEFAULT_THRESHOLDS: Readonly<OutlierThresholds> = {
  minimumRatio: 20,
  unitFitRatio: 3,
  maximumYearsApart: 2,
}

const UNITS = Object.keys(RUPEES_PER_UNIT) as MoneyUnit[]

type Path = OutlierFinding['path']

interface Point {
  financialYear: FinancialYear
  filing: AccountsFiling
  paise: number
  unit: MoneyUnit
}

interface Outlier {
  point: Point
  neighbors: Point[]
  direction: OutlierFinding['direction']
  fittingUnits: MoneyUnit[]
}

interface Series {
  /** Keyed by start year. */
  outliers: Map<number, Outlier>
  /** Years that had at least one comparable neighbor. */
  compared: Set<number>
}

/**
 * Collects the figures a ratio can describe. Zero has no ratio, and neither does negative revenue,
 * so both are left out without being flagged. Unresolved years have no selected filing.
 */
function collect(periods: readonly PeriodResolution<AccountsFiling>[], path: Path) {
  const points = new Map<number, Point>()
  for (const { financialYear, selected } of periods) {
    const field = selected?.[path]
    if (!selected || field?.status !== 'valid') continue
    const { paise, unit } = field.value
    if (paise === 0 || (path === 'revenue' && paise < 0)) continue
    points.set(financialYear.startYear, { financialYear, filing: selected, paise, unit })
  }
  return points
}

const ratioBetween = (a: number, b: number) =>
  Math.max(Math.abs(a), Math.abs(b)) / Math.min(Math.abs(a), Math.abs(b))

function examine(
  point: Point,
  neighbors: Point[],
  { minimumRatio, unitFitRatio }: OutlierThresholds,
): Outlier | null {
  const isFar = (neighbor: Point) => ratioBetween(point.paise, neighbor.paise) >= minimumRatio
  if (neighbors.length === 0 || !neighbors.every(isFar)) return null

  const isLower = (neighbor: Point) => Math.abs(point.paise) < Math.abs(neighbor.paise)
  const lowerCount = neighbors.filter(isLower).length
  if (lowerCount !== 0 && lowerCount !== neighbors.length) return null

  return {
    point,
    neighbors,
    direction: lowerCount > 0 ? 'lower' : 'higher',
    fittingUnits: UNITS.filter((unit) => {
      if (unit === point.unit) return false
      const rescaled = point.paise * (RUPEES_PER_UNIT[unit] / RUPEES_PER_UNIT[point.unit])
      return neighbors.every(({ paise }) => ratioBetween(rescaled, paise) <= unitFitRatio)
    }),
  }
}

function analyze(points: Map<number, Point>, thresholds: OutlierThresholds): Series {
  /** Nearest figure of the same sign, stepping over gaps, zeros and sign changes. */
  const nearest = (point: Point, step: 1 | -1, skip?: ReadonlyMap<number, Outlier>) => {
    for (let distance = 1; distance <= thresholds.maximumYearsApart; distance++) {
      const year = point.financialYear.startYear + step * distance
      const candidate = points.get(year)
      if (candidate && !skip?.has(year) && candidate.paise > 0 === point.paise > 0) return candidate
    }
    return null
  }
  const neighborsOf = (point: Point, skip?: ReadonlyMap<number, Outlier>) =>
    [nearest(point, -1, skip), nearest(point, 1, skip)].filter((found) => found !== null)

  const middle = new Map<number, Outlier>()
  const compared = new Set<number>()
  const oneSided: Point[] = []
  for (const [year, point] of points) {
    const neighbors = neighborsOf(point)
    if (neighbors.length > 0) compared.add(year)
    if (neighbors.length === 1) oneSided.push(point)
    const outlier = neighbors.length === 2 ? examine(point, neighbors, thresholds) : null
    if (outlier) middle.set(year, outlier)
  }

  // Set outlying middle years aside first, or a healthy last year would be blamed for sitting
  // next to one. A single neighbor is weak evidence, so a unit mix-up must fit as well.
  const outliers = new Map(middle)
  for (const point of oneSided) {
    const outlier = examine(point, neighborsOf(point, middle), thresholds)
    if (outlier && outlier.fittingUnits.length > 0) {
      outliers.set(point.financialYear.startYear, outlier)
    }
  }
  return { outliers, compared }
}

/**
 * Decides whether an outlying profit is worth questioning. Profit swings widely around break-even,
 * so alone it counts only when it exceeds revenue, or when revenue offers no evidence either way.
 */
function isProfitCredible(profit: Outlier, agrees: boolean, revenue: Series): boolean {
  if (agrees) return true
  const { filing, financialYear, paise } = profit.point
  if (!revenue.compared.has(financialYear.startYear)) {
    return profit.neighbors.length === 2 && profit.fittingUnits.length > 0
  }
  return filing.revenue.status === 'valid' && Math.abs(paise) > filing.revenue.value.paise
}

/** Flags revenue and profit figures that are far out of line with nearby years. */
export function detectOutliers(
  periods: readonly PeriodResolution<AccountsFiling>[],
  overrides: Partial<OutlierThresholds> = {},
): OutlierFinding[] {
  const thresholds = { ...DEFAULT_THRESHOLDS, ...overrides }
  const revenue = analyze(collect(periods, 'revenue'), thresholds)
  const profit = analyze(collect(periods, 'profit'), thresholds)

  return periods.flatMap(({ financialYear: { startYear } }) => {
    const revenueOutlier = revenue.outliers.get(startYear)
    const profitOutlier = profit.outliers.get(startYear)
    const agrees =
      revenueOutlier !== undefined && revenueOutlier.direction === profitOutlier?.direction
    const sharesUnit =
      agrees &&
      revenueOutlier.fittingUnits.some((unit) => profitOutlier.fittingUnits.includes(unit))

    // Each flag covers its own field. A shared unit error cancels out in a margin, so only then
    // can the margin stand.
    const withheldFor = (growth: 'revenue-growth' | 'profit-growth'): OutlierFinding['withheld'] =>
      sharesUnit ? [growth] : [growth, 'margin']

    const findings: OutlierFinding[] = []
    if (revenueOutlier) {
      const withheld = withheldFor('revenue-growth')
      findings.push(
        describe('revenue', revenueOutlier, { agrees, sharesUnit, withheld, thresholds }),
      )
    }
    if (profitOutlier && isProfitCredible(profitOutlier, agrees, revenue)) {
      const withheld = withheldFor('profit-growth')
      findings.push(describe('profit', profitOutlier, { agrees, sharesUnit, withheld, thresholds }))
    }
    return findings
  })
}

function describe(
  path: Path,
  { point, neighbors, direction, fittingUnits }: Outlier,
  context: { agrees: boolean; sharesUnit: boolean } & Pick<
    OutlierFinding,
    'withheld' | 'thresholds'
  >,
): OutlierFinding {
  const { agrees, sharesUnit, withheld, thresholds } = context
  const isEdge = neighbors.length === 1
  const standsAlone = path === 'profit' && !agrees
  const subject = path === 'revenue' ? 'Revenue' : 'Profit or loss'

  const sentences = [
    `${subject} is at least ${thresholds.minimumRatio} times ${direction} than in ${
      isEdge ? 'the only nearby year available' : 'the nearest comparable years before and after it'
    }.`,
  ]
  if (isEdge) sentences.push('The other year could be the unusual one.')
  if (agrees) sentences.push('Revenue and profit are both out of line in the same direction.')
  if (fittingUnits.length > 0) sentences.push('A mix-up in the reported unit is one possibility.')
  if (sharesUnit) {
    sentences.push(
      'The margin is still shown, because the same mix-up would affect both figures equally, but it rests on unverified figures.',
    )
  }
  sentences.push('It may also be genuine. The reported figure is unchanged and should be verified.')

  return {
    code: 'unusual-figure',
    message: sentences.join(' '),
    sources: [point, ...neighbors].map(({ filing }) => filing.source),
    path,
    financialYear: point.financialYear,
    direction,
    confidence: isEdge || standsAlone ? 'low' : sharesUnit ? 'high' : 'medium',
    comparisons: neighbors.map(({ financialYear, filing, paise }) => ({
      financialYear,
      source: filing.source,
      ratio: ratioBetween(point.paise, paise),
    })),
    fittingUnits,
    thresholds,
    withheld,
  }
}
