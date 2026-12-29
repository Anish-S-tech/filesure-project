import type { FinancialYear } from '../types/report'

const PAISE_PER_LAKH = 10_000_000
const PAISE_PER_CRORE = 1_000_000_000
const MINUS = '−'

export const formatCount = (count: number): string => count.toLocaleString('en-IN')

/** Divides exactly, rounding half away from zero, and shows two decimals. */
function twoDecimals(paise: number, paisePerUnit: number): string {
  const divisor = BigInt(paisePerUnit)
  const hundredths = Number((BigInt(paise) * 200n + divisor) / (divisor * 2n))
  return (hundredths / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

/** Shows an amount in crores, lakhs or rupees, such as ₹11.25 Cr. For display only. */
export function formatMoney(paise: number): string {
  const size = Math.abs(paise)
  const sign = paise < 0 ? MINUS : ''
  // Amounts that would round up to 100.00 lakh read better as 1.00 Cr.
  if (size >= PAISE_PER_CRORE - PAISE_PER_LAKH / 200) {
    return `${sign}₹${twoDecimals(size, PAISE_PER_CRORE)} Cr`
  }
  if (size >= PAISE_PER_LAKH) return `${sign}₹${twoDecimals(size, PAISE_PER_LAKH)} lakh`
  return `${sign}₹${size % 100 === 0 ? formatCount(size / 100) : twoDecimals(size, 100)}`
}

export function formatPercent(percent: number, decimals = 2): string {
  const digits = Math.abs(percent).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  const isZero = !/[1-9]/.test(digits)
  return `${percent < 0 && !isZero ? MINUS : ''}${digits}%`
}

/** Joins items as "a, b and c", keeping long lists short. */
export function formatList(items: readonly string[], limit = 3): string {
  const shown = items.length > limit ? items.slice(0, limit) : [...items]
  const last = items.length > limit ? `${formatCount(items.length - limit)} more` : shown.pop()
  return shown.length > 0 ? `${shown.join(', ')} and ${last ?? ''}` : (last ?? '')
}

export const formatYears = (years: readonly FinancialYear[]): string =>
  formatList(years.map(({ label }) => label))
