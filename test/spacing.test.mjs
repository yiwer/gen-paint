import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'
import { pathBounds } from '../src/path.mjs'

const resources = {}, bytes = {}
for (const id of ['han','latin','arabic']) {
  const uri = 'assets/fonts/'+id+'.ttf'
  bytes[id] = readFileSync(new URL('../examples/'+uri,import.meta.url))
  const sha256 = createHash('sha256').update(bytes[id]).digest('hex')
  resources[id] = {kind:'font',mediaType:'font/ttf',uri,sha256}
}

const span = (text,language='zh',size=10000) => ({
  text,language,size,fonts:language==='zh'?['han']:language==='ar'?['arabic']:['latin'],fill:'#101010',
})

function layout(text,width,opts={},version='design/0.3') {
  const vertical = opts.writingMode==='vertical-rl'
  const frames = [[0,0,vertical?300000:width,vertical?width:300000]]
  const body = {id:'story',kind:'story',frames,lineHeight:26000,baseline:vertical?12000:16000,
    direction:'auto',align:'start',spans:typeof text==='string'?[span(text)]:text,...opts}
  const doc = {version,expression:'cel-core/0.1',resources,
    schema:{version:'types/0.1',root:{record:{}}},
    outputs:[{id:'page',width:300000,height:300000,layout:{kind:'single'},body}]}
  const {trace,paint} = preparePublication(doc,bytes).compose({})
  const lines = trace[0].lines
  for (const line of lines) {
    assert.ok(line.used<=width)
    assert.equal(line.advance,line.runs.reduce((n,r)=>n+r.advance,0))
    for (const run of line.runs) assert.equal(run.advance,run.glyphs.reduce((n,g)=>n+g.advance,0))
    if (line.spacing) {
      const {natural,compressed,stretched} = line.spacing
      assert.equal(line.advance,natural-compressed+stretched)
    }
  }
  return {lines,paint}
}

test('0.2 retains default shaping and rejects 0.3 spacing options',()=>{
  const legacy = layout('《山海》',43000,{},'design/0.2')
  const current = layout('《山海》',43000,{punctuation:'normal'})
  assert.deepEqual(current,legacy)
  assert.equal('spacing' in legacy.lines[0],false)
  assert.throws(()=>layout('山海',42000,{punctuation:'compress'},'design/0.2'),{code:'UNKNOWN_FIELD'})
  assert.throws(()=>layout('山海',42000,{align:'justify'},'design/0.2'),{code:'ALIGN'})
  assert.throws(()=>layout('山海',42000,{punctuation:'force'}),{code:'PUNCTUATION'})
})

test('side bearings protect the ink, not an assumed half-em box',()=>{
  const {lines:[line],paint} = layout('《山海》',30660,{punctuation:'compress'})
  assert.deepEqual(line.spacing,{natural:40000,compressed:9340,stretched:0,justified:false})
  const ops = paint.pages[0].ops
  const first = pathBounds({commands:paint.outlines[ops[0].ref]})
  const last = pathBounds({commands:paint.outlines[ops.at(-1).ref]})
  assert.equal(ops[0].x+first[0],625)
  assert.equal(ops.at(-1).x+last[2],line.used-625)
  assert.equal(encodeSVG(paint).length,1)
})

for (const writingMode of ['horizontal-tb','vertical-rl']) {
  test(writingMode+' · compressed candidates extend past the first overwide nominal break',()=>{
    const {lines,paint} = layout('「山。」「海。」山海之间',70000,{writingMode,punctuation:'compress'})
    const first = lines[0]
    assert.equal(first.end,9)
    assert.equal(lines[1].start,9)
    assert.deepEqual(first.spacing,{natural:90000,compressed:20000,stretched:0,justified:false})
    assert.equal(first.used,70000)
    const axis = writingMode==='vertical-rl'?1:0
    let previous = -1
    for (const g of first.runs.flatMap(r=>r.glyphs)) {
      const op = paint.pages[0].ops[g.op]
      const bounds = pathBounds({commands:paint.outlines[op.ref]})
      const origin = axis?op.y:op.x
      assert.ok(origin+bounds[axis]>previous)
      previous = origin+bounds[axis+2]
      assert.ok(previous<=70000)
    }
  })

  test(writingMode+' · integer shares, caps and LF boundaries are stable',()=>{
    const {lines} = layout('山海之间\n天地日月',32501,{writingMode,align:'justify'})
    assert.deepEqual(lines.map(l=>[l.start,l.end,l.consumedTo,l.spacing.justified]),
      [[0,3,3,true],[3,4,5,false],[5,8,8,true],[8,9,9,false]])
    assert.deepEqual(lines[0].runs[0].glyphs.map(g=>g.advance),[11251,11250,10000])
    assert.equal(lines[1].spacing.stretched,0)
    const first = layout('山海之间',37500,{writingMode,align:'justify'}).lines[0]
    assert.equal(first.used,35000)
    assert.deepEqual(first.spacing,{natural:30000,compressed:0,stretched:5000,justified:false})
  })
}

test('a compressed line can use the released space across its ideographs',()=>{
  const {lines:[line]} = layout('山海之间，风景。',50000,{align:'justify',punctuation:'compress'})
  assert.deepEqual(line.spacing,{natural:50000,compressed:5000,stretched:5000,justified:true})
  assert.deepEqual(line.runs[0].glyphs.map(g=>g.advance),[11667,11667,11666,10000,5000])
})

test('size changes cap individual shares and shift every later run',()=>{
  const content = [span('山海'),span('之间','zh',5000),span('山海')]
  const {lines:[line]} = layout(content,35000,{align:'justify'})
  assert.deepEqual(line.runs.map(r=>r.x),[0,23750])
  assert.deepEqual(line.runs.flatMap(r=>r.glyphs.map(g=>g.x)),[0,12500,23750,30000])
  assert.deepEqual(line.runs.flatMap(r=>r.glyphs.map(g=>g.advance)),[12500,11250,6250,5000])
})

test('stretch only at word spaces preserves ffi and Arabic joining',()=>{
  for (const [str,lang,width] of [['office AV office','en',38000],['سلام سلام سلام','ar',37000]]) {
    const spans = [span(str,lang,9000)]
    const plain = layout(spans,width).lines[0]
    const line = layout(spans,width,{align:'justify'}).lines[0]
    assert.equal(line.direction,lang==='en'?'ltr':'rtl')
    assert.equal(line.spacing.justified,true)
    assert.equal(line.used,width)
    const ink = l=>l.runs.flatMap(r=>r.glyphs.filter(g=>g.op!==null).map(g=>[g.id,g.start,g.end,g.advance]))
    assert.deepEqual(ink(line),ink(plain))
    if (lang==='en') assert.ok(ink(line).some(([,a,b])=>b-a===3))
    assert.ok(line.spacing.stretched>0 && line.spacing.stretched<=3000)
  }
})

test('a vertical Latin block or combined number is one immutable unit',()=>{
  const opts = {align:'justify',writingMode:'vertical-rl',punctuation:'compress'}
  for (const [orientation,word] of [['sideways','NO 6'],['combine','12']]) {
    const item = {...span(word,'en'),orientation}
    const {lines} = layout([span('山海'),item,span('山海之间')],30000,opts)
    const turned = lines.flatMap(l=>l.runs).filter(r=>r.orientation===orientation)
    assert.equal(turned.length,1)
    assert.deepEqual([turned[0].start,turned[0].end],[2,2+word.length])
    const reference = layout([item],30000,{writingMode:'vertical-rl'}).lines[0].runs[0]
    assert.deepEqual(turned[0].glyphs.map(g=>g.advance),reference.glyphs.map(g=>g.advance))
  }
  const tooWide = {...span('NO 6','en'),orientation:'sideways'}
  assert.throws(()=>layout([tooWide],20000,opts),{code:'TEXT_OVERFLOW'})
})
