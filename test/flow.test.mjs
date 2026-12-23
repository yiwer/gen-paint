import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
import { DesignError } from 'gen-paint'
import { loadExample } from '../examples/editorial.mjs'

const fixture = loadExample('volume')
const han = readFileSync(new URL('../examples/assets/fonts/han.ttf',import.meta.url))
const resource = JSON.parse(readFileSync(new URL('../examples/folio.design.json',import.meta.url))).resources.han
const span = {fonts:['han'],language:'zh',size:10000,text:{cel:'root'},fill:'#273A51'}
const columns = rows=>[[0,0,10000,rows*20000]]
function example(options={},rows=4,extra={}) {
  const body = {kind:'story',id:'story',lineHeight:20000,baseline:15000,align:'start',direction:'auto',
    frames:columns(rows),spans:[span],...extra}
  return {version:'design/0.3',expression:'cel-core/0.1',schema:{version:'types/0.1',root:'string'},
    resources:{han:resource},outputs:[{id:'out',width:80000,height:200000,body,layout:{kind:'flow',...options}}]}
}
const plan=(...args)=>preparePublication(example(...args),{han})
const lines = r=>r.trace.map(t=>t.lines.length)
const error = (fn,phase,code,path,page)=>assert.throws(fn,e=>{
  assert.ok(e instanceof DesignError)
  assert.equal(e.phase,phase,e.message)
  assert.equal(e.code,code,e.message)
  if (path) assert.equal(e.path,path)
  if (page!==undefined) assert.equal(e.instance.page,page)
  return true
})

test('bounded paragraph search retracts a locally valid split across three pages',()=>{
  const result = plan({firstFrames:columns(3),orphans:2,widows:2},2).compose('山'.repeat(6))
  assert.deepEqual(lines(result),[2,2,2])
  assert.deepEqual(result.trace.map(t=>t.slice),[[0,2],[2,4],[4,6]])
  assert.deepEqual(result.paint.pages.map(p=>p.ops.length),[2,2,2])
  assert.deepEqual(lines(plan({orphans:3,widows:3}).compose('山'.repeat(9))),[3,3,3])
})

test('a blocked column and a short band are skipped without losing the next column',()=>{
  const layout={orphans:2,widows:2,evenFrames:[[0,0,10000,10000],[20000,0,10000,80000]]}
  const r = plan(layout).compose('山'.repeat(8))
  assert.deepEqual(lines(r),[4,4])
  assert.ok(r.trace[1].lines.every(l=>l.frame===1))
  const more = plan({},4,{frames:[...columns(4),[22000,0,10000,80000]],exclusions:columns(4)}).compose('山'.repeat(5))
  assert.deepEqual(lines(more),[4,1])
  assert.ok(more.trace.every(t=>t.lines.every(l=>l.frame===1)))
})

test('paragraph boundaries and explicit blank lines have unambiguous source coverage',()=>{
  const compose = plan({orphans:2,widows:2}).compose
  assert.deepEqual(lines(compose('山山山\n海海海')),[3,3])
  const s='山\n\n海\n\n'
  const out=compose(s)
  assert.deepEqual(lines(out),[4,1])
  assert.deepEqual(out.trace.map(t=>t.slice),[[0,6],[6,6]])
  assert.deepEqual(compose('').trace[0].slice,[0,0])
  assert.deepEqual(compose('山').trace[0].slice,[0,1])
})

test('page limit counts padding, and failed attempts do not mutate the next composition',()=>{
  const p=plan({maxPages:4,pageMultiple:4})
  error(()=>p.compose('海'.repeat(17)),'layout','FLOW_PAGE_LIMIT','/outputs/0/layout')
  const r=p.compose('海'.repeat(5))
  assert.deepEqual(r.facts.out,{width:80000,height:200000,contentPages:2,pages:4})
  assert.deepEqual(r.paint.pages.map(p=>p.ops.length),[4,1,0,0])
  assert.equal(r.trace.length,2)
  error(()=>plan({maxPages:3,pageMultiple:4}).compose('山'),'layout','FLOW_PAGE_LIMIT')
})

test('no-progress and impossible keeps produce diagnostics without empty pages',()=>{
  error(()=>plan({},1,{exclusions:columns(4)}).compose('山'),'layout','FLOW_STALLED','/outputs/0/body',0)
  error(()=>plan({orphans:3,widows:3},2).compose('山山山'),'layout','FLOW_KEEP')
  error(()=>plan({orphans:2,widows:2},2).compose('山山山'),'layout','FLOW_KEEP')
  error(()=>plan({firstFrames:[[0,0,81000,90000]]}).compose('山'),'layout','OVERFLOW','/outputs/0/layout/firstFrames',0)
  error(()=>plan({evenFrames:[[0,0,10000,300000]]},1).compose('山山'),'layout','OVERFLOW','/outputs/0/layout/evenFrames',1)
})

test('speculative shaping reports the fragment that actually failed',()=>{
  const spans=[{...span,text:'山山'},{...span,size:20000,text:'海海'}]
  for(const widows of [1,2]) {
    error(()=>plan({widows,evenFrames:[[0,0,20000,40000]]},2,{spans}).compose(''),
      'layout','INK_OVERFLOW','/outputs/0/body/baseline',1)
  }
})
test('flow spans have a stable scope and reject page-dependent text',()=>{
  error(()=>plan({},3,{spans:[{...span,text:{cel:'page.label'}}]}),'compile','EXPR_TYPE')
  error(()=>plan({},3,{when:true}),'compile','FLOW_BODY')
  error(()=>plan({widows:0}),'compile','RANGE')
  const old=example()
  old.version='design/0.2'
  error(()=>preparePublication(old,{han}),'compile','LAYOUT_KIND')
})
test('per-page backgrounds and the cover see only committed geometry and facts',()=>{
  const {design,bytes,data}=fixture
  const p=preparePublication(design,bytes)
  const old=p.compose(data)
  const changed=p.compose({...data,partFour:'',partThree:'',partTwo:''})
  assert.equal(old.facts.inside.contentPages,5)
  assert.equal(old.facts.inside.pages,8)
  assert.equal(changed.facts.inside.pages,4)
  for(const r of [old,changed]){
    const {inside,cover}=r.facts
    assert.equal(cover.width,240000+inside.pages*80)
    assert.equal(r.paint.pages[0].width,cover.width)
    assert.equal(r.paint.pages.length,1+inside.pages)
    const fragments=r.trace.filter(t=>t.node==='letters')
    assert.equal(fragments.length,inside.contentPages)
    const numeric=r.trace.filter(t=>t.node==='pageNumber')
    assert.equal(numeric.length,inside.contentPages)
    assert.ok(numeric.every(t=>t.instances[0]==='head'))
    assert.ok(r.paint.pages.slice(1+inside.contentPages).every(page=>!page.ops.length))
  }
})

test('interchange profiles select the longest globally feasible prefix of each paragraph',()=>{
  const vectors=JSON.parse(readFileSync(new URL('../conformance/editorial-vectors.json',import.meta.url)))
  for(const {first,rest,min,characters,lines:expected,error:code} of vectors.flow) {
    const p=plan({firstFrames:columns(first),widows:min,orphans:min},rest)
    const call=()=>p.compose('山'.repeat(characters))
    if(code) error(call,'layout',code)
    else assert.deepEqual(lines(call()),expected)
  }
})

// Independent integer partition oracle: one ideograph per band, no ink overhang.
test('540 small stories agree with an independent feasible-partition enumeration',()=>{
  for(let capacity=1;capacity<=4;capacity++) for(let o=1;o<=3;o++) for(let w=1;w<=3;w++) {
    const p=plan({orphans:o,widows:w},capacity)
    function enumerate(n,first=true) {
      if(n<=capacity) return first || n>=w ? [n] : undefined
      for(let k=capacity;k>=Math.max(o,first?1:w);k--){
        const rest=enumerate(n-k,false)
        if(rest) return [k,...rest]
      }
    }
    for(let n=1;n<=15;n++) {
      const expected=enumerate(n), actual=()=>p.compose('山'.repeat(n))
      if(expected) assert.deepEqual(lines(actual()),expected)
      else error(actual,'layout','FLOW_KEEP')
    }
  }
})
