import type { Field, FilingRecord } from '../types/report'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isField = (value: unknown): value is Field<unknown> =>
  isObject(value) && 'status' in value && 'path' in value

/** Reduces a field to what it means, so 96.4 lakhs equals 0.964 crores and both date formats match. */
function meaning(field: Field<unknown>): unknown {
  if (field.status === 'missing') return ['missing']
  if (field.status === 'invalid') return ['invalid', field.raw]

  const { value } = field
  if (Array.isArray(value))
    return value.map((item: unknown) => (isField(item) ? meaning(item) : item))
  if (isObject(value)) return value.paise ?? value.iso ?? value.key
  return value
}

export const sameMeaning = (a: Field<unknown>, b: Field<unknown>): boolean =>
  JSON.stringify(meaning(a)) === JSON.stringify(meaning(b))

/** Sorts object keys so that key order does not matter. */
const sortKeys = (_key: string, value: unknown): unknown =>
  isObject(value) && !Array.isArray(value)
    ? Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
    : value

/**
 * Two records with the same fingerprint say the same thing. Fields the app does not interpret are
 * compared as written. Returns null if the record is nested too deeply to compare.
 */
export function fingerprint(record: FilingRecord): string | null {
  const fields = Object.values(record).filter(isField)
  const interpreted = new Set(fields.map((field) => field.path))
  const entries: [string, unknown][] = fields.map((field) => [field.path, meaning(field)])

  for (const [key, value] of Object.entries(record.raw as Record<string, unknown>)) {
    if (!interpreted.has(key)) entries.push([key, ['uninterpreted', value]])
  }

  // Once both amounts are in paise, the unit they were reported in adds nothing.
  const unitIsRedundant =
    record.kind === 'accounts' &&
    record.revenue.status === 'valid' &&
    record.profit.status === 'valid'
  const compared = unitIsRedundant ? entries.filter(([path]) => path !== 'unit') : entries
  compared.sort(([a], [b]) => (a < b ? -1 : 1))

  try {
    return JSON.stringify(compared, sortKeys)
  } catch {
    return null
  }
}
