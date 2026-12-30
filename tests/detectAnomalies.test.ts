// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { accounts, loan, processRecords, summarize } from './helpers'

describe('missing accounts', () => {
  test('reports each gap as a range that cites its neighbors', () => {
    const { findings } = processRecords(
      accounts('C', '2020-21'),
      accounts('A', '2014-15'),
      accounts('B', '2016-17'),
    )
    expect(findings).toMatchObject([
      {
        from: { key: '2015-16' },
        to: { key: '2015-16' },
        yearCount: 1,
        sources: [{ index: 1 }, { index: 2 }],
      },
      {
        from: { label: 'FY 2017–18' },
        to: { label: 'FY 2019–20' },
        yearCount: 3,
        sources: [{ index: 2 }, { index: 0 }],
      },
    ])
  })

  test('makes no claim outside the known range', () => {
    expect(processRecords(accounts('A', '2020-21'), accounts('B', '2021-22')).findings).toEqual([])
    expect(processRecords(accounts('A', '2020-21')).findings).toEqual([])
  })

  test('a year with conflicting accounts is not missing', () => {
    const result = processRecords(
      accounts('A', '2019-20'),
      accounts('B', '2020-21'),
      accounts('C', '2020-21', { revenue: 5 }),
      accounts('D', '2021-22'),
    )
    expect(summarize(result)).toEqual([['conflicting-versions', [1, 2]]])
  })

  test('mentions accounts whose year is unusable', () => {
    const { findings } = processRecords(
      accounts('A', '2019-20'),
      accounts('B', null),
      accounts('C', '2021-22'),
    )
    expect(findings).toMatchObject([{ code: 'missing-accounts', unplaced: [{ index: 1 }] }])
  })

  test('an extreme span stays a single range', () => {
    const { findings } = processRecords(accounts('A', '0001-02'), accounts('B', '9999-00'))
    expect(findings).toMatchObject([
      { from: { key: '0002-03' }, to: { key: '9998-99' }, yearCount: 9997 },
    ])
  })
})

describe('loan chronology', () => {
  test('flags a repayment filed before a same-amount registration, in any order', () => {
    const repaid = loan('repaid', '2019-01-01')
    const registered = loan('registered', '2020-01-01', { lender: ' BANK ' })

    expect(summarize(processRecords(repaid, registered))).toEqual([
      ['loan-repaid-before-registered', [0, 1]],
    ])
    expect(summarize(processRecords(registered, repaid))).toEqual([
      ['loan-repaid-before-registered', [1, 0]],
    ])
  })

  test.each([
    ['full repayment', {}],
    ['partial repayment', { amount_inr: 200 }],
    ['same-day repayment', { filed: '2020-01-01' }],
    ['unknown repayment amount', { amount_inr: null }],
    ['unknown repayment date', { filed: null }],
    ['unknown lender', { lender: null, amount_inr: 900 }],
  ])('does not flag: %s', (_name, changes) => {
    const result = processRecords(
      loan('repaid', '2021-01-01', changes),
      loan('registered', '2020-01-01'),
    )
    expect(result.findings).toEqual([])
  })

  test.each([
    ['nothing was registered', []],
    ['the lender differs', [loan('registered', '2018-01-01', { lender: 'Other' })]],
    ['the earlier loan is too small', [loan('registered', '2018-01-01', { amount_inr: 100 })]],
    ['the later loan differs', [loan('registered', '2022-01-01', { amount_inr: 900 })]],
  ])('reports an unmatched repayment when %s', (_name, others) => {
    expect(summarize(processRecords(loan('repaid', '2019-01-01'), ...others))).toEqual([
      ['loan-repayment-unmatched', [0]],
    ])
  })

  test('an undated or unvalued registration gets the benefit of the doubt', () => {
    const repaid = loan('repaid', '2019-01-01')
    expect(processRecords(repaid, loan('registered', 'unknown')).findings).toEqual([])
    expect(
      processRecords(repaid, loan('registered', '2018-01-01', { amount_inr: 'x' })).findings,
    ).toEqual([])
  })
})
