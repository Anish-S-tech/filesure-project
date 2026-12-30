// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { parseFilingDate, parseFinancialYear } from '../src/utils/dates'

describe('parseFilingDate', () => {
  test('reads both supported formats to the same ISO date', () => {
    expect(parseFilingDate('2019-10-29')).toEqual({
      iso: '2019-10-29',
      sourceFormat: 'YYYY-MM-DD',
    })
    expect(parseFilingDate('29/10/2019')).toEqual({
      iso: '2019-10-29',
      sourceFormat: 'DD/MM/YYYY',
    })
  })

  test('always reads slashed dates day first', () => {
    expect(parseFilingDate('03/04/2020')?.iso).toBe('2020-04-03')
  })

  test.each(['2020-02-29', '2000-02-29'])('accepts leap day %s', (text) => {
    expect(parseFilingDate(text)?.iso).toBe(text)
  })

  test.each([
    '2019-02-29',
    '1900-02-29',
    '2021-06-31',
    '2021-13-01',
    '2021-00-10',
    '2021-01-00',
    '0000-01-01',
    '10/29/2019',
    '1/2/2020',
    '2020-1-2',
    '29-10-2019',
    '2019-10-29T00:00:00Z',
    ' 2019-10-29',
    '2019-10-29\n',
    '٢٠١٩-١٠-٢٩',
    '',
  ])('rejects %j', (text) => {
    expect(parseFilingDate(text)).toBeNull()
  })
})

describe('parseFinancialYear', () => {
  test('keeps the source key and builds a display label', () => {
    expect(parseFinancialYear('2021-22')).toEqual({
      startYear: 2021,
      key: '2021-22',
      label: 'FY 2021–22',
    })
  })

  test('handles the century rollover', () => {
    expect(parseFinancialYear('1999-00')?.startYear).toBe(1999)
  })

  test.each(['2021-23', '2021-21', '2021-2022', '2021/22', '2021', 'FY 2021-22', '21-22', ''])(
    'rejects %j',
    (text) => {
      expect(parseFinancialYear(text)).toBeNull()
    },
  )
})
