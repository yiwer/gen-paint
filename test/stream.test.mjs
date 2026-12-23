import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
import { validatePaint, encodeSVG } from 'gen-paint/paint'
import { loadAtlas } from '../examples/atlas.mjs'

const vectors = JSON.parse(readFileSync(new URL('../conformance/stream-vectors.json',import.meta.url)))
const fixture = ()=>structuredClone(vectors)
const cel = source=>({cel:source})
const rows = (r,id)=>r.trace.filter(t=>t.node===id)
const frame = t=>[t.node,t.keys,t.origin[1],t.box.height]
const rect = id=>({id,kind:'rect',x:0,y:0,width:cel('box.width'),height:cel('box.height'),fill:'#182830'})
const fixed = (id,height)=>({kind:'row',id,cells:[{width:{fr:1},height,body:rect(id+'Ink')}]})
const rowPath='/outputs/0/body/body'
const {design:atlas,bytes}=loadAtlas()
const auto = (id,text,lineHeight=10000)=>({width:{fr:1},height:'auto',body:{
  id,kind:'story',frames:'box',lineHeight,baseline:7000,align:'start',direction:'auto',
  spans:[{text,language:'zh',fonts:['han'],fill:'#102030',size:5000}],
}})
const stream = {kind:'stream',padding:[0,0,0,0],gap:0}
const row = (id,...cells)=>({id,kind:'row',cells})
function letters() {
  const {design}=fixture()
  design.resources={han:atlas.resources.han}
  design.schema.root={record:{width:'int',height:'int',text:'string',other:'string'}}
  const section=design.outputs[0].body
  section.repeat={list:cel('root.items'),as:'cell',key:cel('cell')}
  section.header=row('head',auto('headText','海'))
  section.footer=fixed('foot',10000)
  section.body={...row('line',auto('first',cel('root.text')),auto('second',cel('root.other'))),split:'lines'}
  delete section.empty
  design.schema.root.record.items={list:'string',max:100}
  const out=design.outputs[0]
  Object.assign(out,{width:cel('root.width'),height:cel('root.height'),layout:structuredClone(stream),
    repeat:{list:cel('root.items'),as:'group',key:cel('group')}})
  const data={width:10000,height:40000,text:'海岸声音档案',other:'雨',items:['A']}
  return {design,data,out,section,body:section.body}
}
const composeLetters = design=>preparePublication(design,{han:bytes.han})

test('stream exchange vectors pin one-micrometre boundaries, columns, repeated edges and failures',()=>{
  assert.equal(vectors.version,'stream-vectors/0.5')
  for (const {height,pages} of vectors.layouts) {
    const {design,data}=fixture()
    design.outputs[0].height=height
    const r=preparePublication(design).compose(data)
    assert.equal(r.facts.sheet.contentPages,pages.length)
    assert.equal(r.paint.pages.length,pages.length)
    assert.deepEqual(pages.map((_,i)=>r.trace.filter(t=>t.page===i && t.fragment).map(frame)),pages)
    for(const t of rows(r,'line')){
      const actual=r.trace.filter(c=>c.page===t.page && c.keys.length===2 && c.keys[1]===t.keys[1] &&
        c.keys[0]===t.keys[0] && c.node!=='line')
      assert.deepEqual(actual.map(c=>[c.node,c.origin[0],c.box.width]),vectors.columns)
      const ops=r.paint.pages[t.page].ops.slice(t.paintRange.from,t.paintRange.to)
      assert.deepEqual(ops.map(o=>[o.x,o.y,o.width,o.height]),
        vectors.columns.map(([,x,w])=>[x,t.origin[1],w,t.box.height]))
    }
    for (const cat of rows(r,'category')) {
      const items=r.trace.filter(t=>t.fragment && t.page===cat.page && t.keys[0]===cat.keys[0])
      assert.equal(items[0].node,'head')
      assert.ok(items.length>1)
      assert.equal(cat.origin[1],items[0].origin[1])
      assert.equal(cat.origin[1]+cat.box.height,items.at(-1).origin[1]+items.at(-1).box.height)
      assert.equal(cat.paintRange.from,items[0].paintRange.from)
      assert.equal(cat.paintRange.to,items.at(-1).paintRange.to)
    }
  }
  for (const [pointer,value,phase,code,path] of vectors.failures) {
    const copy=fixture()
    const keys=pointer.slice(1).split('/'), last=keys.pop()
    keys.reduce((obj,key)=>obj[key],copy)[last]=value
    assert.throws(()=>preparePublication(copy.design).compose(copy.data),{phase,code,path},pointer)
  }
})

test('width controls actual line breaks, shared row fragments, source coverage and page count',()=>{
  const {design,data}=letters()
  const plan=composeLetters(design)
  for (const [width,lengths] of [[10000,[3,2,1]],[20000,[2,1]],[30000,[2]],[10000,[3,2,1]]]) {
    const r=plan.compose({...data,width})
    assert.equal(r.paint.pages.length,lengths.length)
    assert.deepEqual(rows(r,'first').map(t=>t.lines.length),lengths)
    assert.deepEqual(rows(r,'second').map(t=>t.slice),lengths.map((_,i)=>[+!!i,1]))
    assert.deepEqual(rows(r,'line').map(t=>t.box.height),lengths.map(n=>10000*n))
    assert.deepEqual(rows(r,'line').map(t=>t.fragment),
      lengths.map((_,i)=>({index:i,first:i===0,last:i===lengths.length-1})))
    assert.deepEqual(rows(r,'head').map(t=>t.page),lengths.map((_,i)=>i))
    assert.deepEqual(rows(r,'foot').map(t=>t.page),[lengths.length-1])
    assert.deepEqual(rows(r,'headText').map(t=>t.lines),lengths.map(()=>rows(r,'headText')[0].lines))
    let end=0
    for(const t of rows(r,'first')){
      assert.deepEqual(t.keys,['A','A'])
      assert.equal(t.slice[0],end)
      for(const [i,line] of t.lines.entries()){
        assert.equal(line.start,end)
        assert.deepEqual(line.interval,[0,10000*(i+1),width/2,10000])
        assert.equal(line.baseline,line.interval[1]+7000)
        end=line.consumedTo
        for(const {glyphs} of line.runs) for(const g of glyphs){
          const op=r.paint.pages[t.page].ops[g.op]
          assert.equal(op.op,'outline')
          assert.ok(g.op>=t.paintRange.from && g.op<t.paintRange.to)
          assert.deepEqual([op.x,op.y],[g.x,g.y])
          assert.ok(r.paint.outlines[op.ref].length)
        }
      }
      assert.equal(t.slice[1],end)
      assert.ok(t.origin[1]+t.box.height<=data.height)
    }
    assert.equal(end,data.text.length)
    const copied=JSON.parse(JSON.stringify(r.paint))
    validatePaint(copied)
    assert.deepEqual(encodeSVG(copied),encodeSVG(r.paint))
  }
})

test('hard breaks and terminal empty paragraphs keep contiguous logical source slices',()=>{
  const {design,data}=letters()
  const plan=composeLetters(design)
  const r=plan.compose({...data,height:30000,text:'海\n\n岸\n',other:''})
  const a=rows(r,'first'), b=rows(r,'second')
  assert.deepEqual(a.map(t=>t.slice),[[0,3],[3,5],[5,5]])
  assert.deepEqual(a.flatMap(t=>t.lines.map(l=>[l.start,l.end,l.consumedTo])),
    [[0,1,2],[2,2,3],[3,4,5],[5,5,5]])
  assert.ok(b.every(t=>!t.lines.length && t.slice[0]===0 && t.slice[1]===0))
})

test('nested sections repeat outer then inner headers, close footers in reverse and retain full key paths',()=>{
  const {design}=fixture(), out=design.outputs[0]
  const original=design.schema.root
  design.schema.root={list:{record:{id:'string',groups:original}},max:8}
  out.repeat.as='zone'
  out.repeat.key=cel('zone.id')
  out.body={id:'region',kind:'section',repeat:{list:cel('zone.groups'),as:'g',key:cel('g.id')},
    header:fixed('intro',1),footer:fixed('summary',1),body:out.body}
  out.height=10
  out.layout=stream
  const source=[{id:'Z',groups:[{id:'X',items:[{key:'a',h:3},{key:'b',h:3}]},{id:'Y',items:[{key:'a',h:3}]}]}]
  const r=preparePublication(design).compose(source)
  assert.deepEqual(r.paint.pages.map((_,i)=>r.trace.filter(t=>t.page===i && t.fragment).map(t=>t.node)),[
    ['intro','head','line'],['intro','head','line','foot'],['intro','head','line','foot','summary']
  ])
  assert.deepEqual(rows(r,'region').map(t=>t.box.height),[6,9,10])
  assert.deepEqual(rows(r,'category').map(t=>t.box.height),[5,8,8])
  assert.deepEqual(rows(r,'line').map(t=>t.keys),[['Z','X','a'],['Z','X','b'],['Z','Y','a']])
  assert.deepEqual(rows(r,'foot').map(t=>t.keys),[['Z','X'],['Z','Y']])
  assert.equal(rows(r,'summary')[0].page,rows(r,'line').at(-1).page)
  assert.equal(rows(r,'summary')[0].origin[1],9)
})

test('empty groups use their nearest fallback, with no stray headers and no inherited item',()=>{
  const {design}=fixture(), out=design.outputs[0]
  const empty=[{id:'empty',items:[]}]
  out.empty=fixed('none',1)
  const p=preparePublication(design)
  assert.deepEqual(p.compose(empty).trace.filter(t=>t.fragment).map(t=>t.node),['head','absent','foot'])
  assert.deepEqual(p.compose([]).trace.filter(t=>t.fragment).map(t=>t.node),['none'])
  delete out.body.empty
  const r=preparePublication(design).compose(empty)
  assert.deepEqual(r.trace.map(t=>[t.node,t.keys]),[['none',[]],['noneInk',[]]])
  out.empty.cells[0].height=cel('size(g.id)')
  assert.throws(()=>preparePublication(design),{code:'EXPR_TYPE'})
  delete out.empty
  assert.throws(()=>preparePublication(design).compose(empty),{phase:'layout',code:'EMPTY_STREAM',path:'/outputs/0'})
})

test('mixed automatic, fixed and fill heights reserve the tallest cell, padding and minimum only once',()=>{
  const {design,data,body,out}=letters()
  out.width=20000
  out.height=200000
  body.split='avoid'
  body.cells=[auto('story',cel('root.text')),{width:4000,height:25000,body:rect('fixed')},
    {width:5000,height:'fill',body:rect('fill')}]
  body.background=rect('panel')
  body.padding=[400,1100,400,1900]
  body.gap=100
  body.minHeight=29000
  const p=composeLetters(design)
  for(const [text,total] of [['海',29000],['海岸声音档案',33000],['海岸声音档案声音',43000]]) {
    const r=p.compose({...data,text})
    for (const id of ['panel','line']) assert.deepEqual(rows(r,id)[0].box,{width:20000,height:total})
    assert.deepEqual(rows(r,'story')[0].box,{width:10000,height:total-3000})
    assert.deepEqual(rows(r,'fill')[0].box,{width:5000,height:total-3000})
    assert.deepEqual(rows(r,'fixed')[0].box,{width:4000,height:25000})
    assert.deepEqual(rows(r,'fixed')[0].origin,[10500,11100])
    assert.equal(rows(r,'foot')[0].origin[1],10000+total)
  }
})

test('fractional columns match exact cumulative rational boundaries at tiny and maximal widths',()=>{
  const {design}=fixture(), out=design.outputs[0]
  design.schema.root={record:{width:'int',items:{list:'string',max:1}}}
  out.width=cel('root.width')
  out.layout=stream
  out.repeat={list:cel('root.items'),as:'v',key:cel('v')}
  for(const weights of [[1,1],[1,2,3],[3,5,2,1],[1,1024,1024],[1024,1,1024],[1024,1024,1]]) {
    out.body=row('line',{width:3,height:2,body:rect('fixed')},
      ...weights.map((fr,i)=>({width:{fr},height:'fill',body:rect('c'+i)})))
    out.body.gap=1
    const p=preparePublication(design)
    const total=BigInt(weights.reduce((a,b)=>a+b))
    for(const width of [...Array.from({length:32},(_,i)=>i+1),10000000]) {
      const run=()=>p.compose({width,items:['v']})
      const room=BigInt(width-3-weights.length)
      let numerator=0n
      const expected=weights.map(w=>{
        const before=numerator/total
        numerator+=room*BigInt(w)
        return Number(numerator/total-before)
      })
      if (expected.some(w=>w<1)) assert.throws(run,{code:'NO_SPACE'})
      else {
        const actual=run().paint.pages[0].ops
        assert.deepEqual(actual.map(op=>op.width),[3,...expected])
        assert.equal(actual.at(-1).x+actual.at(-1).width,width)
        for (let i=1;i<actual.length;i++) assert.equal(actual[i].x,actual[i-1].x+actual[i-1].width+1)
      }
    }
  }
})

test('split rows use whole bands on each page and keep an inseparable footer with the last band',()=>{
  const {design,data}=letters()
  const p=composeLetters(design)
  for(let cap=1;cap<=5;cap++) for(let n=1;n<=12;n++) {
    const run=()=>p.compose({...data,text:'海'.repeat(n),height:10000*(cap+1)})
    if(cap===1){
      assert.throws(run,{phase:'layout',code:'ROW_TOO_TALL',path:rowPath})
      continue
    }
    const r=run()
    const sizes=rows(r,'first').map(t=>t.lines.length)
    assert.equal(sizes.reduce((a,b)=>a+b),n)
    assert.equal(sizes.length,Math.ceil((n+1)/cap))
    assert.ok(sizes.every(m=>m>=1 && m<=cap))
    assert.ok(sizes.at(-1)<cap)
    assert.equal(rows(r,'foot').length,1)
    assert.equal(rows(r,'foot')[0].page,sizes.length-1)
    assert.equal(rows(r,'head').length,sizes.length)
  }
})

test('stream rejects ambiguous structure and dependencies on unmeasured sizes, page and child scope',()=>{
  const checks=[
    ['REQUIRED',({out})=>delete out.repeat],
    ['CELLS',({body})=>body.cells=[]],
    ['CELLS',({body})=>body.cells=Array.from({length:65},(_,i)=>auto('c'+i,'海'))],
    ['ROW_SPLIT',({section})=>section.header.split='lines'],
    ['ROW_SPLIT',({body})=>body.cells[0].height='fill'],
    ['AUTO_STORY',({body})=>body.cells[0].body.when=false],
    ['AUTO_STORY',({body})=>body.cells[0].body.frames=[[0,0,12,12]]],
    ['AUTO_STORY',({body})=>body.cells[0].body.writingMode='vertical-rl'],
    ['AUTO_STORY',({body})=>body.cells[0].body.figures=[]],
    ['AUTO_STORY',({body})=>body.cells[0].body.exclusions=[]],
    ['EXPR_TYPE',({body})=>body.cells[0].body.lineHeight=cel('box.height')],
    ['EXPR_TYPE',({body})=>body.minHeight=cel('box.width')],
    ['EXPR_TYPE',({body})=>body.cells[0].body.spans[0].text=cel('page.label')],
    ['EXPR_TYPE',({section})=>section.header.cells[0].body.spans[0].text=cel('cell')],
    ['TUPLE',({out})=>out.layout.padding=[0,0]],
    ['RANGE',({out})=>out.layout.maxPages=513],
    ['RANGE',({out})=>out.layout.pageMultiple=33],
    ['RANGE',({body})=>body.cells[0].width.fr=1025],
    ['UNKNOWN_FIELD',({body})=>body.when=false],
    ['NODE_ID',({body})=>body.cells[0].body.id=body.id],
  ]
  for (const [code,mutate] of checks) {
    const v=letters()
    mutate(v)
    assert.throws(()=>composeLetters(v.design),{phase:'compile',code},String(mutate))
  }
})

test('eight nested sections compose, a ninth is rejected at its own node',()=>{
  const {design,data}=fixture(), out=design.outputs[0]
  out.body=fixed('leaf',1)
  for (let i=1;i<=9;i++) {
    out.body={kind:'section',id:'level'+i,
      repeat:{list:cel('root'),as:'s'+i,key:cel('s'+i+'.id')},body:out.body}
    if (i===8) assert.deepEqual(rows(preparePublication(design).compose([data[0]]),'leaf')[0].keys,Array(9).fill('A'))
  }
  assert.throws(()=>preparePublication(design),{phase:'compile',code:'SECTION_DEPTH',path:'/outputs/0'+'/body'.repeat(9)})
})

test('measurement fails before assigning a page and invalid sizes do not poison the plan',()=>{
  const {design,data,body}=letters()
  const plan=composeLetters(design)
  assert.throws(()=>plan.compose({...data,width:9999}),{
    phase:'layout',code:'CELL_WIDTH',path:rowPath+'/cells/0/body/frames',sourceIndex:0,
    instance:{output:'sheet',node:'line',page:null,keys:['A','A']},
  })
  assert.throws(()=>plan.compose({...data,height:29999}),{phase:'layout',code:'ROW_TOO_TALL',path:rowPath})
  assert.equal(plan.compose(data).facts.sheet.contentPages,3)
  body.cells[0].body.lineHeight=cel('box.width * 2')
  const scaled=composeLetters(design)
  assert.equal(scaled.compose(data).facts.sheet.contentPages,3)
  assert.throws(()=>scaled.compose({...data,width:20000}),{
    phase:'layout',code:'ROW_LINE_HEIGHT',path:rowPath+'/cells/1/body/lineHeight',
  })
  body.split='avoid'
  body.cells[0].body.lineHeight=10000
  const atomic=composeLetters(design)
  assert.throws(()=>atomic.compose(data),{phase:'layout',code:'ROW_TOO_TALL',path:rowPath})
  assert.equal(atomic.compose({...data,width:30000}).facts.sheet.contentPages,1)
})

test('edge paint diagnostics identify the parent instance and its original source index',()=>{
  for(const [edge,node] of [['header','rail'],['footer','total']]){
    const {design,data}=fixture()
    design.outputs[0].body[edge].cells[0].body.fill=cel("g.id == 'C' ? 'bad' : '#123456'")
    assert.throws(()=>preparePublication(design).compose(data),{
      phase:'evaluate',path:'/outputs/0/body/'+edge+'/cells/0/body/fill',sourceIndex:2,
      instance:{output:'sheet',node,page:3,keys:['C']},
    })
  }
})

test('stream page limits include blank padding, with page bindings only on content backgrounds',()=>{
  const {design,data,out}=letters()
  out.layout.pageMultiple=4
  out.background={...rect('paper'),fill:cel("page.even ? '#AA0000' : '#0000AA'")}
  for(const maxPages of [2,3]){
    out.layout.maxPages=maxPages
    assert.throws(()=>composeLetters(design).compose(data),{phase:'layout',code:'STREAM_PAGE_LIMIT',path:'/outputs/0/layout'})
  }
  out.layout.maxPages=4
  const r=composeLetters(design).compose(data)
  assert.deepEqual(r.facts.sheet,{width:data.width,height:data.height,pages:4,contentPages:3})
  assert.deepEqual(r.paint.pages.slice(0,3).map(p=>p.ops[0].fill),['#0000AA','#AA0000','#0000AA'])
  assert.equal(r.paint.pages[3].ops.length,0)
  assert.ok(r.trace.every(t=>t.page<3))
})

test('stream shares the publication work, page, text and measured line budgets',()=>{
  const {design}=fixture(), out=design.outputs[0]
  design.schema.root={list:'string',max:100001}
  Object.assign(out,{width:1,height:1,layout:stream,repeat:{list:cel('root'),as:'v',key:cel('v')},body:fixed('one',1)})
  const plan=preparePublication(design), values=Array.from({length:513},(_,i)=>String(i))
  assert.equal(plan.compose(values.slice(1)).facts.sheet.pages,512)
  assert.throws(()=>plan.compose(values),{phase:'layout',code:'STREAM_PAGE_LIMIT',path:'/outputs/0/layout'})
  assert.throws(()=>plan.compose(Array(100001).fill('same')),{phase:'evaluate',code:'INSTANCE_LIMIT',path:'/outputs/0/repeat'})
  const v=letters(), textPlan=composeLetters(v.design)
  assert.throws(()=>textPlan.compose({...v.data,text:'海'.repeat(64001)}),{phase:'layout',code:'TEXT_LIMIT'})
  assert.throws(()=>textPlan.compose({...v.data,text:'\n'.repeat(50000)}),{phase:'layout',code:'LINE_LIMIT'})
})

test('padding and minima apply independently to every fragment and exact-fit gap',()=>{
  const {design,data,out,body}=letters()
  body.padding=[1000,1000,1000,2000]
  body.minHeight=23000
  body.gap=1000
  out.layout.gap=1000
  const plan=composeLetters(design)
  const source={...data,width:13000,height:45000,text:'海岸声音档',other:'海岸声音'}
  const r=plan.compose(source)
  assert.deepEqual(rows(r,'line').map(t=>[t.origin[1],t.box.height]),[[11000,33000],[11000,23000]])
  assert.deepEqual(rows(r,'second').map(t=>[t.origin,t.slice]),[[[7000,12000],[0,3]],[[7000,12000],[3,4]]])
  assert.equal(rows(r,'foot')[0].origin[1]+10000,45000)
  assert.throws(()=>plan.compose({...source,height:44999}),{phase:'layout',code:'ROW_TOO_TALL'})
})

test('filtered children retain original indices, recompute visible indices and can empty an entire section',()=>{
  const {design,data}=fixture(), out=design.outputs[0], section=out.body
  out.height=60
  section.repeat.where=cel('item.h >= 3')
  section.repeat.meta='m'
  section.body.cells[0].height=cel('m.sourceIndex * 10 + m.index + m.count')
  data[0].items.splice(1,0,{key:'skip',h:2})
  const plan=preparePublication(design)
  const r=plan.compose(data)
  assert.deepEqual(rows(r,'line').map(t=>[t.keys,t.box.height]),[[['A','x'],2],[['A','y'],23]])
  assert.deepEqual(rows(r,'absent').map(t=>t.keys),[['B'],['C']])
  data[0].items[1].key='x'
  assert.throws(()=>plan.compose(data),{
    phase:'evaluate',code:'DUPLICATE_OCCURRENCE',sourceIndex:1,
    instance:{output:'sheet',page:null,node:'category',keys:['A']},
  })
})
