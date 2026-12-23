// A data-only probe. No page creation, drawing, font I/O or floating-point money.
import { strict as assert } from 'node:assert'
import { performance } from 'node:perf_hooks'
import { preparePublication } from 'gen-paint/publish'

const plan=preparePublication({
  version:'design/0.5',expression:'cel-core/0.3',resources:{},
  schema:{version:'types/0.2',root:{list:{record:{
    x:{decimal:2,unit:'CNY'},group:'string',index:'int',
  }},max:10000}},
  outputs:[{id:'sheet',width:10,height:10,layout:{kind:'single'},body:{id:'g',kind:'group',children:[]}}],
  views:[{as:'v',item:'r',from:{cel:'root'},orderBy:[{value:{cel:'r.x'},direction:'desc'}],
    groupBy:{cel:'r.group'},aggregates:{net:{op:'sum',value:{cel:'r.x'}}}}],
})

const money=n=>(n<0?'-':'')+Math.floor(Math.abs(n)/100)+'.'+String(Math.abs(n)%100).padStart(2,'0')
const sums=new Map()
let total=0
const cents=Array.from({length:10000},(_,i)=>(i%8000*73471)%100003-50001)
const input=cents.map((n,index)=>{
  const group='a'+index%64
  sums.set(group,(sums.get(group)??0)+n)
  total+=n
  return {x:money(n),group,index}
})
const expected=input.map(r=>r.index).sort((a,b)=>cents[b]-cents[a] || a-b)
const times=[], warmups=5, samples=30
for(let i=0;i<warmups+samples;i++){
  const start=performance.now()
  const {v}=plan.evaluateViews(input)
  const elapsed=performance.now()-start
  if(i>=warmups) times.push(elapsed)
  assert.deepEqual(v.rows.map(r=>r.index),expected)
  assert.equal(v.total.net,money(total))
  assert.equal(v.total.count,input.length)
  assert.deepEqual(v.groups.map(g=>g.key),[...new Set(expected.map(i=>input[i].group))])
  for(const g of v.groups){
    assert.equal(g.total.net,money(sums.get(g.key)))
    assert.equal(g.total.count,g.rows.length)
  }
}
times.sort((a,b)=>a-b)
console.log(JSON.stringify({node:process.version,stage:'evaluateViews',rows:input.length,groups:sums.size,
  net:money(total),warmups,samples,p50Ms:times[14],p95Ms:times[28],repeatable:true},null,2))
