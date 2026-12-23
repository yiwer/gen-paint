import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadCollection } from '../examples/collections.mjs'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'

const cel = cel=>({cel})
const nodes = (r,id)=>r.trace.filter(t=>t.node===id)
const inside = (r,id,group)=>nodes(r,id).filter(t=>t.keys[0]===group)
const planFor = ({design,bytes})=>preparePublication(design,bytes)
const reversed = map=>Object.fromEntries(Object.entries(map).reverse())

test('catalog connects nominal Map identity, sale price, grouping, variable heights and nested components',()=>{
  const input = loadCollection('catalog'), {data} = input, plan = planFor(input)
  const {assortment:v} = plan.evaluateViews(data)
  assert.equal(Object.keys(data.products).length,11)
  assert.deepEqual({...v.total},{count:10,floor:'12.00',ceiling:'399.00'})
  const result = plan.compose(data)
  assert.equal(result.facts.catalog.pages,3)
  assert.deepEqual(nodes(result,'item').map(t=>t.keys),v.rows.map(i=>[i.product.collection,i.sku]))
  assert.deepEqual(nodes(result,'collectionEnd').map(t=>t.keys),[['01'],['02']])
  assert.deepEqual(nodes(result,'collectionHead').map(t=>t.keys),[['01'],['01'],['02'],['02']])
  const shades = v.rows.flatMap(i=>i.product.shades.map(s=>[i.product.collection,i.sku,s.code]))
  assert.deepEqual(nodes(result,'swatch').map(t=>t.keys),shades)
  assert.ok(nodes(result,'swatch').every(t=>t.instances[0]==='artwork'))
  assert.deepEqual(nodes(result,'amount').map(t=>t.slice[1]),v.rows.map(i=>
    ('CNY  '+(i.product.offer ?? i.product.price)+(i.product.offer===null ? '' : '\nSPECIAL')).length))
  const reorder = plan.compose({...data,products:reversed(data.products)})
  assert.deepEqual(reorder,result)
  assert.deepEqual(encodeSVG(reorder.paint),encodeSVG(result.paint))
  const other = {...data,available:false}
  assert.deepEqual({...plan.evaluateViews(other).assortment.total},{count:0,floor:null,ceiling:null})
  assert.deepEqual(nodes(plan.compose(other),'empty').map(t=>t.keys),[[]])
  data.products[v.rows[0].sku].offer = '0.00'
  assert.equal(plan.evaluateViews(data).assortment.total.floor,'0.00')
  assert.equal(v.total.floor,'12.00')
})

test('a finite stack and a paged catalog use identical intrinsic dimensions, down to the last micrometre',()=>{
  const input=loadCollection('catalog'), {data,design}=input
  const reference=planFor(input).compose(data)
  const out=design.outputs[0], heights=nodes(reference,'item').map(t=>t.box.height)
  assert.equal(new Set(heights).size,2)
  const gap=50
  out.width=181000
  out.height=heights.reduce((a,b)=>a+b)+gap*(heights.length-1)
  out.layout={kind:'single'}
  delete out.repeat
  delete out.background
  delete out.empty
  out.body={kind:'repeat',id:'inside',layout:{kind:'stack',axis:'y',size:'content',gap},
    repeat:{list:cel('views.assortment.rows'),as:'item',key:cel('item.sku')},body:out.body.body}
  const plan=planFor(input), flat=plan.compose(data)
  assert.equal(flat.paint.pages.length,1)
  assert.deepEqual(nodes(flat,'item').map(t=>t.box.height),heights)
  const final=nodes(flat,'item').at(-1)
  assert.equal(final.origin[1]+final.box.height,out.height)
  assert.deepEqual(nodes(flat,'description').map(t=>t.slice),nodes(reference,'description').map(t=>t.slice))
  out.height--
  assert.throws(()=>planFor(input).compose(data),{phase:'layout',code:'NO_SPACE',sourceIndex:9})
  assert.equal(nodes(plan.compose({...data,available:false}),'item').length,0)
  out.body.layout.axis='x'
  assert.throws(()=>planFor(input),{phase:'compile',code:'CONTENT_STACK'})
})

test('transaction totals, occurrence paths and complete source slices survive pagination changes',()=>{
  const input=loadCollection('report'), {data}=input, plan=planFor(input)
  const {lines,branches}=plan.evaluateViews(data)
  assert.equal(data.sales.length,27)
  assert.deepEqual({...lines.total},{count:25,highest:'1044.00',lowest:'-88.00',units:45,net:'4512.10'})
  assert.deepEqual(branches.rows.map(g=>[g.key,g.total.count,g.total.net]),
    [['north',8,'2577.20'],['south',8,'1576.80'],['east',9,'358.10']])
  assert.equal(branches.total.net,lines.total.net)
  const keys=branches.rows.flatMap(g=>g.rows.map(tx=>[g.key,tx.number]))
  for(const [pageHeight,pages,splits] of [[246000,3,0],[210000,4,2],[176000,6,3]]) {
    const changed={...data,pageHeight}
    const result=plan.compose(changed)
    assert.equal(result.facts.ledger.contentPages,pages)
    assert.deepEqual(plan.evaluateViews(changed),plan.evaluateViews(data))
    const rows=nodes(result,'transaction')
    assert.equal(rows.length,25+splits)
    for(const boundary of ['first','last']) assert.deepEqual(rows.filter(t=>t.fragment[boundary]).map(t=>t.keys),keys)
    for(const g of branches.rows) {
      const body=inside(result,'transaction',g.key)
      const occupied=[...new Set(body.map(t=>t.page))]
      assert.deepEqual(inside(result,'branchHead',g.key).map(t=>t.page),occupied)
      assert.deepEqual(inside(result,'subtotal',g.key).map(t=>t.page),[occupied.at(-1)])
      for(const tx of g.rows) {
        const texts=[tx.date,tx.number,tx.name+(tx.note?'\n':'')+tx.note,String(tx.qty),tx.rate,tx.value]
        const parts=body.filter(t=>t.keys[1]===tx.number)
        assert.deepEqual(parts.map(t=>t.fragment.index),parts.map((_,i)=>i))
        for (const [i,text] of texts.entries()) {
          const cells=inside(result,'field'+i,g.key).filter(t=>t.keys[1]===tx.number)
          assert.deepEqual(cells.map(t=>t.page),parts.map(t=>t.page))
          let offset=0
          for (const {slice:[from,to]} of cells) {
            assert.equal(from,offset)
            assert.ok(to>=from)
            offset=to
          }
          assert.equal(offset,text.length)
          if (i===5) assert.equal(cells.filter(t=>t.lines.length).length,1)
        }
      }
    }
  }
  assert.deepEqual(plan.compose({...data,sales:data.sales.toReversed()}),plan.compose(data))
})

test('business exclusions precede lookups, visual exclusions never change a total',()=>{
  const input=loadCollection('report'), {design,data}=input
  const before=planFor(input)
  design.outputs[0].body.repeat.where=cel('tx.qty > 0')
  const filtered=planFor(input)
  assert.deepEqual(filtered.evaluateViews(data),before.evaluateViews(data))
  assert.ok(nodes(filtered.compose(data),'transaction').length<25)
  assert.deepEqual(nodes(filtered.compose({...data,sales:[]}),'empty').map(t=>t.keys),[[]])
  const i=data.sales.findIndex(s=>!s.posted)
  data.sales[i].posted=true
  assert.throws(()=>filtered.compose(data),{code:'MAP_KEY_MISSING',sourceIndex:i,path:'/views/0/select/fields/name/cel'})
})

function localStack(count) {
  const cells=Array.from({length:count},(_,i)=>({width:{fr:1},height:1,body:{id:'g'+i,kind:'group',children:[]}}))
  const root={list:'string',max:1000}
  const body={kind:'repeat',id:'stack',layout:{kind:'stack',axis:'y',size:'content'},
    repeat:{list:cel('props.names'),as:'n',key:cel('n')},body:{kind:'row',id:'one',cells}}
  const use=id=>({kind:'use',id,component:'List',args:{names:cel('root')}})
  return {version:'design/0.5',expression:'cel-core/0.3',schema:{version:'types/0.2',root},resources:{},
    components:{List:{params:{names:root},body}},
    outputs:[{id:'sheet',width:64,height:1000,layout:{kind:'single'},body:use('left')}]}
}

test('intrinsic rows inside a reusable component retain the call path',()=>{
  const design=localStack(1),out=design.outputs[0]
  out.body={kind:'group',id:'both',children:[out.body,{...out.body,id:'right'}]}
  const result=preparePublication(design).compose(['A','B'])
  for (const id of ['one','g0']) assert.deepEqual(nodes(result,id).map(t=>[...t.instances,...t.keys]),
    [['left','A'],['left','B'],['right','A'],['right','B']])
})

test('cell measurement is bounded before emitting any objects in a large finite stack',()=>{
  const plan=preparePublication(localStack(64))
  assert.throws(()=>plan.compose(Array.from({length:782},(_,i)=>String(i))),
    {phase:'layout',code:'CELL_LIMIT',sourceIndex:781})
  assert.equal(nodes(plan.compose(['next']),'one').length,1)
})
