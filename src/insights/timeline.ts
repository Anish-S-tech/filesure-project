import type {
  Field,
  Finding,
  FinancialYear,
  FilingRecord,
  Money,
  ProcessedDataset,
  TimelineEvent,
  TimelineGap,
  TimelineYear,
  YearMetrics,
} from '../types/report'
import { financialYearContaining, financialYearStarting } from '../utils/dates'
import { formatCount, formatList, formatMoney } from '../utils/format'
import { describeAccountsYear, describeYearWithoutAccounts, findHighestRevenue } from './headlines'
import { buildMilestones } from './milestones'

type EventFiling = TimelineEvent['filing']

const isEvent = (record: FilingRecord): record is EventFiling =>
  record.kind !== 'accounts' && record.kind !== 'annual-return'

const valueOf = <T>(field: Field<T>): T | null => (field.status === 'valid' ? field.value : null)

const amountOf = (field: Field<Money>): string | null => {
  const money = valueOf(field)
  return money && formatMoney(money.paise)
}

/** States what was filed, leaving out anything the filing does not give. */
function describeEvent(filing: EventFiling): string {
  switch (filing.kind) {
    case 'incorporation': {
      const names = (valueOf(filing.directors) ?? []).map(valueOf).filter((name) => name !== null)
      const capital = amountOf(filing.capital)
      return [
        'Incorporation filed.',
        ...(names.length > 0 ? [`Directors named: ${formatList(names)}.`] : []),
        ...(capital ? [`Capital: ${capital}.`] : []),
      ].join(' ')
    }
    case 'share-allotment': {
      const shares = valueOf(filing.shares)
      const raised = amountOf(filing.raised)
      const what =
        shares === null
          ? 'Share allotment filed'
          : `Allotment of ${formatCount(shares)} shares filed`
      return raised ? `${what}, raising ${raised}.` : `${what}.`
    }
    case 'loan-registered':
    case 'loan-repaid': {
      const amount = amountOf(filing.amount)
      const lender = valueOf(filing.lender)
      const what = filing.kind === 'loan-registered' ? 'Loan registration' : 'Loan repayment'
      return `${what} filed${amount ? ` for ${amount}` : ''}${lender ? `, lender ${lender}` : ''}.`
    }
    case 'director-joined':
    case 'director-left': {
      const name = valueOf(filing.name) ?? 'name not given'
      return `Director ${filing.kind === 'director-joined' ? 'joined' : 'left'}: ${name}.`
    }
    case 'unknown': {
      const form = valueOf(filing.form)
      return form ? `Unrecognized filing type: ${form}.` : 'Filing with no usable type.'
    }
  }
}

function placeEvent(filing: EventFiling): [FinancialYear, TimelineEvent['placedBy']] | null {
  const stated = valueOf(filing.financialYear)
  if (stated) return [stated, 'financial-year']
  const filed = valueOf(filing.filed)
  return filed && [financialYearContaining(filed), 'filing-date']
}

const filedOrder = ({ filing }: TimelineEvent) => valueOf(filing.filed)?.iso ?? '~'

export function buildTimeline(
  { resolved, findings }: ProcessedDataset,
  metrics: readonly YearMetrics[],
): { timeline: (TimelineYear | TimelineGap)[]; unplaced: FilingRecord[] } {
  const eventFindings = new Map<number, Finding[]>()
  const returnFindings = new Map<number, Finding[]>()
  const add = (map: Map<number, Finding[]>, key: number, finding: Finding) =>
    map.set(key, [...(map.get(key) ?? []), finding])
  for (const finding of findings) {
    if ('filingKind' in finding && finding.filingKind === 'annual-return') {
      add(returnFindings, finding.financialYear.startYear, finding)
    } else if (!('financialYear' in finding) && finding.code !== 'missing-accounts') {
      for (const { index } of finding.sources) add(eventFindings, index, finding)
    }
  }
  const missing = findings.filter((finding) => finding.code === 'missing-accounts')

  const years = new Map<number, FinancialYear>()
  const events = new Map<number, TimelineEvent[]>()
  const unplaced: FilingRecord[] = []
  for (const record of resolved.records) {
    if (!isEvent(record)) {
      if (record.financialYear.status !== 'valid') unplaced.push(record)
      continue
    }
    const placement = placeEvent(record)
    if (!placement) {
      unplaced.push(record)
      continue
    }
    const [year, placedBy] = placement
    years.set(year.startYear, year)
    const group = events.get(year.startYear) ?? []
    events.set(year.startYear, group)
    group.push({
      filing: record,
      text: describeEvent(record),
      placedBy,
      findings: eventFindings.get(record.source.index) ?? [],
    })
  }

  const metricsByYear = new Map(metrics.map((year) => [year.financialYear.startYear, year]))
  const returnsByYear = new Map(
    resolved.annualReturns.map((annual) => [annual.financialYear.startYear, annual]),
  )
  for (const { financialYear } of [...metrics, ...resolved.annualReturns]) {
    years.set(financialYear.startYear, financialYear)
  }

  const timeline: (TimelineYear | TimelineGap)[] = []
  const highest = findHighestRevenue(metrics)
  let previous: number | null = null
  for (const financialYear of [...years.values()].sort((a, b) => a.startYear - b.startYear)) {
    const { startYear } = financialYear
    if (previous !== null && startYear - previous > 1) {
      timeline.push(describeGap(previous + 1, startYear - 1, missing))
    }
    previous = startYear

    const yearMetrics = metricsByYear.get(startYear) ?? null
    const gap = yearMetrics
      ? undefined
      : missing.find(({ from, to }) => from.startYear <= startYear && startYear <= to.startYear)
    const yearEvents = (events.get(startYear) ?? []).sort((a, b) => {
      const [first, second] = [filedOrder(a), filedOrder(b)]
      return first < second ? -1 : first > second ? 1 : 0
    })
    const milestones = buildMilestones(yearMetrics, yearEvents)
    timeline.push({
      kind: 'year',
      financialYear,
      ...(yearMetrics
        ? describeAccountsYear(yearMetrics, highest)
        : describeYearWithoutAccounts(yearEvents, milestones, gap?.sources ?? [])),
      milestones,
      metrics: yearMetrics,
      annualReturn: returnsByYear.get(startYear) ?? null,
      events: yearEvents,
      findings: [
        ...(yearMetrics?.findings ?? []),
        ...(gap ? [gap] : []),
        ...(returnFindings.get(startYear) ?? []),
      ],
    })
  }
  return { timeline, unplaced }
}

function describeGap(
  from: number,
  to: number,
  missing: readonly Extract<Finding, { code: 'missing-accounts' }>[],
): TimelineGap {
  const finding = missing.find(
    (candidate) => candidate.from.startYear <= from && to <= candidate.to.startYear,
  )
  const sources = finding?.sources ?? []
  return {
    kind: 'gap',
    from: financialYearStarting(from),
    to: financialYearStarting(to),
    yearCount: to - from + 1,
    headline: { text: 'No filings supplied', sources },
    detail: {
      text: `No filings for ${from === to ? 'this year' : 'these years'} appear in the supplied data.`,
      sources,
    },
  }
}
