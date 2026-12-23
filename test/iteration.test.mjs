import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {preparePublication} from 'gen-paint/publish'

const cel = cel=>({cel})
const plain = {list:'string',max:20}
const repeat = {list:cel('root'),as:'item',key:cel('item'),meta:'pos'}
const stack = {kind:'stack',axis:'x'}
const tile = {id:'tile',kind:'rect',x:0,y:0,width:cel('box.width'),height:cel('box.height'),fill:'#1A234B'}
const loop = {id:'loop',kind:'repeat',repeat,layout:stack,body:tile}
function doc(changes={}, root=plain, width=23, height=16) {
  return {
    version:'design/0.4',expression:'cel-core/0.2',resources:{},schema:{version:'types/0.1',root},
    outputs:[{id:'sheet',layout:{kind:'single'},width,height,body:{...loop,...changes}}],
  }
}
const build = (...args)=>preparePublication(doc(...args))
const rects = result=>result.paint.pages[0].ops.map(({x,y,width,height})=>[x,y,width,height])
const at = '/outputs/0/body'

test('the documented loop removes filtered items, retains hidden slots and distributes integer remainders',()=>{
  const spec = readFileSync(new URL('../spec/iteration.md',import.meta.url),'utf8')
  const body = JSON.parse(spec.split('```json')[1].split('```')[0])
  const plan = build(body)
  const result = plan.compose(['A','skip','hide','B'])
  assert.deepEqual(rects(result),[[0,0,7,16],[17,0,6,16]])
  assert.deepEqual(result.trace.slice(1).map(t=>[t.keys,t.visible,t.origin,t.box.width]),[
    [['A'],true,[0,0],7],[['hide'],false,[9,0],6],[['B'],true,[17,0],6],
  ])
  assert.deepEqual(result.paint.pages[0].ops.map(r=>r.fill),['#1A234B','#ED5737'])
  assert.deepEqual(rects(plan.compose(['skip'])),[[0,0,23,16]])
  assert.deepEqual(plan.compose(['A','skip','hide','B']),result)
})

test('keys for the full source precede where, with UTF-16 length and nominal ID checks',()=>{
  const plan = build({repeat:{...repeat,where:cel('1 / 0 == 2')}})
  assert.throws(()=>plan.compose(['a','b','a']),{
    phase:'evaluate',code:'DUPLICATE_OCCURRENCE',path:at+'/repeat/key',detail:'a',sourceIndex:2,
  })
  assert.throws(()=>plan.compose(['a','']),{code:'KEY_SIZE',sourceIndex:1})
  assert.throws(()=>plan.compose(['a','b']),{code:'DIV_ZERO',sourceIndex:0,path:at+'/repeat/where/cel'})
  const ids = build({}, {list:{id:'Placement'},max:2})
  const boundary = '😀'.repeat(64)
  assert.deepEqual(ids.compose([boundary]).trace[1].keys,[boundary])
  assert.throws(()=>ids.compose([boundary+'a']),{code:'KEY_SIZE',sourceIndex:0})
  const keyed = build({repeat:{...repeat,where:false}})
  assert.throws(()=>keyed.compose(['dup','dup']),{code:'DUPLICATE_OCCURRENCE',sourceIndex:1})
})

test('selection metadata describes source and retained rows and follows the current parent only',()=>{
  const root = {list:{record:{id:'string',chips:plain}},max:8}
  const inner = {...loop,id:'chips',repeat:{
    list:cel('edition.chips'),as:'chip',key:cel('chip'),where:cel("chip != 'skip' && !outer.last"),meta:'part',
  },body:{...tile,
    width:cel('part.count + part.index'),
    height:cel('1 + 2 * outer.index + part.sourceIndex'),
    fill:cel("part.first ? '#1A234B' : (part.last ? '#C8AB92' : '#000000')"),
  },empty:{...tile,id:'out',when:cel('outer.last')}}
  const plan = build({
    repeat:{list:cel('root'),as:'edition',key:cel('edition.id'),meta:'outer'},
    layout:{kind:'stack',axis:'y'},body:inner,
  },root)
  const items = [
    {id:'north/1',chips:['skip','A','B']},
    {id:'south',chips:['A','scope']},
    {id:'end',chips:['A']},
  ]
  const result = plan.compose(items)
  assert.deepEqual(rects(result),[[0,0,2,2],[12,0,3,3],[0,6,2,3],[12,6,3,4],[0,11,23,5]])
  assert.deepEqual(result.trace.filter(t=>['tile','out'].includes(t.node)).map(t=>t.keys),[
    ['north/1','A'],['north/1','B'],['south','A'],['south','scope'],['end'],
  ])
  assert.throws(()=>plan.compose([{id:'parent',chips:['A','skip','A']}]),{
    code:'DUPLICATE_OCCURRENCE',sourceIndex:2,instance:{output:'sheet',page:0,node:'chips',keys:['parent']},
  })
})

test('a repeated entity can have distinct placement keys and use ordered lookups',()=>{
  const entity = {id:'Entity'}
  const root = {record:{
    items:{map:'int',key:entity,max:16},
    order:{list:{record:{placement:{id:'Placement'},entity}},max:8},
  }}
  const plan = build({
    repeat:{...repeat,list:cel('root.order'),key:cel('item.placement'),where:cel('item.entity in root.items')},
    layout:{...stack,size:cel('root.items[item.entity] + pos.index')},
  },root)
  const data = {items:{A:4},order:[
    {placement:'a',entity:'A'},{placement:'b',entity:'B'},{placement:'c',entity:'A'},
  ]}
  assert.deepEqual(rects(plan.compose(data)),[[0,0,4,16],[4,0,5,16]])
  assert.deepEqual(plan.compose({...data,order:data.order.toReversed()}).trace.slice(1).map(t=>t.keys),[['c'],['a']])
})

test('a dynamic stack reads the parent box during sizing, then allocates the child box before painting',()=>{
  const plan = build({
    repeat:{...repeat,where:cel("item != 'skip'")},
    layout:{...stack,gap:cel('box.height / 8'),size:cel('box.width / 6 + pos.sourceIndex')},
  })
  const result = plan.compose(['A','skip','B','C'])
  assert.deepEqual(rects(result),[[0,0,3,16],[5,0,5,16],[12,0,6,16]])
  assert.equal(result.trace.at(-1).box.width,6)
  assert.throws(()=>plan.compose(['skip','A','B','C','D']),{
    phase:'layout',code:'NO_SPACE',path:at+'/layout',sourceIndex:4,
  })
  const first = build({
    body:{...tile,width:cel('1 / 0')},
    layout:{...stack,size:cel('pos.last ? 0 : 1')},
  })
  assert.throws(()=>first.compose(['A','B']),{
    phase:'evaluate',code:'PROPERTY_RANGE',path:at+'/layout/size',sourceIndex:1,
  })
  const hidden = build({body:{...tile,when:false},layout:{...stack,size:12}})
  assert.throws(()=>hidden.compose(['A','B']),{code:'NO_SPACE',sourceIndex:1})
  assert.deepEqual(plan.compose(['A','skip','B','C']),result)
})

test('an inner grid fixes its column count, keeps tail cells empty and never paginates',()=>{
  const layout = {kind:'grid',columns:cel('box.width / 7'),gap:[cel('box.width / 11'),1]}
  const plan = build({layout})
  assert.deepEqual(rects(plan.compose(['A'])),[[0,0,7,16]])
  assert.deepEqual(rects(plan.compose(['A','B','C','D','E'])),[
    [0,0,7,8],[9,0,6,8],[17,0,6,8],[0,9,7,7],[9,9,6,7],
  ])
  const tooSmall = build({layout:{...layout,columns:24}})
  assert.throws(()=>tooSmall.compose(['A']),{code:'NO_SPACE',path:at+'/layout'})
  const wrong = build({layout:{...layout,columns:cel('box.width * 100')}})
  assert.throws(()=>wrong.compose(['A']),{code:'PROPERTY_RANGE',path:at+'/layout/columns'})
})

test('768 small stack configurations match unit-by-unit allocation on both axes',()=>{
  const root = {record:{extent:'int',gap:'int',items:plain}}
  for (const axis of ['x','y']) {
    const layout = {kind:'stack',axis,gap:cel('root.gap')}
    const plan = build({repeat:{...repeat,list:cel('root.items')},layout},root,cel('root.extent'),cel('root.extent'))
    for (let n=1;n<=6;n++) for (let gap=0;gap<=3;gap++) for (let extent=1;extent<=16;extent++) {
      const data = {extent,gap,items:Array.from({length:n},(_,i)=>String(i))}
      const space = extent-gap*(n-1)
      if (space<n) {
        assert.throws(()=>plan.compose(data),{phase:'layout',code:'NO_SPACE'})
        continue
      }
      const sizes = Array(n).fill(0)
      for (let i=0;i<space;i++) sizes[i%n]++
      let start = 0
      const expected = sizes.map(value=>{
        const cell = axis==='x' ? [start,0,value,extent] : [0,start,extent,value]
        start += value+gap
        return cell
      })
      assert.deepEqual(rects(plan.compose(data)),expected)
    }
  }
})

test('the inspectable scope changes only at the documented iteration boundaries',()=>{
  const plan = build({
    repeat:{...repeat,where:cel("item != 'skip'")},
    layout:{...stack,size:cel('pos.index+1'),gap:cel('0')},
    empty:{...tile,id:'none'},
  })
  const names = path=>Object.keys(plan.describeBinding(at+path).scope).sort()
  const outer = ['box','facts','root']
  const item = ['box','facts','item','root']
  const slot = ['box','facts','item','pos','root']
  assert.deepEqual(names('/repeat/list'),outer)
  assert.deepEqual(names('/repeat/key'),item)
  assert.deepEqual(names('/repeat/where'),item)
  assert.deepEqual(names('/layout/gap'),outer)
  assert.deepEqual(names('/layout/size'),slot)
  assert.deepEqual(names('/body/width'),slot)
  assert.deepEqual(names('/empty/width'),outer)
})

test('empty and disabled containers skip dynamic work, but all declarations are checked',()=>{
  const invalid = cel('1 / 0')
  for(const layout of [
    {kind:'grid',columns:invalid,gap:[1,2]},
    {kind:'offset',axis:'x',step:invalid},
    {...stack,size:invalid,gap:invalid},
  ]) {
    const plan = build({layout,repeat:{...repeat,where:false},body:{...tile,width:invalid},empty:{...tile,id:'fallback'}})
    for(const data of [[],['a']]) {
      const r = plan.compose(data)
      assert.deepEqual(r.trace.map(t=>t.keys),[[],[]])
      assert.deepEqual(rects(r),[[0,0,23,16]])
    }
  }
  const none = build({when:false,repeat:{...repeat,key:cel("''")}})
  assert.deepEqual(rects(none.compose(['A'])),[])
  assert.deepEqual(rects(build().compose([])),[])
  assert.deepEqual(rects(build({empty:{...tile,id:'empty',height:invalid}}).compose(['a'])),[[0,0,23,16]])
  assert.throws(()=>build({when:false,empty:{...tile,id:'fallback',when:cel('pos.first')}}),{
    phase:'compile',code:'EXPR_TYPE',path:at+'/empty/when/cel',
  })
})

test('offset translates geometry without reallocating the parent and cannot escape via nested cells',()=>{
  const layout = {kind:'offset',axis:'y',step:cel('box.height / 2')}
  const result = build({layout,body:{...tile,height:cel('box.height / 2')}}).compose(['a','b'])
  assert.deepEqual(rects(result),[[0,0,23,8],[0,8,23,8]])
  assert.equal(result.trace[2].box.height,16)
  assert.throws(()=>build({layout}).compose(['a','b']),{
    code:'OVERFLOW',sourceIndex:1,instance:{output:'sheet',page:0,node:'tile',keys:['b']},
  })
  const nested = {...loop,id:'inner',repeat:{list:cel('root'),as:'other',key:cel('other')}}
  assert.throws(()=>build({layout,body:nested}).compose(['a','b']),{
    code:'OVERFLOW',sourceIndex:0,path:at+'/body/layout',
    instance:{output:'sheet',page:0,node:'inner',keys:['b']},
  })
})

test('aliases never capture an outer name, a future slot or an implicit position',()=>{
  for(const [changes,code,suffix] of [
    [{repeat:{...repeat,list:'root'}},'OBJECT','/repeat/list'],
    [{repeat:{...repeat,list:cel('size(root)')}},'EXPECTED_LIST','/repeat/list'],
    [{repeat:{...repeat,list:cel('item')}},'EXPR_TYPE','/repeat/list/cel'],
    [{repeat:{...repeat,as:'page'}},'SCOPE','/repeat/as'],
    [{repeat:{...repeat,meta:'item'}},'SCOPE','/repeat/meta'],
    [{repeat:{...repeat,key:cel('pos.index')}},'EXPR_TYPE','/repeat/key/cel'],
    [{repeat:{...repeat,key:cel('size(item)')}},'KEY_TYPE','/repeat/key'],
    [{repeat:{...repeat,where:cel('pos.last')}},'EXPR_TYPE','/repeat/where/cel'],
    [{repeat:{...repeat,where:cel('item')}},'BINDING_TYPE','/repeat/where'],
    [{layout:{...stack,gap:cel('pos.count')}},'EXPR_TYPE','/layout/gap/cel'],
    [{layout:{kind:'offset',axis:'z',step:2}},'AXIS','/layout/axis'],
    [{layout:{kind:'offset',axis:'x',step:0}},'LITERAL','/layout/step'],
    [{layout:{kind:'grid',columns:1,gap:[0]}},'TUPLE','/layout/gap'],
    [{layout:{kind:'grid',columns:1,gap:[0,-1]}},'LITERAL','/layout/gap/1'],
    [{layout:{kind:'grid',columns:1,gap:[0,0],rows:2}},'UNKNOWN_FIELD','/layout/rows'],
    [{body:{...loop,id:'inner'}},'SCOPE','/body/repeat/as'],
  ]) assert.throws(()=>build(changes),{phase:'compile',code,path:at+suffix})
  const named = build({
    repeat:{list:cel('root'),as:'__proto__',key:cel('__proto__'),meta:'constructor'},
    body:{...tile,height:cel('constructor.count')},
  })
  assert.deepEqual(rects(named.compose(['__proto__','constructor'])),[[0,0,12,2],[12,0,11,2]])
})

test('rejected rows still consume the shared expansion budget',()=>{
  const plan = build({repeat:{...repeat,where:false}},{list:'string',max:100000})
  assert.throws(()=>plan.compose(Array(100000).fill('duplicate')),{
    phase:'evaluate',code:'INSTANCE_LIMIT',path:at+'/repeat',
  })
  assert.deepEqual(rects(plan.compose(['one'])),[])
})

test('old profiles retain raw expression source and a fixed step',()=>{
  const legacy = doc({repeat:{list:'root',as:'item',key:'item'},layout:{axis:'x',step:8},body:{...tile,width:8}})
  Object.assign(legacy,{version:'design/0.3',expression:'cel-core/0.1'})
  assert.deepEqual(rects(preparePublication(legacy).compose(['A','B'])),[[0,0,8,16],[8,0,8,16]])
  legacy.outputs[0].body.repeat = repeat
  assert.throws(()=>preparePublication(legacy),{phase:'compile',code:'UNKNOWN_FIELD'})
})
