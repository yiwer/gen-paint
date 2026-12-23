import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepare, encodeSVG } from 'gen-paint'
import { decodeJSON } from 'gen-paint/decode'

function minimal() {
  const text = readFileSync(new URL('../spec/design.md', import.meta.url),'utf8')
  return decodeJSON(text.split('```json')[1].split('```')[0])
}
function fixture(name='tickets') {
  const read = kind => decodeJSON(readFileSync(new URL('../examples/' + name + '.' + kind + '.json', import.meta.url)))
  return [read('design'),read('data')]
}

test('the standalone specification example composes without application data', () => {
  const result = prepare(minimal()).compose()
  assert.deepEqual(result.paint.pages[0].ops,[{op:'rect',x:0,y:0,width:90000,height:30000,fill:'#164366'}])
  assert.match(encodeSVG(result.paint)[0],/width="90mm" height="30mm"/)
})

test('each uneven track is exact and hidden content retains its original slot', () => {
  const [doc,data] = fixture()
  const out = doc.outputs[0]
  Object.assign(out, { width:105, height:41, body:minimal().outputs[0].body,
    layout:{ kind:'grid', columns:3, rows:2, padding:[1,0,2,0], gap:[1,0] } })
  delete out.background
  out.body.when={cel:"t.id != 'A-22'"}
  const {paint,trace} = prepare(doc).compose(data)
  assert.deepEqual(paint.pages[0].ops.map(op=>[op.x,op.y,op.width,op.height]),
    [[1,0,34,21],[70,0,33,21],[1,21,34,20],[36,21,33,20],[70,21,33,20]])
  assert.deepEqual(trace[1].paintRange,{groups:[],from:1,to:1})
  out.width = 7
  assert.throws(()=>prepare(doc).compose(data),{code:'NO_SPACE'})
})

test('a budget failure does not leak state into the next run of a reusable plan', () => {
  const source = minimal()
  source.schema.root = {record:{names:{list:'string',max:600},s:'string'}}
  const out = source.outputs[0]
  out.repeat = {list:'root.names',as:'name',key:'name'}
  out.layout = {kind:'grid',columns:1,rows:1,gap:[0,0],padding:[0,0,0,0]}
  out.body.when = {cel:'size(root.s) != 0'}
  const plan = prepare(source)
  const entries = n => Array.from({length:n},(_,i)=>String(i))
  assert.throws(()=>plan.compose({names:entries(513),s:''}),{code:'PAGE_LIMIT'})
  assert.throws(()=>plan.compose({names:entries(10),s:'x'.repeat(1000000)}),{code:'EXPR_BUDGET'})
  assert.equal(plan.compose({names:entries(9),s:'x'.repeat(1000000)}).paint.pages.length,9)
})

test('layer-aware traces locate each emitted operation and never enter the Paint wire document', () => {
  const [doc,data] = fixture()
  const {paint,trace} = prepare(doc).compose(data)
  for (const row of trace) {
    const {groups,from,to} = row.paintRange
    const ops = groups.reduce((items,index)=>items[index].ops,paint.pages[row.page].ops)
    assert.ok(0 <= from && from <= to && to <= ops.length)
    if (!row.visible) assert.equal(to,from)
  }
  assert.ok(!JSON.stringify(paint).includes('A-21'))
  assert.deepEqual(decodeJSON(JSON.stringify(paint)),paint)
})

test('contiguous lettering runs share edges without crossing a compositing layer', () => {
  const rect = { op:'rect',x:0,y:0,width:10,height:10,fill:'#ffeeaa' }
  const [svg] = encodeSVG({ version:'paint/0.1', pages:[{width:20,height:20,ops:[
    rect,{...rect,y:10},{op:'layer',opacity:500,ops:[rect]},rect,
  ]}] })
  assert.match(svg, /<path [^>]*d="M0 0h10v10h-10ZM0 10h10v10h-10Z"\/><g /)
  assert.equal(svg.match(/<rect /g).length,2)
})
