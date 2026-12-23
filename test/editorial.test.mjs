import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadExample } from '../examples/editorial.mjs'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG, encodeSVGRange } from 'gen-paint/paint'
import { readFileSync } from 'node:fs'
const v=JSON.parse(readFileSync(new URL('../conformance/editorial-vectors.json',import.meta.url)))
function example(name) {
  const {design,data,bytes}=loadExample(name)
  return {data,plan:preparePublication(design,bytes)}
}

function coverage(result,text) {
  const pieces=result.trace.filter(r=>r.slice)
  let cursor=0
  for(const part of pieces) {
    assert.equal(part.slice[0],cursor)
    for(const line of part.lines) {
      assert.equal(line.start,cursor)
      assert.ok(line.consumedTo>=line.end && line.end>=line.start)
      assert.ok(line.used<=line.interval[line.direction==='ttb'?3:2])
      if(line.spacing) {
        const {natural,compressed,stretched}=line.spacing
        assert.equal(line.advance,natural-compressed+stretched)
      }
      assert.equal(line.advance,line.runs.reduce((n,r)=>n+r.advance,0))
      cursor=line.consumedTo
    }
    assert.equal(part.slice[1],cursor)
  }
  assert.equal(cursor,text.length)
  return pieces.map(p=>p.slice[1])
}
test('magazine reflows the source once, hides first-page art and preserves text and trace',()=>{
  const {data,plan}=example('magazine')
  const copy=d=>d.field+d.voice+'\n'+d.en+d.fr+d.ar+d.end
  const r=plan.compose(data)
  assert.equal(r.paint.version,'paint/0.2')
  assert.deepEqual(coverage(r,copy(data)),v.magazine.ends)
  const again={...data,field:data.field.repeat(v.magazine.expandedCopies)}
  const longer=plan.compose(again)
  assert.equal(longer.facts.article.pages,v.magazine.expandedPages)
  coverage(longer,copy(again))
  const svgs=encodeSVG(longer.paint)
  assert.deepEqual([...encodeSVGRange(longer.paint,0,2),...encodeSVGRange(longer.paint,2,svgs.length)],svgs)
  assert.ok(svgs.every((s,i)=>s.includes('data:image/jpeg')===(i===0)))
  assert.deepEqual(plan.compose(data),r)
})
test('the book consumes whole sideways and combined spans before updating cover geometry',()=>{
  const {data,plan}=example('volume')
  const body=d=>d.preface+'一九九八年十月12日，'+d.partOne+d.partTwo+d.partThree+
    'AIR MAIL，这是最后一封航空信上的字。\n2026年。'+d.partFour
  const r=plan.compose(data)
  assert.deepEqual(coverage(r,body(data)),v.volume.ends)
  assert.equal(r.facts.inside.pages,v.volume.padded)
  assert.equal(r.facts.cover.width,v.volume.width)
  const mixed = r.trace.filter(t=>t.slice).flatMap(t=>t.lines.flatMap(l=>l.runs.filter(r=>r.orientation)))
  assert.deepEqual(mixed.map(run=>[run.orientation,body(data).slice(run.start,run.end)]),[
    ['combine','12'],['sideways','AIR MAIL'],['combine','2026']])
  for(const run of mixed.filter(r=>r.orientation==='combine')) assert.equal(run.advance,4940)
  const short={...data,partFour:'',partThree:'',partTwo:''}
  const next=plan.compose(short)
  coverage(next,body(short))
  assert.deepEqual([next.facts.inside.contentPages,next.facts.inside.pages,next.facts.cover.width],
    Object.values(v.volume.abridged))
})
test('festival recomputes constrained slots, retaining keys independent of data identity',()=>{
  const {data,plan}=example('festival')
  const r=plan.compose(data)
  assert.equal(Object.keys(data.events).length,v.festival.events)
  assert.equal(r.facts.passes.pages,v.festival.pages)
  const find=(r,node)=>r.trace.filter(t=>t.node===node)
  const serials=find(r,'serial')
  assert.equal(serials.length,v.festival.cards)
  assert.ok(serials.every(t=>t.instances.join()===v.festival.instances.join()))
  const wide=plan.compose({...data,width:v.festival.expandedWidth})
  const before=find(r,'name'),after=find(wide,'name')
  assert.equal(after[0].box.width-before[0].box.width,8000)
  assert.equal(after[1].origin[0]-before[1].origin[0],8000)
  assert.equal(find(wide,'serial')[0].box.width,serials[0].box.width)
  assert.throws(()=>plan.compose({...data,width:80000}),{code:'CONSTRAINT_BOUNDS'})
  const reversed=plan.compose({...data,slots:data.slots.toReversed()})
  assert.deepEqual(find(reversed,'serial').map(t=>t.keys[0]),data.slots.map(t=>t.id).toReversed())
  const lang=structuredClone(data)
  lang.events.e2.name.fr='LE TEMPS'
  const localized=plan.compose(lang)
  const glyphIds=r=>find(r,'translation').map(t=>t.lines.flatMap(l=>l.runs.flatMap(r=>r.glyphs.map(g=>g.id))).join(','))
  assert.deepEqual(glyphIds(r).flatMap((ids,i)=>ids!==glyphIds(localized)[i]?[i]:[]),[6])
  assert.throws(()=>plan.compose({...data,slots:[...data.slots,data.slots[0]]}),{code:'DUPLICATE_OCCURRENCE'})
  assert.deepEqual(plan.compose(data),r)
})

test('a turned span selects a single covering font, rejects unsupported text and stays vertical-only',()=>{
  const {design,data,bytes} = loadExample('magazine')
  const span = {text:'12 AIR',fonts:['arabic','latin'],size:5200,language:'en',fill:'#0F1122',orientation:'sideways'}
  const body = {kind:'story',id:'line',writingMode:'vertical-rl',frames:'box',direction:'auto',
    lineHeight:14000,baseline:7000,align:'start',spans:[span]}
  design.outputs = [{id:'proof',width:16000,height:100000,layout:{kind:'single'},body}]
  delete design.components
  const compose = ()=>preparePublication(design,bytes).compose(data)
  const runs = compose().trace[0].lines[0].runs
  assert.deepEqual(runs.map(r=>r.font),['latin'])
  span.fonts=['song']
  assert.throws(compose,{phase:'layout',code:'ORIENTATION_FONT'})
  span.fonts=['latin']
  for (const text of ['', ' A', 'A ', 'é', 'A'.repeat(129)]) {
    span.text=text
    assert.throws(compose,{phase:'layout',code:'SIDEWAYS_TEXT'})
  }
  span.orientation='combine'
  for (const text of ['','1e2','12345','２']) {
    span.text=text
    assert.throws(compose,{phase:'layout',code:'COMBINE_TEXT'})
  }
  body.writingMode='horizontal-tb'
  span.text='1'
  assert.throws(compose,{phase:'compile',code:'ORIENTATION'})
})
