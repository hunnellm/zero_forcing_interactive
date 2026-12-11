/* global BigInt */
import { COMPUTE_STATUS } from '../lib/forcing-analysis-shared'

export const formatElapsed = elapsedMs => `${(elapsedMs / 1000).toFixed(1)}s`

// Errors from the advanced (loop) analysis come from src/lib/api.js; a
// worker-reported failure carries its code in `cause.code`.
export const formatLoopAnalysisError = error => {
  const message = error?.message || 'Unable to compute the requested value.'
  const code = error?.cause?.code
  return code && code !== 'error' ? `${ message } (${ code })` : message
}

const formatParamValue = value => (Array.isArray(value) ? `{${ value.join(', ') }}` : `${ value }`)

// "Transmission (α = 0.5, β = 0.5)", "Zero forcing", ...
export const formatVariantSummary = (variant, params = {}) => {
  const shown = variant.params
    .filter(param => param.kind !== 'vertices')
    .map(param => `${ param.label } = ${ formatParamValue(params[param.key] ?? param.default) }`)
  return shown.length > 0 ? `${ variant.label } (${ shown.join(', ') })` : variant.label
}

// Counts can be BigInt strings (the order of the automorphism group).
export const formatCount = value => (
  typeof value === 'string' && /^\d+$/.test(value)
    ? BigInt(value).toLocaleString('en-US')
    : Number(value).toLocaleString('en-US')
)

// Progress of the minimum-set search: { size, checked, total, found }.
export const describeSearchProgress = progress => {
  if (!progress) return null
  const fraction = progress.total > 0 ? Math.min(1, progress.checked / progress.total) : 0
  return {
    percent: Math.round(fraction * 100),
    text: `Checking sets of size ${ progress.size }: ${ formatCount(progress.checked) } of ${ formatCount(progress.total) }`
      + (progress.found > 0 ? `, ${ formatCount(progress.found) } found so far` : ''),
  }
}

export const createAnalysisHeaderMeta = ({ status, stale, elapsedMs = 0 }) => {
  const statusChip = {
    label: 'Idle',
    color: 'default',
  }

  if (status === COMPUTE_STATUS.RUNNING) {
    statusChip.label = 'Running'
    statusChip.color = 'info'
  } else if (status === COMPUTE_STATUS.SUCCESS) {
    statusChip.label = 'Success'
    statusChip.color = 'success'
  } else if (status === COMPUTE_STATUS.ERROR) {
    statusChip.label = 'Error'
    statusChip.color = 'error'
  } else if (status === COMPUTE_STATUS.CANCELLED) {
    statusChip.label = 'Cancelled'
    statusChip.color = 'warning'
  }

  return {
    statusChip,
    showProgress: status === COMPUTE_STATUS.RUNNING,
    showCancel: status === COMPUTE_STATUS.RUNNING,
    showStale: Boolean(stale),
    elapsedLabel: elapsedMs > 0 ? formatElapsed(elapsedMs) : null,
  }
}
