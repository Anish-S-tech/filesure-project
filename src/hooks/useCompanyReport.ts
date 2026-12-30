import { useCallback, useEffect, useState } from 'react'
import { processFilings } from '../data/processFilings'
import { deriveInsights } from '../insights/deriveInsights'
import type { Insights, ProcessedDataset, UnreadableDataset } from '../types/report'

export type CompanyReportState =
  | { status: 'loading' }
  | { status: 'fetch-error'; message: string; retry: () => void }
  | { status: 'unreadable'; dataset: UnreadableDataset; retry: () => void }
  | {
      status: 'empty' | 'no-usable-records' | 'ready'
      dataset: ProcessedDataset
      insights: Insights
      retry: () => void
    }

const buildFilingsUrl = () => {
  const base = import.meta.env.BASE_URL
  return `${base.endsWith('/') ? base : `${base}/`}filings.json`
}

type InternalState =
  | { status: 'loading' }
  | { status: 'fetch-error'; message: string }
  | { status: 'unreadable'; dataset: UnreadableDataset }
  | {
      status: 'empty' | 'no-usable-records' | 'ready'
      dataset: ProcessedDataset
      insights: Insights
    }

export function useCompanyReport(): CompanyReportState {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<InternalState>({ status: 'loading' })

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((count) => count + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        const response = await fetch(buildFilingsUrl(), { signal: controller.signal })
        if (!response.ok) {
          throw new Error(`Could not load filings.json (HTTP ${response.status}).`)
        }
        const rawText = await response.text()
        if (controller.signal.aborted) return

        const processed = processFilings(rawText)
        if (!('records' in processed)) {
          setState({ status: 'unreadable', dataset: processed })
          return
        }

        const insights = deriveInsights(processed)
        setState({ status: processed.status, dataset: processed, insights })
      } catch (error) {
        if (controller.signal.aborted) return
        const message =
          error instanceof Error
            ? error.message
            : 'An unexpected error occurred while loading the filings file.'
        setState({ status: 'fetch-error', message })
      }
    }

    void load()
    return () => {
      controller.abort()
    }
  }, [attempt])

  if (state.status === 'loading') return state
  return { ...state, retry }
}
