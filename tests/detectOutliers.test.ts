// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { OutlierFinding } from '../src/types/report'
import { accounts, outliersIn, processRecords } from './helpers'

const brief = (findings: OutlierFinding[]) =>
  findings.map(({ path, financialYear, confidence }) => [path, financialYear.startYear, confidence])

describe('middle years', () => {
  test('both fields out of line by a shared unit is high confidence and traceable', () => {
    const findings = outliersIn([
      [600, 50],
      [8, 0.7],
      [1000, 90],
    ])

    expect(brief(findings)).toEqual([
      ['revenue', 2011, 'high'],
      ['profit', 2011, 'high'],
    ])
    expect(findings[0]).toMatchObject({
      direction: 'lower',
      fittingUnits: ['crores'],
      sources: [{ index: 1 }, { index: 0 }, { index: 2 }],
      comparisons: [
        { financialYear: { startYear: 2010 }, ratio: 75 },
        { financialYear: { startYear: 2012 }, ratio: 125 },
      ],
      withheld: ['revenue-growth'],
    })
    expect(findings[1]?.withheld).toEqual(['profit-growth'])
    for (const { message } of findings) expect(message).toContain('The margin is still shown')
  })

  test('works upwards, and without a unit explanation', () => {
    const findings = outliersIn([
      [100, 10],
      [2500, 300],
      [110, 11],
    ])
    expect(brief(findings)).toEqual([
      ['revenue', 2011, 'medium'],
      ['profit', 2011, 'medium'],
    ])
    expect(findings[0]).toMatchObject({
      direction: 'higher',
      fittingUnits: [],
      withheld: ['revenue-growth', 'margin'],
    })
  })

  test('revenue alone withholds margin but leaves profit growth alone', () => {
    const findings = outliersIn([
      [600, 50],
      [6, 55],
      [700, 60],
    ])
    expect(brief(findings)).toEqual([['revenue', 2011, 'medium']])
    expect(findings[0]?.withheld).toEqual(['revenue-growth', 'margin'])
    expect(findings[0]?.message).not.toContain('margin is still shown')
  })

  test('a profit that cannot confirm the same mix-up withholds margin', () => {
    const [finding] = outliersIn([
      [600, 50],
      [6, -0.5],
      [700, 60],
    ])
    expect(finding).toMatchObject({
      path: 'revenue',
      withheld: ['revenue-growth', 'margin'],
    })
  })

  test('the limit is inclusive', () => {
    const at = (revenue: number) =>
      outliersIn([
        [100, null],
        [revenue, null],
        [100, null],
      ])
    expect(at(5)).toHaveLength(1)
    expect(at(5.01)).toHaveLength(0)
  })
})

describe('boundary years', () => {
  test.each([
    [
      'first',
      [
        [1, 0.1],
        [100, 10],
        [120, 12],
      ],
      2010,
    ],
    [
      'last',
      [
        [100, 10],
        [120, 12],
        [1.3, 0.13],
      ],
      2012,
    ],
  ] as const)('the %s year is flagged with low confidence', (_name, years, startYear) => {
    const findings = outliersIn(years.map(([revenue, profit]) => [revenue, profit]))
    expect(brief(findings)).toEqual([
      ['revenue', startYear, 'low'],
      ['profit', startYear, 'low'],
    ])
    expect(findings[0]?.message).toContain('The other year could be the unusual one.')
  })

  test('a unit mix-up must fit', () => {
    expect(
      outliersIn([
        [4, 0.4],
        [100, 10],
        [120, 12],
      ]),
    ).toEqual([])
  })

  test('a healthy last year is not blamed for an unusual neighbor', () => {
    const findings = outliersIn([
      [600, 50],
      [8, 0.7],
      [1000, 90],
    ])
    expect(new Set(findings.map(({ financialYear }) => financialYear.startYear))).toEqual(
      new Set([2011]),
    )
  })

  test('with two years in the same unit, only the one a wrong unit could explain is flagged', () => {
    const findings = outliersIn([
      [100, null],
      [1, null],
    ])
    expect(brief(findings)).toEqual([['revenue', 2011, 'low']])
  })

  test('with two years in different units, both are questioned if either label could be wrong', () => {
    const { findings } = processRecords(
      accounts('A', '2020-21', { unit: 'crores', profit: null }),
      accounts('B', '2021-22', { unit: 'lakhs', profit: null }),
    )
    expect(findings).toMatchObject([
      { path: 'revenue', confidence: 'low', fittingUnits: ['lakhs'], sources: [{ id: 'A' }, {}] },
      { path: 'revenue', confidence: 'low', fittingUnits: ['crores'], sources: [{ id: 'B' }, {}] },
    ])
  })
})

describe('zeros, signs and gaps', () => {
  test('zero and negative figures are never flagged or used for comparison', () => {
    expect(
      outliersIn([
        [100, 10],
        [0, 0],
        [110, 11],
        [-1, 12],
        [120, 13],
      ]),
    ).toEqual([])
  })

  test('a change between profit and loss is not compared', () => {
    expect(
      outliersIn([
        [500, 1],
        [510, -300],
        [520, 1.2],
      ]),
    ).toEqual([])
  })

  test('losses are compared with losses', () => {
    const findings = outliersIn([
      [100, -50],
      [1, -0.5],
      [110, -60],
    ])
    expect(brief(findings)).toEqual([
      ['revenue', 2011, 'high'],
      ['profit', 2011, 'high'],
    ])
  })

  test('one missing year is bridged, but not two', () => {
    expect(brief(outliersIn([[100, null], null, [1, null], [100, null]]))).toEqual([
      ['revenue', 2012, 'medium'],
    ])
    expect(outliersIn([[100, null], null, null, [1, null]])).toEqual([])
  })

  test('a year with conflicting accounts is not judged or used', () => {
    const { findings } = processRecords(
      accounts('A', '2019-20'),
      accounts('B', '2020-21', { revenue: 1 }),
      accounts('C', '2020-21', { revenue: 2 }),
      accounts('D', '2021-22'),
    )
    expect(findings.map(({ code }) => code)).toEqual(['conflicting-versions'])
  })
})

describe('false positives', () => {
  test.each<[string, [unknown, unknown][]]>([
    [
      'fast early growth',
      [
        [18, 1],
        [96, 4],
        [215, 18],
        [413, 30],
      ],
    ],
    [
      'a near break-even year',
      [
        [500, 50],
        [510, 0.5],
        [520, 60],
      ],
    ],
    [
      'a near break-even last year',
      [
        [500, 50],
        [510, 60],
        [490, 0.6],
      ],
    ],
    [
      'recovery from a small profit',
      [
        [500, -20],
        [510, 0.5],
        [520, 60],
      ],
    ],
    [
      'one very profitable year',
      [
        [500, 1],
        [510, 50],
        [520, 1.2],
      ],
    ],
    [
      'a severe but plausible slump',
      [
        [500, 50],
        [30, 3],
        [450, 45],
      ],
    ],
    [
      'steady decline',
      [
        [1000, 100],
        [100, 10],
        [10, 1],
        [1, 0.1],
      ],
    ],
  ])('%s is not flagged', (_name, years) => {
    expect(outliersIn(years)).toEqual([])
  })
})

describe('profit evidence', () => {
  test('a profit above revenue is questioned alone', () => {
    const findings = outliersIn([
      [100, 10],
      [105, 1000],
      [110, 12],
    ])
    expect(brief(findings)).toEqual([['profit', 2011, 'low']])
    expect(findings[0]?.withheld).toEqual(['profit-growth', 'margin'])
  })

  test('without revenue, a unit mix-up must fit', () => {
    const middle = (profit: number) =>
      outliersIn([
        [null, 50],
        [null, profit],
        [null, 60],
      ])
    expect(brief(middle(0.5))).toEqual([['profit', 2011, 'low']])
    expect(middle(0.1)).toEqual([])
  })
})

describe('configuration', () => {
  const years: [number, number][] = [
    [100, 10],
    [8, 0.8],
    [100, 10],
  ]

  test('thresholds can be changed and are reported with the finding', () => {
    expect(outliersIn(years)).toEqual([])
    const [finding] = outliersIn(years, { minimumRatio: 10 })
    expect(finding).toMatchObject({
      thresholds: { minimumRatio: 10, unitFitRatio: 3, maximumYearsApart: 2 },
    })
    expect(finding?.message).toContain('at least 10 times lower')
  })

  test('the comparison window can be widened', () => {
    const gap: ([number, null] | null)[] = [[100, null], null, null, [1, null]]
    expect(outliersIn(gap)).toEqual([])
    expect(outliersIn(gap, { maximumYearsApart: 3 })).toHaveLength(1)
  })
})
