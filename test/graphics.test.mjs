import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {preparePublication} from 'gen-paint/publish'
import {encodeSVG} from 'gen-paint/paint'
import {fixture,render} from '../examples/line-board/render.mjs'

const read=p=>readFileSync(new URL('../'+p,import.meta.url))
const v=JSON.parse(read('conformance/graphics-vectors.json'))
const {resources}=JSON.parse(read('examples/folio.design.json'))
const bytes=Object.fromEntries(Object.entries(resources).map(([id,r])=>[id,read('examples/'+r.uri)]))
const src=()=>structuredClone(v.design)
const cel=cel=>({cel})
const block=id=>({kind:'rect',id,x:0,y:0,width:cel('box.width'),height:cel('box.height'),fill:'#103050'})
const line=(text='山海',font='han')=>({id:'label',kind:'inline',direction:'auto',align:'start',baseline:7000,
  spans:[{text,fonts:[font],language:font==='arabic'?'ar':'zh',size:5000,fill:'#123456'}],minScale:400})
function draw(body,width=40000){
  const doc=src()
  doc.resources=resources
  Object.assign(doc.outputs[0],{body,width,height:10000})
  return preparePublication(doc,bytes).compose({})
}
const find=(r,id)=>r.trace.find(t=>t.node===id)
const attachment=(id,width=2000)=>({width,height:3000,gap:300,body:block(id)})

test('single run fits after reserving actual decoration and a following photograph',()=>{
  const a=v.inline
  const node={...line(a.text,a.font),padding:a.padding,background:block('mark'),after:{
    ...a.after,height:3000,baseline:2500,body:{...block('photo'),kind:'image',asset:'coast',fit:'cover'}
  }}
  delete node.after.body.fill
  const r=draw(node,a.width)
  const t=find(r,'label')
  assert.deepEqual(t.inline,{natural:a.natural,scale:a.scale,textBox:[300,0,a.used,10000],occupied:[0,0,a.width,10000]})
  assert.deepEqual(find(r,'photo').imageBox,[a.attachmentX,4500,2000,3000])
  assert.equal(find(r,'mark').box.width,8800)
  assert.equal(t.lines[0].runs[0].glyphs[1].x,4300)
  assert.ok(encodeSVG(r.paint)[0].includes('data:image/jpeg'))
  assert.deepEqual(encodeSVG(JSON.parse(JSON.stringify(r.paint))),encodeSVG(r.paint))
  assert.equal(find(draw(node,a.width-1),'label').inline.scale,799)
  node.minScale=800
  assert.throws(()=>draw(node,a.width-1),{phase:'layout',code:'INLINE_WIDTH'})
})

test('actual shaped width, not string length, controls follow position and compression',()=>{
  const sample=text=>draw({...line(text,'latin'),after:attachment('tag')},14800)
  const narrow=sample('iiii'),wide=sample('WWWW')
  assert.ok(find(narrow,'tag').origin[0]<find(wide,'tag').origin[0])
  assert.equal(find(narrow,'label').inline.scale,1000)
  assert.ok(find(wide,'label').inline.scale<1000)
  const hidden=draw({...line(),after:{...attachment('tag'),when:false,width:cel('1 / 0')}},10000)
  assert.equal(find(hidden,'tag'),undefined)
  assert.equal(find(hidden,'label').inline.scale,1000)
  assert.equal(find(draw({...line(),maxScale:1700,textLimit:15234}),'label').inline.scale,1523)
})

test('RTL swaps logical attachments and aligns the entire unit to the right',()=>{
  const r=draw({...line('سلام','arabic'),before:attachment('a'),after:attachment('b',4000)})
  const t=find(r,'label'),[x,,w]=t.inline.textBox
  assert.equal(t.lines[0].direction,'rtl')
  assert.equal(find(r,'a').origin[0],38000)
  assert.equal(find(r,'b').origin[0],x-4300)
  assert.equal(x+w,37700)
  assert.equal(find(draw({...line(),align:'center'}),'label').inline.textBox[0],15000)
  assert.equal(find(draw({...line(),align:'end'}),'label').inline.textBox[0],30000)
})

test('mixed spans preserve source ranges, and scaled outline hulls remain in the text band',()=>{
  const node=line('山')
  node.spans.push(...line('office','latin').spans)
  for(const scale of [403,731,999,1000,1001,1543,2300]){
    const r=draw({...node,minScale:scale,maxScale:scale},95000),t=find(r,'label')
    const [x,,width]=t.inline.textBox
    assert.deepEqual(t.spanRanges,[[0,1],[1,7]])
    for(const op of r.paint.pages[0].ops){
      for(const cmd of r.paint.outlines[op.ref])for(let j=1;j<cmd.length;j+=2){
        assert.ok(op.x+cmd[j]>=x&&op.x+cmd[j]<=x+width)
      }
    }
  }
})

test('impossible lines and baseline attachments fail instead of clipping',()=>{
  for(const [node,code] of [[line('山\n海'),'INLINE_TEXT'],[line(''),'INLINE_TEXT'],
    [{...line(),minScale:1500},'INLINE_SCALE'],[{...line(),after:{...attachment('tag'),baseline:3999}},'INLINE_ATTACHMENT'],
    [{...line(),before:{...attachment('tag'),height:12000}},'INLINE_ATTACHMENT'],
    [{...line(),minScale:99},'LITERAL']])assert.throws(()=>draw(node),{code})
})

test('pattern uses cumulative positions, stable keys and local viewBox coordinates',()=>{
  const doc=src()
  const r=preparePublication(doc).compose({})
  const tiles=r.trace.filter(t=>t.node==='flag')
  assert.deepEqual(tiles.map(t=>t.origin),v.tiles)
  assert.deepEqual(tiles.map(t=>t.keys[0]),['0,0','0,1','0,2','1,0','1,1','1,2'])
  assert.deepEqual(tiles[0].vectorBox,[2,0,15,15])
  const {ops}=r.paint.pages[0]
  assert.deepEqual(ops[0].commands,v.first)
  assert.deepEqual(ops.at(-1).commands,v.last)
  assert.deepEqual(ops.map(o=>o.fill),Array(3).fill(['#0055AA','#FECC00']).flat())
  const p=doc.outputs[0].body
  Object.assign(p,{rows:1,columns:1})
  p.body.fit='stretch'
  assert.deepEqual(find(preparePublication(doc).compose({}),'flag').vectorBox,[40,13,20,15])
})

test('geometry and expansion checks are versioned, including hidden layers',()=>{
  for(const [patch,code] of [
    [p=>p.rows=4096,'PATTERN_LIMIT'],[p=>p.columns=83,'NO_SPACE'],
    [p=>p.body.layers[0].commands[1][1]=6,'VECTOR_BOUNDS'],
    [p=>p.body.layers.push({...p.body.layers[0],when:false,commands:[['Z'],['Z']]}),'PATH_SEQUENCE'],
    [p=>p.body.fit='crop','VECTOR_FIT'],[p=>p.meta='root','SCOPE']
  ]){
    const d=src()
    patch(d.outputs[0].body)
    assert.throws(()=>preparePublication(d).compose({}),{code})
  }
  const old=src()
  old.version='design/0.5'
  assert.throws(()=>preparePublication(old),{code:'NODE_KIND'})
})

test('signage uses three text faces, continuous metrics and vector-only symbols',()=>{
  const d=fixture('demo')
  const r=render(d)
  assert.equal(r.trace.filter(t=>t.node==='arrowInk').length,48)
  assert.equal(r.trace.filter(t=>t.node==='name').length,24)
  assert.ok(r.trace.some(t=>t.node==='name'&&t.inline.scale!==1000))
  assert.deepEqual(r.trace.filter(t=>t.node==='highlight'&&t.visible).map(t=>t.keys),[['v14']])
  assert.ok(r.trace.every(t=>!t.lines||t.lines.every(l=>l.runs.every(s=>['regular','bold','route'].includes(s.font)))))
  const labels=new Set()
  for(const n of [123,456,789,900]){
    d.network.lines.M326.number=n
    const alt=render(d)
    const [line]=alt.trace.find(t=>t.node==='number').lines
    assert.deepEqual(line.runs.map(run=>run.font),['route'])
    const {glyphs}=line.runs[0]
    assert.equal(glyphs.length,4)
    assert.ok(glyphs.every(g=>g.y===line.baseline))
    labels.add(glyphs.map(g=>g.id).join(','))
  }
  assert.equal(labels.size,4)
})
