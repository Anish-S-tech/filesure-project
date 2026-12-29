import type { Money, MoneyUnit } from '../types/report'

export const RUPEES_PER_UNIT: Readonly<Record<MoneyUnit, number>> = {
  rupees: 1,
  lakhs: 100_000,
  crores: 10_000_000,
}

/** Decimal places that reach one paisa: 1 rupee = 10² paise, 1 lakh = 10⁷, 1 crore = 10⁹. */
const PAISA_PLACES: Readonly<Record<MoneyUnit, number>> = { rupees: 2, lakhs: 7, crores: 9 }

const MAX_SAFE_DIGITS = String(Number.MAX_SAFE_INTEGER).length

/** How JavaScript prints a finite number, including forms like 1e-7. */
const PRINTED_NUMBER = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/
/** Plain decimals only: no separators, spaces, plus sign, exponent, symbol or leading zeros. */
const DECIMAL_TEXT = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?$/

type MoneyErrorCode =
  | 'not-finite'
  | 'invalid-number'
  | 'unit-unavailable'
  | 'unsupported-precision'
  | 'ambiguous-precision'
  | 'unsafe-range'

export type MoneyResult = { ok: true; value: Money } | { ok: false; code: MoneyErrorCode }

const failure = (code: MoneyErrorCode): MoneyResult => ({ ok: false, code })

/**
 * Converts a reported amount to whole paise by moving the decimal point, so no floating-point
 * arithmetic or rounding is involved. An amount is accepted only if it is a whole number of paise
 * within ±Number.MAX_SAFE_INTEGER.
 *
 * Numeric strings are exact. A JSON number has already been read as a 64-bit float, so very large
 * ones are refused as ambiguous when a neighboring paise amount would read as the same number.
 */
export function toMoney(amount: number | string, unit: MoneyUnit | null): MoneyResult {
  const text = String(amount)
  const match = (typeof amount === 'number' ? PRINTED_NUMBER : DECIMAL_TEXT).exec(text)
  if (!match) return failure(typeof amount === 'number' ? 'not-finite' : 'invalid-number')
  if (!unit) return failure('unit-unavailable')

  const [, sign, whole = '', fraction = '', exponent = '0'] = match
  const places = PAISA_PLACES[unit]
  const allDigits = whole + fraction

  // Trim zeros with loops: a /0+$/ pattern is quadratic on hostile input.
  let start = 0
  let end = allDigits.length
  while (start < end && allDigits[start] === '0') start++
  while (end > start && allDigits[end - 1] === '0') end--
  const digits = allDigits.slice(start, end)

  let magnitude = 0
  if (digits) {
    const decimalPlaces = fraction.length - Number(exponent) - (allDigits.length - end)
    const zerosToAdd = places - decimalPlaces
    if (zerosToAdd < 0) return failure('unsupported-precision')
    if (digits.length + zerosToAdd > MAX_SAFE_DIGITS) return failure('unsafe-range')
    magnitude = Number(digits + '0'.repeat(zerosToAdd))
    if (magnitude > Number.MAX_SAFE_INTEGER) return failure('unsafe-range')
  }

  if (typeof amount === 'number') {
    const readsTheSame = (paise: number) => Number(`${paise}e-${places}`) === Math.abs(amount)
    if (readsTheSame(magnitude - 1) || readsTheSame(magnitude + 1)) {
      return failure('ambiguous-precision')
    }
  }

  const paise = sign && magnitude > 0 ? -magnitude : magnitude
  return {
    ok: true,
    value: { paise, reportedAmount: text, unit, rupeesPerUnit: RUPEES_PER_UNIT[unit] },
  }
}
