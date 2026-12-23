import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepare, render, encodeSVG, DesignError } from 'gen-paint'
import { encodeSVG as replay } from 'gen-paint/paint'

function load(name) {
  const read = ext => JSON.parse(readFileSync(new URL('../examples/' + name + '.' + ext + '.json', import.meta.url)))
  return [read('design'),read('data')]
}
function rejected(fn, phase, code) {
  assert.throws(fn, error => {
    assert.ok(error instanceof DesignError, error.stack)
    assert.equal(error.phase, phase, error.message)
    assert.equal(error.code, code, error.message)
    assert.equal(typeof error.path, 'string')
    return true
  })
}

test('cover runs after pagination, prints first, and consumes physical pages', () => {
  const [doc,data] = load('book')
  const plan = prepare(doc)
  const result = plan.compose(data)
  assert.deepEqual(result.facts.pages,{ width:148000, height:210000, contentPages:25, pages:28 })
  assert.equal(result.paint.pages.length,29)
  assert.equal(result.paint.pages[0].width,303400)
  assert.equal(result.paint.pages[0].ops[1].width,1400)
  assert.ok(result.paint.pages[25].ops.length)
  assert.ok(result.paint.pages.slice(26).every(p => p.ops.length === 0))
  const rows = result.trace.filter(t => t.node === 'row')
  assert.deepEqual(rows.map(t => t.keys[0]),data.lines.map(it => it.code))
  assert.deepEqual(rows[240].origin,[8000,26000])
  assert.equal(rows[240].page,24)
  data.lines.pop()
  const previous = plan.compose(data)
  assert.equal(previous.facts.pages.pages,24)
  assert.equal(previous.paint.pages.length,25)
  assert.equal(previous.paint.pages[0].width,303200)
  assert.equal(previous.paint.pages[0].ops[1].width,1200)
  assert.equal(result.paint.pages[0].width,303400)
  assert.equal(encodeSVG(previous.paint).length,25)
})

test('cover dependencies must be explicit, acyclic and independent of author order', () => {
  const [doc,data] = load('book')
  const [cover,body] = doc.outputs
  doc.outputs.reverse()
  assert.equal(prepare(doc).compose(data).paint.pages.at(-1).width,303400)
  body.after = ['cover']
  rejected(() => prepare(doc),'compile','LAYOUT_CYCLE')
  delete body.after
  cover.after = []
  rejected(() => prepare(doc),'compile','EXPR_TYPE')
  cover.after = ['pages','absent']
  rejected(() => prepare(doc),'compile','FACT_UNKNOWN')
})

test('panorama moves all geometry and brush anchors into each window', () => {
  const [doc,data] = load('mural')
  const { paint, trace } = prepare(doc).compose(data)
  assert.equal(trace.filter(t => t.node === 'scene').length,1)
  assert.deepEqual(paint.pages.map(p => p.ops[0].fill.x1),[0,-1020000,-2040000])
  assert.deepEqual(paint.pages.map(p => p.ops.at(-1).cx),[1010000,-10000,-1030000])
  assert.equal(paint.pages[1].ops[1].opacity,650)
  assert.equal(paint.pages[1].ops[1].ops[0].cx,870000)
  assert.deepEqual(render(doc,data),replay(JSON.parse(JSON.stringify(paint))))
  const fall = prepare(doc).compose({...data,edition:'fall'})
  assert.ok(fall.paint.pages.every(page => page.ops[1].opacity === 850))
  assert.deepEqual(fall.facts.frieze, {width:3040000,height:1000000,pages:3,contentPages:3})
  const view = doc.outputs[0].layout.windows[2]
  view[0] += 1
  rejected(() => render(doc,data),'layout','WINDOW_BOUNDS')
})

test('language fallback, nominal keys, nested repeats, edition order, no mutation', () => {
  const [doc,data] = load('tickets')
  const plan = prepare(doc)
  const base = plan.compose(data)
  assert.equal(base.paint.pages.length,2)
  assert.deepEqual(base.trace.filter(t => t.node==='ticket').map(t=>[t.page,...t.keys]),
    [[0,'A-21'],[0,'A-22'],[0,'B-30'],[0,'B-31'],[1,'B-32'],[1,'C-01']])
  const zone = base.trace.find(t=>t.node==='admit' && t.keys[0]==='B-31' && t.keys[1]==='zone1')
  assert.deepEqual(zone.origin,[112600,76000])
  const mark = base.paint.pages[0].ops[zone.paintRange.from]
  assert.deepEqual([mark.x, mark.y],[170600,127600])
  const orbit = base.trace.find(t=>t.node==='orbit')
  assert.equal(base.paint.pages[0].ops[orbit.paintRange.groups[0]].ops[orbit.paintRange.from].op,'circle')
  assert.deepEqual(base.trace.filter(t=>t.node==='vip' && t.visible).map(t=>t.keys[0]),['A-21','B-32','C-01'])
  const backup = structuredClone(data)
  data.events = Object.fromEntries(Object.entries(data.events).reverse())
  assert.deepEqual(plan.compose(data),base)
  data.events.noon.titles.fr = 'MIDI'
  const updated = plan.compose(data)
  assert.notDeepEqual(updated.paint.pages[0],base.paint.pages[0])
  assert.deepEqual(updated.paint.pages[1],base.paint.pages[1])
  data.tickets.reverse()
  const moved = plan.compose(data)
  assert.equal(moved.trace.find(t=>t.node==='ticket').keys[0],'C-01')
  assert.notDeepEqual(moved.paint,updated.paint)
  doc.outputs[0].body.children[0].fill = '#010203'
  assert.deepEqual(plan.compose(backup),base)
  assert.notDeepEqual(prepare(doc).compose(backup).paint,base.paint)
})

test('a bad ticket never yields a partial release', () => {
  const [doc,data] = load('tickets')
  const plan = prepare(doc)
  const attempt = (change,phase,code) => {
    const invalid = structuredClone(data)
    change(invalid)
    rejected(() => plan.compose(invalid),phase,code)
  }
  attempt(d=>d.tickets[5].id='A-21','evaluate','DUPLICATE_OCCURRENCE')
  attempt(d=>d.tickets[0].tags[1].key='zone0','evaluate','DUPLICATE_OCCURRENCE')
  attempt(d=>delete d.events.noon.titles.en,'evaluate','MAP_KEY_MISSING')
  attempt(d=>d.events.noon.titles.en='正午','layout','GLYPH_UNAVAILABLE')
  attempt(d=>d.events.dawn.ink='orange','evaluate','PROPERTY_RANGE')
  attempt(d=>d.events.dusk.titles.en='AN EXCESSIVELY LONG TITLE','layout','OVERFLOW')
  attempt(d=>d.tickets[0].vip=0,'data','DATA_TYPE')
  attempt(d=>d.tickets[0].unknown=1,'data','DATA_EXTRA')
  assert.ok(plan.compose(data).paint.pages[1])
  doc.schema.root.record.tickets.list.record.eventId.id='Ticket'
  rejected(()=>prepare(doc),'compile','EXPR_TYPE')
})

test('hidden branches are statically checked but skip value evaluation', () => {
  const [doc,data] = load('mural')
  const marker = doc.outputs[0].body.children.at(-1)
  marker.when = false
  marker.r = {cel:'1 / 0'}
  const plan = prepare(doc)
  assert.equal(plan.compose(data).trace.at(-1).visible,false)
  marker.when = true
  rejected(()=>render(doc,data),'evaluate','DIV_ZERO')
  marker.when = false
  marker.r = {cel:'box.missing'}
  rejected(()=>prepare(doc),'compile','EXPR_TYPE')
  marker.r = 1
  marker.when = null
  rejected(()=>prepare(doc),'compile','LITERAL')
})

test('bad versions, undeclared features and late-bound illegal geometry fail at the source', () => {
  const [doc,data] = load('tickets')
  doc.version = 'design/99'
  rejected(()=>prepare(doc),'compile','UNSUPPORTED_VERSION')
  doc.version = 'design/0.1'
  const field = doc.outputs[0].body.children[0]
  field.spot = 'Gold'
  rejected(()=>prepare(doc),'compile','UNKNOWN_FIELD')
  delete field.spot
  field.fill = {kind:'linear',from:'#000000',to:'#ffffff',x1:0,x2:10000000}
  assert.throws(()=>render(doc,data), error => {
    assert.equal(error.code,'GRADIENT_RANGE')
    assert.equal(error.path,'/outputs/0/body/children/0/fill/x2')
    assert.deepEqual(error.instance.keys,['A-21'])
    return true
  })
})

test('snapshot rejects holes, accessors and symbols without invoking getters', () => {
  const [doc,data] = load('tickets')
  let reads = 0
  const plan = prepare(doc)
  Object.defineProperty(data.tickets,0,{get(){ reads++; return null }, enumerable:true})
  rejected(()=>plan.compose(data),'data','NOT_JSON')
  assert.equal(reads,0)
  doc.outputs = Object.assign(Array(1),{extra:7})
  rejected(()=>prepare(doc),'compile','NOT_JSON')
  doc[Symbol('invisible')] = 42
  doc.outputs = []
  rejected(()=>prepare(doc),'compile','NOT_JSON')
})
