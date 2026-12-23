import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
import { compileViews } from '../src/views.mjs'
import { dynamic, snapshot } from '../src/core.mjs'
import { checkData, meter } from '../src/values.mjs'

const vectors = JSON.parse(readFileSync(new URL('../conformance/view-vectors.json',import.meta.url)))
const cel = cel=>({cel})
const wire = value=>JSON.parse(JSON.stringify(value))
const rect = {id:'mark',kind:'rect',x:0,y:0,width:1,height:1,fill:'#122334'}
const output = {id:'report',width:120,height:60,layout:{kind:'single'},body:rect}
function prepare(root,views,outputs=[output]) {
  return preparePublication({
    version:'design/0.5',schema:{version:'types/0.2',root},expression:'cel-core/0.3',resources:{},
    views,outputs,
  })
}
const view = {as:'items',from:cel('root'),item:'row'}
const integerList = {list:'int',max:40}

test('the printed sales example handles multiple occurrences, refunds and an absent SKU',()=>{
  const doc = readFileSync(new URL('../spec/views.md',import.meta.url),'utf8')
  const fence = String.fromCharCode(96).repeat(3)
  const sales = JSON.parse(doc.split(fence+'json')[1].split(fence)[0])
  const plan = prepare(vectors.root,[sales])
  const result = plan.evaluateViews(vectors.input).sales
  assert.deepEqual(result.groups.map(g=>[g.key,g.total.net]),[['Z','26.00'],['A','1.50']])
  assert.equal(result.total.net,'27.50')
})

test('view interchange checks every projected value, partition, aggregate and diagnostic',()=>{
  const {root,views,input,expected,failures} = vectors
  assert.deepEqual(wire(prepare(root,views).evaluateViews(input)),expected)
  for (const [pointer,value,phase,code,path,sourceIndex] of failures) {
    const fixture = structuredClone(vectors)
    const keys = pointer.slice(1).split('/'), last = keys.pop()
    keys.reduce((o,k)=>o[k],fixture)[last] = value
    assert.throws(()=>prepare(fixture.root,fixture.views).evaluateViews(fixture.input),error=>{
      assert.deepEqual([error.phase,error.code,error.path,error.sourceIndex],[phase,code,path,sourceIndex],pointer)
      return true
    })
  }
})

test('the same views feed paging, empty fallbacks and CEL introspection before geometry',()=>{
  const {root,views,input} = vectors
  const plan = prepare(root,views,[{...output,layout:{kind:'grid',rows:1,columns:1,padding:[0,0,0,0],gap:[0,0]},
    repeat:{list:cel('views.entries.groups'),as:'batch',key:cel('batch.key')},
    body:{...rect,width:cel('batch.total.count'),height:cel('views.entries.total.count')},
    empty:{...rect,id:'empty',width:cel('size(views.entries.rows) + 1')},
  }])
  assert.deepEqual(Object.keys(plan.describeBinding('/views/0/from').scope).sort(),['root','views'])
  const {scope} = plan.describeBinding('/views/0/aggregates/net/value')
  assert.deepEqual(Object.keys(scope).sort(),['r','root','views'])
  assert.deepEqual(Object.keys(plan.describeBinding('/views/1/from').scope.views.record),['entries'])
  assert.deepEqual(plan.describeBinding('/outputs/0/repeat/list').type.max,root.record.lines.max)
  const r = plan.compose(input)
  assert.deepEqual(r.trace.map(x=>x.keys),[['Z'],['A']])
  assert.deepEqual(r.paint.pages.map(p=>[p.ops[0].width,p.ops[0].height]),[[2,5],[3,5]])
  const none = {...input,lines:[]}
  const {entries} = plan.evaluateViews(none)
  assert.deepEqual(wire(entries),{rows:[],groups:[],total:{net:'0.00',count:0,low:null,last:null}})
  assert.equal(plan.compose(none).trace[0].node,'empty')
  assert.deepEqual(r,plan.compose(input))
})

test('CEL evaluation and query metering are deterministic and include both copies of grouped rows',()=>{
  const {root,views,input,expected,cost} = vectors
  const bindings = Object.assign(new Map(),{version:'cel-core/0.3'})
  const plan = compileViews(views,{root,[dynamic]:bindings})
  const snapshotRoot = snapshot(input,'data')
  function run(celCost,queryCost) {
    const shared = {remaining:celCost,sizes:new WeakMap()}
    const result = plan.evaluate({root:snapshotRoot,[meter]:shared},{
      query(n,path) {
        queryCost -= n
        if (queryCost<0) throw Object.assign(new Error('query'),{code:'QUERY_LIMIT',path})
      },
    })
    assert.equal(queryCost,0)
    assert.equal(shared.remaining,0)
    checkData(plan.type,result,'','types/0.2')
    assert.deepEqual(wire(result),expected)
  }
  run(cost.cel,cost.query)
  assert.throws(()=>run(cost.cel-1,cost.query),{code:'EXPR_BUDGET'})
  assert.throws(()=>run(cost.cel,cost.query-1),{code:'QUERY_LIMIT',path:'/views/2'})
})

test('view size budgets apply to logical trees even when only a few JS values are shared',()=>{
  const root = {record:{list:integerList,large:'string'}}
  const plan = prepare(root,[{...view,from:cel('root.list'),select:{as:'p',fields:{text:cel('root.large')}}}])
  const large = 'X'.repeat(300000)
  assert.throws(()=>plan.evaluateViews({list:Array(40).fill(1),large}),{code:'QUERY_LIMIT',phase:'evaluate',path:'/views/0'})
  assert.equal(plan.evaluateViews({list:[1],large}).items.total.count,1)
  const sort = prepare(root,[{...view,from:cel('root.list'),orderBy:[{direction:'asc',value:cel('root.large')}]}])
  assert.throws(()=>sort.compose({list:Array(10).fill(1),large}),{code:'QUERY_LIMIT',path:'/views/0/orderBy'})
})

test('sum checks final integer results independently, including cancellations and per-group overflow',()=>{
  const M = Number.MAX_SAFE_INTEGER
  const aggregates = {amount:{op:'sum',value:cel('row')}}
  const plan = prepare(integerList,[{...view,aggregates}])
  for (const rows of [[1,M,-M],[-M,M,1],[M,-M,1]]) assert.equal(plan.evaluateViews(rows).items.total.amount,1)
  assert.throws(()=>plan.evaluateViews([M,1]),{phase:'evaluate',code:'INT_RANGE',path:'/views/0/aggregates/amount'})
  const grouped = prepare(integerList,[{...view,aggregates,groupBy:cel('row < 0 ? -1 : 1')}])
  assert.throws(()=>grouped.evaluateViews([M,1,-1]),{code:'INT_RANGE',path:'/views/0/aggregates/amount'})
})

test('map keys have canonical UTF-16 order even for numeric spelling, prototype names and astral characters',()=>{
  const source = {key:{id:'SKU'},map:'string',max:10}
  const names = ['😀','\uE000','2','10','toString','__proto__','constructor']
  const items = Object.fromEntries(names.map(k=>[k,k]))
  const plan = prepare(source,[{...view,groupBy:cel('row.key'),
    aggregates:{first:{op:'min',value:cel('row.value')},last:{op:'max',value:cel('row.value')}}}])
  const result = plan.evaluateViews(items).items
  const order = ['10','2','__proto__','constructor','toString','😀','\uE000']
  assert.deepEqual(result.rows.map(x=>x.key),order)
  assert.deepEqual(result.groups.map(x=>x.key),order)
  assert.equal(result.total.first,order[0])
  assert.equal(result.total.last,order.at(-1))
  assert.deepEqual(result,plan.evaluateViews(Object.fromEntries(Object.entries(items).toReversed())).items)
})

test('prototype-like names are valid data and previous-view snapshots stay finite and immutable',()=>{
  const plan = prepare(integerList,[
    {...view,as:'__proto__',item:'constructor',select:{as:'line',fields:{['__proto__']:cel('constructor')}}},
    {...view,from:cel('views.__proto__.rows'),select:{as:'copy',fields:{prev:cel('views'),v:cel('row.__proto__')}}},
  ])
  const result = plan.evaluateViews([8])
  const [{prev,v}] = result.items.rows
  assert.deepEqual(Object.keys(prev),['__proto__'])
  assert.equal(v,8)
  assert.equal(wire(result).items.rows[0].prev.__proto__.rows[0].__proto__,8)
  assert.throws(()=>{prev.__proto__.rows[0].__proto__=7},TypeError)
  assert.throws(()=>{result.items.total.count=9},TypeError)
})

test('grouping is independent of consecutive runs and sorting keeps equal rows in source order',()=>{
  const t = {list:{record:{stamp:'int',group:'int',value:'int'}},max:100}
  const plan = prepare(t,[{...view,groupBy:cel('row.group'),orderBy:[{value:cel('row.value'),direction:'desc'}],
    aggregates:{sum:{op:'sum',value:cel('row.value')}}}])
  for (let n=0;n<64;n++) {
    const rows = Array.from({length:n},(_,stamp)=>({stamp,group:(7*stamp+n)%4,value:(11*stamp+n)%5}))
    const {groups,rows:outputRows,total} = plan.evaluateViews(rows).items
    const order = [4,3,2,1,0].flatMap(i=>rows.filter(r=>r.value===i))
    assert.deepEqual(wire(outputRows),order)
    assert.deepEqual(groups.map(g=>g.key),[...new Set(order.map(r=>r.group))])
    for (const g of groups) {
      const subset = order.filter(r=>r.group===g.key)
      assert.deepEqual(wire(g.rows),subset)
      assert.equal(g.total.sum,subset.reduce((n,r)=>n+r.value,0))
    }
    assert.equal(total.sum,groups.reduce((n,g)=>n+g.total.sum,0))
  }
})

test('record, field, sort and declaration limits apply before reading even an empty collection',()=>{
  const many = n=>Object.fromEntries(Array.from({length:n},(_,i)=>['v'+i,cel('1')]))
  const bad = [
    [Array(33).fill(view),'VIEWS'],
    [[{...view,select:{as:'x',fields:many(33)}}],'VIEW_FIELDS'],
    [[{...view,orderBy:Array(9).fill({value:cel('row'),direction:'asc'})}],'VIEW_ORDER'],
    [[{...view,aggregates:many(17)}],'VIEW_FIELDS'],
    [[{...view,groupBy:cel('true')}],'VIEW_GROUP_TYPE'],
    [[{...view,where:cel('page.even')}],'EXPR_TYPE'],
    [[{...view,item:'facts'}],'SCOPE'],
    [[{...view,orderBy:[{direction:'asc',value:cel('views')}]}],'VIEW_ORDER_TYPE'],
  ]
  for (const [views,code] of bad) assert.throws(()=>prepare(integerList,views),{code,phase:'compile'})
  const huge = {list:{record:Object.fromEntries(Object.keys(many(2400)).map(k=>[k,'int']))},max:1}
  assert.throws(()=>prepare(huge,[{...view,groupBy:cel('1')}]),{phase:'compile',code:'TYPE_INVALID',path:'/views/0'})
})
