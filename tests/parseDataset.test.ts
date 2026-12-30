// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { parseDataset } from '../src/data/parseDataset'
import type { AccountsFiling, ParsedDataset } from '../src/types/report'

function parseReadable(text: string): ParsedDataset {
  const result = parseDataset(text)
  if (!('records' in result)) throw new Error(`Unreadable dataset: ${result.status}`)
  return result
}

describe('supplied dataset', () => {
  const text = readFileSync('public/filings.json', 'utf8')
  const original = JSON.parse(text) as { company: string; filings: unknown[] }
  const dataset = parseReadable(text)
  const accounts = dataset.records.filter(
    (record): record is AccountsFiling => record.kind === 'accounts',
  )

  test('keeps all 19 records, in order, with their original content', () => {
    expect(dataset.status).toBe('ready')
    expect(dataset.rawText).toBe(text)
    expect(dataset.records).toHaveLength(19)
    expect(dataset.records.map((record) => record.raw)).toEqual(original.filings)
    expect(dataset.records.map((record) => record.source.index)).toEqual([...Array(19).keys()])
    expect(new Set(dataset.records.map((record) => record.source.id)).size).toBe(18)
  })

  test('has no validation issues and no unknown forms', () => {
    expect(dataset.rejected).toEqual([])
    expect(dataset.issues).toEqual([])
    expect(dataset.records.flatMap((record) => record.issues)).toEqual([])
    expect(dataset.records.flatMap((record) => record.exclusions)).toEqual([])
    expect(dataset.records.filter((record) => record.kind === 'unknown')).toEqual([])
    expect(dataset.company).toMatchObject({ status: 'valid', value: original.company })
  })

  test('normalizes both S1081 dates without merging the records', () => {
    const copies = dataset.records.filter((record) => record.source.id === 'S1081')
    expect(copies.map((record) => record.filed)).toMatchObject([
      { raw: '29/10/2019', value: { iso: '2019-10-29' } },
      { raw: '2019-10-29', value: { iso: '2019-10-29' } },
    ])
  })

  test('converts every reported account to exact paise', () => {
    const paise = accounts.map(({ source, revenue, profit }) => [
      source.id,
      revenue.status === 'valid' && revenue.value.paise,
      profit.status === 'valid' && profit.value.paise,
    ])
    expect(paise).toEqual([
      ['S1014', 184_000_000, -31_000_000],
      ['S1042', 964_000_000, 41_000_000],
      ['S1081', 2_147_000_000, 182_000_000],
      ['S1081', 2_147_000_000, 182_000_000],
      ['S1129', 1_983_000_000, -226_000_000],
      ['S1166', 4_029_000_000, 315_000_000],
      ['S1171', 4_129_000_000, 298_000_000],
      ['S1204', 6_380_000_000, 540_000_000],
      ['S1239', 89_100_000, 7_700_000],
      ['S1266', 11_246_000_000, 1_023_000_000],
    ])
  })
})

describe('unreadable and empty input', () => {
  test.each(['', 'not json', '{"filings": [', '{"filings": [NaN]}'])(
    'reports invalid JSON for %j',
    (text) => {
      expect(parseDataset(text)).toMatchObject({ status: 'invalid-json', rawText: text })
    },
  )

  test.each(['null', '[]', '5', '{}', '{"filings": null}', '{"filings": {}}'])(
    'reports a malformed root for %s',
    (text) => {
      expect(parseDataset(text)).toMatchObject({ status: 'malformed-root', rawText: text })
    },
  )

  test('separates an empty list from a list with nothing usable', () => {
    expect(parseDataset('{"company": "A", "filings": []}')).toMatchObject({ status: 'empty' })
    expect(parseDataset('{"company": "A", "filings": [null, {}]}')).toMatchObject({
      status: 'no-usable-records',
      records: [],
      rejected: [{ source: { index: 0 } }, { source: { index: 1 } }],
    })
  })
})

describe('mixed input', () => {
  const valid = { id: 'D1', form: 'Director left', filed: '2020-12-02', name: 'A' }

  test('bad records and a missing company do not affect good records', () => {
    const dataset = parseReadable(JSON.stringify({ filings: ['bad', valid, null] }))

    expect(dataset.status).toBe('ready')
    expect(dataset.records.map((record) => record.source)).toEqual([{ index: 1, id: 'D1' }])
    expect(dataset.rejected.map((record) => record.source.index)).toEqual([0, 2])
    expect(dataset.issues).toMatchObject([{ path: 'company', code: 'missing-field', source: null }])
  })

  test('reports a JSON number too large to represent', () => {
    const dataset = parseReadable(
      '{"company": "A", "filings": [{"id": "S1", "form": "Loan repaid", "filed": "2020-01-01", "lender": "B", "amount_inr": 1e999}]}',
    )
    expect(dataset.records[0]?.issues).toMatchObject([{ path: 'amount_inr', code: 'not-finite' }])
  })

  test('handles a large array and keeps every position', () => {
    const count = 20_000
    const filings = Array.from({ length: count }, (_, index) => ({ ...valid, id: `D${index}` }))
    const dataset = parseReadable(JSON.stringify({ company: 'A', filings }))

    expect(dataset.records).toHaveLength(count)
    expect(dataset.records.at(-1)?.source).toEqual({ index: count - 1, id: `D${count - 1}` })
  })
})
