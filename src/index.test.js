const assert = require('assert')
const fs = require('fs')
const path = require('path')

// Regression test for the "blank page on load" bug: src/lib/api.js (and other
// modules) use async/await, which @babel/preset-env transpiles down to
// generator functions that need the `regeneratorRuntime` global at runtime.
// Without importing the polyfill, the whole bundle throws
// "regeneratorRuntime is not defined" before React ever mounts, so this
// import must remain the first statement in the entry point.
const sourceCode = fs.readFileSync(path.resolve(__dirname, './index.js'), 'utf8')
const firstImportLine = sourceCode.split('\n').find(line => line.trim().length > 0 && !line.trim().startsWith('//'))

assert.strictEqual(
  firstImportLine.trim(),
  "import 'regenerator-runtime/runtime'",
  'src/index.js must import the regenerator-runtime polyfill before any other module so async/await used elsewhere in the app does not crash the bundle on load',
)

const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'))
assert.ok(
  packageJson.dependencies['regenerator-runtime'],
  'regenerator-runtime must be an explicit dependency (not just a transitive one) since src/index.js imports it directly',
)

// Web Workers are separate bundles with their own globals, so the polyfill in
// src/index.js doesn't reach them. forcing.worker.js runs compute-core.js,
// which uses async functions and generators, so it needs its own import
// before any other module (without it the worker threw on load).
const workerSource = fs.readFileSync(path.resolve(__dirname, './workers/forcing.worker.js'), 'utf8')
const firstWorkerImport = workerSource.split('\n').find(line => line.trim().startsWith('import '))
assert.strictEqual(
  firstWorkerImport.trim(),
  "import 'regenerator-runtime/runtime'",
  'src/workers/forcing.worker.js must import the regenerator-runtime polyfill before compute-core.js',
)

console.log('index entry point tests passed')
