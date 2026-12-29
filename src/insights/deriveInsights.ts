import type { Insights, ProcessedDataset } from '../types/report'
import { deriveYearMetrics } from './metrics'
import { buildSummary, findLatest } from './summary'
import { buildTimeline } from './timeline'

/** Everything the page says about the company, derived once from the processed filings. */
export function deriveInsights(dataset: ProcessedDataset): Insights {
  const years = deriveYearMetrics(dataset.resolved, dataset.findings)
  return {
    companyName: dataset.company.status === 'valid' ? dataset.company.value : null,
    years,
    latest: findLatest(years),
    ...buildTimeline(dataset, years),
    summary: buildSummary(dataset, years),
  }
}
