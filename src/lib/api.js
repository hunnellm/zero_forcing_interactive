/**
 * api.js - client for looped forcing / maximum looped forcing / loop fort
 * and blocking-set analysis. These computations run in the browser, off the
 * main thread in a Web Worker (see src/workers/forcing.worker.js and
 * src/lib/forcing/compute-core.js).
 *
 * This module deliberately never references `import.meta` or constructs a
 * `Worker` directly (both would break the plain-Node test harness used by
 * api.test.js, which loads and evaluates this file's transpiled source
 * outside of webpack). Instead, `registerForcingWorkerFactory` lets the
 * actual UI entry point (src/components/graph/context.js) inject a factory
 * that knows how to construct the worker via webpack's native
 * `new Worker(new URL(..., import.meta.url))` syntax.
 */

export const FORCING_ENDPOINTS = Object.freeze({
  LOOPED: 'looped',
  MAXIMUM_LOOPED: 'maximum-looped',
  FORTS: 'forts',
  BLOCKING_SETS: 'blocking-sets',
})

export class ForcingApiError extends Error {
  constructor(message, { cause } = {}) {
    super(message)
    this.name = 'ForcingApiError'
    if (cause) this.cause = cause
  }
}

export const isCancelledError = error => error?.name === 'AbortError'

// Validates that `adjacencyMatrix` is a square array-of-arrays before it is
// handed off to the worker. Failing fast here means malformed input (e.g.
// undefined/null, a jagged array, or a non-square matrix) is reported
// clearly instead of surfacing as an opaque worker failure.
//
// Rows may be plain arrays or typed arrays (ml-matrix stores each row of
// `Matrix#data` as a Float64Array). Typed rows are copied into plain arrays.
const isArrayLikeRow = row => Array.isArray(row) || ArrayBuffer.isView(row)

const normalizeAdjacencyMatrix = adjacencyMatrix => {
  if (!Array.isArray(adjacencyMatrix)) {
    throw new ForcingApiError('Invalid graph: adjacencyMatrix must be an array of rows.')
  }
  const n = adjacencyMatrix.length
  for (let i = 0; i < n; i++) {
    const row = adjacencyMatrix[i]
    if (!isArrayLikeRow(row) || row.length !== n) {
      throw new ForcingApiError('Invalid graph: adjacencyMatrix must be square (n x n).')
    }
  }
  return adjacencyMatrix.every(Array.isArray)
    ? adjacencyMatrix
    : adjacencyMatrix.map(row => Array.from(row))
}

const makeAbortError = () => {
  const error = new Error('Aborted')
  error.name = 'AbortError'
  return error
}

let workerFactory = null
let sharedWorker = null
let workerUnavailable = false
let requestCounter = 0

/**
 * Registers a factory used to lazily construct (and reuse) the shared
 * forcing Web Worker. Called once from src/components/graph/context.js,
 * which is the only place allowed to reference `Worker`/`import.meta` (see
 * the module docstring above for why).
 */
export const registerForcingWorkerFactory = factory => {
  workerFactory = factory || null
  workerUnavailable = false
  if (sharedWorker) {
    sharedWorker.terminate()
    sharedWorker = null
  }
}

const getSharedWorker = () => {
  if (workerUnavailable || typeof workerFactory !== 'function') return null
  if (sharedWorker) return sharedWorker

  try {
    sharedWorker = workerFactory()
  } catch (error) {
    workerUnavailable = true
    sharedWorker = null
  }
  return sharedWorker
}

// Runs `op` in the shared worker, resolving with the worker's `result`
// payload. Rejects with an AbortError if `signal` fires or the worker
// reports the request as cancelled, and with a ForcingApiError otherwise.
const runViaWorker = (op, payload, { signal } = {}) => new Promise((resolve, reject) => {
  const worker = getSharedWorker()
  if (!worker) {
    reject(new ForcingApiError('This browser can’t run the analysis in the background (Web Workers are unavailable).'))
    return
  }

  if (signal?.aborted) {
    reject(makeAbortError())
    return
  }

  const id = `forcing-${ ++requestCounter }`
  let settled = false

  const cleanup = () => {
    worker.removeEventListener('message', onMessage)
    worker.removeEventListener('error', onError)
    if (signal) signal.removeEventListener('abort', onAbort)
  }

  const onMessage = event => {
    const data = event.data || {}
    if (data.id !== id || settled) return
    settled = true
    cleanup()

    if (data.ok) {
      resolve(data.result)
      return
    }

    const { code, message } = data.error || {}
    if (code === 'cancelled') {
      reject(makeAbortError())
    } else {
      reject(new ForcingApiError(message || 'In-browser computation failed.', { cause: { code } }))
    }
  }

  const onError = () => {
    if (settled) return
    settled = true
    cleanup()
    // A script/runtime error in the worker itself (not a reported
    // computation failure) - start a fresh worker for the next request.
    if (sharedWorker === worker) {
      worker.terminate()
      sharedWorker = null
    }
    reject(new ForcingApiError('The analysis worker stopped unexpectedly.'))
  }

  const onAbort = () => {
    if (settled) return
    settled = true
    worker.postMessage({ id, type: 'cancel' })
    cleanup()
    reject(makeAbortError())
  }

  worker.addEventListener('message', onMessage)
  worker.addEventListener('error', onError)
  if (signal) signal.addEventListener('abort', onAbort)

  // No time limit: these searches are exponential and the UI offers Cancel.
  worker.postMessage({ id, op, payload, timeoutMs: null })
})

const runForcing = async (endpoint, { adjacencyMatrix, loopedVertices, signal }) => {
  const matrix = normalizeAdjacencyMatrix(adjacencyMatrix)
  const body = { adjacencyMatrix: matrix, loopedVertices: [...(loopedVertices || [])].sort((a, b) => a - b) }
  const startedAt = Date.now()
  const result = await runViaWorker(endpoint, body, { signal })
  return { result, meta: { elapsedMs: Date.now() - startedAt, vertexCount: matrix.length } }
}

export const computeLoopedForcing = ({ adjacencyMatrix, loopedVertices, signal }) => (
  runForcing(FORCING_ENDPOINTS.LOOPED, { adjacencyMatrix, loopedVertices, signal })
)

export const computeMaximumLoopedForcing = ({ adjacencyMatrix, signal }) => (
  runForcing(FORCING_ENDPOINTS.MAXIMUM_LOOPED, { adjacencyMatrix, loopedVertices: [], signal })
)

export const computeLoopForts = ({ adjacencyMatrix, loopedVertices, signal }) => (
  runForcing(FORCING_ENDPOINTS.FORTS, { adjacencyMatrix, loopedVertices, signal })
)

export const computeLoopBlockingSets = ({ adjacencyMatrix, loopedVertices, signal }) => (
  runForcing(FORCING_ENDPOINTS.BLOCKING_SETS, { adjacencyMatrix, loopedVertices, signal })
)
