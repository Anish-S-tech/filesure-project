// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { accounts, processRecords, summarize } from './helpers'

const only = (result: ReturnType<typeof processRecords>) => {
  const [period, ...rest] = result.resolved.accounts
  if (!period || rest.length > 0) throw new Error('Expected exactly one period')
  return period
}

describe('duplicates', () => {
  test('same ID and equivalent content is counted once and kept for audit', () => {
    const result = processRecords(
      accounts('A', '2021-22', { filed: '27/10/2022' }),
      accounts('A', '2021-22', { unit: 'crore', revenue: '1.00', profit: 0.1 }),
    )

    expect(summarize(result)).toEqual([['duplicate-filing', [0, 1]]])
    expect(result.records).toHaveLength(2)
    expect(result.resolved.records.map(({ source }) => source.index)).toEqual([0])
    expect(result.resolved.duplicates[0]?.copies[0]).toBe(result.records[1])
    expect(only(result).status).toBe('single')
  })

  test('same content under different IDs is not a duplicate', () => {
    const director = { form: 'Director left', filed: '2020-01-01', name: 'A' }
    const result = processRecords(
      { ...director, id: 'A' },
      { ...director, id: 'B' },
      director,
      director,
    )

    expect(result.findings).toEqual([])
    expect(result.resolved.records).toHaveLength(4)
  })

  test('same ID with different content keeps every version', () => {
    const director = { id: 'A', form: 'Director left', filed: '2020-01-01', name: 'A' }
    const result = processRecords(director, { ...director, name: 'B' }, director)

    expect(summarize(result)).toEqual([
      ['duplicate-filing', [0, 2]],
      ['conflicting-id', [0, 1]],
    ])
    expect(result.resolved.records).toHaveLength(2)
  })

  test('a difference in an uninterpreted field prevents merging, but key order does not', () => {
    const unknown = { id: 'U', form: 'Charge', filed: '2020-01-01', extra: { a: 1, b: 2 } }

    expect(summarize(processRecords(unknown, { ...unknown, extra: { a: 1, b: 3 } }))).toEqual([
      ['conflicting-id', [0, 1]],
    ])
    expect(summarize(processRecords(unknown, { ...unknown, extra: { b: 2, a: 1 } }))).toEqual([
      ['duplicate-filing', [0, 1]],
    ])
  })

  test('one ID used for two different years is flagged and both years are kept', () => {
    const result = processRecords(accounts('A', '2020-21'), accounts('A', '2021-22'))
    expect(summarize(result)).toEqual([['conflicting-id', [0, 1]]])
    expect(result.resolved.accounts.map(({ status }) => status)).toEqual(['single', 'single'])
  })
})

describe('revisions', () => {
  const original = accounts('A', '2021-22')
  const revision = accounts('B', '2021-22', {
    filed: '2022-12-15',
    revenue: 120,
    note: ' REVISED ',
  })

  test.each([
    [[original, revision], 1],
    [[revision, original], 0],
  ])('an explicit revision is selected in any order', (filings, selected) => {
    const result = processRecords(...filings)
    const period = only(result)

    expect(period.status).toBe('revised')
    expect(period.selected).toBe(result.records[selected])
    expect(period.versions).toEqual(result.records)
    expect(summarize(result)).toEqual([['revised-filing', [selected, 1 - selected]]])
  })

  test('the latest of several dated revisions is selected', () => {
    const second = accounts('C', '2021-22', { filed: '2023-01-01', revenue: 130, note: 'Revised' })
    expect(only(processRecords(second, original, revision)).selected?.source.id).toBe('C')
  })

  test('the revision keeps its own gaps instead of borrowing superseded figures', () => {
    const { selected } = only(processRecords(original, { ...revision, profit: null }))
    expect(selected?.profit.status).toBe('missing')
  })

  test.each([
    ['no version is marked', { note: undefined }],
    ['the note only mentions revision', { note: 'Not revised' }],
    ['the original was filed after the revision', { filed: '2022-01-01' }],
  ])('figures are withheld when %s', (_reason, changes) => {
    const result = processRecords(original, { ...revision, ...changes })

    expect(only(result)).toMatchObject({ status: 'conflict', selected: null })
    expect(only(result).versions).toHaveLength(2)
    expect(summarize(result)).toEqual([['conflicting-versions', [0, 1]]])
  })

  test.each(['2022-12-15', 'unknown'])(
    'figures are withheld when two revisions cannot be ordered (%s)',
    (filed) => {
      const other = accounts('C', '2021-22', { filed, revenue: 130, note: 'Revised' })
      expect(only(processRecords(original, revision, other)).status).toBe('conflict')
    },
  )

  test('same-ID versions of one year are reported once, as a version conflict', () => {
    const result = processRecords(original, { ...original, revenue: 5 })
    expect(summarize(result)).toEqual([['conflicting-versions', [0, 1]]])
  })

  test('separate filings with the same figures agree', () => {
    const result = processRecords(original, { ...original, id: 'B', filed: '2022-11-01' })
    expect(only(result)).toMatchObject({ status: 'agreeing', selected: { source: { index: 0 } } })
    expect(summarize(result)).toEqual([['agreeing-versions', [0, 1]]])
  })

  test('annual returns are resolved separately from accounts', () => {
    const annual = { ...original, id: 'R', form: 'Annual return', shareholders: 2 }
    const result = processRecords(original, annual, { ...annual, id: 'S', shareholders: 3 })

    expect(only(result).status).toBe('single')
    expect(result.resolved.annualReturns).toMatchObject([{ status: 'conflict', selected: null }])
  })
})
