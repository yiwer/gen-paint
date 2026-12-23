import test from 'node:test'
import assert from 'node:assert/strict'
import {preparePublication as prepare} from 'gen-paint/publish'
import vectors from '../conformance/container-vectors.json' with {type:'json'}
import {cards} from '../examples/cards.mjs'

const fresh=()=>structuredClone(vectors.design)
const data=vectors.cases[1].data
const ops=(plan,input=data)=>plan.compose(input).paint.pages[0].ops

test('track vectors, absent slots skip invalid geometry and consume no gap',()=>{
  const plan=prepare(fresh())
  for(const v of vectors.cases){
    if(v.error) assert.throws(()=>plan.compose(v.data),{code:v.error})
    else {
      const row=ops(plan,v.data)
      assert.deepEqual(row.map(r=>[r.x,r.width]),v.xWidth)
      assert.ok(row.every(r=>r.y===3 && r.height===28))
      if(v.data.accent) assert.equal(row[1].fill,v.data.accent.color)
    }
  }
})
test('prefix fractions tile odd extents without overlap, including large weights',()=>{
  const d=fresh(),out=d.outputs[0]
  out.body.children[0].fr=999
  for(const width of [35,71,10001,9999999]){
    out.width=width
    const plan=prepare(d)
    for(const weight of [1,33,1000]){
      const [a,b,c]=ops(plan,{...data,weight})
      assert.equal(a.width,5+Math.floor((width-35)*999/(999+weight)))
      assert.equal(a.x+a.width+3,b.x)
      assert.equal(b.x+b.width+3,c.x)
      assert.equal(c.x+c.width,width-4)
    }
  }
})
test('body visibility preserves space, fixed tracks leave trailing space',()=>{
  const d=fresh(), slots=d.outputs[0].body.children
  slots[1].body.when=false
  assert.deepEqual(ops(prepare(d)).map(r=>r.x),[2,46])
  slots.splice(2,1)
  slots.splice(0,1)
  delete slots[0].body.when
  assert.equal(ops(prepare(d))[0].width,11)
  slots[0].when=false
  assert.deepEqual(ops(prepare(d)),[])
})
test('exact field sets, nominal types, isolated scopes and version gate',()=>{
  for(const [change,code] of [
    [t=>t.size=1,'TRACK_SPEC'],[t=>t.fr=1001,'LITERAL'],
    [t=>delete t.body.args.style.fields.ink,'REQUIRED'],
    [t=>t.body.args.style.fields.extra=true,'UNKNOWN_FIELD'],
    [t=>t.body.args.style.fields.ink={cel:'root.width'},'BINDING_TYPE'],
    [t=>t.body.args.style.fields.ink={fields:{}},'BINDING_TYPE']
  ]){
    const d=fresh(), t=d.outputs[0].body.children[0]
    t.when=false
    change(t)
    assert.throws(()=>prepare(d),{code})
  }
  const d=fresh(),s=d.outputs[0].body.children[1].body
  const at='/outputs/0/body/children/1/body/body/args/style/fields/ink'
  const p=prepare(d)
  assert.deepEqual(p.describeBinding(at).scope.a,{record:{color:'string'}})
  assert.deepEqual(Object.keys(p.describeBinding('/components/Swatch/body/fill').scope).sort(),['box','props'])
  s.as='root'
  assert.throws(()=>prepare(d),{code:'SCOPE'})
  const old=fresh()
  old.version='design/0.6'
  assert.throws(()=>prepare(old),{code:'NODE_KIND'})
  old.outputs[0].body=old.outputs[0].body.children[0].body
  assert.throws(()=>prepare(old),{code:'REQUIRED'})
})
test('catalog maps nested pricing, distinguishes a zero offer from null and reclaims its row',()=>{
  const {design,bytes,data}=cards()
  const plan=prepare(design,bytes)
  const inspect=()=>{
    const row=plan.compose(data).trace.filter(t=>t.keys[0]==='B04')
    const name=row.find(t=>t.node==='name')
    return [name.box.height,...row.filter(t=>['sale','regular','special'].includes(t.node)).map(t=>t.node)]
  }
  assert.deepEqual(inspect(),[16500,'regular'])
  data.products.B04.offer='0.00'
  assert.deepEqual(inspect(),[10200,'special','sale'])
  design.components.Details.params.card.record.pricing.record.list.unit='USD'
  assert.throws(()=>prepare(design,bytes),{code:'BINDING_TYPE'})
})
test('optional branch has no alias leak, inactive branches are still checked',()=>{
  const d=fresh(), s=d.outputs[0].body.children[1].body
  s.empty=structuredClone(s.body)
  s.empty.id='fallback'
  assert.throws(()=>prepare(d),e=>e.phase==='compile' && e.path.includes('/empty/'))
  s.value={cel:'root'}
  assert.throws(()=>prepare(d),{code:'SCOPE_EMPTY'})
})
