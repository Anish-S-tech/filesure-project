import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, RotateCcw } from 'lucide-react'
import { CompanyJourney } from './components/CompanyJourney'
import { DataAudit } from './components/DataAudit'
import { ExecutiveBrief } from './components/ExecutiveBrief'
import { FinancialCharts } from './components/FinancialCharts'
import { Header } from './components/Header'
import { SourceInspector } from './components/SourceInspector'
import { useCompanyReport } from './hooks/useCompanyReport'
import type { Insights, TimelineYear } from './types/report'
import { formatCount } from './utils/format'

function defaultYearFromInsights(insights: Insights): number | null {
  if (insights.latest) return insights.latest.financialYear.startYear
  const years = insights.timeline.filter((entry): entry is TimelineYear => entry.kind === 'year')
  return years.at(-1)?.financialYear.startYear ?? null
}

function LoadingSkeleton() {
  return (
    <div
      className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10 pt-10 pb-20 space-y-10"
      role="status"
      aria-label="Loading company filings"
    >
      <div className="h-4 w-72 bg-[var(--color-surface)]" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-7 space-y-5">
          <div className="h-14 w-3/4 bg-[var(--color-surface)]" />
          <div className="h-5 w-full bg-[var(--color-surface)]" />
          <div className="h-5 w-5/6 bg-[var(--color-surface)]" />
        </div>
        <div className="lg:col-span-5 h-56 bg-[var(--color-surface)]" />
      </div>
      <div className="border-t-[1.5px] border-[var(--color-ink)] py-7 grid grid-cols-2 lg:grid-cols-4 gap-8">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="space-y-2.5">
            <div className="h-3 w-20 bg-[var(--color-surface)]" />
            <div className="h-9 w-32 bg-[var(--color-surface)]" />
            <div className="h-3 w-24 bg-[var(--color-surface)]" />
          </div>
        ))}
      </div>
    </div>
  )
}

function StatusMessage({
  title,
  description,
  detail,
  onRetry,
}: {
  title: string
  description: string
  detail?: string
  onRetry: () => void
}) {
  return (
    <section className="max-w-[640px] mx-auto px-4 sm:px-6 py-24 text-center">
      <AlertCircle className="w-7 h-7 text-[var(--color-loss)] mx-auto mb-5" aria-hidden="true" />
      <h2 className="font-editorial text-[32px] font-medium text-[var(--color-ink)]">{title}</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-[var(--color-ink-muted)]">
        {description}
      </p>
      {detail && (
        <p className="mt-4 font-mono text-[12px] text-[var(--color-ink-faint)] bg-[var(--color-sheet)] border border-[var(--color-rule)] p-3">
          {detail}
        </p>
      )}
      <button
        type="button"
        onClick={onRetry}
        className="mt-7 inline-flex items-center gap-2 px-5 py-2.5 text-[13.5px] font-medium bg-[var(--color-carbon)] text-white hover:bg-[var(--color-brand-strong)] surface-transition cursor-pointer"
      >
        <RotateCcw className="w-4 h-4" aria-hidden="true" />
        <span>Try again</span>
      </button>
    </section>
  )
}

export default function App() {
  const report = useCompanyReport()
  const [selectedYearOverride, setSelectedYearOverride] = useState<number | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [inspectedSourceIndex, setInspectedSourceIndex] = useState<number | null>(null)
  const lastTriggerRef = useRef<HTMLElement | null>(null)
  const wasInspectorOpenRef = useRef(false)

  useEffect(() => {
    const appName = 'FileSure'
    if (report.status === 'loading') {
      document.title = appName
    } else if (report.status === 'ready') {
      const companyName = report.insights.companyName?.trim()
      document.title = companyName ? `${companyName} — ${appName}` : `Company Filings — ${appName}`
    } else if (report.status === 'fetch-error' || report.status === 'unreadable') {
      document.title = `Unable to load filings — ${appName}`
    } else {
      document.title = `No usable filings — ${appName}`
    }
  }, [report])

  useEffect(() => {
    if (wasInspectorOpenRef.current && !inspectorOpen) {
      const trigger = lastTriggerRef.current
      lastTriggerRef.current = null
      if (trigger && trigger.isConnected) {
        trigger.focus()
      }
    }
    wasInspectorOpenRef.current = inspectorOpen
  }, [inspectorOpen])

  const captureTrigger = useCallback(() => {
    if (
      !wasInspectorOpenRef.current &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
    ) {
      lastTriggerRef.current = document.activeElement
    }
  }, [])

  const handleSelectYear = useCallback((startYear: number, scrollToJourney = false) => {
    setSelectedYearOverride(startYear)
    if (scrollToJourney) {
      document.getElementById('journey')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [])

  const handleInspectSource = useCallback(
    (sourceIndex: number) => {
      captureTrigger()
      setInspectedSourceIndex(sourceIndex)
      setInspectorOpen(true)
    },
    [captureTrigger],
  )

  const handleOpenAllSources = useCallback(() => {
    captureTrigger()
    setInspectedSourceIndex(null)
    setInspectorOpen(true)
  }, [captureTrigger])

  const handleCloseInspector = useCallback(() => {
    setInspectorOpen(false)
  }, [])

  const rawCount =
    report.status === 'ready' || report.status === 'empty' || report.status === 'no-usable-records'
      ? report.dataset.records.length + report.dataset.rejected.length
      : null

  const activeYear =
    report.status === 'ready'
      ? (selectedYearOverride ?? defaultYearFromInsights(report.insights))
      : null

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:bg-[var(--color-carbon)] focus:text-white focus:text-[13px]"
      >
        Skip to content
      </a>

      <Header onOpenSources={handleOpenAllSources} rawCount={rawCount} />

      <main id="main-content" className="flex-1">
        {report.status === 'loading' && <LoadingSkeleton />}

        {report.status === 'fetch-error' && (
          <StatusMessage
            title="Could not load the filings file"
            description="Please verify that filings.json is accessible and try again."
            detail={report.message}
            onRetry={report.retry}
          />
        )}

        {report.status === 'unreadable' && (
          <StatusMessage
            title={
              report.dataset.status === 'invalid-json'
                ? 'Filings file contains invalid JSON'
                : 'Filings file structure is unrecognized'
            }
            description={report.dataset.message}
            onRetry={report.retry}
          />
        )}

        {report.status === 'empty' && (
          <StatusMessage
            title="No filings supplied"
            description="The file loaded cleanly, but its filings list is empty."
            onRetry={report.retry}
          />
        )}

        {report.status === 'no-usable-records' && (
          <StatusMessage
            title="No usable records found"
            description={`${formatCount(report.dataset.rejected.length)} record(s) were supplied, but none contained usable fields. Open Filings to review them.`}
            onRetry={report.retry}
          />
        )}

        {report.status === 'ready' && (
          <>
            <ExecutiveBrief
              dataset={report.dataset}
              insights={report.insights}
              selectedYear={activeYear}
              onSelectYear={handleSelectYear}
              onInspectSource={handleInspectSource}
            />
            <FinancialCharts
              insights={report.insights}
              selectedYear={activeYear}
              onSelectYear={handleSelectYear}
              onInspectSource={handleInspectSource}
            />
            <CompanyJourney
              insights={report.insights}
              selectedYear={activeYear}
              onSelectYear={handleSelectYear}
              onInspectSource={handleInspectSource}
            />
            <DataAudit
              dataset={report.dataset}
              insights={report.insights}
              onInspectSource={handleInspectSource}
            />
          </>
        )}
      </main>

      <footer className="bg-[var(--color-carbon)] text-[var(--color-carbon-muted)] border-t border-[var(--color-carbon-rule)]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10 py-9 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[13px]">
          <div className="space-y-1">
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <strong className="font-editorial font-semibold text-[16px] tracking-[-0.02em]">
                <span className="text-white">File</span>
                <span className="text-[var(--color-brand-dark)]">Sure</span>
              </strong>
              <span aria-hidden="true" className="text-[var(--color-carbon-faint)]">
                ·
              </span>
              <span className="text-[var(--color-carbon-ink)]">Assessment prototype</span>
              <span aria-hidden="true" className="text-[var(--color-carbon-faint)]">
                ·
              </span>
              <span>
                {report.status === 'ready' && report.dataset.note.status === 'valid'
                  ? report.dataset.note.value
                  : 'Illustrative filings — company and every figure are fictional.'}
              </span>
            </p>
            <p className="text-[12px] text-[var(--color-carbon-faint)]">
              Independent prototype for evaluation; not affiliated with or endorsed by FileSure
              India Private Limited.
            </p>
          </div>

          {rawCount !== null && (
            <button
              type="button"
              onClick={handleOpenAllSources}
              className="text-[var(--color-brand-dark)] underline decoration-[var(--color-brand-dark)]/40 underline-offset-[3px] hover:text-white hover:decoration-white text-left sm:text-right cursor-pointer whitespace-nowrap shrink-0 surface-transition"
            >
              Inspect all {formatCount(rawCount)} original records
            </button>
          )}
        </div>
      </footer>

      {(report.status === 'ready' ||
        report.status === 'empty' ||
        report.status === 'no-usable-records') && (
        <SourceInspector
          open={inspectorOpen}
          dataset={report.dataset}
          selectedSourceIndex={inspectedSourceIndex}
          onSelectSource={handleInspectSource}
          onClose={handleCloseInspector}
        />
      )}
    </div>
  )
}
