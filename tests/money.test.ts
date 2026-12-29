// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { MoneyUnit } from '../src/types/report'
import { toMoney } from '../src/utils/money'

const MAX = Number.MAX_SAFE_INTEGER

const paiseOf = (amount: number | string, unit: MoneyUnit) => {
  const result = toMoney(amount, unit)
  return result.ok ? result.value.paise : result.code
}

describe('conversion', () => {
  test.each<[number | string, MoneyUnit, number]>([
    [1840000, 'rupees', 184_000_000],
    [96.4, 'lakhs', 964_000_000],
    ['96.4', 'lakhs', 964_000_000],
    [6.38, 'crores', 6_380_000_000],
    [-22.6, 'lakhs', -226_000_000],
    ['-22.6', 'lakhs', -226_000_000],
    [0, 'crores', 0],
    [-0, 'lakhs', 0],
    ['-0.00', 'lakhs', 0],
    ['0.10', 'rupees', 10],
    [1e-7, 'crores', 100],
  ])('converts %j %s to %d paise', (amount, unit, paise) => {
    expect(paiseOf(amount, unit)).toBe(paise)
  })

  test('is exact where floating-point multiplication is not', () => {
    expect(1.13 * 10_000_000 * 100).not.toBe(1_130_000_000)
    expect(paiseOf(1.13, 'crores')).toBe(1_130_000_000)
  })

  test('records the reported amount and factor', () => {
    expect(toMoney('6.380', 'crores')).toEqual({
      ok: true,
      value: {
        paise: 6_380_000_000,
        reportedAmount: '6.380',
        unit: 'crores',
        rupeesPerUnit: 10_000_000,
      },
    })
  })
})

describe('precision depends on the unit', () => {
  test.each<[string, string, MoneyUnit]>([
    ['0.01', '0.001', 'rupees'],
    ['0.0000001', '0.00000001', 'lakhs'],
    ['0.000000001', '0.0000000001', 'crores'],
  ])('%s is one paisa and %s is refused in %s', (onePaisa, tooFine, unit) => {
    for (const convert of [String, Number]) {
      expect(paiseOf(convert(onePaisa), unit)).toBe(1)
      expect(paiseOf(convert(tooFine), unit)).toBe('unsupported-precision')
    }
  })

  test('trailing zeros are not extra precision', () => {
    expect(paiseOf('1.5000000', 'rupees')).toBe(150)
  })
})

describe('safe integer range', () => {
  test.each<[MoneyUnit, string, string]>([
    ['rupees', '90071992547409.91', '90071992547409.92'],
    ['lakhs', '900719925.4740991', '900719925.4740992'],
    ['crores', '9007199.254740991', '9007199.254740992'],
  ])('text in %s reaches exactly MAX_SAFE_INTEGER paise', (unit, largest, next) => {
    expect(paiseOf(largest, unit)).toBe(MAX)
    expect(paiseOf(`-${largest}`, unit)).toBe(-MAX)
    expect(paiseOf(next, unit)).toBe('unsafe-range')
  })

  test('huge exponents are refused', () => {
    expect(paiseOf(-1e308, 'crores')).toBe('unsafe-range')
    expect(paiseOf(5e-324, 'crores')).toBe('unsupported-precision')
  })
})

describe('JSON number precision', () => {
  test('accepts amounts beyond the former ₹10 lakh crore limit', () => {
    expect(paiseOf(10_000_000_000_000, 'rupees')).toBe(1_000_000_000_000_000)
    expect(paiseOf(10_00_000.123456789, 'crores')).toBe(1_000_000_123_456_789)
  })

  test('parsing can merge neighboring paise, so those numbers are refused', () => {
    expect(JSON.parse('90071992547409.91')).toBe(JSON.parse('90071992547409.90'))
    expect(paiseOf(JSON.parse('90071992547409.91') as number, 'rupees')).toBe('ambiguous-precision')
    expect(paiseOf('90071992547409.91', 'rupees')).toBe(MAX)
  })

  // Below these amounts a float is always finer than one paisa. Above them only some values merge.
  test.each<[MoneyUnit, number, number]>([
    ['rupees', 2 ** 46, 2],
    ['lakhs', 2 ** 29, 7],
    ['crores', 2 ** 23, 9],
  ])('in %s ambiguity is possible only from %d', (unit, threshold, places) => {
    const start = threshold * 10 ** places
    const readNearby = (direction: 1 | -1) =>
      Array.from({ length: 200 }, (_, offset) => {
        const paise = start + direction * (offset + 1)
        const result = paiseOf(Number(`${paise}e-${places}`), unit)
        return result === paise ? 'exact' : result
      })

    expect(new Set(readNearby(-1))).toEqual(new Set(['exact']))
    expect(new Set(readNearby(1))).toEqual(new Set(['exact', 'ambiguous-precision']))
  })

  test('every accepted number matches the exact text, across all magnitudes', () => {
    const units: [MoneyUnit, number][] = [
      ['rupees', 2],
      ['lakhs', 7],
      ['crores', 9],
    ]
    let accepted = 0
    for (let step = 1; step <= 5000; step++) {
      const paise = Math.floor(MAX * (step / 5000) ** 4)
      for (const [unit, places] of units) {
        const digits = String(paise).padStart(places + 1, '0')
        const text = `${digits.slice(0, -places)}.${digits.slice(-places)}`
        expect(paiseOf(text, unit)).toBe(paise)
        const fromNumber = paiseOf(Number(text), unit)
        if (typeof fromNumber === 'number') {
          accepted++
          expect(fromNumber).toBe(paise)
        }
      }
    }
    expect(accepted).toBeGreaterThan(10_000)
  })

  // Documents a known limit: digits finer than the float itself vanish inside JSON.parse.
  test('digits lost below one paisa cannot be detected in a number, only in text', () => {
    expect(paiseOf(JSON.parse('1.00000000000000000001') as number, 'rupees')).toBe(100)
    expect(paiseOf('1.00000000000000000001', 'rupees')).toBe('unsupported-precision')
  })
})

describe('invalid input', () => {
  test.each([NaN, Infinity, -Infinity])('refuses %d', (amount) => {
    expect(paiseOf(amount, 'rupees')).toBe('not-finite')
  })

  test.each([
    ...['', ' ', '-', '.', '.5', '5.', '+5', '--5', '05', '00', '1.2.3'],
    ...[' 5', '5 ', '5\n', '1,000', '1,84,000', '1_000', '1e5', '0x10', '₹5', '5 lakhs'],
    ...['NaN', 'Infinity', '(5)', '5-', '−5', '५', 'null'],
  ])('refuses text %j', (text) => {
    expect(paiseOf(text, 'rupees')).toBe('invalid-number')
  })

  test('a bad number is reported before a missing unit', () => {
    expect(toMoney('abc', null)).toEqual({ ok: false, code: 'invalid-number' })
    expect(toMoney(5, null)).toEqual({ ok: false, code: 'unit-unavailable' })
  })

  test('handles million-character strings', () => {
    const zeros = '0'.repeat(1_000_000)
    expect(paiseOf(`1${zeros}`, 'rupees')).toBe('unsafe-range')
    expect(paiseOf(`0.${zeros}1`, 'rupees')).toBe('unsupported-precision')
    expect(paiseOf(`1.${zeros}`, 'rupees')).toBe(100)
    expect(paiseOf(`${zeros}x`, 'rupees')).toBe('invalid-number')
  })
})
