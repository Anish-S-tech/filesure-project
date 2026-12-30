import type { Milestone, TimelineEvent, YearMetrics } from '../types/report'
import { formatMoney } from '../utils/format'
import { plural } from './headlines'

type EventKind = TimelineEvent['filing']['kind']

function capitalMilestone(events: readonly TimelineEvent[]): Pick<Milestone, 'kind' | 'text'> {
  const amounts = events.map(({ filing }) =>
    filing.kind === 'share-allotment' && filing.raised.status === 'valid'
      ? filing.raised.value.paise
      : null,
  )
  const [only] = amounts
  if (amounts.length === 1 && only) {
    return { kind: 'capital-raised', text: `${formatMoney(only)} capital raised` }
  }
  // Separate allotments are counted, not added up, in case two filings describe the same one.
  const hasRaised = amounts.some((amount) => amount !== null && amount > 0)
  return hasRaised
    ? { kind: 'capital-raised', text: `Capital raised, ${plural(events.length, 'filing')}` }
    : { kind: 'shares-allotted', text: 'Shares allotted' }
}

function directorText(events: readonly TimelineEvent[]): string {
  const joined = events.filter(({ filing }) => filing.kind === 'director-joined').length
  const left = events.length - joined
  if (left === 0) return `${plural(joined, 'director')} joined`
  if (joined === 0) return `${plural(left, 'director')} left`
  return `${plural(joined, 'director')} joined, ${left} left`
}

/** Labels the notable filings in a year, most prominent first. */
export function buildMilestones(
  metrics: YearMetrics | null,
  events: readonly TimelineEvent[],
): Milestone[] {
  const milestones: Milestone[] = []

  const revision = metrics?.findings.find(({ code }) => code === 'revised-filing')
  if (revision) {
    milestones.push({
      kind: 'accounts-revised',
      text: 'Revised accounts used',
      sources: revision.sources,
      findings: [revision],
    })
  }

  const add = (
    kinds: readonly EventKind[],
    describe: (matching: TimelineEvent[]) => Pick<Milestone, 'kind' | 'text'>,
  ) => {
    const matching = events.filter(({ filing }) => kinds.includes(filing.kind))
    if (matching.length === 0) return
    milestones.push({
      ...describe(matching),
      sources: matching.map(({ filing }) => filing.source),
      findings: [...new Set(matching.flatMap(({ findings }) => findings))],
    })
  }

  add(['share-allotment'], capitalMilestone)
  add(['director-joined', 'director-left'], (matching) => ({
    kind: 'directors-changed',
    text: directorText(matching),
  }))
  add(['incorporation'], () => ({ kind: 'incorporation', text: 'Incorporation filed' }))
  add(['loan-registered'], ({ length }) => ({
    kind: 'loan-registered',
    text: length === 1 ? 'Loan registered' : `${plural(length, 'loan')} registered`,
  }))
  add(['loan-repaid'], ({ length }) => ({
    kind: 'loan-repaid',
    text: length === 1 ? 'Loan repayment filed' : `${plural(length, 'loan repayment')} filed`,
  }))
  return milestones
}
