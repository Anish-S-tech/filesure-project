import type {
  Claim,
  Milestone,
  ProfitMovement,
  SourceRef,
  TimelineEvent,
  YearMetrics,
} from '../types/report'
import { formatCount, formatMoney, formatPercent } from '../utils/format'

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${formatCount(count)} ${count === 1 ? one : many}`

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Names a result by its sign, so a loss never appears as a negative profit. */
export function resultClause(paise: number): string {
  if (paise === 0) return 'the result was break-even'
  return `${paise > 0 ? 'profit' : 'the loss'} was ${formatMoney(Math.abs(paise))}`
}

function changeClause(subject: string, percent: number, amount: string): string {
  if (percent === 0) return `${subject} was unchanged at ${amount}`
  if (Math.abs(percent) < 0.05) return `${subject} was almost unchanged at ${amount}`
  const verb = percent > 0 ? 'grew' : 'fell'
  return `${subject} ${verb} ${formatPercent(Math.abs(percent), 1)} to ${amount}`
}

function revenueClause({ revenue, revenueGrowth }: YearMetrics): string | null {
  if (revenue.status === 'withheld') return null
  const amount = formatMoney(revenue.paise)
  return revenueGrowth.status === 'available'
    ? changeClause('revenue', revenueGrowth.percent, amount)
    : `revenue was ${amount}`
}

const MOVEMENTS: Readonly<Partial<Record<ProfitMovement, (amount: string) => string>>> = {
  'profit-to-loss': (amount) => `the result moved from a profit to a loss of ${amount}`,
  'loss-to-profit': (amount) => `the result moved from a loss to a profit of ${amount}`,
  'loss-widened': (amount) => `the loss widened to ${amount}`,
  'loss-narrowed': (amount) => `the loss narrowed to ${amount}`,
  'loss-unchanged': (amount) => `the loss was unchanged at ${amount}`,
}

function profitClause({ profit, profitChange }: YearMetrics): string | null {
  if (profit.status === 'withheld') return null
  const amount = formatMoney(Math.abs(profit.paise))
  if (profitChange.status === 'withheld') return resultClause(profit.paise)
  if (profitChange.percent !== null) return changeClause('profit', profitChange.percent, amount)
  return MOVEMENTS[profitChange.movement]?.(amount) ?? resultClause(profit.paise)
}

const isUnusual = (metric: YearMetrics['revenue']) =>
  metric.status === 'available' && metric.cautions.some(({ code }) => code === 'unusual-figure')

const needsChecking = (year: YearMetrics) =>
  isUnusual(year.revenue) ||
  isUnusual(year.profit) ||
  (year.revenue.status === 'available' && year.revenue.paise < 0)

function accountsDetail(year: YearMetrics): string {
  if (!year.accounts.selected) return 'Accounts for this year disagree, so no figures are used.'

  const clauses = [revenueClause(year), profitClause(year)].filter((clause) => clause !== null)
  if (clauses.length === 0) return 'Accounts were filed without usable figures.'
  const text = `${capitalize(clauses.join(' and '))}.`

  const unusual = [
    ...(isUnusual(year.revenue) ? ['revenue'] : []),
    ...(year.profit.status === 'available' && isUnusual(year.profit)
      ? [year.profit.paise > 0 ? 'profit' : 'the loss']
      : []),
  ]
  if (unusual.length > 0) {
    return `${text} ${capitalize(unusual.join(' and '))} ${unusual.length > 1 ? 'are' : 'is'} far out of line with nearby years and should be verified.`
  }
  if (needsChecking(year)) return `${text} Negative revenue is unusual and should be verified.`

  const hidden = [
    ...(year.revenueGrowth.status === 'withheld' &&
    year.revenueGrowth.reason === 'needs-verification'
      ? ['revenue']
      : []),
    ...(year.profitChange.status === 'withheld' && year.profitChange.reason === 'needs-verification'
      ? ['profit']
      : []),
  ]
  return hidden.length > 0
    ? `${text} The change in ${hidden.join(' and ')} is not shown, because the year before needs checking.`
    : text
}

type Direction = 'grew' | 'fell' | 'unchanged'

const directionOf = (percent: number): Direction =>
  percent > 0 ? 'grew' : percent < 0 ? 'fell' : 'unchanged'

function changeHeadline(revenue: number | null, profit: number | null): string | null {
  if (revenue === null && profit === null) return null
  if (revenue === null || profit === null) {
    const subject = revenue === null ? 'Profit' : 'Revenue'
    const direction = directionOf(revenue ?? profit ?? 0)
    return direction === 'unchanged'
      ? `${subject} unchanged from the year before`
      : `${subject} ${direction} from the year before`
  }
  if (revenue > 100 && profit > 100) return 'Revenue and profit more than doubled'
  const [first, second] = [directionOf(revenue), directionOf(profit)]
  if (first === second) {
    return first === 'unchanged'
      ? 'Revenue and profit unchanged'
      : `Revenue and profit both ${first}`
  }
  return first === 'unchanged' || second === 'unchanged'
    ? `Revenue ${first}, profit ${second}`
    : `Revenue ${first} but profit ${second}`
}

const MOVEMENT_HEADLINES: Readonly<Partial<Record<ProfitMovement, string>>> = {
  'profit-to-loss': 'Moved from profit to loss',
  'loss-to-profit': 'Moved from loss to profit',
  'to-break-even': 'Moved to break-even',
  'loss-widened': 'Loss widened from the year before',
  'loss-narrowed': 'Loss narrowed from the year before',
  'loss-unchanged': 'Loss unchanged from the year before',
  'break-even-unchanged': 'Break-even for a second year',
}

function resultWord({ profit }: YearMetrics): string | null {
  if (profit.status === 'withheld') return null
  if (profit.paise === 0) return 'break-even'
  return profit.paise > 0 ? 'a profit' : 'a loss'
}

/** Picks the most important supported statement about a year, in three to seven words. */
function accountsHeadline(year: YearMetrics, isHighestRevenue: boolean): string {
  const { accounts, revenue, revenueGrowth, profit, profitChange } = year
  if (!accounts.selected) return 'Accounts disagree, figures not used'
  if (revenue.status === 'withheld' && profit.status === 'withheld') {
    return 'Accounts filed without usable figures'
  }
  if (needsChecking(year)) return 'Reported figures need checking'

  const result = resultWord(year)
  if (revenueGrowth.status === 'withheld' && revenueGrowth.reason === 'first-year') {
    return result ? `First accounts show ${result}` : 'First accounts show revenue only'
  }
  if (revenueGrowth.status === 'withheld' && revenueGrowth.reason === 'previous-year-missing') {
    return result ? `Accounts resume, showing ${result}` : 'Accounts resume, showing revenue only'
  }

  const movement =
    profitChange.status === 'available' ? MOVEMENT_HEADLINES[profitChange.movement] : undefined
  if (movement) return movement

  const change = changeHeadline(
    revenueGrowth.status === 'available' ? revenueGrowth.percent : null,
    profitChange.status === 'available' ? profitChange.percent : null,
  )
  if (change) return change
  if (isHighestRevenue) return 'Highest reliable revenue in these filings'
  return result ? `Accounts show ${result}` : 'Accounts show revenue only'
}

/**
 * Finds the one year whose revenue beats every other year's, using only figures without cautions.
 * Cites every year compared.
 */
export function findHighestRevenue(
  years: readonly YearMetrics[],
): { startYear: number; sources: SourceRef[] } | null {
  const reliable = years.flatMap(({ revenue, financialYear: { startYear } }) =>
    revenue.status === 'available' && revenue.cautions.length === 0
      ? [{ startYear, paise: revenue.paise, sources: revenue.sources }]
      : [],
  )
  const [highest, next] = reliable.toSorted((a, b) => b.paise - a.paise)
  if (!highest || !next || highest.paise === next.paise) return null
  return { startYear: highest.startYear, sources: uniqueSources([highest, ...reliable]) }
}

export function describeAccountsYear(
  year: YearMetrics,
  highest: ReturnType<typeof findHighestRevenue>,
): { headline: Claim; detail: Claim } {
  const sources = uniqueSources([year.revenue, year.profit, year.revenueGrowth, year.profitChange])
  const ordinary = accountsHeadline(year, false)
  const text = accountsHeadline(year, highest?.startYear === year.financialYear.startYear)
  return {
    headline: { text, sources: highest && text !== ordinary ? highest.sources : sources },
    detail: { text: accountsDetail(year), sources },
  }
}

/** Describes a year that has other filings but no accounts. */
export function describeYearWithoutAccounts(
  events: readonly TimelineEvent[],
  milestones: readonly Milestone[],
  gapSources: SourceRef[],
): { headline: Claim; detail: Claim } {
  const sources = uniqueSources([
    { sources: gapSources },
    { sources: events.map(({ filing }) => filing.source) },
  ])
  const missing = 'No accounts for this year appear in the supplied filings'
  const recorded =
    events.length > 0
      ? `, but ${plural(events.length, 'other filing')} ${events.length === 1 ? 'was' : 'were'} recorded`
      : ''

  const main = milestones[0]?.kind
  const headline =
    main === 'capital-raised'
      ? 'Capital raised, no accounts supplied'
      : main === 'directors-changed'
        ? 'Directors changed, no accounts supplied'
        : 'No accounts in these filings'
  return {
    headline: { text: headline, sources },
    detail: { text: `${missing}${recorded}.`, sources },
  }
}

/** Merges citations, keeping first-seen order. */
export function uniqueSources(items: readonly { sources: SourceRef[] }[]): SourceRef[] {
  const byIndex = new Map<number, SourceRef>()
  for (const { sources } of items) {
    for (const source of sources) if (!byIndex.has(source.index)) byIndex.set(source.index, source)
  }
  return [...byIndex.values()]
}
