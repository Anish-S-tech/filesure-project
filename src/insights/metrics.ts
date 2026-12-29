import type {
  AccountsFiling,
  AmountMetric,
  AnalysisScope,
  Caution,
  Finding,
  PercentMetric,
  PeriodResolution,
  ProfitChangeMetric,
  ProfitMovement,
  ResolvedFilings,
  SourceRef,
  WithheldMetric,
  WithheldReason,
  YearMetrics,
} from '../types/report'
import { formatCount, formatMoney } from '../utils/format'

const REASONS: Readonly<Record<WithheldReason, string>> = {
  'conflicting-versions': 'Filings for this year disagree, so no figure is used.',
  'figure-missing': 'The filing does not give this figure.',
  'figure-invalid': 'The figure in the filing could not be read reliably.',
  'needs-verification': 'A figure this depends on needs verification first.',
  'first-year': 'There are no earlier accounts to compare with.',
  'previous-year-missing':
    'There are no accounts for the year before, so this is not a one-year change.',
  'previous-revenue-not-positive': 'Growth needs revenue above zero in the year before.',
  'revenue-not-positive': 'A margin needs revenue above zero.',
}

const withhold = (
  reason: WithheldReason,
  sources: SourceRef[],
  cautions: Caution[] = [],
): WithheldMetric => ({ status: 'withheld', reason, message: REASONS[reason], sources, cautions })

type Path = 'revenue' | 'profit'

interface Period {
  accounts: PeriodResolution<AccountsFiling>
  findings: Finding[]
}

const sourcesOf = ({ selected, versions }: PeriodResolution<AccountsFiling>) =>
  selected ? [selected.source] : versions.map((version) => version.source)

function readAmount({ accounts, findings }: Period, path: Path): AmountMetric {
  const sources = sourcesOf(accounts)
  const { selected } = accounts
  if (!selected) return withhold('conflicting-versions', sources, findings)

  const field = selected[path]
  const issues = selected.issues.filter((issue) => issue.path === path)
  if (field.status !== 'valid') {
    return withhold(
      field.status === 'missing' ? 'figure-missing' : 'figure-invalid',
      sources,
      issues,
    )
  }
  const { paise, unit, rupeesPerUnit } = field.value
  return {
    status: 'available',
    paise,
    calculation:
      rupeesPerUnit === 1
        ? 'As reported, in rupees.'
        : `As reported in ${unit}, multiplied by ${formatCount(rupeesPerUnit)} to give rupees.`,
    sources,
    cautions: [
      ...findings.filter((finding) => finding.code === 'unusual-figure' && finding.path === path),
      ...issues,
    ],
  }
}

/** Everything that rules a year out of one kind of calculation. */
function blockers({ accounts, findings }: Period, scope: AnalysisScope): Caution[] {
  const flagged = findings.filter(
    (finding) =>
      finding.code === 'unusual-figure' && finding.withheld.some((withheld) => withheld === scope),
  )
  const excludedPaths = new Set(
    accounts.selected?.exclusions
      .filter((exclusion) => exclusion.scope === scope)
      .map((exclusion) => exclusion.path),
  )
  const issues = accounts.selected?.issues.filter(({ path }) => path && excludedPaths.has(path))
  return [...flagged, ...(issues ?? [])]
}

function deriveMargin(period: Period, revenue: AmountMetric, profit: AmountMetric): PercentMetric {
  if (revenue.status === 'withheld') return revenue
  if (profit.status === 'withheld') return profit
  const { sources } = revenue

  const blocked = blockers(period, 'margin')
  if (blocked.length > 0) return withhold('needs-verification', sources, blocked)
  if (revenue.paise <= 0) return withhold('revenue-not-positive', sources)
  return {
    status: 'available',
    percent: (profit.paise / revenue.paise) * 100,
    calculation: `Profit ÷ revenue × 100, from unrounded amounts (${formatMoney(profit.paise)} ÷ ${formatMoney(revenue.paise)}).`,
    sources,
    cautions: [...revenue.cautions, ...profit.cautions],
  }
}

interface Comparison {
  status: 'comparable'
  current: number
  previous: number
  sources: SourceRef[]
  calculation: string
}

/** Pairs a figure with the year directly before it, or explains why it cannot be compared. */
function compare(
  current: Period,
  earlier: Period | undefined,
  path: Path,
): Comparison | WithheldMetric {
  const ownSources = sourcesOf(current.accounts)
  if (!earlier) return withhold('first-year', ownSources)

  const sources = [...ownSources, ...sourcesOf(earlier.accounts)]
  const yearsApart =
    current.accounts.financialYear.startYear - earlier.accounts.financialYear.startYear
  if (yearsApart !== 1) return withhold('previous-year-missing', sources)

  const now = readAmount(current, path)
  if (now.status === 'withheld') return now
  const before = readAmount(earlier, path)
  if (before.status === 'withheld') return before

  const scope = `${path}-growth` as const
  const blocked = [...blockers(current, scope), ...blockers(earlier, scope)]
  if (blocked.length > 0) return withhold('needs-verification', sources, blocked)
  return {
    status: 'comparable',
    current: now.paise,
    previous: before.paise,
    sources,
    calculation: `(this year − year before) ÷ year before × 100, from unrounded amounts (${formatMoney(now.paise)} against ${formatMoney(before.paise)}).`,
  }
}

const growthPercent = ({ current, previous }: Comparison) => ((current - previous) / previous) * 100

function deriveRevenueGrowth(current: Period, earlier: Period | undefined): PercentMetric {
  const pair = compare(current, earlier, 'revenue')
  if (pair.status === 'withheld') return pair
  const { sources, calculation } = pair
  if (pair.previous <= 0) return withhold('previous-revenue-not-positive', sources)
  return {
    status: 'available',
    percent: growthPercent(pair),
    calculation,
    sources,
    cautions: [],
  }
}

function movementBetween(previous: number, current: number): ProfitMovement {
  if (current === 0) return previous === 0 ? 'break-even-unchanged' : 'to-break-even'
  if (previous === 0) return 'from-break-even'
  if (previous > 0 && current < 0) return 'profit-to-loss'
  if (previous < 0 && current > 0) return 'loss-to-profit'
  const state = current > 0 ? 'profit' : 'loss'
  if (current === previous) return `${state}-unchanged`
  if (state === 'loss') return current < previous ? 'loss-widened' : 'loss-narrowed'
  return current > previous ? 'profit-grew' : 'profit-fell'
}

function deriveProfitChange(current: Period, earlier: Period | undefined): ProfitChangeMetric {
  const pair = compare(current, earlier, 'profit')
  if (pair.status === 'withheld') return pair
  const bothProfits = pair.previous > 0 && pair.current > 0
  return {
    status: 'available',
    movement: movementBetween(pair.previous, pair.current),
    percent: bothProfits ? growthPercent(pair) : null,
    calculation: bothProfits
      ? pair.calculation
      : `Compared in words, because a percentage needs a profit in both years (${formatMoney(pair.current)} against ${formatMoney(pair.previous)}).`,
    sources: pair.sources,
    cautions: [],
  }
}

/** Derives each year's figures from settled accounts, which must be sorted oldest first. */
export function deriveYearMetrics(
  { accounts }: ResolvedFilings,
  findings: readonly Finding[],
): YearMetrics[] {
  const byYear = new Map<number, Finding[]>()
  for (const finding of findings) {
    if (!('financialYear' in finding)) continue
    if ('filingKind' in finding && finding.filingKind !== 'accounts') continue
    const { startYear } = finding.financialYear
    byYear.set(startYear, [...(byYear.get(startYear) ?? []), finding])
  }

  const periods = accounts.map((resolution): Period => ({
    accounts: resolution,
    findings: byYear.get(resolution.financialYear.startYear) ?? [],
  }))
  return periods.map((period, position) => {
    const earlier = periods[position - 1]
    const revenue = readAmount(period, 'revenue')
    const profit = readAmount(period, 'profit')
    return {
      financialYear: period.accounts.financialYear,
      accounts: period.accounts,
      revenue,
      profit,
      margin: deriveMargin(period, revenue, profit),
      revenueGrowth: deriveRevenueGrowth(period, earlier),
      profitChange: deriveProfitChange(period, earlier),
      findings: period.findings,
    }
  })
}
