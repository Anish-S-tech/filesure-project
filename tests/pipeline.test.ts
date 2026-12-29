// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { deriveInsights } from '../src/insights/deriveInsights'
import type { Insights, ProcessedDataset, SourceRef } from '../src/types/report'
import { processText } from './helpers'

const text = readFileSync('public/filings.json', 'utf8')
type Raw = Record<string, unknown>
const rawFilings = (JSON.parse(text) as { filings: Raw[] }).filings

/** Every citation and generated sentence reachable from a result. */
function collect(root: unknown) {
  const sources: SourceRef[] = []
  const sentences: string[] = []
  const seen = new Set<unknown>()
  const visit = (value: unknown, key: string) => {
    if (typeof value === 'string') {
      if (['text', 'message', 'calculation'].includes(key)) sentences.push(value)
      return
    }
    if (typeof value !== 'object' || value === null || seen.has(value)) return
    seen.add(value)
    if (key === 'raw') return
    if ('index' in value && 'id' in value) {
      sources.push(value as SourceRef)
      return
    }
    for (const [childKey, child] of Object.entries(value)) {
      visit(child, Array.isArray(value) ? key : childKey)
    }
  }
  visit(root, '')
  return { sources, sentences }
}

/** Checks rules that must hold for any input whatsoever. */
function expectSound(dataset: ProcessedDataset, insights: Insights, filings: unknown[]) {
  const { records, rejected, resolved } = dataset

  // Nothing is lost: each entry is a record or rejected, and each record is kept or a copy.
  const indexes = [...records, ...rejected].map(({ source }) => source.index).sort((a, b) => a - b)
  expect(indexes).toEqual(filings.map((_, index) => index))
  const copies = resolved.duplicates.flatMap((group) => group.copies)
  expect(resolved.records.length + copies.length).toBe(records.length)

  // Every resolved record is on the timeline exactly once, or listed as unplaced.
  const placed = insights.timeline.flatMap((entry) =>
    entry.kind === 'gap'
      ? []
      : [
          ...(entry.metrics?.accounts.versions ?? []),
          ...(entry.annualReturn?.versions ?? []),
          ...entry.events.map(({ filing }) => filing),
        ],
  )
  const shown = [...placed, ...insights.unplaced].map(({ source }) => source.index)
  expect(shown.sort((a, b) => a - b)).toEqual(resolved.records.map(({ source }) => source.index))

  const { sources, sentences } = collect([dataset.findings, insights])
  for (const { index } of sources) expect(index in filings).toBe(true)
  for (const sentence of sentences) {
    expect(sentence).not.toMatch(/\b(NaN|undefined|null|Infinity)\b|\[object/)
  }
  for (const { headline } of insights.timeline) {
    const words = headline.text.split(' ').length
    expect(words, headline.text).toBeGreaterThanOrEqual(3)
    expect(words, headline.text).toBeLessThanOrEqual(7)
  }
  for (const year of insights.years) {
    for (const metric of [year.margin, year.revenueGrowth, year.profitChange]) {
      if (metric.status === 'withheld') expect(metric.message).not.toBe('')
      else if (metric.percent !== null) expect(Number.isFinite(metric.percent)).toBe(true)
    }
  }
}

describe('financial accuracy', () => {
  const dataset = processText(text)
  const insights = deriveInsights(dataset)

  /** A second conversion that shares no code with the app: digits and place values only. */
  const PLACES: Record<string, number> = { rupees: 2, lakhs: 7, crores: 9 }
  const independentPaise = (amount: unknown, unit: unknown) => {
    const [whole = '', fraction = ''] = String(amount).split('.')
    return Number(whole + fraction.padEnd(PLACES[String(unit)] ?? NaN, '0'))
  }

  test('every shown amount equals its cited source field', () => {
    for (const { revenue, profit, financialYear } of insights.years) {
      for (const [path, metric] of Object.entries({ revenue, profit })) {
        if (metric.status !== 'available') throw new Error(`${path} missing`)
        expect(metric.sources).toHaveLength(1)
        const raw = rawFilings[metric.sources[0]?.index ?? -1]
        expect(raw?.financial_year).toBe(financialYear.key)
        expect(metric.paise).toBe(independentPaise(raw?.[path], raw?.unit))
      }
    }
  })

  test('every percentage can be recalculated from the filings it cites', () => {
    const paiseAt = (source: SourceRef | undefined, path: string) => {
      const raw = rawFilings[source?.index ?? -1]
      return independentPaise(raw?.[path], raw?.unit)
    }
    let checked = 0
    for (const { margin, revenueGrowth, profitChange } of insights.years) {
      if (margin.status === 'available') {
        const [own] = margin.sources
        expect(margin.percent).toBeCloseTo(
          (paiseAt(own, 'profit') / paiseAt(own, 'revenue')) * 100,
          9,
        )
        checked++
      }
      for (const [path, change] of [
        ['revenue', revenueGrowth],
        ['profit', profitChange],
      ] as const) {
        if (change.status !== 'available' || change.percent === null) continue
        const [own, before] = change.sources
        expect(change.percent).toBeCloseTo(
          (paiseAt(own, path) / paiseAt(before, path) - 1) * 100,
          9,
        )
        checked++
      }
    }
    expect(checked).toBe(8 + 4 + 2)
  })

  test('citations carry the ID found at that position', () => {
    for (const { index, id } of collect([dataset.findings, insights]).sources) {
      expect(id).toBe(rawFilings[index]?.id)
    }
  })

  test('meets every general rule', () => {
    expectSound(dataset, insights, rawFilings)
  })

  test('makes no causal claims', () => {
    const { sentences } = collect(insights)
    expect(sentences.length).toBeGreaterThan(50)
    for (const sentence of sentences) {
      expect(sentence).not.toMatch(/due to|caused|led to|thanks to|result of|driven by|owing to/i)
    }
  })
})

test('the story does not depend on the order of the filings', () => {
  const tell = (filings: unknown[]) => {
    const { summary, timeline } = deriveInsights(
      processText(JSON.stringify({ company: 'A', filings })),
    )
    return {
      summary: summary.map((claim) => claim.text),
      timeline: timeline.map((entry) => ({
        text: [entry.headline.text, entry.detail.text],
        milestones: entry.kind === 'year' ? entry.milestones.map((label) => label.text) : [],
      })),
    }
  }
  const expected = tell(rawFilings)
  expect(tell(rawFilings.toReversed())).toEqual(expected)
  for (const offset of [3, 7, 11]) {
    expect(tell([...rawFilings.slice(offset), ...rawFilings.slice(0, offset)])).toEqual(expected)
  }
})

describe('damaged input', () => {
  /** Small seeded generator, so a failure can be reproduced from its seed. */
  function createRandom(seed: number) {
    let state = seed
    const next = () => {
      state = (state * 48271) % 2147483647
      return state / 2147483647
    }
    return { next, pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] }
  }

  const JUNK = [
    ...[null, true, 0, -0, -1, 1.5, 1e300, 5e-324, 2 ** 53, '', ' ', 'x', '1,000', '٥', '\u0000'],
    ...[[], {}, [null], { a: { b: [] } }, '0'.repeat(500), '<img src=x onerror=alert(1)>'],
    ...['__proto__', 'constructor', '2020-02-30', '31/12/2020', '1999-00', '2020-21', '0001-02'],
  ]
  const YEARS = ['2015-16', '2016-17', '2017-18', '2018-19', '2020-21', null]

  test.each(Array.from({ length: 40 }, (_, seed) => seed + 1))(
    'seed %d stays sound across damaged datasets',
    (seed) => {
      const random = createRandom(seed)
      for (let round = 0; round < 10; round++) {
        const filings = Array.from({ length: 25 }, () => {
          const filing: Raw = { ...random.pick(rawFilings) }
          if ('financial_year' in filing && random.next() < 0.5) {
            filing.financial_year = random.pick(YEARS)
          }
          if (random.next() < 0.3) filing.note = random.pick(['Revised', 'Amended', 'Not revised'])
          if (random.next() < 0.3) filing.revenue = random.pick([0, -5, 0.01, 1, 100, 9999])
          for (const key of Object.keys(filing)) {
            if (random.next() < 0.12) filing[key] = random.pick(JUNK)
            else if (random.next() < 0.05) Reflect.deleteProperty(filing, key)
          }
          return random.next() < 0.05 ? random.pick(JUNK) : filing
        })
        const json = JSON.stringify({ company: random.pick(JUNK), filings })
        const dataset = processText(json)
        expectSound(dataset, deriveInsights(dataset), filings)
        expect(dataset.rawText).toBe(json)
      }
    },
  )
})

describe('large input', () => {
  const build = (count: number, create: (index: number) => unknown) => {
    const filings = Array.from({ length: count }, (_, index) => create(index))
    const dataset = processText(JSON.stringify({ company: 'A', filings }))
    return { dataset, insights: deriveInsights(dataset), filings }
  }

  test('a large mixed dataset stays sound', () => {
    const { dataset, insights, filings } = build(19_000, (index) => ({
      ...rawFilings[index % rawFilings.length],
      id: `R${index}`,
    }))
    expect(dataset.records).toHaveLength(19_000)
    expectSound(dataset, insights, filings)
  })

  test('accounts for every possible year stay sound', () => {
    const { insights } = build(5_000, (index) => {
      const start = 1 + index * 2
      const pad = (value: number, length: number) => String(value).padStart(length, '0')
      return {
        ...rawFilings[1],
        id: `Y${index}`,
        financial_year: `${pad(start, 4)}-${pad((start + 1) % 100, 2)}`,
      }
    })
    expect(insights.years).toHaveLength(5_000)
    expect(insights.timeline).toHaveLength(9_999)
  })
})
