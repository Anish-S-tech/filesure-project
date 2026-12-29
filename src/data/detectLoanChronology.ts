import type { FilingFinding, FilingRecord, LoanFiling } from '../types/report'

const isLoan = (record: FilingRecord): record is LoanFiling =>
  record.kind === 'loan-registered' || record.kind === 'loan-repaid'

const paiseOf = ({ amount }: LoanFiling) => (amount.status === 'valid' ? amount.value.paise : null)

/**
 * Flags a repayment when no loan registered by the same lender, on or before that date, is large
 * enough to cover it. Smaller repayments pass because they may be partial. Unknown amounts and
 * undated registrations get the benefit of the doubt. Findings never link two filings as one loan.
 */
export function detectLoanChronology(records: readonly FilingRecord[]): FilingFinding[] {
  const lenders = new Map<string, { dated: [string, LoanFiling][]; uncertain: boolean }>()

  for (const loan of records.filter(isLoan)) {
    if (loan.lender.status !== 'valid') continue
    const name = loan.lender.value.toLowerCase().replace(/\s+/g, ' ')
    const lender = lenders.get(name) ?? { dated: [], uncertain: false }
    lenders.set(name, lender)
    if (loan.filed.status === 'valid') lender.dated.push([loan.filed.value.iso, loan])
    else if (loan.kind === 'loan-registered') lender.uncertain = true
  }

  const findings: FilingFinding[] = []
  for (const { dated, uncertain } of lenders.values()) {
    if (uncertain) continue
    // On the same day, assume registration came first ("loan-registered" < "loan-repaid").
    dated.sort(([a, x], [b, y]) =>
      a === b ? (x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : 0) : a < b ? -1 : 1,
    )

    const uncovered = new Set<LoanFiling>()
    let largestRegistered = -1
    for (const [, loan] of dated) {
      if (loan.kind === 'loan-registered') {
        largestRegistered = Math.max(largestRegistered, paiseOf(loan) ?? Infinity)
      } else if ((paiseOf(loan) ?? 0) > largestRegistered) {
        uncovered.add(loan)
      }
    }

    // Walk backwards to find the nearest later registration of the same amount.
    const laterByAmount = new Map<number, LoanFiling>()
    for (const [, loan] of dated.toReversed()) {
      const paise = paiseOf(loan)
      if (loan.kind === 'loan-registered') {
        if (paise !== null) laterByAmount.set(paise, loan)
      } else if (uncovered.has(loan)) {
        findings.push(describe(loan, paise === null ? undefined : laterByAmount.get(paise)))
      }
    }
  }
  return findings.sort((a, b) => (a.sources[0]?.index ?? 0) - (b.sources[0]?.index ?? 0))
}

function describe(repayment: LoanFiling, later: LoanFiling | undefined): FilingFinding {
  return later
    ? {
        code: 'loan-repaid-before-registered',
        message:
          'This repayment was filed before a loan of the same amount from the same lender was registered. They may be separate loans, and filing dates do not show when money moved.',
        sources: [repayment.source, later.source],
      }
    : {
        code: 'loan-repayment-unmatched',
        message:
          'No earlier registration from this lender in the supplied filings is large enough to cover this repayment. An earlier filing may be missing.',
        sources: [repayment.source],
      }
}
