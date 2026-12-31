import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App'

const FIXTURE_TEXT = readFileSync(resolve(process.cwd(), 'public/filings.json'), 'utf8')

function mockFilingsFetch(text = FIXTURE_TEXT) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(text),
      }),
    ),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.title = 'FileSure'
})

test('renders the FileSure heading', () => {
  render(<App />)

  expect(screen.getByRole('heading', { level: 1, name: 'FileSure' })).toBeInTheDocument()
})

test('updates document title with company name and simplifies opening narrative', async () => {
  mockFilingsFetch()
  render(<App />)

  await screen.findByRole('heading', { level: 2, name: 'Tarangini Packaging Private Limited' })
  expect(document.title).toBe('Tarangini Packaging Private Limited — FileSure')
  expect(
    screen.getByText(
      /brought in ₹11\.25 Cr in sales and made ₹1\.02 Cr in profit — keeping ₹9\.10 out of every ₹100 sold/i,
    ),
  ).toBeInTheDocument()
})

test('scales overview revenue bars proportionally to reported sales', async () => {
  mockFilingsFetch()
  render(<App />)

  await screen.findByRole('heading', { level: 2, name: 'Tarangini Packaging Private Limited' })

  const group = screen.getByRole('group', { name: 'Select a year to read what happened' })
  const fy1617Btn = within(group).getByRole('button', { name: /FY 2016–17/i })
  const fy1718Btn = within(group).getByRole('button', { name: /FY 2017–18/i })
  const fy2425Btn = within(group).getByRole('button', { name: /FY 2024–25/i })

  const getHeightPct = (btn: HTMLElement) => {
    const bar = btn.querySelector<HTMLElement>('div[style*="height"]')
    expect(bar).not.toBeNull()
    return Number.parseFloat(bar!.style.height)
  }

  const h1617 = getHeightPct(fy1617Btn)
  const h1718 = getHeightPct(fy1718Btn)
  const h2425 = getHeightPct(fy2425Btn)

  expect(h2425).toBeCloseTo(100, 1)
  expect(h1617).toBeCloseTo((1_840_000 / 112_460_000) * 100, 2)
  expect(h1718).toBeCloseTo((9_640_000 / 112_460_000) * 100, 2)
  expect(h1718 / h1617).toBeCloseTo(9_640_000 / 1_840_000, 2)
})

test('restores keyboard focus to the original trigger after closing the filing inspector', async () => {
  mockFilingsFetch()
  render(<App />)

  await screen.findByRole('heading', { level: 2, name: 'Tarangini Packaging Private Limited' })

  // 1) Open from header Filings button, switch to another record, close via Escape
  const headerTrigger = screen.getByRole('button', { name: /Filings\s*19/i })
  headerTrigger.focus()
  fireEvent.click(headerTrigger)

  const dialog = await screen.findByRole('dialog', { name: 'Original filing' })
  const firstFiling = within(dialog).getByRole('button', { name: /S1001/i })
  fireEvent.click(firstFiling)

  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Original filing' })).not.toBeInTheDocument()
  })
  expect(document.activeElement).toBe(headerTrigger)

  // 2) Open from an inline source citation link and close via Close button
  const sourceTrigger = screen.getAllByRole('button', { name: 'S1001' })[0]!
  sourceTrigger.focus()
  fireEvent.click(sourceTrigger)

  const dialogAgain = await screen.findByRole('dialog', { name: 'Original filing' })
  fireEvent.click(within(dialogAgain).getByRole('button', { name: 'Close inspector' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Original filing' })).not.toBeInTheDocument()
  })
  expect(document.activeElement).toBe(sourceTrigger)
})

test('handles zero revenue honestly in the overview revenue chart', async () => {
  const zeroDataset = JSON.stringify({
    company: 'Zero Test Co',
    filings: [
      {
        id: 'Z1',
        form: 'Accounts',
        filed: '2024-10-10',
        financial_year: '2023-24',
        unit: 'rupees',
        revenue: 0,
        profit: -1000,
      },
      {
        id: 'Z2',
        form: 'Accounts',
        filed: '2025-10-10',
        financial_year: '2024-25',
        unit: 'rupees',
        revenue: 500000,
        profit: 50000,
      },
    ],
  })
  mockFilingsFetch(zeroDataset)
  render(<App />)

  await screen.findByRole('heading', { level: 2, name: 'Zero Test Co' })
  expect(document.title).toBe('Zero Test Co — FileSure')

  const group = screen.getByRole('group', { name: 'Select a year to read what happened' })
  const zeroBtn = within(group).getByRole('button', { name: /FY 2023–24/i })
  expect(zeroBtn.querySelector('div[style*="height"]')).toBeNull()
})

test('renames overview chart legend to Loss-making year and summarizes overall journey', async () => {
  mockFilingsFetch()
  render(<App />)

  await screen.findByRole('heading', { level: 2, name: 'Tarangini Packaging Private Limited' })

  expect(screen.getByText('Loss-making year')).toBeInTheDocument()
  expect(
    screen.getByText(
      /From FY 2016–17 to FY 2024–25, reported sales grew from ₹18\.40 lakh to ₹11\.25 Cr/i,
    ),
  ).toBeInTheDocument()
})

test('consolidates repeated outlier warnings in FY 2023–24 while retaining individual findings and source links', async () => {
  mockFilingsFetch()
  render(<App />)

  await screen.findByRole('heading', { level: 2, name: 'Tarangini Packaging Private Limited' })

  const originalDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  try {
    const group = screen.getByRole('group', { name: 'Select a year to read what happened' })
    fireEvent.click(within(group).getByRole('button', { name: /FY 2023–24/i }))
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(Element.prototype, 'scrollIntoView', originalDescriptor)
    } else {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    }
  }

  const consolidatedHeadings = screen.getAllByText('Double-check the reported revenue and profit')
  expect(consolidatedHeadings.length).toBeGreaterThanOrEqual(1)
  expect(screen.queryByText('Double-check the reported revenue')).not.toBeInTheDocument()
  expect(screen.queryByText('Double-check the reported profit')).not.toBeInTheDocument()

  const toggle = screen.getAllByRole('button', { name: /Show individual finding notes/i })[0]!
  fireEvent.click(toggle)

  expect(screen.getAllByText(/Revenue is at least 20 times lower/i).length).toBeGreaterThanOrEqual(
    1,
  )
  expect(
    screen.getAllByText(/Profit or loss is at least 20 times lower/i).length,
  ).toBeGreaterThanOrEqual(1)
  expect(screen.getAllByRole('button', { name: 'S1239' }).length).toBeGreaterThanOrEqual(2)
})
