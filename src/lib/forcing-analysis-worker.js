import { computeFortsResult, computeMaximumNullityResult, computeVariantResult } from './forcing-analysis'

// Protocol:
//   main -> worker: { operation: 'variant' | 'forts' | 'maximum-nullity', payload }
//   worker -> main: { status: 'success', result } | { status: 'error', error }
// For 'variant' with payload.reportProgress, the worker also posts
//   { status: 'progress', progress: { size, checked, total, found } }
// before the final message. Cancel by terminating the worker.
self.addEventListener('message', event => {
  const { operation, payload } = event.data || {}

  try {
    let result
    if (operation === 'variant') {
      const onProgress = payload?.reportProgress
        ? progress => self.postMessage({ status: 'progress', progress })
        : undefined
      result = computeVariantResult({ ...payload, onProgress })
    } else if (operation === 'forts') {
      result = computeFortsResult(payload)
    } else if (operation === 'maximum-nullity') {
      result = computeMaximumNullityResult(payload)
    } else {
      throw new Error(`Unknown operation: ${ operation }`)
    }

    self.postMessage({
      status: 'success',
      result,
    })
  } catch (error) {
    self.postMessage({
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown computation failure',
    })
  }
})
