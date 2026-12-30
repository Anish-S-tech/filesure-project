import type { FinancialYear, SourceRef } from '../types/report'

export function sourceLabel(source: SourceRef): string {
  return source.id ?? `Record #${source.index + 1}`
}

/** Compact tick label for tight mobile axes while keeping full FY labels elsewhere. */
export function shortYearLabel(fy: FinancialYear): string {
  const start = String(fy.startYear % 100).padStart(2, '0')
  const end = String((fy.startYear + 1) % 100).padStart(2, '0')
  return `’${start}–${end}`
}
