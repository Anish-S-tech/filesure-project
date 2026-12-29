import type { z } from 'zod'
import type {
  AnalysisExclusion,
  DataIssue,
  Field,
  FilingKind,
  FilingRecord,
  RejectedRecord,
  SourceRef,
} from '../types/report'
import { createIssue } from './issues'
import { readField } from './readField'
import {
  countSchema,
  filingDateSchema,
  financialYearSchema,
  listSchema,
  moneySchemas,
  recordSchema,
  rupeeAmountSchema,
  textSchema,
  unitSchema,
} from './schemas'

const KIND_BY_FORM: ReadonlyMap<string, FilingKind> = new Map([
  ['incorporation', 'incorporation'],
  ['accounts', 'accounts'],
  ['annual return', 'annual-return'],
  ['share allotment', 'share-allotment'],
  ['loan registered', 'loan-registered'],
  ['loan repaid', 'loan-repaid'],
  ['director joined', 'director-joined'],
  ['director left', 'director-left'],
])

/** Normalizes one untrusted entry. Never throws and never modifies `raw`. */
export function normalizeRecord(raw: unknown, index: number): FilingRecord | RejectedRecord {
  const issues: DataIssue[] = []
  const source: SourceRef = { index, id: null }
  const context = { source, issues }

  if (!recordSchema.safeParse(raw).success) {
    issues.push(createIssue('not-an-object', null, source))
    return { kind: 'rejected', source, raw, issues }
  }

  const values = raw as Record<string, unknown>
  const read = <T>(path: string, schema: z.ZodType<T>, options?: { required: boolean }) =>
    readField(
      Object.hasOwn(values, path) ? values[path] : undefined,
      path,
      schema,
      context,
      options,
    )

  const id = read('id', textSchema)
  if (id.status === 'valid') source.id = id.value

  const form = read('form', textSchema)
  const kind = form.status === 'valid' ? KIND_BY_FORM.get(form.value.toLowerCase()) : undefined
  if (form.status === 'valid' && !kind) {
    issues.push(createIssue('unrecognized-form', 'form', source))
  }

  // Accounts and returns must state their year. For events a null year is normal: it stays missing,
  // without an issue, and no year is derived here.
  const needsYear = kind === 'accounts' || kind === 'annual-return'
  const filed = read('filed', filingDateSchema)
  const financialYear = read('financial_year', financialYearSchema, { required: needsYear })
  const note = read('note', textSchema, { required: false })

  if (![form, filed, financialYear].some((field) => field.status === 'valid')) {
    issues.push(createIssue('no-usable-fields', null, source))
    return { kind: 'rejected', source, raw, issues }
  }

  const exclusions: AnalysisExclusion[] = []
  if (needsYear && financialYear.status !== 'valid') {
    exclusions.push({ scope: 'period', path: financialYear.path })
  }

  const base = { source, raw, id, form, filed, financialYear, note, issues, exclusions }

  switch (kind) {
    case 'incorporation': {
      const list = read('directors', listSchema)
      const directors: Field<Field<string>[]> =
        list.status === 'valid'
          ? {
              ...list,
              value: list.value.map((name, position) =>
                readField(name, `directors[${position}]`, textSchema, context),
              ),
            }
          : list
      return { ...base, kind, directors, capital: read('capital_inr', rupeeAmountSchema) }
    }
    case 'accounts': {
      const unit = read('unit', unitSchema)
      const scale = unit.status === 'valid' ? unit.value : 'unavailable'
      const revenue = read('revenue', moneySchemas[scale])
      const profit = read('profit', moneySchemas[scale])
      if (revenue.status === 'valid' && revenue.value.paise < 0) {
        issues.push(createIssue('negative-revenue', revenue.path, source))
        exclusions.push(
          { scope: 'revenue-growth', path: revenue.path },
          { scope: 'margin', path: revenue.path },
        )
      }
      return { ...base, kind, unit, revenue, profit }
    }
    case 'annual-return':
      return { ...base, kind, shareholders: read('shareholders', countSchema) }
    case 'share-allotment':
      return {
        ...base,
        kind,
        shares: read('shares', countSchema),
        raised: read('raised_inr', rupeeAmountSchema),
      }
    case 'loan-registered':
    case 'loan-repaid':
      return {
        ...base,
        kind,
        lender: read('lender', textSchema),
        amount: read('amount_inr', rupeeAmountSchema),
      }
    case 'director-joined':
    case 'director-left':
      return { ...base, kind, name: read('name', textSchema) }
    default:
      return { ...base, kind: 'unknown' }
  }
}
