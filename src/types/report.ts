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
 * - `profit-growth`: profit comparisons with a neighboring year.
 * - `margin`: profit as a share of revenue.
 */
export type AnalysisScope = 'period' | 'revenue-growth' | 'profit-growth' | 'margin'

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

/** Records whose ID and normalized content all match. `kept` is counted; `copies` are audit only. */
export interface DuplicateGroup {
  kept: FilingRecord
  copies: FilingRecord[]
}

/**
 * How one financial year's filings were settled.
 * - `single`: one filing.
 * - `revised`: an explicit revision replaced the others.
 * - `agreeing`: several filings report the same figures.
 * - `conflict`: the figures disagree with no clear revision, so nothing is selected.
 */
export interface PeriodResolution<T extends AccountsFiling | AnnualReturnFiling> {
  financialYear: FinancialYear
  status: 'single' | 'revised' | 'agreeing' | 'conflict'
  selected: T | null
  /** Every distinct filing for the year in source order, including superseded ones. */
  versions: T[]
}

export interface ResolvedFilings {
  /** Records left after removing exact duplicates, in source order. */
  records: FilingRecord[]
  duplicates: DuplicateGroup[]
  /** Sorted by year. Filings without a valid year stay in `records` only. */
  accounts: PeriodResolution<AccountsFiling>[]
  annualReturns: PeriodResolution<AnnualReturnFiling>[]
}

interface FindingBase {
  /** States what was observed and what it does not prove. Never contains source text. */
  message: string
  sources: SourceRef[]
}

export interface FilingFinding extends FindingBase {
  code:
    | 'duplicate-filing'
    | 'conflicting-id'
    | 'loan-repaid-before-registered'
    | 'loan-repayment-unmatched'
}

export interface PeriodFinding extends FindingBase {
  code: 'revised-filing' | 'agreeing-versions' | 'conflicting-versions'
  filingKind: 'accounts' | 'annual-return'
  financialYear: FinancialYear
}

/** A run of years without accounts, kept as a range so extreme spans cost nothing. */
export interface MissingAccountsFinding extends FindingBase {
  code: 'missing-accounts'
  from: FinancialYear
  to: FinancialYear
  yearCount: number
  /** Accounts with no valid year. One of them might belong in this gap. */
  unplaced: SourceRef[]
}

export interface OutlierThresholds {
  /** How many times larger or smaller than its neighbors a figure must be. */
  minimumRatio: number
  /** How close to its neighbors a figure must land for a unit mix-up to be mentioned. */
  unitFitRatio: number
  /** The furthest year that may be used for comparison. */
  maximumYearsApart: number
}

/** A figure far out of line with nearby years. The reported value is never changed. */
export interface OutlierFinding extends FindingBase {
  code: 'unusual-figure'
  /** The source field in question. */
  path: 'revenue' | 'profit'
  financialYear: FinancialYear
  direction: 'lower' | 'higher'
  /** `low` when there is one neighbor or profit stands alone, `high` when both fields agree. */
  confidence: 'low' | 'medium' | 'high'
  comparisons: { financialYear: FinancialYear; source: SourceRef; ratio: number }[]
  /** Units that would bring the figure in line. A question to check, not a correction. */
  fittingUnits: MoneyUnit[]
  thresholds: OutlierThresholds
  /** Calculations that must not use this year. */
  withheld: Exclude<AnalysisScope, 'period'>[]
}

export type Finding = FilingFinding | PeriodFinding | MissingAccountsFinding | OutlierFinding

export interface ProcessedDataset extends ParsedDataset {
  resolved: ResolvedFilings
  findings: Finding[]
}

export type PipelineResult = ProcessedDataset | UnreadableDataset
