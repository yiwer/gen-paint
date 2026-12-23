// Run with node conformance/bench.mjs. Only the JSON report goes to stdout.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { arch, cpus, release, type } from 'node:os'
import { fileURLToPath } from 'node:url'
import { prepare, encodeSVG } from 'gen-paint'

const cases = ['book', 'mural', 'tickets', 'folio', 'magazine', 'volume', 'festival', 'atlas', 'catalog', 'report']
const warmups = 5
const samples = 30
const local = path => new URL('../' + path, import.meta.url)
const read = path => JSON.parse(readFileSync(local(path), 'utf8'))

function fingerprint(paths) {
  const hash = createHash('sha256')
  for (const path of paths) {
    const bytes = readFileSync(local(path))
    hash.update(path + '\0' + bytes.length + '\0').update(bytes)
  }
  return hash.digest('hex')
}

function timed(call) {
  const start = process.hrtime.bigint()
  const value = call()
  const ms = Number(process.hrtime.bigint() - start) / 1e6
  return { value, ms }
}

function measure(cold, call, check) {
  const times = []
  for (let i = 0; i < warmups + samples; i++) {
    const { value, ms } = timed(call)
    check(value)
    if (i >= warmups) times.push(ms)
  }
  times.sort((a, b) => a - b)
  const percentile = p => times[Math.ceil(p * times.length) - 1]
  return { cold: cold.ms, p50: percentile(0.5), p95: percentile(0.95) }
}

function countOps(ops) {
  return ops.reduce((n, op) => n + 1 + (op.ops ? countOps(op.ops) : 0), 0)
}

async function benchmark(name) {
  const inputs = ['design', 'data'].map(kind => 'examples/' + name + '.' + kind + '.json')
  const [source, data] = inputs.map(read)
  let build = () => prepare(source)
  if (source.resources) {
    const { preparePublication } = await import('gen-paint/publish')
    const files = { han:'fonts/han.ttf',song:'fonts/song.ttf',latin:'fonts/latin.ttf',arabic:'fonts/arabic.ttf',coast:'coast.jpg' }
    const bytes = Object.fromEntries(Object.entries(files).filter(([id])=>Object.hasOwn(source.resources,id)).map(([id,file])=>{
      inputs.push('examples/assets/'+file)
      return [id,readFileSync(local('examples/assets/'+file))]
    }))
    build = () => preparePublication(source,bytes)
  }
  const inputSha256 = fingerprint(inputs)
  const plan = timed(build)
  const compose = () => plan.value.compose(data)
  const result = timed(compose)
  const encode = () => encodeSVG(result.value.paint)
  const svg = timed(encode)

  // Keep immutable baselines. Verify each new plan through its public compose method.
  const expected = JSON.stringify(result.value)
  const expectedSVG = JSON.stringify(svg.value)
  function check(value, baseline, stage) {
    if (JSON.stringify(value) !== baseline) throw new Error(name + ': inconsistent ' + stage)
  }
  // Check newly prepared plans last so those extra compositions cannot warm up compose.
  const composeMs = measure(result, compose, r => check(r, expected, 'compose'))
  const encodeSVGMs = measure(svg, encode, pages => check(pages, expectedSVG, 'encodeSVG'))
  const prepareMs = measure(plan, build, p => check(p.compose(data), expected, 'prepare'))
  let evaluateViewsMs
  if (plan.value.evaluateViews) {
    const evaluate = () => plan.value.evaluateViews(data)
    const initial = timed(evaluate)
    const baseline = JSON.stringify(initial.value)
    evaluateViewsMs = measure(initial, evaluate, v => check(v, baseline, 'evaluateViews'))
  }
  check(result.value, expected, 'original composition')
  if (inputSha256 !== fingerprint(inputs)) throw new Error(name + ': inputs changed during benchmark')
  const pages = result.value.paint.pages
  return {
    name, inputSha256,
    pages: pages.length, operations: pages.reduce((n, page) => n + countOps(page.ops), 0),
    occurrences: result.value.trace.length,
    svgBytes: svg.value.reduce((n, page) => n + Buffer.byteLength(page), 0),
    prepareMs, composeMs, encodeSVGMs, ...(evaluateViewsMs && {evaluateViewsMs}), repeatable: true,
  }
}

if (process.argv[2] === '--case' && cases.includes(process.argv[3])) {
  console.log(JSON.stringify(await benchmark(process.argv[3])))
} else {
  const { name, version } = read('package.json')
  const modules = readdirSync(local('src/')).filter(f => f.endsWith('.mjs')).sort()
  const sdk = ['package.json', 'spec/lettering.json', 'src/vendor/type.mjs', 'src/vendor/harfbuzz.wasm', ...modules.map(f => 'src/' + f)]
  const cpu = cpus()
  const report = {
    startedAt: new Date().toISOString(),
    system: { os: type(), release: release(), arch: arch(), cpu: cpu[0]?.model, logicalCPUs: cpu.length },
    node: { version: process.version, v8: process.versions.v8, build: process.config.target_defaults.default_configuration },
    sdk: { name, version, sha256: fingerprint(sdk) },
    benchmarkSha256: fingerprint(['conformance/bench.mjs']),
    protocol: {
      cold: 'First prepare, compose and encodeSVG calls in order, fresh Node process per case. The separate evaluateViews probe runs after warm measurements.',
      warmups, samples, percentile: 'nearest rank', clock: 'hrtime.bigint', unit: 'ms',
      timing: 'Public SDK calls only. Excludes startup, module and WASM initialization, input I/O, JSON decoding and repeatability checks.',
      checks: 'Each new plan and reused plan produce identical Paint, facts and trace JSON. Same Paint produces identical SVG strings.',
    },
    cases: cases.map(key => JSON.parse(execFileSync(process.execPath,
      [fileURLToPath(import.meta.url), '--case', key], { encoding: 'utf8', windowsHide: true }))),
  }
  if (report.sdk.sha256 !== fingerprint(sdk)) throw new Error('SDK changed during benchmark')
  console.log(JSON.stringify(report, null, 2))
}
