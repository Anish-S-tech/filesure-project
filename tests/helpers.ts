import { deriveInsights } from '../src/insights/deriveInsights'
import { processFilings } from '../src/data/processFilings'
import type { OutlierFinding, OutlierThresholds, ProcessedDataset } from '../src/types/report'

export function processText(
  text: string,
  thresholds?: Partial<OutlierThresholds>,
): ProcessedDataset {
  const result = processFilings(text, thresholds)
  if (!('records' in result)) throw new Error(`Unreadable dataset: ${result.status}`)
  return result
}

export const processRecords = (...filings: unknown[]) =>
  processText(JSON.stringify({ company: 'A', filings }))

/** Findings as [code, source positions], for compact assertions. */
export const summarize = ({ findings }: ProcessedDataset) =>
  findings.map(({ code, sources }) => [code, sources.map(({ index }) => index)])

export const accounts = (id: string, financial_year: unknown, changes: object = {}) => ({
  id,
  form: 'Accounts',
  filed: '2022-10-27',
  financial_year,
  unit: 'lakhs',
  revenue: 100,
  profit: 10,
  ...changes,
})

export const loan = (form: 'registered' | 'repaid', filed: unknown, changes: object = {}) => ({
  id: `${form} ${String(filed)}`,
  form: `Loan ${form}`,
  filed,
  financial_year: null,
  lender: 'Bank',
  amount_inr: 500,
  ...changes,
})

/**
 * Processes consecutive years from FY 2010-11 given as [revenue, profit] in lakhs. A null entry
 * leaves the year out.
 */
export function outliersIn(
  years: ([unknown, unknown] | null)[],
  thresholds?: Partial<OutlierThresholds>,
): OutlierFinding[] {
  const filings = years.flatMap((figures, offset) =>
    figures
      ? [
          accounts(`Y${offset}`, `${2010 + offset}-${11 + offset}`, {
            revenue: figures[0],
            profit: figures[1],
          }),
        ]
      : [],
  )
  return processText(JSON.stringify({ company: 'A', filings }), thresholds).findings.filter(
    (finding) => finding.code === 'unusual-figure',
  )
}

/** Insights for consecutive years from FY 2010-11, given as [revenue, profit] in lakhs. */
export const insightsFor = (...years: ([unknown, unknown] | null)[]) =>
  deriveInsights(
    processRecords(
      ...years.flatMap((figures, offset) =>
        figures
          ? [
              accounts(`Y${offset}`, `${2010 + offset}-${11 + offset}`, {
                revenue: figures[0],
                profit: figures[1],
              }),
            ]
          : [],
      ),
    ),
  )
