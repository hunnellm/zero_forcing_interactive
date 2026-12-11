import { useCallback, useEffect, useRef, useState } from 'react'
import { COMPUTE_STATUS, createOperationState } from '../../lib/forcing-analysis-shared'

const createAnalysisWorker = () => new Worker(new URL('../../lib/forcing-analysis-worker.js', import.meta.url))

// Results can hold up to 100,000 sets, so only the most recent few are kept.
const MAX_CACHED_RESULTS = 8

/**
 * One on-demand computation in src/lib/forcing-analysis-worker.js: run it,
 * follow its progress, cancel it (by terminating the worker) and reuse
 * cached results.
 */
export const useAnalysisWorker = fallbackError => {
  const [state, setState] = useState(createOperationState)
  const workerRef = useRef(null)
  const timerRef = useRef(null)
  const cacheRef = useRef(new Map())

  const stop = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate()
      workerRef.current = null
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const cancel = useCallback(() => {
    stop()
    setState(prev => ({ ...prev, status: COMPUTE_STATUS.CANCELLED, progress: null }))
  }, [stop])

  const run = useCallback((operation, payload, key) => {
    stop()

    const cached = cacheRef.current.get(key)
    if (cached) {
      setState({ ...createOperationState(), status: COMPUTE_STATUS.SUCCESS, result: cached, resultKey: key })
      return
    }

    const worker = createAnalysisWorker()
    const startedAt = Date.now()
    workerRef.current = worker

    setState(prev => ({ ...prev, status: COMPUTE_STATUS.RUNNING, error: null, elapsedMs: 0, progress: null }))

    timerRef.current = window.setInterval(() => {
      setState(prev => (
        prev.status === COMPUTE_STATUS.RUNNING ? { ...prev, elapsedMs: Date.now() - startedAt } : prev
      ))
    }, 100)

    worker.addEventListener('message', event => {
      if (workerRef.current !== worker) return
      const data = event.data || {}

      if (data.status === 'progress') {
        setState(prev => ({ ...prev, progress: data.progress }))
        return
      }

      stop()
      const elapsedMs = Date.now() - startedAt

      if (data.status === 'success') {
        cacheRef.current.set(key, data.result)
        if (cacheRef.current.size > MAX_CACHED_RESULTS) {
          cacheRef.current.delete(cacheRef.current.keys().next().value)
        }
        setState({ ...createOperationState(), status: COMPUTE_STATUS.SUCCESS, result: data.result, resultKey: key, elapsedMs })
        return
      }

      setState(prev => ({
        ...prev,
        status: COMPUTE_STATUS.ERROR,
        error: data.error || fallbackError,
        elapsedMs,
        progress: null,
      }))
    })

    worker.addEventListener('error', () => {
      if (workerRef.current !== worker) return
      stop()
      setState(prev => ({ ...prev, status: COMPUTE_STATUS.ERROR, error: fallbackError, progress: null }))
    })

    worker.postMessage({ operation, payload })
  }, [fallbackError, stop])

  useEffect(() => stop, [stop])

  return { state, run, cancel }
}
