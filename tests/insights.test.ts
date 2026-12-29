// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { deriveInsights } from '../src/insights/deriveInsights'
import type { Insights } from '../src/types/report'
import { formatPercent } from '../src/utils/format'
import { accounts, insightsFor, loan, processRecords, processText } from './helpers'

const headlines = ({ timeline }: Insights) => timeline.map(({ headline }) => headline.text)
const details = ({ timeline }: Insights) => timeline.map(({ detail }) => detail.text)
const milestones = ({ timeline }: Insights) =>
  timeline.map((entry) => (entry.kind === 'year' ? entry.milestones.map(({ text }) => text) : []))
const summaryOf = ({ summary }: Insights, topic: string) =>
  summary.filter((claim) => claim.topic === topic).map(({ text }) => text)

describe('supplied dataset', () => {
  const insights = deriveInsights(processText(readFileSync('public/filings.json', 'utf8')))
  const { years, timeline, latest, unplaced } = insights

  test('reports the latest year with its margin', () => {
    expect(latest?.financialYear.label).toBe('FY 2024–25')
    expect(latest).toMatchObject({
      revenue: { paise: 11_246_000_000, sources: [{ id: 'S1266' }] },
      profit: { paise: 1_023_000_000 },
      revenueGrowth: { status: 'withheld', reason: 'needs-verification' },
      profitChange: { status: 'withheld', reason: 'needs-verification' },
    })
    expect(latest?.margin.status === 'available' && formatPercent(latest.margin.percent)).toBe(
      '9.10%',
    )
  })

  test('calculates growth only where consecutive reliable years exist', () => {
    const show = (percent: number | null) => (percent === null ? null : formatPercent(percent, 1))
    expect(
      years.map(({ financialYear, revenueGrowth: growth, profitChange: change }) => [
        financialYear.key,
        growth.status === 'available' ? show(growth.percent) : growth.reason,
        change.status === 'available' ? (show(change.percent) ?? change.movement) : change.reason,
      ]),
    ).toEqual([
      ['2016-17', 'first-year', 'first-year'],
      ['2017-18', '423.9%', 'loss-to-profit'],
      ['2018-19', '122.7%', '343.9%'],
      ['2019-20', '−7.6%', 'profit-to-loss'],
      ['2021-22', 'previous-year-missing', 'previous-year-missing'],
      ['2022-23', '54.5%', '81.2%'],
      ['2023-24', 'needs-verification', 'needs-verification'],
      ['2024-25', 'needs-verification', 'needs-verification'],
    ])
  })

  test('covers nine years and groups events by filing date', () => {
    expect(unplaced).toEqual([])
    expect(
      timeline.map((entry) =>
        entry.kind === 'year'
          ? [entry.financialYear.key, entry.events.map(({ filing }) => filing.source.id)]
          : entry.kind,
      ),
    ).toEqual([
      ['2016-17', ['S1001']],
      ['2017-18', []],
      ['2018-19', ['S1077']],
      ['2019-20', ['S1190', 'S1102']],
      ['2020-21', ['S1130', 'S1131']],
      ['2021-22', []],
      ['2022-23', []],
      ['2023-24', []],
      ['2024-25', []],
    ])
  })

  test('writes a short headline for every year', () => {
    expect(headlines(insights)).toEqual([
      'First accounts show a loss',
      'Moved from loss to profit',
      'Revenue and profit more than doubled',
      'Moved from profit to loss',
      'Directors changed, no accounts supplied',
      'Accounts resume, showing a profit',
      'Revenue and profit both grew',
      'Reported figures need checking',
      'Highest reliable revenue in these filings',
    ])
  })

  test('labels milestones with their source filings', () => {
    expect(milestones(insights)).toEqual([
      ['Incorporation filed'],
      [],
      ['₹45.00 lakh capital raised'],
      ['Loan registered', 'Loan repayment filed'],
      ['1 director joined, 1 left'],
      ['Revised accounts used'],
      [],
      [],
      [],
    ])
    expect(timeline[5]).toMatchObject({
      milestones: [{ sources: [{ id: 'S1171' }, { id: 'S1166' }] }],
    })
  })

  test('keeps the figures in the detail', () => {
    expect(details(insights)).toEqual([
      'Revenue was ₹18.40 lakh and the loss was ₹3.10 lakh.',
      'Revenue grew 423.9% to ₹96.40 lakh and the result moved from a loss to a profit of ₹4.10 lakh.',
      'Revenue grew 122.7% to ₹2.15 Cr and profit grew 343.9% to ₹18.20 lakh.',
      'Revenue fell 7.6% to ₹1.98 Cr and the result moved from a profit to a loss of ₹22.60 lakh.',
      'No accounts for this year appear in the supplied filings, but 2 other filings were recorded.',
      'Revenue was ₹4.13 Cr and profit was ₹29.80 lakh.',
      'Revenue grew 54.5% to ₹6.38 Cr and profit grew 81.2% to ₹54.00 lakh.',
      'Revenue was ₹8.91 lakh and profit was ₹77,000. Revenue and profit are far out of line with nearby years and should be verified.',
      'Revenue was ₹11.25 Cr and profit was ₹1.02 Cr. The change in revenue and profit is not shown, because the year before needs checking.',
    ])
  })

  test('writes the company summary', () => {
    expect(insights.summary.map(({ text }) => text)).toMatchInlineSnapshot(`
      [
        "The supplied filings include accounts for 8 of the 9 financial years from FY 2016–17 to FY 2024–25. There are none for FY 2020–21.",
        "In FY 2024–25, the latest year supplied, revenue was ₹11.25 Cr and profit was ₹1.02 Cr, a margin of 9.10%.",
        "Reported revenue rose from ₹18.40 lakh in FY 2016–17 to ₹11.25 Cr in FY 2024–25.",
        "Losses were reported for FY 2016–17 and FY 2019–20. The next reliable profit is in FY 2021–22. The year of the return to profit cannot be confirmed from these filings.",
        "Figures for FY 2023–24 are far out of line with nearby years and need checking.",
      ]
    `)
  })

  test('cites at least one filing for every statement', () => {
    for (const { sources } of [
      ...insights.summary,
      ...timeline.flatMap(({ headline, detail }) => [headline, detail]),
    ]) {
      expect(sources.length).toBeGreaterThan(0)
    }
  })
})

describe('timeline', () => {
  test('uses a stated year over the filing date and says which was used', () => {
    const { timeline } = deriveInsights(
      processRecords(
        loan('registered', '2020-05-01', { financial_year: '2018-19' }),
        loan('registered', '2020-03-31'),
      ),
    )
    expect(timeline).toMatchObject([
      { financialYear: { key: '2018-19' }, events: [{ placedBy: 'financial-year' }] },
      { financialYear: { key: '2019-20' }, events: [{ placedBy: 'filing-date' }] },
    ])
  })

  test('never places accounts by filing date', () => {
    const insights = deriveInsights(processRecords(accounts('A', null), loan('registered', null)))
    expect(insights.timeline).toEqual([])
    expect(insights.unplaced).toHaveLength(2)
    expect(summaryOf(insights, 'coverage')).toEqual([
      'The supplied filings contain no accounts that can be placed in a financial year. 1 set of accounts without a usable year is left out.',
    ])
  })

  test('keeps an extreme gap as one entry', () => {
    const { timeline } = deriveInsights(
      processRecords(accounts('A', '0001-02'), accounts('B', '9999-00')),
    )
    expect(timeline).toHaveLength(3)
    expect(timeline[1]).toMatchObject({ kind: 'gap', yearCount: 9997 })
  })

  test('attaches findings to the events they concern', () => {
    const { timeline } = deriveInsights(
      processRecords(loan('repaid', '2019-05-01'), loan('registered', '2020-01-01')),
    )
    const [entry] = timeline
    expect(entry?.kind === 'year' && entry.events.map(({ findings }) => findings.length)).toEqual([
      1, 1,
    ])
  })

  test('describes events without inventing missing details', () => {
    const base = { filed: '2020-05-01', financial_year: null }
    const { timeline } = deriveInsights(
      processRecords(
        { ...base, id: '1', form: 'Loan repaid' },
        { ...base, id: '2', form: 'Director left' },
        { ...base, id: '3', form: 'Share allotment', shares: 15000 },
        { ...base, id: '4', form: 'Charge modified' },
      ),
    )
    const [entry] = timeline
    expect(entry?.kind === 'year' && entry.events.map(({ text }) => text)).toEqual([
      'Loan repayment filed.',
      'Director left: name not given.',
      'Allotment of 15,000 shares filed.',
      'Unrecognized filing type: Charge modified.',
    ])
  })
})

describe('milestones', () => {
  const event = (form: string, changes: object) => ({
    ...{ id: form, form, filed: '2020-05-01', financial_year: null },
    ...changes,
  })
  const labels = (...filings: object[]) => milestones(deriveInsights(processRecords(...filings)))[0]

  test('puts revisions, capital and directors ahead of other filings', () => {
    expect(
      labels(
        event('Loan registered', { lender: 'B', amount_inr: 5 }),
        event('Incorporation', { directors: [], capital_inr: 1 }),
        event('Director joined', { name: 'A' }),
        event('Share allotment', { shares: 5, raised_inr: 100000 }),
        accounts('A', '2020-21'),
        accounts('B', '2020-21', { note: 'Revised', filed: '2022-12-01' }),
      ),
    ).toEqual([
      'Revised accounts used',
      '₹1.00 lakh capital raised',
      '1 director joined',
      'Incorporation filed',
      'Loan registered',
    ])
  })

  test('never adds up separate allotments or claims money that was not reported', () => {
    const allotment = (id: string, raised_inr: unknown) =>
      event('Share allotment', { id, shares: 5, raised_inr })
    expect(labels(allotment('1', 100), allotment('2', 100))).toEqual(['Capital raised, 2 filings'])
    expect(labels(allotment('1', null))).toEqual(['Shares allotted'])
    expect(labels(allotment('1', 0))).toEqual(['Shares allotted'])
  })

  test('carries problems with the filings behind a label', () => {
    const { timeline } = deriveInsights(processRecords(loan('repaid', '2019-05-01')))
    expect(timeline).toMatchObject([
      { milestones: [{ kind: 'loan-repaid', findings: [{ code: 'loan-repayment-unmatched' }] }] },
    ])
  })
})

describe('narrative adapts to the data', () => {
  test('steady profits', () => {
    const insights = insightsFor([100, 10], [100, 10], [80, 9])
    expect(headlines(insights)).toEqual([
      'First accounts show a profit',
      'Revenue and profit unchanged',
      'Revenue and profit both fell',
    ])
    expect(details(insights)[1]).toBe(
      'Revenue was unchanged at ₹1.00 Cr and profit was unchanged at ₹10.00 lakh.',
    )
    expect(summaryOf(insights, 'trend')).toEqual([
      'Reported revenue fell from ₹1.00 Cr in FY 2010–11 to ₹80.00 lakh in FY 2012–13.',
    ])
    expect(summaryOf(insights, 'losses')).toEqual([
      'A profit was reported in all 3 years with a usable result.',
    ])
  })

  test('an observed recovery is stated without a timing caveat', () => {
    expect(summaryOf(insightsFor([100, -5], [100, 6]), 'losses')).toEqual([
      'Losses were reported for FY 2010–11. The next reliable profit is in FY 2011–12.',
    ])
  })

  test('a recovery across a gap keeps the caveat', () => {
    expect(summaryOf(insightsFor([100, -5], null, [100, 6]), 'losses')[0]).toContain(
      'cannot be confirmed',
    )
  })

  test('a continuing loss claims no recovery', () => {
    expect(summaryOf(insightsFor([100, 5], [100, -6]), 'losses')).toEqual([
      'Losses were reported for FY 2011–12.',
    ])
  })

  test('conflicting latest accounts fall back to the last usable year', () => {
    const insights = deriveInsights(
      processRecords(
        accounts('A', '2020-21'),
        accounts('B', '2021-22', { revenue: 1 }),
        accounts('C', '2021-22', { revenue: 2 }),
      ),
    )
    expect(insights.latest?.financialYear.key).toBe('2020-21')
    expect(summaryOf(insights, 'latest')[0]).toContain('the latest year with usable figures')
    expect(summaryOf(insights, 'verification')).toEqual([
      'Accounts for FY 2021–22 disagree, so their figures are not used.',
    ])
    expect(headlines(insights)[1]).toBe('Accounts disagree, figures not used')
  })

  test('partial and negative figures are stated plainly', () => {
    const insights = insightsFor([null, null], [null, 5], [-2, 5])
    expect(headlines(insights)).toEqual([
      'Accounts filed without usable figures',
      'Accounts show a profit',
      'Reported figures need checking',
    ])
    expect(details(insights)).toEqual([
      'Accounts were filed without usable figures.',
      'Profit was ₹5.00 lakh.',
      'Revenue was −₹2.00 lakh and profit was unchanged at ₹5.00 lakh. Negative revenue is unusual and should be verified.',
    ])
  })

  test.each([
    [[120, 9], 'Revenue grew but profit fell'],
    [[80, 11], 'Revenue fell but profit grew'],
    [[100, 11], 'Revenue unchanged, profit grew'],
    [[200, 20], 'Revenue and profit both grew'],
    [[201, 21], 'Revenue and profit more than doubled'],
    [[120, null], 'Revenue grew from the year before'],
    [[null, 9], 'Profit fell from the year before'],
    [[120, 0], 'Moved to break-even'],
  ] as const)('%j after [100, 10] reads "%s"', ([revenue, profit], expected) => {
    expect(headlines(insightsFor([100, 10], [revenue, profit]))[1]).toBe(expected)
  })

  test('highest revenue is claimed only for one reliable year, and cites every year compared', () => {
    const { timeline } = insightsFor([600, 50], [8, 0.7], [1000, 90])
    expect(timeline[2]?.headline).toMatchObject({
      text: 'Highest reliable revenue in these filings',
      sources: [{ id: 'Y2' }, { id: 'Y0' }],
    })
    expect(headlines(insightsFor([600, 50], [8, 0.7], [600, 50]))[2]).toBe('Accounts show a profit')
  })

  test('no records produce no claims about performance', () => {
    const insights = deriveInsights(processRecords())
    expect(insights).toMatchObject({ years: [], latest: null, timeline: [] })
    expect(insights.summary.map(({ topic }) => topic)).toEqual(['coverage'])
  })
})
