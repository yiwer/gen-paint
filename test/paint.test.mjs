import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { encodeSVG, encodeSVGRange, validatePaint } from '../src/paint.mjs'

const page = (...ops) => ({ width: 42_007, height: 12_000, ops })
const document = (...ops) => ({ version: 'paint/0.1', pages: [page(...ops)] })
const rect = { op: 'rect', x: -20, y: 1, width: 100, height: 30, fill: '#ffeE11' }
const circle = { op: 'circle', cx: 10, cy: 10, r: 9, fill: '#09b8cc' }
const gradient = { kind: 'linear', x1: -300, x2: 600, from: '#ffee00', to: '#1122ac' }
const layer = (...ops) => ({ op: 'layer', opacity: 500, ops })
const clip = (...ops) => ({ op: 'clip', x: 4, y: 2, width: 6, height: 8, ops })

function rejects(input, code, path) {
  for (const fn of [validatePaint, encodeSVG]) {
    assert.throws(() => fn(input), { name: 'DesignError', phase: 'paint', code, ...(path !== undefined && { path }) })
  }
}

test('bounded SVG replay uses global page indices and validates even omitted pages', () => {
  const input = {version:'paint/0.1',pages:[page(rect),page(circle),page()]}
  const whole = encodeSVG(input)
  assert.deepEqual(encodeSVGRange(input,1,3),whole.slice(1))
  assert.deepEqual(encodeSVGRange(input,0,1),whole.slice(0,1))
  for (const pair of [[-1,1],[0,0],[2,1],[1,4],[0.1,1],[0,NaN],[0],['1',2]]) {
    assert.throws(()=>encodeSVGRange(input,...pair),{code:'SVG_RANGE',phase:'paint',path:'/pages'})
  }
  input.pages[2].width=0
  assert.throws(()=>encodeSVGRange(input,0,1),{code:'PAINT_RANGE',path:'/pages/2/width'})
})

test('paint encodes the documented interchange example with the declared schema version', () => {
  const read = name => readFileSync(new URL('../spec/' + name, import.meta.url), 'utf8')
  const schema = JSON.parse(read('paint.schema.json'))
  const sample = JSON.parse(read('paint.md').split('```json')[1].split('```')[0])
  assert.equal(sample.version, schema.properties.version.const)
  const [svg] = encodeSVG(sample)
  assert.match(svg, /width="12mm" height="8mm"/)
  assert.match(svg, /<g clip-path=[^>]+><g opacity="0.5"[^>]+><rect [^>]+\/><circle /)
})

test('paint encodes pages independently, with physical size and a clipped micrometre viewport', () => {
  const input = document(rect)
  input.pages.push({ width: 1, height: 10_000_000, ops: [] })
  const copy = structuredClone(input)
  assert.equal(validatePaint(input), undefined)
  const result = encodeSVG(input)
  assert.equal(result.length, 2)
  assert.match(result[0], /width="42.007mm" height="12mm" viewBox="0 0 42007 12000" overflow="hidden"/)
  assert.match(result[0], /<rect x="-20" y="1" width="100" height="30" fill="#FFEE11"\/>/)
  assert.match(result[1], /width="0.001mm" height="10000mm" viewBox="0 0 1 10000000"/)
  assert.doesNotMatch(result[1], /<rect|<defs/)
  assert.deepEqual(input, copy)
  assert.deepEqual(encodeSVG(copy), result)
})

test('paint applies opacity once after source-ordered children and restores the clip', () => {
  const [svg] = encodeSVG(document(clip(clip(layer(rect, circle))), circle))
  assert.equal(svg.match(/opacity=/g).length, 1)
  assert.match(svg, /<clipPath id="c0" clipPathUnits="userSpaceOnUse"><rect x="4" y="2" width="6" height="8"\/><\/clipPath>/)
  assert.match(svg, /<g clip-path="url\(#c0\)"><g clip-path="url\(#c1\)"><g opacity="0.5" style="isolation:isolate">/)
  assert.match(svg, /<rect [^>]+\/><circle cx="10" cy="10" r="9" fill="#09B8CC"\/><\/g><\/g><\/g><circle /)
})

test('paint retains page coordinates, endpoint padding and sRGB for horizontal gradients', () => {
  const frame = { ...circle, fill: gradient }
  const paint = document(frame, { ...rect, fill: gradient })
  paint.pages.push(page(frame))
  const [first, second] = encodeSVG(paint)
  assert.match(first, /color-interpolation="sRGB"/)
  assert.match(first, /gradientUnits="userSpaceOnUse" x1="-300" y1="0" x2="600" y2="0" spreadMethod="pad"/)
  assert.match(first, /<stop offset="0" stop-color="#FFEE00"\/><stop offset="1" stop-color="#1122AC"\/>/)
  assert.match(first, /<circle [^>]*fill="url\(#g0\)"\/><rect [^>]*fill="url\(#g1\)"\/>/)
  assert.match(second, /<linearGradient id="g0"/)
  assert.doesNotMatch(second, /g1/)
})

test('paint rejects unknown fields, versions, instruction names and missing data with JSON Pointers', () => {
  const at = '/pages/0/ops/0'
  rejects(null, 'PAINT_TYPE', '')
  rejects({ ...document(), pages: Array(2) }, 'PAINT_TYPE', '/pages')
  rejects({ ...document(), version: 'paint/1' }, 'PAINT_VERSION', '/version')
  rejects({ ...document(), 'x~/y': true }, 'PAINT_UNKNOWN_FIELD', '/x~0~1y')
  rejects({ ...document(), pages: [{ ...page(), id: 'hi' }] }, 'PAINT_UNKNOWN_FIELD', '/pages/0/id')
  rejects(document({ ...circle, rotate: 45 }), 'PAINT_UNKNOWN_FIELD', at + '/rotate')
  rejects(document({ ...rect, fill: { ...gradient, y: 0 } }), 'PAINT_UNKNOWN_FIELD', at + '/fill/y')
  rejects(document({ op: 'rect' }), 'PAINT_MISSING_FIELD', at + '/x')
  rejects(document({ op: '__proto__' }), 'PAINT_OPCODE', at + '/op')
  rejects(document({ ...layer({ op: 'unknown' }), opacity: 0 }), 'PAINT_OPCODE', at + '/ops/0/op')
  rejects(document({ ...clip(), ops: {} }), 'PAINT_TYPE', at + '/ops')
  rejects(document({ ...rect, get fill() { throw Error('getter called') } }), 'PAINT_TYPE', at + '/fill')
})

test('paint requires integers, positive lengths, bounded coordinates, pure colors and forward gradients', () => {
  const at = '/pages/0/ops/0/'
  validatePaint(document({ ...circle, cx: 10_000_000, cy: -10_000_000, r: 1 },
    { ...layer(), opacity: 0 }, { ...layer(), opacity: 1000 }, clip()))
  for (const width of [NaN, Infinity, '1', 1.01, true]) {
    rejects(document({ ...rect, width }), 'PAINT_TYPE', at + 'width')
  }
  rejects(document({ ...rect, height: 0 }), 'PAINT_RANGE', at + 'height')
  rejects(document({ ...circle, r: 10_000_001 }), 'PAINT_RANGE', at + 'r')
  rejects(document({ ...clip(), y: -10_000_001 }), 'PAINT_RANGE', at + 'y')
  rejects(document({ ...layer(), opacity: 1001 }), 'PAINT_RANGE', at + 'opacity')
  for (const fill of ['#ffff', '#abcabc\n', '#000000ff', 'url(#x)', '#fff"/>']) {
    rejects(document({ ...rect, fill }), 'PAINT_COLOR', at + 'fill')
  }
  for (const x2 of [-300, -301]) {
    rejects(document({ ...rect, fill: { ...gradient, x2 } }), 'PAINT_GRADIENT', at + 'fill/x2')
  }
  rejects(document({ ...circle, fill: { ...gradient, to: 'red' } }), 'PAINT_COLOR', at + 'fill/to')
  rejects(document({ ...circle, fill: { ...gradient, kind: 'radial' } }), 'PAINT_GRADIENT', at + 'fill/kind')
})

test('paint counts operations at depth 1 through 32, including empty containers', () => {
  let subtree = layer()
  for (let i = 1; i < 32; i++) subtree = i % 2 ? clip(subtree) : layer(subtree)
  validatePaint(document(subtree))
  rejects(document(layer(subtree)), 'PAINT_LIMIT')
})

test('paint shares one operation budget across pages and checks both ends of the page limit', () => {
  const paint = { version: 'paint/0.1', pages: [] }
  rejects(paint, 'PAINT_LIMIT', '/pages')
  paint.pages = Array(512).fill(page())
  validatePaint(paint)
  paint.pages.push(page())
  rejects(paint, 'PAINT_LIMIT', '/pages')
  const group = { ...layer(), ops: Array(199_998).fill(rect) }
  paint.pages = [page(group), page(rect)]
  validatePaint(paint)
  paint.pages[1].ops.push(rect)
  rejects(paint, 'PAINT_LIMIT', '/pages/1/ops')
})
