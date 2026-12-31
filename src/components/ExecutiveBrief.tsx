import { useMemo } from 'react'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import type {
  FilingRecord,
  Insights,
  ProcessedDataset,
  SourceRef,
  TimelineYear,
} from '../types/report'
import { formatCount, formatMoney } from '../utils/format'
import { AnnualSpineShelf } from './Illustrations'
import { SourceLinks } from './SourceLink'

interface ExecutiveBriefProps {
  dataset: ProcessedDataset
  insights: Insights
  selectedYear: number | null
  onSelectYear: (startYear: number, scrollToJourney?: boolean) => void
  onInspectSource: (sourceIndex: number) => void
}

interface StoryBeat {
  step: string
  title: string
  text: string
  targetYear: number | null
  targetHref?: string
  tone: 'neutral' | 'loss' | 'amber' | 'brand'
  sources: SourceRef[]
}

function formatReadableDate(iso: string): string {
  const parts = iso.split('-').map(Number)
  const [y, m, d] = parts
  if (!y || !m || !d) return iso
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ]
  const monthName = months[m - 1]
  return monthName ? `${monthName} ${y}` : iso
}

function findYearForDate(iso: string): number | null {
  const [y, m] = iso.split('-').map(Number)
  if (!y || !m) return null
  return m >= 4 ? y : y - 1
}

function formatRupeesKept(percent: number): string {
  const abs = Math.abs(percent)
  if (percent < 0) return `Lost ₹${abs.toFixed(2)} per ₹100 of sales`
  return `Kept ₹${abs.toFixed(2)} per ₹100 of sales`
}

/** Formats the opening summary to convey the overall journey and latest year strictly from processed data. */
function buildLatestLeadText(dataset: ProcessedDataset, insights: Insights): string | null {
  const latest = insights.latest
  if (!latest) return null

  const rev = latest.revenue.status === 'available' ? formatMoney(latest.revenue.paise) : null
  const prof = latest.profit.status === 'available' ? latest.profit.paise : null
  const margin = latest.margin.status === 'available' ? latest.margin.percent : null
  const isUncertain = [latest.revenue, latest.profit].some(
    (m) => m.status === 'available' && m.cautions.length > 0,
  )

  const parts: string[] = []
  if (rev) parts.push(`brought in ${rev} in sales`)
  if (prof !== null) {
    if (prof > 0) parts.push(`made ${formatMoney(prof)} in profit`)
    else if (prof < 0) parts.push(`lost ${formatMoney(Math.abs(prof))}`)
    else parts.push(`broke even`)
  }
  if (parts.length === 0) return null

  const marginClause =
    margin !== null
      ? margin >= 0
        ? ` — keeping ₹${Math.abs(margin).toFixed(2)} out of every ₹100 sold`
        : ` — losing ₹${Math.abs(margin).toFixed(2)} for every ₹100 sold`
      : ''

  const latestSentence = `In ${latest.financialYear.label}, the business ${parts.join(' and ')}${marginClause}.${
    isUncertain ? ' Please double-check these figures before relying on them.' : ''
  }`

  const reliableRevenue = insights.years.flatMap((year) =>
    year.revenue.status === 'available' && year.revenue.cautions.length === 0
      ? [{ fy: year.financialYear, paise: year.revenue.paise }]
      : [],
  )
  const firstReliable = reliableRevenue[0]
  const lastReliable = reliableRevenue.at(-1)
  const firstYear = insights.years[0]?.financialYear
  const lastYear = insights.years.at(-1)?.financialYear

  const lossYears = insights.years
    .filter((y) => y.profit.status === 'available' && y.profit.paise < 0)
    .map((y) => y.financialYear.label)
  const missingRanges = dataset.findings
    .filter((f) => f.code === 'missing-accounts')
    .map((f) => (f.yearCount === 1 ? f.from.label : `${f.from.label} to ${f.to.label}`))
  const flaggedLabels = insights.years
    .filter((y) => y.findings.some((f) => f.code === 'unusual-figure'))
    .map((y) => y.financialYear.label)

  const formatShortList = (items: readonly string[]): string => {
    if (items.length <= 1) return items[0] ?? ''
    if (items.length === 2) return `${items[0]} and ${items[1]}`
    return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
  }

  const caveats: string[] = []
  if (lossYears.length > 0) {
    caveats.push(`losses in ${formatShortList(lossYears)}`)
  }
  if (missingRanges.length > 0) {
    caveats.push(`missing accounts for ${formatShortList(missingRanges)}`)
  }
  if (flaggedLabels.length > 0) {
    caveats.push(`figures to verify in ${formatShortList(flaggedLabels)}`)
  }

  let journeyLead: string | null = null
  if (firstReliable && lastReliable && firstReliable.fy.startYear !== lastReliable.fy.startYear) {
    const direction =
      lastReliable.paise > firstReliable.paise
        ? 'grew'
        : lastReliable.paise < firstReliable.paise
          ? 'fell'
          : 'held steady'
    const base =
      direction === 'held steady'
        ? `From ${firstReliable.fy.label} to ${lastReliable.fy.label}, reported sales held steady at ${formatMoney(lastReliable.paise)}`
        : `From ${firstReliable.fy.label} to ${lastReliable.fy.label}, reported sales ${direction} from ${formatMoney(firstReliable.paise)} to ${formatMoney(lastReliable.paise)}`
    journeyLead = `${base}${caveats.length > 0 ? `, alongside ${formatShortList(caveats)}` : ''}.`
  } else if (
    firstYear &&
    lastYear &&
    firstYear.startYear !== lastYear.startYear &&
    caveats.length > 0
  ) {
    journeyLead = `Across filings from ${firstYear.label} to ${lastYear.label}, records show ${formatShortList(caveats)}.`
  }

  return journeyLead ? `${journeyLead} ${latestSentence}` : latestSentence
}

/**
 * Dynamically builds 4 strictly evidence-backed plain-English story beats.
 * Every phrase states only what the filings support—never inferring founders
 * or assuming two loan records share identity.
 */
function buildStoryBeats(dataset: ProcessedDataset, insights: Insights): StoryBeat[] {
  const records: FilingRecord[] = dataset.resolved.records
  const timelineYears = insights.timeline.filter(
    (entry): entry is TimelineYear => entry.kind === 'year',
  )

  // Beat 1: Incorporation (strictly lists initial directors without calling them founders)
  const incorp = records.find((r) => r.kind === 'incorporation')
  let startText = 'No incorporation filing appears in this dataset.'
  let startYear: number | null = timelineYears[0]?.financialYear.startYear ?? null
  const startSources: SourceRef[] = []

  if (incorp && incorp.kind === 'incorporation') {
    startSources.push(incorp.source)
    const when = incorp.filed.status === 'valid' ? formatReadableDate(incorp.filed.value.iso) : null
    if (incorp.filed.status === 'valid') {
      startYear = findYearForDate(incorp.filed.value.iso) ?? startYear
    }
    const capital =
      incorp.capital.status === 'valid' ? formatMoney(incorp.capital.value.paise) : null
    const validDirectors =
      incorp.directors.status === 'valid'
        ? incorp.directors.value.filter((d) => d.status === 'valid').map((d) => d.value)
        : []
    const directorPhrase =
      validDirectors.length === 0
        ? ''
        : validDirectors.length === 1
          ? ` with ${validDirectors[0]} listed as first director`
          : validDirectors.length === 2
            ? ` with ${validDirectors[0]} and ${validDirectors[1]} listed as first directors`
            : ` with ${formatCount(validDirectors.length)} first directors listed`
    startText = `Started${when ? ` in ${when}` : ''}${directorPhrase}${capital ? ` and ${capital} in starting capital` : ''}.`
  }

  // Beat 2: Growth & key business filings
  const trendClaim = insights.summary.find((c) => c.topic === 'trend')
  const fundingFilings = records.filter((r) => r.kind === 'share-allotment')
  const loanRegs = records.filter((r) => r.kind === 'loan-registered')
  const directorChanges = records.filter(
    (r) => r.kind === 'director-joined' || r.kind === 'director-left',
  )
  const extraParts: string[] = []
  const growthSources: SourceRef[] = [...(trendClaim?.sources ?? [])]

  if (fundingFilings.length > 0) {
    const firstFunding = fundingFilings[0]!
    if (firstFunding.kind === 'share-allotment' && firstFunding.raised.status === 'valid') {
      extraParts.push(
        `raised ${formatMoney(firstFunding.raised.value.paise)} by issuing new shares`,
      )
      growthSources.push(firstFunding.source)
    }
  }
  if (loanRegs.length > 0) {
    const firstLoan = loanRegs[0]!
    if (firstLoan.kind === 'loan-registered' && firstLoan.amount.status === 'valid') {
      extraParts.push(`recorded a ${formatMoney(firstLoan.amount.value.paise)} loan`)
      growthSources.push(firstLoan.source)
    }
  }
  if (directorChanges.length > 0 && extraParts.length < 2) {
    extraParts.push('recorded director changes')
    growthSources.push(directorChanges[0]!.source)
  }

  const growthText = trendClaim
    ? `${trendClaim.text.replaceAll('Reported revenue', 'Sales')}${
        extraParts.length > 0 ? ` Other filings show it ${extraParts.join(' and ')}.` : ''
      }`
    : 'There are not enough comparable accounts here to show growth.'

  // Beat 3: Losses & missing accounts (preserving uncertainty about return-to-profit timing)
  const lossClaim = insights.summary.find((c) => c.topic === 'losses')
  const gapFinding = dataset.findings.find((f) => f.code === 'missing-accounts')
  const lossSources: SourceRef[] = [...(lossClaim?.sources ?? []), ...(gapFinding?.sources ?? [])]
  const firstLossYear = timelineYears.find(
    (y) => y.metrics?.profit.status === 'available' && y.metrics.profit.paise < 0,
  )
  const gapText =
    gapFinding && gapFinding.code === 'missing-accounts'
      ? gapFinding.yearCount === 1
        ? ` ${gapFinding.from.label} has no accounts in this file.`
        : ` ${gapFinding.from.label} to ${gapFinding.to.label} have no accounts in this file.`
      : ''
  const plainLossText = lossClaim
    ? lossClaim.text
        .replace('Losses were reported for', 'It lost money in')
        .replace(
          'The year of the return to profit cannot be confirmed from these filings.',
          'We cannot confirm the exact year it returned to profit.',
        )
    : 'No loss years appear in the supplied accounts.'
  const lossText = `${plainLossText}${gapText}`

  // Beat 4: Items to double-check (never assuming two loan records are the same loan)
  const verificationClaim = insights.summary.find((c) => c.topic === 'verification')
  const loanTiming = dataset.findings.find((f) => f.code === 'loan-repaid-before-registered')
  const loanUnmatched = dataset.findings.find((f) => f.code === 'loan-repayment-unmatched')
  const revisedFinding = dataset.findings.find((f) => f.code === 'revised-filing')
  const checkSources: SourceRef[] = [
    ...(verificationClaim?.sources ?? []),
    ...(loanTiming?.sources ?? []),
    ...(loanUnmatched?.sources ?? []),
    ...(revisedFinding?.sources ?? []),
  ]
  const flaggedYear = timelineYears.find((y) => y.findings.some((f) => f.code === 'unusual-figure'))
  const checkParts: string[] = []
  if (verificationClaim) {
    checkParts.push(verificationClaim.text)
  }
  if (loanTiming) {
    checkParts.push(
      'A loan repayment is dated before a loan record with the same lender and amount. We cannot confirm they are the same loan.',
    )
  } else if (loanUnmatched) {
    checkParts.push('A loan repayment has no earlier loan record matching it in these filings.')
  }
  if (checkParts.length === 0 && revisedFinding && revisedFinding.code === 'revised-filing') {
    checkParts.push(
      `A revised filing was used for ${revisedFinding.financialYear.label}; no unusual figures were flagged.`,
    )
  }
  const checkText =
    checkParts.length > 0
      ? checkParts.join(' ')
      : 'No unusual figures or filing conflicts were flagged in these records.'

  return [
    {
      step: '01',
      title: 'How it started',
      text: startText,
      targetYear: startYear,
      tone: 'neutral',
      sources: startSources,
    },
    {
      step: '02',
      title: 'Growth & key filings',
      text: growthText,
      targetYear: insights.latest?.financialYear.startYear ?? null,
      tone: 'brand',
      sources: growthSources,
    },
    {
      step: '03',
      title: 'Losses & missing accounts',
      text: lossText,
      targetYear:
        firstLossYear?.financialYear.startYear ??
        (gapFinding && gapFinding.code === 'missing-accounts' ? gapFinding.from.startYear : null),
      tone: firstLossYear ? 'loss' : 'neutral',
      sources: lossSources,
    },
    {
      step: '04',
      title: 'What to double-check',
      text: checkText,
      targetYear: flaggedYear?.financialYear.startYear ?? null,
      targetHref: '#audit',
      tone: verificationClaim ? 'amber' : 'neutral',
      sources: checkSources,
    },
  ]
}

export function ExecutiveBrief({
  dataset,
  insights,
  selectedYear,
  onSelectYear,
  onInspectSource,
}: ExecutiveBriefProps) {
  const companyName = insights.companyName ?? 'Unnamed company'
  const disclosureNote = dataset.note.status === 'valid' ? dataset.note.value : null
  const latest = insights.latest
  const firstAccounts = insights.years[0]
  const lastAccounts = insights.years.at(-1)
  const yearSpan =
    firstAccounts && lastAccounts
      ? lastAccounts.financialYear.startYear - firstAccounts.financialYear.startYear + 1
      : 0

  const missingYearCount = dataset.findings.reduce(
    (sum, finding) => (finding.code === 'missing-accounts' ? sum + finding.yearCount : sum),
    0,
  )
  const outlierCount = dataset.findings.filter(
    (finding) => finding.code === 'unusual-figure',
  ).length
  const rawTotal = dataset.records.length + dataset.rejected.length

  const latestLeadText = useMemo(() => buildLatestLeadText(dataset, insights), [dataset, insights])
  const latestClaimSources = useMemo(() => {
    const firstReliable = insights.years.find(
      (y) => y.revenue.status === 'available' && y.revenue.cautions.length === 0,
    )
    return [
      ...(firstReliable &&
      firstReliable.revenue.status === 'available' &&
      firstReliable.financialYear.startYear !== latest?.financialYear.startYear
        ? firstReliable.revenue.sources
        : []),
      ...(latest
        ? [
            ...(latest.revenue.status === 'available' ? latest.revenue.sources : []),
            ...(latest.profit.status === 'available' ? latest.profit.sources : []),
          ]
        : []),
    ]
  }, [insights.years, latest])
  const beats = useMemo(() => buildStoryBeats(dataset, insights), [dataset, insights])

  const hasLatestCaution = latest
    ? [latest.revenue, latest.profit].some(
        (metric) => metric.status === 'available' && metric.cautions.length > 0,
      )
    : false

  return (
    <section
      id="brief"
      aria-labelledby="company-heading"
      className="scroll-mt-14 bg-[var(--color-sheet)] border-b border-[var(--color-rule)]"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 sm:pt-7">
        {/* Compact orientation line */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 pb-4 border-b border-[var(--color-rule)] text-[12px] text-[var(--color-ink-faint)]">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-[var(--color-brand-strong)]">
              Assessment prototype
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[var(--color-ink)]">60-second briefing</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11.5px] tabular-nums">
              {firstAccounts && lastAccounts
                ? `${firstAccounts.financialYear.label} to ${lastAccounts.financialYear.label}`
                : 'No dated accounts'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatCount(rawTotal)} supplied filings</span>
          </p>
          <p>
            {disclosureNote ?? 'Illustrative dataset — company and every figure are fictional.'}
          </p>
        </div>

        {/* Balanced, tighter cover split fitting comfortably above the desktop fold */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-11 py-7 sm:py-8 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between min-w-0">
            <div>
              <h2
                id="company-heading"
                className="font-editorial text-[clamp(2.25rem,4.3vw,3.45rem)] leading-[1.03] tracking-[-0.025em] font-medium text-[var(--color-ink)] break-words"
              >
                {companyName}
              </h2>

              {latestLeadText && (
                <p className="mt-4 font-editorial text-[18px] sm:text-[19.5px] leading-[1.45] text-[var(--color-ink-muted)] max-w-[54ch]">
                  {latestLeadText}{' '}
                  {latestClaimSources.length > 0 && (
                    <span className="font-sans inline-flex align-baseline ml-0.5">
                      <SourceLinks
                        sources={latestClaimSources}
                        onInspect={onInspectSource}
                        limit={2}
                      />
                    </span>
                  )}
                </p>
              )}

              {/* Compact 3-number snapshot */}
              <div className="mt-6 pt-5 border-t border-[var(--color-rule)] grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-6">
                <div>
                  <p className="text-[12px] text-[var(--color-ink-faint)]">Latest yearly sales</p>
                  <p className="mt-1 font-editorial text-[30px] leading-none font-medium text-[var(--color-ink)] tabular-nums">
                    {latest?.revenue.status === 'available'
                      ? formatMoney(latest.revenue.paise)
                      : '—'}
                  </p>
                  {latest && (
                    <p className="mt-1 text-[11.5px] text-[var(--color-ink-faint)]">
                      {latest.financialYear.label}
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-[12px] text-[var(--color-ink-faint)]">
                    {latest?.profit.status === 'available' && latest.profit.paise < 0
                      ? 'Latest loss'
                      : 'Latest profit'}
                  </p>
                  <p
                    className={`mt-1 font-editorial text-[30px] leading-none font-medium tabular-nums ${
                      latest?.profit.status !== 'available'
                        ? 'text-[var(--color-ink-faint)]'
                        : latest.profit.paise < 0
                          ? 'text-[var(--color-loss)]'
                          : 'text-[var(--color-profit)]'
                    }`}
                  >
                    {latest?.profit.status === 'available' ? formatMoney(latest.profit.paise) : '—'}
                  </p>
                  <p className="mt-1 text-[11.5px] text-[var(--color-ink-faint)]">
                    {hasLatestCaution
                      ? 'Needs checking first'
                      : latest?.margin.status === 'available'
                        ? formatRupeesKept(latest.margin.percent)
                        : latest?.margin.status === 'withheld'
                          ? 'Share of sales withheld'
                          : '—'}
                  </p>
                </div>

                <div>
                  <p className="text-[12px] text-[var(--color-ink-faint)]">Accounts covered</p>
                  <p className="mt-1 font-editorial text-[30px] leading-none font-medium text-[var(--color-ink)] tabular-nums">
                    {formatCount(insights.years.length)} of{' '}
                    {formatCount(yearSpan || insights.years.length)}
                  </p>
                  <p className="mt-1 text-[11.5px] text-[var(--color-ink-faint)]">
                    {missingYearCount > 0
                      ? `${formatCount(missingYearCount)} ${missingYearCount === 1 ? 'year' : 'years'} missing`
                      : 'No gaps'}
                    {outlierCount > 0 ? ` · ${formatCount(outlierCount)} to check` : ''}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2.5">
              <a
                href="#financials"
                className="inline-flex items-center gap-2 px-5 py-2 text-[13.5px] font-medium bg-[var(--color-carbon)] text-[var(--color-carbon-ink)] hover:bg-[var(--color-brand-strong)] surface-transition whitespace-nowrap"
              >
                <span>Explore the charts</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </a>
              <a
                href="#audit"
                className="text-[13.5px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-brand-strong)] surface-transition whitespace-nowrap"
              >
                What needs checking?
              </a>
            </div>
          </div>

          <div className="lg:col-span-5 lg:border-l lg:border-[var(--color-rule)] lg:pl-9 flex flex-col justify-between min-w-0">
            <AnnualSpineShelf
              timeline={insights.timeline}
              selectedYear={selectedYear}
              onSelectYear={onSelectYear}
            />
          </div>
        </div>

        {/* Four evidence-backed story beats immediately visible */}
        <div
          aria-label="The company story in four parts"
          className="border-t-[1.5px] border-[var(--color-ink)] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4"
        >
          {beats.map((beat, idx) => {
            const isLast = idx === beats.length - 1
            const stepColor =
              beat.tone === 'loss'
                ? 'text-[var(--color-loss)]'
                : beat.tone === 'amber'
                  ? 'text-[var(--color-amber)]'
                  : beat.tone === 'brand'
                    ? 'text-[var(--color-brand)]'
                    : 'text-[var(--color-ink-faint)]'

            return (
              <div
                key={beat.step}
                className={`py-5 flex flex-col justify-between ${
                  idx === 0 ? 'md:pr-5 lg:pr-5' : ''
                } ${idx === 1 ? 'md:pl-5 lg:px-5' : ''} ${idx === 2 ? 'md:pr-5 lg:px-5' : ''} ${
                  idx === 3 ? 'md:pl-5 lg:pl-5 lg:pr-0' : ''
                } ${
                  !isLast ? 'border-b lg:border-b-0 lg:border-r border-[var(--color-rule)]' : ''
                } ${idx === 2 ? 'md:border-b-0' : ''} ${
                  idx === 0 || idx === 2 ? 'md:border-r md:border-[var(--color-rule)]' : ''
                } ${
                  beat.tone === 'amber'
                    ? 'bg-[var(--color-amber-wash)]/45 -mx-4 px-4 md:mx-0 md:px-5 lg:pr-5 lg:-mr-2'
                    : ''
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${stepColor}`}
                    >
                      {beat.step}
                    </span>
                    <h3 className="text-[13.5px] font-semibold text-[var(--color-ink)] flex items-center gap-1.5">
                      {beat.tone === 'amber' && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-[var(--color-amber)] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>{beat.title}</span>
                    </h3>
                  </div>
                  <p className="text-[13px] leading-[1.54] text-[var(--color-ink-muted)]">
                    {beat.text}
                  </p>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                  {beat.targetHref ? (
                    <a
                      href={beat.targetHref}
                      className="text-[var(--color-brand)] font-medium hover:text-[var(--color-brand-strong)] hover:underline underline-offset-[3px] whitespace-nowrap"
                    >
                      See details →
                    </a>
                  ) : beat.targetYear !== null ? (
                    <button
                      type="button"
                      onClick={() => onSelectYear(beat.targetYear!, true)}
                      className="text-[var(--color-brand)] font-medium hover:text-[var(--color-brand-strong)] hover:underline underline-offset-[3px] cursor-pointer whitespace-nowrap"
                    >
                      Jump to year →
                    </button>
                  ) : (
                    <span />
                  )}
                  <SourceLinks sources={beat.sources} onInspect={onInspectSource} limit={2} />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
