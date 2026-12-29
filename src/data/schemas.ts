import { z } from 'zod'
import type { IssueCode, MoneyUnit } from '../types/report'
import { parseFilingDate, parseFinancialYear } from '../utils/dates'
import { toMoney } from '../utils/money'

/*
 * Every schema reports an IssueCode as its error message. `readField` turns that code into a
 * DataIssue, so the validation outcome stays typed and testable.
 */
const error = (code: IssueCode) => ({ error: code })

export const rootSchema = z.looseObject({ filings: z.array(z.unknown()) })
export const recordSchema = z.record(z.string(), z.unknown())
export const listSchema = z.array(z.unknown(), error('wrong-type'))

const stringSchema = z.string(error('wrong-type'))
const numberSchema = z.number({
  error: ({ input }): IssueCode => {
    if (typeof input === 'number') return 'not-finite'
    return typeof input === 'string' ? 'invalid-number' : 'wrong-type'
  },
})

export const textSchema = stringSchema.trim().min(1, error('empty-text'))

const WHOLE_NUMBER_TEXT = /^-?(0|[1-9]\d*)$/

export const countSchema = z
  .preprocess(
    (input) => (typeof input === 'string' && WHOLE_NUMBER_TEXT.test(input) ? Number(input) : input),
    numberSchema,
  )
  .refine(Number.isSafeInteger, { ...error('not-whole-number'), abort: true })
  .refine((count) => count >= 0, error('negative-not-allowed'))

/** Lifts a parser that returns null on failure into a schema. */
function parsedText<T>(parse: (text: string) => T | null, code: IssueCode) {
  return stringSchema.transform((text, context): T => {
    const value = parse(text)
    if (value !== null) return value
    context.addIssue({ code: 'custom', message: code })
    return z.NEVER
  })
}

export const filingDateSchema = parsedText(parseFilingDate, 'invalid-date')
export const financialYearSchema = parsedText(parseFinancialYear, 'invalid-financial-year')

const UNIT_BY_NAME: ReadonlyMap<string, MoneyUnit> = new Map([
  ['rupee', 'rupees'],
  ['rupees', 'rupees'],
  ['lakh', 'lakhs'],
  ['lakhs', 'lakhs'],
  ['crore', 'crores'],
  ['crores', 'crores'],
])

export const unitSchema = parsedText(
  (text) => UNIT_BY_NAME.get(text.trim().toLowerCase()) ?? null,
  'unknown-unit',
)

const amountSchema = z.custom<number | string>(
  (input) => typeof input === 'number' || typeof input === 'string',
  error('wrong-type'),
)

const moneySchema = (unit: MoneyUnit | null) =>
  amountSchema.transform((amount, context) => {
    const result = toMoney(amount, unit)
    if (result.ok) return result.value
    context.addIssue({ code: 'custom', message: result.code })
    return z.NEVER
  })

/** Accepts negative amounts. Built once: constructing Zod schemas per record is slow. */
export const moneySchemas = {
  rupees: moneySchema('rupees'),
  lakhs: moneySchema('lakhs'),
  crores: moneySchema('crores'),
  unavailable: moneySchema(null),
}

/** For capital, loans and share proceeds, which cannot be negative. Zero is allowed. */
export const rupeeAmountSchema = moneySchemas.rupees.refine(
  ({ paise }) => paise >= 0,
  error('negative-not-allowed'),
)
