import type { OutlierThresholds, PipelineResult } from '../types/report'
import { detectMissingAccounts } from './detectGaps'
import { detectLoanChronology } from './detectLoanChronology'
import { detectOutliers } from './detectOutliers'
import { parseDataset } from './parseDataset'
import { resolveFilings } from './resolveFilings'

/** File text in, validated and resolved filings out. Pure, so call it once per input. */
export function processFilings(
  rawText: string,
  thresholds?: Partial<OutlierThresholds>,
): PipelineResult {
  const dataset = parseDataset(rawText)
  if (!('records' in dataset)) return dataset

  const { resolved, findings } = resolveFilings(dataset.records)
  return {
    ...dataset,
    resolved,
    findings: [
      ...findings,
      ...detectMissingAccounts(resolved),
      ...detectLoanChronology(resolved.records),
      ...detectOutliers(resolved.accounts, thresholds),
    ],
  }
}
