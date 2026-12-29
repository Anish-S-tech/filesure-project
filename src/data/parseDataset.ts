import type { DataIssue, DatasetResult, FilingRecord, RejectedRecord } from '../types/report'
import { normalizeRecord } from './normalizeRecord'
import { readField } from './readField'
import { rootSchema, textSchema } from './schemas'

/**
 * Turns the raw file text into independently validated records, in their original order.
 * Duplicates and revisions are deliberately left in place for the resolution step.
 */
export function parseDataset(rawText: string): DatasetResult {
  let root: unknown
  try {
    root = JSON.parse(rawText)
  } catch {
    return { status: 'invalid-json', rawText, message: 'The filings file is not valid JSON.' }
  }

  const parsedRoot = rootSchema.safeParse(root)
  if (!parsedRoot.success) {
    return {
      status: 'malformed-root',
      rawText,
      message: 'The filings file does not contain a list of filings.',
    }
  }

  const { filings, company, note } = parsedRoot.data
  const issues: DataIssue[] = []
  const context = { source: null, issues }
  const records: FilingRecord[] = []
  const rejected: RejectedRecord[] = []

  filings.forEach((raw, index) => {
    const record = normalizeRecord(raw, index)
    if (record.kind === 'rejected') rejected.push(record)
    else records.push(record)
  })

  return {
    status: records.length > 0 ? 'ready' : filings.length > 0 ? 'no-usable-records' : 'empty',
    rawText,
    company: readField(company, 'company', textSchema, context),
    note: readField(note, 'note', textSchema, context, { required: false }),
    records,
    rejected,
    issues,
  }
}
