import type { MissingAccountsFinding, ResolvedFilings } from '../types/report'
import { financialYearStarting } from '../utils/dates'

/**
 * Reports years without accounts between the first and last year that have them. A year whose
 * filings conflict is not missing. Years outside that range are unknown, so nothing is claimed.
 */
export function detectMissingAccounts({
  accounts,
  records,
}: ResolvedFilings): MissingAccountsFinding[] {
  const unplaced = records
    .filter((record) => record.kind === 'accounts' && record.financialYear.status !== 'valid')
    .map((record) => record.source)

  return accounts.flatMap((after, position) => {
    const before = accounts[position - 1]
    if (!before) return []
    const yearCount = after.financialYear.startYear - before.financialYear.startYear - 1
    if (yearCount < 1) return []

    const neighbors = [before, after].flatMap(({ selected, versions }) =>
      selected ? [selected] : versions,
    )
    return {
      code: 'missing-accounts',
      message:
        'No accounts for this period appear in the supplied filings, although accounts exist before and after it. This does not show whether they were filed elsewhere.',
      sources: neighbors.map((record) => record.source),
      from: financialYearStarting(before.financialYear.startYear + 1),
      to: financialYearStarting(after.financialYear.startYear - 1),
      yearCount,
      unplaced,
    }
  })
}
