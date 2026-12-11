const assert = require('assert')
const fs = require('fs')
const path = require('path')
const babel = require('@babel/core')

const moduleCache = new Map()

const loadModule = modulePath => {
  const resolved = path.resolve(__dirname, modulePath)
  if (moduleCache.has(resolved)) {
    return moduleCache.get(resolved)
  }

  const sourceCode = fs.readFileSync(resolved, 'utf8')
  const transformedCode = babel.transformSync(sourceCode, {
    presets: [
      ['@babel/preset-env', { modules: 'commonjs' }],
      ['@babel/preset-react', { runtime: 'automatic' }],
    ],
    babelrc: false,
    configFile: false,
    sourceType: 'module',
    filename: resolved,
  }).code

  const moduleObject = { exports: {} }
  moduleCache.set(resolved, moduleObject.exports)

  const localRequire = request => {
    if (!request.startsWith('.')) {
      return require(request)
    }

    const absoluteRequest = path.resolve(path.dirname(resolved), request)
    const requestPath = path.extname(request)
      ? request
      : (fs.existsSync(`${absoluteRequest}.js`) ? `${request}.js` : path.join(request, 'index.js'))
    return loadModule(path.relative(__dirname, path.resolve(path.dirname(resolved), requestPath)))
  }

  new Function('require', 'module', 'exports', transformedCode)(localRequire, moduleObject, moduleObject.exports)
  moduleCache.set(resolved, moduleObject.exports)
  return moduleObject.exports
}

const panel = loadModule('./computation-panel-shared.js')
const shared = loadModule('../lib/forcing-analysis-shared.js')

const running = panel.createAnalysisHeaderMeta({
  status: shared.COMPUTE_STATUS.RUNNING,
  stale: true,
  elapsedMs: 1250,
})

assert.strictEqual(running.statusChip.label, 'Running', 'Running computations should surface a running chip in compact headers')
assert.strictEqual(running.showCancel, true, 'Running computations should keep the cancel action in the compact header')
assert.strictEqual(running.showProgress, true, 'Running computations should keep progress feedback in the compact header')
assert.strictEqual(running.showStale, true, 'Stale results should remain visible in compact headers')
assert.strictEqual(running.elapsedLabel, '1.3s', 'Elapsed runtime should remain visible in compact headers')

const cancelled = panel.createAnalysisHeaderMeta({
  status: shared.COMPUTE_STATUS.CANCELLED,
  stale: false,
  elapsedMs: 250,
})

assert.strictEqual(cancelled.statusChip.label, 'Cancelled', 'Cancelled computations should retain a cancelled chip in compact headers')
assert.strictEqual(cancelled.showCancel, false, 'Cancelled computations should not continue to show the cancel action')
assert.strictEqual(cancelled.elapsedLabel, '0.3s', 'Cancelled computations should still show the elapsed runtime when available')

const success = panel.createAnalysisHeaderMeta({
  status: shared.COMPUTE_STATUS.SUCCESS,
  stale: false,
  elapsedMs: 2000,
})

assert.strictEqual(success.statusChip.label, 'Success', 'Successful computations should surface a success chip in compact headers')
assert.strictEqual(success.elapsedLabel, '2.0s', 'Successful computations should continue to show the elapsed runtime')

// --- formatLoopAnalysisError ---
assert.strictEqual(
  panel.formatLoopAnalysisError({ message: 'unknown op', cause: { code: 'protocol' } }),
  'unknown op (protocol)',
  'Worker error codes other than the generic one should be shown',
)
assert.strictEqual(
  panel.formatLoopAnalysisError({ message: 'This graph has too many vertices.', cause: { code: 'error' } }),
  'This graph has too many vertices.',
  'Generic errors should render as-is',
)
assert.strictEqual(panel.formatLoopAnalysisError(null), 'Unable to compute the requested value.')

// --- variant summaries and search progress ---
const variants = loadModule('../lib/engine/variants.js')
assert.strictEqual(panel.formatVariantSummary(variants.getVariant('standard'), {}), 'Zero forcing')
assert.strictEqual(
  panel.formatVariantSummary(variants.getVariant('transmission'), { alpha: 0.5, beta: 0.25 }),
  'Transmission (α = 0.5, β = 0.25)',
)
assert.strictEqual(
  panel.formatVariantSummary(variants.getVariant('looped'), { loopedVertices: [1, 2] }),
  'Looped zero forcing',
  'Loop configurations are shown on the graph, not in the summary',
)
assert.strictEqual(panel.describeSearchProgress(null), null)
assert.strictEqual(panel.formatCount('2432902008176640000'), '2,432,902,008,176,640,000', 'Large group orders keep every digit')
assert.strictEqual(panel.formatCount(1234), '1,234')
const progress = panel.describeSearchProgress({ size: 3, checked: 1500, total: 6000, found: 0 })
assert.strictEqual(progress.percent, 25)
assert.strictEqual(progress.text, 'Checking sets of size 3: 1,500 of 6,000')
assert.ok(panel.describeSearchProgress({ size: 3, checked: 10, total: 20, found: 2 }).text.endsWith('2 found so far'))

console.log('computation panel tests passed')
