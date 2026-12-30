import type {
  AccountsFiling,
  AnnualReturnFiling,
  DuplicateGroup,
  FilingRecord,
  Finding,
  PeriodFinding,
  PeriodResolution,
  ResolvedFilings,
} from '../types/report'
import { fingerprint, sameMeaning } from './compareRecords'

type PeriodFiling = AccountsFiling | AnnualReturnFiling

/** Notes that explicitly mark a revision. Matched whole, so "Not revised" does not count. */
const REVISION_NOTES: ReadonlySet<string> = new Set(['revised', 'amended', 'restated'])

function groupBy<K, T>(items: readonly T[], keyOf: (item: T) => K | null): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    if (key === null) continue
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

const refs = (records: readonly FilingRecord[]) => records.map((record) => record.source)

const isRevision = ({ note }: FilingRecord) =>
  note.status === 'valid' && REVISION_NOTES.has(note.value.toLowerCase())

const filedOn = ({ filed }: FilingRecord) => (filed.status === 'valid' ? filed.value.iso : null)

/** Same ID and same content. A shared ID alone is not enough, and neither is shared content. */
function findDuplicates(records: readonly FilingRecord[], findings: Finding[]): DuplicateGroup[] {
  const duplicates: DuplicateGroup[] = []

  for (const sameId of groupBy(records, (record) => record.source.id).values()) {
    if (sameId.length === 1) continue
    const distinct: FilingRecord[] = []

    for (const [print, group] of groupBy(sameId, (record) => fingerprint(record) ?? record)) {
      const [kept, ...copies] = group
      if (!kept) continue
      distinct.push(kept)
      if (typeof print !== 'string' || copies.length === 0) continue
      duplicates.push({ kept, copies })
      findings.push({
        code: 'duplicate-filing',
        message:
          'The same filing appears more than once with matching content. It is counted once.',
        sources: refs(group),
      })
    }

    // Versions of one period are settled, and reported, by resolvePeriods.
    const periods = new Set(distinct.map((record) => periodKey(record) ?? record))
    if (distinct.length > 1 && periods.size > 1) {
      findings.push({
        code: 'conflicting-id',
        message:
          'Different filings share this ID. All are kept, because a shared ID does not show which is right.',
        sources: refs(distinct),
      })
    }
  }
  return duplicates
}

function periodKey(record: FilingRecord): string | null {
  const hasPeriod = record.kind === 'accounts' || record.kind === 'annual-return'
  return hasPeriod && record.financialYear.status === 'valid'
    ? `${record.kind} ${record.financialYear.value.key}`
    : null
}

/**
 * Finds the filing that explicitly revises all the others, or null when that is unclear: no
 * revision is marked, several cannot be ordered, or another version was filed after it.
 */
function findRevision<T extends PeriodFiling>(versions: readonly T[]): T | null {
  const revisions = versions.filter(isRevision)
  const [first, ...others] = revisions
  if (!first) return null

  let latest = first
  for (const candidate of others) {
    const [current, next] = [filedOn(latest), filedOn(candidate)]
    if (!current || !next) return null
    if (next > current) latest = candidate
  }

  const latestDate = filedOn(latest)
  const isContradicted = versions.some((version) => {
    if (version === latest) return false
    const date = filedOn(version)
    if (!date || !latestDate) return false
    return isRevision(version) ? date >= latestDate : date > latestDate
  })
  return isContradicted ? null : latest
}

const figuresMatch = (a: PeriodFiling, b: PeriodFiling): boolean => {
  if (a.kind === 'accounts' && b.kind === 'accounts') {
    return sameMeaning(a.revenue, b.revenue) && sameMeaning(a.profit, b.profit)
  }
  return (
    a.kind === 'annual-return' &&
    b.kind === 'annual-return' &&
    sameMeaning(a.shareholders, b.shareholders)
  )
}

function settle<T extends PeriodFiling>(
  versions: T[],
): Pick<PeriodResolution<T>, 'status' | 'selected'> {
  const [first, ...others] = versions
  if (!first) return { status: 'conflict', selected: null }
  if (others.length === 0) return { status: 'single', selected: first }

  const revision = findRevision(versions)
  if (revision) return { status: 'revised', selected: revision }
  return others.every((other) => figuresMatch(first, other))
    ? { status: 'agreeing', selected: first }
    : { status: 'conflict', selected: null }
}

const PERIOD_FINDINGS: Record<
  Exclude<PeriodResolution<PeriodFiling>['status'], 'single'>,
  Pick<PeriodFinding, 'code' | 'message'>
> = {
  revised: {
    code: 'revised-filing',
    message:
      'One filing is explicitly marked as revised. Its figures are used and the other versions are kept for reference.',
  },
  agreeing: {
    code: 'agreeing-versions',
    message: 'More than one filing covers this year. They report the same figures.',
  },
  conflict: {
    code: 'conflicting-versions',
    message:
      'Filings for this year disagree and none is clearly the latest revision. No figures are used for this year.',
  },
}

function resolvePeriods<T extends PeriodFiling>(
  filings: readonly T[],
  findings: Finding[],
): PeriodResolution<T>[] {
  const periods: PeriodResolution<T>[] = []

  for (const versions of groupBy(filings, periodKey).values()) {
    const year = versions[0]?.financialYear
    if (year?.status !== 'valid') continue
    periods.push({ financialYear: year.value, versions, ...settle(versions) })
  }
  periods.sort((a, b) => a.financialYear.startYear - b.financialYear.startYear)

  for (const { financialYear, status, selected, versions } of periods) {
    const [first] = versions
    if (status === 'single' || !first) continue
    const others = versions.filter((version) => version !== selected)
    findings.push({
      ...PERIOD_FINDINGS[status],
      filingKind: first.kind,
      financialYear,
      sources: refs(selected ? [selected, ...others] : versions),
    })
  }
  return periods
}

/** Removes exact duplicates, then settles each year. Records are referenced, never modified. */
export function resolveFilings(all: readonly FilingRecord[]): {
  resolved: ResolvedFilings
  findings: Finding[]
} {
  const findings: Finding[] = []
  const duplicates = findDuplicates(all, findings)
  const copies = new Set(duplicates.flatMap((group) => group.copies))
  const records = all.filter((record) => !copies.has(record))

  const accounts = resolvePeriods(
    records.filter((record) => record.kind === 'accounts'),
    findings,
  )
  const annualReturns = resolvePeriods(
    records.filter((record) => record.kind === 'annual-return'),
    findings,
  )
  return { resolved: { records, duplicates, accounts, annualReturns }, findings }
}
