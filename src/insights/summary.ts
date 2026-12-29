import type { FinancialYear, ProcessedDataset, SummaryClaim, YearMetrics } from '../types/report'
import { formatCount, formatMoney, formatPercent, formatYears } from '../utils/format'
import { plural, resultClause, uniqueSources } from './headlines'

type Available<T> = Extract<T, { status: 'available' }>
type Amount = Available<YearMetrics['revenue']>
type Dated = Amount & { year: FinancialYear }

const amounts = (years: readonly YearMetrics[], path: 'revenue' | 'profit'): Dated[] =>
  years.flatMap((year) => {
    const metric = year[path]
    return metric.status === 'available' ? { ...metric, year: year.financialYear } : []
  })

export const findLatest = (years: readonly YearMetrics[]): YearMetrics | null =>
  years.findLast(
    ({ revenue, profit }) => revenue.status === 'available' || profit.status === 'available',
  ) ?? null

function describeCoverage(
  years: readonly YearMetrics[],
  { findings, resolved }: ProcessedDataset,
): SummaryClaim {
  const undated = resolved.records.filter(
    (record) => record.kind === 'accounts' && record.financialYear.status !== 'valid',
  )
  const undatedText =
    undated.length > 0
      ? ` ${plural(undated.length, 'set')} of accounts without a usable year ${undated.length === 1 ? 'is' : 'are'} left out.`
      : ''
  const undatedSources = { sources: undated.map((record) => record.source) }

  const first = years[0]?.financialYear
  const last = years.at(-1)?.financialYear
  if (!first || !last) {
    return {
      topic: 'coverage',
      text: `The supplied filings contain no accounts that can be placed in a financial year.${undatedText}`,
      sources: undatedSources.sources,
    }
  }

  const span = last.startYear - first.startYear + 1
  const range = span === 1 ? first.label : `${first.label} to ${last.label}`
  const count =
    years.length === span
      ? plural(span, 'financial year')
      : `${formatCount(years.length)} of the ${formatCount(span)} financial years`
  const gaps = findings.filter((finding) => finding.code === 'missing-accounts')
  const gapLabels = gaps.map(({ from, to, yearCount }) =>
    yearCount === 1 ? from : { ...from, label: `${from.label} to ${to.label}` },
  )
  return {
    topic: 'coverage',
    text: `The supplied filings include accounts for ${count}${span === 1 ? ',' : ' from'} ${range}.${
      gaps.length > 0 ? ` There are none for ${formatYears(gapLabels)}.` : ''
    }${undatedText}`,
    sources: uniqueSources([
      ...years.map(({ accounts: { selected, versions } }) => ({
        sources: (selected ? [selected] : versions).map((filing) => filing.source),
      })),
      undatedSources,
    ]),
  }
}

function describeLatest(latest: YearMetrics, isLast: boolean): SummaryClaim {
  const { financialYear, revenue, profit, margin } = latest
  const clauses = [
    ...(revenue.status === 'available' ? [`revenue was ${formatMoney(revenue.paise)}`] : []),
    ...(profit.status === 'available' ? [resultClause(profit.paise)] : []),
  ]
  const marginText =
    margin.status === 'available' ? `, a margin of ${formatPercent(margin.percent)}` : ''
  const isUncertain = [revenue, profit].some(
    (metric) => metric.status === 'available' && metric.cautions.length > 0,
  )
  return {
    topic: 'latest',
    text: `In ${financialYear.label}, the latest year ${isLast ? 'supplied' : 'with usable figures'}, ${clauses.join(' and ')}${marginText}.${
      isUncertain ? ' These figures need verification.' : ''
    }`,
    sources: uniqueSources([revenue, profit]),
  }
}

/** Compares the first and last reliable revenue. States direction only, not an annual rate. */
function describeTrend(years: readonly YearMetrics[]): SummaryClaim[] {
  const reliable = amounts(years, 'revenue').filter(({ cautions }) => cautions.length === 0)
  const [first, last] = [reliable[0], reliable.at(-1)]
  if (!first || !last || first === last) return []

  const from = `${formatMoney(first.paise)} in ${first.year.label}`
  const to = `${formatMoney(last.paise)} in ${last.year.label}`
  const text =
    first.paise === last.paise
      ? `Reported revenue was the same in ${first.year.label} and ${last.year.label}, at ${formatMoney(first.paise)}.`
      : `Reported revenue ${last.paise > first.paise ? 'rose' : 'fell'} from ${from} to ${to}.`
  return [{ topic: 'trend', text, sources: uniqueSources([first, last]) }]
}

function describeLosses(years: readonly YearMetrics[]): SummaryClaim[] {
  const results = amounts(years, 'profit')
  const losses = results.filter(({ paise }) => paise < 0)
  const lastLoss = losses.at(-1)
  if (!lastLoss) {
    if (results.length < 2 || results.some(({ paise }) => paise === 0)) return []
    return [
      {
        topic: 'losses',
        text: `A profit was reported in all ${formatCount(results.length)} years with a usable result.`,
        sources: uniqueSources(results),
      },
    ]
  }

  const text = `Losses were reported for ${formatYears(losses.map(({ year }) => year))}.`
  const next = results.find(
    ({ year, paise, cautions }) =>
      year.startYear > lastLoss.year.startYear && paise > 0 && cautions.length === 0,
  )
  if (!next) return [{ topic: 'losses', text, sources: uniqueSources(losses) }]

  // Every year in between needs a usable result before the timing can be claimed.
  const between = results.filter(
    ({ year }) => year.startYear > lastLoss.year.startYear && year.startYear < next.year.startYear,
  )
  const isObserved =
    between.length === next.year.startYear - lastLoss.year.startYear - 1 &&
    between.every(({ cautions }) => cautions.length === 0)
  return [
    {
      topic: 'losses',
      text: `${text} The next reliable profit is in ${next.year.label}.${
        isObserved
          ? ''
          : ' The year of the return to profit cannot be confirmed from these filings.'
      }`,
      sources: uniqueSources([...losses, next]),
    },
  ]
}

function describeVerification(years: readonly YearMetrics[]): SummaryClaim[] {
  const claim = (
    affected: readonly YearMetrics[],
    describe: (labels: string) => string,
  ): SummaryClaim[] =>
    affected.length === 0
      ? []
      : [
          {
            topic: 'verification',
            text: describe(formatYears(affected.map(({ financialYear }) => financialYear))),
            sources: uniqueSources(affected.flatMap(({ revenue, profit }) => [revenue, profit])),
          },
        ]
  const isUnusual = ({ findings }: YearMetrics) =>
    findings.some(({ code }) => code === 'unusual-figure')

  return [
    ...claim(
      years.filter(isUnusual),
      (labels) => `Figures for ${labels} are far out of line with nearby years and need checking.`,
    ),
    ...claim(
      years.filter(({ accounts }) => !accounts.selected),
      (labels) => `Accounts for ${labels} disagree, so their figures are not used.`,
    ),
    ...claim(
      years.filter(({ revenue }) => revenue.status === 'available' && revenue.paise < 0),
      (labels) => `Negative revenue is reported for ${labels} and needs checking.`,
    ),
  ]
}

/** Builds the summary from whatever the data supports. Unsupported statements are left out. */
export function buildSummary(
  dataset: ProcessedDataset,
  years: readonly YearMetrics[],
): SummaryClaim[] {
  const latest = findLatest(years)
  return [
    describeCoverage(years, dataset),
    ...(latest ? [describeLatest(latest, latest === years.at(-1))] : []),
    ...describeTrend(years),
    ...describeLosses(years),
    ...describeVerification(years),
  ]
}
