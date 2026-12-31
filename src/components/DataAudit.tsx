import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, FileWarning } from 'lucide-react'
import type { DataIssue, Finding, Insights, ProcessedDataset, SourceRef } from '../types/report'
import { SourceLinks } from './SourceLink'

interface DataAuditProps {
  dataset: ProcessedDataset
  insights: Insights
  onInspectSource: (sourceIndex: number) => void
}

type AuditCategory = 'all' | 'verification' | 'resolved' | 'gaps' | 'issues'

interface AuditItem {
  id: string
  category: Exclude<AuditCategory, 'all'>
  label: string
  title: string
  summary: string
  description: string
  detail?: string
  sources: SourceRef[]
}

function titleForFinding(finding: Finding): { title: string; summary: string } {
  switch (finding.code) {
    case 'duplicate-filing':
      return {
        title: 'Duplicate copy counted only once',
        summary: 'Same details appeared twice — extra copy kept for reference',
      }
    case 'conflicting-id':
      return {
        title: 'Two different filings share an ID',
        summary: 'Both kept visible so nothing is hidden',
      }
    case 'revised-filing':
      return {
        title: `Revised filing used for ${finding.financialYear.label}`,
        summary: 'Earlier filing is still kept for comparison',
      }
    case 'agreeing-versions':
      return {
        title: `Matching filings for ${finding.financialYear.label}`,
        summary: 'Numbers match across every copy',
      }
    case 'conflicting-versions':
      return {
        title: `Disagreeing filings for ${finding.financialYear.label}`,
        summary: 'Left out until confirmed',
      }
    case 'missing-accounts':
      return {
        title:
          finding.yearCount === 1
            ? `No accounts found for ${finding.from.label}`
            : `No accounts found (${finding.from.label} – ${finding.to.label})`,
        summary: 'Shown honestly as missing, never filled in as zero',
      }
    case 'loan-repaid-before-registered':
      return {
        title: 'Loan repayment dated before a matching registration',
        summary: 'Same lender and amount do not prove it is the same loan',
      }
    case 'loan-repayment-unmatched':
      return {
        title: 'Loan repayment with no earlier matching registration',
        summary: 'An earlier loan record may be missing',
      }
    case 'unusual-figure':
      return {
        title: `${finding.financialYear.label} ${finding.path} looks unusually ${finding.direction === 'lower' ? 'low' : 'high'}`,
        summary: 'Flagged for a human check — reported value kept as filed',
      }
  }
}

function categoryForFinding(finding: Finding): Exclude<AuditCategory, 'all'> {
  switch (finding.code) {
    case 'unusual-figure':
    case 'conflicting-versions':
    case 'conflicting-id':
      return 'verification'
    case 'duplicate-filing':
    case 'revised-filing':
    case 'agreeing-versions':
      return 'resolved'
    case 'missing-accounts':
    case 'loan-repaid-before-registered':
    case 'loan-repayment-unmatched':
      return 'gaps'
  }
}

function buildAuditItems(dataset: ProcessedDataset): AuditItem[] {
  const items: AuditItem[] = []

  dataset.findings.forEach((finding, index) => {
    const category = categoryForFinding(finding)
    const { title, summary } = titleForFinding(finding)
    const detail =
      finding.code === 'unusual-figure'
        ? `Compared with nearby years: ${finding.comparisons
            .map((c) => `${c.financialYear.label} (${c.ratio.toFixed(1)}×)`)
            .join(', ')}${
            finding.fittingUnits.length > 0
              ? ` · Possible unit to check: ${finding.fittingUnits.join(' or ')}`
              : ''
          }`
        : finding.code === 'missing-accounts' && finding.unplaced.length > 0
          ? `${finding.unplaced.length} undated filing(s) might belong in this period.`
          : undefined

    items.push({
      id: `finding-${finding.code}-${index}`,
      category,
      label:
        category === 'verification'
          ? 'Needs a check'
          : category === 'resolved'
            ? 'Handled'
            : 'Missing / timing',
      title,
      summary,
      description: finding.message,
      detail,
      sources: finding.sources,
    })
  })

  const pushIssue = (issue: DataIssue, prefix: string, idx: number) => {
    items.push({
      id: `${prefix}-${idx}`,
      category: 'issues',
      label: 'Record issue',
      title: issue.path ? `Problem in “${issue.path}”` : 'Problem in record',
      summary: issue.code.replaceAll('-', ' '),
      description: issue.message,
      sources: issue.source ? [issue.source] : [],
    })
  }

  dataset.issues.forEach((issue, idx) => pushIssue(issue, 'dataset-issue', idx))
  dataset.records.forEach((record) => {
    record.issues.forEach((issue, idx) => pushIssue(issue, `rec-${record.source.index}`, idx))
  })
  dataset.rejected.forEach((record) => {
    record.issues.forEach((issue, idx) => pushIssue(issue, `rej-${record.source.index}`, idx))
  })

  return items
}

export function DataAudit({ dataset, insights, onInspectSource }: DataAuditProps) {
  const items = useMemo(() => buildAuditItems(dataset), [dataset])
  const defaultExpandedId = useMemo(
    () => items.find((item) => item.category === 'verification')?.id ?? null,
    [items],
  )
  const [filter, setFilter] = useState<AuditCategory>('all')
  const tabRefs = useRef<Partial<Record<AuditCategory, HTMLButtonElement | null>>>({})
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    defaultExpandedId ? new Set([defaultExpandedId]) : new Set(),
  )

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const counts = useMemo(() => {
    const result = { all: items.length, verification: 0, resolved: 0, gaps: 0, issues: 0 }
    for (const item of items) result[item.category] += 1
    return result
  }, [items])

  const visible = filter === 'all' ? items : items.filter((item) => item.category === filter)
  const tabs: { id: AuditCategory; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'verification', label: 'Needs a check', count: counts.verification },
    { id: 'resolved', label: 'Already handled', count: counts.resolved },
    { id: 'gaps', label: 'Missing & timing', count: counts.gaps },
    ...(counts.issues > 0
      ? [{ id: 'issues' as const, label: 'Record issues', count: counts.issues }]
      : []),
  ]

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.id === filter)
    if (idx === -1) return
    let nextIdx = -1
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') nextIdx = 0
    else if (event.key === 'End') nextIdx = tabs.length - 1
    if (nextIdx === -1) return
    event.preventDefault()
    const nextTab = tabs[nextIdx]!.id
    setFilter(nextTab)
    tabRefs.current[nextTab]?.focus()
  }

  return (
    <section
      id="audit"
      aria-labelledby="audit-heading"
      className="scroll-mt-14 bg-[var(--color-sheet)] border-t border-[var(--color-rule)] py-14 sm:py-18"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-5 border-b-[1.5px] border-[var(--color-ink)]">
          <div>
            <p className="text-[12px] font-medium text-[var(--color-ink-faint)] mb-1">
              Why you can trust this summary
            </p>
            <h2
              id="audit-heading"
              className="font-editorial text-[clamp(1.75rem,3vw,2.45rem)] leading-[1.08] tracking-[-0.02em] font-medium text-[var(--color-ink)]"
            >
              What we double-checked
            </h2>
            <p className="mt-2 text-[14px] text-[var(--color-ink-muted)] max-w-[60ch]">
              Company paperwork often has duplicates, revisions, or missing accounts. Every item is
              explained plainly here without altering any reported figure.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter checks"
            onKeyDown={handleTabKeyDown}
            className="flex items-center gap-5 overflow-x-auto no-scrollbar max-w-full min-w-0 shrink-0"
          >
            {tabs.map((tab) => {
              const active = filter === tab.id
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el
                  }}
                  id={`audit-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="audit-tabpanel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => setFilter(tab.id)}
                  className={`pb-2 text-[13px] font-medium border-b-[1.5px] surface-transition whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[var(--color-brand)] text-[var(--color-ink)]'
                      : 'border-transparent text-[var(--color-ink-faint)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {tab.label}{' '}
                  <span className="font-mono text-[11px] opacity-70 tabular-nums">{tab.count}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div id="audit-tabpanel" role="tabpanel" aria-labelledby={`audit-tab-${filter}`}>
          {visible.length === 0 ? (
            <div className="py-12 text-center text-[14px] text-[var(--color-ink-muted)] border-b border-[var(--color-rule)]">
              Nothing to show in this group.
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-rule)] border-b border-[var(--color-rule-strong)]">
              {visible.map((item) => {
                const isOpen = expandedIds.has(item.id)
                const Icon =
                  item.category === 'verification'
                    ? AlertTriangle
                    : item.category === 'resolved'
                      ? CheckCircle2
                      : item.category === 'gaps'
                        ? Clock
                        : FileWarning

                const accent =
                  item.category === 'verification'
                    ? 'text-[var(--color-amber)]'
                    : item.category === 'resolved'
                      ? 'text-[var(--color-profit)]'
                      : item.category === 'issues'
                        ? 'text-[var(--color-loss)]'
                        : 'text-[var(--color-ink-muted)]'

                return (
                  <article key={item.id} className={isOpen ? 'bg-[var(--color-canvas)]/70' : ''}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`audit-detail-${item.id}`}
                      onClick={() => toggleExpanded(item.id)}
                      className="w-full text-left py-4 px-2 sm:px-3 flex items-start sm:items-center gap-3 sm:gap-4 hover:bg-[var(--color-canvas)]/55 surface-transition cursor-pointer"
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${accent}`}
                        aria-hidden="true"
                      />

                      <div className="min-w-0 flex-1 flex flex-col lg:flex-row lg:items-baseline gap-0.5 lg:gap-3">
                        <h3 className="text-[14.5px] font-medium text-[var(--color-ink)] leading-snug min-w-0 break-words">
                          {item.title}
                        </h3>
                        <p className="text-[13px] text-[var(--color-ink-faint)] leading-snug lg:truncate">
                          {item.summary}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`hidden md:inline text-[12px] font-medium whitespace-nowrap ${accent}`}
                        >
                          {item.label}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-[var(--color-ink-faint)] surface-transition shrink-0 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        id={`audit-detail-${item.id}`}
                        className="pb-5 pt-1 pl-9 pr-3 sm:pl-11 space-y-2.5 animate-folio-reveal min-w-0"
                      >
                        <p className="text-[14px] leading-[1.64] text-[var(--color-ink-muted)] max-w-[68ch] break-words">
                          {item.description}
                        </p>
                        {item.detail && (
                          <p className="text-[12px] font-mono text-[var(--color-ink-faint)] leading-relaxed tabular-nums break-words">
                            {item.detail}
                          </p>
                        )}
                        {item.sources.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[12px] text-[var(--color-ink-faint)]">
                            <span>Original filing:</span>
                            <SourceLinks sources={item.sources} onInspect={onInspectSource} />
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>

        {insights.unplaced.length > 0 && (
          <div className="mt-6 text-[13.5px] text-[var(--color-ink-muted)] flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="font-medium text-[var(--color-ink)]">
              Undated filings ({insights.unplaced.length}):
            </span>
            <span>These records could not be matched to a specific financial year.</span>
            <SourceLinks
              sources={insights.unplaced.map((record) => record.source)}
              onInspect={onInspectSource}
            />
          </div>
        )}
      </div>
    </section>
  )
}
