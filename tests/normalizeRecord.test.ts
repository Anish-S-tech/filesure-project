// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { normalizeRecord } from '../src/data/normalizeRecord'
import type { AccountsFiling, FilingKind, FilingRecord } from '../src/types/report'

const accounts = {
  id: 'A1',
  form: 'Accounts',
  filed: '2022-10-27',
  financial_year: '2021-22',
  unit: 'lakhs',
  revenue: 402.9,
  profit: 31.5,
}

type RecordOf<K extends FilingKind, R = FilingRecord> = R extends { kind: infer Kinds }
  ? K extends Kinds
    ? R
    : never
  : never

function normalizeAs<K extends FilingKind>(kind: K, raw: unknown) {
  const record = normalizeRecord(raw, 0)
  if (record.kind !== kind) throw new Error(`Expected ${kind}, got ${record.kind}`)
  return record as RecordOf<K>
}

const normalizeAccounts = (changes: object): AccountsFiling =>
  normalizeAs('accounts', { ...accounts, ...changes })

const codes = (record: { issues: { path: string | null; code: string }[] }) =>
  record.issues.map(({ path, code }) => [path, code])

describe('source preservation', () => {
  test('keeps the original record, its position and its ID', () => {
    const raw = Object.freeze({ ...accounts, extra: { nested: true } })
    const record = normalizeRecord(raw, 7)

    expect(record.raw).toBe(raw)
    expect(record.source).toEqual({ index: 7, id: 'A1' })
    expect(record.issues).toEqual([])
  })

  test('still tracks the position when the ID is unusable', () => {
    const record = normalizeRecord({ ...accounts, id: 42 }, 3)

    expect(record.source).toEqual({ index: 3, id: null })
    expect(record.issues).toMatchObject([
      { path: 'id', code: 'wrong-type', source: { index: 3, id: null } },
    ])
  })
})

describe('field-level recovery', () => {
  test('a missing profit keeps valid revenue', () => {
    const record = normalizeAccounts({ profit: undefined })

    expect(record.revenue).toMatchObject({ status: 'valid', value: { paise: 4_029_000_000 } })
    expect(record.profit.status).toBe('missing')
    expect(codes(record)).toEqual([['profit', 'missing-field']])
  })

  test('several bad fields are each reported and the rest survive', () => {
    const record = normalizeAccounts({ filed: '31/02/2022', revenue: '4,02.9', note: 5 })

    expect(record.profit.status).toBe('valid')
    expect(record.financialYear.status).toBe('valid')
    expect(record.revenue).toMatchObject({ status: 'invalid', raw: '4,02.9' })
    expect(codes(record)).toEqual([
      ['filed', 'invalid-date'],
      ['note', 'wrong-type'],
      ['revenue', 'invalid-number'],
    ])
  })

  test('a bad director name keeps the other names', () => {
    const record = normalizeAs('incorporation', {
      id: 'I1',
      form: 'Incorporation',
      filed: '2016-07-11',
      directors: ['Meera Joshi', 9, null, ' '],
      capital_inr: 100000,
    })

    expect(record.directors).toMatchObject({
      status: 'valid',
      value: [
        { status: 'valid', value: 'Meera Joshi' },
        { status: 'invalid', raw: 9 },
        { status: 'missing' },
        { status: 'invalid', raw: ' ' },
      ],
    })
    expect(codes(record)).toEqual([
      ['directors[1]', 'wrong-type'],
      ['directors[2]', 'missing-field'],
      ['directors[3]', 'empty-text'],
    ])
  })
})

describe('amounts and units', () => {
  test('preserves losses and legitimate zeros', () => {
    const record = normalizeAccounts({ revenue: 0, profit: -22.6 })

    expect(record.revenue).toMatchObject({ status: 'valid', value: { paise: 0 } })
    expect(record.profit).toMatchObject({ status: 'valid', value: { paise: -226_000_000 } })
    expect(normalizeAccounts({ profit: 0 }).profit).toMatchObject({ value: { paise: 0 } })
  })

  test.each([
    ['million', 'unknown-unit'],
    ['constructor', 'unknown-unit'],
    [undefined, 'missing-field'],
    [100000, 'wrong-type'],
  ])('unit %j withholds amounts but keeps the rest', (unit, code) => {
    const record = normalizeAccounts({ unit })

    expect(record.financialYear.status).toBe('valid')
    expect(record.revenue).toMatchObject({ status: 'invalid', raw: 402.9 })
    expect(codes(record)).toEqual([
      ['unit', code],
      ['revenue', 'unit-unavailable'],
      ['profit', 'unit-unavailable'],
    ])
  })

  test.each([
    ['rupee', 'rupees', 40_200],
    ['rupees', 'rupees', 40_200],
    ['lakh', 'lakhs', 4_020_000_000],
    ['lakhs', 'lakhs', 4_020_000_000],
    ['crore', 'crores', 402_000_000_000],
    [' Crores ', 'crores', 402_000_000_000],
  ])('reads unit %j as %s', (unit, value, paise) => {
    const record = normalizeAccounts({ unit, revenue: 402 })

    expect(record.unit).toMatchObject({ raw: unit, value })
    expect(record.revenue).toMatchObject({ value: { paise } })
    expect(record.issues).toEqual([])
  })

  test('ignores case and outer spaces in forms', () => {
    expect(normalizeAccounts({ form: ' ACCOUNTS ' }).issues).toEqual([])
  })

  test('reads plain decimal strings and keeps the original text', () => {
    const record = normalizeAccounts({ revenue: '402.90', profit: '-22.6' })

    expect(record.revenue).toMatchObject({
      raw: '402.90',
      value: { paise: 4_029_000_000, reportedAmount: '402.90' },
    })
    expect(record.profit).toMatchObject({ value: { paise: -226_000_000 } })
    expect(record.issues).toEqual([])
  })

  test.each([-12.5, '-12.5'])('keeps negative revenue %j but flags and excludes it', (revenue) => {
    const record = normalizeAccounts({ revenue })

    expect(record.revenue).toMatchObject({ status: 'valid', value: { paise: -125_000_000 } })
    expect(codes(record)).toEqual([['revenue', 'negative-revenue']])
    expect(record.exclusions).toEqual([
      { scope: 'revenue-growth', path: 'revenue' },
      { scope: 'margin', path: 'revenue' },
    ])
  })

  test('negative revenue leaves an independently valid profit eligible for growth', () => {
    const record = normalizeAccounts({ revenue: -12.5 })

    expect(record.profit).toMatchObject({ status: 'valid', value: { paise: 315_000_000 } })
    expect(record.exclusions.map(({ scope }) => scope)).toEqual(['revenue-growth', 'margin'])
    expect(record.issues.filter(({ path }) => path === 'profit')).toEqual([])
  })

  test.each([{ profit: -31.5 }, { revenue: 0 }, { revenue: '-0' }])(
    'does not flag or exclude %j',
    (changes) => {
      const record = normalizeAccounts(changes)
      expect(record.issues).toEqual([])
      expect(record.exclusions).toEqual([])
    },
  )

  test('still rejects a negative loan amount', () => {
    const loan = { id: 'L1', form: 'Loan repaid', filed: '2020-01-01', lender: 'B', amount_inr: -5 }
    expect(codes(normalizeRecord(loan, 0))).toEqual([['amount_inr', 'negative-not-allowed']])
  })

  test.each([
    [Infinity, 'not-finite'],
    [NaN, 'not-finite'],
    [1e300, 'unsafe-range'],
    [0.00000001, 'unsupported-precision'],
    [true, 'wrong-type'],
    ['', 'invalid-number'],
    [[402.9], 'wrong-type'],
  ])('rejects revenue %j as %s', (revenue, code) => {
    expect(codes(normalizeAccounts({ revenue }))).toEqual([['revenue', code]])
  })

  test.each([
    [0, []],
    [2.5, [['shareholders', 'not-whole-number']]],
    [-1, [['shareholders', 'negative-not-allowed']]],
    [2 ** 53, [['shareholders', 'not-whole-number']]],
    ['5', []],
    ['5.5', [['shareholders', 'invalid-number']]],
    ['5 people', [['shareholders', 'invalid-number']]],
  ])('validates a shareholder count of %j', (shareholders, expected) => {
    const record = normalizeAs('annual-return', {
      ...{ id: 'R1', form: 'Annual return', filed: '2022-11-01', financial_year: '2021-22' },
      shareholders,
    })
    expect(codes(record)).toEqual(expected)
  })
})

describe('financial years', () => {
  const event = { id: 'E1', filed: '2020-12-02' }

  test.each([
    { ...event, form: 'Incorporation', directors: ['A'], capital_inr: 1 },
    { ...event, form: 'Share allotment', shares: 1, raised_inr: 1 },
    { ...event, form: 'Loan registered', lender: 'B', amount_inr: 1 },
    { ...event, form: 'Loan repaid', lender: 'B', amount_inr: 1 },
    { ...event, form: 'Director joined', name: 'A' },
    { ...event, form: 'Director left', name: 'A' },
  ])('a null year is legitimate for $form', (raw) => {
    const record = normalizeRecord({ ...raw, financial_year: null }, 0)

    expect(record).toMatchObject({ financialYear: { status: 'missing', raw: null } })
    expect(record).toMatchObject({ issues: [], exclusions: [] })
  })

  test.each([
    { ...accounts },
    { id: 'R1', form: 'Annual return', filed: '2022-11-01', shareholders: 2 },
  ])('$form without a valid year is kept, flagged and excluded', (raw) => {
    for (const [financial_year, code] of [
      [null, 'missing-field'],
      [undefined, 'missing-field'],
      ['2021-23', 'invalid-financial-year'],
      [2021, 'wrong-type'],
    ]) {
      const record = normalizeRecord({ ...raw, financial_year }, 0)

      expect(record.kind).not.toBe('rejected')
      expect(codes(record)).toEqual([['financial_year', code]])
      expect(record).toMatchObject({ exclusions: [{ scope: 'period', path: 'financial_year' }] })
    }
  })

  test('accounts without a year keep their amounts', () => {
    expect(normalizeAccounts({ financial_year: null }).revenue.status).toBe('valid')
  })

  test('an impossible year on an event is flagged but excludes nothing', () => {
    const raw = { ...event, form: 'Director left', name: 'A', financial_year: '2020-22' }
    const record = normalizeRecord(raw, 0)

    expect(codes(record)).toEqual([['financial_year', 'invalid-financial-year']])
    expect(record).toMatchObject({ exclusions: [] })
  })
})

describe('unfamiliar and unusable records', () => {
  test.each(['Charge modified', 'constructor', '__proto__'])(
    'preserves unknown form %j without interpreting it',
    (form) => {
      const raw = { id: 'U1', form, filed: '2022-01-01', amount_inr: 5 }
      const record = normalizeAs('unknown', raw)

      expect(record.form).toMatchObject({ status: 'valid', value: form })
      expect(record.raw).toBe(raw)
      expect(record).not.toHaveProperty('amount')
      expect(codes(record)).toEqual([['form', 'unrecognized-form']])
    },
  )

  test('a missing form is unknown even when it looks like accounts', () => {
    expect(codes(normalizeAs('unknown', { ...accounts, form: undefined }))).toEqual([
      ['form', 'missing-field'],
    ])
  })

  test.each([null, undefined, 'text', 5, true, []])('rejects non-record %j', (raw) => {
    const record = normalizeRecord(raw, 2)

    expect(record).toMatchObject({ kind: 'rejected', raw, source: { index: 2, id: null } })
    expect(codes(record)).toEqual([[null, 'not-an-object']])
  })

  test('rejects a record with no usable form, date or year but keeps its ID', () => {
    const record = normalizeRecord({ id: 'X1', filed: 'soon' }, 0)

    expect(record).toMatchObject({ kind: 'rejected', source: { id: 'X1' } })
    expect(codes(record)).toContainEqual([null, 'no-usable-fields'])
  })
})

describe('very long strings', () => {
  const long = 'x'.repeat(1_000_000)

  test('are preserved in full as text', () => {
    const record = normalizeAs('director-joined', {
      id: 'L1',
      form: 'Director joined',
      filed: '2020-12-02',
      name: long,
    })
    expect(record.name).toMatchObject({ status: 'valid', value: long })
  })

  test('are rejected elsewhere without leaking into messages', () => {
    const digits = '2'.repeat(1_000_000)
    const record = normalizeAccounts({ filed: digits, financial_year: digits, unit: long })

    expect(codes(record).map(([, code]) => code)).toEqual([
      'invalid-date',
      'invalid-financial-year',
      'unknown-unit',
      'unit-unavailable',
      'unit-unavailable',
    ])
    for (const issue of record.issues) expect(issue.message.length).toBeLessThan(120)
  })
})
