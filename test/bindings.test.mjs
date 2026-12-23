import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG, validatePaint } from 'gen-paint/paint'
import { loadAtlas } from '../examples/atlas.mjs'
import { loadExample } from '../examples/editorial.mjs'

const vectors = JSON.parse(readFileSync(new URL('../conformance/binding-vectors.json',import.meta.url)))
const fixture = ()=>structuredClone(vectors)
const cel = source=>({cel:source})

test('binding vectors distinguish property, expression and layout diagnostics',()=>{
  const {design,data,expected,failures}=fixture()
  const {trace,paint}=preparePublication(design).compose(data)
  const actual=trace.filter(t=>t.node==='cell').map(t=>{
    const op=paint.pages[t.page].ops[t.paintRange.from]
    return [t.page,t.keys[0],op.x,op.width,op.height,op.fill]
  })
  assert.deepEqual(actual,expected)
  for(const [pointer,value,phase,code,path,sourceIndex] of failures){
    const copy=fixture()
    const keys=pointer.slice(1).split('/'), prop=keys.pop()
    keys.reduce((value,name)=>value[name],copy)[prop]=value
    assert.throws(()=>preparePublication(copy.design).compose(copy.data),error=>{
      assert.deepEqual([error.phase,error.code,error.path,error.sourceIndex],[phase,code,path,sourceIndex],pointer)
      return true
    })
  }
})

test('grid empty skips cell layout, keeps page decorations and pads only after the fallback',()=>{
  const {design,data}=fixture(), out=design.outputs[0]
  out.layout.pageMultiple=4
  out.layout.padding[1]=cel('1 / root.cols')
  out.empty.when=cel("page.first && page.label == '1'")
  out.background={...out.empty,id:'paper',fill:'#FFFFFF'}
  const plan=preparePublication(design)
  const empty={cols:0,list:[{id:'no',n:-1}]}
  const result=plan.compose(empty)
  assert.deepEqual(result.facts.cards,{width:203,height:90,pages:4,contentPages:1})
  assert.deepEqual(result.paint.pages.map(p=>p.ops.length),[2,0,0,0])
  assert.deepEqual(result.trace.map(t=>[t.node,t.box.width,t.keys]),[['paper',203,[]],['none',203,[]]])
  delete out.empty
  assert.throws(()=>preparePublication(design).compose(empty),{code:'EMPTY_GRID'})
  assert.equal(plan.compose(data).facts.cards.contentPages,2)
})

test('let bindings execute in order, stay local and respect their own visibility',()=>{
  const {design,data}=fixture(), out=design.outputs[0], node=out.body
  node.when=false
  node.bindings.push({as:'unused',value:cel('1 / 0')})
  assert.equal(preparePublication(design).compose(data).paint.pages[0].ops.length,0)
  node.when=true
  assert.throws(()=>preparePublication(design).compose(data),{
    code:'DIV_ZERO',path:'/outputs/0/body/bindings/2/value/cel',sourceIndex:0,
    instance:{node:'values',page:0,keys:['A'],output:'cards'}
  })
  node.when=cel('rank > 0')
  assert.throws(()=>preparePublication(design),{code:'EXPR_TYPE'})
  node.when=true
  node.bindings.length=0
  assert.throws(()=>preparePublication(design),{code:'LET_BINDINGS'})
  const definitions=prefix=>Array.from({length:32},(_,i)=>({as:prefix+i,value:cel('1')}))
  node.bindings=definitions('v')
  node.body={kind:'let',id:'inner',bindings:definitions('x'),body:node.body}
  assert.throws(()=>preparePublication(design),{code:'SCOPE_LIMIT',path:'/outputs/0/body/body/bindings/26/as'})
})

test('descriptions come from the compiled scope and never return mutable plan internals',()=>{
  const {design,data}=fixture()
  const plan=preparePublication(design)
  const path='/outputs/0/body/bindings/1/value'
  const info=plan.describeBinding(path)
  assert.deepEqual(Object.keys(info.scope).sort(),['box','facts','page','pos','rank','root','row'])
  assert.equal(info.type,'int')
  assert.equal(info.source,'rank + pos.sourceIndex + row.n')
  info.scope.root.record.cols='bool'
  design.outputs[0].body.bindings[1].value.cel='false'
  assert.equal(plan.describeBinding(path).scope.root.record.cols,'int')
  assert.equal(plan.describeBinding(path).source,'rank + pos.sourceIndex + row.n')
  assert.equal(plan.describeBinding(path+'/cel'),undefined)
  assert.equal(plan.describeBinding('/outputs/0/width'),undefined)
  assert.ok(Object.isFrozen(plan.bindingPaths))
  assert.deepEqual(plan.bindingPaths,[...new Set(plan.bindingPaths)].sort())
  assert.equal(plan.compose(data).paint.pages[0].ops[0].height,5)
})

test('component arguments retain nominal keys and structural collection bounds',()=>{
  const {design,data}=fixture()
  const id={id:'Station'}
  const fields=design.schema.root.record.list.list.record
  fields.id=id
  design.components={Tile:{params:{selected:id,table:{key:id,map:'string',max:8}},
    body:{id:'draw',kind:'rect',x:0,y:0,width:1,height:1,fill:cel('props.table[props.selected]')}}}
  design.schema.root.record.colors={map:'string',key:id,max:8}
  const args={selected:cel('row.id'),table:cel('root.colors')}
  design.outputs[0].body={kind:'use',id:'launch',component:'Tile',args}
  data.colors={A:'#ABCDEF',C:'#333333',D:'#123456'}
  const plan=preparePublication(design)
  assert.equal(plan.compose(data).paint.pages[0].ops[0].fill,'#ABCDEF')
  assert.deepEqual(Object.keys(plan.describeBinding('/components/Tile/body/fill').scope).sort(),['box','props'])
  args.selected='A'
  assert.throws(()=>preparePublication(design),{code:'LITERAL'})
  args.selected=cel('row.id')
  const params=design.components.Tile.params
  params.table.max=9
  assert.throws(()=>preparePublication(design),{code:'BINDING_TYPE',path:'/outputs/0/body/args/table'})
  params.table.max=8
  fields.id={id:'Trip'}
  assert.throws(()=>preparePublication(design),{code:'BINDING_TYPE',path:'/outputs/0/body/args/selected'})
})

test('geometry-dependent metrics are bound once per story, gutters once per visible figure',()=>{
  const {design,data,bytes}=loadExample('magazine')
  const story=design.outputs[0].body
  const old=preparePublication(design,bytes).compose(data)
  design.version='design/0.4'
  design.expression='cel-core/0.2'
  story.lineHeight=cel(String(story.lineHeight))
  story.baseline=cel(String(story.baseline))
  for(const span of story.spans) span.size=cel(String(span.size))
  const gutter=story.figures[0].gutter
  gutter[0]=cel('page.first ? '+gutter[0]+' : 1 / 0')
  const plan=preparePublication(design,bytes)
  assert.deepEqual(plan.compose(data),old)
  assert.ok(!Object.hasOwn(plan.describeBinding('/outputs/0/body/lineHeight').scope,'page'))
  story.baseline=cel('999999')
  assert.throws(()=>preparePublication(design,bytes).compose(data),{code:'BASELINE_RANGE',phase:'layout'})
  story.baseline=cel('page.number')
  assert.throws(()=>preparePublication(design,bytes),{code:'EXPR_TYPE'})
})

test('gradient and stroke are checked after binding, including geometric relations and ink',()=>{
  const {design,data}=fixture()
  const node=design.outputs[0].body.body
  node.fill={kind:'linear',x1:cel('row.n'),x2:cel('box.width'),from:cel("'#00ff00'"),to:'#FF0000'}
  const first=preparePublication(design).compose(data).paint.pages[0]
  assert.equal(first.ops[1].fill.x1,110)
  assert.equal(first.ops[1].fill.x2,202)
  node.fill.x2=cel('row.n')
  assert.throws(()=>preparePublication(design).compose(data),{code:'GRADIENT_RANGE',phase:'layout'})
  node.fill.x1=8
  node.fill.x2=4
  assert.throws(()=>preparePublication(design),{code:'GRADIENT_RANGE',phase:'compile'})
  const stroke={width:cel('row.n'),color:cel("'#112233'"),join:'round',cap:'round'}
  design.outputs[0].body.body={id:'line',kind:'path',x:5,y:5,fill:'none',commands:[['M',0,0],['L',20,20]],
    fillRule:'evenodd',stroke}
  assert.equal(preparePublication(design).compose(data).paint.pages[1].ops[0].stroke.width,9)
  stroke.width=cel('row.n * 2')
  assert.throws(()=>preparePublication(design).compose(data),{code:'OVERFLOW',sourceIndex:2})
  stroke.width=cel('0')
  assert.throws(()=>preparePublication(design).compose(data),{code:'PROPERTY_RANGE',phase:'evaluate'})
  stroke.color=cel('row.n')
  assert.throws(()=>preparePublication(design),{code:'BINDING_TYPE'})
})

test('sound atlas keeps stable identities under pagination, translation, selection and row changes',()=>{
  const {design,data,bytes}=loadAtlas()
  const plan=preparePublication(design,bytes)
  const baseline=plan.compose(data)
  const rows=(r,name)=>r.trace.filter(t=>t.node===name)
  const bars=r=>rows(r,'wave')
  assert.equal(plan.bindingPaths.length,63)
  assert.equal(bars(baseline).length,279)
  const single=plan.compose({...data,columns:1})
  assert.equal(single.facts.atlas.contentPages,4)
  assert.deepEqual(bars(single).map(t=>t.keys),bars(baseline).map(t=>t.keys))
  const reverse=plan.compose({...data,sessions:data.sessions.toReversed()})
  const order=r=>rows(r,'record').map(t=>t.keys[0])
  assert.deepEqual(order(reverse),order(baseline).reverse())
  assert.equal(rows(plan.compose({...data,minLevel:90}),'noSignal').length,3)
  assert.equal(rows(plan.compose({...data,minLevel:101}),'noSignal').length,8)
  assert.equal(rows(plan.compose({...data,sessions:[]}),'noSessions').length,1)
  const translated=plan.compose({...data,lang:'fr'})
  const glyphs=r=>rows(r,'translation').map(t=>t.lines[0].runs.flatMap(run=>run.glyphs.map(g=>g.id)))
  assert.deepEqual(glyphs(translated)[4],glyphs(baseline)[4])
  assert.notDeepEqual(glyphs(translated)[1],glyphs(baseline)[1])
  const replay=JSON.parse(JSON.stringify(baseline.paint))
  validatePaint(replay)
  assert.deepEqual(encodeSVG(replay),encodeSVG(plan.compose(data).paint))
})

test('the binding example runs as printed and a missing translation uses the declared fallback',()=>{
  const doc=readFileSync(new URL('../spec/bindings.md',import.meta.url),'utf8')
  const fence=String.fromCharCode(96).repeat(3)
  const body=JSON.parse(doc.split(fence+'json')[1].split(fence)[0])
  const {design,bytes}=loadAtlas()
  design.schema.root={record:{lang:'string',names:{map:'string',key:'string',max:4}}}
  design.outputs=[{id:'example',width:180000,height:16000,layout:{kind:'single'},body}]
  delete design.components
  const plan=preparePublication(design,bytes)
  const names={en:'Signal'}
  assert.deepEqual(plan.compose({names,lang:'en'}),plan.compose({names,lang:'fr'}))
  assert.throws(()=>plan.compose({names:{},lang:'fr'}),{code:'MAP_KEY_MISSING',
    path:'/outputs/0/body/bindings/0/value/cel'})
})

test('explicit 0.3 migration leaves a component-heavy paginated design unchanged',()=>{
  const {design,data,bytes}=loadExample('festival')
  const old=preparePublication(design,bytes)
  assert.ok(!Object.hasOwn(old,'bindingPaths'))
  design.version='design/0.4'
  design.expression='cel-core/0.2'
  assert.throws(()=>preparePublication(design,bytes),{code:'OBJECT',path:'/outputs/0/repeat/list'})
  const loop=design.outputs[0].repeat
  for(const key of ['list','key']) loop[key]=cel(loop[key])
  assert.deepEqual(preparePublication(design,bytes).compose(data),old.compose(data))
})
