// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { processFilings } from '../src/data/processFilings'
import { accounts, loan, processRecords, processText, summarize } from './helpers'

describe('supplied dataset', () => {
  const text = readFileSync('public/filings.json', 'utf8')
  const result = processText(text)
  const { resolved, findings } = result
  const ids = findings.map(({ code, sources }) => [code, sources.map(({ id }) => id)])

  test('selects eight accounts across nine years', () => {
    expect(resolved.records).toHaveLength(18)
    expect(
      resolved.accounts.map(({ financialYear, selected }) => [
        financialYear.key,
        selected?.source.id,
      ]),
    ).toEqual([
      ['2016-17', 'S1014'],
      ['2017-18', 'S1042'],
      ['2018-19', 'S1081'],
      ['2019-20', 'S1129'],
      ['2021-22', 'S1171'],
      ['2022-23', 'S1204'],
      ['2023-24', 'S1239'],
      ['2024-25', 'S1266'],
    ])
  })

  test('reports the duplicate, revision, gap, loan order and unusual year, and nothing else', () => {
    expect(ids).toEqual([
      ['duplicate-filing', ['S1081', 'S1081']],
      ['revised-filing', ['S1171', 'S1166']],
      ['missing-accounts', ['S1129', 'S1171']],
      ['loan-repaid-before-registered', ['S1190', 'S1102']],
      ['unusual-figure', ['S1239', 'S1204', 'S1266']],
      ['unusual-figure', ['S1239', 'S1204', 'S1266']],
    ])
    expect(findings[2]).toMatchObject({ from: { key: '2020-21' }, yearCount: 1, unplaced: [] })
  })

  test('uses the revised figures and keeps the original', () => {
    const period = resolved.accounts.find(({ financialYear }) => financialYear.key === '2021-22')
    expect(period?.selected).toMatchObject({
      revenue: { value: { paise: 4_129_000_000 } },
      profit: { value: { paise: 298_000_000 } },
    })
    expect(period?.versions.map(({ source }) => source.id)).toEqual(['S1166', 'S1171'])
  })

  test('questions both FY 2023-24 figures without changing them or blaming the next year', () => {
    const unusual = findings.filter((finding) => finding.code === 'unusual-figure')

    expect(unusual).toMatchObject([
      { path: 'revenue', withheld: ['revenue-growth'] },
      { path: 'profit', withheld: ['profit-growth'] },
    ])
    for (const finding of unusual) {
      expect(finding).toMatchObject({
        financialYear: { key: '2023-24' },
        direction: 'lower',
        confidence: 'high',
        fittingUnits: ['crores'],
      })
    }
    const period = resolved.accounts.find(({ financialYear }) => financialYear.key === '2023-24')
    expect(period?.selected).toMatchObject({
      unit: { value: 'lakhs' },
      revenue: { value: { paise: 89_100_000 } },
      profit: { value: { paise: 7_700_000 } },
    })
  })

  test('leaves every source record unchanged', () => {
    const original = JSON.parse(text) as { filings: unknown[] }
    expect(result.records.map(({ raw }) => raw)).toEqual(original.filings)
  })
})

describe('pipeline', () => {
  test('passes unreadable input through', () => {
    expect(processFilings('{').status).toBe('invalid-json')
    expect(processFilings('[]').status).toBe('malformed-root')
  })

  test.each([[[]], [[null, 5]]])('handles %j without findings', (filings) => {
    expect(processRecords(...filings)).toMatchObject({ findings: [], resolved: { records: [] } })
  })

  test('survives records nested too deeply to compare, without merging them', () => {
    const deep = `{"id":"D","form":"X","filed":"2020-01-01","x":${'['.repeat(50_000)}${']'.repeat(50_000)}}`
    const result = processText(`{"company":"A","filings":[${deep},${deep}]}`)
    expect(summarize(result)).toEqual([['conflicting-id', [0, 1]]])
  })

  test('never copies source text into messages', () => {
    const lender = 'z'.repeat(100_000)
    const { findings } = processRecords(
      loan('repaid', '2019-01-01', { lender }),
      loan('registered', '2020-01-01', { lender }),
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]?.message).not.toContain('zz')
  })

  test('handles many records sharing one ID, year and lender', () => {
    const many = Array.from({ length: 5_000 }, (_, index) => [
      accounts('A', '2021-22', { revenue: index }),
      loan('repaid', '2019-01-01', { id: `P${index}`, amount_inr: index + 1 }),
      loan('registered', '2020-01-01', { id: `L${index}`, amount_inr: index + 1 }),
    ]).flat()
    const { findings, resolved } = processRecords(...many)

    expect(resolved.accounts).toMatchObject([{ status: 'conflict' }])
    expect(findings).toHaveLength(5_001)
  })
})
