import type { FilingDate, FinancialYear } from '../types/report'

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_FIRST_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/
const FINANCIAL_YEAR = /^(\d{4})-(\d{2})$/

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return isLeap ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

function isCalendarDate(year: number, month: number, day: number): boolean {
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

/** Accepts exactly YYYY-MM-DD or DD/MM/YYYY. Avoids `Date`, which rolls 31 June into July. */
export function parseFilingDate(text: string): FilingDate | null {
  const iso = ISO_DATE.exec(text)
  const dayFirst = iso ? null : DAY_FIRST_DATE.exec(text)
  const [year, month, day] = iso
    ? [iso[1], iso[2], iso[3]]
    : [dayFirst?.[3], dayFirst?.[2], dayFirst?.[1]]

  if (!year || !month || !day) return null
  if (!isCalendarDate(Number(year), Number(month), Number(day))) return null
  return {
    iso: `${year}-${month}-${day}`,
    sourceFormat: iso ? 'YYYY-MM-DD' : 'DD/MM/YYYY',
  }
}

/** Accepts exactly YYYY-YY where the second part is the following year, such as 2021-22. */
export function parseFinancialYear(text: string): FinancialYear | null {
  const [, start, end] = FINANCIAL_YEAR.exec(text) ?? []
  if (!start || !end) return null

  const startYear = Number(start)
  if (startYear < 1 || Number(end) !== (startYear + 1) % 100) return null
  return { startYear, key: text, label: `FY ${start}–${end}` }
}

export function financialYearStarting(startYear: number): FinancialYear {
  const start = String(startYear).padStart(4, '0')
  const end = String((startYear + 1) % 100).padStart(2, '0')
  return { startYear, key: `${start}-${end}`, label: `FY ${start}–${end}` }
}

/** The April–March year containing a date. A grouping convention, not evidence of when it applied. */
export function financialYearContaining({ iso }: FilingDate): FinancialYear {
  const [year, month] = iso.split('-').map(Number)
  return financialYearStarting((year ?? 0) - ((month ?? 0) >= 4 ? 0 : 1))
}
