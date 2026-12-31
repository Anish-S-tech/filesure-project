import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Check, Copy, Search, X } from 'lucide-react'
import type { FilingRecord, ProcessedDataset, RejectedRecord } from '../types/report'
import { formatMoney } from '../utils/format'
import { sourceLabel } from './sourceHelpers'

interface SourceInspectorProps {
  open: boolean
  dataset: ProcessedDataset
  selectedSourceIndex: number | null
  onSelectSource: (index: number) => void
  onClose: () => void
}

type InspectorTab = 'record' | 'raw' | 'all' | 'file'

type AnyRecord = FilingRecord | RejectedRecord

function statusLabelForRecord(record: AnyRecord, dataset: ProcessedDataset): string {
  if (record.kind === 'rejected') return 'Rejected (no usable fields)'
  for (const group of dataset.resolved.duplicates) {
    if (group.copies.some((copy) => copy.source.index === record.source.index)) {
      return `Duplicate copy of ${sourceLabel(group.kept.source)} (audit only)`
    }
    if (group.kept.source.index === record.source.index && group.copies.length > 0) {
      return 'Counted (has duplicate copy retained)'
    }
  }
  for (const resolution of [...dataset.resolved.accounts, ...dataset.resolved.annualReturns]) {
    if (resolution.versions.some((v) => v.source.index === record.source.index)) {
      if (resolution.status === 'conflict') return 'Conflicting version (not used)'
      if (resolution.status === 'revised') {
        return resolution.selected?.source.index === record.source.index
          ? 'Selected revision'
          : 'Superseded version (retained)'
      }
    }
  }
  return 'Included in analysis'
}

function normalizedRows(record: FilingRecord): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [
    { label: 'Kind', value: record.kind.replaceAll('-', ' ') },
    {
      label: 'Filing ID',
      value: record.id.status === 'valid' ? record.id.value : record.id.status,
    },
    {
      label: 'Form',
      value: record.form.status === 'valid' ? record.form.value : record.form.status,
    },
    {
      label: 'Filing date',
      value:
        record.filed.status === 'valid'
          ? `${record.filed.value.iso} (source: ${record.filed.value.sourceFormat})`
          : record.filed.status,
    },
    {
      label: 'Financial year',
      value:
        record.financialYear.status === 'valid'
          ? record.financialYear.value.label
          : record.financialYear.status === 'missing'
            ? 'Not stated (null)'
            : record.financialYear.status,
    },
  ]

  if (record.note.status === 'valid') {
    rows.push({ label: 'Note', value: record.note.value })
  }

  switch (record.kind) {
    case 'accounts':
      rows.push({
        label: 'Reported unit',
        value: record.unit.status === 'valid' ? record.unit.value : record.unit.status,
      })
      rows.push({
        label: 'Revenue',
        value:
          record.revenue.status === 'valid'
            ? `${formatMoney(record.revenue.value.paise)} (${record.revenue.value.reportedAmount} ${record.revenue.value.unit})`
            : record.revenue.status,
      })
      rows.push({
        label: 'Profit / loss',
        value:
          record.profit.status === 'valid'
            ? `${formatMoney(record.profit.value.paise)} (${record.profit.value.reportedAmount} ${record.profit.value.unit})`
            : record.profit.status,
      })
      break
    case 'annual-return':
      rows.push({
        label: 'Shareholders',
        value:
          record.shareholders.status === 'valid'
            ? String(record.shareholders.value)
            : record.shareholders.status,
      })
      break
    case 'incorporation':
      rows.push({
        label: 'Capital',
        value:
          record.capital.status === 'valid'
            ? formatMoney(record.capital.value.paise)
            : record.capital.status,
      })
      if (record.directors.status === 'valid') {
        const names = record.directors.value
          .map((d) => (d.status === 'valid' ? d.value : `[${d.status}]`))
          .join(', ')
        rows.push({ label: 'Directors', value: names })
      }
      break
    case 'share-allotment':
      rows.push({
        label: 'Shares',
        value:
          record.shares.status === 'valid' ? String(record.shares.value) : record.shares.status,
      })
      rows.push({
        label: 'Amount raised',
        value:
          record.raised.status === 'valid'
            ? formatMoney(record.raised.value.paise)
            : record.raised.status,
      })
      break
    case 'loan-registered':
    case 'loan-repaid':
      rows.push({
        label: 'Lender',
        value: record.lender.status === 'valid' ? record.lender.value : record.lender.status,
      })
      rows.push({
        label: 'Amount',
        value:
          record.amount.status === 'valid'
            ? formatMoney(record.amount.value.paise)
            : record.amount.status,
      })
      break
    case 'director-joined':
    case 'director-left':
      rows.push({
        label: 'Director',
        value: record.name.status === 'valid' ? record.name.value : record.name.status,
      })
      break
    case 'unknown':
      break
  }

  return rows
}

function safePrettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function SourceInspector(props: SourceInspectorProps) {
  if (!props.open) return null
  return (
    <SourceInspectorPanel
      key={props.selectedSourceIndex === null ? 'all' : `rec-${props.selectedSourceIndex}`}
      {...props}
    />
  )
}

function SourceInspectorPanel({
  dataset,
  selectedSourceIndex,
  onSelectSource,
  onClose,
}: Omit<SourceInspectorProps, 'open'>) {
  const [tab, setTab] = useState<InspectorTab>(selectedSourceIndex !== null ? 'record' : 'all')
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState(false)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const dialogPanelRef = useRef<HTMLDivElement>(null)
  const copyTimerRef = useRef<number | null>(null)
  const tabRefs = useRef<Partial<Record<InspectorTab, HTMLButtonElement | null>>>({})

  const allRecords = useMemo<AnyRecord[]>(
    () => [...dataset.records, ...dataset.rejected].sort((a, b) => a.source.index - b.source.index),
    [dataset],
  )

  const currentRecord =
    allRecords.find((record) => record.source.index === selectedSourceIndex) ??
    allRecords[0] ??
    null

  useEffect(() => {
    closeButtonRef.current?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const panel = dialogPanelRef.current
      if (!panel) return
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true')
      if (focusable.length === 0) return
      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [onClose])

  const filteredRecords = allRecords.filter((record) => {
    if (!query.trim()) return true
    const q = query.trim().toLowerCase()
    const id = record.source.id?.toLowerCase() ?? ''
    const form =
      record.kind !== 'rejected' && record.form.status === 'valid'
        ? record.form.value.toLowerCase()
        : record.kind
    const fy =
      record.kind !== 'rejected' && record.financialYear.status === 'valid'
        ? record.financialYear.value.label.toLowerCase()
        : ''
    return id.includes(q) || form.includes(q) || fy.includes(q)
  })

  const handleCopyFile = async () => {
    try {
      await navigator.clipboard.writeText(dataset.rawText)
      setCopied(true)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const tabItems: { id: InspectorTab; label: string }[] = [
    { id: 'record', label: 'Summary' },
    { id: 'raw', label: 'Raw record' },
    { id: 'all', label: `All filings (${allRecords.length})` },
    { id: 'file', label: 'Full file' },
  ]

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const idx = tabItems.findIndex((item) => item.id === tab)
    if (idx === -1) return
    let nextIdx = -1
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabItems.length
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabItems.length) % tabItems.length
    else if (event.key === 'Home') nextIdx = 0
    else if (event.key === 'End') nextIdx = tabItems.length - 1
    if (nextIdx === -1) return
    event.preventDefault()
    const nextTab = tabItems[nextIdx]!.id
    setTab(nextTab)
    tabRefs.current[nextTab]?.focus()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-title"
    >
      <button
        type="button"
        aria-label="Close source inspector"
        onClick={onClose}
        className="absolute inset-0 bg-[var(--color-carbon)]/50 animate-scrim-fade cursor-pointer"
      />

      <div
        ref={dialogPanelRef}
        className="relative z-10 w-full max-w-[560px] h-full bg-[var(--color-canvas)] border-l border-[var(--color-carbon)] flex flex-col animate-drawer-slide"
      >
        {/* Matte carbon header bar matching the Financial Observatory */}
        <div className="px-4 sm:px-6 py-4 bg-[var(--color-carbon)] text-white flex items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2
              id="inspector-title"
              className="font-editorial text-[21px] font-medium text-white leading-tight truncate"
            >
              Original filing
            </h2>
            {currentRecord && (
              <p className="text-[12px] font-mono text-[var(--color-carbon-muted)] mt-0.5 tabular-nums">
                {sourceLabel(currentRecord.source)} · position #{currentRecord.source.index + 1} of{' '}
                {allRecords.length}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-2 text-[var(--color-carbon-muted)] hover:text-white surface-transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Underline tabs */}
        <div
          role="tablist"
          aria-label="Inspector views"
          onKeyDown={handleTabKeyDown}
          className="px-4 sm:px-6 pt-3 border-b border-[var(--color-rule)] bg-[var(--color-sheet)] flex items-center gap-5 sm:gap-6 text-[13px] font-medium overflow-x-auto no-scrollbar"
        >
          {tabItems.map((item) => (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el
              }}
              id={`inspector-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`inspector-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              className={`pb-2.5 border-b-[1.5px] whitespace-nowrap shrink-0 surface-transition cursor-pointer ${
                tab === item.id
                  ? 'border-[var(--color-brand)] text-[var(--color-ink)]'
                  : 'border-transparent text-[var(--color-ink-faint)] hover:text-[var(--color-ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scrollable body */}
        <div
          id={`inspector-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`inspector-tab-${tab}`}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 min-w-0"
        >
          {(tab === 'record' || tab === 'raw') && !currentRecord && (
            <p className="py-10 text-center text-[13.5px] text-[var(--color-ink-faint)]">
              No filings were supplied in this file.
            </p>
          )}
          {tab === 'record' && currentRecord && (
            <>
              <div className="pb-4 border-b border-[var(--color-rule-strong)]">
                <p className="text-[11.5px] text-[var(--color-ink-faint)] mb-1">
                  Resolution status
                </p>
                <p className="text-[14px] font-medium text-[var(--color-ink)]">
                  {statusLabelForRecord(currentRecord, dataset)}
                </p>
              </div>

              {currentRecord.kind !== 'rejected' ? (
                <dl className="divide-y divide-[var(--color-rule)] border-b border-[var(--color-rule-strong)]">
                  {normalizedRows(currentRecord).map((row) => (
                    <div
                      key={row.label}
                      className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-3 text-[13px] items-baseline"
                    >
                      <dt className="text-[var(--color-ink-faint)]">{row.label}</dt>
                      <dd className="sm:col-span-2 font-mono text-[12.5px] text-[var(--color-ink)] break-words tabular-nums">
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-[13.5px] text-[var(--color-loss)]">
                  This record had no usable fields and was kept strictly for audit.
                </p>
              )}

              {currentRecord.kind !== 'rejected' && currentRecord.exclusions.length > 0 && (
                <div className="bg-[var(--color-amber-wash)]/75 border border-[var(--color-amber-bright)]/35 p-4 space-y-1.5">
                  <p className="text-[12.5px] font-medium text-[var(--color-amber)]">
                    Analysis exclusions
                  </p>
                  <ul className="text-[12.5px] text-[var(--color-ink-muted)] space-y-1">
                    {currentRecord.exclusions.map((ex, i) => (
                      <li key={i}>
                        Excluded from <span className="font-mono">{ex.scope}</span> (field:{' '}
                        <span className="font-mono">{ex.path}</span>)
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {currentRecord.issues.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[12.5px] font-medium text-[var(--color-ink)]">
                    Record issues
                  </h3>
                  <ul className="divide-y divide-[var(--color-rule)] border-y border-[var(--color-rule)]">
                    {currentRecord.issues.map((issue, idx) => (
                      <li key={idx} className="py-3 text-[12.5px] text-[var(--color-ink-muted)]">
                        <span className="font-mono text-[var(--color-amber)] mr-2">
                          {issue.path ?? 'record'}
                        </span>
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {tab === 'raw' && currentRecord && (
            <div className="space-y-2.5">
              <p className="text-[12.5px] text-[var(--color-ink-muted)]">
                Exact unmodified JSON from original array position #{currentRecord.source.index + 1}
                .
              </p>
              <pre className="bg-[var(--color-sheet)] border border-[var(--color-rule)] p-4 text-[12.5px] font-mono text-[var(--color-ink)] overflow-x-auto leading-relaxed">
                {safePrettyJson(currentRecord.raw)}
              </pre>
            </div>
          )}

          {tab === 'all' && (
            <div className="space-y-3">
              <label className="relative block">
                <span className="sr-only">Filter filings</span>
                <Search
                  className="w-4 h-4 text-[var(--color-ink-faint)] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by ID, form type, or financial year..."
                  className="w-full pl-9 pr-3 py-2 text-[13.5px] bg-[var(--color-sheet)] border border-[var(--color-rule-strong)] text-[var(--color-ink)] placeholder:text-[var(--color-ink-faint)] focus:outline-none focus:border-[var(--color-brand)]"
                />
              </label>

              <ul className="divide-y divide-[var(--color-rule)] border-y border-[var(--color-rule)] bg-[var(--color-sheet)]">
                {filteredRecords.map((record) => {
                  const isCurrent = record.source.index === currentRecord?.source.index
                  const formText =
                    record.kind !== 'rejected' && record.form.status === 'valid'
                      ? record.form.value
                      : 'Rejected record'
                  const fyText =
                    record.kind !== 'rejected' && record.financialYear.status === 'valid'
                      ? record.financialYear.value.label
                      : null

                  return (
                    <li key={record.source.index}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSource(record.source.index)
                          setTab('record')
                        }}
                        className={`w-full text-left py-3 px-3 flex items-center justify-between gap-3 surface-transition cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--color-brand-wash)]'
                            : 'hover:bg-[var(--color-canvas)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[13px]">
                            <span className="font-mono font-medium text-[var(--color-brand-strong)] tabular-nums">
                              {sourceLabel(record.source)}
                            </span>
                            <span className="text-[var(--color-ink)] truncate">{formText}</span>
                          </div>
                          <p className="text-[11.5px] text-[var(--color-ink-faint)] mt-0.5 truncate">
                            #{record.source.index + 1}
                            {fyText ? ` · ${fyText}` : ''} · {statusLabelForRecord(record, dataset)}
                          </p>
                        </div>
                      </button>
                    </li>
                  )
                })}
                {filteredRecords.length === 0 && (
                  <li className="py-8 text-center text-[13px] text-[var(--color-ink-faint)]">
                    No matching filings found.
                  </li>
                )}
              </ul>
            </div>
          )}

          {tab === 'file' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] text-[var(--color-ink-muted)]">
                  Complete untouched source file (filings.json).
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyFile()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border border-[var(--color-rule-strong)] bg-[var(--color-sheet)] hover:border-[var(--color-ink)] surface-transition cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check
                        className="w-3.5 h-3.5 text-[var(--color-profit)]"
                        aria-hidden="true"
                      />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="bg-[var(--color-sheet)] border border-[var(--color-rule)] p-4 text-[12px] font-mono text-[var(--color-ink)] overflow-x-auto leading-relaxed">
                {dataset.rawText}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
