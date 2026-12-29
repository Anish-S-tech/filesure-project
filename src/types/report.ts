/** Where a record came from. `index` is its position in the original `filings` array. */
export interface SourceRef {
  index: number
  id: string | null
}

export type IssueCode =
  | 'missing-field'
  | 'wrong-type'
  | 'empty-text'
  | 'invalid-date'
  | 'invalid-financial-year'
  | 'unrecognized-form'
  | 'unknown-unit'
  | 'unit-unavailable'
  | 'not-finite'
  | 'invalid-number'
  | 'not-whole-number'
  | 'negative-not-allowed'
  | 'negative-revenue'
  | 'unsupported-precision'
  | 'ambiguous-precision'
  | 'unsafe-range'
  | 'not-an-object'
  | 'no-usable-fields'

export interface DataIssue {
  code: IssueCode
  /** Source field, such as `revenue` or `directors[1]`. Null when the whole record is affected. */
  path: string | null
  message: string
  /** Null for dataset-level fields such as `company`. */
  source: SourceRef | null
}

/** A source field with its untouched input. Only `valid` fields carry a usable value. */
export type Field<T> = ValidField<T> | MissingField | InvalidField

export interface ValidField<T> {
  status: 'valid'
  path: string
  raw: unknown
  value: T
}

export interface MissingField {
  status: 'missing'
  path: string
  /** `null` when the source said null, `undefined` when the key was absent. */
  raw: null | undefined
}

export interface InvalidField {
  status: 'invalid'
  path: string
  raw: unknown
  code: IssueCode
}

export type MoneyUnit = 'rupees' | 'lakhs' | 'crores'

/** paise = reportedAmount × rupeesPerUnit × 100, calculated exactly. */
export interface Money {
  paise: number
  /** The amount as a decimal string, in the reported unit. */
  reportedAmount: string
  unit: MoneyUnit
  rupeesPerUnit: number
}

export interface FilingDate {
  /** Sortable YYYY-MM-DD. */
  iso: string
  sourceFormat: 'YYYY-MM-DD' | 'DD/MM/YYYY'
}

export interface FinancialYear {
  /** April of this calendar year begins the period. */
  startYear: number
  /** Source form, such as `2021-22`. */
  key: string
  /** Display form, such as `FY 2021–22`. */
  label: string
}

/**
 * Analysis a record must be left out of, although its reported values stay visible.
 * - `period`: anything that needs to know which financial year the record covers.
 * - `revenue-growth`: revenue comparisons with a neighboring year. Profit growth is unaffected.
 * - `margin`: profit as a share of revenue.
 */
export type AnalysisScope = 'period' | 'revenue-growth' | 'margin'

export interface AnalysisExclusion {
  scope: AnalysisScope
  /** The source field responsible. Its issue explains why. */
  path: string
}

interface FilingBase {
  source: SourceRef
  /** The original record, unmodified. */
  raw: unknown
  id: Field<string>
  form: Field<string>
  filed: Field<FilingDate>
  financialYear: Field<FinancialYear>
  note: Field<string>
  issues: DataIssue[]
  exclusions: AnalysisExclusion[]
}

export interface IncorporationFiling extends FilingBase {
  kind: 'incorporation'
  directors: Field<Field<string>[]>
  capital: Field<Money>
}

export interface AccountsFiling extends FilingBase {
  kind: 'accounts'
  unit: Field<MoneyUnit>
  revenue: Field<Money>
  profit: Field<Money>
}

export interface AnnualReturnFiling extends FilingBase {
  kind: 'annual-return'
  shareholders: Field<number>
}

export interface ShareAllotmentFiling extends FilingBase {
  kind: 'share-allotment'
  shares: Field<number>
  raised: Field<Money>
}

export interface LoanFiling extends FilingBase {
  kind: 'loan-registered' | 'loan-repaid'
  lender: Field<string>
  amount: Field<Money>
}

export interface DirectorFiling extends FilingBase {
  kind: 'director-joined' | 'director-left'
  name: Field<string>
}

/** The form is missing, invalid or unfamiliar. Its other fields stay in `raw`, uninterpreted. */
export interface UnknownFiling extends FilingBase {
  kind: 'unknown'
}

export type FilingRecord =
  | IncorporationFiling
  | AccountsFiling
  | AnnualReturnFiling
  | ShareAllotmentFiling
  | LoanFiling
  | DirectorFiling
  | UnknownFiling

export type FilingKind = FilingRecord['kind']

/** A record with nothing usable in it, kept for audit. */
export interface RejectedRecord {
  kind: 'rejected'
  source: SourceRef
  raw: unknown
  issues: DataIssue[]
}

export interface ParsedDataset {
  /** `empty`: no records supplied. `no-usable-records`: records supplied, all rejected. */
  status: 'ready' | 'empty' | 'no-usable-records'
  rawText: string
  company: Field<string>
  note: Field<string>
  records: FilingRecord[]
  rejected: RejectedRecord[]
  /** Dataset-level issues. Record issues stay on their record. */
  issues: DataIssue[]
}

export interface UnreadableDataset {
  status: 'invalid-json' | 'malformed-root'
  rawText: string
  message: string
}

export type DatasetResult = ParsedDataset | UnreadableDataset
