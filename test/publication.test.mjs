import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
import { validatePaint, encodeSVG, encodeSVGRange } from 'gen-paint/paint'
import { decodeJSON } from 'gen-paint/decode'
import { prepare, DesignError } from 'gen-paint'

const read = name => readFileSync(new URL('../'+name,import.meta.url))
const fixture = () => ({
  design:decodeJSON(read('examples/folio.design.json')),
  data:decodeJSON(read('examples/folio.data.json')),
})
const { expected,failures } = decodeJSON(read('conformance/publication-vectors.json'))
const resources = fixture().design.resources
const bytes = Object.fromEntries(Object.entries(resources).map(([key,r])=>[key,read('examples/'+r.uri)]))
const find = (doc,id)=>doc.outputs[0].body.children.find(n=>n.id===id)
const trace = (result,id)=>result.trace.find(t=>t.node===id)
const err = (fn,phase,code,path)=>assert.throws(fn,e=>{
  assert.ok(e instanceof DesignError,e.stack)
  assert.equal(e.phase,phase,e.message)
  assert.equal(e.code,code,e.message)
  if (path) assert.equal(e.path,path,e.message)
  return true
})
for (const [target,pointer,value,phase,code,path] of failures) {
  test('publication failure · '+code+' at '+pointer,()=>{
    const input = fixture()
    const keys = pointer.slice(1).split('/')
    const key = keys.pop()
    keys.reduce((o,k)=>o[k],input[target])[key] = value
    err(()=>preparePublication(input.design,bytes).compose(input.data),phase,code,path)
  })
}

test('the journal links, shapes, wraps, clips and replays after discarding sources',()=>{
  const { design,data } = fixture()
  const supplied = structuredClone(bytes)
  const plan = preparePublication(design,supplied)
  for (const view of Object.values(supplied)) view.fill(0)
  design.outputs.length = 0
  const result = plan.compose(data)
  const { paint } = result
  const row = trace(result,'essay')
  assert.deepEqual(paint.pages.map(p=>[p.width,p.height]),expected.pageSizes)
  assert.deepEqual([paint.assets.coast.width,paint.assets.coast.height],expected.imageSize)
  assert.equal(row.lines.length,expected.lineCount)
  assert.deepEqual(row.lines[0].interval,expected.firstSlot)
  assert.equal(row.lines.find(l=>l.frame===1).start,expected.secondFrameStart)
  assert.equal(row.lines.at(-1).consumedTo,expected.consumed)
  assert.deepEqual(trace(result,'plate').imageBox,[84000,26000,114000,155000])
  let end = 0
  for (const line of row.lines) {
    assert.equal(line.start,end)
    end = line.consumedTo
    for (const run of line.runs) for (const g of run.glyphs) {
      if (g.op==null) continue
      const op = paint.pages[0].ops[g.op]
      assert.equal(op.op,'outline')
      assert.deepEqual([op.x,op.y],[g.x,g.y])
      assert.ok(paint.outlines[op.ref].length)
    }
  }
  const [a,b] = paint.pages.slice(1).map(p=>p.ops.find(op=>op.op==='path'))
  for (let i=0;i<a.commands.length;i++) {
    assert.deepEqual(b.commands[i],a.commands[i].map((v,j)=>j%2?v-expected.windowShift:v))
  }
  const svg = encodeSVG(decodeJSON(JSON.stringify(paint)))
  assert.ok(svg.every(s=>!/<text|font-family|assets\/|https:|javascript:/.test(s)))
  assert.match(svg[0],/href="data:image\/jpeg;base64,/)
  assert.match(svg[0],/fill-rule="evenodd"/)
  assert.ok(!JSON.stringify(paint).includes('山海'))
  paint.assets.coast.base64 = ''
  Object.values(paint.outlines)[0][0][1] = 999999
  assert.deepEqual(encodeSVG(plan.compose(data).paint),svg)
})

test('figure bounds and visibility, including nested paint, drive reflow',()=>{
  const {design,data} = fixture()
  const article = find(design,'essay')
  const image = article.figures[0].image
  image.when = {cel:"root.edition in root.issues ? root.issues[root.edition].photo == 'coast' : false"}
  design.outputs.length = 1
  design.outputs[0].body.children = [article]
  design.outputs[0].body.opacity = 725
  image.x = {cel:'box.width - 120000'}
  image.width = 108000
  const plan = preparePublication(design,bytes)
  const a = plan.compose(data)
  assert.equal(trace(a,'essay').lines[0].interval[2],73000)
  assert.deepEqual(trace(a,'plate').paintRange.groups,[1])
  assert.equal(a.paint.pages[0].ops[1].ops[0].op,'clip')
  data.issues['06'].photo = 'hidden'
  const b = plan.compose(data)
  assert.equal(trace(b,'essay').lines[0].interval[2],89000)
  assert.equal(trace(b,'plate').visible,false)
  assert.equal(Object.keys(b.paint.assets).length,0)
})

function isolated(body,ids=[]) {
  const select = dict => Object.fromEntries(ids.map(id=>[id,dict[id]]))
  const src = { version:'design/0.2',expression:'cel-core/0.1',schema:{version:'types/0.1',root:{record:{}}},
    resources:select(resources),outputs:[{id:'one',width:400000,height:300000,body,layout:{kind:'single'}}] }
  return preparePublication(src,select(bytes)).compose()
}

test('image fits use exact integer contain, cover, stretch and clipping',()=>{
  const first = fit=>isolated({kind:'image',id:'i',x:0,y:0,width:10000,height:10000,asset:'coast',fit},['coast']).paint.pages[0].ops[0]
  assert.deepEqual(first('contain'),{op:'image',asset:'coast',x:1250,y:0,width:7500,height:10000})
  assert.deepEqual(first('cover').ops[0],{op:'image',asset:'coast',x:0,y:-1667,width:10000,height:13334})
  assert.deepEqual(first('stretch'),{op:'image',asset:'coast',x:0,y:0,width:10000,height:10000})
})

const span = (text,fonts=['latin'],language='en',size=4055)=>({text,fonts,size,language,fill:'#115533'})
function layout(spans,options={}) {
  const node = {id:'body',kind:'story',frames:[[0,0,350000,260000]],direction:'auto',align:'start',
    lineHeight:8000,baseline:5500,spans,...options}
  return isolated(node,[...new Set(spans.flatMap(s=>s.fonts))]).trace[0]
}
const glyphs = line=>line.runs.flatMap(run=>run.glyphs)
test('fragment shaping at an exact boundary is authoritative over prefix rounding',()=>{
  const row = layout([span('yes yes yes yes')],{frames:[[0,0,13649,16000]]})
  assert.deepEqual(row.lines.map(l=>l.used),[13649,13649])
  assert.deepEqual(row.lines.map(l=>l.consumedTo),[8,15])
})

test('equivalent spans retain ligatures, joining, kerning and source intervals',()=>{
  for (const [a,b,f,lang] of [['of','fice','latin','en'],['A','V','latin','en'],['س','لام','arabic','ar']]) {
    const whole = layout([span(a+b,[f],lang)])
    const parts = layout([span(a,[f],lang),span(b,[f],lang)])
    assert.deepEqual(glyphs(parts.lines[0]),glyphs(whole.lines[0]))
    assert.deepEqual(parts.spanRanges,[[0,a.length],[a.length,a.length+b.length]])
  }
  assert.deepEqual(glyphs(layout([span('office')]).lines[0]).map(g=>[g.start,g.end]),[[0,1],[1,4],[4,5],[5,6]])
})
test('zero width controls leave no ink and preserve logical text',()=>{
  for (const s of [span('می\u200cخواهم',['arabic'],'fa'),span('ب\u200Dب',['arabic'],'ar'),span('A\u200BB')]) {
    const line = layout([s]).lines[0]
    assert.equal(line.end,s.text.length)
    assert.ok(glyphs(line).some(g=>g.op===null && g.advance===0))
  }
})

test('bidi reorders runs, places numbers LTR and preserves a contiguous logical story',()=>{
  const {lines:[line]} = layout([span('العالم 2026',['arabic'],'ar')])
  assert.equal(line.direction,'rtl')
  assert.equal(line.runs[0].level,2)
  assert.deepEqual(line.runs[0].glyphs.map(g=>g.start),[7,8,9,10])
  assert.equal(line.runs.at(-1).level,1)
  assert.equal(glyphs(line).at(-1).start,0)
  assert.equal(line.runs[0].x,350000-line.used+line.inset)
})

test('graphemes, CJK punctuation, language fallback and hard breaks',()=>{
  const fonts = ['latin','han']
  const text = '甲乙，丙丁。「中文」世界你好。'
  const result = layout([span(text,fonts,'zh',4000)],{frames:[[0,0,16000,80000]]})
  assert.ok(result.lines.length>2)
  for (const row of result.lines) {
    assert.doesNotMatch(text.slice(row.start,row.end),/^[，。」]|「$/u)
    assert.ok(row.runs.every(r=>r.font==='han'))
  }
  assert.equal(glyphs(layout([span('e\u0301')]).lines[0])[0].end,2)
  err(()=>layout([span('e'),span('\u0301')]),'layout','SPLIT_GRAPHEME')
  assert.deepEqual(layout([span('a\n\nb\n')]).lines.map(l=>l.consumedTo),[2,3,5,5])
})

test('overflows, invalid line geometry and unknown controls never emit partial work',()=>{
  err(()=>layout([span('office')],{frames:[[0,0,1000,9000]]}),'layout','TEXT_OVERFLOW')
  err(()=>layout([span('ABC')],{baseline:1000}),'layout','INK_OVERFLOW')
  err(()=>layout([span('A\tB')]),'layout','TEXT_CONTROL')
  err(()=>layout([span('a'.repeat(64001))]),'layout','TEXT_LIMIT')
  err(()=>layout([span('a')],{baseline:8500}),'compile','RANGE')
})

test('the 0.2 replay boundary rejects malformed paths, dangling references and wrong versions',()=>{
  const draw = {op:'outline',ref:'g0',x:0,y:0,fill:'#abcdef'}
  const paint = {version:'paint/0.2',assets:{},outlines:{},pages:[{width:1,height:1,ops:[draw]}]}
  err(()=>validatePaint(paint),'paint','PAINT_REFERENCE','/pages/0/ops/0/ref')
  paint.outlines.g0 = [['M',0,0],['L',0,0],['Z']]
  validatePaint(paint)
  paint.outlines.g0[0][1]=false
  err(()=>validatePaint(paint),'paint','PATH_COORD','/outlines/g0/0/1')
  err(()=>validatePaint({version:'paint/0.1',pages:paint.pages}),'paint','PAINT_OPCODE')
  const {design} = fixture()
  assert.throws(()=>prepare(design),DesignError)
})

test('vertical text uses vertical substitutions, the real origin and right-to-left columns',()=>{
  const mode = {writingMode:'vertical-rl',lineHeight:15000,baseline:7500,frames:[[1000,1000,30000,38000]]}
  const {lines} = layout([span('甲乙丙丁一二三四',['han'],'zh',9000)],mode)
  assert.deepEqual(lines.map(l=>[l.direction,l.baseline,l.start,l.end]),[['ttb',23500,0,4],['ttb',8500,4,8]])
  assert.deepEqual(glyphs(lines[0]).map(g=>[g.x,g.y]),[[19000,8920],[19000,17920],[19000,26920],[19000,35920]])
  const quote = span('「山」',['han'],'zh',9000)
  const a = glyphs(layout([quote],mode).lines[0])
  const b = glyphs(layout([quote],{lineHeight:18000,baseline:12500}).lines[0])
  assert.notEqual(a[0].id,b[0].id)
  assert.equal(a[1].id,b[1].id)
  assert.notEqual(a[2].id,b[2].id)
  err(()=>layout([span('AB')],mode),'layout','VERTICAL_SCRIPT')
  err(()=>layout([quote],{...mode,direction:'rtl'}),'compile','WRITING_MODE')
})
test('Arabic style boundaries retain joining context across colored spans',()=>{
  const ar = s=>span(s,['arabic'],'ar',4300)
  const whole = layout([ar('سلام')])
  const parts = layout([ar('س'),{...ar('لام'),fill:'#990000'}])
  assert.deepEqual(glyphs(parts.lines[0]).map(g=>g.id),glyphs(whole.lines[0]).map(g=>g.id))
})
test('SVG export preflights per-page definition growth before creating strings',()=>{
  const shape = [['M',0,0],...Array(8191).fill(['L',1,1])]
  const page = {width:100,height:100,ops:[{op:'outline',ref:'g',x:0,y:0,fill:'#123123'}]}
  const paint = {version:'paint/0.2',outlines:{g:shape},assets:{},pages:Array(193).fill(page)}
  validatePaint(paint)
  err(()=>encodeSVG(paint),'paint','SVG_LIMIT')
  err(()=>encodeSVGRange(paint,0,193),'paint','SVG_LIMIT')
  assert.equal(encodeSVGRange(paint,192,193).length,1)
})
test('the CEL evaluator sees no resource locators or measured text geometry',()=>{
  const {design}=fixture()
  const body=find(design,'essay')
  for (const cel of ['resources.han.uri','box.lines','facts.journal.height']) {
    body.spans[0].text={cel}
    assert.throws(()=>preparePublication(design,bytes),e=>e.phase==='compile' && e.path.endsWith('/spans/0/text/cel'))
  }
})

