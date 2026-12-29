// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { Insights } from '../src/types/report'
import { insightsFor } from './helpers'

const last = ({ years }: Insights) => {
  const year = years.at(-1)
  if (!year) throw new Error('Expected at least one year')
  return year
}

describe('growth', () => {
  test('compares consecutive years and cites both filings', () => {
    const { revenueGrowth, profitChange } = last(insightsFor([100, 10], [150, 12]))
    expect(revenueGrowth).toMatchObject({
      status: 'available',
      percent: 50,
      sources: [{ id: 'Y1' }, { id: 'Y0' }],
    })
    expect(profitChange).toMatchObject({ movement: 'profit-grew', percent: 20 })
  })

  test.each([
    ['the first year', insightsFor([100, 10]), 'first-year'],
    ['a year after a gap', insightsFor([100, 10], null, [150, 12]), 'previous-year-missing'],
    ['a year after zero revenue', insightsFor([0, 10], [150, 12]), 'previous-revenue-not-positive'],
    ['a year after negative revenue', insightsFor([-5, 10], [150, 12]), 'needs-verification'],
    ['negative revenue', insightsFor([100, 10], [-5, 12]), 'needs-verification'],
    ['a missing figure', insightsFor([100, 10], [null, 12]), 'figure-missing'],
    ['an invalid figure', insightsFor([100, 10], ['x', 12]), 'figure-invalid'],
    ['a year after a missing figure', insightsFor([null, 10], [150, 12]), 'figure-missing'],
  ])('revenue growth is withheld for %s', (_name, insights, reason) => {
    expect(last(insights).revenueGrowth).toMatchObject({ status: 'withheld', reason })
  })

  test('a fall to zero revenue is a real 100% fall', () => {
    expect(last(insightsFor([100, 10], [0, 12])).revenueGrowth).toMatchObject({ percent: -100 })
  })

  test('negative revenue leaves profit growth available', () => {
    const { profitChange, margin } = last(insightsFor([100, 10], [-5, 12]))
    expect(profitChange).toMatchObject({ status: 'available', percent: 20 })
    expect(margin).toMatchObject({ status: 'withheld', reason: 'needs-verification' })
  })
})

describe('profit movements', () => {
  test.each([
    [10, 8, 'profit-fell', -20],
    [10, 10, 'profit-unchanged', 0],
    [10, -4, 'profit-to-loss', null],
    [-4, 10, 'loss-to-profit', null],
    [-4, -9, 'loss-widened', null],
    [-9, -4, 'loss-narrowed', null],
    [-4, -4, 'loss-unchanged', null],
    [10, 0, 'to-break-even', null],
    [-4, 0, 'to-break-even', null],
    [0, 10, 'from-break-even', null],
    [0, 0, 'break-even-unchanged', null],
  ])('%d to %d is %s', (before, after, movement, percent) => {
    expect(last(insightsFor([100, before], [100, after])).profitChange).toMatchObject({
      status: 'available',
      movement,
      percent,
    })
  })
})

describe('margin', () => {
  test('may be negative, and needs positive revenue', () => {
    expect(last(insightsFor([200, -50])).margin).toMatchObject({ percent: -25 })
    expect(last(insightsFor([0, 5])).margin).toMatchObject({ reason: 'revenue-not-positive' })
    expect(last(insightsFor([100, null])).margin).toMatchObject({ reason: 'figure-missing' })
  })

  test('survives a shared unit mix-up with a warning on every affected figure', () => {
    const suspect = insightsFor([600, 50], [8, 0.8], [1000, 90]).years[1]
    expect(suspect?.margin).toMatchObject({
      status: 'available',
      percent: 10,
      cautions: [
        { code: 'unusual-figure', path: 'revenue' },
        { code: 'unusual-figure', path: 'profit' },
      ],
    })
  })

  test('is withheld when only revenue looks wrong, but profit growth is not', () => {
    const { years } = insightsFor([600, 50], [6, 55], [700, 60])
    expect(years[1]?.margin).toMatchObject({ reason: 'needs-verification' })
    expect(years[1]?.profitChange).toMatchObject({ status: 'available', movement: 'profit-grew' })
    expect(years[2]?.revenueGrowth).toMatchObject({ reason: 'needs-verification' })
    expect(years[2]?.profitChange.status).toBe('available')
  })
})
