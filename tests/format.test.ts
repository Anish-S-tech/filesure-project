// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { financialYearContaining, parseFilingDate } from '../src/utils/dates'
import { formatList, formatMoney, formatPercent } from '../src/utils/format'

describe('formatMoney', () => {
  test.each([
    [11_246_000_000, '₹11.25 Cr'],
    [1_023_000_000, '₹1.02 Cr'],
    [89_100_000, '₹8.91 lakh'],
    [-226_000_000, '−₹22.60 lakh'],
    [7_700_000, '₹77,000'],
    [150, '₹1.50'],
    [0, '₹0'],
    [999_949_999, '₹99.99 lakh'],
    [999_950_000, '₹1.00 Cr'],
    [1_005_000_000, '₹1.01 Cr'],
    [Number.MAX_SAFE_INTEGER, '₹90,07,199.25 Cr'],
  ])('%d paise is %s', (paise, expected) => {
    expect(formatMoney(paise)).toBe(expected)
  })
})

test('formatPercent never shows a negative zero', () => {
  expect(formatPercent(9.0966)).toBe('9.10%')
  expect(formatPercent(-7.638, 1)).toBe('−7.6%')
  expect(formatPercent(-0.001)).toBe('0.00%')
})

test('formatList shortens long lists', () => {
  expect(formatList([])).toBe('')
  expect(formatList(['a'])).toBe('a')
  expect(formatList(['a', 'b', 'c'])).toBe('a, b and c')
  expect(formatList(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c and 2 more')
})

test.each([
  ['2020-03-31', '2019-20'],
  ['2020-04-01', '2020-21'],
])('%s falls in financial year %s', (date, key) => {
  const filed = parseFilingDate(date)
  expect(filed && financialYearContaining(filed).key).toBe(key)
})
