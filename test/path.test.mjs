import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { pathBounds, pathSVG, translatePath, validatePath } from '../src/path.mjs'

const read = file => readFileSync(new URL('../spec/' + file, import.meta.url), 'utf8')
const example = JSON.parse(read('path.md').split('```json')[1].split('```')[0])
const line = { op:'path', commands:[['M',0,0],['L',10,10]], fill:'none', fillRule:'nonzero',
  stroke:{ color:'#aabbcc', width:5, cap:'square', join:'bevel' } }

function rejects(input, code, path) {
  for (const phase of ['compile','paint']) {
    assert.throws(() => validatePath(input, '/a', phase), {
      name:'DesignError', phase, code, path:'/a' + path,
    })
  }
  assert.throws(() => pathSVG(input), { name:'DesignError', phase:'paint', code, path })
}

test('compound path preserves holes, Bézier control points and stroke at replay', () => {
  const {pathCommands, pathStroke} = JSON.parse(read('path.schema.json'))
  assert.equal(pathCommands.maxItems, 8192)
  assert.deepEqual(pathStroke.properties.cap.enum, ['butt','round','square'])
  assert.equal(validatePath(example), undefined)
  assert.deepEqual(pathBounds(example), [200,900,9900,9100])
  const svg = pathSVG(example)
  assert.match(svg, /^<path d="M 1000 1000 L 9000 1000 C 9800 1000 9800 9000 9000 9000 /)
  assert.match(svg, / Q 300 5000 1000 1000 Z M 3000 3000 .+ Z" fill="#35C1E4" fill-rule="evenodd"/)
  assert.match(svg, /stroke="#224360" stroke-width="200" stroke-linejoin="round" stroke-linecap="butt"\/>$/)
  assert.equal(pathSVG(example, true), svg)
  const {stroke, ...solid} = example
  assert.doesNotMatch(pathSVG(solid), /stroke/)
  assert.deepEqual(pathBounds(solid), [300,1000,9800,9000])
})

test('translation moves every point once, including controls of each subpath, without aliases', () => {
  const saved = structuredClone(example)
  const moved = translatePath(example, -4800, 745)
  assert.deepEqual(moved.commands[2], ['C',5000,1745,5000,9745,4200,9745])
  assert.deepEqual(moved.commands[4], ['Q',-4500,5745,-3800,1745])
  assert.deepEqual(moved.commands[6], ['M',-1800,3745])
  assert.deepEqual(pathBounds(moved), [-4600,1645,5100,9845])
  assert.deepEqual(translatePath(moved,4800,-745), example)
  moved.stroke.width++
  moved.commands[0][1]++
  assert.deepEqual(example, saved)
})

test('open paths keep distinct caps and centered stroke, including on zero-length lines', () => {
  const open = { ...line, commands:[...line.commands,['M',8,8],['L',8,8]] }
  assert.deepEqual(pathBounds(open), [-4,-4,14,14])
  assert.match(pathSVG(open), /L 10 10 M 8 8 L 8 8" fill="none" fill-rule="nonzero" stroke="#AABBCC"/)
  for (const cap of ['butt','round']) {
    const op = { ...line, stroke:{...line.stroke, cap} }
    validatePath(op)
    assert.deepEqual(pathBounds(op), [-3,-3,13,13])
  }
})

test('path lengths, command grammar and integer ranges are closed', () => {
  const m = ['M',0,0], l = ['L',0,0], z = ['Z']
  validatePath({ ...line, commands:[['M',-10_000_000,10_000_000], ...Array(8191).fill(l)] })
  for (const commands of [[],[m],[m,...Array(8192).fill(l)]]) rejects({ ...line, commands }, 'PATH_LIMIT','/commands')
  for (const [commands,i] of [[[l,l],0],[[m,m,l],1],[[m,z],1],[[m,l,m],2],[[m,l,z,z],3],[[m,l,z,l],3]]) {
    rejects({ ...line, commands }, 'PATH_SEQUENCE','/commands/' + i)
  }
  for (const command of [[],['Q',1,2],['C',1,2,3,4],['Z',0]]) {
    rejects({ ...line, commands:[m,command] }, 'PATH_COMMAND','/commands/1')
  }
  for (const kind of ['m','__proto__','A','L"><script>',null]) {
    rejects({ ...line, commands:[m,[kind,0,0]] }, 'PATH_COMMAND','/commands/1/0')
  }
  for (const n of [0.5,NaN,Infinity,10_000_001,-10_000_001,'1',true]) {
    rejects({ ...line, commands:[m,['Q',4,n,5,6]] }, 'PATH_COORD','/commands/1/2')
  }
})

test('path rejects missing paint, unrecognized stroke and non-literal SVG attributes', () => {
  const {stroke, ...noInk} = line
  rejects(noInk, 'PATH_STYLE','/fill')
  rejects({ ...line, fillRule:'evenodd" id="x' }, 'PATH_STYLE','/fillRule')
  for (const fill of ['red','url(x)','#aadbaa\n',{cel:'row.ink'}]) {
    rejects({ ...line, fill }, 'PATH_STYLE','/fill')
  }
  for (const [key,value] of [['color','red'],['cap','invalid'],['join','miter'],['width',0],['width',1.5],['width',10_000_001]]) {
    rejects({ ...line, stroke:{ ...stroke, [key]:value } }, 'PATH_STYLE','/stroke/' + key)
  }
  rejects({ ...line, stroke:{ ...stroke, 'a~/b':true } }, 'PATH_FIELD','/stroke/a~0~1b')
  rejects({ ...line, d:'M 0 0' }, 'PATH_FIELD','/d')
})

test('path rejects sparse, decorated and accessor-bearing JS data without evaluating getters', () => {
  const trap = () => { throw new Error('unexpected getter') }
  const commands = structuredClone(line.commands)
  Object.defineProperty(commands[1],1,{get:trap, enumerable:true})
  rejects({ ...line, commands }, 'PATH_TYPE','/commands/1/1')
  rejects({ ...line, commands:Array(2) }, 'PATH_TYPE','/commands')
  rejects({ ...line, commands:Object.assign([...line.commands], {extra:true}) }, 'PATH_TYPE','/commands')
  rejects({ ...line, get stroke() { return trap() } }, 'PATH_TYPE','/stroke')
  rejects({ ...line, stroke:{...line.stroke, get cap() { return trap() }} }, 'PATH_TYPE','/stroke/cap')
})
